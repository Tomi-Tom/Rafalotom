/**
 * Les deux archétypes : le tireur au sol et le tireur en hauteur.
 *
 * Deux, et pas cinq. Ils couvrent les deux axes qui portent de l'information au
 * prototype — **mobile ↔ immobile** et **tir horizontal ↔ diagonale
 * descendante** — et rien de plus. Un troisième archétype coûterait deux cents
 * lignes pour répéter une leçon que l'un des deux donne déjà.
 *
 * Quatre décisions structurent le fichier, et elles se tiennent l'une l'autre.
 *
 * **L'état est un entier, jamais un pointeur de fonction.** Le couple qui
 * identifie un comportement est `(archetype, etat)`, deux entiers rangés dans le
 * tampon de simulation. Une machine à closures serait plus jolie à écrire et
 * rendrait l'instantané impossible : une fonction ne se sérialise pas, donc un
 * rejeu ne la restaure pas, donc la somme de contrôle cesse de prouver quoi que
 * ce soit. La table de transitions qui en découle est **déclarée** et **testée
 * exhaustive** : tout ce qui arrive y figure, tout ce qui y figure arrive.
 *
 * **Les minuteurs de télégraphe tournent à 60 Hz, les décisions à 10 Hz.** Un
 * télégraphe se compte en images et se lit à l'œil ; le faire dépendre de la
 * cadence de réflexion reviendrait à le raccourcir d'un cinquième au hasard du
 * déphasage. La pensée ne peut qu'**ajouter** jusqu'à cinq images d'attente
 * avant qu'un télégraphe commence — jamais en retrancher une seule. C'est la
 * seule façon de garantir le plancher de vingt images quoi qu'il arrive.
 *
 * **La direction de tir est figée à la première image du télégraphe.** C'est la
 * règle de loyauté, et c'est celle qui coûte le plus cher à violer : un ennemi
 * qui corrige sa visée pendant que le joueur esquive rend le signal inutile, et
 * le joueur — qui apprend vite — cesse alors de le lire. On préfère un tir qui
 * part manifestement du mauvais côté.
 *
 * **Le télégraphe est une pose, jamais un effet.** Aucun flash, aucune aura,
 * aucune icône : c'est la silhouette du pantin qui change, via `poseNommee`. Un
 * effet posé par-dessus peut diverger de l'état réel ; une pose *est* l'état.
 *
 * **Aucune allocation en chemin chaud.** Les tables sont remplies une fois à
 * l'import, les tampons de travail sont des variables de module, et la boucle
 * parcourt les 256 emplacements dans l'ordre d'indice — jamais une liste dense,
 * dont le maintien coûterait plus que le parcours et ferait dépendre l'ordre de
 * simulation de l'ordre d'allocation.
 */

import type { Fixe, FileEvenements } from './contrat.js';
import { EVENEMENT, NB_ENTITES } from './contrat.js';
import { aleaBorne } from './alea.js';
import { COUCHE_COLLISION, SILHOUETTE } from './combat.js';
import {
  DEPART_SCALAIRES,
  DRAPEAU,
  GENRE,
  SCA,
  creerEntite,
  indexDe,
  type Monde,
} from './entites.js';
import type { Decor } from './decor.js';
import { fmul } from './fixe.js';
// Une seule gravité dans le dépôt : celle du personnage. Voir `GRAVITE`, plus bas.
import { GRAVITE_MONTEE } from './joueur.js';
// La file de sortie, et la dose de secousse d'une chute d'ennemi. `impact.ts`
// n'importe rien d'ici : le sens unique vaut cycle évité.
import { dansLeVide, pousserAuCadre, TRAUMA_GROS_ENNEMI } from './impact.js';
import { ETAT_IMPACT_DECOR, deplacerActeur, deplacerProjectile } from './physique.js';
import { doitPenser } from './pensee.js';
import { poseNommee } from './pose.js';
import { POSE_ENNEMI, POSE_LONGUEUR, SIN } from './poses.js';
import {
  LARGEUR_ECRAN,
  SUB,
  UN,
  V_CHUTE_MAX,
  V_MAX_PROJECTILE_ENNEMI,
} from './reglages.js';
import { SQUELETTE_FANTASSIN, SQUELETTE_GUETTEUR, pointeArme } from './silhouette.js';

// ─── Les deux machines ──────────────────────────────────────────────────────

/** L'identifiant d'archétype : c'est lui qui décide quel `switch` s'applique. */
export const ARCHETYPE = {
  FANTASSIN: 0,
  GUETTEUR: 1,
} as const;

export const NB_ARCHETYPES = 2;

/**
 * Le tireur au sol, six nœuds.
 *
 * `ENTREE` existe pour une raison précise : un ennemi né au bord de l'écran doit
 * rejoindre son poste **sans engager**, sinon la première chose que voit le
 * joueur d'un ennemi hors champ est le projectile qui en sort.
 */
export const ETAT_FANTASSIN = {
  ENTREE: 0,
  MARCHE: 1,
  VISEE: 2,
  RAFALE: 3,
  REPLI: 4,
  MORT: 5,
} as const;

/** Le tireur en hauteur, cinq nœuds. Immobile : il n'a ni entrée ni marche. */
export const ETAT_GUETTEUR = {
  TAPI: 0,
  VISEE: 1,
  TIR: 2,
  RECUPERATION: 3,
  MORT: 4,
} as const;

/** Six et cinq. La mort est toujours le **dernier** nœud : `etatMortDe` en vit. */
export const NB_ETATS: readonly number[] = [6, 5];

/** Uniquement pour la surcouche de débogage. La simulation ne lit jamais un nom. */
export const NOMS_ETATS: readonly (readonly string[])[] = [
  ['entrée', 'marche', 'visée', 'rafale', 'repli', 'mort'],
  ['tapi', 'visée', 'tir', 'récupération', 'mort'],
];

/** La mort est le dernier nœud de chaque machine, par construction. */
export const etatMortDe = (archetype: number): number => NB_ETATS[archetype]! - 1;

/**
 * Les successeurs légaux, en masque de bits, indexés `[archetype][etat]`.
 *
 * Elle n'est pas consultée par la simulation — un `if` par transition coûterait
 * plus qu'il ne protège. Elle est là pour être **testée** : le test parcourt de
 * longues parties et vérifie les deux sens, qu'aucune transition empruntée n'y
 * manque et qu'aucune transition déclarée n'y dort. Une table qui ne décrit plus
 * le code est pire que pas de table du tout.
 */
