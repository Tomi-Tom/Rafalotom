/**
 * La partition du couloir : le schéma, le curseur monotone, la résolution
 * statique des positions relatives.
 *
 * Un niveau de ce jeu n'est pas une carte, c'est une **liste de mesures triée
 * par position de caméra**, lue par un curseur qui n'avance jamais en arrière.
 * Trois conséquences, et ce sont elles qui justifient la forme :
 *
 * 1. **Coût par image : une comparaison.** Tant que la caméra n'a pas atteint le
 *    `camX` de la mesure suivante, il ne se passe rien du tout.
 * 2. **Rejeu bit-identique.** Une mesure déclenchée ne l'est jamais deux fois, et
 *    l'ordre de déclenchement ne dépend que de la position de caméra — jamais du
 *    nombre d'images écoulées ni de la vitesse de la machine.
 * 3. **Tout X relatif se résout statiquement.** Comme `camXPx` vaut exactement
 *    `mesures[curseur].camX` au moment du déclenchement, `"+40"` désigne un X
 *    monde connu à l'avance. Le validateur peut donc vérifier le sol, les blocs
 *    et les trous **hors exécution** — pas au sixième jour dans le navigateur.
 *
 * Ce fichier ne connaît **ni le bassin d'entités, ni la caméra, ni les joueurs** :
 * il parle au reste du moteur par le port `MondeLecteur`, cinq méthodes. C'est ce
 * qui permet de tester la partition avant que les ennemis existent.
 */

import type { Fond } from './fond.js';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN } from './reglages.js';

// ─── Le schéma ──────────────────────────────────────────────────────────────

/**
 * `"+40"` = 40 px au-delà du bord **droit** de la caméra ; `"-40"` = 40 px
 * au-delà du bord **gauche** ; un entier nu = X monde absolu (perchoirs).
 *
 * Le relatif est la forme normale : un ennemi doit entrer par un bord, jamais
 * apparaître sous les yeux du joueur. L'absolu est réservé à ce qui est cloué au
 * décor, et le validateur exige alors un bloc sous les pieds.
 */
export type PositionX = number | `+${number}` | `-${number}`;

/**
 * `"sol"` = plaqué sur le segment de sol sous le X résolu ; un entier = ordonnée
 * des **pieds**, en pixels monde (le dessus d'un bloc).
 */
export type PositionY = 'sol' | number;

/**
 * Le catalogue, côté données.
 *
 * Il est ici et non dans le catalogue d'ennemis pour que le type `Apparition.e`
 * et la règle V3 ne puissent pas diverger : ajouter un archétype se fait en un
 * seul endroit, et le validateur le connaît aussitôt.
 */
export const CATALOGUE = ['fantassin', 'guetteur'] as const;

export interface Apparition {
  /** Identifiant d'archétype, tel qu'écrit dans le catalogue. */
  readonly e: (typeof CATALOGUE)[number];
  readonly x: PositionX;
  /** Défaut : `"sol"`. */
  readonly y?: PositionY;
  /** Défaut : vers le joueur le plus proche, décidé à la naissance. */
  readonly face?: 'gauche' | 'droite';
  readonly variante?: 0 | 1 | 2 | 3;
  /** En **images à 60 Hz**, jamais en millisecondes. */
  readonly delai?: number;
  /** X monde où l'ennemi va se poster après son entrée. Défaut : son X de naissance. */
  readonly poste?: number;
  /** Sa mort termine la rencontre. Réservé aux verrous. */
  readonly maitre?: true;
}

export interface Vague {
  readonly entrees: readonly Apparition[];
  /** Images de **silence** avant que cette vague ne parte. Défaut 0. */
  readonly grace?: number;
}

export interface Verrou {
  /** X de caméra où elle se fige. Doit valoir le `camX` de la mesure porteuse. */
  readonly camera: number;
  readonly vagues: readonly Vague[];
  /** Images de réouverture des bornes après libération. Défaut 30. */
  readonly reouverture?: number;
}

export interface Mesure {
  /** X du bord **gauche** de la caméra qui déclenche la mesure. Liste triée strictement. */
  readonly camX: number;
  readonly entrees?: readonly Apparition[];
  readonly verrou?: Verrou;
  /** Point de reprise. */
  readonly reprise?: true;
  /** Fin du couloir. */
  readonly fin?: true;
  /** ≤ 60 caractères, ASCII imprimable. Ignoré par le moteur : c'est le commentaire du JSON strict. */
  readonly note?: string;
}

