/**
 * La caméra, en Q24.8, **dans le moteur**.
 *
 * Elle n'est pas de l'affichage : c'est elle qui décide où les ennemis
 * apparaissent. La partition déclenche ses mesures sur le bord gauche de la
 * caméra ; si deux machines la calculaient différemment, elles ne feraient pas
 * naître les mêmes ennemis aux mêmes endroits, et le rejeu s'effondrerait sans
 * qu'aucune somme de contrôle ne s'en aperçoive tant que le joueur ne meurt pas.
 * Elle vit donc dans les scalaires du monde, donc dans l'instantané, donc dans
 * l'empreinte.
 *
 * **Elle sort en Q24.8, avant arrondi.** L'arrondi appartient au rendu, qui le
 * fait **par plan de parallaxe séparément** : arrondir ici, une fois pour
 * toutes, ferait scintiller les fonds. Un plan à 1/2 vitesse d'une caméra
 * arrondie à l'entier avance d'un demi-pixel arrondi, c'est-à-dire de zéro ou de
 * un selon la parité — et le fond se met à vibrer sur place. Un test tient la
 * promesse : la caméra a le droit de valoir une valeur qui n'est pas un multiple
 * de 256, et personne dans le moteur ne l'arrondit.
 *
 * **Aucune secousse ici.** Le décalage de tremblement est ajouté au moment de
 * produire les commandes de dessin, et là seulement. S'il entrait dans cette
 * position, il entrerait dans les déclenchements de la partition, et la partie
 * dépendrait de la fenêtre du navigateur.
 */

import { DECALAGE_TUILE, type Decor } from './decor.js';
import { SCA, type Monde } from './entites.js';
import {
  ANCRE_DROITE,
  ANCRE_GAUCHE,
  FENETRE_VERTICALE,
  HAUTEUR_ECRAN,
  LARGEUR_ECRAN,
  SUB,
  TUILE,
  UN,
  ZONE_MORTE,
} from './reglages.js';

/**
 * La vitesse de retour après un verrou de rencontre : 2 px par image.
 *
 * Un plafond de déplacement plutôt qu'une interpolation : pas de division, pas
 * de reste, et l'arrivée est exacte au lieu d'être asymptotique. Une
 * interpolation par décalage (`écart >> 3`) ne converge jamais tout à fait et
 * laisse la caméra osciller d'une unité, ce qui est invisible mais entre dans
 * l'empreinte à chaque image.
 */
export const V_REOUVERTURE = 2 * UN;

/**
 * Ce que la caméra retient d'une image à l'autre en plus de sa position.
 *
 * Hors du tampon d'état, comme l'état du lecteur de partition : ce sont des
 * scalaires de mise en scène, et les seize mots réservés du monde sont
 * maintenus à zéro par contrat.
 */
export interface Camera {
  /** `1` tant qu'une rencontre fige le défilement. */
  verrouille: number;
  /** X figé, en Q24.8. N'a de sens que si `verrouille` vaut 1. */
  verrouX: number;
  /** Images de glissement restantes après la libération. */
  reouverture: number;
}

export const creerCamera = (): Camera => ({
  verrouille: 0,
  verrouX: 0,
  reouverture: 0,
});

/** Le monde en Q24.8, déduit du décor : la caméra ne sort jamais de la carte. */
export const largeurMondeQ = (d: Decor): number =>
  (d.largeurTuiles << DECALAGE_TUILE) << SUB;
export const hauteurMondeQ = (d: Decor): number =>
  (d.hauteurTuiles << DECALAGE_TUILE) << SUB;

const borne = (v: number, bas: number, haut: number): number =>
  v < bas ? bas : v > haut ? haut : v;

/**
 * Le haut de la fenêtre verticale, en pixels d'écran.
 *
 * La fenêtre fait 108 px de haut et elle est **centrée** : 36 px de marge en
 * haut, 36 en bas. Un saut plein monte de 46,76 px ; il traverse donc la fenêtre
 * et la caméra le suit, mais un saut d'obstacle ordinaire n'y arrive pas et la
 * caméra reste immobile. C'est ce qu'on veut : une caméra qui monte à chaque
 * petit saut donne le mal de mer.
 */
