import { describe, expect, it } from 'vitest';

import { BIT, FRONT } from './contrat.js';
import {
  MASQUE_COLLANT,
  MASQUE_MAINTIEN,
  MASQUE_PAVE,
  VISEE_CONSERVEE,
  VISEE_PAR_PAVE,
  composerMot,
  lireFront,
  lireMaintien,
  viseeDepuisMot,
} from './entrees.js';

const b = (bit: number): number => 1 << bit;

/** Les quatre bits de direction posés dans l'ordre du contrat. */
const pave = (d: number, g: number, h: number, bas: number): number =>
  (d << BIT.droite) | (g << BIT.gauche) | (h << BIT.haut) | (bas << BIT.bas);

describe('les masques', () => {
  it('découpent le mot comme le contrat le dit', () => {
    expect(MASQUE_MAINTIEN).toBe(0xff);
    expect(MASQUE_PAVE).toBe(
      b(BIT.droite) | b(BIT.gauche) | b(BIT.haut) | b(BIT.bas),
    );
    expect(MASQUE_COLLANT).toBe(b(BIT.tir) | b(BIT.saut) | b(BIT.grenade));
  });

  it('ne rend jamais collant un bit de direction', () => {
    expect(MASQUE_COLLANT & MASQUE_PAVE).toBe(0);
    expect(MASQUE_COLLANT & b(BIT.verrou)).toBe(0);
  });
});

describe('lireMaintien et lireFront', () => {
  it('lisent le bon bit du bon siège', () => {
    const entrees = new Int32Array([b(BIT.saut), b(BIT.tir) << FRONT]);

    expect(lireMaintien(entrees, 0, BIT.saut)).toBe(true);
    expect(lireMaintien(entrees, 0, BIT.tir)).toBe(false);
    expect(lireFront(entrees, 0, BIT.saut)).toBe(false);

    expect(lireMaintien(entrees, 1, BIT.tir)).toBe(false);
    expect(lireFront(entrees, 1, BIT.tir)).toBe(true);
    expect(lireFront(entrees, 1, BIT.saut)).toBe(false);
  });

  it('ne confond pas les deux moitiés du mot', () => {
    // Un maintien seul ne doit pas se lire comme un front, et réciproquement :
    // c'est très exactement la confusion qui avale les appuis brefs.
    const entrees = new Int32Array([b(BIT.saut) | (b(BIT.saut) << FRONT)]);
    expect(lireMaintien(entrees, 0, BIT.saut)).toBe(true);
    expect(lireFront(entrees, 0, BIT.saut)).toBe(true);
  });
});

describe('composerMot', () => {
  it('donne maintien et front sur un appui neuf', () => {
    const mot = composerMot(0, b(BIT.saut), b(BIT.saut));
    expect(mot & MASQUE_MAINTIEN).toBe(b(BIT.saut));
    expect(mot >>> FRONT).toBe(b(BIT.saut));
  });

  it('ne redonne pas de front tant que la touche reste tenue', () => {
    const premier = composerMot(0, b(BIT.saut), b(BIT.saut));
    const second = composerMot(premier, b(BIT.saut), 0);
    expect(second & MASQUE_MAINTIEN).toBe(b(BIT.saut));
    expect(second >>> FRONT).toBe(0);
  });

  it('retombe à zéro au relâchement', () => {
    const premier = composerMot(0, b(BIT.saut), b(BIT.saut));
    const second = composerMot(premier, b(BIT.saut), 0);
    expect(composerMot(second, 0, 0)).toBe(0);
  });

  it('rattrape un appui pressé puis relâché entre deux pas', () => {
    // Le défaut le plus fréquent des boucles à pas fixe : à 144 Hz, un saut
    // tapoté entre deux pas de simulation n'est jamais tenu au moment où on
    // regarde le clavier. Sans bit collant, le saut ne part pas.
    const mot = composerMot(0, 0, b(BIT.saut));
    expect(mot & MASQUE_MAINTIEN).toBe(b(BIT.saut));
    expect(mot >>> FRONT).toBe(b(BIT.saut));

    // Et il ne reste pas collé un pas de plus.
    expect(composerMot(mot, 0, 0)).toBe(0);
  });

  it('ne rend collant aucun bit de direction ni le verrou', () => {
    // Une direction figée une image de trop corromprait la visée, qui est la
    // seule chose que le joueur regarde en tirant.
    const mot = composerMot(0, 0, MASQUE_MAINTIEN);
    expect(mot & MASQUE_PAVE).toBe(0);
    expect(mot & b(BIT.verrou)).toBe(0);
    expect(mot & MASQUE_MAINTIEN).toBe(MASQUE_COLLANT);
  });

  it('donne un front sur une direction dès qu’elle est tenue', () => {
    const mot = composerMot(0, b(BIT.droite), 0);
    expect(mot & MASQUE_MAINTIEN).toBe(b(BIT.droite));
    expect(mot >>> FRONT).toBe(b(BIT.droite));
  });

  it('tient dans seize bits', () => {
    const mot = composerMot(0, MASQUE_MAINTIEN, MASQUE_MAINTIEN);
    expect(mot).toBe(MASQUE_MAINTIEN | (MASQUE_MAINTIEN << FRONT));
    expect(mot >>> 16).toBe(0);
  });

  it('ignore ce qui traîne au-delà des huit bits de maintien', () => {
    const mot = composerMot(0, b(BIT.saut) | 0x1f00, 0);
    expect(mot).toBe(b(BIT.saut) | (b(BIT.saut) << FRONT));
  });
});

