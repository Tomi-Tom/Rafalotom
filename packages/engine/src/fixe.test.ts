import { describe, expect, it } from 'vitest';

import type { Fixe } from './contrat.js';
import { UN } from './reglages.js';
import {
  DEMI,
  arrondiPx,
  borner,
  fdiv,
  fechelle,
  fmul,
  fsqrt,
  fx,
  versPx,
} from './fixe.js';

/** Raccourci : les tests raisonnent en unités brutes, pas en type nominal. */
const q = (n: number): Fixe => n as Fixe;

/**
 * Générateur de test, volontairement distinct de `alea.ts` : si le générateur
 * du jeu changeait, ces tirages changeraient avec lui et le jour où `fmul`
 * casserait sur une paire précise, on ne saurait plus laquelle.
 */
function tirage(graine: number): () => number {
  let x = graine | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    x |= 0;
    return x >>> 0;
  };
}

const DEUX_26 = 1 << 26;
const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;

/**
 * L'oracle : `floor((a·b + 128) / 256)`, calculé en BigInt donc insensible à
 * tout ce que `fmul` pourrait perdre. BigInt tronque vers zéro, on corrige donc
 * à la main du côté négatif pour obtenir un vrai plancher.
 */
function oracle(a: number, b: number): number {
  const p = BigInt(a) * BigInt(b) + 128n;
  const d = p / 256n;
  return Number(p < 0n && p % 256n !== 0n ? d - 1n : d);
}

describe('fx', () => {
  it('convertit des pixels en Q24.8', () => {
    expect(fx(0)).toBe(0);
    expect(fx(1)).toBe(256);
    expect(fx(1.5)).toBe(384);
    expect(fx(-1)).toBe(-256);
    expect(fx(-1.5)).toBe(-384);
  });

  it('vaut UN pour un pixel', () => {
    expect(fx(1)).toBe(UN);
    expect(DEMI).toBe(UN >> 1);
  });
});

describe('versPx', () => {
  it('arrondit vers le bas, y compris à gauche de l’origine', () => {
    expect(versPx(q(0))).toBe(0);
    expect(versPx(q(255))).toBe(0);
    expect(versPx(q(256))).toBe(1);
    expect(versPx(q(-1))).toBe(-1);
    expect(versPx(q(-256))).toBe(-1);
    expect(versPx(q(-257))).toBe(-2);
  });

  it('n’est pas (q / 256) | 0 — c’est tout l’enjeu', () => {
    // La troncature vers zéro donnerait 0, -0 et -1 sur ces trois valeurs.
    for (const v of [-1, -128, -257]) {
      expect(versPx(q(v))).not.toBe((v / 256) | 0);
    }
  });

  it('est un plancher exact sur toute une plage autour de l’origine', () => {
    for (let v = -1024; v <= 1024; v++) {
      expect(versPx(q(v))).toBe(Math.floor(v / 256));
    }
  });
});

describe('arrondiPx', () => {
  it('arrondit au plus proche, la demie penchant vers +∞', () => {
    expect(arrondiPx(q(127))).toBe(0);
    expect(arrondiPx(q(128))).toBe(1);
    expect(arrondiPx(q(-128))).toBe(0);
    expect(arrondiPx(q(-129))).toBe(-1);
  });
});

