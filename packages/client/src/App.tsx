/**
 * Le montage du client, et une scène de démonstration remplie **à la main**.
 *
 * La simulation n'existe pas encore : `physique.ts` et le pantin s'écrivent en
 * parallèle. Ce fichier ne les attend pas, et c'est délibéré — sans un rendu
 * bête qui tourne au soir du premier jour, tout ce qui vient après se débogue à
 * l'aveugle, et l'on ne sait jamais si l'écran noir vient du moteur, de la
 * boucle, de la palette ou du contexte WebGL. La `ListeDessin` remplie ici est
 * donc une **fausse simulation** : quelques quadrilatères et disques animés par
 * un pas entier, qui parcourent exactement le même chemin que ce que le moteur
 * émettra. Le jour où `pas()` existe, il remplace `avancer()` et rien d'autre ne
 * bouge.
 *
 * Trois pièges sont tenus ici, dans l'ordre de gravité :
 *
 * 1. **`renderer.init()` est asynchrone.** Sous `<StrictMode>`, React monte,
 *    démonte et remonte avant que la première initialisation n'ait résolu. Sans
 *    drapeau de vivacité, on obtient deux contextes WebGL vivants dont un
 *    orphelin qui garde sa mémoire GPU. C'est plus grave que la double boucle
 *    `requestAnimationFrame`, parce que ça ne se voit pas.
 * 2. **Aucun singleton de module.** Peintre, atlas, liste, clavier et monde
 *    naissent dans l'effet et meurent avec lui. Une variable de module
 *    survivrait au démontage et fuirait à chaque remontage.
 * 3. **`WebGLRenderer`, jamais `Application`.** `Application` démarre son propre
 *    `Ticker`, c'est-à-dire une seconde boucle qu'on ne contrôle pas.
 */

import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { FileEvenements, ListeDessin } from '../../engine/src/contrat';
import { BIT, COUCHE, EVENEMENT, FORME, FRONT, NB_COUCHES } from '../../engine/src/contrat';
import { IDENTIFIANT, NOM_DU_JEU } from '../../engine/src/nom';
import { COULEUR } from '../../engine/src/palette';
import {
  CADENCE_DEBOUT,
  HAUTEUR_ECRAN,
  HAUTEUR_PERSONNAGE,
  LARGEUR_ECRAN,
  LONGUEUR_COULOIR,
  MAX_BALLES_JOUEUR,
  SUB,
  TUILE,
  UN,
  V_BALLE,
  VY_MAX_JOUEUR,
} from '../../engine/src/reglages';

import { jouerEvenements, reinitialiserAntiRepetition } from './audio/bruitages';
import { deverrouiller, reprendre, suspendre } from './audio/moteur';
import type { Mesure } from './boucle';
import { creerBoucle } from './boucle';
import { creerClavier } from './clavier';
import { creerTactile, estTactile } from './tactile';
import { decalagesParPlan } from './rendu/echelle';
import type { PeintreRendu } from './rendu/peintre';
import { creerPeintre } from './rendu/peintre';

// ─── La palette, par indices ────────────────────────────────────────────────
//
// La scène de démonstration nomme ses couleurs avec **celles du moteur**, et
// jamais autrement. Elle a longtemps compté en « teinte + niveau d'ombre » sur
// seize teintes de son cru : le moteur, lui, n'en a jamais eu que douze, et les
// deux numérotations ne se recouvraient pas — l'indice 1 valait « nuit » d'un
// côté et « blanc » de l'autre. Une maquette qui ment sur la couleur ne sert
// plus à déboguer l'écran, elle sert à le croire.
//
// La convention d'emploi vient de `palette.ts` et elle est respectée ici :
// 01-04 le décor, 05-07 le joueur, 08-09 l'adversaire, 10-11 les explosions.

const C_CIEL = COULEUR.NUIT;
/** Les trois plans montent en valeur avec la distance : perspective aérienne. */
const C_FOND3 = COULEUR.BRUME;
const C_FOND2 = COULEUR.BASALTE;
const C_FOND1 = COULEUR.ARDOISE;
const C_SOL = COULEUR.BASALTE;
const C_HERBE = COULEUR.ARDOISE;
const C_BLOC = COULEUR.BASALTE;
const C_ENNEMI = COULEUR.ROSE;
const C_ENNEMI_OEIL = COULEUR.GRENAT;
const C_COMBI = COULEUR.JADE;
const C_CASQUE = COULEUR.JADE_SOMBRE;
const C_PEAU = COULEUR.OS;
const C_ARME = COULEUR.CONTOUR;
const C_BALLE = COULEUR.OS;
const C_TIR_ENNEMI = COULEUR.ROSE;
const C_RAMASSABLE = COULEUR.JAUNE;
const C_EFFET = COULEUR.ORANGE;
const C_HUD = COULEUR.OS;
const C_HUD_VIDE = COULEUR.BASALTE;
/**
 * Le flash d'impact : c'est un **changement d'indice**, pas un `tint` — en Pixi
 * la teinte est un produit et ne sait qu'assombrir (arbitrage A1). `OS` est la
 * valeur la plus haute des douze, donc le blanc de cette palette.
 */
