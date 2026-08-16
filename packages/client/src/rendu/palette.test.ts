/**
 * La seule chose que ce test protège : que le client et le moteur parlent des
 * **mêmes indices**.
 *
 * Deux tables écrites séparément se ressemblent assez pour qu'on n'y regarde
 * pas, et il suffit d'un décalage d'un rang pour que tout l'écran mente. C'est
 * arrivé : l'indice 1 valait `NUIT` au moteur et blanc au client.
 */

import { describe, expect, it } from 'vitest';

import { COULEUR, NB_COULEURS, PALETTE as PALETTE_MOTEUR } from '../../../engine/src/palette';

import { assombrir, NB_NUANCES, PALETTE } from './palette';

describe('la palette du client', () => {
  it('rend exactement la couleur du moteur sur les douze premiers indices', () => {
    for (let i = 0; i < NB_COULEURS; i += 1) expect(PALETTE[i]).toBe(PALETTE_MOTEUR[i]);
  });

  it('ne peint pas la nuit en blanc', () => {
    // Le défaut, nommé. `COULEUR.NUIT` est le voile de fond du niveau : peint en
    // blanc, il couvre l'écran entier et le jeu disparaît derrière.
    expect(PALETTE[COULEUR.NUIT]).toBe(PALETTE_MOTEUR[COULEUR.NUIT]);
    expect(PALETTE[COULEUR.NUIT]).not.toBe(0xffffff);
  });

  it('couvre tout ce qu’un octet peut désigner', () => {
    // `couleur` est un `Uint8Array` au contrat : la table doit répondre jusqu'à
    // 255, sinon Pixi reçoit `undefined` et peint du noir sans se plaindre.
    expect(PALETTE.length).toBeGreaterThanOrEqual(256);
    for (let i = 0; i < 256; i += 1) expect(Number.isInteger(PALETTE[i])).toBe(true);
  });

  it('assombrit par paliers, sans jamais dépasser le noir', () => {
    for (let n = 0; n < NB_NUANCES; n += 1) {
      const canal = assombrir(255, n);
      expect(canal).toBeGreaterThanOrEqual(0);
      expect(canal).toBeLessThanOrEqual(255);
      if (n > 0) expect(canal).toBeLessThan(assombrir(255, n - 1));
    }
  });

  it('garde la teinte du moteur à chaque palier', () => {
    // Un palier n'est qu'une multiplication : la même teinte, plus sombre. Si le
    // rouge d'une nuance dépassait le rouge de sa base, ce serait une autre
    // couleur, et l'image cesserait de tenir ensemble.
    for (let n = 1; n < NB_NUANCES; n += 1) {
      for (let i = 0; i < NB_COULEURS; i += 1) {
        const base = PALETTE_MOTEUR[i]!;
        const nuance = PALETTE[n * NB_COULEURS + i]!;
        for (let d = 0; d <= 16; d += 8) {
          expect((nuance >> d) & 255).toBeLessThanOrEqual((base >> d) & 255);
        }
      }
    }
  });
});