export const TRANSITIONS: readonly Int32Array[] = [
  Int32Array.of(
    (1 << ETAT_FANTASSIN.MARCHE) | (1 << ETAT_FANTASSIN.MORT),
    (1 << ETAT_FANTASSIN.VISEE) | (1 << ETAT_FANTASSIN.REPLI) | (1 << ETAT_FANTASSIN.MORT),
    (1 << ETAT_FANTASSIN.RAFALE) | (1 << ETAT_FANTASSIN.MORT),
    (1 << ETAT_FANTASSIN.REPLI) | (1 << ETAT_FANTASSIN.MORT),
    (1 << ETAT_FANTASSIN.MARCHE) | (1 << ETAT_FANTASSIN.MORT),
    0,
  ),
  Int32Array.of(
    (1 << ETAT_GUETTEUR.VISEE) | (1 << ETAT_GUETTEUR.MORT),
    (1 << ETAT_GUETTEUR.TIR) | (1 << ETAT_GUETTEUR.MORT),
    (1 << ETAT_GUETTEUR.RECUPERATION) | (1 << ETAT_GUETTEUR.MORT),
    (1 << ETAT_GUETTEUR.VISEE) | (1 << ETAT_GUETTEUR.TAPI) | (1 << ETAT_GUETTEUR.MORT),
    0,
  ),
];

export const transitionLegale = (archetype: number, depuis: number, vers: number): boolean =>
  (TRANSITIONS[archetype]![depuis]! & (1 << vers)) !== 0;

// ─── Les paramètres : 15 × 8 difficultés × 4 variantes ──────────────────────

export const PARAM = {
  PV: 0,
  V_AVANT: 1,
  V_ARRIERE: 2,
  PORTEE_MIN: 3,
  PORTEE_MAX: 4,
  BANDE_Y: 5,
  TELEGRAPHE: 6,
  RAFALE: 7,
  CADENCE: 8,
  RECUP: 9,
  COOLDOWN: 10,
  V_TIR: 11,
  DEG_CONTACT: 12,
  MORT: 13,
  PURGE: 14,
} as const;

export const NB_PARAMS = 15;
export const NB_DIFFICULTES = 8;
export const NB_VARIANTES = 4;

/** Le prototype ne joue qu'à celle-là. La table existe pour les sept autres. */
export const DIFFICULTE_PROTOTYPE = 3;

/**
 * Le plancher humain de réaction est de douze à seize images. Vingt laisse la
 * marge qui sépare « j'ai vu » de « j'ai pu ». **Aucune difficulté ne passe
 * dessous**, et c'est testé aux huit difficultés et aux quatre variantes.
 */
export const PLANCHER_TELEGRAPHE = 20;

/**
 * La ligne de base du fantassin, difficulté 3, variante 0.
 *
 * Les vitesses sont en Q24.8 (`1,0 px/image = 256`), les durées en images à
 * 60 Hz, les portées en pixels monde. Un paramètre par ligne : c'est ce qui
 * permet à une exemption de `check:reglages` de désigner exactement une valeur
 * au lieu de couvrir toute une table.
 */
const BASE_FANTASSIN = Int32Array.of(
  10, // PV — une balle de pistolet
  140, // V_AVANT — ¼ de la vitesse du joueur : c'est lui qui ferme la distance
  220, // V_ARRIERE — le recul doit se voir en vingt images
  56, // PORTEE_MIN — en deçà, il se replie au lieu de coller au joueur
  168, // PORTEE_MAX — ½ écran + 8 : il tire depuis le bord visible, jamais hors champ
  40, // BANDE_Y — au-dessus de la hauteur d'un personnage : un ressaut ne le désengage pas
  24, // check-reglages: TELEGRAPHE, une durée en images — rien à voir avec la hauteur du personnage
  3, // RAFALE
  10, // CADENCE — trois coups sur trente images, esquivables en marchant
  28, // RECUP — au moins la durée du télégraphe
  45, // COOLDOWN — trois quarts de seconde entre deux rafales
  768, // V_TIR — 3 px/image : 160 px franchis en 53 images
  1, // DEG_CONTACT — le joueur meurt en un coup
  18, // MORT
  112, // check-reglages: PURGE, marge hors cadre en px — ce n'est pas une ancre de caméra
);

/** La ligne de base du guetteur. Immobile : ses deux vitesses sont nulles. */
const BASE_GUETTEUR = Int32Array.of(
  30, // PV — trois balles : sa difficulté est de le toucher, pas de l'user
  0, // V_AVANT
  0, // V_ARRIERE
  0, // PORTEE_MIN
  176, // PORTEE_MAX — la portée d'éveil : ½ écran + 16
  40, // BANDE_Y — inutilisé, il ne se déplace pas
  30, // TELEGRAPHE — plus long que le fantassin : le tir vient hors du regard naturel
  1, // RAFALE
  12, // CADENCE
  36, // RECUP — c'est la fenêtre de riposte
  40, // COOLDOWN
  640, // V_TIR — plus lent : il descend en diagonale, il faut voir où il tombe
  0, // DEG_CONTACT — perché, il ne blesse pas au contact
  22, // MORT — il tombe de son perchoir
  112, // check-reglages: PURGE, marge hors cadre en px — ce n'est pas une ancre de caméra
);

/**
 * Les variantes, en **valeurs cibles** et non en multiplicateurs.
 *
 * La spécification les exprime en Q8 sur la ligne de base, et ses deux colonnes
 * ne concordent pas à l'unité près : `45 × 169 >> 8` fait 29, pas les 30
 * annoncés. La décision de jeu, c'est la valeur d'arrivée ; le multiplicateur
 * n'en était que la justification. On garde donc la valeur, et l'écart cesse
 * d'exister.
 *
 * Triplets `variante, paramètre, valeur`. Ce qui n'est pas listé hérite.
 */
const SURCHARGES_FANTASSIN = Int32Array.of(
  1, PARAM.COOLDOWN, 30, // agressif
  1, PARAM.RAFALE, 4,
  1, PARAM.V_AVANT, 175,
  2, PARAM.PORTEE_MIN, 88, // timide
  2, PARAM.V_ARRIERE, 270,
  2, PARAM.COOLDOWN, 58,
  3, PARAM.V_AVANT, 0, // sentinelle : elle ne vient pas à toi…
  3, PARAM.V_ARRIERE, 0, // …et elle ne recule pas non plus. « Ne quitte jamais son poste ».
  3, PARAM.COOLDOWN, 52, // check-reglages: COOLDOWN, une durée en images — rien à voir avec une ancre de caméra
);

const SURCHARGES_GUETTEUR = Int32Array.of(
  1, PARAM.RAFALE, 2, // doublé
  2, PARAM.TELEGRAPHE, 36, // lent — la version « tutoriel »
  2, PARAM.RECUP, 48,
  3, PARAM.PV, 60, // tourelle : l'archétype #7 pour zéro nœud supplémentaire
  3, PARAM.RAFALE, 2,
);

