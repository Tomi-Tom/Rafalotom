/**
 * Le décor : une grille de drapeaux, qui est déjà la structure de partitionnement.
 *
 * La collision contre le décor représente quatre-vingt-quinze pour cent des
 * requêtes du moteur, et elle est en O(1) : `drapeauTuile` est une lecture dans
 * un `Uint8Array` indexée par `(py >> 4) * largeur + (px >> 4)`. Le couloir du
 * prototype pèse 2,4 Ko, il tient dans le L1. Il n'y a rien à partitionner, donc
 * pas de grille par-dessus la grille.
 *
 * **Il n'y a pas de pentes**, et il n'y aura pas de code de pente écrit « au cas
 * où » : elles coûtent un cinquième du budget et la moitié des défauts, pour cinq
 * règles dont aucune n'est optionnelle. Ce que ça impose au level design est
 * ferme — le sol est plat par segments et chaque segment est aligné à la tuile,
 * il n'y a pas de montée automatique de marche, et la verticalité passe par les
 * plateformes traversables. Ce que ça laisse préparé ne coûte rien : les bits 3
 * à 7 du drapeau sont réservés à un identifiant de pente, et `positionLibre` est
 * le seul endroit où une hauteur de sol par colonne s'insérerait.
 */

import { TUILE } from './reglages.js';

/**
 * `1 << 4 === 16` : on indexe par décalage, jamais par division.
 *
 * Un test fige la relation avec `TUILE` — c'est la seule chose qui empêche les
 * deux valeurs de diverger le jour où quelqu'un change la taille de tuile.
 */
export const DECALAGE_TUILE = 4;

export const TUILE_DRAPEAU = {
  SOLIDE: 1,
  /** Ne bloque que par le haut : le décor par défaut d'un run-and-gun à étages. */
  TRAVERSABLE: 2,
  MORTEL: 4,
  // bits 3..7 réservés à l'identifiant de pente, maintenus à zéro
} as const;

/**
 * Sentinelle entière, jamais `Infinity`.
 *
 * `Infinity` dans un moteur en virgule fixe est une porte ouverte : il survit à
 * une comparaison, il meurt en `| 0`, et il donne `NaN` à la première addition.
 */
export const IGNORE_TRAVERSABLE = 0x7fffffff;

/**
 * Immuable pendant la partie, donc hors instantané et hors empreinte.
 *
 * Rendre le terrain destructible reviendrait à faire entrer ces octets dans le
 * tampon d'état et dans l'empreinte, et à casser le dessin des tuiles en lot.
 */
export interface Decor {
  readonly tuiles: Uint8Array;
  readonly largeurTuiles: number;
  readonly hauteurTuiles: number;
}

export function creerDecor(largeurTuiles: number, hauteurTuiles: number): Decor {
  return {
    tuiles: new Uint8Array(largeurTuiles * hauteurTuiles),
    largeurTuiles,
    hauteurTuiles,
  };
}

/**
 * Hors carte : murs invisibles à gauche et à droite, ciel libre en haut, vide
 * mortel en bas.
 *
 * Le ciel est libre parce qu'un saut doit pouvoir sortir de l'écran ; le bas est
 * mortel mais **pas** solide, sans quoi on rebondirait sur le fond du puits au
 * lieu d'y mourir.
 */
export function drapeauTuile(d: Decor, tx: number, ty: number): number {
  if (ty < 0) return 0;
  if (ty >= d.hauteurTuiles) return TUILE_DRAPEAU.MORTEL;
  if (tx < 0 || tx >= d.largeurTuiles) return TUILE_DRAPEAU.SOLIDE;
  return d.tuiles[ty * d.largeurTuiles + tx]!;
}

export function poserTuile(d: Decor, tx: number, ty: number, drapeau: number): void {
  if (tx < 0 || tx >= d.largeurTuiles || ty < 0 || ty >= d.hauteurTuiles) return;
  d.tuiles[ty * d.largeurTuiles + tx] = drapeau;
}

/**
 * Un segment de sol plat, sur une seule rangée de tuiles.
 *
 * C'est la seule forme de surface praticable qui existe : sans pentes ni montée
 * de marche, un rebord d'un pixel arrête la course aussi net qu'un mur de trois
 * tuiles, donc toute surface où l'on marche doit être un bord de tuile entier.
 */
export function poserSegment(d: Decor, tx: number, ty: number, nbTuiles: number): void {
  for (let k = 0; k < nbTuiles; k++) poserTuile(d, tx + k, ty, TUILE_DRAPEAU.SOLIDE);
}

