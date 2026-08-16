/**
 * La pose : douze entiers qui décrivent un personnage entier.
 *
 * `pose()` lit **cinq entiers** — `etat`, `tickEtat`, `visee`, `surcouche`,
 * `tickSurcouche` — et écrit douze angles et décalages dans un tampon fourni
 * par l'appelant. Ces cinq entiers existent déjà dans la simulation pour des
 * raisons de jeu : la machine à états, le coyote time, la table de visée, la
 * cadence de tir. **L'animation n'ajoute donc pas un mot à l'instantané, pas un
 * octet à l'empreinte.** Un atlas de sprites, lui, aurait exigé un index
 * d'image et un compteur par entité, à sérialiser et à resynchroniser.
 *
 * Deux décisions structurent tout le fichier.
 *
 * 1. **La direction n'est pas un paramètre.** Le pantin est toujours calculé
 *    face à droite ; aller à gauche, c'est nier les x locaux au moment de
 *    l'émission (voir `silhouette.ts`). Cela divise par deux la surface de test,
 *    supprime toute table miroir, et fait partir le recul du tir dans le bon
 *    sens des deux côtés sans une ligne de plus.
 * 2. **Le tir et la grenade sont des surcouches**, pas des états. Elles
 *    n'écrasent que le torse et le bras armé ; les jambes restent à la
 *    locomotion. Sans cette séparation, tirer multiplierait par cinq le nombre
 *    de poses de jambes à dessiner et à relire.
 *
 * Les poses sont **tenues**, jamais interpolées : à 320×180 la sortie est
 * quantifiée au pixel, et une interpolation ne produirait que du tremblement
 * sous-pixel. Si un jalon montre que la course saccade, elle s'ajoute ici en six
 * lignes sans toucher aux tables.
 */

import {
  AMPLITUDE_RESPIRATION,
  ANGLE_VISEE,
  CYCLE_COURSE,
  DECALAGE_RESPIRATION,
  DUREE_GRENADE,
  DUREE_TIR,
  FINS_MORT,
  NB_POSES_ENNEMI,
  POSE_LONGUEUR,
  TABLE_ACCROUPI,
  TABLE_CHUTE,
  TABLE_COURSE,
  TABLE_ENNEMI,
  TABLE_GRENADE,
  TABLE_MORT,
  TABLE_REPOS,
  TABLE_SAUT,
  TABLE_TIR,
  TABLE_TOUCHE,
  TICKS_PAR_POSE_COURSE,
  TICKS_PAR_POSE_GRENADE,
} from './poses.js';

/**
 * Les douze colonnes du vecteur de pose.
 *
 * `N` est le membre **proche** de la caméra, dessiné devant ; `F` le membre
 * **éloigné**, reculé d'un pixel en x pour feindre la profondeur. Le bras `N`
 * est le bras armé : c'est lui que la visée pilote.
 *
 * `DX` et `DY` ne sont pas des angles mais un décalage du bassin en Q24.8. Ils
 * portent la respiration du repos, le rebond de la course, l'accroupissement et
 * l'effondrement de la mort — quatre effets pour deux colonnes.
 */
export const A = {
  TORSE: 0,
  TETE: 1,
  CUISSE_N: 2,
  TIBIA_N: 3,
  CUISSE_F: 4,
  TIBIA_F: 5,
  EPAULE_N: 6,
  COUDE_N: 7,
  EPAULE_F: 8,
  COUDE_F: 9,
  DX: 10,
  DY: 11,
} as const;

/**
 * Les sept états que le pantin sait dessiner.
 *
 * Le nom porte `_POSE` parce que le pantin ne possède pas cet alphabet : c'est
 * la machine à états du personnage qui le range dans `CANAL.etat`, et le pantin
 * n'en est que la face dessinable. Prétendre le contraire en l'appelant `ETAT`
 * ferait croire, le jour où les deux se rencontrent dans un même import, qu'il
 * n'y en a qu'un.
 */