/**
 * Les multiplicateurs de difficulté, en Q8 : `UN` vaut exactement ×1,00.
 *
 * Trois grandeurs seulement bougent avec la difficulté — le temps de repos, la
 * vitesse des projectiles, la longueur du télégraphe. Toucher aux portées ou aux
 * points de vie changerait la *forme* du combat plutôt que son exigence.
 */
const MULT_COOLDOWN = Int32Array.of(366, 329, 293, UN, 230, 210, 193, 179);
const MULT_V_TIR = Int32Array.of(205, 218, 236, UN, 269, 282, 294, 307);
const MULT_TELEGRAPHE = Int32Array.of(307, 294, 275, UN, 243, 230, 220, 210);

export const indexParam = (difficulte: number, variante: number, param: number): number =>
  (difficulte * NB_VARIANTES + variante) * NB_PARAMS + param;

/**
 * Remplie une fois, à l'import, en entiers : ce n'est pas une donnée
 * d'exécution, c'est une constante qu'on aurait recopiée à la main.
 * 15 × 8 × 4 = 480 entiers par archétype.
 */
function remplir(base: Int32Array, surcharges: Int32Array): Int32Array {
  const table = new Int32Array(NB_DIFFICULTES * NB_VARIANTES * NB_PARAMS);
  for (let d = 0; d < NB_DIFFICULTES; d += 1) {
    for (let v = 0; v < NB_VARIANTES; v += 1) {
      for (let p = 0; p < NB_PARAMS; p += 1) {
        let valeur = base[p]!;
        for (let k = 0; k < surcharges.length; k += 3) {
          if (surcharges[k] === v && surcharges[k + 1] === p) valeur = surcharges[k + 2]!;
        }
        if (p === PARAM.COOLDOWN) valeur = (valeur * MULT_COOLDOWN[d]!) >> SUB;
        else if (p === PARAM.V_TIR) valeur = (valeur * MULT_V_TIR[d]!) >> SUB;
        else if (p === PARAM.TELEGRAPHE) {
          valeur = (valeur * MULT_TELEGRAPHE[d]!) >> SUB;
          // Le clamp, et la seule raison d'être de cette ligne : à la difficulté
          // 7, le fantassin tomberait à 19 images, sous le plancher de réaction.
          if (valeur < PLANCHER_TELEGRAPHE) valeur = PLANCHER_TELEGRAPHE;
        }
        table[indexParam(d, v, p)] = valeur;
      }
    }
  }
  return table;
}

const TABLES: readonly Int32Array[] = [
  remplir(BASE_FANTASSIN, SURCHARGES_FANTASSIN),
  remplir(BASE_GUETTEUR, SURCHARGES_GUETTEUR),
];

export const parametre = (
  archetype: number,
  difficulte: number,
  variante: number,
  param: number,
): number => TABLES[archetype]![indexParam(difficulte, variante, param)]!;

// ─── Les huit directions de tir ─────────────────────────────────────────────

/**
 * `[dx0, dy0, dx1, dy1, …]` en Q24.8, normées, engendrées depuis la table
 * d'angles — **aucun sinus à l'exécution**, et pas une constante décimale.
 *
 * L'ordre est celui du pavé directionnel du domaine des entrées : 0 = →,
 * 1 = ↗, 2 = ↑, 3 = ↖, 4 = ←, 5 = ↙, 6 = ↓, 7 = ↘. `y` croît vers le bas, d'où
 * la négation : monter, c'est un `y` qui diminue.
 */
export const NB_DIRECTIONS = 8;

/** Le quart de tour de la table d'angles : 256 crans, huit directions. */
const CRANS_PAR_DIRECTION = 32;
const QUART_DE_TOUR = 64;

export const DIRECTIONS: Int32Array = (() => {
  const t = new Int32Array(NB_DIRECTIONS * 2);
  for (let k = 0; k < NB_DIRECTIONS; k += 1) {
    const angle = k * CRANS_PAR_DIRECTION;
    t[k * 2] = SIN[(angle + QUART_DE_TOUR) & 255]!;
    t[k * 2 + 1] = -SIN[angle & 255]!;
  }
  return t;
})();

/** Le fantassin ne tire qu'à plat : ce sont les deux seuls index qu'il connaît. */
const DIR_DROITE = 0;
const DIR_GAUCHE = 4;
/** Le guetteur ne tire qu'en diagonale descendante. C'est sa raison d'exister. */
const DIR_BAS_DROITE = 7;
const DIR_BAS_GAUCHE = 5;

// ─── L'empaquetage dans le bassin ───────────────────────────────────────────

/**
 * Le contrat n'ouvre pas de colonne pour le domaine des ennemis : il en réutilise
 * six, et un seul mot mémo pour ce qui reste.
 *
 * | Colonne | Ce que le domaine y range |
 * |---|---|
 * | `etat` | l'état, entier |
 * | `etatDepuis` | l'image d'entrée dans l'état — `imageDansEtat` s'en déduit |
 * | `minuterie` | le minuteur de l'état courant, décrémenté à **60 Hz** |
 * | `animImage` | le compteur : coups restants en rafale, sens de marche ailleurs |
 * | `visee` | la direction de tir **figée** au début du télégraphe |
 * | `animHorloge` | le mémo empaqueté ci-dessous |
 *
 * Un seul mot pour quatre champs plutôt que quatre colonnes de 256 entiers : le
 * poste et l'origine ne changent jamais de la vie de l'entité, les ranger à part
 * coûterait 3 Ko pour rien.
 */
const MEMO_ARCHETYPE = 0x00000001;
const MEMO_VAGUE = 0x0000000e; // 0 = hors vague, sinon vague + 1
const MEMO_MESURE = 0x000003f0;
const MEMO_POSTE = 0x00fffc00;
const DEC_VAGUE = 1;
const DEC_MESURE = 4;
const DEC_POSTE = 10;

export const archetypeDe = (m: Monde, i: number): number => m.c.animHorloge[i]! & MEMO_ARCHETYPE;
export const postePxDe = (m: Monde, i: number): number =>
  (m.c.animHorloge[i]! & MEMO_POSTE) >> DEC_POSTE;
export const mesureDe = (m: Monde, i: number): number =>
  (m.c.animHorloge[i]! & MEMO_MESURE) >> DEC_MESURE;
export const vagueDe = (m: Monde, i: number): number =>
  ((m.c.animHorloge[i]! & MEMO_VAGUE) >> DEC_VAGUE) - 1;

// ─── Les postures : boîtes et poses ─────────────────────────────────────────

