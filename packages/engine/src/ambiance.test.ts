/**
 * Les tests de l'ambiance.
 *
 * Ils ne vérifient pas que les sept ambiances sont jolies. Ils vérifient la
 * seule chose qui, fausse, tue le joueur : **qu'une rotation de teinte ne peut
 * pas manger la lisibilité**. La luma ne bouge pas, le chroma reste terne, et
 * les couleurs de camp sont copiées à l'octet près.
 *
 * Le test d'ancrage des vingt-huit hex est là pour une autre raison : c'est lui
 * qui dit qu'on a changé la formule. Une retouche de la rotation qui laisserait
 * les invariants passer changerait quand même l'aspect du jeu en silence.
 */

import { describe, expect, it } from 'vitest';

import {
  AMBIANCE,
  CHROMA_DECOR_MAX,
  INDICES_DECOR,
  NB_AMBIANCES,
  NOMS_AMBIANCE,
  ROT_AMBIANCE,
  SAT_AMBIANCE,
  chroma,
  paletteAmbiance,
  paletteDe,
} from './ambiance.js';
import { COULEUR, LUMA, NB_COULEURS, PALETTE, SEUIL_DECOR, SEUIL_ECART } from './palette.js';

/** La luma d'une couleur `0xRRGGBB`, en centièmes de point, comme `palette.ts`. */
const luma = (rvb: number): number => {
  const r = (rvb >> 16) & 255;
  const v = (rvb >> 8) & 255;
  const b = rvb & 255;
  return Math.round(((299 * r + 587 * v + 114 * b) * 10) / 255);
};

const hex = (rvb: number): string => `#${rvb.toString(16).padStart(6, '0')}`;

describe('les tables', () => {
  it('déclare sept ambiances, et autant de rotations que de saturations', () => {
    expect(NB_AMBIANCES).toBe(7);
    expect(ROT_AMBIANCE.length).toBe(NB_AMBIANCES);
    expect(SAT_AMBIANCE.length).toBe(NB_AMBIANCES);
    expect(NOMS_AMBIANCE.length).toBe(NB_AMBIANCES);
  });

  it('nomme chaque ambiance à sa place dans la table', () => {
    // Écrit à la main plutôt que dérivé d'`Object.entries` : c'est justement la
    // correspondance nom/indice qu'on veut voir en clair, et une boucle sur les
    // clés de l'objet ne ferait que se comparer à elle-même.
    expect(NOMS_AMBIANCE[AMBIANCE.NUIT_FROIDE]).toBe('NUIT_FROIDE');
    expect(NOMS_AMBIANCE[AMBIANCE.AUBE]).toBe('AUBE');
    expect(NOMS_AMBIANCE[AMBIANCE.MIDI_BLANC]).toBe('MIDI_BLANC');
    expect(NOMS_AMBIANCE[AMBIANCE.CREPUSCULE]).toBe('CREPUSCULE');
    expect(NOMS_AMBIANCE[AMBIANCE.ORAGE]).toBe('ORAGE');
    expect(NOMS_AMBIANCE[AMBIANCE.SOUTERRAIN]).toBe('SOUTERRAIN');
    expect(NOMS_AMBIANCE[AMBIANCE.GLACE]).toBe('GLACE');
  });

  it('ne touche que les quatre bleus du décor', () => {
    expect([...INDICES_DECOR]).toEqual([
      COULEUR.NUIT, COULEUR.ARDOISE, COULEUR.BASALTE, COULEUR.BRUME,
    ]);
  });
});

