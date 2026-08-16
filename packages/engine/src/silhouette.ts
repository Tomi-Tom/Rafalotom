/**
 * La silhouette : les longueurs, les largeurs, les couleurs, et la cinématique
 * directe qui les met en place.
 *
 * Un personnage n'est pas une image : c'est un squelette de onze longueurs et un
 * vecteur de douze entiers (voir `pose.ts`). Ce fichier fait le pont entre les
 * deux — il rend, pour une pose donnée, les quinze points d'attache dans le
 * repère local, **face à droite**, origine au sol entre les pieds.
 *
 * Trois choses valent d'être dites avant de lire les nombres.
 *
 * **La direction est une négation, pas une table.** Tout est calculé face à
 * droite ; aller à gauche, c'est nier les `x` locaux à l'émission. Cela divise
 * par deux la surface de test, supprime toute table miroir, et fait qu'un recul
 * de tir écrit une seule fois part dans le bon sens des deux côtés.
 *
 * **Les pieds tombent au sol tout seuls.** La règle est
 * `hanche = cuisse + tibia + 1 px` : jambe tendue et verticale, la cheville
 * atterrit exactement à −1 px, et l'épaisseur du pied comble ce pixel. Ce n'est
 * pas une coïncidence à réajuster à chaque réglage, c'est une identité — d'où le
 * test qui la vérifie sur le squelette plutôt que sur une capture d'écran.
 *
 * **Rien n'est approximé à l'exécution.** Une rotation coûte deux lectures dans
 * `SIN` et deux multiplications en Q24.8 ; il n'y a ni sinus, ni racine, ni
 * flottant dans ce fichier. C'est ce qui rend la position d'apparition d'une
 * balle rejouable au bit près sur deux machines.
 */

import type { Fixe } from './contrat.js';
import { fmul, fx } from './fixe.js';
import { COULEUR, TEINTE } from './palette.js';
import { A } from './pose.js';
import { SIN, TABLE_REPOS } from './poses.js';
import { UN } from './reglages.js';

// ─── Les segments et les points ─────────────────────────────────────────────

/**
 * Les neuf segments, dans l'ordre où `largeurs` les range : deux demi-largeurs
 * par segment, base puis pointe, en Q24.8.
 *
 * Un membre de moins de 1,5 px de large disparaît à 320×180 : ces nombres sont
 * épais et contrastés, et c'est délibéré.
 */
export const SEG = {
  CUISSE: 0,
  TIBIA: 1,
  PIED: 2,
  BRAS: 3,
  AVANT_BRAS: 4,
  TORSE: 5,
  TABLIER: 6,
  ARME: 7,
  VISIERE: 8,
} as const;

export const NB_SEGMENTS = 9;

/** Décalages dans `largeurs` : `largeurs[SEG.X * 2 + BASE | POINTE]`. */
export const BASE = 0;
export const POINTE = 1;

/**
 * Les quinze points d'attache, dans l'ordre où la cinématique les calcule.
 *
 * `N` est le membre proche, dessiné devant ; `F` le membre éloigné, reculé d'un
 * pixel en `x` — une profondeur feinte qui coûte une soustraction.
 */
export const PT = {
  BASSIN: 0,
  EPAULE: 1,
  TETE: 2,
  GENOU_N: 3,
  CHEVILLE_N: 4,
  ORTEIL_N: 5,
  GENOU_F: 6,
  CHEVILLE_F: 7,
  ORTEIL_F: 8,
  COUDE_N: 9,
  POIGNET_N: 10,
  BOUCHE: 11,
  COUDE_F: 12,
  POIGNET_F: 13,
  TABLIER: 14,
} as const;

export const NB_POINTS = 15;

/**
 * Le squelette : onze longueurs, des largeurs, trois couleurs, et de quoi se
 * juger soi-même.
 *
 * Les quatre derniers champs ne servent pas au dessin : ils servent au test
 * d'archétype. Les y mettre ici plutôt que dans le test est délibéré — un
 * critère qui vit dans le test se contourne en éditant le test.
 */