/**
 * Les deux postures du guetteur ont désormais leurs propres lignes dans
 * `BOITES` — elles empruntaient `RAMASSABLE` et `TOURELLE`.
 *
 * Les nombres n'ont pas bougé (12 px de haut tapi, 20 dressé, aucune hitbox de
 * contact : il est perché). Ce qui a bougé, c'est à qui ils appartiennent :
 * élargir un ramassable élargissait le guetteur tapi, et rien ne l'aurait dit.
 *
 * Les deux alias survivent pour que le domaine des ennemis nomme ses postures
 * plutôt que d'aller lire l'alphabet du combat au milieu d'une machine à états.
 */
export const SILHOUETTE_GUETTEUR_TAPI = SILHOUETTE.GUETTEUR_TAPI;
export const SILHOUETTE_GUETTEUR_DRESSE = SILHOUETTE.GUETTEUR_DEBOUT;

/**
 * La silhouette d'un état, donc ses deux boîtes.
 *
 * **La hurtbox du guetteur passe de 12 à 20 px à l'image même où il annonce son
 * tir.** Ce n'est pas un détail d'équilibrage : tapi, il est deux fois plus dur
 * à toucher ; il ne devient une vraie cible qu'en se dressant. Le joueur qui lit
 * le télégraphe est donc **récompensé**, et pas seulement averti — c'est la
 * boucle qui justifie les cinq nœuds de cet archétype.
 *
 * Un mort n'a ni hurtbox ni hitbox : `AUCUNE` a les deux nulles, donc `lireBoite`
 * l'écarte des deux passes de croisement. C'est aussi ce qui rend inoffensif le
 * fait de lui retirer le drapeau de purge le temps de sa chute.
 */
export function silhouetteEnnemi(archetype: number, etat: number): number {
  if (etat === etatMortDe(archetype)) return SILHOUETTE.AUCUNE;
  if (archetype === ARCHETYPE.FANTASSIN) return SILHOUETTE.FANTASSIN;
  return etat === ETAT_GUETTEUR.TAPI ? SILHOUETTE_GUETTEUR_TAPI : SILHOUETTE_GUETTEUR_DRESSE;
}

/** Le corps qui se cogne au décor. Douze de large pour les deux, toujours. */
const CORPS_L = 12;
const CORPS_H_FANTASSIN = 26;
const CORPS_H_GUETTEUR_TAPI = 12;
const CORPS_H_GUETTEUR_DEBOUT = 22;

function hauteurCorps(archetype: number, etat: number): number {
  if (archetype === ARCHETYPE.FANTASSIN) return CORPS_H_FANTASSIN;
  return etat === ETAT_GUETTEUR.TAPI ? CORPS_H_GUETTEUR_TAPI : CORPS_H_GUETTEUR_DEBOUT;
}

/** Images de mise en place avant que le guetteur soit vraiment tapi. */
const IMAGES_SURGISSEMENT = 12;
/** Images pendant lesquelles la pose de tir se voit encore après le dernier coup. */
const IMAGES_POSE_TIR = 6;
/** Images de recul du fantassin au début de son repli ; il tient ensuite sa place. */
const IMAGES_RECUL = 12;
/** Tolérance en pixels sur l'arrivée au poste : un poste au pixel ne s'atteint jamais. */
const TOLERANCE_POSTE = 8;

/**
 * La pose nommée d'un état, à une image donnée dans cet état.
 *
 * Elle ne dépend que de `(archetype, etat, imageDansEtat)` : aucune horloge,
 * aucune transition implicite. Le domaine des ennemis pilote, le pantin dessine.
 * C'est ce qui garantit qu'un télégraphe ne peut pas diverger de l'état réel —
 * il **est** l'état, et le jeu ne peut donc pas mentir au joueur.
 */
export function poseEnnemi(archetype: number, etat: number, imageDansEtat: number): number {
  if (archetype === ARCHETYPE.FANTASSIN) {
    switch (etat) {
      case ETAT_FANTASSIN.VISEE:
        return POSE_ENNEMI.FANTASSIN_EPAULE;
      case ETAT_FANTASSIN.RAFALE:
        return POSE_ENNEMI.FANTASSIN_TIR;
      case ETAT_FANTASSIN.REPLI:
        // Les premières images gardent la pose de tir : le repli commence par
        // une sortie de tir, pas par un demi-tour.
        return imageDansEtat < IMAGES_POSE_TIR
          ? POSE_ENNEMI.FANTASSIN_TIR
          : POSE_ENNEMI.FANTASSIN_REPLI;
      case ETAT_FANTASSIN.MORT:
        return POSE_ENNEMI.FANTASSIN_CHUTE;
      default:
        return POSE_ENNEMI.FANTASSIN_MARCHE;
    }
  }
  switch (etat) {
    case ETAT_GUETTEUR.VISEE:
      return POSE_ENNEMI.GUETTEUR_BRAS_TENDU;
    case ETAT_GUETTEUR.TIR:
      return POSE_ENNEMI.GUETTEUR_TIR;
    case ETAT_GUETTEUR.RECUPERATION:
      return imageDansEtat < IMAGES_POSE_TIR
        ? POSE_ENNEMI.GUETTEUR_TIR
        : POSE_ENNEMI.GUETTEUR_DEBOUT;
    case ETAT_GUETTEUR.MORT:
      return POSE_ENNEMI.GUETTEUR_CHUTE;
    default:
      // Il finit de se mettre en place : enfoui, puis tapi.
      return imageDansEtat < IMAGES_SURGISSEMENT
        ? POSE_ENNEMI.GUETTEUR_ENFOUI
        : POSE_ENNEMI.GUETTEUR_TAPI;
  }
}

/** Écrit les douze angles de la pose de cet état dans un tampon de l'appelant. */
export function poserPantinEnnemi(
  hors: Int32Array,
  archetype: number,
  etat: number,
  imageDansEtat: number,
): void {
  poseNommee(hors, poseEnnemi(archetype, etat, imageDansEtat));
}

// ─── Les capteurs ───────────────────────────────────────────────────────────
//
// Ni perception, ni chemin, ni ligne de vue : une distance sur une bande en X et
// une bande en Y. Un ennemi de run-and-gun n'a rien à comprendre du terrain — il
// doit être **lisible**, et un adversaire qui contourne un obstacle est
// exactement ce qui rend son prochain geste imprévisible.

const abs = (n: number): number => (n < 0 ? -n : n);