export function poserBloc(
  d: Decor,
  tx: number,
  ty: number,
  nbX: number,
  nbY: number,
): void {
  for (let ky = 0; ky < nbY; ky++) {
    for (let kx = 0; kx < nbX; kx++) {
      poserTuile(d, tx + kx, ty + ky, TUILE_DRAPEAU.SOLIDE);
    }
  }
}

/** La verticalité du niveau passe par là. C'est un drapeau de tuile, jamais une entité. */
export function poserPlateforme(d: Decor, tx: number, ty: number, nbTuiles: number): void {
  for (let k = 0; k < nbTuiles; k++) poserTuile(d, tx + k, ty, TUILE_DRAPEAU.TRAVERSABLE);
}

/**
 * L'entité tient-elle là, sans chevaucher de solide ?
 *
 * **Convention de boîte, à ne jamais réinterpréter.** Le pivot est le milieu des
 * pieds. Pour une largeur `l` paire et une hauteur `h`, le corps occupe les
 * colonnes `[pxX − l/2, pxX + l/2 − 1]` et les lignes `[pxY − h, pxY − 1]`. La
 * ligne `pxY` est donc la **première ligne sous les pieds** : c'est le sol.
 * Toute l'arithmétique de ±1 du moteur découle de cette phrase.
 *
 * `basAvant` est la ligne des pieds **avant** la passe en cours ; passer
 * `IGNORE_TRAVERSABLE` désactive la règle des plateformes, ce qui est
 * obligatoire sur l'axe X et pendant une descente volontaire.
 */
export function positionLibre(
  d: Decor,
  pxX: number,
  pxY: number,
  l: number,
  h: number,
  basAvant: number,
): boolean {
  const g = pxX - (l >> 1);
  const dr = g + l - 1;
  const ht = pxY - h;
  const b = pxY - 1;
  const tg = g >> DECALAGE_TUILE;
  const td = dr >> DECALAGE_TUILE;
  const th = ht >> DECALAGE_TUILE;
  const tb = b >> DECALAGE_TUILE;
  for (let ty = th; ty <= tb; ty++) {
    for (let tx = tg; tx <= td; tx++) {
      const f = drapeauTuile(d, tx, ty);
      if ((f & TUILE_DRAPEAU.SOLIDE) !== 0) return false;
      // Règle POSITIONNELLE et non cinématique : on compare à la ligne du haut
      // de la tuile, pas à un signe de vitesse. C'est ce qui rend impossible de
      // se retrouver coincé *dans* une plateforme — si le corps la chevauche,
      // c'est que `basAvant` est sous elle, donc elle ne bloque pas.
      if ((f & TUILE_DRAPEAU.TRAVERSABLE) !== 0 && basAvant <= ty << DECALAGE_TUILE) {
        return false;
      }
    }
  }
  return true;
}

/**
 * L'appui se teste, il ne se déduit pas du blocage : un acteur qui n'a pas bougé
 * de l'image, parce que sa vitesse verticale est nulle depuis l'atterrissage,
 * doit rester au sol.
 */
export function auSol(d: Decor, pxX: number, pxY: number, l: number, h: number): boolean {
  return !positionLibre(d, pxX, pxY + 1, l, h, pxY);
}

/**
 * Ligne où se poseraient des pieds lâchés depuis `(pxX, pxY)`, ou **−1** si la
 * colonne n'a que du vide en dessous.
 *
 * Le −1 est la détection de trou : c'est ce qui permet à un patrouilleur de
 * faire demi-tour au bord d'une plateforme plutôt que de marcher dans le vide.
 * Les traversables comptent comme sol, parce que vues du dessus c'est
 * exactement ce qu'elles sont.
 *
 * On part de la première rangée dont le **haut** est à `pxY` ou en dessous, et
 * non de la rangée qui contient `pxY` : sans ça, des pieds à 113 juste sous une
 * plateforme dont le haut est à 112 se verraient répondre 112, c'est-à-dire un
 * sol au-dessus d'eux.
 */
export function ySolSousPx(d: Decor, pxX: number, pxY: number): number {
  const tx = pxX >> DECALAGE_TUILE;
  const depart = (pxY + TUILE - 1) >> DECALAGE_TUILE;
  const porteur = TUILE_DRAPEAU.SOLIDE | TUILE_DRAPEAU.TRAVERSABLE;
  for (let ty = depart < 0 ? 0 : depart; ty < d.hauteurTuiles; ty++) {
    if ((drapeauTuile(d, tx, ty) & porteur) !== 0) return ty << DECALAGE_TUILE;
  }
  return -1;
}
