/**
 * Un robot traverse chaque couloir jouable, de bout en bout.
 *
 * `couloir.test.ts` valide la partition au curseur ; personne, avant ce
 * fichier, ne faisait **jouer** un niveau jusqu'à sa dernière mesure. C'est ce
 * qui a caché, derrière six cents tests verts, un saut tapoté trop court pour
 * le moindre bloc et un perchoir qui coupait la ligne de tir du verrou 1.
 *
 * Le robot est **réactif**, pas scripté : il lit l'état à chaque image et
 * décide. C'est ce qui le rend valable sur les trois niveaux sans qu'on
 * écrive un scénario par couloir — et c'est ce qui le distingue du pilote de
 * `pas.test.ts`, calibré pour une marche précise et gardé pour sa somme d'or.
 *
 * Il ne sait faire que ce qu'un joueur fait sans réfléchir : courir, sauter
 * un trou ou une caisse, se planter et tirer à plat. **Il ne lance pas de
 * grenade** : la mèche dure 90 images et rien ne freine la grenade au sol,
 * elle explose donc à 315 px d'un lancer à plat — bien au-delà de tout ce que
 * l'arène d'un verrou contient. Un niveau que ce robot ne finit pas est un
 * niveau qui demande de deviner, et c'est ce que le test doit dire.
 */

import { describe, expect, it } from 'vitest';

import { BIT } from './contrat.js';
import { DECALAGE_TUILE, TUILE_DRAPEAU, drapeauTuile } from './decor.js';
import { GENRE } from './entites.js';
import { composerMot } from './entrees.js';
import { CHAMP, ETAT, entiteDe, lire } from './joueur.js';
import couloir2 from './niveaux/couloir-02.json';
import couloir3 from './niveaux/couloir-03.json';
import couloir1 from './niveaux/couloir.json';
import { camXPartie, construireDecor, creerPartie, pas, type Partie } from './pas.js';
import { resoudreX, ySolSous, type Partition } from './partition.js';
import { LARGEUR_ECRAN } from './reglages.js';

const D = 1 << BIT.droite;
const G = 1 << BIT.gauche;
const TIR = 1 << BIT.tir;
const SAUT = 1 << BIT.saut;
const PLANTE = 1 << BIT.verrou;

/** 180 s de jeu à 60 images : le plafond du banc de l'audit. */
const PLAFOND_IMAGES = 60 * 180;

/**
 * Les balles au sol naissent à 19 px des pieds (`TABLE_BOUCHE`, code 2). C'est
 * la rangée qu'on sonde, et c'est la hauteur maximale d'une cible qu'un tir à
 * plat peut atteindre : au-delà, elle est **perchée** hors de portée.
 */
const HAUTEUR_BOUCHE = 19;
/** En deçà, la cible est en contrebas : le tir à plat lui passe au-dessus. */
const CONTREBAS = -12;
/**
 * En deçà, on est trop près pour la toucher : la balle naît devant la bouche,
 * au-delà de son corps. On recule d'abord.
 */
const ECART_MIN = 24;

const camFinDe = (p: Partition): number => p.mesures.find((m) => m.fin === true)?.camX ?? -1;

/** Aucune tuile solide entre la bouche à feu et la cible, sur la même rangée. */
function ligneClaire(p: Partie, xPx: number, yPx: number, ciblePx: number): boolean {
  const ty = (yPx - HAUTEUR_BOUCHE) >> DECALAGE_TUILE;
  const a = Math.min(xPx, ciblePx) >> DECALAGE_TUILE;
  const b = Math.max(xPx, ciblePx) >> DECALAGE_TUILE;
  for (let tx = a; tx <= b; tx += 1) {
    if ((drapeauTuile(p.decor, tx, ty) & TUILE_DRAPEAU.SOLIDE) !== 0) return false;
  }
  return true;
}

/** De quoi se poser sous ce point, à trois tuiles près : un trou, ou une marche. */
function solSous(p: Partie, xPx: number, yPx: number): boolean {
  const tx = xPx >> DECALAGE_TUILE;
  const ty = yPx >> DECALAGE_TUILE;
  for (let k = 0; k <= 2; k += 1) {
    if ((drapeauTuile(p.decor, tx, ty + k) & TUILE_DRAPEAU.SOLIDE) !== 0) return true;
  }
  return false;
}

export interface Traversee {
  issue: 'gagne' | 'perdu';
  /** Images jouées avant l'issue. */
  images: number;
  camX: number;
}