/** L'emplacement du joueur vivant le plus proche en X, ou `-1` s'il n'y en a pas. */
export function joueurLePlusProche(m: Monde, i: number): number {
  const c = m.c;
  const x = c.x[i]!;
  let meilleur = -1;
  let meilleureDistance = 0;
  for (let j = 0; j < NB_ENTITES; j += 1) {
    if (c.genre[j] !== GENRE.JOUEUR) continue;
    if (c.pv[j]! <= 0) continue;
    const d = abs(c.x[j]! - x);
    if (meilleur >= 0 && d >= meilleureDistance) continue;
    meilleur = j;
    meilleureDistance = d;
  }
  return meilleur;
}

// ─── La naissance ───────────────────────────────────────────────────────────

const I_PRNG = DEPART_SCALAIRES + SCA.prngEtat;

/** Un coup au but tue le joueur : la question du dosage ne se pose pas. */
const DEGATS_TIR = 1;

/** L'arc de chute d'un corps, en Q24.8. Il part vers l'arrière, puis il tombe. */
const IMPULSION_MORT_Y = -512;
const IMPULSION_MORT_X_FANTASSIN = 80; // check-reglages: une impulsion en Q24.8, pas une zone morte de caméra
const IMPULSION_MORT_X_GUETTEUR = 64;

/**
 * La gravité subie par un ennemi : **celle du personnage**, et plus la sienne.
 *
 * Ce fichier en portait une, à 64, avec la promesse écrite qu'elle disparaîtrait
 * « le jour où le personnage en apporte la sienne ». Il en apporte deux —
 * `GRAVITE_MONTEE` et `GRAVITE_DESCENTE` — et c'est la montée qu'on prend, pour
 * la raison qui vaut déjà pour la grenade : l'asymétrie montée/descente est une
 * **affordance de contrôle**, elle existe pour que le joueur corrige sa
 * trajectoire au sommet. Un corps qui retombe de son perchoir ne corrige rien,
 * donc il n'y a pas droit — une seule gravité, la même dans les deux sens.
 */
const GRAVITE = GRAVITE_MONTEE;

/**
 * Crée un ennemi et rend son identifiant complet, ou `-1` si le bassin est plein.
 *
 * `yPx` est l'ordonnée des **pieds** : c'est la convention de boîte du moteur, et
 * c'est aussi ce que la partition écrit — le dessus d'un bloc ou la ligne du sol.
 */
export function creerEnnemi(
  m: Monde,
  archetype: number,
  xPx: number,
  yPx: number,
  variante: number,
  regard: number,
  postePx: number,
  mesure: number,
  vague: number,
  difficulte: number,
): number {
  const id = creerEntite(m, GENRE.ENNEMI, (xPx * UN) | 0, (yPx * UN) | 0);
  if (id < 0) return -1;
  const i = indexDe(id);
  const c = m.c;

  // Le poste tient sur quatorze bits non signés : un `x` relatif au bord gauche
  // d'une caméra à l'origine peut être négatif, et il vaut alors zéro plutôt que
  // de se replier sur une valeur immense à l'autre bout du couloir.
  const poste = postePx < 0 ? 0 : postePx;
  c.animHorloge[i] =
    (archetype & MEMO_ARCHETYPE) |
    (((vague + 1) << DEC_VAGUE) & MEMO_VAGUE) |
    ((mesure << DEC_MESURE) & MEMO_MESURE) |
    ((poste << DEC_POSTE) & MEMO_POSTE);
  c.variante[i] = variante;
  c.regard[i] = regard < 0 ? -1 : 1;
  c.couche[i] = COUCHE_COLLISION.ENNEMI;
  c.masque[i] = COUCHE_COLLISION.JOUEUR;
  c.drapeaux[i] = DRAPEAU.ACTEUR;
  c.pv[i] = parametre(archetype, difficulte, variante, PARAM.PV);
  c.degats[i] = parametre(archetype, difficulte, variante, PARAM.DEG_CONTACT);
  c.bodyL[i] = CORPS_L;

  entrerEtat(m, i, archetype === ARCHETYPE.FANTASSIN ? ETAT_FANTASSIN.ENTREE : ETAT_GUETTEUR.TAPI, difficulte);
  return id;
}

// ─── L'entrée dans un état ──────────────────────────────────────────────────

/**
 * Le seul endroit qui écrit `etat`.
 *
 * Il arme le minuteur, pose les boîtes de la nouvelle posture et — pour les deux
 * états de télégraphe — **fige la direction de tir**. La figer ici plutôt qu'au
 * moment du tir n'est pas un détail d'implémentation : c'est la garantie
 * mécanique qu'aucun chemin de code ne peut la réviser en cours de télégraphe.
 */
export function entrerEtat(m: Monde, i: number, etat: number, difficulte: number): void {
  const c = m.c;
  const a = archetypeDe(m, i);
  const v = c.variante[i]!;
  const p = (param: number): number => parametre(a, difficulte, v, param);

  c.etat[i] = etat;
  c.etatDepuis[i] = m.s[SCA.numeroImage]!;
  c.minuterie[i] = 0;
  c.animImage[i] = 0;
  c.anim[i] = silhouetteEnnemi(a, etat);
  c.bodyH[i] = hauteurCorps(a, etat);

  if (etat === etatMortDe(a)) {
    c.minuterie[i] = p(PARAM.MORT);
    c.vy[i] = IMPULSION_MORT_Y;
    // Il part à l'opposé de son regard : il encaisse de face, donc il recule.
    c.vx[i] =
      -c.regard[i]! *
      (a === ARCHETYPE.FANTASSIN ? IMPULSION_MORT_X_FANTASSIN : IMPULSION_MORT_X_GUETTEUR);
    return;
  }

  if (a === ARCHETYPE.FANTASSIN) {
    switch (etat) {
      case ETAT_FANTASSIN.VISEE:
        c.minuterie[i] = p(PARAM.TELEGRAPHE);
        c.visee[i] = c.regard[i]! > 0 ? DIR_DROITE : DIR_GAUCHE;
        c.vx[i] = 0;
        break;
      case ETAT_FANTASSIN.RAFALE:
        c.animImage[i] = p(PARAM.RAFALE);
        break;
      case ETAT_FANTASSIN.REPLI:
        c.minuterie[i] = p(PARAM.RECUP);
        break;
      default:
        break;
    }
    return;
  }

  switch (etat) {
    case ETAT_GUETTEUR.TAPI:
      c.minuterie[i] = IMAGES_SURGISSEMENT;
      break;
    case ETAT_GUETTEUR.VISEE: {
      c.minuterie[i] = p(PARAM.TELEGRAPHE);
      // Il se tourne vers sa cible en se dressant, et c'est la dernière fois.
      const cible = joueurLePlusProche(m, i);
      if (cible >= 0) c.regard[i] = c.x[cible]! > c.x[i]! ? 1 : -1;
      c.visee[i] = c.regard[i]! > 0 ? DIR_BAS_DROITE : DIR_BAS_GAUCHE;
      break;
    }
    case ETAT_GUETTEUR.TIR:
      c.animImage[i] = p(PARAM.RAFALE);
      break;
    case ETAT_GUETTEUR.RECUPERATION:
      // La fenêtre de riposte, puis le repos. Les deux durées se suivent dans le
      // même minuteur : le guetteur est une horloge, le joueur doit l'apprendre.
      c.minuterie[i] = p(PARAM.RECUP) + p(PARAM.COOLDOWN);
      break;
    default:
      break;
  }
}

