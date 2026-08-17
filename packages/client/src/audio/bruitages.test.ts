/**
 * L'anti-répétition des bruitages, et rien d'autre.
 *
 * Le reste de `bruitages.ts` a besoin d'un `AudioContext` ; le garde-fou, lui,
 * n'a besoin que d'une horloge — c'est pour ça qu'il est exporté à part.
 *
 * Il existe parce que le tir de ce jeu est **automatique au maintien** : rester
 * appuyé fait partir un coup toutes les six à huit images, indéfiniment. Le
 * garde-fou se comptait en **images d'affichage**, et c'était un défaut
 * d'unité : « deux images » vaut 33 ms à 60 Hz mais 14 ms à 144 Hz, où le même
 * bruitage pouvait donc repartir soixante-douze fois par seconde. Un tir tenu
 * devenait un bourdonnement continu — sur le meilleur écran, précisément.
 */

import { beforeEach, describe, expect, it } from 'vitest';

import { EVENEMENT } from '../../../engine/src/contrat';

import { doitJouer, ECART_MINIMAL_MS, reinitialiserAntiRepetition } from './bruitages';

/** La cadence la plus rapide du jeu : le tir accroupi, six images à 60 Hz. */
const CADENCE_LA_PLUS_RAPIDE_MS = 100;

describe('l’anti-répétition des bruitages', () => {
  beforeEach(() => {
    reinitialiserAntiRepetition();
  });

  it('laisse passer le premier déclenchement', () => {
    expect(doitJouer(EVENEMENT.tir, 1000)).toBe(true);
  });

  it('refuse le même son deux fois dans la même image', () => {
    expect(doitJouer(EVENEMENT.tir, 1000)).toBe(true);
    expect(doitJouer(EVENEMENT.tir, 1000)).toBe(false);
  });

  it('ne fait pas taire un son parce qu’un autre vient de partir', () => {
    // Un compteur global au lieu d'un compteur par son avalerait l'explosion
    // qui suit le tir qui l'a déclenchée.
    expect(doitJouer(EVENEMENT.tir, 1000)).toBe(true);
    expect(doitJouer(EVENEMENT.explosion, 1000)).toBe(true);
    expect(doitJouer(EVENEMENT.mort, 1000)).toBe(true);
  });

  it('laisse passer tous les tirs de la cadence la plus rapide', () => {
    // La borne utile : le garde-fou ne doit **jamais** manger un coup réel.
    let joues = 0;
    for (let n = 0; n < 40; n += 1) {
      if (doitJouer(EVENEMENT.tir, n * CADENCE_LA_PLUS_RAPIDE_MS)) joues += 1;
    }
    expect(joues).toBe(40);
  });

  it('plafonne un tir devenu fou bien en deçà du bourdonnement', () => {
    // L'autre borne : quoi qu'il arrive à la simulation — une boucle qui
    // rattrape, un bit d'entrée resté enfoncé —, le son ne doit pas pouvoir
    // devenir un continuum. À 144 Hz, l'ancien seuil en autorisait 72 par
    // seconde ; on en veut au plus quinze.
    let joues = 0;
    for (let n = 0; n < 1000; n += 1) {
      if (doitJouer(EVENEMENT.tir, n)) joues += 1; // une occasion par milliseconde
    }
    expect(joues).toBeLessThanOrEqual(15);
    expect(ECART_MINIMAL_MS).toBeLessThan(CADENCE_LA_PLUS_RAPIDE_MS);
  });

  it('repart de zéro après une pause, où l’horloge a sauté', () => {
    expect(doitJouer(EVENEMENT.tir, 5000)).toBe(true);
    reinitialiserAntiRepetition();
    expect(doitJouer(EVENEMENT.tir, 5001)).toBe(true);
  });

  it('ignore un type de son qui n’existe pas', () => {
    expect(doitJouer(-1, 0)).toBe(false);
    expect(doitJouer(99, 0)).toBe(false);
  });
});