export const ETAT_POSE = {
  REPOS: 0,
  COURSE: 1,
  SAUT: 2,
  CHUTE: 3,
  ACCROUPI: 4,
  TOUCHE: 5,
  MORT: 6,
} as const;

/** Ce qui se pose par-dessus la locomotion, sans jamais toucher aux jambes. */
export const SURCOUCHE = { AUCUNE: 0, TIR: 1, GRENADE: 2 } as const;

/**
 * La visée **canonique** : toujours exprimée « vers l'avant », cinq valeurs.
 *
 * À ne pas confondre avec le code de visée du pavé directionnel, qui en compte
 * huit et qui distingue la gauche de la droite. Les huit codes se projettent ici
 * par `VISEE_PAR_CODE`, et la gauche devient un signe. **Vingt images d'atlas
 * remplacées par cinq entiers**, et c'est l'économie centrale du projet.
 */
export const VISEE_CANON = {
  HAUT: 0,
  HAUT_AVANT: 1,
  AVANT: 2,
  BAS_AVANT: 3,
  BAS: 4,
} as const;

export const NB_VISEES = 5;

/**
 * Les huit codes du pavé → la visée canonique.
 *
 * L'ordre des codes est celui du domaine des entrées : droite 0, haut-droite 1,
 * haut 2, haut-gauche 3, gauche 4, bas-gauche 5, bas 6, bas-droite 7.
 */
export const VISEE_PAR_CODE: Int32Array = new Int32Array([
  VISEE_CANON.AVANT, VISEE_CANON.HAUT_AVANT, VISEE_CANON.HAUT, VISEE_CANON.HAUT_AVANT,
  VISEE_CANON.AVANT, VISEE_CANON.BAS_AVANT, VISEE_CANON.BAS, VISEE_CANON.BAS_AVANT,
]);

/**
 * Le sens de la même visée : `+1` à droite, `-1` à gauche, `0` pour le haut et
 * le bas purs.
 *
 * Zéro veut dire « garde le sens actuel » : viser au-dessus de soi n'est pas une
 * raison de faire volte-face, et un personnage qui pivote parce qu'on a poussé
 * le stick vers le haut est un défaut qu'on sent avant de savoir le nommer.
 */
export const SENS_PAR_CODE: Int32Array = new Int32Array([1, 1, 0, -1, -1, -1, 0, 1]);

/** Trois colonnes par ligne dans les deux tables de surcouche. */
const PAS_SURCOUCHE = 3;

/** L'angle absolu du bras armé pour une visée canonique. */
export function angleVisee(visee: number): number {
  const v = visee < 0 ? 0 : visee > NB_VISEES - 1 ? NB_VISEES - 1 : visee;
  return ANGLE_VISEE[v]!;
}

/**
 * Écrit la pose dans `hors`, douze entiers appartenant à l'appelant.
 *
 * Pure : ne lit que ses arguments et des tables constantes, n'alloue rien, ne
 * branche sur aucune horloge. Deux appels de mêmes arguments écrivent les mêmes
 * octets, aujourd'hui et dans dix mille images.
 *
 * `dir` n'est pas un paramètre — voir l'en-tête du fichier.
 */