/**
 * Le robot tient droite et tir. Il saute quand le sol manque devant lui ou
 * quand il bute — jamais à l'aveugle — et tient le saut tant qu'il monte, pour
 * qu'il soit plein.
 *
 * Il ne devient tacticien qu'en arène, quand la caméra est verrouillée et
 * qu'un ennemi vit encore. Il choisit le plus proche de ceux qu'un tir à plat
 * peut atteindre — ou, à défaut, le plus proche tout court —, se tourne vers
 * lui (il peut être dans son dos, puisqu'il aura couru jusqu'au bord du
 * cadre), se plante et tire s'il est en vue ; trop près, il recule ; en
 * contrebas, il descend ; à couvert ou perché, il s'en approche et grimpe ce
 * qui le bloque. Rien d'autre : ni esquive, ni mémoire.
 */
export function traverser(partition: Partition, graine: number): Traversee {
  const p = creerPartie(partition, graine);
  const camFin = camFinDe(partition);
  const i0 = entiteDe(p.joueurs, 0);
  const entrees = Int32Array.of(0, 0);
  let xPrec = -1;
  let marchait = false;

  for (let n = 0; n < PLAFOND_IMAGES; n += 1) {
    const px = p.c.x[i0]! >> 8;
    const py = p.c.y[i0]! >> 8;
    const auSol = lire(p.joueurs, CHAMP.AU_SOL, 0) !== 0;
    const monte = p.c.vy[i0]! < 0;
    const bute = auSol && marchait && px === xPrec;
    xPrec = px;

    // L'ennemi vivant le plus proche, en distance horizontale, ceux à portée
    // d'un tir à plat d'abord.
    let cible = -1;
    let dx = 0;
    let dy = 0;
    let ciblePlate = false;
    for (let k = 0; k < p.c.genre.length; k += 1) {
      if (p.c.genre[k] !== GENRE.ENNEMI || p.c.pv[k]! <= 0) continue;
      const ecart = (p.c.x[k]! >> 8) - px;
      const hauteur = py - (p.c.y[k]! >> 8);
      const plate = hauteur <= HAUTEUR_BOUCHE;
      if (cible >= 0 && ciblePlate && !plate) continue;
      if (cible >= 0 && ciblePlate === plate && Math.abs(ecart) >= Math.abs(dx)) continue;
      cible = k;
      dx = ecart;
      dy = hauteur;
      ciblePlate = plate;
    }

    let tenu = TIR;
    /** Marcher d'un côté ; sauter, plein, si l'on bute ou si le sol manque. */
    const marcher = (vers: number): void => {
      tenu |= vers;
      const sens = vers === D ? 1 : -1;
      if (!auSol) {
        if (monte) tenu |= SAUT;
      } else if (bute || !solSous(p, px + 16 * sens, py) || !solSous(p, px + 24 * sens, py)) {
        tenu |= SAUT;
      }
    };

    if (p.camera.verrouille !== 0 && cible >= 0) {
      const vers = dx >= 0 ? D : G;
      const ecart = Math.abs(dx);
      const enVue = ciblePlate && dy >= CONTREBAS && ligneClaire(p, px, py, px + dx);
      if (!auSol) {
        // En l'air on garde le cap — planter les pieds ferait tomber à la
        // verticale — et le saut reste plein.
        marcher(vers);
      } else if (enVue) {
        if (ecart < ECART_MIN) marcher(dx >= 0 ? G : D);
        else tenu |= vers | PLANTE;
      } else {
        // En contrebas, à couvert ou perché : on s'en approche, et `marcher`
        // grimpe ce qui bloque.
        marcher(vers);
      }
    } else {
      marcher(D);
    }
    marchait = (tenu & (D | G)) !== 0 && (tenu & PLANTE) === 0;

    entrees[0] = composerMot(entrees[0]!, tenu, 0);
    pas(p, entrees);

    if (camFin >= 0 && camXPartie(p) >= camFin) {
      return { issue: 'gagne', images: n + 1, camX: camXPartie(p) };
    }
    if (p.c.etat[i0]! === ETAT.MORT && lire(p.joueurs, CHAMP.VIES, 0) === 0) {
      return { issue: 'perdu', images: n + 1, camX: camXPartie(p) };
    }
  }
  return { issue: 'perdu', images: PLAFOND_IMAGES, camX: camXPartie(p) };
}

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