const C_FLASH = COULEUR.OS;

// ─── Les dimensions de la scène ─────────────────────────────────────────────

/** Le sol du couloir de démonstration : deux tuiles depuis le bas. */
const SOL = HAUTEUR_ECRAN - TUILE * 2;

/** Capacité de la liste : au-delà, on cesse d'émettre plutôt que de réallouer. */
const CAPACITE = 512;

/** Gravité et impulsion, en Q24.8 par image. 90 ≈ 0,35 px/img². */
const GRAVITE = 90;
const IMPULSION_SAUT = -6 * UN;
const V_MARCHE = 384; // 1,5 px/img

const NB_ENNEMIS = 5;
const PAS_ENNEMIS = 260;
const RENAISSANCE = 90;
const L_ENNEMI = 14;
const H_ENNEMI = HAUTEUR_PERSONNAGE - 4;

const NB_FLASHS = 8;
const VIE_FLASH = 6;
const NB_TIRS_ENNEMIS = 3;

/** Dose de traumatisme par événement, et sa décroissance par image. */
const TRAUMA_TIR = 36;
const TRAUMA_IMPACT = 150;
const TRAUMA_MAX = 255;
const TRAUMA_DECROISSANCE = 7;

/**
 * Les six directions de visée, en 1/256 de tour.
 *
 * Le pivot d'un quadrilatère est le centre de son arête haute : à l'angle 0 il
 * pend vers le bas. Un quart de tour dans le sens horaire (64) pointe donc vers
 * la gauche, et trois quarts (192) vers la droite. Ce n'est pas une convention
 * qu'on choisit, c'est celle que le contrat impose.
 */
const VISEE_DROITE = 192; // check-reglages: un angle en 1/256 de tour, pas l'ancre droite de la caméra
const VISEE_GAUCHE = 64;
const VISEE_HAUT_DROITE = 160;
const VISEE_HAUT_GAUCHE = 96;
const VISEE_BAS_DROITE = 224;
const VISEE_BAS_GAUCHE = 32;
/** La verticale pure : la croix seule sait la demander, le regard ne l'a pas. */
const VISEE_HAUT = 128;
const VISEE_BAS = 0;

/**
 * L'angle du bras par secteur de visée, indexé par `(vy + 1) * 3 + (vx + 1)`.
 *
 * Huit secteurs, plus une case morte au centre — elle n'est jamais lue, la
 * visée n'est jamais neutre : un personnage vise toujours quelque part.
 */
const ANGLE_PAR_SECTEUR: readonly number[] = [
  VISEE_HAUT_GAUCHE, VISEE_HAUT, VISEE_HAUT_DROITE,
  VISEE_GAUCHE, VISEE_DROITE, VISEE_DROITE,
  VISEE_BAS_GAUCHE, VISEE_BAS, VISEE_BAS_DROITE,
];

/**
 * La vitesse d'une balle en diagonale : 2048 / √2, écrit en dur.
 *
 * Même **norme** qu'un tir sur un axe, sinon les diagonales seraient plus
 * rapides d'un facteur 1,41 — et aucune racine à l'exécution, la valeur est un
 * entier connu d'avance.
 */
const V_BALLE_DIAG = 1448;

// ─── La liste de dessin ─────────────────────────────────────────────────────

/**
 * Structure de tableaux, allouée une fois. Un tableau frais d'objets par image,
 * c'est trente-six mille allocations par seconde ; ici on remet `nb` à zéro.
 */
function creerListe(): ListeDessin {
  return {
    nb: 0,
    forme: new Uint8Array(CAPACITE),
    x: new Int32Array(CAPACITE),
    y: new Int32Array(CAPACITE),
    largeur: new Int32Array(CAPACITE),
    hauteur: new Int32Array(CAPACITE),
    angle: new Int32Array(CAPACITE),
    couleur: new Uint8Array(CAPACITE),
    alpha: new Uint8Array(CAPACITE),
    debutCouche: new Int32Array(NB_COUCHES),
  };
}

function creerFile(): FileEvenements {
  return {
    nb: 0,
    type: new Uint8Array(CAPACITE),
    x: new Int32Array(CAPACITE),
    y: new Int32Array(CAPACITE),
    force: new Uint8Array(CAPACITE),
  };
}

/** Ouvre une couche : l'ordre d'émission **est** l'ordre de dessin, on ne trie pas. */
function ouvrir(l: ListeDessin, couche: number): void {
  l.debutCouche[couche] = l.nb;
}

function poser(
  l: ListeDessin,
  forme: number,
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  angle: number,
  couleur: number,
  alpha: number,
): void {
  const i = l.nb;
  if (i >= CAPACITE) return;
  l.forme[i] = forme;
  // Le contrat le dit : coin haut-gauche, en pixels d'écran **entiers**. Le
  // pivot (centre de l'arête haute) est l'affaire du peintre.
  l.x[i] = x;
  l.y[i] = y;
  l.largeur[i] = largeur;
  l.hauteur[i] = hauteur;
  l.angle[i] = angle;
  l.couleur[i] = couleur;
  l.alpha[i] = alpha;
  l.nb = i + 1;
}