/** `[xDebut, xFin, ySolPx]` — `ySol` = ordonnée du **dessus** du sol. `-1` = trou. */
export type SegmentSol = readonly [number, number, number];

/**
 * `[x, yDessus, largeur, hauteur]` — bloc solide plein.
 * C'est le **seul** endroit où un ennemi a le droit d'apparaître dans le cadre.
 */
export type Bloc = readonly [number, number, number, number];

/** `[nomDuTampon, xPx, yPx]` — géométrie engendrée par code, zéro fichier d'image. */
export type Tampon = readonly [string, number, number];

export interface Decor {
  readonly id: string;
  readonly largeurPx: number;
  readonly hauteurPx: number;
  /** Segments **plats** uniquement : une pente serait un mur pour le domaine 02. */
  readonly sol: readonly SegmentSol[];
  readonly blocs: readonly Bloc[];
  /** Ignoré par la simulation. Le décor est engendré, pas posé tuile à tuile. */
  readonly deco: readonly Tampon[];
}

/**
 * Le décor est **embarqué** dans la partition plutôt que désigné par un nom de
 * fichier : les deux se valident ensemble (V6, V7, V8, V17, V18 croisent les
 * deux), et un couloir dont le décor manque n'est pas un couloir à moitié
 * valide, c'est un couloir invalide. Un fichier, un niveau, une empreinte.
 */
export interface Partition {
  readonly id: string;
  readonly largeurPx: number;
  readonly decor: Decor;
  readonly mesures: readonly Mesure[];
  /**
   * Le relief des cinq plans de parallaxe, en seize entiers.
   *
   * **Facultatif**, et c'est délibéré : les périodes, les bases, les couleurs et
   * les facteurs sont des constantes du jeu, pas du niveau — les faire varier
   * ferait varier la perspective, c'est-à-dire la profondeur apparente du monde.
   * Ce qu'un niveau choisit, c'est son relief. Celui qui n'en déclare pas reçoit
   * `FOND_DEFAUT` : un couloir de test sans profondeur ment sur ce à quoi le jeu
   * ressemble.
   */
  readonly fond?: Fond;

  // ─── Ce que la carte-menu a besoin de savoir ────────────────────────────────

  /**
   * Ce que la carte affiche sous le nœud. ASCII majuscule et espace,
   * **≤ `TITRE_MAX` caractères** : 43 px pour des nœuds espacés de 48.
   *
   * Il est **dans la partition** alors que le catalogue le porte déjà, et c'est
   * délibéré : le catalogue est ce qu'on charge d'emblée, la partition ne se
   * charge qu'en entrant dans le niveau. Recopier onze lettres évite d'importer
   * quatre kilo-octets de JSON pour dessiner un titre. La règle V19 croise les
   * deux et refuse qu'ils divergent — un niveau renommé d'un seul côté, c'est
   * une carte qui ment.
   */
  readonly titre: string;
  /** 1..6. Sa place sur la carte, et ce qui déverrouille quoi. */
  readonly ordre: number;
}

/** Onze lettres tiennent sous un nœud ; la douzième mord sur le nœud voisin. */
export const TITRE_MAX = 11;

// ─── Les constantes du lecteur ──────────────────────────────────────────────

/** Réouverture des bornes de caméra si le verrou n'en écrit pas. */
export const REOUVERTURE_DEFAUT = 30;

/** Capacité de la file des délais. Quatre entiers par entrée en attente. */
export const MAX_DIFFEREES = 32;
const MOTS_PAR_DIFFEREE = 4;

/** Ce que vaut `Naissance.face`. `-1` : le monde décide, vers le joueur le plus proche. */
export const REGARD = {
  droite: 0,
  gauche: 1,
  versJoueur: -1,
} as const;

/** Ce que vaut `Naissance.vague` hors d'un verrou. */
export const HORS_VAGUE = -1;

// ─── Le port vers le reste du moteur ────────────────────────────────────────

/**
 * Ce que le lecteur demande au monde, et **rien d'autre**.
 *
 * La structure est réutilisée d'un appel à l'autre : le consommateur recopie ses
 * champs dans ses colonnes pendant `naitre()`, il ne garde jamais la référence.
 * C'est la règle de la maison — aucune allocation en chemin chaud — et elle est
 * ici sans risque puisque la naissance est consommée dans l'appel même.
 */