export interface Squelette {
  /** Hauteur du bassin au repos, Q24.8. Vaut `cuisse + tibia + 1 px`. */
  readonly hanche: number;
  readonly torse: number;
  readonly cou: number;
  readonly teteR: number;
  readonly cuisse: number;
  readonly tibia: number;
  readonly pied: number;
  readonly bras: number;
  readonly avantBras: number;
  readonly arme: number;
  readonly tablier: number;
  /** Recul en `x` des membres éloignés : la profondeur feinte. */
  readonly ecartF: number;
  /** Demi-largeurs base/pointe par segment, Q24.8, dans l'ordre de `SEG`. */
  readonly largeurs: Int32Array;
  /** Grandes surfaces : torse, tablier, tête, bras armé. */
  readonly couleurCorps: number;
  /** Membres éloignés, jambes, arme. */
  readonly couleurMembre: number;
  /** Le seul point clair de la silhouette : visière, œil, fente. */
  readonly couleurAccent: number;
  /** 1 s'il marche sur ses jambes, 0 s'il est posté sur un trépied. */
  readonly jambes: number;
  /** Surface de visage visible, en px². Zéro pour un casque plein. */
  readonly visage: number;
  /** Mains sur l'arme. Deux mains et une crosse sont la posture d'archétype. */
  readonly mainsArme: number;
  /** Crosse, chargeur, lunette : ce que cette arme n'a pas. */
  readonly sousElementsArme: number;
}

// ─── Les trois squelettes ───────────────────────────────────────────────────

/**
 * Le héros : « les Arpenteurs ».
 *
 * Ce n'est pas un soldat, c'est un porte-mire en combinaison, et son arme est un
 * émetteur de visée tenu à une main dans le prolongement du bras — un instrument
 * de mesure détourné, pas une carabine. Pas de visage : un casque ovoïde lisse
 * traversé d'une fente lumineuse horizontale, qui indique la direction du regard
 * mieux qu'un visage de 4 px.
 *
 * Trois traits portent l'identité, et ils sont **tous dans ces nombres** :
 * l'allongement (5,4 têtes), le triangle inversé (le torse rétrécit vers le
 * haut, le tablier s'évase vers le bas), et le bras unique tendu.
 */
export const SQUELETTE_HEROS: Squelette = {
  hanche: fx(14),
  torse: fx(5),
  cou: fx(3),
  teteR: fx(2.25),
  cuisse: fx(6),
  tibia: fx(7),
  pied: fx(2),
  bras: fx(4),
  avantBras: fx(4),
  arme: fx(5),
  tablier: fx(5),
  ecartF: fx(1),
  largeurs: new Int32Array([
    fx(0.9), fx(0.75), // cuisse
    fx(0.75), fx(0.55), // tibia
    fx(0.55), fx(0.4), // pied
    fx(0.85), fx(0.7), // bras
    fx(0.7), fx(0.55), // avant-bras
    fx(2.5), fx(1.5), // torse : il rétrécit vers le haut
    fx(1.5), fx(4.5), // tablier : il s'évase vers le bas
    fx(0.75), fx(0.45), // arme
    fx(0.6), fx(0.6), // visière
  ]),
  couleurCorps: COULEUR.JADE,
  couleurMembre: COULEUR.JADE_SOMBRE,
  couleurAccent: COULEUR.OS,
  jambes: 1,
  visage: 0,
  mainsArme: 1,
  sousElementsArme: 0,
};

/**
 * Le fantassin : un fût vertical sur des jambes courtes, 20 px.
 *
 * Pas de tête distincte — un œil unique posé au sommet du fût. Ses jambes font
 * le tiers de celles du héros et il réutilise **les mêmes tables d'angles** :
 * c'est ce qui fait tenir « quatre ennemis en quatre heures ». On change onze
 * longueurs et trois couleurs, jamais une table.
 */
export const SQUELETTE_FANTASSIN: Squelette = {
  hanche: fx(5),
  torse: fx(12.5),
  cou: fx(1),
  teteR: fx(1.5),
  cuisse: fx(2),
  tibia: fx(2),
  pied: fx(1.5),
  bras: fx(3.5),
  avantBras: fx(3.5),
  arme: fx(6),
  tablier: fx(3),
  ecartF: fx(1),
  largeurs: new Int32Array([
    fx(0.8), fx(0.7),
    fx(0.7), fx(0.5),
    fx(0.5), fx(0.4),
    fx(0.7), fx(0.6),
    fx(0.6), fx(0.5),
    fx(2), fx(1.6),
    fx(1.2), fx(2.6),
    fx(0.7), fx(0.4),
    fx(0.9), fx(0.9),
  ]),
  couleurCorps: COULEUR.ROSE,
  couleurMembre: COULEUR.GRENAT,
  couleurAccent: COULEUR.ROSE,
  jambes: 1,
  visage: 0,
  mainsArme: 1,
  sousElementsArme: 0,
};