/** Un quadrilatère droit, le cas courant : ni rotation, ni transparence. */
function quad(l: ListeDessin, x: number, y: number, la: number, h: number, c: number): void {
  poser(l, FORME.quad, x, y, la, h, 0, c, 255);
}

// ─── Le faux monde ──────────────────────────────────────────────────────────

interface Monde {
  t: number;
  xQ: number;
  yQ: number;
  vxQ: number;
  vyQ: number;
  auSol: boolean;
  /** +1 vers la droite, −1 vers la gauche. */
  regard: number;
  /** Angle de visée en 1/256 de tour. 0 pointe vers le bas (pivot en haut). */
  visee: number;
  /** Le secteur de visée, en composantes entières. `y` croît vers le bas. */
  viseeX: number;
  viseeY: number;
  phase: number;
  rechargeur: number;
  traumatisme: number;
  camXQ: number;
  camYQ: number;
  readonly balleX: Int32Array;
  readonly balleY: Int32Array;
  readonly balleV: Int32Array;
  readonly balleVy: Int32Array;
  readonly balleVie: Int32Array;
  readonly ennemiX: Int32Array;
  readonly ennemiMort: Int32Array;
  readonly flashX: Int32Array;
  readonly flashY: Int32Array;
  readonly flashVie: Int32Array;
}

function creerMonde(): Monde {
  const m: Monde = {
    t: 0,
    xQ: (LARGEUR_ECRAN >> 1) * UN,
    yQ: SOL * UN,
    vxQ: 0,
    vyQ: 0,
    auSol: true,
    regard: 1,
    visee: VISEE_DROITE,
    viseeX: 1,
    viseeY: 0,
    phase: 0,
    rechargeur: 0,
    traumatisme: 0,
    camXQ: 0,
    camYQ: 0,
    balleX: new Int32Array(MAX_BALLES_JOUEUR),
    balleY: new Int32Array(MAX_BALLES_JOUEUR),
    balleV: new Int32Array(MAX_BALLES_JOUEUR),
    balleVy: new Int32Array(MAX_BALLES_JOUEUR),
    balleVie: new Int32Array(MAX_BALLES_JOUEUR),
    ennemiX: new Int32Array(NB_ENNEMIS),
    ennemiMort: new Int32Array(NB_ENNEMIS),
    flashX: new Int32Array(NB_FLASHS),
    flashY: new Int32Array(NB_FLASHS),
    flashVie: new Int32Array(NB_FLASHS),
  };
  // Le premier ennemi est **dans le cadre de départ** : une démonstration où il
  // faut marcher trente secondes pour voir une cible ne démontre rien.
  for (let i = 0; i < NB_ENNEMIS; i += 1) {
    m.ennemiX[i] = (LARGEUR_ECRAN >> 1) + TUILE * 6 + i * PAS_ENNEMIS;
  }
  return m;
}

/**
 * Un pseudo-hasard **entier**, fonction de la position dans le monde.
 *
 * Les plans de fond ne peuvent pas tirer au sort à chaque image : la colline
 * changerait de hauteur à chaque pas de caméra. On la calcule donc à partir de
 * son propre indice, ce qui la rend stable sans rien mémoriser.
 */
function motif(k: number): number {
  let h = (k * 0x9e3779b1) | 0;
  h ^= h >>> 15;
  h = (h * 0x85ebca6b) | 0;
  h ^= h >>> 13;
  return (h >>> 0) % 1000;
}

function emettre(f: FileEvenements, type: number, x: number, y: number, force: number): void {
  if (f.nb >= CAPACITE) return;
  const i = f.nb;
  f.type[i] = type;
  f.x[i] = x;
  f.y[i] = y;
  f.force[i] = force;
  f.nb = i + 1;
}

function ajouterFlash(m: Monde, x: number, y: number): void {
  for (let i = 0; i < NB_FLASHS; i += 1) {
    if (m.flashVie[i]! > 0) continue;
    m.flashX[i] = x;
    m.flashY[i] = y;
    m.flashVie[i] = VIE_FLASH;
    return;
  }
}

/**
 * Un pas de la fausse simulation : **entier de bout en bout**, et sans horloge.
 *
 * C'est la place exacte que prendra `pas(sim, entrees)` du moteur. Rien ici ne
 * connaît le temps réel : la boucle décide combien de fois appeler, et le rendu
 * n'a jamais son mot à dire.
 */
