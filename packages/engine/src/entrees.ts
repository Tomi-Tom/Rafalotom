/**
 * Le mot d'entrée : seize bits par joueur et par image.
 *
 * Huit bits disent ce qui est **tenu**, huit disent ce qui vient d'être
 * **pressé**. Le brief tenait à un seul octet ; c'était une estimation, et elle
 * était fausse. À 144 Hz la boucle consomme deux à trois pas de simulation par
 * image d'affichage : un saut pressé puis relâché entre deux pas n'est tenu à
 * aucun moment où l'on regarde le clavier, et disparaît. Un saut qui ne part pas
 * est le pire défaut possible dans un jeu de ce genre. Le coût réel de la
 * correction est de deux octets par joueur et par image, soit rien.
 *
 * Ce fichier ne connaît ni `event.code`, ni index de manette : le client traduit
 * son matériel en deux octets — ce qui est tenu, ce qui a été tapoté depuis le
 * pas précédent — et `composerMot` fait le reste.
 */

import { BIT, FRONT, type Entrees } from './contrat.js';

/** Les huit bits de maintien. Au-dessus commencent les fronts. */
export const MASQUE_MAINTIEN = (1 << FRONT) - 1;

/** Les quatre bits de direction, isolés. */
export const MASQUE_PAVE =
  (1 << BIT.droite) | (1 << BIT.gauche) | (1 << BIT.haut) | (1 << BIT.bas);

/**
 * Les bits qui survivent une image quand on les tapote.
 *
 * Les directions en sont **exclues**, et ce n'est pas un détail : une direction
 * qui resterait posée une image de trop décalerait la visée d'un cran au moment
 * exact où le joueur tire. Le maintien d'une direction est une information
 * continue, l'appui sur une action est un évènement — on ne les traite pas
 * pareil.
 */
export const MASQUE_COLLANT =
  (1 << BIT.tir) | (1 << BIT.saut) | (1 << BIT.grenade);

/** Vrai si le bouton est tenu à ce pas. */
export function lireMaintien(
  entrees: Entrees,
  joueur: number,
  bit: number,
): boolean {
  return ((entrees[joueur]! >> bit) & 1) !== 0;
}

/** Vrai si le bouton vient d'être pressé à ce pas, et à ce pas seulement. */
export function lireFront(
  entrees: Entrees,
  joueur: number,
  bit: number,
): boolean {
  return ((entrees[joueur]! >> (bit + FRONT)) & 1) !== 0;
}

/**
 * Fabrique le mot d'un joueur à partir de ce que le client a observé.
 *
 * @param motPrecedent le mot du pas précédent — seuls ses bits de maintien
 *   comptent, et ils sont la seule base honnête pour détecter un front
 * @param maintien ce qui est physiquement tenu au moment du pas
 * @param tapotes ce qui a été pressé depuis le pas précédent, même si c'est
 *   déjà relâché ; seuls les bits collants en sont retenus
 */
export function composerMot(
  motPrecedent: number,
  maintien: number,
  tapotes: number,
): number {
  const tenu = (maintien | (tapotes & MASQUE_COLLANT)) & MASQUE_MAINTIEN;
  const front = tenu & ~(motPrecedent & MASQUE_MAINTIEN) & MASQUE_MAINTIEN;
  return tenu | (front << FRONT);
}

/** Le code que rend la table quand elle refuse de trancher. */
export const VISEE_CONSERVEE = -1;

/**
 * Les quatre bits de direction traduits en code de visée, sans un seul
 * branchement.
 *
 * L'indice est le quartet du contrat : `droite | gauche<<1 | haut<<2 | bas<<3`.
 * Les codes sont les huit directions dans l'ordre trigonométrique écran (y vers
 * le bas) : droite 0, haut-droite 1, haut 2, haut-gauche 3, gauche 4,
 * bas-gauche 5, bas 6, bas-droite 7.
 *
 * `VISEE_CONSERVEE` veut dire « garde la visée précédente » : elle n'est jamais
 * neutre, un personnage vise toujours quelque part. Deux touches opposées
 * s'annulent **sans mémoire** — c'est la seule règle de résolution qui reste
 * pure, donc la seule qui se rejoue à l'identique.
 */
export const VISEE_PAR_PAVE: readonly number[] = [
  /* ....  */ VISEE_CONSERVEE,
  /* D...  */ 0,
  /* .G..  */ 4,
  /* DG..  */ VISEE_CONSERVEE,
  /* ..H.  */ 2,
  /* D.H.  */ 1,
  /* .GH.  */ 3,
  /* DGH.  */ 2,
  /* ...B  */ 6,
  /* D..B  */ 7,
  /* .G.B  */ 5,
  /* DG.B  */ 6,
  /* ..HB  */ VISEE_CONSERVEE,
  /* D.HB  */ 0,
  /* .GHB  */ 4,
  /* DGHB  */ VISEE_CONSERVEE,
];

/** Résout la visée d'un mot, la précédente servant de repli. */
export function viseeDepuisMot(mot: number, viseePrecedente: number): number {
  const code = VISEE_PAR_PAVE[mot & MASQUE_PAVE]!;
  return code === VISEE_CONSERVEE ? viseePrecedente : code;
}