/**
 * Le guetteur : posté sur un trépied, 22 px, un canon de 7 px.
 *
 * `jambes = 0` : ses trois segments bas ne marchent pas, ils tiennent. Les
 * colonnes de jambes du vecteur de pose les pilotent quand même — c'est ce qui
 * permet à `GUETTEUR_ENFOUI` de le replier sous le sol et à `GUETTEUR_DEBOUT` de
 * le dresser, avec la même table et sans une ligne de code de plus.
 */
export const SQUELETTE_GUETTEUR: Squelette = {
  hanche: fx(11),
  torse: fx(7.5),
  cou: fx(2),
  teteR: fx(2),
  cuisse: fx(5),
  tibia: fx(5),
  pied: fx(1.5),
  bras: fx(3),
  avantBras: fx(3),
  arme: fx(7),
  tablier: fx(4),
  ecartF: fx(1),
  largeurs: new Int32Array([
    fx(0.8), fx(0.6),
    fx(0.6), fx(0.5),
    fx(0.5), fx(0.4),
    fx(0.7), fx(0.6),
    fx(0.6), fx(0.5),
    fx(2.2), fx(1.4),
    fx(1.4), fx(3.4),
    fx(0.8), fx(0.5),
    fx(0.8), fx(0.8),
  ]),
  couleurCorps: COULEUR.ROSE,
  couleurMembre: COULEUR.GRENAT,
  couleurAccent: COULEUR.ROSE,
  jambes: 0,
  visage: 0,
  mainsArme: 1,
  sousElementsArme: 0,
};

// ─── La cinématique directe ─────────────────────────────────────────────────

/** `cos(a) = SIN[(a + 64) & 255]` : un quart de tour d'avance, et rien de plus. */
const cos = (angle: number): number => SIN[(angle + 64) & 255]!;
const sinus = (angle: number): number => SIN[angle & 255]!;

/**
 * Projection d'une longueur sur un angle, en Q24.8.
 *
 * `fmul` arrondit au plus proche et reste exact tant que les longueurs tiennent
 * sous 2²⁶ — un membre fait sept pixels, la marge est de cinq ordres de
 * grandeur.
 */
const projX = (longueur: number, angle: number): number =>
  fmul(longueur as Fixe, cos(angle) as Fixe);
const projY = (longueur: number, angle: number): number =>
  fmul(longueur as Fixe, sinus(angle) as Fixe);

/**
 * Sous cette hauteur de cheville, le pied est considéré posé et se met à plat.
 *
 * Un pied qui garderait l'angle du tibia en position debout donnerait un
 * personnage sur la pointe des pieds — le défaut le plus visible d'un pantin, et
 * le plus facile à corriger sans ajouter une seule donnée.
 */
const SEUIL_PIED_PLAT = fx(-1.5);

/** L'angle du pied, **dérivé** du tibia : zéro donnée supplémentaire. */
export function anglePied(tibia: number, chevilleY: number): number {
  if (chevilleY >= SEUIL_PIED_PLAT) return 0;
  const ecart = (((tibia - 64) + 128) & 255) - 128;
  return ecart < -32 ? -32 : ecart > 32 ? 32 : ecart;
}

/**
 * Écrit les quinze points d'attache dans `points` (trente entiers, `x` puis `y`).
 *
 * Repère **local**, face à droite, origine au sol entre les pieds. Aucune
 * allocation : le tampon appartient à l'appelant, comme celui de `pose()`.
 */