export const HAUT_FENETRE = (HAUTEUR_ECRAN - FENETRE_VERTICALE) >> 1;
export const BAS_FENETRE = HAUT_FENETRE + FENETRE_VERTICALE;

/**
 * La position que la caméra viserait si rien ne la retenait, en Q24.8.
 *
 * Écrite comme une fonction pure des positions courantes pour qu'on puisse la
 * tester sans faire tourner une image : c'est la seule partie qui décide, le
 * reste n'est que bornage.
 */
export function cibleCamera(
  camX: number,
  camY: number,
  xJoueurQ: number,
  yJoueurQ: number,
  d: Decor,
  hors: Int32Array,
): void {
  // ─── L'horizontale : une zone morte entre deux ancres ─────────────────────
  // La caméra ne bouge pas tant que le joueur reste entre 112 et 192 px
  // d'écran. Les quatre-vingts pixels entre les deux **sont** la zone morte, et
  // un test le vérifie plutôt que de le croire.
  let x = camX;
  const ecranX = xJoueurQ - camX;
  if (ecranX < ANCRE_GAUCHE << SUB) x = xJoueurQ - (ANCRE_GAUCHE << SUB);
  else if (ecranX > ANCRE_DROITE << SUB) x = xJoueurQ - (ANCRE_DROITE << SUB);

  // ─── La verticale : une fenêtre centrée ───────────────────────────────────
  let y = camY;
  const ecranY = yJoueurQ - camY;
  if (ecranY < HAUT_FENETRE << SUB) y = yJoueurQ - (HAUT_FENETRE << SUB);
  else if (ecranY > BAS_FENETRE << SUB) y = yJoueurQ - (BAS_FENETRE << SUB);

  const xMax = largeurMondeQ(d) - (LARGEUR_ECRAN << SUB);
  const yMax = hauteurMondeQ(d) - (HAUTEUR_ECRAN << SUB);
  hors[0] = borne(x, 0, xMax < 0 ? 0 : xMax);
  hors[1] = borne(y, 0, yMax < 0 ? 0 : yMax);
}

/** Brouillon de deux entiers, alloué une fois : le chemin chaud n'alloue pas. */
const cible = new Int32Array(2);

/**
 * Une image de caméra. Écrit `SCA.cameraX` et `SCA.cameraY` en Q24.8.
 *
 * @param xJoueurQ centre horizontal du joueur, en Q24.8
 * @param yJoueurQ ligne des pieds du joueur, en Q24.8
 */
export function majCamera(
  cam: Camera,
  m: Monde,
  d: Decor,
  xJoueurQ: number,
  yJoueurQ: number,
): void {
  const avantX = m.s[SCA.cameraX]!;
  cibleCamera(avantX, m.s[SCA.cameraY]!, xJoueurQ, yJoueurQ, d, cible);

  let x = cible[0]!;
  if (cam.verrouille !== 0) {
    // Une rencontre fige le défilement horizontal et pose les murs invisibles.
    // La verticale continue de suivre : sans elle, un joueur qui saute sur une
    // plateforme haute pendant un verrou sortirait du cadre.
    const xMax = largeurMondeQ(d) - (LARGEUR_ECRAN << SUB);
    x = borne(cam.verrouX, 0, xMax < 0 ? 0 : xMax);
  } else if (cam.reouverture > 0) {
    cam.reouverture -= 1;
    const ecart = x - avantX;
    if (ecart > V_REOUVERTURE) x = avantX + V_REOUVERTURE;
    else if (ecart < -V_REOUVERTURE) x = avantX - V_REOUVERTURE;
  }

  m.s[SCA.cameraX] = x;
  m.s[SCA.cameraY] = cible[1]!;
}

