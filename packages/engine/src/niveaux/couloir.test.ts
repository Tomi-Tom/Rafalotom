/**
 * Les tests qui gardent le couloir.
 *
 * Ils ne vérifient pas que le niveau est amusant — personne ne sait tester ça.
 * Ils vérifient qu'il reste **celui qu'on a écrit** : 5 440 px, 22 ennemis,
 * deux verrous, une respiration au milieu exact. Un niveau se dégrade par petites
 * retouches, et c'est ce compteur-là qui les rend visibles.
 */

import { describe, expect, it } from 'vitest';

import { DECALAGE_TUILE, TUILE_DRAPEAU, drapeauTuile } from '../decor.js';
import { construireDecor } from '../pas.js';
import type { Apparition, Mesure, Partition } from '../partition.js';
import { avancerPartition, creerLecteur, resoudreX, ySolSous } from '../partition.js';
import { LARGEUR_ECRAN, LONGUEUR_COULOIR } from '../reglages.js';
import { validerPartition } from '../valideur.js';
import brut from './couloir.json';

/**
 * L'unique conversion de tout le domaine.
 *
 * `resolveJsonModule` élargit `"+40"` en `string` et perd les unions littérales :
 * l'assertion est inévitable. Elle est sans danger parce que la ligne suivante
 * du fichier est précisément le validateur qui la vérifie champ par champ, à
 * l'exécution.
 */
const couloir = brut as unknown as Partition;
const decor = couloir.decor;

/** Toutes les apparitions du couloir, dans l'ordre de lecture. */
function toutesLesEntrees(p: Partition): { mesure: Mesure; a: Apparition }[] {
  const out: { mesure: Mesure; a: Apparition }[] = [];
  for (const m of p.mesures) {
    for (const a of m.entrees ?? []) out.push({ mesure: m, a });
    for (const v of m.verrou?.vagues ?? []) for (const a of v.entrees) out.push({ mesure: m, a });
  }
  return out;
}

describe('couloir-01 — le contrat du niveau', () => {
  it('passe le validateur sans une seule erreur', () => {
    expect(validerPartition(couloir, decor)).toEqual([]);
  });

  it('mesure la longueur tranchee dans les arbitrages', () => {
    expect(couloir.largeurPx).toBe(LONGUEUR_COULOIR);
    expect(decor.largeurPx).toBe(LONGUEUR_COULOIR);
    // La caméra s'arrête un écran avant le bout.
    expect(couloir.mesures[couloir.mesures.length - 1]!.camX).toBeLessThanOrEqual(
      LONGUEUR_COULOIR - LARGEUR_ECRAN,
    );
  });

  it('compte 22 ennemis : 16 fantassins, 6 guetteurs', () => {
    const entrees = toutesLesEntrees(couloir);
    expect(entrees.length).toBe(22);
    expect(entrees.filter((e) => e.a.e === 'fantassin').length).toBe(16);
    expect(entrees.filter((e) => e.a.e === 'guetteur').length).toBe(6);
  });

  it('compte 2 verrous, 1 reprise, 1 fin', () => {
    expect(couloir.mesures.filter((m) => m.verrou !== undefined).length).toBe(2);
    expect(couloir.mesures.filter((m) => m.reprise === true).length).toBe(1);
    expect(couloir.mesures.filter((m) => m.fin === true).length).toBe(1);
  });

  it('a un decor de 9 segments, 6 blocs et 12 tampons', () => {
    expect(decor.sol.length).toBe(9);
    expect(decor.blocs.length).toBe(6);
    expect(decor.deco.length).toBe(12);
  });

  it('le bloc du verrou 1 laisse un couloir de tir au-dessus du sol (P0 : ligne de mire coupée)', () => {
    // Les balles du joueur naissent à 19 px du sol (`TABLE_BOUCHE`, code 2 :
    // −18,98 px) ; celles du fantassin aussi. L'assertion ne porte pas sur le
    // `y` déclaré mais sur la grille de tuiles réellement construite : c'est
    // elle qui arrête un projectile, et `construireDecor` arrondit les
    // altitudes déclarées à la frontière de tuile en dessous.
    const HAUTEUR_TIR_SOL = 19;
    const SOL = 144; // sol constant sous x=1900..1960, cf. decor.sol
    const bloc = decor.blocs.find(([x]) => x === 1900);
    expect(bloc).toBeDefined();
    const grille = construireDecor(decor);
    const ty = (SOL - HAUTEUR_TIR_SOL) >> DECALAGE_TUILE;
    for (let x = bloc![0]; x < bloc![0] + bloc![2]; x += 1) {
      const f = drapeauTuile(grille, x >> DECALAGE_TUILE, ty);
      expect(f & TUILE_DRAPEAU.SOLIDE, `x ${x} a la hauteur de tir`).toBe(0);
    }
  });

  it('donne un maitre a chaque verrou, et un seul', () => {
    for (const m of couloir.mesures) {
      if (m.verrou === undefined) continue;
      const maitres = m.verrou.vagues.flatMap((v) => v.entrees).filter((a) => a.maitre === true);
      expect(maitres.length).toBe(1);
    }
  });
});

