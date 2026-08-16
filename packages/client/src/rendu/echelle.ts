/**
 * La mise à l'échelle par entiers, le letterboxing, et l'arrondi de caméra.
 *
 * Deux fonctions pures, aucune dépendance à PixiJS ni au DOM : elles se testent
 * en Node. Elles sont ici toutes les deux parce qu'elles répondent à la même
 * question — « où tombe ce pixel ? » — et que se tromper sur l'une ou sur
 * l'autre produit exactement le même symptôme : une image qui scintille.
 *
 * `decalagesParPlan` vit ici **provisoirement**. Le contrat (`Peintre.peindre`)
 * ne reçoit qu'une `ListeDessin` déjà exprimée en pixels d'écran, caméra
 * soustraite : c'est donc l'émetteur des commandes qui arrondit, pas le rendu.
 * La règle d'arrondi, elle, doit être la même des deux côtés — d'où sa présence
 * dans le paquet de rendu, où elle est lisible et vérifiable.
 */

import { COUCHE, NB_COUCHES } from '../../../engine/src/contrat';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN } from '../../../engine/src/reglages';

/**
 * 2560×1440 = 320×180 × 8. Au-delà, l'agrandissement ne gagne plus rien et le
 * coût de remplissage du GPU, lui, continue de grimper.
 */
export const FACTEUR_MAX = 8;

export interface Cadrage {
  /** Facteur d'agrandissement. Entier ≥ 1, sauf fenêtre plus petite que l'interne. */
  readonly facteur: number;
  /** Taille CSS du canvas, en pixels CSS. */
  readonly largeurCss: number;
  readonly hauteurCss: number;
  /** Position CSS dans le conteneur — **entière**, jamais un pourcentage. */
  readonly gauche: number;
  readonly haut: number;
  /** Vrai si la fenêtre est plus haute que large : on affiche le voile de rotation. */
  readonly portrait: boolean;
}

/**
 * Le tampon interne reste 320×180 quoi qu'il arrive : seule la taille CSS bouge.
 *
 * Les positions sont **entières**. Un `translate(-50%, -50%)` donnerait un demi-
 * pixel CSS dès que la bande latérale est impaire, et tout le jeu deviendrait
 * flou — le seul défaut visuel qu'un joueur remarque sans savoir le nommer.
 */
export function calculerCadrage(largeurFenetre: number, hauteurFenetre: number): Cadrage {
  const portrait = hauteurFenetre > largeurFenetre;

  let facteur = Math.min(
    Math.floor(largeurFenetre / LARGEUR_ECRAN),
    Math.floor(hauteurFenetre / HAUTEUR_ECRAN),
  );
  if (facteur < 1) {
    // Fenêtre plus petite que l'écran interne : on préfère un pixel inégal à la
    // perte de la moitié du champ de jeu — le cadrage décide où apparaissent les
    // ennemis, il ne peut pas dépendre de la taille de la fenêtre.
    facteur = Math.min(largeurFenetre / LARGEUR_ECRAN, hauteurFenetre / HAUTEUR_ECRAN);
  }
  facteur = Math.min(facteur, FACTEUR_MAX);

  const largeurCss = Math.round(LARGEUR_ECRAN * facteur);
  const hauteurCss = Math.round(HAUTEUR_ECRAN * facteur);

  return {
    facteur,
    largeurCss,
    hauteurCss,
    gauche: Math.max(0, Math.floor((largeurFenetre - largeurCss) / 2)),
    haut: Math.max(0, Math.floor((hauteurFenetre - hauteurCss) / 2)),
    portrait,
  };
}

// ─── La parallaxe ───────────────────────────────────────────────────────────

/**
 * Facteurs de parallaxe en Q0.8 : 256 = 1,0, le plan de jeu.
 *
 * Les facteurs verticaux sont amortis d'environ ×0,2 : sans cet amortissement,
 * l'horizon bondit à chaque saut, ce qui donne le mal de mer en trente secondes.
 */
/** L'unité de la table : 256 = 1,0, c'est-à-dire le plan de jeu lui-même. */
const UNITE_PARALLAXE = 256; // check-reglages: unité d'un facteur Q0.8, pas une distance en pixels

export const PARALLAXE_X = new Int32Array(NB_COUCHES);
export const PARALLAXE_Y = new Int32Array(NB_COUCHES);

PARALLAXE_X[COUCHE.ciel] = 0;
PARALLAXE_Y[COUCHE.ciel] = 0;
PARALLAXE_X[COUCHE.fond3] = 64; // 0,250
PARALLAXE_Y[COUCHE.fond3] = 13; // 0,050
PARALLAXE_X[COUCHE.fond2] = 141; // 0,551
PARALLAXE_Y[COUCHE.fond2] = 28; // 0,109
PARALLAXE_X[COUCHE.fond1] = 192; // check-reglages: facteur en Q0.8 (0,750), pas l'ancre de caméra
PARALLAXE_Y[COUCHE.fond1] = 38; // 0,148
for (let c = COUCHE.decor; c <= COUCHE.effets; c++) {
  PARALLAXE_X[c] = UNITE_PARALLAXE;
  PARALLAXE_Y[c] = UNITE_PARALLAXE;
}
PARALLAXE_X[COUCHE.interface] = 0; // coordonnées écran
PARALLAXE_Y[COUCHE.interface] = 0;

/**
 * Remplit `sortieX` / `sortieY` (12 entiers chacun) avec le décalage en pixels
 * **entiers** de chaque plan.
 *
 * Deux pièges, et ce sont les deux seules choses qui comptent dans ce fichier.
 *
 * 1. **Chaque plan arrondit son propre produit.** Calculer `camPx = cam >> 8`
 *    une fois puis `decalage = camPx × 0,25` ferait avancer le plan lointain par
 *    à-coups d'un pixel tous les quatre pixels de caméra, tous corrélés à
 *    l'arrondi du plan de jeu : c'est exactement le scintillement de fond qu'on
 *    cherche à éviter.
 * 2. **`Math.floor` et non `>>`.** Le produit `camQ × 256` sort de l'entier
 *    32 bits au-delà de 32 768 px de niveau. Le couloir en fait 5 440, donc le
 *    décalage arithmétique passerait aujourd'hui — et exploserait au premier
 *    niveau long, c'est-à-dire au pire moment.
 */
export function decalagesParPlan(
  camXQ: number,
  camYQ: number,
  sortieX: Int32Array,
  sortieY: Int32Array,
): void {
  for (let c = 0; c < NB_COUCHES; c++) {
    sortieX[c] = Math.floor((camXQ * PARALLAXE_X[c]!) / 65536);
    sortieY[c] = Math.floor((camYQ * PARALLAXE_Y[c]!) / 65536);
  }
}
