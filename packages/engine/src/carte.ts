/**
 * La carte-menu : six nœuds, un itinéraire, et **le personnage du jeu qui marche
 * dessus**.
 *
 * Ce n'est pas un menu, c'est un écran de jeu. Il fait 320×180, il se remplit
 * dans la même `ListeDessin` que la partie, il avance d'un pas de 1/60 comme
 * elle, et il lit les mêmes seize bits d'entrée. Trois conséquences, et ce sont
 * elles qui justifient de l'écrire ici plutôt qu'en DOM :
 *
 * 1. **Celui qui vient de jouer ne change pas de main.** Les directions
 *    déplacent, le tir ou le saut entre. Aucun code de touche nouveau, donc le
 *    clavier, la manette et le tactile marchent le jour même, sans une ligne.
 * 2. **C'est testable sans navigateur.** `avancerCarte` et `construireCarte`
 *    sont pures ; on vérifie le nombre de commandes émises et le cadrage dans un
 *    test, pas à l'œil dans Chrome.
 * 3. **Le personnage est le pantin du jeu**, tables d'angles comprises. En
 *    dessiner un second, fût-il plus simple, ce serait s'engager à le régler
 *    deux fois — et le jour où la foulée du héros change, celui de la carte
 *    garderait l'ancienne pour toujours.
 *
 * ─── CE QUE LA CARTE NE SAIT PAS ────────────────────────────────────────────
 *
 * Elle ne lit **ni fichier, ni `localStorage`**. L'hôte lui tend une `VueCarte`,
 * un objet nu qu'il fabrique à partir de sa sauvegarde, et le moteur n'a rien à
 * savoir de plus. `check:purete` échouerait autrement, et il aurait raison :
 * une carte qui lit le stockage n'est plus rejouable et n'est plus testable.
 *
 * ─── AUCUN ANGLE DANS L'ITINÉRAIRE ──────────────────────────────────────────
 *
 * Le chemin d'un nœud au suivant est une équerre : un segment horizontal, puis
 * un segment vertical, tous deux de 2 px. Pas une diagonale, donc pas une
 * longueur à mesurer, donc pas de racine carrée déguisée en « juste un petit
 * calcul de distance ». La longueur d'un lien est `|dx| + |dy|`, et c'est exact.
 *
 * Le chemin est toujours défini **depuis le nœud de plus petit indice**. Aller
 * de 3 vers 2, c'est parcourir à l'envers le chemin de 2 vers 3 — sans quoi le
 * retour emprunterait l'autre équerre et le personnage quitterait la ligne
 * dessinée.
 */

import { COUCHE, NB_COUCHES, type Entrees, type ListeDessin } from './contrat.js';
import { BIT, FRONT } from './contrat.js';
import { emettreQuad, pantin } from './dessin.js';
import { COULEUR } from './palette.js';
import { largeurTexte, texte, texteCentre } from './police.js';
import { ETAT_POSE, SURCOUCHE, VISEE_CANON, pose } from './pose.js';
import { POSE_LONGUEUR } from './poses.js';
import { NOM_DU_JEU } from './nom.js';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN, SUB, UN } from './reglages.js';
import { SQUELETTE_HEROS } from './silhouette.js';

// ─── La géométrie ───────────────────────────────────────────────────────────

export const NB_NOEUDS = 6;

/**
 * Les six centres, en pixels d'écran.
 *
 * L'escalier monte vers la droite avec deux respirations en descente (nœuds 3 et
 * 5) : une montée monotone se lit comme une barre de progression, et une carte
 * qui ressemble à une barre de progression n'a plus de raison d'être une carte.
 */
export const NOEUD_X: Int32Array = new Int32Array([32, 80, 128, 176, 224, 280]); // check-reglages: des abscisses de nœuds en pixels d'écran, pas des ancres de caméra
export const NOEUD_Y: Int32Array = new Int32Array([132, 108, 124, 92, 108, 76]); // check-reglages: des ordonnées de nœuds en pixels d'écran, pas des ancres de caméra

/** Le côté de la boîte d'un nœud. */
export const COTE_NOEUD = 16; // check-reglages: le côté d'un nœud en pixels d'écran, pas le pas de la grille de décor

