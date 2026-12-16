/**
 * Les tests de la boucle : le plan de pas, et **les deux causes de pause**.
 *
 * Le second groupe existe à cause d'un défaut qu'aucun test ne pouvait voir et
 * que trente secondes de jeu suffisaient à trouver : la boucle s'arrêtait au
 * `blur` de la fenêtre et **rien ne la redémarrait**, faute d'écouteur `focus`.
 * Un clic hors de la fenêtre gelait la partie définitivement — le jeu ne
 * reprenait qu'en cachant puis en rémontrant l'onglet, ce qu'aucun joueur ne
 * devine.
 *
 * Il n'y a pas de DOM dans ce paquet de tests, et il n'en faut pas un vrai :
 * `creerBoucle` n'utilise que six symboles globaux. On les pose, on rend la
 * main à la fin, et on peut alors piloter le temps au lieu de l'attendre.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { creerBoucle, PAS_MAX_PAR_IMAGE, PAS_MS, planifier } from './boucle';

// ─── Un navigateur de poche ─────────────────────────────────────────────────

interface Faux {
  /** Avance l'horloge de `ms` et exécute les images qui tombent dedans. */
  avancer(ms: number): void;
  emettre(cible: 'window' | 'document', type: string): void;
  cache: boolean;
  focalise: boolean;
  restaurer(): void;
}

function fauxNavigateur(): Faux {
  const ecouteurs = { window: new Map<string, Set<() => void>>(), document: new Map<string, Set<() => void>>() };
  let horloge = 0;
  let rappels: Array<{ id: number; fn: (t: number) => void }> = [];
  let prochainId = 1;
  const etat = { cache: false, focalise: true };

  const poser = (cible: 'window' | 'document') => ({
    addEventListener: (type: string, fn: () => void) => {
      const m = ecouteurs[cible];
      if (!m.has(type)) m.set(type, new Set());
      m.get(type)!.add(fn);
    },
    removeEventListener: (type: string, fn: () => void) => {
      ecouteurs[cible].get(type)?.delete(fn);
    },
  });

  // Sous jsdom, `window` et `document` sont des accesseurs sans setter : on
  // les redéfinit, et on remet les descripteurs d'origine en partant.
  const CLEFS = ['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'] as const;
  const anciens = new Map(CLEFS.map((clef) => [clef, Object.getOwnPropertyDescriptor(globalThis, clef)]));
  const g = new Proxy({} as Record<string, unknown>, {
    set(_cible, clef, valeur) {
      Object.defineProperty(globalThis, clef, { value: valeur, configurable: true, writable: true });
      return true;
    },
  });
  g['window'] = poser('window');
  g['document'] = {
    ...poser('document'),
    get hidden() {
      return etat.cache;
    },
    hasFocus: () => etat.focalise,
  };
  g['requestAnimationFrame'] = (fn: (t: number) => void): number => {
    const id = prochainId++;
    rappels.push({ id, fn });
    return id;
  };
  g['cancelAnimationFrame'] = (id: number): void => {
    rappels = rappels.filter((r) => r.id !== id);
  };

  return {
    avancer(ms: number): void {
      // Une image toutes les 16 ms, comme un écran à 60 Hz.
      for (let reste = ms; reste > 0; reste -= 16) {
        horloge += Math.min(16, reste);
        const aJouer = rappels;
        rappels = [];
        for (const r of aJouer) r.fn(horloge);
      }
    },
    emettre(cible, type): void {
      for (const fn of ecouteurs[cible].get(type) ?? []) fn();
    },
    get cache(): boolean {
      return etat.cache;
    },
    set cache(v: boolean) {
      etat.cache = v;
    },
    get focalise(): boolean {
      return etat.focalise;
    },
    set focalise(v: boolean) {
      etat.focalise = v;
    },
    restaurer(): void {
      for (const [clef, descripteur] of anciens) {
        if (descripteur) Object.defineProperty(globalThis, clef, descripteur);
        else delete (globalThis as Record<string, unknown>)[clef];
      }
    },
  };
}

// ─── Le plan de pas ─────────────────────────────────────────────────────────

describe('le plan de pas', () => {
  it('reporte le reste au lieu de l’arrondir', () => {
    const p = planifier(0, 20);
    expect(p.pas).toBe(1);
    expect(p.reste).toBeCloseTo(20 - PAS_MS, 6);
    expect(p.ecrete).toBe(false);
  });

  it('jette la dette quand la borne mord', () => {
    const p = planifier(0, 5000);
    expect(p.pas).toBe(PAS_MAX_PAR_IMAGE);
    expect(p.reste).toBe(0);
    expect(p.ecrete).toBe(true);
  });
});