export interface Naissance {
  e: 'fantassin' | 'guetteur';
  /** X monde résolu, en pixels. */
  xPx: number;
  /** Ordonnée des **pieds**, en pixels monde. */
  yPx: number;
  /** `REGARD.*`. */
  face: number;
  variante: number;
  /** X monde du poste, en pixels. */
  postePx: number;
  maitre: boolean;
  /** Index de la mesure d'origine — c'est la clé de comptage d'une vague. */
  mesure: number;
  /** Index de vague dans le verrou, ou `HORS_VAGUE`. */
  vague: number;
  /** Index de l'entrée dans sa vague ou dans `entrees`. Pour le débogage. */
  entree: number;
}

export interface MondeLecteur {
  /** Crée l'ennemi. Renvoie son identifiant, ou `-1` si le bassin est plein. */
  naitre: (n: Naissance) => number;
  /** Combien d'ennemis nés de `(mesure, vague)` sont encore vivants. */
  vivantsDeLaVague: (mesure: number, vague: number) => number;
  estVivant: (id: number) => boolean;
  /** Fige la caméra et pose les murs invisibles. Doit être idempotent. */
  verrouillerCamera: (camXPx: number) => void;
  libererCamera: (dureeImages: number) => void;
  poserReprise: (camXPx: number) => void;
}

// ─── L'état du lecteur ──────────────────────────────────────────────────────

export interface EtatLecteur {
  /** Index de la prochaine mesure. **Monotone** : il n'est jamais décrémenté. */
  curseur: number;
  /** File plate : `[imageCible, mesure, vague, entree] × MAX_DIFFEREES`. */
  readonly differees: Int32Array;
  /** Nombre d'entrées valides dans `differees`. */
  nbDifferees: number;
  /** Index de mesure du verrou actif, `-1` si aucun. */
  verrouActif: number;
  vagueCourante: number;
  /** `1` si la vague courante a déjà été lancée. La grâce précède le lancement. */
  vagueLancee: number;
  minuteurGrace: number;
  /** Identifiant de l'ennemi maître, `-1` si la vague courante n'en a pas. */
  idMaitre: number;
}

export function creerLecteur(): EtatLecteur {
  return {
    curseur: 0,
    differees: new Int32Array(MAX_DIFFEREES * MOTS_PAR_DIFFEREE),
    nbDifferees: 0,
    verrouActif: -1,
    vagueCourante: -1,
    vagueLancee: 0,
    minuteurGrace: 0,
    idMaitre: -1,
  };
}

/**
 * Replace le curseur là où la caméra se trouve, **sans rien créer**.
 *
 * Sert au saut de débogage et au rechargement à chaud : sans lui, un saut de
 * 4 000 px ferait apparaître vingt-deux ennemis d'un coup. Recherche
 * dichotomique — la liste est triée, c'est gratuit.
 */
export function repositionnerLecteur(l: EtatLecteur, p: Partition, camXPx: number): void {
  let bas = 0;
  let haut = p.mesures.length;
  while (bas < haut) {
    const milieu = (bas + haut) >> 1;
    if (p.mesures[milieu]!.camX <= camXPx) bas = milieu + 1;
    else haut = milieu;
  }
  l.curseur = bas;
  l.nbDifferees = 0;
  l.verrouActif = -1;
  l.vagueCourante = -1;
  l.vagueLancee = 0;
  l.minuteurGrace = 0;
  l.idMaitre = -1;
}

// ─── La résolution statique ─────────────────────────────────────────────────

const PLUS = 43; // '+'

/**
 * `camXPx` vaut exactement le `camX` de la mesure au déclenchement : le résultat
 * est donc calculable hors exécution, et c'est là-dessus que repose le
 * validateur.
 */
export function resoudreX(x: PositionX, camXPx: number): number {
  if (typeof x === 'number') return x;
  const n = Number(x.slice(1));
  return x.charCodeAt(0) === PLUS ? camXPx + LARGEUR_ECRAN + n : camXPx - n;
}

/** Recherche dichotomique dans `sol`. `-1` sur un trou ou hors du couloir. */
export function ySolSous(d: Decor, xPx: number): number {
  let bas = 0;
  let haut = d.sol.length - 1;
  while (bas <= haut) {
    const milieu = (bas + haut) >> 1;
    const s = d.sol[milieu]!;
    if (xPx < s[0]) haut = milieu - 1;
    else if (xPx >= s[1]) bas = milieu + 1;
    else return s[2];
  }
  return -1;
}