/** L'épaisseur de l'itinéraire. Un pixel disparaîtrait à l'échelle 1. */
const EPAISSEUR_ROUTE = 2;

/** La marque « terminé », centrée dans la boîte : moitié du côté. */
const COTE_MARQUE = COTE_NOEUD >> 1;

/**
 * La boîte d'un nœud **pend sous l'itinéraire**, elle ne l'entoure pas.
 *
 * Centrée sur le point du chemin, elle avalait les jambes du personnage : le
 * squelette porte ses membres en jade sombre, et le jade sombre sur du basalte
 * ne se distingue pas. En la faisant partir du chemin vers le bas, on obtient la
 * lecture du genre — le personnage se tient **sur** la plaque — et les jambes
 * restent sur le fond de nuit, où elles se voient. Le dessus de la boîte vaut
 * donc exactement l'ordonnée du nœud, et le titre s'écrit trois pixels sous la
 * boîte.
 */
const DESSOUS_TITRE = COTE_NOEUD + 3;

// ─── L'état d'un niveau, vu de la carte ─────────────────────────────────────

/**
 * Quatre états, et la distinction qui compte est entre les deux premiers.
 *
 * `A_VENIR` veut dire « ce niveau n'existe pas encore » ; `VERROUILLE` veut dire
 * « il existe, finis le précédent ». Les confondre, c'est promettre au joueur
 * qu'un contenu absent s'ouvrira s'il insiste.
 */
export const ETAT_NIVEAU = {
  A_VENIR: 0,
  VERROUILLE: 1,
  OUVERT: 2,
  TERMINE: 3,
} as const;

export interface FicheCarte {
  /** ASCII majuscule, ≤ 11 caractères : 43 px sous un nœud espacé de 48. */
  readonly titre: string;
  /** `ETAT_NIVEAU.*` */
  readonly etat: number;
}

/**
 * Ce que l'hôte tend au moteur, et tout ce qu'il lui tend.
 *
 * `ligneBasse` est laissée à l'hôte parce que c'est lui qui sait si la
 * sauvegarde a pris : selon le cas il y écrit le code de reprise ou
 * `PROGRESSION NON SAUVEGARDEE`. Le moteur, lui, n'a pas à connaître
 * l'existence d'un stockage.
 */
export interface VueCarte {
  readonly niveaux: readonly FicheCarte[];
  readonly ligneBasse: string;
}

// ─── Le déplacement ─────────────────────────────────────────────────────────

/**
 * Deux pixels par image : un lien se traverse en une demi-seconde environ.
 *
 * Plus lent, on attend ; plus rapide, on ne voit plus la foulée et le nœud
 * d'arrivée devient une téléportation — c'est-à-dire exactement le menu qu'on ne
 * voulait pas faire.
 */
export const VITESSE_CARTE = 2 * UN;

export interface EtatCarte {
  /** Le nœud visé : celui sous les pieds à l'arrêt, celui d'arrivée en marche. */
  selection: number;
  /** Le nœud quitté. **Égal à `selection` veut dire « à l'arrêt »**. */
  depart: number;
  /** Distance parcourue le long du lien, en Q24.8. */
  avancement: number;
  /** Horloge d'animation du pantin, en images. */
  tick: number;
  /** `+1` vers la droite, `-1` vers la gauche. */
  sens: number;
}

export function creerEtatCarte(selection: number = 0): EtatCarte {
  const s = borner(selection);
  return { selection: s, depart: s, avancement: 0, tick: 0, sens: 1 };
}

const borner = (n: number): number => (n < 0 ? 0 : n > NB_NOEUDS - 1 ? NB_NOEUDS - 1 : n);

/** L'indice du lien entre deux nœuds voisins : toujours celui du plus petit. */
const lienDe = (a: number, b: number): number => (a < b ? a : b);

/** `|dx| + |dy|`, en pixels. Exact, et sans une seule racine carrée. */
export function longueurLien(lien: number): number {
  const dx = NOEUD_X[lien + 1]! - NOEUD_X[lien]!;
  const dy = NOEUD_Y[lien + 1]! - NOEUD_Y[lien]!;
  return dx + (dy < 0 ? -dy : dy);
}