describe('L8 — la luma est invariante, et c\'est ce qui rend l\'ambiance sûre', () => {
  it('ne bouge pas de plus de 0,4 point sur les 7 ambiances × 13 couleurs', () => {
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      for (let i = 0; i < NB_COULEURS; i += 1) {
        const ecart = Math.abs(luma(p[i]!) - LUMA[i]!);
        expect(
          ecart,
          `${NOMS_AMBIANCE[a]} / couleur ${i} : ${hex(p[i]!)} contre ${hex(PALETTE[i]!)}`,
        ).toBeLessThanOrEqual(40);
      }
    }
  });

  it('garde le décor sous le seuil et les entités au-dessus, pour les sept', () => {
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      // Le décor ne remonte jamais dans la bande claire…
      for (const i of INDICES_DECOR) expect(luma(p[i]!)).toBeLessThanOrEqual(SEUIL_DECOR);
      // …et l'écart de vingt points avec la plus sombre des entités tient.
      const decorMax = Math.max(...INDICES_DECOR.map((i) => luma(p[i]!)));
      const entiteMin = Math.min(
        luma(p[COULEUR.JADE_SOMBRE]!), luma(p[COULEUR.GRENAT]!),
        luma(p[COULEUR.JADE]!), luma(p[COULEUR.ROSE]!),
      );
      expect(entiteMin - decorMax, NOMS_AMBIANCE[a]).toBeGreaterThanOrEqual(SEUIL_ECART);
    }
  });

  it('conserve l\'ordre de perspective aérienne des quatre bleus', () => {
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      // NUIT < ARDOISE < BASALTE < BRUME : la profondeur est portée par la
      // valeur, donc elle survit à n'importe quelle teinte.
      expect(luma(p[COULEUR.NUIT]!)).toBeLessThan(luma(p[COULEUR.ARDOISE]!));
      expect(luma(p[COULEUR.ARDOISE]!)).toBeLessThan(luma(p[COULEUR.BASALTE]!));
      expect(luma(p[COULEUR.BASALTE]!)).toBeLessThan(luma(p[COULEUR.BRUME]!));
    }
  });
});

describe('L9 — le chroma reste terne, et c\'est lui le garde-fou', () => {
  it('plafonne à 32 sur les quatre bleus des sept ambiances', () => {
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      for (const i of INDICES_DECOR) {
        expect(chroma(p[i]!), `${NOMS_AMBIANCE[a]} / couleur ${i}`)
          .toBeLessThanOrEqual(CHROMA_DECOR_MAX);
      }
    }
  });

  it('laisse le décor bien en dessous du chroma des couleurs de danger', () => {
    // Une ocre à 21 de chroma est un brun ; `JAUNE` est à 144. C'est ce rapport
    // qui empêche un fond de se lire comme une explosion.
    const danger = Math.min(chroma(PALETTE[COULEUR.JAUNE]!), chroma(PALETTE[COULEUR.ROSE]!));
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      for (const i of INDICES_DECOR) expect(chroma(p[i]!)).toBeLessThan(danger);
    }
  });
});

describe('L10 — la convention de camp n\'est pas une ambiance', () => {
  it('copie à l\'identique le contour et les indices 5 à 12, quels que soient rot et sat', () => {
    for (let rot = 0; rot < 256; rot += 1) {
      const p = paletteAmbiance(rot, 288);
      for (let i = 0; i < NB_COULEURS; i += 1) {
        if (INDICES_DECOR.includes(i)) continue;
        expect(p[i], `rot ${rot} / couleur ${i}`).toBe(PALETTE[i]!);
      }
    }
  });

  it('laisse le jade au joueur et le rose à ce qui tue, sur les sept', () => {
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      expect(p[COULEUR.JADE]).toBe(PALETTE[COULEUR.JADE]!);
      expect(p[COULEUR.ROSE]).toBe(PALETTE[COULEUR.ROSE]!);
      expect(p[COULEUR.OS]).toBe(PALETTE[COULEUR.OS]!);
      expect(p[COULEUR.BLANC]).toBe(PALETTE[COULEUR.BLANC]!);
    }
  });
});