/** `"sol"` (ou absent) plaque sur le segment porteur ; un entier passe tel quel. */
export function resoudreY(y: PositionY | undefined, xPx: number, d: Decor): number {
  if (typeof y === 'number') return y;
  return ySolSous(d, xPx);
}

// ─── Le curseur ─────────────────────────────────────────────────────────────

/** Réutilisée d'une naissance à l'autre : zéro allocation pendant la partie. */
const naissance: Naissance = {
  e: 'fantassin',
  xPx: 0,
  yPx: 0,
  face: REGARD.versJoueur,
  variante: 0,
  postePx: 0,
  maitre: false,
  mesure: -1,
  vague: HORS_VAGUE,
  entree: -1,
};

function faireNaitre(
  p: Partition,
  mesure: number,
  vague: number,
  entree: number,
  monde: MondeLecteur,
): number {
  const m = p.mesures[mesure]!;
  const a = (vague === HORS_VAGUE ? m.entrees! : m.verrou!.vagues[vague]!.entrees)[entree]!;
  const xPx = resoudreX(a.x, m.camX);
  naissance.e = a.e;
  naissance.xPx = xPx;
  naissance.yPx = resoudreY(a.y, xPx, p.decor);
  naissance.face =
    a.face === undefined ? REGARD.versJoueur : a.face === 'gauche' ? REGARD.gauche : REGARD.droite;
  naissance.variante = a.variante ?? 0;
  naissance.postePx = a.poste ?? xPx;
  naissance.maitre = a.maitre === true;
  naissance.mesure = mesure;
  naissance.vague = vague;
  naissance.entree = entree;
  return monde.naitre(naissance);
}

/**
 * Empile une entrée différée, ou la fait naître tout de suite.
 *
 * File pleine → naissance immédiate. Perdre un ennemi rendrait un verrou
 * impossible à rouvrir ; le faire naître une poignée d'images trop tôt ne coûte
 * qu'un décalage invisible. Le cas est de toute façon interdit par le
 * validateur.
 */
function programmer(
  l: EtatLecteur,
  p: Partition,
  mesure: number,
  vague: number,
  entree: number,
  delai: number,
  numeroImage: number,
  monde: MondeLecteur,
): number {
  if (delai <= 0 || l.nbDifferees >= MAX_DIFFEREES) {
    return faireNaitre(p, mesure, vague, entree, monde);
  }
  const b = l.nbDifferees * MOTS_PAR_DIFFEREE;
  l.differees[b] = numeroImage + delai;
  l.differees[b + 1] = mesure;
  l.differees[b + 2] = vague;
  l.differees[b + 3] = entree;
  l.nbDifferees += 1;
  return -1;
}

function lancerVague(
  l: EtatLecteur,
  p: Partition,
  numeroImage: number,
  monde: MondeLecteur,
): void {
  const v = p.mesures[l.verrouActif]!.verrou!.vagues[l.vagueCourante]!;
  l.idMaitre = -1;
  for (let k = 0; k < v.entrees.length; k += 1) {
    const a = v.entrees[k]!;
    const id = programmer(
      l,
      p,
      l.verrouActif,
      l.vagueCourante,
      k,
      a.delai ?? 0,
      numeroImage,
      monde,
    );
    if (a.maitre === true && id >= 0) l.idMaitre = id;
  }
}

function libererVerrou(l: EtatLecteur, p: Partition, monde: MondeLecteur): void {
  const v = p.mesures[l.verrouActif]!.verrou!;
  monde.libererCamera(v.reouverture ?? REOUVERTURE_DEFAUT);
  l.verrouActif = -1;
  l.vagueCourante = -1;
  l.vagueLancee = 0;
  l.minuteurGrace = 0;
  l.idMaitre = -1;
}

/**
 * La machine des vagues.
 *
 * La grâce est un **silence avant** la vague, pas après son lancement : c'est ce
 * que le joueur ressent — une respiration entre deux assauts. Le pseudo-code de
 * la spécification lançait la vague puis armait la grâce, ce qui rendait la
 * grâce inobservable ; le test « 45 images sans aucune création » tranche.
 */