// ─── Le tir ─────────────────────────────────────────────────────────────────

/** Tampons de travail, alloués une fois à l'import. Le tir est un chemin chaud. */
const ANGLES = new Int32Array(POSE_LONGUEUR);
const POINTE = new Int32Array(2);

/**
 * Un projectile, à direction et vitesse **figées à l'émission**.
 *
 * Le point de départ est la bouche de l'arme du pantin, recalculée par la
 * cinématique plutôt que lue dans une constante : si le point d'apparition et le
 * dessin divergent, c'est l'arme qu'on croit et le tir qu'on subit.
 */
function tirer(m: Monde, i: number, a: number, difficulte: number): void {
  const c = m.c;
  const etat = c.etat[i]!;
  const dir = c.visee[i]!;
  poserPantinEnnemi(ANGLES, a, etat, 0);
  pointeArme(
    a === ARCHETYPE.FANTASSIN ? SQUELETTE_FANTASSIN : SQUELETTE_GUETTEUR,
    ANGLES,
    c.x[i]!,
    c.y[i]!,
    c.regard[i]!,
    POINTE,
  );

  const id = creerEntite(m, GENRE.TIR_ENNEMI, POINTE[0]!, POINTE[1]!);
  if (id < 0) return;
  const b = indexDe(id);
  const vitesse = parametre(a, difficulte, c.variante[i]!, PARAM.V_TIR) as Fixe;

  c.couche[b] = COUCHE_COLLISION.TIR_ENNEMI;
  c.masque[b] = COUCHE_COLLISION.JOUEUR;
  c.anim[b] = SILHOUETTE.BALLE_ENNEMIE;
  c.pv[b] = 1;
  c.degats[b] = DEGATS_TIR;
  c.regard[b] = 1;
  c.visee[b] = dir;
  // Le propriétaire est l'identifiant complet : c'est lui qui empêche une balle
  // de tuer son tireur, et il doit donc porter la génération.
  c.proprietaire[b] = i | (c.generation[i]! << SUB);
  c.vx[b] = fmul(vitesse, DIRECTIONS[dir * 2]! as Fixe);
  c.vy[b] = fmul(vitesse, DIRECTIONS[dir * 2 + 1]! as Fixe);
}

// ─── Les minuteurs, à 60 Hz ─────────────────────────────────────────────────

/**
 * L'émission d'une rafale, partagée par les deux archétypes.
 *
 * La cadence s'applique **aussi au dernier coup** : sans elle, une rafale d'un
 * seul coup — le guetteur standard — traverserait son état de tir dans la même
 * image, et le pantin n'aurait jamais l'occasion d'être dessiné en train de
 * tirer. C'est aussi ce qui donne au fantassin la période annoncée de
 * 24 + 30 + 28 + 45 = 127 images entre deux débuts de rafale.
 */
function tickRafale(m: Monde, i: number, a: number, difficulte: number, suivant: number): void {
  const c = m.c;
  c.vx[i] = 0;
  const t = c.minuterie[i]!;
  if (t > 0) {
    c.minuterie[i] = t - 1;
    return;
  }
  const reste = c.animImage[i]!;
  if (reste <= 0) {
    entrerEtat(m, i, suivant, difficulte);
    return;
  }
  tirer(m, i, a, difficulte);
  c.animImage[i] = reste - 1;
  // `CADENCE - 1` et non `CADENCE` : le coup consomme l'image où le minuteur
  // atteint zéro, donc l'attente qui suit en compte une de moins. Sans ce
  // pixel-là, trois coups s'étalent sur 33 images au lieu de 30.
  c.minuterie[i] = parametre(a, difficulte, c.variante[i]!, PARAM.CADENCE) - 1;
}

/** La chute d'un corps, puis la libération de l'emplacement. */
function tickMort(m: Monde, i: number): void {
  const c = m.c;
  const reste = c.minuterie[i]! - 1;
  c.minuterie[i] = reste;
  // On marque, on ne libère pas : `purger` s'en charge en fin d'image, et une
  // entité effacée au milieu d'un parcours verrait ses canaux disparaître sous
  // les pieds de la passe en cours.
  if (reste <= 0) c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
}

function tick60Fantassin(m: Monde, i: number, difficulte: number): void {
  const c = m.c;
  const v = c.variante[i]!;
  const p = (param: number): number => parametre(ARCHETYPE.FANTASSIN, difficulte, v, param);

  switch (c.etat[i]) {
    case ETAT_FANTASSIN.ENTREE: {
      const poste = postePxDe(m, i);
      const x = c.x[i]! >> SUB;
      const sens = poste > x ? 1 : poste < x ? -1 : 0;
      c.vx[i] = sens * p(PARAM.V_AVANT);
      break;
    }
    case ETAT_FANTASSIN.MARCHE: {
      c.vx[i] = c.animImage[i]! * p(PARAM.V_AVANT);
      const t = c.minuterie[i]!;
      if (t > 0) c.minuterie[i] = t - 1;
      break;
    }
    case ETAT_FANTASSIN.VISEE: {
      c.vx[i] = 0;
      const reste = c.minuterie[i]! - 1;
      c.minuterie[i] = reste;
      if (reste > 0) break;
      // Le premier coup part sur l'image même où le télégraphe expire, jamais la
      // suivante : vingt-quatre images de signal, pas vingt-cinq.
      entrerEtat(m, i, ETAT_FANTASSIN.RAFALE, difficulte);
      tickRafale(m, i, ARCHETYPE.FANTASSIN, difficulte, ETAT_FANTASSIN.REPLI);
      break;
    }
    case ETAT_FANTASSIN.RAFALE:
      tickRafale(m, i, ARCHETYPE.FANTASSIN, difficulte, ETAT_FANTASSIN.REPLI);
      break;
    case ETAT_FANTASSIN.REPLI: {
      const depuis = m.s[SCA.numeroImage]! - c.etatDepuis[i]!;
      c.vx[i] = depuis < IMAGES_RECUL ? -c.regard[i]! * p(PARAM.V_ARRIERE) : 0;
      const t = c.minuterie[i]!;
      if (t > 0) c.minuterie[i] = t - 1;
      break;
    }
    default:
      tickMort(m, i);
      break;
  }
}