describe('la respiration', () => {
  it('laisse 880 px et 9 secondes sans un seul ennemi', () => {
    // Zone D : de la libération du verrou 1 (2020) à la montée (2900).
    const dedans = couloir.mesures.filter((m) => m.camX >= 2020 && m.camX < 2900);
    expect(dedans.length).toBe(1);
    expect(dedans[0]!.reprise).toBe(true);
    expect(dedans[0]!.entrees).toBeUndefined();
    expect(dedans[0]!.verrou).toBeUndefined();
  });

  it('tombe au milieu du parcours, pas au bout', () => {
    const reprise = couloir.mesures.find((m) => m.reprise === true)!;
    expect(reprise.camX).toBeGreaterThan(LONGUEUR_COULOIR * 0.4);
    expect(reprise.camX).toBeLessThan(LONGUEUR_COULOIR * 0.6);
  });

  it('fait sauter un trou pendant la respiration', () => {
    // Le second trou, à 2820-2868, est dans la zone D.
    expect(ySolSous(decor, 2840)).toBe(-1);
  });
});

describe('les positions resolues, une par une', () => {
  it('pose chaque ennemi sur un sol plein ou sur un bloc', () => {
    for (const { mesure, a } of toutesLesEntrees(couloir)) {
      const xPx = resoudreX(a.x, mesure.camX);
      if (typeof a.y === 'number') {
        const bloc = decor.blocs.find((b) => b[1] === a.y && xPx >= b[0] - 8 && xPx <= b[0] + b[2] + 8);
        expect(bloc, `X ${xPx} de la mesure ${mesure.camX}`).toBeDefined();
      } else {
        expect(ySolSous(decor, xPx), `X ${xPx} de la mesure ${mesure.camX}`).not.toBe(-1);
      }
    }
  });

  it('ne fait surgir personne dans le cadre, sauf sur un perchoir', () => {
    for (const { mesure, a } of toutesLesEntrees(couloir)) {
      const xPx = resoudreX(a.x, mesure.camX);
      const visible = xPx >= mesure.camX && xPx <= mesure.camX + LARGEUR_ECRAN;
      if (visible) expect(typeof a.y).toBe('number');
    }
  });

  it('resout les six perchoirs sur leurs blocs', () => {
    // Les seuls X absolus du couloir : ce sont les guetteurs.
    const perches = toutesLesEntrees(couloir).filter(({ a }) => typeof a.x === 'number');
    expect(perches.map(({ a }) => a.x)).toEqual([1356, 1926, 3286, 4086, 4206, 5066]);
    expect(perches.every(({ a }) => a.e === 'guetteur')).toBe(true);
  });
});

