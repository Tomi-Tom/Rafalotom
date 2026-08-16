import { describe, expect, it } from 'vitest';

import { empreinte } from './empreinte.js';

const BASE_FNV = 0x811c9dc5;

/**
 * L'oracle : FNV-1a 32 bits sur une suite d'octets, écrit une fois et validé
 * contre les vecteurs publiés avant de servir à quoi que ce soit. Un oracle
 * qu'on n'a pas vérifié lui-même ne prouve rien : il dérive avec le code qu'il
 * est censé surveiller.
 */
function fnv1aOctets(octets: ArrayLike<number>): number {
  let h = BASE_FNV;
  for (let i = 0; i < octets.length; i++) {
    h = Math.imul(h ^ octets[i]!, 0x01000193);
  }
  return h >>> 0;
}

/** Les octets d'un mot, du moins significatif au plus significatif. */
function octetsPetitBoutien(mots: Int32Array): number[] {
  const o: number[] = [];
  for (let i = 0; i < mots.length; i++) {
    const m = mots[i]!;
    o.push(m & 0xff, (m >>> 8) & 0xff, (m >>> 16) & 0xff, (m >>> 24) & 0xff);
  }
  return o;
}

function tirage(graine: number): () => number {
  let x = graine | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x |= 0;
    return x;
  };
}

function tamponAleatoire(graine: number, taille: number): Int32Array {
  const suivant = tirage(graine);
  const mots = new Int32Array(taille);
  for (let i = 0; i < taille; i++) mots[i] = suivant();
  return mots;
}

describe('l’oracle', () => {
  it('reproduit les vecteurs publiés de FNV-1a 32', () => {
    const octetsDe = (s: string): number[] =>
      Array.from(s, (c) => c.charCodeAt(0));
    expect(fnv1aOctets([])).toBe(0x811c9dc5);
    expect(fnv1aOctets(octetsDe('a'))).toBe(0xe40c292c);
    expect(fnv1aOctets(octetsDe('foobar'))).toBe(0xbf9cf968);
  });
});

describe('empreinte', () => {
  it('rend la base FNV sur un tampon vide', () => {
    expect(empreinte(new Int32Array(0))).toBe(BASE_FNV);
  });

  it('vaut FNV-1a sur les octets du tampon, petit-boutien', () => {
    for (const taille of [1, 2, 7, 64, 1000]) {
      const mots = tamponAleatoire(0x5eed + taille, taille);
      expect(empreinte(mots)).toBe(fnv1aOctets(octetsPetitBoutien(mots)));
    }
  });

  it('vaut FNV-1a sur la vue octet, sur machine petit-boutienne', () => {
    // Chemin indépendant : celui-ci passe par l'ArrayBuffer et non par des
    // décalages, donc il attrape une erreur de décomposition d'octets.
    const sonde = new DataView(new ArrayBuffer(4));
    sonde.setInt32(0, 1, true);
    const petitBoutien = new Int32Array(sonde.buffer)[0] === 1;
    expect(petitBoutien).toBe(true);

    const mots = tamponAleatoire(0xc0ffee, 512);
    const vue = new Uint8Array(mots.buffer, mots.byteOffset, mots.byteLength);
    expect(empreinte(mots)).toBe(fnv1aOctets(vue));
  });

  it('rend un entier non signé sur 32 bits', () => {
    for (let g = 1; g <= 200; g++) {
      const h = empreinte(tamponAleatoire(g, 16));
      expect(Number.isInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(4294967295);
    }
  });

  it('bouge dès qu’un seul bit du tampon bouge', () => {
    const mots = tamponAleatoire(0x1234, 128);
    const reference = empreinte(mots);
    for (const i of [0, 1, 42, 127]) {
      for (const bit of [0, 7, 8, 15, 23, 31]) {
        const temoin = mots[i]!;
        mots[i] = temoin ^ (1 << bit);
        expect(empreinte(mots)).not.toBe(reference);
        mots[i] = temoin;
      }
    }
    expect(empreinte(mots)).toBe(reference);
  });

  it('distingue deux tampons de même contenu mais d’ordre différent', () => {
    const a = new Int32Array([1, 2, 3, 4]);
    const b = new Int32Array([1, 2, 4, 3]);
    expect(empreinte(a)).not.toBe(empreinte(b));
  });

  it('ne collisionne pas sur mille tampons voisins', () => {
    const vues = new Set<number>(); // check-purete: comptage de valeurs distinctes dans un test, hors simulation
    for (let g = 1; g <= 1000; g++) vues.add(empreinte(tamponAleatoire(g, 32)));
    expect(vues.size).toBe(1000);
  });

  it('ne modifie pas le tampon qu’on lui donne', () => {
    const mots = tamponAleatoire(7, 64);
    const temoin = Int32Array.from(mots);
    empreinte(mots);
    expect(Array.from(mots)).toEqual(Array.from(temoin));
  });

  it('ne lit que la fenêtre d’une sous-vue', () => {
    // Une implémentation qui reconstruirait une vue depuis `mots.buffer` sans
    // reprendre `byteOffset` hacherait tout le tampon sous-jacent : le rejeu
    // se mettrait alors à dépendre de mots qui ne sont pas les siens.
    const grand = tamponAleatoire(0x99, 100);
    const fenetre = grand.subarray(10, 20);
    const attendu = empreinte(Int32Array.from(fenetre));
    expect(empreinte(fenetre)).toBe(attendu);

    grand[0] = ~grand[0]!;
    grand[99] = ~grand[99]!;
    expect(empreinte(fenetre)).toBe(attendu);
  });

  it('est stable d’un appel à l’autre', () => {
    const mots = tamponAleatoire(0xabc, 4096);
    expect(empreinte(mots)).toBe(empreinte(mots));
  });
});