function tick60Guetteur(m: Monde, i: number, difficulte: number): void {
  const c = m.c;
  c.vx[i] = 0;
  switch (c.etat[i]) {
    case ETAT_GUETTEUR.VISEE: {
      const reste = c.minuterie[i]! - 1;
      c.minuterie[i] = reste;
      if (reste > 0) break;
      entrerEtat(m, i, ETAT_GUETTEUR.TIR, difficulte);
      tickRafale(m, i, ARCHETYPE.GUETTEUR, difficulte, ETAT_GUETTEUR.RECUPERATION);
      break;
    }
    case ETAT_GUETTEUR.TIR:
      tickRafale(m, i, ARCHETYPE.GUETTEUR, difficulte, ETAT_GUETTEUR.RECUPERATION);
      break;
    case ETAT_GUETTEUR.TAPI:
    case ETAT_GUETTEUR.RECUPERATION: {
      const t = c.minuterie[i]!;
      if (t > 0) c.minuterie[i] = t - 1;
      break;
    }
    default:
      tickMort(m, i);
      break;
  }
}

// ─── Les décisions, à 10 Hz ─────────────────────────────────────────────────

/**
 * L'ennemi est-il **dans le cadre** ?
 *
 * Les deux portées d'engagement — 168 px pour le fantassin, 176 pour le
 * guetteur — sont annotées « il tire depuis le bord visible, jamais hors
 * champ », et elles supposent un joueur au milieu de l'écran. Il n'y est jamais :
 * la caméra le tient à son ancre droite dès qu'il avance, c'est-à-dire à 192 px
 * du bord gauche, et il ne reste alors que **128 px** de cadre devant lui. Les
 * quarante pixels d'écart, ce sont exactement ceux où naît le premier fantassin
 * du couloir — qui s'arrêtait donc juste après le bord droit pour y tirer,
 * invisible, sur un joueur qui n'avait rien à lire.
 *
 * On ne touche pas aux portées : elles règlent la distance de combat, et la
 * corriger déréglerait aussi les rencontres où le joueur recule. On ajoute la
 * condition qui manquait, celle que le commentaire du réglage énonçait déjà.
 * Le fantassin, lui, continue de marcher tant qu'il n'est pas entré — sans quoi
 * on aurait remplacé un tireur invisible par une statue invisible.
 */
function dansLeCadre(m: Monde, i: number): boolean {
  const x = m.c.x[i]! >> SUB;
  const camGauche = m.s[SCA.cameraX]! >> SUB;
  return x >= camGauche && x <= camGauche + LARGEUR_ECRAN;
}

function penserFantassin(m: Monde, i: number, difficulte: number): void {
  const c = m.c;
  const etat = c.etat[i]!;
  // On ne renonce pas à un télégraphe commencé, et un mort ne décide plus.
  if (etat === ETAT_FANTASSIN.VISEE || etat === ETAT_FANTASSIN.RAFALE) return;
  if (etat === ETAT_FANTASSIN.MORT) return;

  const v = c.variante[i]!;
  const p = (param: number): number => parametre(ARCHETYPE.FANTASSIN, difficulte, v, param);

  if (etat === ETAT_FANTASSIN.REPLI) {
    if (c.minuterie[i]! > 0) return;
    entrerEtat(m, i, ETAT_FANTASSIN.MARCHE, difficulte);
    c.minuterie[i] = p(PARAM.COOLDOWN);
    return;
  }

  const cible = joueurLePlusProche(m, i);
  const x = c.x[i]! >> SUB;
  const y = c.y[i]! >> SUB;

  if (etat === ETAT_FANTASSIN.ENTREE) {
    const auPoste = abs(x - postePxDe(m, i)) <= TOLERANCE_POSTE;
    const engage =
      cible >= 0 &&
      abs((c.x[cible]! >> SUB) - x) < p(PARAM.PORTEE_MAX) &&
      abs((c.y[cible]! >> SUB) - y) <= p(PARAM.BANDE_Y);
    if (auPoste || engage) entrerEtat(m, i, ETAT_FANTASSIN.MARCHE, difficulte);
    return;
  }

  // MARCHE — et c'est le seul endroit de toute la machine où il se retourne.
  if (cible < 0) {
    c.animImage[i] = 0;
    return;
  }
  const cx = c.x[cible]! >> SUB;
  const vers = cx >= x ? 1 : -1;
  c.regard[i] = vers;
  const d = abs(cx - x);
  const dy = abs((c.y[cible]! >> SUB) - y);

  if (dy > p(PARAM.BANDE_Y) || d > p(PARAM.PORTEE_MAX) || !dansLeCadre(m, i)) {
    c.animImage[i] = vers;
    return;
  }
  if (d < p(PARAM.PORTEE_MIN)) {
    c.animImage[i] = -vers;
    // L'unique tirage aléatoire de toute la machine, et il passe par le
    // générateur à graine : le fantassin est varié **et** rejouable.
    if (aleaBorne(m.mots, I_PRNG, 4) === 0) entrerEtat(m, i, ETAT_FANTASSIN.REPLI, difficulte);
    return;
  }
  if (c.minuterie[i]! === 0) {
    entrerEtat(m, i, ETAT_FANTASSIN.VISEE, difficulte);
    return;
  }
  c.animImage[i] = 0;
}

function penserGuetteur(m: Monde, i: number, difficulte: number): void {
  const c = m.c;
  const etat = c.etat[i]!;
  if (etat === ETAT_GUETTEUR.VISEE || etat === ETAT_GUETTEUR.TIR) return;
  if (etat === ETAT_GUETTEUR.MORT) return;
  if (etat === ETAT_GUETTEUR.RECUPERATION && c.minuterie[i]! > 0) return;

  const cible = joueurLePlusProche(m, i);
  const eveil = parametre(ARCHETYPE.GUETTEUR, difficulte, c.variante[i]!, PARAM.PORTEE_MAX);
  const enPortee =
    cible >= 0 &&
    abs((c.x[cible]! >> SUB) - (c.x[i]! >> SUB)) <= eveil &&
    dansLeCadre(m, i);

  if (enPortee) {
    entrerEtat(m, i, ETAT_GUETTEUR.VISEE, difficulte);
    return;
  }
  // Le joueur s'est éloigné pendant la récupération : il se recouche au lieu de
  // rester debout à découvert. Aucun tirage : le guetteur est une horloge.
  if (etat === ETAT_GUETTEUR.RECUPERATION) entrerEtat(m, i, ETAT_GUETTEUR.TAPI, difficulte);
}