/**
 * Le point du chemin à `t` pixels du nœud `lien`, écrit dans `hors` (x, y).
 *
 * L'horizontale d'abord, la verticale ensuite : c'est l'ordre dans lequel
 * l'itinéraire est dessiné, et il n'y en a qu'un.
 */
export function pointSurLien(lien: number, t: number, hors: Int32Array): void {
  const x0 = NOEUD_X[lien]!;
  const y0 = NOEUD_Y[lien]!;
  const x1 = NOEUD_X[lien + 1]!;
  const y1 = NOEUD_Y[lien + 1]!;
  const dx = x1 - x0;
  if (t <= dx) {
    hors[0] = x0 + t;
    hors[1] = y0;
    return;
  }
  const reste = t - dx;
  hors[0] = x1;
  hors[1] = y1 > y0 ? y0 + reste : y0 - reste;
}

export const ACTION_CARTE = {
  RIEN: 0,
  /** Le joueur demande à entrer dans le niveau sélectionné. */
  ENTRER: 1,
} as const;

/**
 * Un pas de carte, à 60 Hz comme le reste.
 *
 * **Les entrées ne sont lues qu'à l'arrêt.** Empiler les demandes pendant la
 * marche donnerait un curseur qui continue de filer après qu'on a lâché la
 * touche — le défaut de tous les menus où l'on rate sa ligne. Un lien se
 * traverse en une demi-seconde ; on ne perd rien à attendre l'arrivée.
 */
export function avancerCarte(e: EtatCarte, vue: VueCarte, entrees: Entrees): number {
  e.tick += 1;

  if (e.depart !== e.selection) {
    e.avancement += VITESSE_CARTE;
    const lg = longueurLien(lienDe(e.depart, e.selection)) << SUB;
    if (e.avancement >= lg) {
      e.depart = e.selection;
      e.avancement = 0;
      e.tick = 0;
    }
    return ACTION_CARTE.RIEN;
  }

  const mot = entrees[0]!;
  const front = (bit: number): boolean => ((mot >> (bit + FRONT)) & 1) !== 0;

  if (front(BIT.droite) && e.selection < NB_NOEUDS - 1) {
    e.depart = e.selection;
    e.selection += 1;
    e.avancement = 0;
    e.sens = 1;
    e.tick = 0;
    return ACTION_CARTE.RIEN;
  }
  if (front(BIT.gauche) && e.selection > 0) {
    e.depart = e.selection;
    e.selection -= 1;
    // Le lien se parcourt à l'envers : l'avancement part de sa longueur.
    e.avancement = 0;
    e.sens = -1;
    e.tick = 0;
    return ACTION_CARTE.RIEN;
  }

  // Le tir **et** le saut entrent. Deux boutons pour une seule action, parce que
  // celui qui vient de jouer a un pouce déjà posé sur l'un des deux et n'a
  // aucune raison de deviner lequel le menu a choisi.
  if (front(BIT.tir) || front(BIT.saut)) {
    const f = vue.niveaux[e.selection];
    if (f !== undefined && (f.etat === ETAT_NIVEAU.OUVERT || f.etat === ETAT_NIVEAU.TERMINE)) {
      return ACTION_CARTE.ENTRER;
    }
  }
  return ACTION_CARTE.RIEN;
}

// ─── Le dessin ──────────────────────────────────────────────────────────────

/** Tampons de module : la carte se redessine soixante fois par seconde. */
const ANGLES = new Int32Array(POSE_LONGUEUR);
const POINT = new Int32Array(2);

/** Le curseur clignote une demi-seconde allumé, une demi-seconde éteint. */
const DEMI_PERIODE_CURSEUR = 30;

/** Le contour du curseur déborde le nœud de deux pixels de chaque côté. */
const COTE_CURSEUR = COTE_NOEUD + 4;

const MARGE = 8;

/**
 * Les deux lignes du bas, et pourquoi il n'y en a que deux.
 *
 * Le titre du nœud 1 s'écrit à `y = 144` ; le panneau ne peut donc pas commencer
 * plus haut que 152, et la dernière ligne doit finir avant 180. Il y a donc la
 * place pour deux lignes, pas trois — d'où la réunion du titre et de l'état sur
 * la même. C'est de toute façon ce qu'il fallait faire : le titre du niveau
 * sélectionné est **déjà écrit sous son nœud**, et le répéter seul, huit pixels
 * plus bas, donnait deux fois le même mot l'un au-dessus de l'autre.
 */