function avancer(m: Monde, entrees: Int32Array, f: FileEvenements): void {
  const mot = entrees[0]!;
  const tenu = mot & 255;
  const front = (mot >> FRONT) & 255;

  const droite = (tenu >> BIT.droite) & 1;
  const gauche = (tenu >> BIT.gauche) & 1;
  const haut = (tenu >> BIT.haut) & 1;
  const bas = (tenu >> BIT.bas) & 1;

  const verrou = (tenu >> BIT.verrou) & 1;

  // Déplacement. Le verrou fige les pieds — `vx := 0` inconditionnellement — et
  // il fige le sens : presser Gauche verrouillé face à droite tire en arrière
  // sans se retourner ni reculer. C'est toute la mécanique du verrouillage, et
  // elle tient bien en trois lignes (spécification 03).
  m.vxQ = verrou ? 0 : (droite - gauche) * V_MARCHE;
  if (!verrou && droite !== gauche) m.regard = droite ? 1 : -1;

  if (((front >> BIT.saut) & 1) === 1 && m.auSol) {
    m.vyQ = IMPULSION_SAUT;
    m.auSol = false;
    emettre(f, EVENEMENT.saut, (m.xQ - m.camXQ) >> SUB, (m.yQ - m.camYQ) >> SUB, 128);
  }

  m.vyQ = Math.min(m.vyQ + GRAVITE, VY_MAX_JOUEUR);
  m.xQ += m.vxQ;
  m.yQ += m.vyQ;

  if (m.xQ < 0) m.xQ = 0;
  const droiteMax = (LONGUEUR_COULOIR - 1) * UN;
  if (m.xQ > droiteMax) m.xQ = droiteMax;

  if (m.yQ >= SOL * UN) {
    if (!m.auSol) ajouterFlash(m, (m.xQ - m.camXQ) >> SUB, SOL);
    m.yQ = SOL * UN;
    m.vyQ = 0;
    m.auSol = true;
  }

  // La visée, en huit secteurs : c'est la croix qui la donne, pas le regard.
  // Sans direction tenue on vise devant soi — la visée n'est jamais neutre.
  // Vers le bas ne compte qu'en l'air : au sol, ce serait l'accroupissement.
  const viseeX = droite - gauche;
  const viseeY = haut ? -1 : (bas && !m.auSol ? 1 : 0);
  m.viseeX = viseeX === 0 && viseeY === 0 ? m.regard : viseeX;
  m.viseeY = viseeY;
  m.visee = ANGLE_PAR_SECTEUR[(m.viseeY + 1) * 3 + (m.viseeX + 1)]!;

  // Le cycle de marche n'avance que lorsqu'on marche : sinon le pantin
  // pédalerait sur place, ce que l'œil attrape immédiatement.
  if (m.auSol && m.vxQ !== 0) m.phase += 1;
  else if (m.auSol) m.phase = 0;

  // Le tir
  if (m.rechargeur > 0) m.rechargeur -= 1;
  if (((tenu >> BIT.tir) & 1) === 1 && m.rechargeur === 0) {
    for (let i = 0; i < MAX_BALLES_JOUEUR; i += 1) {
      if (m.balleVie[i]! > 0) continue;
      // La bouche à feu suit le secteur de visée : sans ça, un tir en diagonale
      // sortirait du flanc du pantin et le geste ne se lirait pas.
      const diagonale = m.viseeX !== 0 && m.viseeY !== 0;
      const norme = diagonale ? V_BALLE_DIAG : V_BALLE;
      m.balleX[i] = m.xQ + m.viseeX * (TUILE >> 1) * UN;
      m.balleY[i] = m.yQ - ((HAUTEUR_PERSONNAGE * 3) >> 2) * UN + m.viseeY * (TUILE >> 1) * UN;
      m.balleV[i] = m.viseeX * norme;
      m.balleVy[i] = m.viseeY * norme;
      m.balleVie[i] = LARGEUR_ECRAN >> 3;
      break;
    }
    m.rechargeur = CADENCE_DEBOUT;
    m.traumatisme = Math.min(TRAUMA_MAX, m.traumatisme + TRAUMA_TIR);
    emettre(f, EVENEMENT.tir, (m.xQ - m.camXQ) >> SUB, (m.yQ - m.camYQ) >> SUB, 160);
  }

  // Les balles, et le seul test de collision de la démonstration
  for (let i = 0; i < MAX_BALLES_JOUEUR; i += 1) {
    if (m.balleVie[i]! <= 0) continue;
    m.balleVie[i] = m.balleVie[i]! - 1;
    m.balleX[i] = m.balleX[i]! + m.balleV[i]!;
    m.balleY[i] = m.balleY[i]! + m.balleVy[i]!;
    const bx = m.balleX[i]! >> SUB;
    const by = m.balleY[i]! >> SUB;
    for (let e = 0; e < NB_ENNEMIS; e += 1) {
      if (m.ennemiMort[e]! > 0) continue;
      const ex = m.ennemiX[e]!;
      if (bx < ex - (L_ENNEMI >> 1) || bx > ex + (L_ENNEMI >> 1)) continue;
      // Une balle tirée en l'air ne doit pas tuer à travers le plafond : la
      // hauteur compte maintenant qu'elle en a une.
      if (by < SOL - H_ENNEMI || by > SOL) continue;
      m.ennemiMort[e] = RENAISSANCE;
      m.balleVie[i] = 0;
      m.traumatisme = Math.min(TRAUMA_MAX, m.traumatisme + TRAUMA_IMPACT);
      ajouterFlash(m, ex - (m.camXQ >> SUB), SOL - (H_ENNEMI >> 1));
      emettre(f, EVENEMENT.impact, ex - (m.camXQ >> SUB), SOL - (H_ENNEMI >> 1), 200);
      break;
    }
  }

  for (let e = 0; e < NB_ENNEMIS; e += 1) {
    if (m.ennemiMort[e]! > 0) m.ennemiMort[e] = m.ennemiMort[e]! - 1;
  }
  for (let i = 0; i < NB_FLASHS; i += 1) {
    if (m.flashVie[i]! > 0) m.flashVie[i] = m.flashVie[i]! - 1;
  }

  // La caméra suit sans zone morte : ce n'est pas la caméra du jeu, c'est un
  // décor qui défile pour prouver que la parallaxe arrondit plan par plan.
  const cible = m.xQ - (LARGEUR_ECRAN >> 1) * UN;
  const camMax = (LONGUEUR_COULOIR - LARGEUR_ECRAN) * UN;
  m.camXQ = cible < 0 ? 0 : cible > camMax ? camMax : cible;

  if (m.traumatisme > 0) m.traumatisme = Math.max(0, m.traumatisme - TRAUMA_DECROISSANCE);
  m.t += 1;
}

