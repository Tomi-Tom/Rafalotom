/**
 * L'arithmétique Q24.8.
 *
 * Une seule arithmétique dans tout le dépôt : `1,0 px = 256`. Le flottant est
 * banni de la simulation non pas par purisme mais parce qu'un rejeu doit rendre
 * le même octet sur deux machines, et qu'une somme de flottants ne le garantit
 * qu'au prix d'une discipline que personne ne tient sur six mois.
 *
 * Q24.8 plutôt que Q16.16 : le produit intermédiaire d'une multiplication reste
 * cinq ordres de grandeur sous 2⁵³ au lieu de le dépasser en silence. La
 * résolution qu'on y perd — 1/256 de pixel, soit 0,23 px/s à 60 Hz — est très
 * en dessous du perceptible.
 */

import type { Fixe, VersPixels } from './contrat.js';
import { SUB, UN } from './reglages.js';

/** La demi-unité, pour l'arrondi au plus proche. */
export const DEMI = UN >> 1;

/**
 * Construit une valeur Q24.8 depuis des pixels.
 *
 * C'est le seul endroit du moteur où un littéral décimal est légitime :
 * `check:purete` refuse tout `1.5` qui traînerait ailleurs.
 */
export const fx = (px: number): Fixe => ((px * UN) | 0) as Fixe;

/**
 * Pixels entiers, plancher — y compris à gauche de l'origine.
 *
 * `>> SUB` et `(q / 256) | 0` ne sont **pas** interchangeables : le premier
 * arrondit vers le bas (−1,5 → −2), le second vers zéro (−1,5 → −1). Tout
 * l'indexage de tuiles suppose le plancher ; mélanger les deux produit un
 * décalage d'un pixel qui n'apparaît qu'à `x < 0`, c'est-à-dire nulle part
 * pendant les tests et partout le jour où une entité franchit l'origine.
 */
export const versPx: VersPixels = (q: Fixe): number => q >> SUB;

/** Pixels entiers, au plus proche. Ce que le rendu utilise. */
export const arrondiPx = (q: Fixe): number => (q + DEMI) >> SUB;

/**
 * Produit en Q24.8, calculé en float64.
 *
 * Le passage par float64 n'est pas un pis-aller, c'est ce qui rend le produit
 * **exact**. Contrat : `|a| < 2²⁶` et `|b| < 2²⁶` (soit 262 144 px), donc
 * `|a·b| < 2⁵² < 2⁵³` — tout entier de cette taille est représenté sans perte,
 * et la division par 256 est une puissance de deux, donc exacte elle aussi. Un
 * découpage en seize bits avec `Math.imul` serait à la fois plus lent et moins
 * juste. Le couloir du prototype fait 5 440 px : la marge est de quarante-huit.
 *
 * `Math.round` fait pencher la demi-unité vers +∞ : l'asymétrie vaut 1/512 de
 * pixel et elle est parfaitement déterministe. Il appartient à l'appelant de
 * garder le résultat dans un mot de 32 bits — au-delà, c'est son calcul qui est
 * faux, pas cette fonction.
 */
export const fmul = (a: Fixe, b: Fixe): Fixe =>
  (Math.round((a * b) / UN) | 0) as Fixe;

/**
 * Quotient en Q24.8. Rare, mais légitime : la division IEEE 754 est exactement
 * arrondie par spécification, donc reproductible d'une machine à l'autre.
 *
 * Le diviseur nul lève : un quotient infini se propagerait en `NaN` sur
 * plusieurs images avant qu'on ne s'en aperçoive.
 */
export const fdiv = (a: Fixe, b: Fixe): Fixe => {
  if (b === 0) throw new RangeError('fdiv : division par zéro');
  return (Math.round((a * UN) / b) | 0) as Fixe;
};

/** Racine en Q24.8. `Math.sqrt` est exactement arrondie par spécification. */
export const fsqrt = (q: Fixe): Fixe =>
  (Math.round(Math.sqrt(q * UN)) | 0) as Fixe;

/** Ramène dans l'intervalle. Les plafonds de vitesse passent tous par ici. */
export const borner = (q: Fixe, bas: Fixe, haut: Fixe): Fixe =>
  (Math.min(Math.max(q, bas), haut) | 0) as Fixe;

/**
 * Multiplication par une fraction entière, sans repasser par Q24.8.
 *
 * Une friction de 7/8 ou une conversion de résolution ×5/6 s'écrit ici sans
 * fabriquer un facteur Q24.8 intermédiaire qui perdrait un huitième d'unité à
 * chaque image.
 */
export const fechelle = (q: Fixe, num: number, den: number): Fixe => {
  if (den === 0) throw new RangeError('fechelle : dénominateur nul');
  return (Math.round((q * num) / den) | 0) as Fixe;
};