// ─── Les deux causes de pause ───────────────────────────────────────────────

describe('la pause de la boucle', () => {
  let faux: Faux;
  let pas: number;
  let images: number;
  let boucle: ReturnType<typeof creerBoucle>;

  beforeEach(() => {
    faux = fauxNavigateur();
    pas = 0;
    images = 0;
    boucle = creerBoucle({
      pas: () => {
        pas += 1;
      },
      dessiner: () => {
        images += 1;
      },
    });
    boucle.demarrer();
    faux.avancer(200);
  });

  afterEach(() => {
    boucle.arreter();
    faux.restaurer();
  });

  it('avance quand la fenêtre est vue et focalisée', () => {
    const avant = pas;
    faux.avancer(1000);
    expect(pas - avant).toBeGreaterThan(50);
  });

  it('reprend après un blur suivi d’un focus', () => {
    // **Le défaut.** Sans écouteur `focus`, la boucle s'arrêtait ici pour
    // toujours : un clic hors de la fenêtre gelait la partie, et seul un
    // aller-retour d'onglet la ressuscitait.
    faux.focalise = false;
    faux.emettre('window', 'blur');
    const gele = pas;
    faux.avancer(1000);
    expect(pas).toBe(gele);

    faux.focalise = true;
    faux.emettre('window', 'focus');
    faux.avancer(1000);
    expect(pas).toBeGreaterThan(gele + 50);
  });

  it('reprend après un onglet caché puis remontré', () => {
    faux.cache = true;
    faux.emettre('document', 'visibilitychange');
    const gele = pas;
    faux.avancer(1000);
    expect(pas).toBe(gele);

    faux.cache = false;
    faux.emettre('document', 'visibilitychange');
    faux.avancer(1000);
    expect(pas).toBeGreaterThan(gele + 50);
  });

  it('ne redémarre pas sur un focus ce que l’hôte a mis en pause', () => {
    // L'écran « Plus de vies » et le voile de rotation passent par
    // `mettreEnPause`. Un écouteur `focus` qui relancerait la simulation au
    // premier retour dans la fenêtre remettrait le joueur en course derrière
    // un voile — c'est pourquoi les deux causes sont distinctes.
    boucle.mettreEnPause(true);
    const gele = pas;
    faux.focalise = false;
    faux.emettre('window', 'blur');
    faux.focalise = true;
    faux.emettre('window', 'focus');
    faux.avancer(1000);
    expect(pas).toBe(gele);

    boucle.mettreEnPause(false);
    faux.avancer(1000);
    expect(pas).toBeGreaterThan(gele + 50);
  });

  it('ne rattrape pas le temps passé en pause', () => {
    // La borne à cinq pas seule ne suffirait pas : c'est la remise à zéro de
    // l'horloge au retour qui empêche le personnage de traverser le niveau
    // tout seul après une minute d'onglet caché.
    faux.cache = true;
    faux.emettre('document', 'visibilitychange');
    faux.avancer(60_000);
    const gele = pas;
    faux.cache = false;
    faux.emettre('document', 'visibilitychange');
    faux.avancer(100);
    expect(pas - gele).toBeLessThanOrEqual(PAS_MAX_PAR_IMAGE + 7);
  });

  it('ne prévient qu’une fois par changement effectif', () => {
    const vus: boolean[] = [];
    const b2 = creerBoucle({ pas: () => {}, dessiner: () => {}, surPause: (v) => vus.push(v) });
    b2.demarrer();
    faux.focalise = false;
    faux.emettre('window', 'blur');
    b2.mettreEnPause(true);
    b2.mettreEnPause(false);
    faux.focalise = true;
    faux.emettre('window', 'focus');
    b2.arreter();
    expect(vus).toEqual([true, false]);
  });

  it('cesse aussi de dessiner en pause, et redessine à la première image du retour', () => {
    // Rien à redessiner : l'état ne bouge plus, le canvas garde sa dernière
    // image et les voiles sont en DOM par-dessus. Ce qui compte, c'est que la
    // reprise redessine **avant** d'avoir exécuté un seul pas — sinon le retour
    // montre une image gelée le temps d'une trame.
    faux.focalise = false;
    faux.emettre('window', 'blur');
    const dessins = images;
    faux.avancer(500);
    expect(images).toBe(dessins);

    faux.focalise = true;
    faux.emettre('window', 'focus');
    const avantPas = pas;
    faux.avancer(16);
    expect(images).toBe(dessins + 1);
    expect(pas).toBe(avantPas);
  });
});