// ─── La composition de l'image ──────────────────────────────────────────────

/** Le balancement des jambes, en 1/256 de tour, sur huit temps. */
const CYCLE_JAMBES = [0, 11, 18, 11, 0, -11, -18, -11];

/**
 * Remplit la liste de dessin, couche par couche, dans l'ordre de dessin.
 *
 * Tout est déjà en pixels d'écran entiers, caméra soustraite : c'est le contrat.
 * Le peintre ne trie pas, ne calcule pas, ne décide pas.
 */
function composer(m: Monde, l: ListeDessin, decX: Int32Array, decY: Int32Array): void {
  l.nb = 0;
  decalagesParPlan(m.camXQ, m.camYQ, decX, decY);

  // 0 — le ciel, en coordonnées écran : il ne défile pas.
  ouvrir(l, COUCHE.ciel);
  quad(l, 0, 0, LARGEUR_ECRAN, HAUTEUR_ECRAN, C_CIEL);

  // 1..3 — trois plans de fond, chacun avec son propre arrondi.
  peindrePlan(l, COUCHE.fond3, decX[COUCHE.fond3]!, 96, 36, 60, C_FOND3);
  peindrePlan(l, COUCHE.fond2, decX[COUCHE.fond2]!, 64, 28, 44, C_FOND2);
  peindrePlan(l, COUCHE.fond1, decX[COUCHE.fond1]!, 40, 12, 26, C_FOND1);

  // 4 — le décor : une rangée de tuiles et quelques perchoirs.
  ouvrir(l, COUCHE.decor);
  const dec = decX[COUCHE.decor]!;
  quad(l, 0, SOL, LARGEUR_ECRAN, HAUTEUR_ECRAN - SOL, C_SOL);
  for (let x = -(dec % TUILE); x < LARGEUR_ECRAN; x += TUILE) {
    quad(l, x, SOL, TUILE - 1, 2, C_HERBE);
  }
  for (let k = 0; k < NB_ENNEMIS + 2; k += 1) {
    const monde = k * PAS_ENNEMIS + (motif(k) % LARGEUR_ECRAN);
    const px = monde - dec;
    if (px < -TUILE * 3 || px > LARGEUR_ECRAN) continue;
    quad(l, px, SOL - HAUTEUR_PERSONNAGE - TUILE, TUILE * 3, TUILE >> 1, C_BLOC);
  }

  // 5 — les ramassables, qui flottent : une oscillation entière, pas un sinus.
  ouvrir(l, COUCHE.ramassables);
  for (let k = 0; k < NB_ENNEMIS; k += 1) {
    const px = k * PAS_ENNEMIS + (TUILE << 2) - dec;
    if (px < -TUILE || px > LARGEUR_ECRAN) continue;
    const flot = ((m.t + k * 9) >> 3) & 3;
    poser(l, FORME.disque, px, SOL - TUILE - flot, 6, 6, 0, C_RAMASSABLE, 255);
  }

  // 6 — les ennemis. Un mort est un flash blanc : un indice de palette, rien de plus.
  ouvrir(l, COUCHE.ennemis);
  for (let e = 0; e < NB_ENNEMIS; e += 1) {
    const px = m.ennemiX[e]! - dec;
    if (px < -L_ENNEMI || px > LARGEUR_ECRAN) continue;
    const mort = m.ennemiMort[e]!;
    if (mort > RENAISSANCE - 4) {
      quad(l, px - (L_ENNEMI >> 1), SOL - H_ENNEMI, L_ENNEMI, H_ENNEMI, C_FLASH);
      continue;
    }
    if (mort > 0) continue;
    const dodelinement = ((m.t + e * 7) >> 4) & 1;
    quad(l, px - (L_ENNEMI >> 1), SOL - H_ENNEMI + dodelinement, L_ENNEMI, H_ENNEMI, C_ENNEMI);
    quad(l, px - 2, SOL - H_ENNEMI + 3 + dodelinement, 4, 3, C_ENNEMI_OEIL);
  }

  // 7 — les projectiles alliés.
  ouvrir(l, COUCHE.projectilesAllies);
  for (let i = 0; i < MAX_BALLES_JOUEUR; i += 1) {
    if (m.balleVie[i]! <= 0) continue;
    const px = (m.balleX[i]! >> SUB) - dec;
    const py = m.balleY[i]! >> SUB;
    poser(l, FORME.disque, px - 2, py - 2, 5, 5, 0, C_BALLE, 255);
  }

  // 8 — le pantin, sept pièces. Le pivot d'un quadrilatère est le centre de son
  // arête haute : une jambe tourne donc autour de sa hanche sans un seul calcul.
  ouvrir(l, COUCHE.joueur);
  peindrePantin(m, l, dec);

  // 9 — les projectiles ennemis, au-dessus de tout ce qui est vivant : dans un
  // jeu où l'on meurt en un coup, ne pas voir ce qui vous tue est impardonnable.
  ouvrir(l, COUCHE.projectilesEnnemis);
  for (let k = 0; k < NB_TIRS_ENNEMIS; k += 1) {
    const px = LARGEUR_ECRAN - ((m.t * 2 + k * 130) % (LARGEUR_ECRAN + TUILE * 4));
    poser(l, FORME.disque, px, SOL - HAUTEUR_PERSONNAGE - k * 9, 4, 4, 0, C_TIR_ENNEMI, 255);
  }

  // 10 — les effets, en fusion additive (posée une fois par le peintre).
  ouvrir(l, COUCHE.effets);
  for (let i = 0; i < NB_FLASHS; i += 1) {
    const vie = m.flashVie[i]!;
    if (vie <= 0) continue;
    const taille = 3 + vie * 2;
    poser(
      l,
      FORME.disque,
      m.flashX[i]! - (taille >> 1),
      m.flashY[i]! - (taille >> 1),
      taille,
      taille,
      0,
      C_EFFET,
      (vie * 255) / VIE_FLASH,
    );
  }

  // 11 — l'interface, en coordonnées écran : elle ne tremble jamais.
  ouvrir(l, COUCHE.interface);
  for (let i = 0; i < 3; i += 1) poser(l, FORME.disque, 6 + i * 9, 6, 6, 6, 0, C_ENNEMI, 255);
  for (let i = 0; i < MAX_BALLES_JOUEUR; i += 1) {
    const reste = m.balleVie[i]! > 0 ? C_HUD_VIDE : C_HUD;
    quad(l, LARGEUR_ECRAN - 8 - i * 5, 6, 3, 7, reste);
  }
}