describe('la densite', () => {
  it('ne cumule jamais plus de 4 ennemis par fenetre de 200 px', () => {
    for (let i = 0; i < couloir.mesures.length; i += 1) {
      const debut = couloir.mesures[i]!;
      if (debut.verrou !== undefined) continue; // un verrou compte vague par vague
      let cumul = 0;
      for (let j = i; j < couloir.mesures.length && couloir.mesures[j]!.camX - debut.camX < 200; j += 1) {
        cumul += couloir.mesures[j]!.entrees?.length ?? 0;
      }
      expect(cumul, `fenetre ouverte a camX ${debut.camX}`).toBeLessThanOrEqual(4);
    }
  });

  it('ne lance jamais plus de 2 ennemis a la fois dans un verrou', () => {
    for (const m of couloir.mesures) {
      for (const v of m.verrou?.vagues ?? []) expect(v.entrees.length).toBeLessThanOrEqual(2);
    }
  });
});

describe('le parcours complet, lu par le curseur', () => {
  /** Un monde qui ne fait que compter : tout ennemi né meurt à l'image suivante. */
  class MondeMinute {
    nes = 0;
    verrouillages = 0;
    liberations = 0;
    reprises = 0;
    private vivant = new Set<number>(); // check-purete: suivi d'entités dans un test, hors simulation
    naitre(): number {
      const id = this.nes++;
      this.vivant.add(id);
      return id;
    }
    vivantsDeLaVague(): number {
      return this.vivant.size;
    }
    estVivant(id: number): boolean {
      return this.vivant.has(id);
    }
    verrouillerCamera(): void {
      this.verrouillages += 1;
    }
    libererCamera(): void {
      this.liberations += 1;
    }
    poserReprise(): void {
      this.reprises += 1;
    }
    /** Le joueur nettoie : c'est ce qui fait avancer les vagues. */
    nettoyer(): void {
      this.vivant.clear();
    }
  }

  it('cree exactement 22 ennemis et rouvre les deux verrous', () => {
    const monde = new MondeMinute();
    const l = creerLecteur();
    let image = 0;
    for (let cam = 0; cam <= LONGUEUR_COULOIR - LARGEUR_ECRAN; cam += 1) {
      avancerPartition(l, couloir, cam, image, monde);
      image += 1;
      monde.nettoyer();
    }
    // Les délais en attente à la sortie : on laisse la file se vider.
    for (let i = 0; i < 200; i += 1) {
      avancerPartition(l, couloir, LONGUEUR_COULOIR - LARGEUR_ECRAN, image, monde);
      image += 1;
      monde.nettoyer();
    }
    expect(monde.nes).toBe(22);
    expect(monde.verrouillages).toBe(2);
    expect(monde.liberations).toBe(2);
    expect(monde.reprises).toBe(1);
    expect(l.curseur).toBe(couloir.mesures.length);
  });

  it('declenche chaque mesure une fois et une seule, dans l’ordre', () => {
    const vus: number[] = [];
    const monde = new MondeMinute();
    const l = creerLecteur();
    let precedent = 0;
    for (let cam = 0; cam <= LONGUEUR_COULOIR - LARGEUR_ECRAN; cam += 1) {
      avancerPartition(l, couloir, cam, cam, monde);
      monde.nettoyer();
      if (l.curseur !== precedent) {
        for (let i = precedent; i < l.curseur; i += 1) vus.push(couloir.mesures[i]!.camX);
        precedent = l.curseur;
      }
    }
    expect(vus).toEqual(couloir.mesures.map((m) => m.camX));
  });

  it('est rejouable : deux lectures identiques donnent le meme compte', () => {
    const compter = (): number[] => {
      const monde = new MondeMinute();
      const l = creerLecteur();
      const trace: number[] = [];
      for (let cam = 0; cam <= 5120; cam += 1) {
        avancerPartition(l, couloir, cam, cam, monde);
        monde.nettoyer();
        trace.push(monde.nes);
      }
      return trace;
    };
    expect(compter()).toEqual(compter());
  });
});

describe('le poids du fichier', () => {
  it('tient largement sous le plafond de 8 Ko', () => {
    const octets = JSON.stringify(brut).length;
    expect(octets).toBeLessThan(8 * 1024);
  });
});