export function cinematique(sq: Squelette, angles: Int32Array, points: Int32Array): void {
  const torse = angles[A.TORSE]!;
  const tete = angles[A.TETE]!;

  const bx = angles[A.DX]!;
  const by = -sq.hanche + angles[A.DY]!;
  points[PT.BASSIN * 2] = bx;
  points[PT.BASSIN * 2 + 1] = by;

  const ex = bx + projX(sq.torse, torse);
  const ey = by + projY(sq.torse, torse);
  points[PT.EPAULE * 2] = ex;
  points[PT.EPAULE * 2 + 1] = ey;

  points[PT.TETE * 2] = ex + projX(sq.cou, tete);
  points[PT.TETE * 2 + 1] = ey + projY(sq.cou, tete);

  // Le tablier part du bassin à l'opposé du torse : un demi-tour, pas un angle
  // de plus dans le vecteur de pose.
  const dosTorse = (torse + 128) & 255;
  points[PT.TABLIER * 2] = bx + projX(sq.tablier, dosTorse);
  points[PT.TABLIER * 2 + 1] = by + projY(sq.tablier, dosTorse);

  jambe(sq, bx, by, angles[A.CUISSE_N]!, angles[A.TIBIA_N]!, PT.GENOU_N, points);
  jambe(sq, bx - sq.ecartF, by, angles[A.CUISSE_F]!, angles[A.TIBIA_F]!, PT.GENOU_F, points);

  bras(sq, ex, ey, angles[A.EPAULE_N]!, angles[A.COUDE_N]!, PT.COUDE_N, points);
  bras(sq, ex - sq.ecartF, ey, angles[A.EPAULE_F]!, angles[A.COUDE_F]!, PT.COUDE_F, points);

  // L'arme est colinéaire à l'avant-bras armé : elle n'a pas d'angle propre.
  // C'est ce qui rend « huit directions de tir = un seul nombre » possible.
  const coude = angles[A.COUDE_N]!;
  points[PT.BOUCHE * 2] = points[PT.POIGNET_N * 2]! + projX(sq.arme, coude);
  points[PT.BOUCHE * 2 + 1] = points[PT.POIGNET_N * 2 + 1]! + projY(sq.arme, coude);
}

/** Cuisse, tibia, pied. Les trois points sont contigus dans `PT`. */
function jambe(
  sq: Squelette, hx: number, hy: number,
  cuisse: number, tibia: number, genou: number, points: Int32Array,
): void {
  const gx = hx + projX(sq.cuisse, cuisse);
  const gy = hy + projY(sq.cuisse, cuisse);
  points[genou * 2] = gx;
  points[genou * 2 + 1] = gy;

  const cx = gx + projX(sq.tibia, tibia);
  const cy = gy + projY(sq.tibia, tibia);
  points[(genou + 1) * 2] = cx;
  points[(genou + 1) * 2 + 1] = cy;

  const pied = anglePied(tibia, cy);
  points[(genou + 2) * 2] = cx + projX(sq.pied, pied);
  points[(genou + 2) * 2 + 1] = cy + projY(sq.pied, pied);
}

/** Bras et avant-bras. Les deux points sont contigus dans `PT`. */
function bras(
  sq: Squelette, ex: number, ey: number,
  epaule: number, coude: number, iCoude: number, points: Int32Array,
): void {
  const kx = ex + projX(sq.bras, epaule);
  const ky = ey + projY(sq.bras, epaule);
  points[iCoude * 2] = kx;
  points[iCoude * 2 + 1] = ky;
  points[(iCoude + 1) * 2] = kx + projX(sq.avantBras, coude);
  points[(iCoude + 1) * 2 + 1] = ky + projY(sq.avantBras, coude);
}

/**
 * Le tampon de travail des fonctions de mesure.
 *
 * Alloué une fois au chargement du module : les points d'apparition de
 * projectiles sont calculés en chemin chaud, et une allocation par balle, c'est
 * trente-six mille allocations par seconde à l'écran chargé.
 */
const BROUILLON = new Int32Array(NB_POINTS * 2);

/** Passe du repère local au monde : la direction est une négation des `x`. */
function versMonde(p: number, x: number, y: number, dir: number, hors: Int32Array): void {
  hors[0] = x + (dir < 0 ? -BROUILLON[p * 2]! : BROUILLON[p * 2]!);
  hors[1] = y + BROUILLON[p * 2 + 1]!;
}

/**
 * La bouche de l'arme en Q24.8 monde : **le pixel exact où l'arme est dessinée**.
 *
 * Elle refait la cinématique au lieu de lire une constante, pour que la balle
 * suive le recul du tir et la respiration du repos. Si le point d'apparition et
 * le dessin divergent, c'est l'arme qu'on croit et le tir qu'on subit.
 */
export function pointeArme(
  sq: Squelette, angles: Int32Array, x: number, y: number, dir: number, hors: Int32Array,
): void {
  cinematique(sq, angles, BROUILLON);
  versMonde(PT.BOUCHE, x, y, dir, hors);
}

/** Le poignet armé : le point de lâcher de la grenade, au tick 8 de la surcouche. */
export function pointPoignet(
  sq: Squelette, angles: Int32Array, x: number, y: number, dir: number, hors: Int32Array,
): void {
  cinematique(sq, angles, BROUILLON);
  versMonde(PT.POIGNET_N, x, y, dir, hors);
}

