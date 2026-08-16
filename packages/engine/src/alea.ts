/**
 * Le générateur pseudo-aléatoire — mulberry32, entier, et **sans clôture**.
 *
 * Le point n'est pas la qualité statistique : à cette échelle, n'importe quel
 * générateur correct convient. Le point est l'endroit où vit l'état. Il vit dans
 * le tampon de simulation, à l'indice qu'on lui donne, et nulle part ailleurs.
 *
 * Un générateur qui garde son état dans une variable de module ou dans une
 * fermeture reste invisible à l'instantané : la somme de contrôle sur dix mille
 * pas continue de passer, et elle cache précisément la divergence qu'elle est
 * censée attraper. C'est le défaut le plus cher à retrouver a posteriori, parce
 * que le seul outil dont on dispose pour le chercher est celui qu'il aveugle.
 *
 * La forme publiée de mulberry32 finit par une division par 2³² qui rend un
 * flottant. On s'arrête un cran avant : tout reste entier, donc tout tient dans
 * un `Int32Array`, donc tout se rejoue.
 */

/** Pose la graine. Zéro est une graine valide : mulberry32 n'a pas d'état mort. */
export function semer(mots: Int32Array, iEtat: number, graine: number): void {
  mots[iEtat] = graine | 0;
}

/**
 * Avance le générateur d'un cran et rend un entier non signé sur 32 bits.
 *
 * `iEtat` est l'indice du mot d'état dans le tampon : il permet à plusieurs
 * flux indépendants de cohabiter — un pour la simulation, un pour les décors —
 * sans qu'aucun ne sorte du tampon.
 */
export function alea(mots: Int32Array, iEtat: number): number {
  const a = (mots[iEtat]! + 0x6d2b79f5) | 0;
  mots[iEtat] = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

/**
 * Un entier dans `[0, n[`.
 *
 * Le modulo introduit un biais quand `n` ne divise pas 2³² ; pour les bornes de
 * ce jeu — un choix parmi trois trajectoires, un délai parmi vingt — il est de
 * l'ordre de 1e-7, soit très en dessous de ce qu'un joueur pourrait ressentir.
 * Un rejet par boucle coûterait un nombre de tirages non borné, donc un temps de
 * pas non borné : le remède serait pire.
 *
 * Une borne nulle lève plutôt que d'écrire `NaN` dans le tampon — un `NaN` s'y
 * range en zéro et fige le générateur en silence pour le reste de la partie.
 */
export function aleaBorne(mots: Int32Array, iEtat: number, n: number): number {
  if (n <= 0) throw new RangeError('aleaBorne : borne nulle ou négative');
  return alea(mots, iEtat) % n;
}
