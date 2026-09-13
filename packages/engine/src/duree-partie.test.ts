/**
 * La durée d'une partie par défaut, mesurée par simulation.
 *
 * La cible humaine vient de `docs/conception/07-plan.md` — 60 à 90 s par
 * couloir, trois couloirs, la carte entre deux — soit trois à cinq minutes
 * pour les trois couloirs enchaînés sans mort. Le robot de `robot.ts` les
 * joue ; ce fichier additionne ce qu'il met.
 *
 * **Mesuré le 13/09/2026, graine 1 :** couloir-01 42,6 s, couloir-02 38,4 s,
 * couloir-03 34,3 s — **115,3 s** en tout. Le robot n'hésite jamais, ne meurt
 * jamais et ignore tout ennemi qui ne tient pas un verrou : il mesure un
 * **plancher** du temps humain, pas ce temps lui-même — la marche pure vaut
 * déjà 25 à 30 s par couloir à la vitesse réglée manette en main. Allonger
 * les grâces des verrous d'une minute pour le hisser à 180 s ferait des
 * arènes des salles d'attente ; aucun réglage n'a été touché
 * (`docs/journal-reglage.md`, passe n° 2). Ce que le test tient est donc :
 * un plafond — un robot qui dépasse cinq minutes est un robot bloqué, et
 * c'est un défaut de niveau — et un plancher à l'ordre de grandeur mesuré,
 * pour qu'un couloir qui se mettrait à se traverser en courant se voie.
 */

import { describe, expect, it } from 'vitest';

import couloir2 from './niveaux/couloir-02.json';
import couloir3 from './niveaux/couloir-03.json';
import couloir1 from './niveaux/couloir.json';
import type { Partition } from './partition.js';
import { traverser } from './robot.js';

/** Le plafond de la cible humaine : au-delà, le robot est bloqué. */
const PLAFOND_S = 300;
/** L'ordre de grandeur mesuré (115 s) : en deçà, un couloir s'est vidé. */
const PLANCHER_S = 90;

describe('la durée d’une partie par défaut (cible humaine : 3 à 5 minutes)', () => {
  it('les trois couloirs enchaînés, sans mort, tiennent la fourchette du robot', () => {
    const niveaux: ReadonlyArray<readonly [string, Partition]> = [
      ['couloir-01', couloir1 as unknown as Partition],
      ['couloir-02', couloir2 as unknown as Partition],
      ['couloir-03', couloir3 as unknown as Partition],
    ];
    let images = 0;
    const detail: string[] = [];
    for (const [nom, partition] of niveaux) {
      const r = traverser(partition, 1);
      expect(r.issue, nom).toBe('gagne');
      images += r.images;
      detail.push(`${nom} : ${(r.images / 60).toFixed(1)} s`);
    }
    const secondes = images / 60;
    const message = `${detail.join(', ')} — total ${secondes.toFixed(1)} s`;
    expect(secondes, message).toBeGreaterThanOrEqual(PLANCHER_S);
    expect(secondes, message).toBeLessThanOrEqual(PLAFOND_S);
  });
});