describe('l\'ancrage — les vingt-huit hex de la spécification', () => {
  it('rend NUIT_FROIDE strictement identique à la palette écrite', () => {
    const p = paletteDe(AMBIANCE.NUIT_FROIDE);
    for (let i = 0; i < NB_COULEURS; i += 1) expect(p[i]).toBe(PALETTE[i]!);
  });

  it('reproduit les quatre bleus des sept ambiances, à l\'octet', () => {
    // Changer une constante de la rotation change ces vingt-huit nombres, et le
    // test le dit. C'est le seul garde-fou contre une dérive silencieuse de
    // l'aspect du jeu.
    const attendu: Record<string, readonly string[]> = {
      // Réancré le 13/09 sur « la coulée de nuit » : les quatre plans partent
      // désormais de la nuit de fonte et de la scorie, pas des quatre bleus.
      // Les rotations et les saturations, elles, n'ont pas bougé d'un degré.
      NUIT_FROIDE: ['#0b0a10', '#171320', '#2a2230', '#463a4e'],
      AUBE: ['#060d0c', '#0f181a', '#20282c', '#384249'],
      MIDI_BLANC: ['#0b0b0c', '#161519', '#272529', '#413e44'],
      CREPUSCULE: ['#060e09', '#0c1b13', '#1b2c25', '#314740'],
      ORAGE: ['#0d0a0c', '#1b1318', '#2c2327', '#493b41'],
      SOUTERRAIN: ['#0b0c06', '#16170d', '#24291c', '#3c4532'],
      GLACE: ['#0d090f', '#1c111d', '#2f202c', '#4d3749'],
    };
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      const p = paletteDe(a);
      expect(INDICES_DECOR.map((i) => hex(p[i]!)), NOMS_AMBIANCE[a])
        .toEqual(attendu[NOMS_AMBIANCE[a]!]);
    }
  });

  it('donne sept teintes bien séparées : deux niveaux voisins ne se confondent pas', () => {
    // On lit la teinte de `BRUME`, la plus claire du décor et donc celle que
    // l'œil échantillonne en premier.
    const teinte = (rvb: number): number => {
      const r = ((rvb >> 16) & 255) / 255;
      const v = ((rvb >> 8) & 255) / 255;
      const b = (rvb & 255) / 255;
      const max = Math.max(r, v, b);
      const min = Math.min(r, v, b);
      const d = max - min;
      if (d === 0) return -1;
      let t = 0;
      if (max === r) t = (60 * (v - b)) / d;
      else if (max === v) t = (60 * (b - r)) / d + 120;
      else t = (60 * (r - v)) / d + 240;
      return ((t % 360) + 360) % 360;
    };
    const teintes: number[] = [];
    for (let a = 0; a < NB_AMBIANCES; a += 1) {
      if (a === AMBIANCE.MIDI_BLANC) continue; // quasi gris : sa teinte ne dit rien, sa pâleur si
      teintes.push(teinte(paletteDe(a)[COULEUR.BRUME]!));
    }
    for (let i = 0; i < teintes.length; i += 1) {
      for (let j = i + 1; j < teintes.length; j += 1) {
        const d = Math.abs(teintes[i]! - teintes[j]!);
        expect(Math.min(d, 360 - d), `ambiances ${i} et ${j}`).toBeGreaterThan(20);
      }
    }
  });
});

describe('la robustesse — aucune rotation ne produit une couleur invalide', () => {
  it('reste dans les octets sur les 256 rotations et une saturation forcée', () => {
    for (let rot = 0; rot < 256; rot += 1) {
      for (const sat of [0, 80, 256, 288, 512]) {
        const p = paletteAmbiance(rot, sat);
        for (let i = 0; i < NB_COULEURS; i += 1) {
          const c = p[i]!;
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(0xffffff);
        }
      }
    }
  });

  it('rend un décor rigoureusement gris à saturation nulle, sans toucher la luma', () => {
    const p = paletteAmbiance(0, 0);
    for (const i of INDICES_DECOR) {
      const r = (p[i]! >> 16) & 255;
      const v = (p[i]! >> 8) & 255;
      const b = p[i]! & 255;
      expect(Math.max(r, v, b) - Math.min(r, v, b)).toBeLessThanOrEqual(1);
      expect(Math.abs(luma(p[i]!) - LUMA[i]!)).toBeLessThanOrEqual(40);
    }
  });
});
