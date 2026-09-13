/**
 * Le numéro de série du jeu dans la collection.
 *
 * Un seul endroit, parce qu'il est écrit dans quatre : le lien du pied de page,
 * celui du menu pause, l'écran de fin, et le rideau qui les relie au hub. Le
 * paquet `@tombp/arcade` jette au rendu sur un identifiant inconnu — c'est ce
 * qu'on veut — mais il ne peut pas rattraper un jeu qui montrerait la cartouche
 * du voisin.
 */
export const ID_ARCADE = 'TBP-009';
