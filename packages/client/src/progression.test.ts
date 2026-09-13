/**
 * Ce qu'on teste d'une sauvegarde : **qu'elle ne casse jamais la partie**.
 *
 * Les six cas qui suivent sont ceux qui arrivent en vrai — pas ceux qu'on
 * imagine. Sauvegarde absente au premier lancement, tronquée par un onglet fermé
 * pendant l'écriture, écrite par une version future du jeu, remplie de valeurs
 * fausses par quelqu'un qui a ouvert les outils de développement, et surtout :
 * `localStorage` qui **lève à l'écriture** en navigation privée.
 *
 * Le faux `Storage` est monté à la main plutôt qu'avec jsdom : le paquet n'a pas
 * d'environnement DOM en test, et il n'a besoin que de trois méthodes.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LONGUEUR_CODE, decoderCode, encoderCode } from './code';
import { CLEF } from './progression';

/** Un `Storage` de trois lignes, avec un interrupteur pour le faire échouer. */
function fauxStockage(options: { leveEnEcriture?: boolean } = {}): Storage {
  const carte = new Map<string, string>();
  return {
    get length(): number {
      return carte.size;
    },
    clear: () => carte.clear(),
    getItem: (k: string) => carte.get(k) ?? null,
    key: (i: number) => [...carte.keys()][i] ?? null,
    removeItem: (k: string) => {
      carte.delete(k);
    },
    setItem: (k: string, v: string) => {
      if (options.leveEnEcriture === true) throw new Error('QuotaExceededError');
      carte.set(k, v);
    },
  };
}

/** Le module garde un drapeau de disponibilité : on le recharge à chaque cas. */
async function charger(stockage: Storage | null) {
  vi.resetModules();
  vi.stubGlobal('window', stockage === null ? {} : { localStorage: stockage });
  return import('./progression');
}

const DIFFICULTE = 3;

beforeEach(() => {
  vi.unstubAllGlobals();
});

/*
 * Et surtout **après** : le socle de test de la collection vide `localStorage`
 * dans son propre `beforeEach`, qui passe avant celui-ci. Un `window` doublé
 * laissé en place par le cas précédent le ferait tomber sur une erreur qui ne
 * parle pas du défaut réel.
 */
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('la lecture, qui n’explose jamais', () => {
  it('rend une progression neuve quand il n’y a rien', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    expect(p.d).toBe(DIFFICULTE);
    expect(Object.keys(p.n).length).toBe(0);
  });

  it('ouvre les trois premiers couloirs, ferme les trois autres', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    expect([1, 2, 3].map((o) => m.estDeverrouille(p, o))).toEqual([true, true, true]);
    expect([4, 5, 6].map((o) => m.estDeverrouille(p, o))).toEqual([false, false, false]);
  });

  it('ignore une sauvegarde tronquee a mi-JSON, sans lever', async () => {
    const s = fauxStockage();
    s.setItem(CLEF, '{"v":1,"d":3,"n":{"3:1":[0,0');
    const m = await charger(s);
    expect(() => m.lireProgression(DIFFICULTE)).not.toThrow();
    expect(Object.keys(m.lireProgression(DIFFICULTE).n).length).toBe(0);
  });

  it('ignore une sauvegarde de version inconnue', async () => {
    const s = fauxStockage();
    s.setItem(CLEF, '{"v":2,"d":3,"n":{"3:1":[0,0,5,1]}}');
    const m = await charger(s);
    expect(Object.keys(m.lireProgression(DIFFICULTE).n).length).toBe(0);
  });

  it('jette les entrees mal formees et garde les bonnes', async () => {
    const s = fauxStockage();
    s.setItem(
      CLEF,
      '{"v":1,"d":3,"n":{"3:1":[0,0,1,1],"3:2":"oui","3:3":[1,2],"3:4":[1,2,"x",4]}}',
    );
    const m = await charger(s);
    const p = m.lireProgression(DIFFICULTE);
    expect(Object.keys(p.n)).toEqual(['3:1']);
  });
});

describe('l’ecriture, qui echoue en silence', () => {
  it('rend faux quand le stockage leve, et ne propage rien', async () => {
    const m = await charger(fauxStockage({ leveEnEcriture: true }));
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 1, m.RANG_TERMINE);
    expect(m.ecrireProgression(p)).toBe(false);
    expect(m.sauvegardeDisponible()).toBe(false);
    // Et la progression en mémoire reste juste : la partie continue.
    expect(m.estDeverrouille(p, 4)).toBe(false);
    expect(m.rangDe(p, 1)).toBe(m.RANG_TERMINE);
  });

  it('rend faux quand il n’y a pas de localStorage du tout', async () => {
    const m = await charger(null);
    expect(m.sauvegardeDisponible()).toBe(false);
    expect(m.ecrireProgression(m.lireProgression(DIFFICULTE))).toBe(false);
  });

  it('fait un aller-retour complet quand tout va bien', async () => {
    const s = fauxStockage();
    const m = await charger(s);
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 3, m.RANG_TERMINE);
    expect(m.ecrireProgression(p)).toBe(true);
    expect(m.lireProgression(DIFFICULTE).n['3:3']).toEqual([0, 0, 1, 1]);
  });
});