// ─── Les mesures ────────────────────────────────────────────────────────────

/** Le sommet du crâne, en Q24.8 local. Négatif : `y` croît vers le bas. */
export function sommetCrane(sq: Squelette, angles: Int32Array): number {
  cinematique(sq, angles, BROUILLON);
  return BROUILLON[PT.TETE * 2 + 1]! - sq.teteR;
}

/** L'encombrement horizontal d'une pose, en Q24.8. Sert aux télégraphes. */
export function largeurSilhouette(sq: Squelette, angles: Int32Array): number {
  cinematique(sq, angles, BROUILLON);
  let min = BROUILLON[0]!;
  let max = min;
  for (let p = 0; p < NB_POINTS; p += 1) {
    const x = BROUILLON[p * 2]!;
    if (x < min) min = x;
    if (x > max) max = x;
  }
  return max - min;
}

/** La hauteur debout, mesurée sur la pose de repos et jamais recopiée. */
export function hauteurDebout(sq: Squelette): number {
  return -sommetCrane(sq, TABLE_REPOS);
}

/** Largeur d'épaules : la pointe du torse, doublée. */
export const largeurEpaules = (sq: Squelette): number =>
  sq.largeurs[SEG.TORSE * 2 + POINTE]! * 2;

/** Largeur de hanches : la pointe du tablier, doublée. */
export const largeurHanches = (sq: Squelette): number =>
  sq.largeurs[SEG.TABLIER * 2 + POINTE]! * 2;

/**
 * La boîte visuelle du héros, en Q24.8 local, pour le culling caméra.
 *
 * **Mesurée, pas décrétée** : le test la vérifie sur toutes les poses et toutes
 * les visées. La conception l'annonçait à `x ∈ [-9, +18]` ; c'était faux vers
 * l'arrière — le canon du cadavre, bassin reculé de 5 px et torse couché,
 * descend jusqu'à −20,1 px. Une boîte trop courte fait disparaître un cadavre au
 * bord de l'écran, et ce genre de défaut ne se voit qu'en jouant.
 */
export const BOITE_VISUELLE = {
  dx: fx(-21),
  dy: fx(-34),
  l: fx(36),
  h: fx(39),
} as const;

// ─── Le garde-fou d'archétype ───────────────────────────────────────────────

/**
 * L'archétype du genre est un faisceau : bandana rouge, débardeur, treillis,
 * carrure trapue, bottes. On en extrait six critères **mesurables**, et le seuil
 * est **cinq sur six**.
 *
 * Ce n'est pas une garantie juridique. C'est un garde-fou qui rend visible en
 * intégration continue une dérive que l'œil, à force de regarder son propre jeu,
 * cesse de voir — le jour où un réglage ramène la silhouette dans deux plages
 * d'archétype à la fois, un test rouge le dit avant qu'on n'ait redessiné.
 */
export function horsArchetype(sq: Squelette): number {
  let compte = 0;
  const hauteur = hauteurDebout(sq);
  const tete = sq.teteR * 2;

  // 1. Allongement : l'archétype fait 2,5 à 3 têtes.
  if (hauteur * UN < tete * fx(2.5) || hauteur * UN > tete * fx(3)) compte += 1;

  // 2. Hanche haute : l'archétype la pose à 40–45 % de la hauteur.
  if (sq.hanche * UN < hauteur * fx(0.4) || sq.hanche * UN > hauteur * fx(0.45)) compte += 1;

  // 3. Triangle inversé : l'archétype a les épaules au moins 1,4 fois les hanches.
  if (largeurEpaules(sq) * fx(1.4) < largeurHanches(sq) * UN) compte += 1;

  // 4. Aucun visage visible.
  if (sq.visage === 0) compte += 1;

  // 5. Une main, aucun sous-élément d'arme : ni crosse, ni chargeur, ni lunette.
  if (sq.mainsArme < 2 && sq.sousElementsArme === 0) compte += 1;

  // 6. Ni kaki (20°–45°) ni rouge (autour de 0°).
  const teinte = TEINTE[sq.couleurCorps]!;
  const kaki = teinte >= 20 && teinte <= 45;
  const rouge = teinte >= 0 && (teinte <= 10 || teinte >= 350);
  if (!kaki && !rouge) compte += 1;

  return compte;
}
