/**
 * Les hex de l'identité, et eux seuls.
 *
 * Ce fichier ne teste **pas** les invariants de contraste — `silhouette.test.ts`
 * et `fond.test.ts` s'en chargent, et ils le font sur des écarts calculés, ce
 * qui est la bonne façon. Il tient les six couleurs que le concept nomme, pour
 * qu'un réglage de goût ne les remplace pas sans qu'on s'en aperçoive.
 */
import { describe, expect, it } from 'vitest';

import { COULEUR, PALETTE } from './palette.js';

const hex = (indice: number): string => `#${PALETTE[indice]!.toString(16).padStart(6, '0')}`;

describe('la palette « coulée de nuit » (identité, tâche D du rapport)', () => {
  it('le jade reste au joueur, inchangé', () => {
    expect(hex(COULEUR.JADE)).toBe('#3fd0b4');
  });

  it('l’explosion et l’étincelle sont la coulée et l’étincelle du concept', () => {
    expect(hex(COULEUR.ORANGE)).toBe('#ff8a1e');
    expect(hex(COULEUR.JAUNE)).toBe('#ffd84a');
  });

  it('ce qui tue est désormais la braise, pas le rose d’origine', () => {
    expect(hex(COULEUR.ROSE)).toBe('#ff3d5a');
  });

  it('le fond est la nuit de fonte, le décor proche la scorie', () => {
    expect(hex(COULEUR.NUIT)).toBe('#0b0a10');
    expect(hex(COULEUR.BASALTE)).toBe('#2a2230');
  });
});