const Y_PANNEAU = 158;
const Y_LIGNE_BASSE = 169;

const Y_ENTETE = 8;

/**
 * L'aide se range **de part et d'autre de l'entête**, pas sous le panneau.
 *
 * L'entête à l'échelle 2 occupe 71 px au centre ; il reste 116 px de chaque
 * côté, et c'est la seule bande de l'écran que ni les nœuds ni les titres
 * n'occupent. Une quatrième ligne en bas aurait mordu sur le bord.
 */
const Y_AIDE = 13;
/** Au doigt il n'y a pas de flèches : on glisse (P1 du rapport d'audit). */
const AIDE_GAUCHE_CLAVIER = 'FLECHES DEPLACER';
const AIDE_GAUCHE_DOIGT = 'GLISSER DEPLACER';
const AIDE_DROITE = 'TIR OU SAUT ENTRER';

/**
 * L'entête, dérivée du nom de travail plutôt que recopiée.
 *
 * Le nom est provisoire et il changera ; `check:nom` refuse qu'il réapparaisse
 * ailleurs que dans `nom.ts`. La police ne connaît que les majuscules, d'où la
 * conversion — faite une fois à l'import, jamais par image.
 */
const ENTETE = NOM_DU_JEU.toUpperCase();

/** Le message d'état, sous le titre du niveau sélectionné. */
function messageEtat(etat: number): string {
  if (etat === ETAT_NIVEAU.TERMINE) return 'TERMINE - REJOUER';
  if (etat === ETAT_NIVEAU.OUVERT) return 'OUVERT';
  if (etat === ETAT_NIVEAU.VERROUILLE) return 'VERROUILLE - FINIS LE PRECEDENT';
  return 'A VENIR - PAS ENCORE ECRIT';
}

const estOuvert = (etat: number): boolean =>
  etat === ETAT_NIVEAU.OUVERT || etat === ETAT_NIVEAU.TERMINE;

/** Un contour creux, en quatre commandes plutôt qu'un quad plein par côté. */
function contour(
  l: ListeDessin,
  x: number,
  y: number,
  cote: number,
  couleur: number,
): void {
  emettreQuad(l, x, y, cote, 1, couleur);
  emettreQuad(l, x, y + cote - 1, cote, 1, couleur);
  emettreQuad(l, x, y + 1, 1, cote - 2, couleur);
  emettreQuad(l, x + cote - 1, y + 1, 1, cote - 2, couleur);
}

/**
 * L'itinéraire : cinq équerres, dix commandes.
 *
 * Un lien s'éclaircit dès que le nœud qu'il **atteint** est ouvert. Le joueur
 * voit donc d'un coup d'œil jusqu'où la route porte, sans avoir à lire un seul
 * mot.
 */
function itineraire(l: ListeDessin, vue: VueCarte): void {
  for (let i = 0; i < NB_NOEUDS - 1; i += 1) {
    const suivant = vue.niveaux[i + 1];
    const c =
      suivant !== undefined && estOuvert(suivant.etat) ? COULEUR.BRUME : COULEUR.BASALTE;
    const x0 = NOEUD_X[i]!;
    const y0 = NOEUD_Y[i]!;
    const x1 = NOEUD_X[i + 1]!;
    const y1 = NOEUD_Y[i + 1]!;
    emettreQuad(l, x0, y0 - 1, x1 - x0, EPAISSEUR_ROUTE, c);
    const haut = y1 < y0 ? y1 : y0;
    emettreQuad(l, x1 - 1, haut, EPAISSEUR_ROUTE, (y1 < y0 ? y0 - y1 : y1 - y0) + 1, c);
  }
}