export function pose(
  hors: Int32Array,
  etat: number,
  tickEtat: number,
  visee: number,
  surcouche: number,
  tickSurcouche: number,
): void {
  const tick = tickEtat > 0 ? tickEtat : 0;

  let table = TABLE_REPOS;
  let debut = 0;

  switch (etat) {
    case ETAT_POSE.COURSE:
      table = TABLE_COURSE;
      // Le cycle est ramené dans sa période **avant** la division : un
      // `tickEtat` qui monte à cent mille ne doit pas sortir de la table.
      debut = (((tick % CYCLE_COURSE) / TICKS_PAR_POSE_COURSE) | 0) * POSE_LONGUEUR;
      break;
    case ETAT_POSE.SAUT:
      table = TABLE_SAUT;
      break;
    case ETAT_POSE.CHUTE:
      table = TABLE_CHUTE;
      break;
    case ETAT_POSE.ACCROUPI:
      table = TABLE_ACCROUPI;
      break;
    case ETAT_POSE.TOUCHE:
      table = TABLE_TOUCHE;
      break;
    case ETAT_POSE.MORT: {
      table = TABLE_MORT;
      // Durées cumulées : on compare, on n'additionne pas. La dernière pose n'a
      // pas de fin — le cadavre reste, c'est une règle de jeu.
      let i = 0;
      while (i < FINS_MORT.length && tick >= FINS_MORT[i]!) i += 1;
      debut = i * POSE_LONGUEUR;
      break;
    }
    default:
      table = TABLE_REPOS;
      break;
  }

  for (let i = 0; i < POSE_LONGUEUR; i += 1) hors[i] = table[debut + i]!;

  // La respiration : un pixel toutes les trente-deux images. Elle ne touche que
  // `DY`, donc elle ne coûte ni pose ni colonne.
  if (etat === ETAT_POSE.REPOS && ((tick >> DECALAGE_RESPIRATION) & 1) !== 0) {
    hors[A.DY] = hors[A.DY]! + AMPLITUDE_RESPIRATION;
  }

  // Un blessé et un mort ne visent plus, et ne tirent plus : leurs deux bras
  // sont écrits en clair dans la table, et aucune surcouche ne les reprend.
  if (etat === ETAT_POSE.TOUCHE || etat === ETAT_POSE.MORT) return;

  const angle = angleVisee(visee);
  hors[A.EPAULE_N] = angle;
  hors[A.COUDE_N] = angle;

  const ts = tickSurcouche > 0 ? tickSurcouche : 0;

  if (surcouche === SURCOUCHE.TIR && ts < DUREE_TIR) {
    // Le recul est un **écart**, pas une pose : il s'ajoute à la visée courante,
    // quelle qu'elle soit, et se dissout en trois ticks. Les angles se referment
    // sur 256, le décalage de bassin non — c'est une longueur.
    const d = ts * PAS_SURCOUCHE;
    hors[A.EPAULE_N] = (hors[A.EPAULE_N]! + TABLE_TIR[d]!) & 255;
    hors[A.COUDE_N] = (hors[A.COUDE_N]! + TABLE_TIR[d + 1]!) & 255;
    hors[A.DX] = hors[A.DX]! + TABLE_TIR[d + 2]!;
    return;
  }

  if (surcouche === SURCOUCHE.GRENADE && ts < DUREE_GRENADE) {
    // Trois colonnes écrasées, et les jambes intactes : l'amorce de lancer ne
    // cloue pas le joueur au sol.
    const d = ((ts / TICKS_PAR_POSE_GRENADE) | 0) * PAS_SURCOUCHE;
    hors[A.TORSE] = TABLE_GRENADE[d]!;
    hors[A.EPAULE_N] = TABLE_GRENADE[d + 1]!;
    hors[A.COUDE_N] = TABLE_GRENADE[d + 2]!;
  }
}

/**
 * Écrit l'une des onze poses nommées d'ennemi.
 *
 * Elles sont **pilotées de l'extérieur** : aucune horloge ici, aucune transition
 * implicite. Le domaine des ennemis choisit la pose, le pantin la dessine. C'est
 * ce qui garantit qu'un télégraphe — l'épaulement du fantassin, le bras tendu du
 * guetteur — ne peut pas diverger de l'état réel : il **est** l'état, et non un
 * effet ajouté par-dessus.
 */
export function poseNommee(hors: Int32Array, nommee: number): void {
  const i = nommee < 0 ? 0 : nommee > NB_POSES_ENNEMI - 1 ? NB_POSES_ENNEMI - 1 : nommee;
  const debut = i * POSE_LONGUEUR;
  for (let k = 0; k < POSE_LONGUEUR; k += 1) hors[k] = TABLE_ENNEMI[debut + k]!;
}