describe('fmul', () => {
  it('tient les cas de base', () => {
    expect(fmul(fx(2), fx(3))).toBe(1536);
    expect(fmul(fx(0.5), fx(0.5))).toBe(64);
    expect(fmul(fx(-2), fx(3))).toBe(-1536);
  });

  it('rend 0,5 px au carré pour la diagonale unitaire', () => {
    expect(fmul(q(181), q(181))).toBe(128);
  });

  it('a UN pour élément neutre sur 1000 tirages', () => {
    const suivant = tirage(0x5eed);
    for (let i = 0; i < 1000; i++) {
      const v = q((suivant() >>> 5) - DEUX_26);
      expect(fmul(v, UN as Fixe)).toBe(v);
    }
  });

  it('ne perd pas une unité contre un oracle BigInt sur 10 000 paires', () => {
    // Le seul test de ce fichier qui prouve vraiment quelque chose : que le
    // détour par float64 rend le produit EXACT sur tout le domaine documenté.
    const suivant = tirage(0xc0ffee);
    let intermediaireMax = 0;

    for (let i = 0; i < 10000; i++) {
      const a = (suivant() >>> 5) - DEUX_26;
      const b = (suivant() >>> 5) - DEUX_26;

      const produit = Math.abs(a * b);
      if (produit > intermediaireMax) intermediaireMax = produit;

      // `| 0` des deux côtés : au-delà de 32 bits le résultat est hors contrat,
      // mais la question posée ici n'est pas le débordement — c'est de savoir
      // si un seul bit de précision se perd en chemin. Aucun ne se perd.
      expect(fmul(q(a), q(b))).toBe(oracle(a, b) | 0);
    }

    // La contre-preuve Q16.16, documentée et non assérée : le même tirage avec
    // SUB = 16 porterait ce produit intermédiaire au-delà de 2⁵³ et perdrait
    // des unités en silence. C'est pour cela que SUB vaut 8.
    expect(intermediaireMax).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });

  it('est exact sans troncature sur tout le domaine utile', () => {
    // Domaine utile : celui où le résultat tient encore dans un mot de 32 bits,
    // le seul où `fmul` a un sens puisqu'un Fixe se range dans un Int32Array.
    // On tire le premier facteur sur toute son amplitude et on borne le second
    // en conséquence, pour balayer les extrêmes plutôt que le milieu confortable.
    const suivant = tirage(0x1234beef);

    for (let i = 0; i < 10000; i++) {
      const a = (suivant() >>> 5) - DEUX_26;
      const limite = Math.min(DEUX_26, Math.floor(274877906944 / Math.max(1, Math.abs(a))));
      const b = (suivant() % (2 * limite + 1)) - limite;

      const attendu = oracle(a, b);
      expect(attendu).toBeGreaterThanOrEqual(INT32_MIN);
      expect(attendu).toBeLessThanOrEqual(INT32_MAX);
      expect(fmul(q(a), q(b))).toBe(attendu);
    }
  });
});

describe('fdiv', () => {
  it('divise en Q24.8', () => {
    expect(fdiv(fx(3), fx(2))).toBe(384);
    expect(fdiv(fx(1), fx(3))).toBe(85);
    expect(fdiv(fx(-1), fx(2))).toBe(-128);
  });

  it('lève sur une division par zéro plutôt que de rendre l’infini', () => {
    expect(() => fdiv(fx(1), q(0))).toThrow(RangeError);
  });
});

describe('fsqrt', () => {
  it('rend la racine en Q24.8', () => {
    expect(fsqrt(fx(4))).toBe(512);
    expect(fsqrt(fx(1))).toBe(256);
    expect(fsqrt(q(0))).toBe(0);
  });

  it('rend la norme d’une diagonale unitaire à un chouïa près', () => {
    const n = fsqrt((fmul(q(181), q(181)) + fmul(q(181), q(181))) as Fixe);
    expect(n).toBeGreaterThanOrEqual(254);
    expect(n).toBeLessThanOrEqual(258);
  });
});

describe('borner', () => {
  it('ramène dans l’intervalle', () => {
    expect(borner(fx(5), fx(0), fx(3))).toBe(fx(3));
    expect(borner(fx(-5), fx(0), fx(3))).toBe(fx(0));
    expect(borner(fx(2), fx(0), fx(3))).toBe(fx(2));
  });
});

describe('fechelle', () => {
  it('multiplie par une fraction entière sans passer par Q24.8', () => {
    expect(fechelle(fx(1), 5, 6)).toBe(213);
    expect(fechelle(fx(10), 1, 2)).toBe(1280);
    expect(fechelle(fx(-1), 1, 2)).toBe(-128);
  });

  it('lève sur un dénominateur nul', () => {
    expect(() => fechelle(fx(1), 1, 0)).toThrow(RangeError);
  });
});