/**
 * Les six nœuds et leurs titres.
 *
 * **Pas de cadenas.** Un cadenas de huit pixels de haut n'est pas lisible et
 * coûte huit quadrilatères ; une barre en travers dit la même chose en un, et
 * elle se lit à la taille où elle est dessinée.
 *
 * ─── Le titre du nœud sélectionné ne s'écrit pas ici ────────────────────────
 *
 * Il est déjà dans le panneau du bas, en jaune, suivi de son état. Écrit aux
 * deux endroits, « AVANT POSTE » apparaissait deux fois à sept pixels — deux
 * lignes de cinq pixels séparées par deux —, ce qui ne se lit pas comme une
 * insistance mais comme un défaut d'affichage. Les cinq autres gardent le leur :
 * cacher le nom du niveau voisin ne crée pas du mystère, seulement de
 * l'ignorance, et c'est le curseur clignotant qui dit lequel est choisi.
 */
function noeuds(l: ListeDessin, vue: VueCarte, selection: number): void {
  for (let i = 0; i < NB_NOEUDS; i += 1) {
    const f = vue.niveaux[i];
    const etat = f?.etat ?? ETAT_NIVEAU.A_VENIR;
    const x = NOEUD_X[i]! - (COTE_NOEUD >> 1);
    const y = NOEUD_Y[i]!;

    if (etat === ETAT_NIVEAU.TERMINE) {
      // Terminé : le nœud est **plein**. Un carré au centre plutôt qu'un aplat
      // de jade sur toute la boîte — le personnage est jade lui aussi, et un
      // grand aplat de sa couleur derrière lui le ferait disparaître le jour où
      // il s'y arrête.
      emettreQuad(l, x, y, COTE_NOEUD, COTE_NOEUD, COULEUR.ARDOISE);
      emettreQuad(l, x + 4, y + 4, COTE_MARQUE, COTE_MARQUE, COULEUR.JADE);
      contour(l, x, y, COTE_NOEUD, COULEUR.JADE);
    } else if (etat === ETAT_NIVEAU.OUVERT) {
      // Ouvert : le nœud est **creux**. Plein contre creux se lit d'un coup
      // d'œil, sans avoir à comparer deux teintes.
      emettreQuad(l, x, y, COTE_NOEUD, COTE_NOEUD, COULEUR.ARDOISE);
      contour(l, x, y, COTE_NOEUD, COULEUR.OS);
    } else {
      emettreQuad(l, x, y, COTE_NOEUD, COTE_NOEUD, COULEUR.BASALTE);
      // La barre du verrou : centrée, 8×2, dans la teinte du décor. Elle dit
      // « fermé » sans jamais ressembler à une cible.
      emettreQuad(l, x + 4, y + 7, 8, EPAISSEUR_ROUTE, COULEUR.ARDOISE);
      // Et son contour, en brume — la plus claire des trois scories. Sans lui,
      // un aplat de scorie posé sur la nuit se lit comme un **trou** dans
      // l'itinéraire et non comme une porte fermée : le chemin semble s'arrêter
      // là. La brume plutôt que l'os (ouvert) ou le jade (terminé) : trois
      // éclats de contour, trois états, et aucun des trois ne se confond avec
      // le jaune clignotant du curseur.
      contour(l, x, y, COTE_NOEUD, COULEUR.BRUME);
    }

    if (f !== undefined && i !== selection) {
      // Un titre verrouillé reste lisible mais s'efface : cacher le nom du
      // niveau suivant ne crée pas du mystère, seulement de l'ignorance.
      const c = estOuvert(etat) ? COULEUR.OS : COULEUR.BASALTE;
      texteCentre(l, NOEUD_X[i]!, NOEUD_Y[i]! + DESSOUS_TITRE, f.titre, c, 1);
    }
  }
}

/**
 * Remplit `l` avec la carte. Lecture pure : rien de `e` ni de `vue` n'est écrit.
 *
 * Les douze bornes de couche sont toutes posées, y compris celles qui restent
 * vides — le peintre les lit sans condition, et une borne oubliée ferait
 * dessiner la carte avec le mode de fusion additif de la couche des effets.
 */