/**
 * Les murs invisibles d'une rencontre.
 *
 * Le port `MondeLecteur` promet « fige la caméra **et pose les murs
 * invisibles** ». La première moitié était écrite, la seconde non — et elle est
 * la seule des deux dont l'absence arrête la partie : sans mur, le joueur sort
 * de l'arène pendant un verrou, les ennemis de la vague ne meurent jamais, le
 * verrou ne se rouvre plus, et le couloir s'interrompt sans qu'aucune exception
 * ne soit levée. C'est le pire mode de panne qui soit — silencieux.
 *
 * Un **bornage de position**, pas une collision : il n'y a pas de tuile à
 * poser, et il ne s'agit pas d'empêcher une traversée mais de refuser une
 * sortie. La vitesse est annulée du côté où le mur mord, pour que le joueur
 * n'accumule pas une poussée invisible qui le catapulterait à la réouverture.
 */
export function bornerAuVerrou(cam: Camera, m: Monde, i: number): void {
  if (cam.verrouille === 0) return;
  const demi = m.c.bodyL[i]! >> 1;
  const gauche = m.s[SCA.cameraX]! + (demi << SUB);
  const droite = m.s[SCA.cameraX]! + ((LARGEUR_ECRAN - demi) << SUB);
  const x = m.c.x[i]!;
  // **Un mur repousse, il n'attire pas.** Sans cette porte, un joueur qui
  // réapparaît à son point de reprise — à l'autre bout du couloir — serait
  // téléporté dans l'arène et, sa hauteur ne bougeant pas, se retrouverait
  // encastré dans la roche du sol local. Il ne pourrait alors plus bouger d'un
  // pixel, sur aucun axe, et la partie s'arrêterait là. Une tuile de marge
  // suffit : personne ne franchit dix pixels par image.
  const marge = TUILE << SUB;
  if (x < gauche - marge || x > droite + marge) return;
  if (x < gauche) {
    m.c.x[i] = gauche;
    if (m.c.vx[i]! < 0) m.c.vx[i] = 0;
  } else if (x > droite) {
    m.c.x[i] = droite;
    if (m.c.vx[i]! > 0) m.c.vx[i] = 0;
  }
}

/** Fige la caméra sur un X monde en pixels. **Idempotent**, par contrat. */
export function verrouillerCamera(cam: Camera, camXPx: number): void {
  cam.verrouille = 1;
  cam.verrouX = camXPx << SUB;
  cam.reouverture = 0;
}

export function libererCamera(cam: Camera, dureeImages: number): void {
  if (cam.verrouille === 0) return;
  cam.verrouille = 0;
  cam.reouverture = dureeImages;
}

/**
 * Pose la caméra à sa cible sans transition. Départ de niveau, réapparition.
 *
 * Sans elle, la première image d'une vie repartirait de l'ancienne position et
 * la partition déclencherait ses mesures dans le désordre.
 */
export function centrerCamera(
  cam: Camera,
  m: Monde,
  d: Decor,
  xJoueurQ: number,
  yJoueurQ: number,
): void {
  // On vise le joueur au milieu de la zone morte : les deux ancres encadrent la
  // même distance de part et d'autre, et il n'y a donc pas de raison de préférer
  // l'une.
  const centre = ANCRE_GAUCHE + (ZONE_MORTE >> 1);
  cibleCamera(
    xJoueurQ - (centre << SUB),
    yJoueurQ - (HAUT_FENETRE << SUB),
    xJoueurQ,
    yJoueurQ,
    d,
    cible,
  );
  m.s[SCA.cameraX] = cible[0]!;
  m.s[SCA.cameraY] = cible[1]!;
  cam.reouverture = 0;
}

/**
 * Le bord gauche de la caméra en pixels, **plancher**.
 *
 * C'est ce que la partition compare à ses `camX`. `>> SUB` et non `| 0` : les
 * deux diffèrent à gauche de l'origine, et tout l'indexage du moteur suppose le
 * plancher. L'arrondi au plus proche, lui, appartient au rendu — et à chacun de
 * ses plans séparément.
 */
export const cameraXPx = (m: Monde): number => m.s[SCA.cameraX]! >> SUB;
export const cameraYPx = (m: Monde): number => m.s[SCA.cameraY]! >> SUB;
