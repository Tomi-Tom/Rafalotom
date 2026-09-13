/**
 * Le robot qui traverse un couloir, de bout en bout.
 *
 * Il est **réactif**, pas scripté : il lit l'état à chaque image et décide.
 * C'est ce qui le rend valable sur tous les niveaux sans qu'on écrive un
 * scénario par couloir — et c'est ce qui le distingue du pilote de
 * `pas.test.ts`, calibré pour une marche précise et gardé pour sa somme d'or.
 *
 * Il ne sait faire que ce qu'un joueur fait sans réfléchir : courir, sauter
 * un trou ou une caisse, se planter et tirer à plat. **Il ne lance pas de
 * grenade** : la mèche dure 90 images et rien ne freine la grenade au sol,
 * elle explose donc à 315 px d'un lancer à plat — bien au-delà de tout ce que
 * l'arène d'un verrou contient. Un niveau que ce robot ne finit pas est un
 * niveau qui demande de deviner, et c'est ce que `traversee.test.ts` dit.
 *
 * Il vit hors des tests parce que deux fichiers le partagent — la traversée
 * et la durée d'une partie — et qu'importer un `*.test.ts` depuis un autre
 * rejoue ses tests. Il n'importe aucun niveau : ils restent hors du paquet.
 */

import { BIT } from './contrat.js';
import { DECALAGE_TUILE, TUILE_DRAPEAU, drapeauTuile } from './decor.js';
import { GENRE } from './entites.js';
import { composerMot } from './entrees.js';
import { CHAMP, ETAT, entiteDe, lire } from './joueur.js';
import { camXPartie, creerPartie, pas, type Partie } from './pas.js';
import type { Partition } from './partition.js';
import { TUILE } from './reglages.js';

const D = 1 << BIT.droite;
const G = 1 << BIT.gauche;
const TIR = 1 << BIT.tir;
const SAUT = 1 << BIT.saut;
const PLANTE = 1 << BIT.verrou;

/** 180 s de jeu à 60 images : le plafond du banc de l'audit. */
export const PLAFOND_IMAGES = 60 * 180; // check-reglages: cent quatre-vingts secondes, pas la hauteur de l'écran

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
const ECART_MIN = 24; // check-reglages: un écart horizontal en pixels, pas la hauteur du personnage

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
      } else if (
        bute ||
        !solSous(p, px + TUILE * sens, py) ||
        !solSous(p, px + (TUILE + (TUILE >> 1)) * sens, py)
      ) {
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
