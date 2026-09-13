/**
 * Un robot traverse chaque couloir jouable, de bout en bout.
 *
 * `couloir.test.ts` valide la partition au curseur ; personne, avant ce
 * fichier, ne faisait **jouer** un niveau jusqu'à sa dernière mesure. C'est ce
 * qui a caché, derrière six cents tests verts, un saut tapoté trop court pour
 * le moindre bloc et un perchoir qui coupait la ligne de tir du verrou 1.
 *
 * Le robot vit dans `robot.ts` ; ce fichier lui donne les niveaux et gèle,
 * en géométrie, ce qu'il a trouvé.
 */

import { describe, expect, it } from 'vitest';

import { DECALAGE_TUILE, TUILE_DRAPEAU, drapeauTuile } from './decor.js';
import couloir2 from './niveaux/couloir-02.json';
import couloir3 from './niveaux/couloir-03.json';
import couloir1 from './niveaux/couloir.json';
import { construireDecor } from './pas.js';
import { resoudreX, ySolSous, type Partition } from './partition.js';
import { LARGEUR_ECRAN } from './reglages.js';
import { traverser } from './robot.js';

/** Les balles au sol naissent à 19 px des pieds : la rangée qu'on sonde. */
const HAUTEUR_BOUCHE = 19;

export const NIVEAUX_JOUABLES: ReadonlyArray<readonly [string, Partition]> = [
  ['couloir-01 (AVANT POSTE)', couloir1 as unknown as Partition],
  ['couloir-02 (LA COULEE)', couloir2 as unknown as Partition],
  ['couloir-03 (LE TREUIL)', couloir3 as unknown as Partition],
];

describe('un robot traverse chaque niveau jouable (P0 : aucun test ne le faisait)', () => {
  it.each(NIVEAUX_JOUABLES)('%s se termine avec la graine 1', (_nom, partition) => {
    const r = traverser(partition, 1);
    expect(r, `camX ${r.camX} après ${r.images} images`).toMatchObject({ issue: 'gagne' });
  });
});

/**
 * Ce que le robot a trouvé, gelé en géométrie pour que ça ne revienne pas.
 *
 * Les deux premiers verrous des couloirs 02 et 03 avaient le défaut du
 * couloir-01 (tâche 3) : un perchoir de deux tuiles sous le maître, qui
 * arrêtait les balles au sol des deux camps. Le second verrou du couloir-03
 * faisait naître un fantassin à 80 px derrière le cadre, sur une marche plus
 * basse que l'arène : il ne pouvait pas la remonter, le joueur ne pouvait pas
 * sortir, et la vague ne se vidait jamais.
 */
describe('la géométrie des verrous que le robot a révélée', () => {
  it.each([
    ['couloir-02', couloir2 as unknown as Partition, 1620, 120],
    ['couloir-03', couloir3 as unknown as Partition, 1680, 120],
  ])(
    '%s : le perchoir du maître du verrou 1 laisse un couloir de tir au-dessus du sol',
    (_nom, partition, xBloc, sol) => {
      // Même assertion que `couloir.test.ts` pour le couloir-01 : sur la grille
      // construite, pas sur le `y` déclaré.
      const bloc = partition.decor.blocs.find(([x]) => x === xBloc);
      expect(bloc).toBeDefined();
      const grille = construireDecor(partition.decor);
      const ty = (sol - HAUTEUR_BOUCHE) >> DECALAGE_TUILE;
      for (let x = bloc![0]; x < bloc![0] + bloc![2]; x += 1) {
        const f = drapeauTuile(grille, x >> DECALAGE_TUILE, ty);
        expect(f & TUILE_DRAPEAU.SOLIDE, `x ${x} à la hauteur de tir`).toBe(0);
      }
    },
  );

  it.each(NIVEAUX_JOUABLES)(
    '%s : chaque fantassin d’un verrou naît sur le sol de son arène, sans marche à remonter',
    (_nom, partition) => {
      // Un ennemi ne saute pas : un rebord d'une tuile entre lui et le mur
      // invisible le tient hors de l'arène pour toujours. Un trou, lui, se
      // règle tout seul — il y tombe et rend sa place.
      const d = partition.decor;
      for (const m of partition.mesures) {
        if (m.verrou === undefined) continue;
        const [gauche, droite] = [m.verrou.camera, m.verrou.camera + LARGEUR_ECRAN];
        for (const v of m.verrou.vagues) {
          for (const a of v.entrees) {
            if (typeof a.x !== 'string') continue;
            const xNe = resoudreX(a.x, m.verrou.camera);
            const xMur = xNe >= droite ? droite : gauche;
            const solArene = ySolSous(d, xMur);
            expect(solArene, `mur ${xMur} du verrou ${m.camX}`).not.toBe(-1);
            const [a0, a1] = [Math.min(xNe, xMur), Math.max(xNe, xMur)];
            for (let x = a0; x <= a1; x += 1) {
              const sol = ySolSous(d, x);
              if (sol === -1) continue;
              expect(sol, `sol sous x ${x}, entrée « ${a.x} » du verrou ${m.camX}`).toBe(solArene);
            }
          }
        }
      }
    },
  );
});