describe('le deverrouillage', () => {
  it('ouvre le quatrieme des que le troisieme est fini', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    expect(m.estDeverrouille(p, 4)).toBe(false);
    m.marquerTermine(p, 3, m.RANG_TERMINE);
    expect(m.estDeverrouille(p, 4)).toBe(true);
    expect(m.estDeverrouille(p, 5)).toBe(false);
  });

  it('ne fait jamais redescendre un rang deja acquis', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 1, 4);
    m.marquerTermine(p, 1, 1);
    expect(m.rangDe(p, 1)).toBe(4);
  });

  it('separe les records par difficulte', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 3, m.RANG_TERMINE);
    p.d = 1;
    expect(m.rangDe(p, 3)).toBe(0);
    expect(m.estDeverrouille(p, 4)).toBe(false);
  });
});

describe('le code de reprise', () => {
  it('fait toujours six caracteres, et seulement de l’alphabet de Crockford', () => {
    for (let i = 0; i < 200; i += 1) {
      const rangs = [0, 1, 2, 3, 4, 5].map((k) => (i * (k + 1)) % 6);
      const code = encoderCode({ rangs, difficulte: i % 4 });
      expect(code.length).toBe(LONGUEUR_CODE);
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{6}$/);
    }
  });

  it('fait l’aller-retour a l’identique sur mille etats', () => {
    for (let i = 0; i < 1000; i += 1) {
      const rangs = [0, 1, 2, 3, 4, 5].map((k) => (i >> k) % 6);
      const difficulte = i % 4;
      const rendu = decoderCode(encoderCode({ rangs, difficulte }));
      expect(rendu, `etat ${i}`).not.toBeNull();
      expect(rendu!.rangs).toEqual(rangs);
      expect(rendu!.difficulte).toBe(difficulte);
    }
  });

  it('rejette presque toujours un caractere modifie', () => {
    const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
    let acceptes = 0;
    let essais = 0;
    for (let i = 0; i < 64; i += 1) {
      const code = encoderCode({ rangs: [i % 6, 1, 2, 3, 4, 5], difficulte: 3 });
      for (let k = 0; k < LONGUEUR_CODE; k += 1) {
        for (const c of alphabet) {
          if (c === code[k]) continue;
          essais += 1;
          if (decoderCode(code.slice(0, k) + c + code.slice(k + 1)) !== null) acceptes += 1;
        }
      }
    }
    // Une somme de huit bits laisse passer une erreur sur 256 : on exige mieux
    // que 1 % et on vérifie qu'on ne rejette pas tout par accident.
    expect(acceptes / essais).toBeLessThan(0.01);
    expect(essais).toBeGreaterThan(1000);
  });

  it('refuse ce qui n’est pas un code, sans jamais lever', () => {
    for (const faux of ['', 'ABC', 'ABCDEFG', '!!!!!!', '      ']) {
      expect(decoderCode(faux)).toBeNull();
    }
  });

  it('pardonne les confusions de Crockford : I, L et O', () => {
    const code = encoderCode({ rangs: [1, 1, 1, 0, 0, 0], difficulte: 3 });
    const abime = code.replace(/1/g, 'I').replace(/0/g, 'O').toLowerCase();
    expect(decoderCode(abime)).not.toBeNull();
  });

  it('restaure l’acces sans jamais detruire une progression plus avancee', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 1, 5);
    // Un vieux code, où le niveau 1 n'est qu'au rang 1.
    const vieux = encoderCode({ rangs: [1, 0, 0, 0, 0, 0], difficulte: 3 });
    expect(m.appliquerCode(p, vieux)).toBe(true);
    expect(m.rangDe(p, 1)).toBe(5);
  });

  it('rend le code de la progression courante, et il se relit', async () => {
    const m = await charger(fauxStockage());
    const p = m.lireProgression(DIFFICULTE);
    m.marquerTermine(p, 1, m.RANG_TERMINE);
    m.marquerTermine(p, 2, 4);
    const q = m.lireProgression(DIFFICULTE);
    expect(m.appliquerCode(q, m.codeDe(p))).toBe(true);
    expect(m.rangDe(q, 2)).toBe(4);
    expect(m.estDeverrouille(q, 4)).toBe(false);
  });
});