/** Un plan de fond répétable : des créneaux dont la hauteur ne dépend que de leur indice. */
function peindrePlan(
  l: ListeDessin,
  couche: number,
  decalage: number,
  pas: number,
  hMin: number,
  hMax: number,
  couleur: number,
): void {
  ouvrir(l, couche);
  const premier = Math.floor(decalage / pas) - 1;
  for (let k = premier; k * pas - decalage < LARGEUR_ECRAN; k += 1) {
    const h = hMin + (motif(k) % (hMax - hMin));
    quad(l, k * pas - decalage, SOL - h, pas + 1, h, couleur);
  }
}

/** Sept pièces : deux jambes, un torse, deux bras, une tête, une arme. */
function peindrePantin(m: Monde, l: ListeDessin, dec: number): void {
  const px = (m.xQ >> SUB) - dec;
  const py = m.yQ >> SUB;

  const hanche = py - (HAUTEUR_PERSONNAGE >> 1);
  const epaule = py - ((HAUTEUR_PERSONNAGE * 3) >> 2);
  const tete = py - HAUTEUR_PERSONNAGE + 3;
  const jambe = HAUTEUR_PERSONNAGE >> 1;

  let gauche: number;
  let droite: number;
  if (!m.auSol) {
    gauche = -18;
    droite = 13;
  } else if (m.vxQ !== 0) {
    const i = (m.phase >> 2) & 7;
    gauche = CYCLE_JAMBES[i]!;
    droite = CYCLE_JAMBES[(i + 4) & 7]!;
  } else {
    gauche = 0;
    droite = 0;
  }

  // Jambes (pivot : la hanche)
  poser(l, FORME.quad, px - 3, hanche, 3, jambe, gauche, C_COMBI, 255);
  poser(l, FORME.quad, px, hanche, 3, jambe, droite, C_COMBI, 255);
  // Torse
  quad(l, px - 4, epaule, 8, hanche - epaule + 2, C_COMBI);
  // Bras arrière, puis l'arme, puis le bras avant : l'ordre d'émission est
  // l'ordre de dessin, et c'est ce qui met la main devant le canon.
  poser(l, FORME.quad, px - 1, epaule + 1, 3, 9, m.visee - 6, C_COMBI, 255);
  poser(l, FORME.quad, px - 1, epaule + 2, 3, TUILE - 5, m.visee, C_ARME, 255);
  poser(l, FORME.quad, px - 1, epaule + 1, 3, 8, m.visee, C_PEAU, 255);
  // Tête : un disque, plus un casque qui dit dans quel sens on regarde.
  poser(l, FORME.disque, px - 4, tete - 4, 8, 8, 0, C_PEAU, 255);
  quad(l, px - 4 + (m.regard > 0 ? 2 : 0), tete - 5, 6, 3, C_CASQUE);
}

