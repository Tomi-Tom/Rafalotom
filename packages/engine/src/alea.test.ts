import { describe, expect, it } from 'vitest';

import { alea, aleaBorne, semer } from './alea.js';

/** Un indice quelconque, choisi non nul exprès : rien ne doit supposer 0. */
const I = 3;

const tampon = (graine: number): Int32Array => {
  const mots = new Int32Array(8);
  semer(mots, I, graine);
  return mots;
};

/**
 * L'oracle : mulberry32 sous sa forme publiée, celle qui rend un flottant dans
 * [0, 1[. Notre version reste entière — c'est la seule façon que l'état tienne
 * dans un `Int32Array` — et cet oracle vérifie que le passage à l'entier n'a
 * rien changé à la suite produite.
 */
function mulberry32Canonique(graine: number): () => number {
  let a = graine | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('alea', () => {
  it('suit mulberry32 à la lettre sur 1000 tirages', () => {
    const mots = tampon(0x5eed);
    const canonique = mulberry32Canonique(0x5eed);
    for (let i = 0; i < 1000; i++) {
      expect(alea(mots, I)).toBe(canonique() * 4294967296);
    }
  });

  it('rend un entier non signé sur 32 bits', () => {
    const mots = tampon(0xc0ffee);
    for (let i = 0; i < 1000; i++) {
      const v = alea(mots, I);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(4294967295);
    }
  });

  it('rejoue à l’identique depuis la même graine', () => {
    const a = tampon(1);
    const b = tampon(1);
    for (let i = 0; i < 1000; i++) expect(alea(a, I)).toBe(alea(b, I));
  });

  it('diverge sur deux graines voisines', () => {
    const a = tampon(1);
    const b = tampon(2);
    let differents = 0;
    for (let i = 0; i < 100; i++) if (alea(a, I) !== alea(b, I)) differents++;
    expect(differents).toBe(100);
  });

  it('garde tout son état dans le tampon', () => {
    // Le test qui compte : on sauve le tampon, on avance, on restaure, et la
    // suite doit repartir exactement où elle en était. Un seul mot d'état
    // gardé dans une clôture et cette assertion tombe — c'est très exactement
    // la divergence que la somme de contrôle sur dix mille pas est censée
    // attraper, et qu'elle ne peut pas attraper si l'état lui échappe.
    const mots = tampon(0x1234);
    for (let i = 0; i < 50; i++) alea(mots, I);

    const instantane = new Int32Array(mots.length);
    instantane.set(mots);

    const attendus: number[] = [];
    for (let i = 0; i < 20; i++) attendus.push(alea(mots, I));

    mots.set(instantane);
    for (let i = 0; i < 20; i++) expect(alea(mots, I)).toBe(attendus[i]);
  });

  it('ne touche qu’à son propre mot', () => {
    const mots = tampon(0x777);
    const temoin = new Int32Array(mots.length);
    temoin.set(mots);
    for (let i = 0; i < 100; i++) alea(mots, I);
    for (let k = 0; k < mots.length; k++) {
      if (k !== I) expect(mots[k]).toBe(temoin[k]);
    }
    expect(mots[I]).not.toBe(temoin[I]);
  });

  it('fait vivre deux flux indépendants dans le même tampon', () => {
    const mots = new Int32Array(8);
    semer(mots, 1, 42);
    semer(mots, 5, 42);
    for (let i = 0; i < 100; i++) {
      const gauche = alea(mots, 1);
      alea(mots, 5);
      alea(mots, 5);
      expect(gauche).toBeGreaterThanOrEqual(0);
    }
    expect(mots[1]).not.toBe(mots[5]);
  });
});

describe('semer', () => {
  it('écrit la graine dans le tampon et nulle part ailleurs', () => {
    const mots = new Int32Array(8);
    semer(mots, I, 0x5eed);
    expect(mots[I]).toBe(0x5eed);
    for (let k = 0; k < mots.length; k++) if (k !== I) expect(mots[k]).toBe(0);
  });

  it('accepte la graine zéro sans se bloquer', () => {
    // mulberry32 n'a pas d'état absorbant, contrairement à un xorshift.
    const mots = tampon(0);
    const vus = new Set<number>(); // check-purete: comptage de valeurs distinctes dans un test, hors simulation
    for (let i = 0; i < 100; i++) vus.add(alea(mots, I));
    expect(vus.size).toBe(100);
  });
});

describe('aleaBorne', () => {
  it('reste dans [0, n[', () => {
    const mots = tampon(0xbeef);
    for (let i = 0; i < 5000; i++) {
      const v = aleaBorne(mots, I, 7);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(7);
      expect(Number.isInteger(v)).toBe(true);
    }
  });

  it('rend toujours zéro pour une borne de 1', () => {
    const mots = tampon(9);
    for (let i = 0; i < 100; i++) expect(aleaBorne(mots, I, 1)).toBe(0);
  });

  it('ne penche pas visiblement d’un côté', () => {
    const mots = tampon(0x2024);
    const seaux = [0, 0, 0, 0];
    for (let i = 0; i < 40000; i++) seaux[aleaBorne(mots, I, 4)]!++;
    for (const n of seaux) {
      expect(n).toBeGreaterThan(9000);
      expect(n).toBeLessThan(11000);
    }
  });

  it('lève sur une borne nulle ou négative', () => {
    const mots = tampon(1);
    expect(() => aleaBorne(mots, I, 0)).toThrow(RangeError);
    expect(() => aleaBorne(mots, I, -3)).toThrow(RangeError);
  });
});