function avancerVerrou(
  l: EtatLecteur,
  p: Partition,
  numeroImage: number,
  monde: MondeLecteur,
): void {
  const verrou = p.mesures[l.verrouActif]!.verrou!;

  if (l.vagueCourante === HORS_VAGUE) {
    l.vagueCourante = 0;
    l.vagueLancee = 0;
    l.minuteurGrace = verrou.vagues[0]!.grace ?? 0;
  }

  if (l.minuteurGrace > 0) {
    l.minuteurGrace -= 1;
    return;
  }

  if (l.vagueLancee === 0) {
    lancerVague(l, p, numeroImage, monde);
    l.vagueLancee = 1;
    return; // on ne teste pas le vide à l'image même de la naissance
  }

  // Le maître d'abord : sa mort termine la rencontre, quoi qu'il reste debout.
  if (l.idMaitre >= 0 && !monde.estVivant(l.idMaitre)) {
    libererVerrou(l, p, monde);
    return;
  }

  if (monde.vivantsDeLaVague(l.verrouActif, l.vagueCourante) > 0) return;

  if (l.vagueCourante + 1 < verrou.vagues.length) {
    l.vagueCourante += 1;
    l.vagueLancee = 0;
    l.minuteurGrace = verrou.vagues[l.vagueCourante]!.grace ?? 0;
    return;
  }
  libererVerrou(l, p, monde);
}

function depilerDifferees(
  l: EtatLecteur,
  p: Partition,
  numeroImage: number,
  monde: MondeLecteur,
): void {
  let ecriture = 0;
  for (let i = 0; i < l.nbDifferees; i += 1) {
    const b = i * MOTS_PAR_DIFFEREE;
    // `<=` et non `==` : un saut de débogage peut faire franchir l'image cible
    // d'un bond, et une entrée perdue bloquerait un verrou pour toujours.
    if (l.differees[b]! <= numeroImage) {
      const mesure = l.differees[b + 1]!;
      const vague = l.differees[b + 2]!;
      const entree = l.differees[b + 3]!;
      const id = faireNaitre(p, mesure, vague, entree, monde);
      if (id >= 0 && vague !== HORS_VAGUE) {
        const a = p.mesures[mesure]!.verrou!.vagues[vague]!.entrees[entree]!;
        if (a.maitre === true) l.idMaitre = id;
      }
      continue;
    }
    if (ecriture !== i) {
      const e = ecriture * MOTS_PAR_DIFFEREE;
      l.differees[e] = l.differees[b]!;
      l.differees[e + 1] = l.differees[b + 1]!;
      l.differees[e + 2] = l.differees[b + 2]!;
      l.differees[e + 3] = l.differees[b + 3]!;
    }
    ecriture += 1;
  }
  l.nbDifferees = ecriture;
}

/**
 * Un pas de lecture. Appelé après la caméra et avant les ennemis.
 *
 * Tant qu'aucune mesure n'est due, le coût est **une comparaison**.
 */
export function avancerPartition(
  l: EtatLecteur,
  p: Partition,
  camXPx: number,
  numeroImage: number,
  monde: MondeLecteur,
): void {
  while (l.curseur < p.mesures.length && p.mesures[l.curseur]!.camX <= camXPx) {
    const i = l.curseur;
    const m = p.mesures[i]!;
    if (m.verrou !== undefined) {
      l.verrouActif = i;
      l.vagueCourante = HORS_VAGUE;
      l.vagueLancee = 0;
      l.minuteurGrace = 0;
      l.idMaitre = -1;
      monde.verrouillerCamera(m.verrou.camera);
    } else if (m.entrees !== undefined) {
      for (let k = 0; k < m.entrees.length; k += 1) {
        programmer(l, p, i, HORS_VAGUE, k, m.entrees[k]!.delai ?? 0, numeroImage, monde);
      }
    }
    if (m.reprise === true) monde.poserReprise(m.camX);
    // Incrémenté ici et nulle part ailleurs : une mesure déclenchée ne l'est
    // jamais deux fois, même si la caméra reculait.
    l.curseur = i + 1;
  }

  depilerDifferees(l, p, numeroImage, monde);

  if (l.verrouActif >= 0) avancerVerrou(l, p, numeroImage, monde);
}

// ─── Deux commodités partagées avec le validateur ────────────────────────────

/** Le couloir est plus large que la vue : la caméra s'arrête un écran avant. */
export const camXMax = (largeurPx: number): number => largeurPx - LARGEUR_ECRAN;

/** Hauteur utile du décor, en pixels monde. Le sol vit dedans. */
export const HAUTEUR_MONDE = HAUTEUR_ECRAN;