// ─── Le pont de mesure ──────────────────────────────────────────────────────

/**
 * `window.__<nom>` : la seule porte de sortie du deuxième jour.
 *
 * La clef se **dérive** du nom de travail au lieu d'être recopiée — sinon
 * l'isolement du nom ne tiendrait qu'à moitié, et c'est toujours la deuxième
 * écriture qu'on oublie de changer.
 */
const CLEF_GLOBALE = `__${IDENTIFIANT}`;

interface Pont {
  mesurer(nbImages?: number): Promise<Mesure>;
  /** Le mot de seize bits du dernier pas — la seule façon d'auditer une entrée. */
  motEntree(): number;
  readonly nom: string;
}

const IMAGES_MESUREES = 300;

// ─── Le composant ───────────────────────────────────────────────────────────

export function App(): ReactElement {
  const conteneur = useRef<HTMLDivElement>(null);
  const hoteTactile = useRef<HTMLDivElement>(null);
  const pause = useRef<((v: boolean) => void) | null>(null);
  const [son, setSon] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const portraitRef = useRef(false);
  /**
   * Évalué une fois, au montage : la nature du pointeur ne change pas en cours
   * de partie, et les deux voiles doivent dire à ce joueur-là ce qu'il a sous
   * les doigts — annoncer les flèches du clavier à quelqu'un qui tient un
   * téléphone, c'est l'envoyer chercher un clavier qui n'existe pas.
   */
  const [auDoigt] = useState(estTactile);

  /** Le déverrouillage audio doit être **synchrone** dans le geste : sur iOS, une
   * continuation asynchrone perd le jeton et le son reste muet, sans erreur. */
  const activerSon = useCallback(() => {
    deverrouiller();
    setSon(true);
  }, []);

  useEffect(() => {
    const hote = conteneur.current;
    if (!hote) return;

    // Le drapeau de vivacité, et la raison d'être de tout ce bloc : `creerPeintre`
    // contient un `await renderer.init()`. Le démontage de `<StrictMode>` survient
    // pendant cette attente, et sans ce drapeau on garde deux contextes WebGL.
    let vivant = true;
    let peintre: PeintreRendu | null = null;

    /** Dernière image d'affichage où la manette a été sondée. */
    let sondee = -1;

    const liste = creerListe();
    const evenements = creerFile();
    const monde = creerMonde();
    const entrees = new Int32Array(1);
    const decX = new Int32Array(NB_COUCHES);
    const decY = new Int32Array(NB_COUCHES);
    // Le tactile est une troisième source de bits, au même titre que la manette :
    // il entre dans le clavier, qui reste le seul à composer le mot. Sur un
    // appareil non tactile il vaut `null`, et rien ne change.
    const tactile = hoteTactile.current ? creerTactile(hoteTactile.current) : null;
    const clavier = creerClavier(tactile ?? undefined);

    const boucle = creerBoucle({
      pas: () => {
        if (sondee !== boucle.noImage) {
          // La manette ne s'échantillonne qu'une fois par image d'affichage :
          // il n'existe aucun moyen de la lire plus vite.
          clavier.sonder();
          sondee = boucle.noImage;
        }
        clavier.remplir(entrees);
        avancer(monde, entrees, evenements);
      },
      dessiner: (noImage) => {
        if (!peintre) return;
        composer(monde, liste, decX, decY);
        peintre.poserSecousse(monde.traumatisme, noImage);
        peintre.peindre(liste);
        jouerEvenements(evenements, noImage);
        evenements.nb = 0;
      },
      surPause: (enPause) => {
        // On ne joue pas derrière un voile, et l'anti-répétition repart de zéro :
        // au retour, l'horloge d'images a sauté.
        if (enPause) {
          suspendre();
          clavier.toutRelacher();
          tactile?.toutRelacher();
        } else {
          reprendre();
          reinitialiserAntiRepetition();
        }
      },
    });
    pause.current = (v) => boucle.mettreEnPause(v);

    const pont: Pont = {
      mesurer: (nbImages = IMAGES_MESUREES) => boucle.mesurer(nbImages),
      // Le mot d'entrée du dernier pas. Il existe pour une raison précise : la
      // scène de démonstration ne consomme pas encore tous les bits — la
      // grenade n'a rien à faire exploser tant que le moteur n'est pas branché.
      // Sans cette fenêtre, une commande tactile ne serait vérifiable que par
      // ce qu'elle fait bouger à l'écran, donc pas vérifiable du tout.
      motEntree: () => entrees[0]!,
      nom: NOM_DU_JEU,
    };
    (window as unknown as Record<string, unknown>)[CLEF_GLOBALE] = pont;

    void (async () => {
      const p = await creerPeintre(hote);
      if (!vivant) {
        // Le démontage a eu lieu pendant l'initialisation : on jette ce qu'on
        // vient de recevoir, contexte WebGL compris.
        p.detruire();
        return;
      }
      peintre = p;
      boucle.demarrer();
      if (portraitRef.current) boucle.mettreEnPause(true);
    })();

    return () => {
      vivant = false;
      boucle.arreter();
      clavier.detruire();
      tactile?.detruire();
      peintre?.detruire();
      peintre = null;
      pause.current = null;
      suspendre();
      delete (window as unknown as Record<string, unknown>)[CLEF_GLOBALE];
    };
  }, []);

  // Le voile invite à cliquer, mais un joueur qui saisit tout de suite les
  // flèches ne cliquera jamais : il jouerait alors muet, derrière un voile,
  // sans comprendre pourquoi. N'importe quel geste vaut donc déverrouillage.
  useEffect(() => {
    if (son) return;
    const surGeste = (): void => {
      deverrouiller();
      setSon(true);
    };
    window.addEventListener('keydown', surGeste, { once: true });
    window.addEventListener('pointerdown', surGeste, { once: true });
    return () => {
      window.removeEventListener('keydown', surGeste);
      window.removeEventListener('pointerdown', surGeste);
    };
  }, [son]);

  useEffect(() => {
    const requete = window.matchMedia('(orientation: portrait)');
    const appliquer = (): void => {
      portraitRef.current = requete.matches;
      setPortrait(requete.matches);
      pause.current?.(requete.matches);
    };
    appliquer();
    requete.addEventListener('change', appliquer);
    return () => requete.removeEventListener('change', appliquer);
  }, []);

  return (
    <div className="cadre">
      <div className="scene" ref={conteneur} />
      {/*
        L'hôte des commandes tactiles. Il est **après** la scène et avant les
        voiles : au-dessus du canvas, en dessous de tout ce qui bloque le jeu.
        Sur un appareil non tactile il reste vide, et `pointer-events: none` le
        rend rigoureusement inexistant pour la souris.
      */}
      <div className="tactile-hote" ref={hoteTactile} />
      {!son && !portrait && (
        <button type="button" className="voile" onClick={activerSon}>
          <span className="voile__titre">{NOM_DU_JEU}</span>
          <span className="voile__ligne">
            {auDoigt ? 'Touchez l’écran pour activer le son' : 'Cliquez pour activer le son'}
          </span>
          <span className="voile__ligne voile__ligne--pale">
            {auDoigt
              ? 'Pouce gauche : courir et viser · TIR · SAUT · VERR fige les pieds'
              : 'Flèches ou ZQSD · X ou J : tirer · C ou K : sauter'}
          </span>
        </button>
      )}
      {portrait && (
        <div className="voile voile--portrait">
          <span className="voile__titre">Tournez l’appareil</span>
          <span className="voile__ligne voile__ligne--pale">
            {/*
              Le voile tient toujours, et pour une raison qui n'a pas changé :
              l'image fait 320×180. En portrait, elle occuperait le quart haut
              de l'écran et les deux pouces se poseraient dessus. En paysage,
              elle prend presque tout, et les commandes ne mordent que sur les
              coins bas. Seule la phrase change : on ne recommande plus un
              clavier à quelqu'un qui tient un téléphone.
            */}
            {auDoigt
              ? 'Les commandes tactiles apparaissent en paysage'
              : 'Clavier ou manette recommandés'}
          </span>
        </div>
      )}

      {/*
        Le pied de page, en DOM et au-dessus des voiles.
        Il vit dans la bande noire du letterboxing, hors de l'image, et jamais
        dans la scène : un lien peint dans le canvas n'aurait ni curseur, ni
        focus clavier, ni menu contextuel — il ne serait plus un lien.
        Il est **après** les voiles dans l'ordre du DOM pour rester cliquable
        derrière celui qui déverrouille le son, sans quoi la seule sortie du jeu
        serait inaccessible tant qu'on n'a pas cliqué ailleurs.
      */}
      <footer className="pied">
        <a
          className="pied__lien"
          href="https://arcade.tombp.fr"
          title="Retour au hub des mini-jeux"
        >
          Arcade
        </a>
        <span className="pied__signature">
          fait par{' '}
          {/* Nouvel onglet : la partie n'a ni sauvegarde ni reprise, quitter la
              page en pleine course la perdrait entière. */}
          <a
            className="pied__lien"
            href="https://www.tombp.fr"
            target="_blank"
            rel="noreferrer"
            title="Le site de Tomi-Tom (nouvel onglet)"
          >
            Tomi-Tom
          </a>
        </span>
      </footer>
    </div>
  );
}