describe('VISEE_PAR_PAVE', () => {
  it('a exactement seize entrées, toutes dans [-1, 7]', () => {
    expect(VISEE_PAR_PAVE).toHaveLength(16);
    for (const v of VISEE_PAR_PAVE) {
      expect(v).toBeGreaterThanOrEqual(VISEE_CONSERVEE);
      expect(v).toBeLessThanOrEqual(7);
    }
  });

  it('traduit les seize combinaisons du pavé', () => {
    //  d  g  h  b   attendu
    const cas: readonly [number, number, number, number, number][] = [
      [0, 0, 0, 0, VISEE_CONSERVEE],
      [1, 0, 0, 0, 0],
      [0, 1, 0, 0, 4],
      [1, 1, 0, 0, VISEE_CONSERVEE],
      [0, 0, 1, 0, 2],
      [1, 0, 1, 0, 1],
      [0, 1, 1, 0, 3],
      [1, 1, 1, 0, 2],
      [0, 0, 0, 1, 6],
      [1, 0, 0, 1, 7],
      [0, 1, 0, 1, 5],
      [1, 1, 0, 1, 6],
      [0, 0, 1, 1, VISEE_CONSERVEE],
      [1, 0, 1, 1, 0],
      [0, 1, 1, 1, 4],
      [1, 1, 1, 1, VISEE_CONSERVEE],
    ];

    for (const [d, g, h, bas, attendu] of cas) {
      expect(VISEE_PAR_PAVE[pave(d, g, h, bas)]).toBe(attendu);
    }
  });

  it('annule les opposés sans mémoire', () => {
    expect(VISEE_PAR_PAVE[pave(1, 1, 0, 0)]).toBe(VISEE_CONSERVEE);
    expect(VISEE_PAR_PAVE[pave(0, 0, 1, 1)]).toBe(VISEE_CONSERVEE);
    // Gauche + droite + haut : les pieds s'annulent, il reste le haut.
    expect(VISEE_PAR_PAVE[pave(1, 1, 1, 0)]).toBe(VISEE_PAR_PAVE[pave(0, 0, 1, 0)]);
  });

  it('est symétrique par retournement horizontal', () => {
    // Le miroir horizontal d'un code de visée vaut `(4 - c) mod 8`. Si la
    // table ne le respecte pas, le personnage ne tire pas de la même façon
    // selon son sens de marche, et cela ne se voit qu'à la manette.
    for (let h = 0; h < 2; h++) {
      for (let bas = 0; bas < 2; bas++) {
        const droite = VISEE_PAR_PAVE[pave(1, 0, h, bas)]!;
        const gauche = VISEE_PAR_PAVE[pave(0, 1, h, bas)]!;
        expect(droite).not.toBe(VISEE_CONSERVEE);
        expect(gauche).toBe((4 - droite + 8) % 8);
      }
    }
  });
});

describe('viseeDepuisMot', () => {
  it('lit la visée dans les seuls bits de direction', () => {
    const mot = composerMot(0, b(BIT.droite) | b(BIT.haut) | b(BIT.tir), 0);
    expect(viseeDepuisMot(mot, 6)).toBe(1);
  });

  it('n’est jamais neutre : elle conserve la précédente', () => {
    expect(viseeDepuisMot(0, 5)).toBe(5);
    expect(viseeDepuisMot(composerMot(0, b(BIT.haut) | b(BIT.bas), 0), 6)).toBe(6);
    expect(viseeDepuisMot(composerMot(0, MASQUE_PAVE, 0), 3)).toBe(3);
  });

  it('ne se laisse pas troubler par les fronts', () => {
    const mot = composerMot(0, b(BIT.gauche), b(BIT.saut));
    expect(viseeDepuisMot(mot, 0)).toBe(4);
  });
});