export function construireCarte(
  l: ListeDessin,
  vue: VueCarte,
  e: EtatCarte,
  auDoigt: boolean,
): void {
  l.nb = 0;
  for (let c = 0; c < NB_COUCHES; c += 1) l.debutCouche[c] = 0;

  l.debutCouche[COUCHE.ciel] = l.nb;
  emettreQuad(l, 0, 0, LARGEUR_ECRAN, HAUTEUR_ECRAN, COULEUR.NUIT);

  l.debutCouche[COUCHE.fond3] = l.nb;
  l.debutCouche[COUCHE.fond2] = l.nb;
  l.debutCouche[COUCHE.fond1] = l.nb;

  l.debutCouche[COUCHE.decor] = l.nb;
  itineraire(l, vue);
  noeuds(l, vue, e.selection);

  l.debutCouche[COUCHE.ramassables] = l.nb;
  l.debutCouche[COUCHE.ennemis] = l.nb;
  l.debutCouche[COUCHE.projectilesAllies] = l.nb;

  // ─── Le pantin, à l'endroit exact du chemin ───────────────────────────────
  l.debutCouche[COUCHE.joueur] = l.nb;
  const enMarche = e.depart !== e.selection;
  if (enMarche) {
    const lien = lienDe(e.depart, e.selection);
    const parcouru = e.avancement >> SUB;
    // Vers la gauche, on remonte le même chemin : la distance au nœud de plus
    // petit indice décroît au lieu de croître.
    const t = e.selection > e.depart ? parcouru : longueurLien(lien) - parcouru;
    pointSurLien(lien, t, POINT);
  } else {
    POINT[0] = NOEUD_X[e.selection]!;
    POINT[1] = NOEUD_Y[e.selection]!;
  }
  pose(
    ANGLES,
    enMarche ? ETAT_POSE.COURSE : ETAT_POSE.REPOS,
    e.tick,
    VISEE_CANON.AVANT,
    SURCOUCHE.AUCUNE,
    0,
  );
  // Les pieds se plantent au point du chemin ; le rebond de la foulée est déjà
  // porté par `DX`/`DY` de la table de pose, et il ne se corrige pas ici.
  pantin(l, SQUELETTE_HEROS, ANGLES, POINT[0]! << SUB, POINT[1]! << SUB, e.sens, 0, 0);

  l.debutCouche[COUCHE.projectilesEnnemis] = l.nb;
  l.debutCouche[COUCHE.effets] = l.nb;

  // ─── L'interface ──────────────────────────────────────────────────────────
  l.debutCouche[COUCHE.interface] = l.nb;

  texteCentre(l, LARGEUR_ECRAN >> 1, Y_ENTETE, ENTETE, COULEUR.OS, 2);

  // Le curseur, par-dessus le nœud sélectionné et sous rien : c'est la seule
  // chose de l'écran qui bouge quand le joueur ne fait rien.
  if (((e.tick / DEMI_PERIODE_CURSEUR) | 0) % 2 === 0) {
    contour(
      l,
      NOEUD_X[e.selection]! - (COTE_CURSEUR >> 1),
      NOEUD_Y[e.selection]! - ((COTE_CURSEUR - COTE_NOEUD) >> 1),
      COTE_CURSEUR,
      COULEUR.JAUNE,
    );
  }

  const f = vue.niveaux[e.selection];
  const etat = f?.etat ?? ETAT_NIVEAU.A_VENIR;
  texte(l, MARGE, Y_AIDE, auDoigt ? AIDE_GAUCHE_DOIGT : AIDE_GAUCHE_CLAVIER, COULEUR.BASALTE, 1);
  texte(
    l,
    LARGEUR_ECRAN - MARGE - largeurTexte(AIDE_DROITE.length, 1),
    Y_AIDE,
    AIDE_DROITE,
    COULEUR.BASALTE,
    1,
  );

  // Le titre en jaune, l'état en os, sur une seule ligne : deux appels plutôt
  // qu'une concaténation, parce qu'une chaîne fraîche par image est exactement
  // l'allocation que le reste du moteur s'interdit.
  const titre = f?.titre ?? '';
  texte(l, MARGE, Y_PANNEAU, titre, COULEUR.JAUNE, 1);
  texte(
    l,
    MARGE + largeurTexte(titre.length + 2, 1),
    Y_PANNEAU,
    messageEtat(etat),
    COULEUR.OS,
    1,
  );
  texte(l, MARGE, Y_LIGNE_BASSE, vue.ligneBasse, COULEUR.BRUME, 1);
}
