/**
 * La table de couleurs du client, **dérivée** de celle du moteur.
 *
 * Elle vit dans son propre fichier parce qu'elle n'est pas du dessin : elle ne
 * touche ni à Pixi, ni au DOM, ni au canevas, et elle se vérifie donc sans rien
 * de tout cela.
 *
 * Il y avait, dans le peintre, seize teintes écrites à la main d'où deux cent
 * cinquante-six nuances étaient engendrées. Le moteur, lui, n'en émet que douze
 * — et **rien** ne garantissait que les deux listes parlaient des mêmes indices.
 * Elles ne le faisaient pas : l'indice 1 valait `NUIT` d'un côté et `blanc` de
 * l'autre, c'est-à-dire que le voile de fond du niveau, émis en `COULEUR.NUIT`,
 * se peignait en blanc plein écran, et toutes les autres couleurs étaient
 * décalées de la même façon. Un défaut invisible en test, impossible à manquer à
 * l'œil.
 *
 * `engine/src/palette.ts` fait autorité — c'est le moteur qui décide de la
 * couleur du jeu, le client obéit — et c'est le seul fichier du dépôt où un
 * littéral de couleur a le droit d'exister. Il n'en reste aucun ici : les
 * nuances intermédiaires sont **calculées** depuis les douze.
 */

import { paletteAmbiance } from '../../../engine/src/ambiance';
import { NB_COULEURS, PALETTE as PALETTE_MOTEUR } from '../../../engine/src/palette';

/** Ce qu'un indice de couleur peut valoir : `couleur` est un octet au contrat. */
const PLAGE_INDICE = 1 << 8;

/**
 * Le facteur d'ombre en virgule fixe : `PLEINE_LUMIERE` ne retire rien, zéro
 * rend le noir. Huit bits de fraction comme partout ailleurs dans le dépôt —
 * c'est la seule échelle que ce code partage avec le moteur, et il n'y a aucune
 * raison d'en inventer une seconde pour multiplier un canal de couleur.
 */
const DEC_OMBRE = 8;
const PLEINE_LUMIERE = 1 << DEC_OMBRE;

/**
 * Le nombre de nuances calculées par teinte, **déduit** et non choisi.
 *
 * Le moteur n'émet aujourd'hui qu'un indice de 0 à 11, sans nuance. Les paliers
 * existent pour deux raisons, et aucune n'est décorative : ils **bornent**
 * l'indexation — une table de douze rendrait `undefined` sur la treizième
 * valeur, ce que Pixi peint en noir sans se plaindre — et ils donnent au client
 * de quoi assombrir un plan de parallaxe sans réintroduire une couleur à la
 * main. Il en faut donc juste assez pour couvrir l'octet, et pas un de plus.
 */
export const NB_NUANCES = Math.ceil(PLAGE_INDICE / NB_COULEURS);

/**
 * Ce que retire un palier d'ombre, en 1/256.
 *
 * Déduit lui aussi : la rampe descend de la pleine lumière au presque-noir en
 * exactement `NB_NUANCES` crans. Aucun palier n'est donc perdu à peindre du noir
 * sur du noir, et la valeur suit toute retouche du nombre de teintes.
 */
const PAS_OMBRE = (PLEINE_LUMIERE / NB_NUANCES) | 0;

/**
 * Un canal assombri de `paliers` crans, en arithmétique entière.
 *
 * Entière et non flottante : la même table doit sortir de toutes les machines,
 * et un arrondi de multiplication flottante n'est pas une chose sur laquelle on
 * a envie de parier une capture d'écran de non-régression.
 */
export function assombrir(canal: number, paliers: number): number {
  const reste = PLEINE_LUMIERE - paliers * PAS_OMBRE;
  return (canal * (reste < 0 ? 0 : reste)) >> DEC_OMBRE;
}

/**
 * `couleur % NB_COULEURS` choisit la teinte du moteur, `couleur / NB_COULEURS`
 * le palier d'ombre. Un modulo et une division, **pas** un masque : douze n'est
 * pas une puissance de deux, et prétendre le contraire est exactement la faute
 * qui a fait valoir « nuit » et « blanc » au même indice.
 */
export const PALETTE = new Uint32Array(NB_COULEURS * NB_NUANCES);

/**
 * Remplit la table depuis les treize couleurs d'un niveau.
 *
 * **En place, et c'est délibéré.** Le peintre lit `PALETTE[…]` à chaque sprite
 * de chaque image ; lui faire suivre une référence qui change au chargement
 * d'un niveau, c'est ajouter une indirection dans le seul chemin vraiment chaud
 * du rendu, pour une écriture qui a lieu **une fois par niveau**. La table est
 * un tampon, pas une valeur.
 */
export function remplirPalette(base: Uint32Array): void {
  for (let i = 0; i < PALETTE.length; i += 1) {
    const teinte = base[i % NB_COULEURS]!;
    const paliers = (i / NB_COULEURS) | 0;
    const r = assombrir((teinte >> 16) & 255, paliers);
    const v = assombrir((teinte >> 8) & 255, paliers);
    const b = assombrir(teinte & 255, paliers);
    PALETTE[i] = ((r << 16) | (v << 8) | b) >>> 0;
  }
}

/**
 * Applique l'ambiance d'un niveau : deux entiers, et tout le décor change de
 * monde.
 *
 * La rotation se fait à luma constante, donc les vingt points d'écart entre le
 * décor et les entités survivent au changement — c'est ce qui autorise à
 * appeler ceci sans revérifier quoi que ce soit. Les couleurs de camp (jade,
 * rose, os, jaune) sont copiées à l'identique par `paletteAmbiance`.
 */
export const appliquerAmbiance = (rot: number, sat: number): void =>
  remplirPalette(paletteAmbiance(rot, sat));

// L'identité au démarrage : la carte, le titre et les menus se peignent avec la
// palette telle qu'elle est écrite dans le moteur, avant qu'aucun niveau ne soit
// chargé.
remplirPalette(PALETTE_MOTEUR);