// ─── La boucle ──────────────────────────────────────────────────────────────

/** Marge de purge des projectiles ennemis : au-delà, ils ne reviendront pas. */
const MARGE_PURGE_TIR = 32;

/**
 * Un projectile ennemi avance, puis rend son emplacement s'il a quitté le cadre
 * ou s'est planté dans un mur.
 *
 * Il est déplacé **ici** et non par une passe générale : `pasProjectiles` ne
 * connaît que les balles, grenades et souffles du joueur, et la convention de la
 * maison est que chaque domaine déplace ce qu'il émet. Sans la purge, le bassin
 * se remplit en une minute de jeu, `creerEntite` finit par rendre `-1`, et un
 * verrou dont la vague n'a pas pu naître ne se rouvre jamais — un blocage
 * inexplicable au quatrième verrou.
 */
function pasTirEnnemi(m: Monde, d: Decor, i: number, camGauchePx: number): void {
  const c = m.c;
  deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ENNEMI);
  if (c.etat[i] === ETAT_IMPACT_DECOR) {
    c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
    return;
  }
  const x = c.x[i]! >> SUB;
  if (x < camGauchePx - MARGE_PURGE_TIR || x > camGauchePx + LARGEUR_ECRAN + MARGE_PURGE_TIR) {
    c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
  }
}

/**
 * Le parcours du bassin. Appelé une fois par image.
 *
 * **Ordre attendu dans le pas de simulation** : après `resoudreCombat` et avant
 * `purger`. Le domaine 02 n'expose pas de drapeau « touché cette image » — sa
 * boucle de croisement retranche les points de vie et marque `DRAPEAU.MORT` sur
 * place. Les dix-huit images de chute n'existent donc que si l'on passe ici
 * entre les deux : on reprend le drapeau à l'ennemi, on le met en état de mort,
 * et c'est ce fichier qui rendra l'emplacement quand la chute sera finie. Placé
 * avant le combat, tout marcherait encore — les corps disparaîtraient
 * simplement à l'instant du coup.
 */
export function avancerEnnemis(
  m: Monde,
  d: Decor,
  difficulte: number,
  file: FileEvenements | null = null,
): void {
  const c = m.c;
  const image = m.s[SCA.numeroImage]!;
  const camGauchePx = m.s[SCA.cameraX]! >> SUB;

  for (let i = 0; i < NB_ENTITES; i += 1) {
    const genre = c.genre[i]!;
    if (genre !== GENRE.ENNEMI && genre !== GENRE.TIR_ENNEMI) continue;
    // Une entité gelée par un arrêt sur image ne bouge pas : le hitstop est un
    // compteur *dans* la simulation, jamais un pas sauté.
    if (image < c.gelJusqua[i]!) continue;
    if (genre === GENRE.TIR_ENNEMI) {
      if ((c.drapeaux[i]! & DRAPEAU.MORT) === 0) pasTirEnnemi(m, d, i, camGauchePx);
      continue;
    }

    const a = archetypeDe(m, i);
    const mort = etatMortDe(a);

    // ─── En amont : les dégâts de l'image, puis la sortie de cadre ───────────
    // On **reprend** le drapeau que la boucle de combat vient de poser : ses
    // dix-huit images de chute lui appartiennent, et c'est `tickMort` qui le
    // reposera quand elles seront écoulées. Sans cette ligne, un ennemi tué
    // disparaîtrait dans l'image du coup, sans un corps.
    if (c.etat[i] !== mort && c.pv[i]! <= 0) {
      c.drapeaux[i] = c.drapeaux[i]! & ~DRAPEAU.MORT;
      entrerEtat(m, i, mort, difficulte);
      // **Le seul endroit du moteur qui sache qu'un ennemi vient de tomber.**
      // `resoudreCombat` retranche les points de vie sans laisser de marqueur —
      // « il n'existe pas de marqueur touché cette image » — et c'est ici qu'on
      // reprend le drapeau qu'il a posé. Sans cette ligne, abattre un homme ne
      // fait aucun bruit : on l'entend tout de suite en jouant, et jamais dans
      // un test qui ne regarde que des points de vie.
      if (file !== null) {
        pousserAuCadre(m, file, EVENEMENT.impact, c.x[i]!, c.y[i]!, TRAUMA_GROS_ENNEMI);
      }
    }
    if ((c.drapeaux[i]! & DRAPEAU.MORT) !== 0) continue;

    const purge = parametre(a, difficulte, c.variante[i]!, PARAM.PURGE);
    const x = c.x[i]! >> SUB;
    if (x < camGauchePx - purge || x > camGauchePx + LARGEUR_ECRAN + purge) {
      c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
      continue;
    }
    // **Le vide sous la carte tue aussi les ennemis.** La purge ci-dessus ne
    // regarde que l'abscisse : un fantassin qui marchait vers le joueur et
    // tombait dans un trou continuait de tomber, à seize pixels par image,
    // indéfiniment — hors de portée de toute balle, et toujours compté debout
    // par `vivantsDeLaVague`. Au verrou 1 du couloir-02, le premier fantassin
    // naît à quatre-vingts pixels derrière le cadre, juste après le trou
    // `[1900, 1948]`, et le traverse en venant : la vague ne se vidait jamais,
    // le maître ne naissait jamais, le verrou ne s'ouvrait jamais. C'est le
    // même défaut que `dansLeVide` a corrigé pour le joueur, du même côté de la
    // même règle de `decor.ts` — « vide mortel en bas » —, et il se lit ici,
    // dans le seul pas qui sache qu'un ennemi est tombé.
    if (dansLeVide(m, d, i)) {
      c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
      continue;
    }

    // ─── La gravité, subie par tout le monde y compris les corps ─────────────
    if ((c.drapeaux[i]! & DRAPEAU.AU_SOL) === 0) {
      const vy = c.vy[i]! + GRAVITE;
      c.vy[i] = vy > V_CHUTE_MAX ? V_CHUTE_MAX : vy;
    }

    // ─── Les minuteurs à 60 Hz, le déplacement, puis les décisions à 10 Hz ───
    if (a === ARCHETYPE.FANTASSIN) tick60Fantassin(m, i, difficulte);
    else tick60Guetteur(m, i, difficulte);

    // Il se déplace lui-même, comme le joueur : la boucle ne repassera pas
    // dessus. Deux passes de déplacement, et il avancerait deux fois par image.
    deplacerActeur(m, d, i);

    if (!doitPenser(i, image)) continue;
    if (a === ARCHETYPE.FANTASSIN) penserFantassin(m, i, difficulte);
    else penserGuetteur(m, i, difficulte);
  }
}
