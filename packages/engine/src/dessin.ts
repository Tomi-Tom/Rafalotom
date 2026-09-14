/**
 * La liste de dessin : ce que la simulation donne au rendu, et **tout** ce
 * qu'elle lui donne.
 *
 * Le contrat pose cinq promesses, et ce fichier existe pour les tenir toutes
 * les cinq. Chacune, si elle tombait, replacerait un calcul dans le client — et
 * un calcul dans le client, c'est un calcul qui n'est pas testé, qui diffère
 * d'un navigateur à l'autre, et dont personne ne se souvient qu'il existe.
 *
 * 1. **Pixels d'écran entiers.** L'arrondi se fait ici, une fois, après la
 *    soustraction de la caméra — jamais avant. Arrondir la caméra puis
 *    soustraire, ou l'inverse, ne donnent pas la même chose à un pixel près, et
 *    ce pixel-là se voit : c'est une jambe qui saute d'un pixel une image sur
 *    deux pendant que le personnage marche.
 * 2. **Caméra soustraite.** Sauf pour les trois plans de parallaxe, qui ne sont
 *    pas émis du tout — voir plus bas.
 * 3. **Triée par couche.** L'ordre d'émission *est* l'ordre de dessin. Les
 *    douze bornes disent où chaque couche commence ; le rendu pose son mode de
 *    fusion une fois par couche au lieu d'une fois par sprite.
 * 4. **Hors-champ écarté.** Une entité dont la boîte visuelle ne rencontre pas
 *    le cadre ne coûte pas un sprite.
 * 5. **Zéro allocation.** On remplit en place et on remet `nb` à zéro. Une
 *    liste fraîche par image, c'est trente-six mille allocations par seconde.
 *
 * ─── LES CINQ PLANS, ET POURQUOI ILS SONT ENFIN ICI ─────────────────────────
 *
 * Ce fichier a longtemps renvoyé les fonds au client au motif que « l'arrondi de
 * la caméra appartient au rendu ». C'était faux, et ça se voyait : les trois
 * couches de fond sortaient vides et le ciel était un aplat. `camera.ts` publie
 * `camX` **en Q24.8, avant arrondi** — le moteur a donc tout ce qu'il faut pour
 * plancher-arrondir plan par plan lui-même, ce que `fond.ts` fait maintenant en
 * trois caractères par plan.
 *
 * Cinq plans dans trois couches : l'énumération `COUCHE` est figée au premier
 * commit et n'offre que `fond3`, `fond2`, `fond1`. **L'ordre d'émission est
 * l'ordre de dessin** ; rien n'interdit d'émettre deux plans dans une même
 * couche, la borne ne sert qu'à poser le mode de fusion.
 *
 * ─── CE QUE CE FICHIER N'ÉMET TOUJOURS PAS ──────────────────────────────────
 *
 * **La secousse.** Elle est ajoutée par le peintre, et là seulement. Si elle
 * entrait ici, elle entrerait dans les positions, donc dans ce que le joueur
 * voit *et* dans rien d'autre — mais la tentation d'en faire une position de
 * simulation serait permanente, et le jour où quelqu'un céderait, la partie
 * dépendrait de la fenêtre du navigateur.
 *
 * ─── LE PANTIN ──────────────────────────────────────────────────────────────
 *
 * Un personnage sort en quinze quadrilatères et un disque — seize pièces. Les
 * angles viennent
 * de `pose()`, les points d'attache de `cinematique()`, les longueurs et les
 * largeurs du squelette. **Aucune longueur n'est mesurée entre deux points** :
 * il n'y a donc ni racine carrée ni arc-tangente, et le fichier passe
 * `check:transcendantes` par construction plutôt que par discipline.
 *
 * **Le miroir est une négation.** `pose()` ne prend pas la direction ; aller à
 * gauche, c'est nier les `x` locaux à l'émission, et refléter l'angle autour du
 * quart de tour. Il n'existe aucune table miroir, et c'est ce qui divise par
 * deux la surface de test.
 */

import { cameraXPx, cameraYPx } from './camera.js';
import { BOITES, HIT, HURT } from './combat.js';
import { COUCHE, FORME, NB_COUCHES, NB_ENTITES, type ListeDessin } from './contrat.js';
import { DECALAGE_TUILE, TUILE_DRAPEAU, drapeauTuile, type Decor } from './decor.js';
import { GENRE, SCA } from './entites.js';
import { ARCHETYPE, archetypeDe, poseEnnemi } from './ennemis.js';
import { enFlash, joueurEnFlash } from './impact.js';
import {
  BASE_Y,
  CIEL,
  COULEUR_COULEE,
  COULEUR_PLAN,
  FOND_DEFAUT,
  HAUTEUR_BANDE,
  HAUTEUR_COULEE,
  LARGEUR,
  NB_BANDES_CIEL,
  NB_BANDES_COULEE,
  NB_PLANS,
  PERIODE,
  PLAN_MASSE,
  decalageCoulee,
  decalPlanX,
  decalPlanY,
  hauteurColonne,
  modulo,
  plancherDiv,
  type Fond,
} from './fond.js';
import { CHAMP, ETAT, entiteDe, lire } from './joueur.js';
import { COULEUR, NB_COULEURS } from './palette.js';
import type { Partie } from './pas.js';
import { A, SURCOUCHE, pose, poseNommee } from './pose.js';
import { POSE_LONGUEUR } from './poses.js';
import {
  BASE,
  NB_POINTS,
  POINTE,
  PT,
  SEG,
  SQUELETTE_FANTASSIN,
  SQUELETTE_GUETTEUR,
  SQUELETTE_HEROS,
  anglePied,
  cinematique,
  type Squelette,
} from './silhouette.js';
import {
  AMORCE_LANCER,
  PHASE_CROISSANCE_SOUFFLE,
  PHASE_HALO_SOUFFLE,
  RAYON_SOUFFLE,
  VIE_SOUFFLE,
} from './tir.js';
import {
  CADENCE_ACCROUPI,
  CADENCE_DEBOUT,
  HAUTEUR_ECRAN,
  LARGEUR_ECRAN,
  SUB,
  TUILE,
} from './reglages.js';
import { DUREE_TIR } from './poses.js';

// ─── La liste ───────────────────────────────────────────────────────────────

/**
 * Deux mille quarante-huit commandes.
 *
 * Le pire cas réel est loin en dessous : le bassin plafonne à 256 entités, le
 * cadre n'en contient jamais plus d'une trentaine, et un pantin coûte seize
 * commandes. La capacité est un plafond de sûreté, pas un dimensionnement —
 * au-delà on cesse d'émettre plutôt que de lever, parce qu'une exception en
 * chemin chaud transforme un défaut d'affichage en partie perdue.
 */
export const CAPACITE_DESSIN = 2048; // check-reglages: la capacité du tampon de dessin, pas l'unité Q24.8

/**
 * La marge de culling, en pixels d'écran.
 *
 * `BOITE_VISUELLE` mesure le héros à `x ∈ [−21, +15]` et `y ∈ [−34, +5]` autour
 * de ses pieds. Quarante couvre les quatre côtés du plus encombrant des trois
 * squelettes avec de quoi voir venir un réglage de longueur.
 */
export const MARGE_CHAMP = 40; // check-reglages: une marge de culling en pixels d'écran, pas une durée

export function creerListeDessin(capacite: number = CAPACITE_DESSIN): ListeDessin {
  return {
    nb: 0,
    forme: new Uint8Array(capacite),
    x: new Int32Array(capacite),
    y: new Int32Array(capacite),
    largeur: new Int32Array(capacite),
    hauteur: new Int32Array(capacite),
    angle: new Int32Array(capacite),
    couleur: new Uint8Array(capacite),
    alpha: new Uint8Array(capacite),
    debutCouche: new Int32Array(NB_COUCHES),
  };
}

/** Opaque : le seul usage de l'alpha est le clignotement, et il passe par l'omission. */
const OPAQUE = 255;

/**
 * Le rayon plein du souffle, en pixels d'écran. Dérivé, jamais réécrit :
 * `tir.ts` le tient en Q24.8 parce que la collision y travaille.
 */
const RAYON_SOUFFLE_ECRAN = RAYON_SOUFFLE >> SUB;

/**
 * Une commande. `x` et `y` sont le **coin haut-gauche**, comme le veut le
 * contrat ; le pivot du rendu est le centre de l'arête haute, et c'est lui qui
 * retrouve le point d'attache par `x + largeur/2`.
 */
function emettre(
  l: ListeDessin,
  forme: number,
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  angle: number,
  couleur: number,
): void {
  const i = l.nb;
  if (i >= l.forme.length) return;
  l.forme[i] = forme;
  l.x[i] = x;
  l.y[i] = y;
  l.largeur[i] = largeur;
  l.hauteur[i] = hauteur;
  l.angle[i] = angle;
  l.couleur[i] = couleur;
  l.alpha[i] = OPAQUE;
  l.nb = i + 1;
}

/**
 * Un quadrilatère droit, en pixels d'écran, pour les écrans qui ne sont pas le
 * jeu.
 *
 * La carte et la police remplissent **la même** `ListeDessin` que la partie :
 * c'est ce qui leur donne gratuitement le peintre, la mise à l'échelle entière,
 * la palette et le letterboxing. Leur ouvrir `emettre` en entier n'aurait pas de
 * sens — elles n'ont ni angle, ni alpha, ni disque — et leur laisser écrire les
 * tableaux à la main non plus : la borne de capacité doit rester à un seul
 * endroit.
 */
export function emettreQuad(
  l: ListeDessin,
  x: number,
  y: number,
  largeur: number,
  hauteur: number,
  couleur: number,
): void {
  emettre(l, FORME.quad, x, y, largeur, hauteur, 0, couleur);
}

// ─── Les angles ─────────────────────────────────────────────────────────────

/**
 * Un angle de pose devient un angle de dessin, miroir compris.
 *
 * Le pantin est bâti sur `(cos a, sin a)` : un segment d'angle `a` part de son
 * attache dans cette direction. Le rendu, lui, fait pousser son quadrilatère
 * vers le bas de sa propre trame — c'est-à-dire dans la direction
 * `(−sin θ, cos θ)`. Égaler les deux donne `θ = a − 64`, soit un quart de tour
 * de retard. Le miroir, qui remplace `cos a` par `−cos a` sans toucher au
 * sinus, donne `θ = 64 − a`. Deux soustractions, aucune table.
 */
const angleDessin = (a: number, dir: number): number => (dir < 0 ? 64 - a : a - 64) & 255;

/** Le dos du torse : un demi-tour, et le tablier n'a pas d'angle à lui. */
const dos = (a: number): number => (a + 128) & 255;

// ─── Les tampons de travail ─────────────────────────────────────────────────

/**
 * Alloués une fois au chargement. La construction de la liste est un chemin
 * chaud — soixante fois par seconde, une fois par pantin visible.
 */
const ANGLES = new Int32Array(POSE_LONGUEUR);
const POINTS = new Int32Array(NB_POINTS * 2);

// ─── Le pantin ──────────────────────────────────────────────────────────────

/**
 * Un segment du pantin, du point d'attache vers l'angle donné.
 *
 * La largeur est la **moyenne** des deux demi-largeurs du squelette, doublée :
 * la commande du contrat porte un rectangle, pas un trapèze. La conicité se
 * perd, et c'est le prix — assumé — de n'avoir qu'une seule forme de sprite. Le
 * tablier, qui va de 1,5 à 4,5 px, est le seul segment où l'écart se voit ;
 * prendre la base l'aurait rendu filiforme, la pointe l'aurait fait déborder.
 */
function segment(
  l: ListeDessin,
  xQ: number,
  yQ: number,
  dir: number,
  camXQ: number,
  camYQ: number,
  lx: number,
  ly: number,
  angle: number,
  longueur: number,
  seg: number,
  sq: Squelette,
  couleur: number,
): void {
  const largeur = (sq.largeurs[seg * 2 + BASE]! + sq.largeurs[seg * 2 + POINTE]!) >> SUB;
  const hauteur = longueur >> SUB;
  if (largeur <= 0 || hauteur <= 0) return;
  const sx = (xQ + (dir < 0 ? -lx : lx) - camXQ) >> SUB;
  const sy = (yQ + ly - camYQ) >> SUB;
  emettre(l, FORME.quad, sx - (largeur >> 1), sy, largeur, hauteur, angleDessin(angle, dir), couleur);
}

/**
 * Les seize pièces d'un pantin, dans l'ordre de dessin.
 *
 * Les membres **éloignés** passent en premier, décalés de `ecartF` vers
 * l'arrière : c'est la profondeur feinte du squelette, et elle coûte une
 * soustraction plutôt qu'une seconde palette.
 *
 * **Exportée pour la carte**, et pour elle seule. Le personnage qui marche d'un
 * nœud à l'autre est le personnage du jeu : mêmes tables d'angles, même
 * squelette, même miroir. En dessiner un second, fût-il plus simple, c'est
 * s'engager à le régler deux fois — et le jour où la foulée du héros change,
 * celui de la carte garde l'ancienne pour toujours.
 */
export function pantin(
  l: ListeDessin,
  sq: Squelette,
  angles: Int32Array,
  xQ: number,
  yQ: number,
  dir: number,
  camXQ: number,
  camYQ: number,
  flash = false,
): void {
  cinematique(sq, angles, POINTS);
  const px = (p: number): number => POINTS[p * 2]!;
  const py = (p: number): number => POINTS[p * 2 + 1]!;

  // Le flash d'impact, et **toute** la géométrie de ce fichier reste la même :
  // c'est un indice de palette qui change, rien de plus. C'est le gain que
  // l'arbitrage A1 avait annoncé — `tint` est un produit et ne sait pas
  // éclaircir, donc avec un atlas il aurait fallu une silhouette blanche par
  // trame. Les seize pièces prennent le même indice, visière comprise : c'est
  // la découpe d'un seul tenant qui se lit, plus que la clarté.
  const membre = flash ? COULEUR.BLANC : sq.couleurMembre;
  const corps = flash ? COULEUR.BLANC : sq.couleurCorps;
  const accent = flash ? COULEUR.BLANC : sq.couleurAccent;
  const seg = (lx: number, ly: number, a: number, lg: number, s: number, c: number): void =>
    segment(l, xQ, yQ, dir, camXQ, camYQ, lx, ly, a, lg, s, sq, c);

  // ─── Les membres éloignés, derrière tout le reste ─────────────────────────
  seg(px(PT.BASSIN) - sq.ecartF, py(PT.BASSIN), angles[A.CUISSE_F]!, sq.cuisse, SEG.CUISSE, membre);
  seg(px(PT.GENOU_F), py(PT.GENOU_F), angles[A.TIBIA_F]!, sq.tibia, SEG.TIBIA, membre);
  seg(
    px(PT.CHEVILLE_F), py(PT.CHEVILLE_F),
    anglePied(angles[A.TIBIA_F]!, py(PT.CHEVILLE_F)), sq.pied, SEG.PIED, membre,
  );
  seg(px(PT.EPAULE) - sq.ecartF, py(PT.EPAULE), angles[A.EPAULE_F]!, sq.bras, SEG.BRAS, membre);
  seg(px(PT.COUDE_F), py(PT.COUDE_F), angles[A.COUDE_F]!, sq.avantBras, SEG.AVANT_BRAS, membre);

  // ─── Le tronc ─────────────────────────────────────────────────────────────
  seg(px(PT.BASSIN), py(PT.BASSIN), dos(angles[A.TORSE]!), sq.tablier, SEG.TABLIER, corps);
  seg(px(PT.BASSIN), py(PT.BASSIN), angles[A.TORSE]!, sq.torse, SEG.TORSE, corps);

  // ─── Les membres proches ──────────────────────────────────────────────────
  seg(px(PT.BASSIN), py(PT.BASSIN), angles[A.CUISSE_N]!, sq.cuisse, SEG.CUISSE, membre);
  seg(px(PT.GENOU_N), py(PT.GENOU_N), angles[A.TIBIA_N]!, sq.tibia, SEG.TIBIA, membre);
  seg(
    px(PT.CHEVILLE_N), py(PT.CHEVILLE_N),
    anglePied(angles[A.TIBIA_N]!, py(PT.CHEVILLE_N)), sq.pied, SEG.PIED, membre,
  );
  // Le bras armé est une grande surface : il porte la couleur de corps, comme
  // le torse. C'est lui que l'œil suit pour lire la direction du tir.
  seg(px(PT.EPAULE), py(PT.EPAULE), angles[A.EPAULE_N]!, sq.bras, SEG.BRAS, corps);
  seg(px(PT.COUDE_N), py(PT.COUDE_N), angles[A.COUDE_N]!, sq.avantBras, SEG.AVANT_BRAS, corps);
  // L'arme est colinéaire à l'avant-bras : elle n'a pas d'angle propre, et
  // c'est ce qui rend « huit directions de tir » gratuit.
  seg(px(PT.POIGNET_N), py(PT.POIGNET_N), angles[A.COUDE_N]!, sq.arme, SEG.ARME, membre);

  // ─── La tête, et la seule tache claire de la silhouette ───────────────────
  const diametre = (sq.teteR * 2) >> SUB;
  if (diametre > 0) {
    const cx = (xQ + (dir < 0 ? -px(PT.TETE) : px(PT.TETE)) - camXQ) >> SUB;
    const cy = (yQ + py(PT.TETE) - camYQ) >> SUB;
    const r = diametre >> 1;
    emettre(l, FORME.disque, cx - r, cy - r, diametre, diametre, 0, corps);
  }
  // La visière part du centre de la tête vers l'avant : elle indique la
  // direction du regard mieux qu'un visage de quatre pixels.
  seg(px(PT.TETE), py(PT.TETE), 0, sq.teteR, SEG.VISIERE, accent);
}

/** Vrai si le pantin planté en `(xEcran, yEcran)` peut encore toucher le cadre. */
const dansLeChamp = (xEcran: number, yEcran: number): boolean =>
  xEcran > -MARGE_CHAMP &&
  xEcran < LARGEUR_ECRAN + MARGE_CHAMP &&
  yEcran > -MARGE_CHAMP &&
  yEcran < HAUTEUR_ECRAN + MARGE_CHAMP;

// ─── Les boîtes, pour tout ce qui n'est pas un pantin ───────────────────────

/**
 * Une entité sans squelette se dessine par sa boîte de combat.
 *
 * Lire `BOITES` plutôt que d'écrire des tailles ici n'est pas une économie de
 * lignes : c'est la garantie que **ce qu'on voit est ce qui touche**. Une balle
 * dessinée plus grosse que sa hitbox, et le joueur jure qu'il a été touché
 * alors qu'il ne l'a pas été.
 */
function boite(
  l: ListeDessin,
  forme: number,
  silhouette: number,
  quelle: number,
  xQ: number,
  yQ: number,
  dir: number,
  camXQ: number,
  camYQ: number,
  couleur: number,
): void {
  const base = silhouette * 8 + quelle;
  const largeur = BOITES[base + 2]!;
  const hauteur = BOITES[base + 3]!;
  if (largeur <= 0 || hauteur <= 0) return;
  // Le miroir agit autour du pivot, pas autour de zéro : `x' = −(x + l)`.
  const dx = dir < 0 ? -(BOITES[base]! + largeur) : BOITES[base]!;
  const x = ((xQ - camXQ) >> SUB) + dx;
  const y = ((yQ - camYQ) >> SUB) + BOITES[base + 1]!;
  if (!dansLeChamp(x, y)) return;
  emettre(l, forme, x, y, largeur, hauteur, 0, couleur);
}

/** Ce que la partition ne nomme pas : un débris, deux pixels de gravats. */
const TAILLE_DEBRIS = 2; // check-reglages: la taille d'un débris en pixels d'écran
/** La grenade n'a pas de silhouette de combat : elle ne touche que par son souffle. */
const TAILLE_GRENADE = 4; // check-reglages: la taille d'une grenade en pixels d'écran

function pastille(
  l: ListeDessin,
  xQ: number,
  yQ: number,
  camXQ: number,
  camYQ: number,
  taille: number,
  couleur: number,
): void {
  const x = ((xQ - camXQ) >> SUB) - (taille >> 1);
  const y = ((yQ - camYQ) >> SUB) - (taille >> 1);
  if (!dansLeChamp(x, y)) return;
  emettre(l, FORME.quad, x, y, taille, taille, 0, couleur);
}

/**
 * Un disque centré sur un point du monde, de rayon et d'opacité libres.
 *
 * `boite()` ne sait dessiner qu'une boîte de collision, c'est-à-dire une taille
 * figée par la silhouette : elle ne peut pas faire grandir quoi que ce soit.
 * Le souffle du geste 2 est le premier effet dont la taille est une fonction du
 * temps, et non une table.
 *
 * L'opacité s'écrit après coup parce qu'`emettre()` pose l'opaque pour tout le
 * monde — et seulement si la commande est effectivement entrée dans la liste :
 * à la capacité, `emettre()` renonce sans rien incrémenter, et écrire l'alpha
 * d'office écraserait celui de la dernière commande admise.
 */
function disque(
  l: ListeDessin,
  xQ: number,
  yQ: number,
  camXQ: number,
  camYQ: number,
  rayon: number,
  couleur: number,
  alpha: number,
): void {
  if (rayon <= 0) return;
  const x = ((xQ - camXQ) >> SUB) - rayon;
  const y = ((yQ - camYQ) >> SUB) - rayon;
  if (!dansLeChamp(x, y)) return;
  const avant = l.nb;
  emettre(l, FORME.disque, x, y, 2 * rayon, 2 * rayon, 0, couleur);
  if (l.nb > avant) l.alpha[avant] = alpha;
}

// ─── Le décor ───────────────────────────────────────────────────────────────

/**
 * Les quatre couleurs du terrain, **paliers d'ombre compris**.
 *
 * Le terrain partage la bande de jeu avec les entités : il est donc plafonné
 * plus bas que les plans lointains, et il est le plus sombre du cadre. Le corps
 * de tuile solide descend de `BASALTE` (26,2) à `NUIT` palier 5 (**7,8**), le
 * corps de plateforme d'`ARDOISE` (17,2) à son palier 3 (**14,8**).
 *
 * **La lèvre n'est pas une bordure, c'est une information de jeu** : c'est le
 * pixel qui dit « on tient debout ici », et sur une plateforme traversable c'est
 * le pixel le plus clair de tout le décor. L'écart lèvre/corps vaut 18,4 et 22,5
 * points de luma — au-dessus du seuil de 15 qu'un trait d'un pixel réclame avec
 * sa forme porteuse. Coût : deux quads par suite contiguë au lieu d'un.
 */
const CORPS_SOLIDE = COULEUR.NUIT + NB_COULEURS * 5;
const LEVRE_SOLIDE = COULEUR.BASALTE;
const CORPS_TRAVERSABLE = COULEUR.ARDOISE + NB_COULEURS * 3;
const LEVRE_TRAVERSABLE = COULEUR.BRUME;

/** Une lèvre fait un pixel, et c'est tout ce qui la distingue d'un corps. */
const HAUTEUR_LEVRE = 1;

/**
 * La couleur d'une tuile, corps ou lèvre. **Zéro veut dire « rien à peindre »**.
 *
 * La lèvre n'existe que là où l'on peut effectivement se poser : sous une autre
 * tuile solide, elle dessinerait un rebord au milieu de la roche et mentirait
 * sur l'endroit où le pied s'arrête.
 */
function couleurTuile(d: Decor, tx: number, ty: number, levre: number): number {
  const f = drapeauTuile(d, tx, ty);
  const solide = (f & TUILE_DRAPEAU.SOLIDE) !== 0;
  const traversable = (f & TUILE_DRAPEAU.TRAVERSABLE) !== 0;
  if (!solide && !traversable) return 0;
  if (levre === 0) return solide ? CORPS_SOLIDE : CORPS_TRAVERSABLE;
  if ((drapeauTuile(d, tx, ty - 1) & TUILE_DRAPEAU.SOLIDE) !== 0) return 0;
  return solide ? LEVRE_SOLIDE : LEVRE_TRAVERSABLE;
}

/**
 * Une rangée de tuiles, **par suites** et non tuile par tuile.
 *
 * Vingt colonnes de sol plein font vingt sprites par ligne si l'on émet
 * naïvement ; fusionnées, elles en font un. C'est le seul endroit où la fusion
 * puisse se faire sans que le rendu ait à décider quoi que ce soit — lui n'a
 * que la liste, il ne sait plus qu'il s'agissait de tuiles.
 */
function rangee(
  l: ListeDessin,
  d: Decor,
  ty: number,
  tx0: number,
  tx1: number,
  camXPx: number,
  camYPx: number,
  levre: number,
): void {
  let debut = -1;
  let teinte = 0;
  for (let tx = tx0; tx <= tx1 + 1; tx += 1) {
    const dans = tx >= 0 && tx <= tx1 && tx < d.largeurTuiles;
    const c = dans ? couleurTuile(d, tx, ty, levre) : 0;
    if (c === teinte) continue;
    if (debut >= 0) {
      emettre(
        l, FORME.quad,
        (debut << DECALAGE_TUILE) - camXPx, (ty << DECALAGE_TUILE) - camYPx,
        (tx - debut) * TUILE, levre !== 0 ? HAUTEUR_LEVRE : TUILE, 0, teinte,
      );
    }
    debut = c !== 0 ? tx : -1;
    teinte = c;
  }
}

function decor(l: ListeDessin, d: Decor, camXPx: number, camYPx: number): void {
  const tx0 = camXPx >> DECALAGE_TUILE;
  const tx1 = (camXPx + LARGEUR_ECRAN) >> DECALAGE_TUILE;
  const ty0 = camYPx >> DECALAGE_TUILE;
  const ty1 = (camYPx + HAUTEUR_ECRAN) >> DECALAGE_TUILE;

  for (let ty = ty0; ty <= ty1; ty += 1) {
    if (ty < 0 || ty >= d.hauteurTuiles) continue;
    // Deux passes sur la rangée : les corps, puis les lèvres. Une seule passe
    // demanderait de fusionner en même temps deux suites dont les bornes ne
    // coïncident pas — la lèvre s'arrête là où une tuile en couvre une autre,
    // pas là où la couleur change.
    rangee(l, d, ty, tx0, tx1, camXPx, camYPx, 0);
    rangee(l, d, ty, tx0, tx1, camXPx, camYPx, 1);
  }
}

// ─── Le ciel et les cinq plans ──────────────────────────────────────────────

/**
 * Six bandes de trente pixels, en coordonnées écran, facteur zéro.
 *
 * Un aplat plein écran était le seul endroit du jeu où cinquante-sept mille six
 * cents pixels portaient la même valeur. Six quads en font l'unique gradient du
 * cadre — luma 9,1 au zénith, 35,4 à l'horizon : la lumière s'accumule en bas,
 * comme dans un ciel réel.
 */
function ciel(l: ListeDessin, image: number): void {
  for (let b = 0; b < NB_BANDES_CIEL; b += 1) {
    emettre(
      l, FORME.quad,
      0, b * HAUTEUR_BANDE, LARGEUR_ECRAN, HAUTEUR_BANDE, 0, CIEL[b]!,
    );
  }

  // La coulée, par-dessus le gradient et sous les cinq plans : elle descend, et
  // la parallaxe passe devant. Les bandes sont découpées au cadre plutôt
  // qu'émises telles quelles — un quad qui sort de 320×180 est un quad que le
  // reste du dépôt ne tolère nulle part.
  const y0 = decalageCoulee(image);
  for (let b = 0; b < NB_BANDES_COULEE; b += 1) {
    const y = y0 + b * HAUTEUR_COULEE;
    const haut = y < 0 ? 0 : y;
    const bas = y + HAUTEUR_COULEE > HAUTEUR_ECRAN ? HAUTEUR_ECRAN : y + HAUTEUR_COULEE;
    if (bas <= haut) continue;
    emettre(l, FORME.quad, 0, haut, LARGEUR_ECRAN, bas - haut, 0, COULEUR_COULEE[b]!);
  }
}

/**
 * Un plan de parallaxe, une colonne par motif visible.
 *
 * **L'arrondi se fait ici, sur le produit de ce plan-là et d'aucun autre.**
 * C'est la seule chose qui, omise, fait scintiller le fond : dériver un plan
 * d'un autre déjà arrondi propage l'erreur, et les plans se mettent à battre les
 * uns contre les autres, d'un pixel, à des rythmes différents.
 */
function plan(l: ListeDessin, f: Fond, p: number, camXQ: number, camYQ: number): void {
  const decalX = decalPlanX(camXQ, p);
  const decalY = decalPlanY(camYQ, p);
  const periode = PERIODE[p]!;
  const largeur = LARGEUR[p]!;
  const base = BASE_Y[p]! - decalY;
  const densite = f.densite[p]!;
  const couleur = COULEUR_PLAN[p]!;
  const c1 = plancherDiv(decalX + LARGEUR_ECRAN, periode);
  for (let c = plancherDiv(decalX, periode); c <= c1; c += 1) {
    // La densité éclaircit un plan sans changer sa période : une colonne sur
    // trois pour les haubans, une sur quatre pour les balises. Faire varier la
    // période à la place changerait aussi la vitesse apparente du motif.
    if (densite > 1 && modulo(c, densite) !== 0) continue;
    const y = base - hauteurColonne(f, p, c);
    // Le plan de masse descend jusqu'au bas du cadre : sous une crête il y a de
    // la terre, pas du ciel. Sans lui, les mâts et les balises des plans
    // suivants — dont les lignes de pose tombent toutes dans sa zone —
    // flotteraient dans le vide.
    const hauteur = p === PLAN_MASSE ? HAUTEUR_ECRAN - y : base - y;
    if (hauteur <= 0) continue;
    emettre(l, FORME.quad, c * periode - decalX, y, largeur, hauteur, 0, couleur);
  }
}

// ─── Les douze tampons de décor du niveau ───────────────────────────────────

/**
 * Les niveaux déclarent leurs points de repère — c'est ce qui donne son rythme
 * au couloir — et personne ne les dessinait.
 *
 * Cinq générateurs, en quads, émis au facteur 1 **avant** les tuiles : un
 * tampon est derrière le terrain, pas devant, sans quoi il masquerait le rebord
 * sur lequel le joueur vise ses sauts. Moyenne 3,6 quads, maximum 6, environ
 * trois tampons visibles à la fois.
 */
const HAUTEUR_MAT = 28;
const HAUTEUR_ANTENNE = 34;

function tampons(l: ListeDessin, p: Partie, camXPx: number, camYPx: number): void {
  const liste = p.partition.decor.deco;
  for (let k = 0; k < liste.length; k += 1) {
    const t = liste[k]!;
    const x = t[1] - camXPx;
    const y = t[2] - camYPx;
    // Un tampon culminant à trente-quatre pixels : la marge de champ en couvre
    // largement la hauteur, et un repère hors cadre ne coûte pas un sprite.
    if (x < -MARGE_CHAMP || x > LARGEUR_ECRAN + MARGE_CHAMP) continue;
    if (y < -MARGE_CHAMP || y > HAUTEUR_ECRAN + MARGE_CHAMP) continue;
    const nom = t[0];
    if (nom === 'poteau') {
      emettre(l, FORME.quad, x - 1, y - HAUTEUR_MAT, 2, HAUTEUR_MAT, 0, COULEUR.NUIT);
      emettre(l, FORME.quad, x - 4, y - HAUTEUR_MAT + 4, 8, 2, 0, COULEUR.NUIT);
    } else if (nom === 'barils') {
      for (let n = 0; n < 3; n += 1) {
        const bx = x - 11 + n * 8;
        emettre(l, FORME.quad, bx, y - 9, 7, 9, 0, COULEUR.NUIT);
        // Le cerclage est un trait d'un pixel sur sa forme porteuse : il dit
        // « fût » plutôt que « caisse » pour un quad et sept pixels.
        emettre(l, FORME.quad, bx, y - 6, 7, 1, 0, COULEUR.ARDOISE);
      }
    } else if (nom === 'grillage') {
      emettre(l, FORME.quad, x - 12, y - 20, 24, 20, 0, COULEUR.ARDOISE + NB_COULEURS * 4); // check-reglages: la largeur d'un panneau de grillage en pixels, pas le pas de la grille de tuiles
      emettre(l, FORME.quad, x - 13, y - 22, 2, 22, 0, COULEUR.NUIT);
      emettre(l, FORME.quad, x + 11, y - 22, 2, 22, 0, COULEUR.NUIT);
    } else if (nom === 'antenne') {
      emettre(l, FORME.quad, x, y - HAUTEUR_ANTENNE, 1, HAUTEUR_ANTENNE, 0, COULEUR.NUIT);
      // Les haubans sont le seul endroit du décor qui emploie le champ `angle`.
      // C'est gratuit : le peintre applique déjà une rotation à chaque sprite.
      emettre(l, FORME.quad, x, y - HAUTEUR_ANTENNE, 1, 14, 28, COULEUR.NUIT);
      emettre(l, FORME.quad, x, y - HAUTEUR_ANTENNE, 1, 14, 228, COULEUR.NUIT); // check-reglages: un angle en 1/256 de tour, pas une durée
      emettre(l, FORME.quad, x, y - HAUTEUR_ANTENNE + 8, 1, 14, 40, COULEUR.NUIT);
    } else if (nom === 'panneau') {
      emettre(l, FORME.quad, x - 1, y - 12, 2, 12, 0, COULEUR.NUIT);
      emettre(l, FORME.quad, x - 7, y - 21, 14, 9, 0, COULEUR.ARDOISE);
      emettre(l, FORME.quad, x - 7, y - 21, 14, 1, 0, COULEUR.BASALTE);
    }
  }
}

// ─── Le pantin du joueur ────────────────────────────────────────────────────

/**
 * Le clignotement d'invulnérabilité : quatre images allumé, quatre éteint.
 *
 * L'omission plutôt qu'un alpha à zéro — un sprite transparent coûte le même
 * lot de dessin qu'un sprite visible, et le joueur ne le voit pas davantage.
 */
const PERIODE_CLIGNOTEMENT = 2; // check-reglages: un décalage de bits, pas une durée en images

/**
 * Les cinq entiers que `pose()` attend, tirés de l'état du joueur.
 *
 * La surcouche se **déduit** des deux compteurs de tir plutôt que d'être un
 * champ de plus : c'est ce qui garantit qu'elle ne peut pas mentir sur ce que
 * l'arme vient de faire. Le compteur de recharge descend depuis la cadence ; le
 * temps écoulé depuis le coup en est la différence.
 */
function poseJoueur(p: Partie, j: number, i: number): void {
  const etat = p.c.etat[i]!;
  const tickEtat = lire(p.joueurs, CHAMP.CHRONO_ETAT, j);
  const amorce = lire(p.joueurs, CHAMP.AMORCE_GRENADE, j);
  if (amorce > 0) {
    pose(ANGLES, etat, tickEtat, p.c.visee[i]!, SURCOUCHE.GRENADE, AMORCE_LANCER - amorce);
    return;
  }
  const recharge = lire(p.joueurs, CHAMP.RECHARGE_TIR, j);
  const cadence = etat === ETAT.ACCROUPI ? CADENCE_ACCROUPI : CADENCE_DEBOUT;
  const depuisLeCoup = cadence - recharge;
  if (recharge > 0 && depuisLeCoup < DUREE_TIR) {
    pose(ANGLES, etat, tickEtat, p.c.visee[i]!, SURCOUCHE.TIR, depuisLeCoup);
    return;
  }
  pose(ANGLES, etat, tickEtat, p.c.visee[i]!, SURCOUCHE.AUCUNE, 0);
}

// ─── La construction ────────────────────────────────────────────────────────

/**
 * Remplit `l` avec l'image que la partie donne à voir, et rien d'autre.
 *
 * **Lecture pure.** Pas un mot de la simulation n'est écrit ici : si dessiner
 * changeait l'état, deux clients au même instant divergeraient selon qu'ils ont
 * dessiné ou non, et le rejeu d'une partie enregistrée cesserait de valoir quoi
 * que ce soit.
 */
export function construireListe(p: Partie, l: ListeDessin): void {
  l.nb = 0;
  const c = p.c;
  const camXQ = p.s[SCA.cameraX]!;
  const camYQ = p.s[SCA.cameraY]!;
  const camXPx = cameraXPx(p);
  const camYPx = cameraYPx(p);
  const image = p.s[SCA.numeroImage]!;

  // Un niveau qui ne déclare pas son fond n'est pas un niveau cassé, c'est un
  // niveau en cours d'écriture : il reçoit le fond de repli plutôt qu'un ciel
  // nu, parce qu'un plan de test sans profondeur ment sur ce à quoi le jeu
  // ressemble.
  const f = p.partition.fond ?? FOND_DEFAUT;

  // 0 — le ciel : six bandes, en coordonnées écran, facteur zéro.
  l.debutCouche[COUCHE.ciel] = l.nb;
  ciel(l, image);

  // 1 à 3 — cinq plans dans trois couches. L'ordre d'émission *est* l'ordre de
  //         dessin : la borne ne sert qu'à poser le mode de fusion, rien
  //         n'interdit donc d'en loger deux dans la même couche.
  l.debutCouche[COUCHE.fond3] = l.nb;
  plan(l, f, 0, camXQ, camYQ);
  plan(l, f, 1, camXQ, camYQ);
  l.debutCouche[COUCHE.fond2] = l.nb;
  plan(l, f, 2, camXQ, camYQ);
  l.debutCouche[COUCHE.fond1] = l.nb;
  for (let q = 3; q < NB_PLANS; q += 1) plan(l, f, q, camXQ, camYQ);

  // 4 — le décor : les repères du niveau, puis le terrain par-dessus.
  l.debutCouche[COUCHE.decor] = l.nb;
  tampons(l, p, camXPx, camYPx);
  decor(l, p.decor, camXPx, camYPx);

  // 5 — les ramassables.
  l.debutCouche[COUCHE.ramassables] = l.nb;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (c.genre[i] !== GENRE.RAMASSABLE) continue;
    boite(l, FORME.quad, c.anim[i]!, HURT, c.x[i]!, c.y[i]!, 1, camXQ, camYQ, COULEUR.JAUNE);
  }

  // 6 — les ennemis.
  l.debutCouche[COUCHE.ennemis] = l.nb;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (c.genre[i] !== GENRE.ENNEMI) continue;
    const xE = (c.x[i]! - camXQ) >> SUB;
    const yE = (c.y[i]! - camYQ) >> SUB;
    if (!dansLeChamp(xE, yE)) continue;
    const a = archetypeDe(p, i);
    poseNommee(ANGLES, poseEnnemi(a, c.etat[i]!, image - c.etatDepuis[i]!));
    const sq = a === ARCHETYPE.FANTASSIN ? SQUELETTE_FANTASSIN : SQUELETTE_GUETTEUR;
    // Le troisième pied du retour de coup. La secousse dit « quelque chose s'est
    // passé », le hitstop dit « maintenant », et seul le blanc dit **sur qui** :
    // sans lui, les deux premières balles d'un guetteur qui en demande trois ne
    // désignent personne.
    pantin(
      l, sq, ANGLES, c.x[i]!, c.y[i]!, c.regard[i]! < 0 ? -1 : 1, camXQ, camYQ,
      enFlash(p, i),
    );
  }

  // 7 — les projectiles alliés, sous le joueur : ils sortent de lui.
  l.debutCouche[COUCHE.projectilesAllies] = l.nb;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    const g = c.genre[i]!;
    if (g === GENRE.TIR_JOUEUR) {
      boite(
        l, FORME.disque, c.anim[i]!, HIT, c.x[i]!, c.y[i]!,
        c.regard[i]! < 0 ? -1 : 1, camXQ, camYQ, COULEUR.OS,
      );
    } else if (g === GENRE.GRENADE) {
      pastille(l, c.x[i]!, c.y[i]!, camXQ, camYQ, TAILLE_GRENADE, COULEUR.OS);
    }
  }

  // 8 — le joueur.
  l.debutCouche[COUCHE.joueur] = l.nb;
  for (let j = 0; j < p.nbJoueurs; j += 1) {
    const i = entiteDe(p.joueurs, j);
    if (c.genre[i] !== GENRE.JOUEUR) continue;
    // Le clignotement de réapparition : quatre allumé, quatre éteint. **Le
    // flash passe devant.** Les deux durent exactement quatre images, et
    // `invulnJusqua` couvre toute la séquence de mort : laisser le clignotement
    // gagner, c'est une mort sur deux — celles qui tombent dans la demi-période
    // éteinte — sans le moindre signal sur le personnage. Le clignotement dit
    // « intouchable », le flash dit « je viens d'être touché » ; pendant ces
    // quatre images-là, c'est le second qui a quelque chose à annoncer.
    const flash = joueurEnFlash(p, i);
    if (
      !flash &&
      image < c.invulnJusqua[i]! &&
      ((image >> PERIODE_CLIGNOTEMENT) & 1) !== 0
    ) {
      continue;
    }
    const xE = (c.x[i]! - camXQ) >> SUB;
    const yE = (c.y[i]! - camYQ) >> SUB;
    if (!dansLeChamp(xE, yE)) continue;
    poseJoueur(p, j, i);
    const dir = lire(p.joueurs, CHAMP.SENS, j) < 0 ? -1 : 1;
    pantin(l, SQUELETTE_HEROS, ANGLES, c.x[i]!, c.y[i]!, dir, camXQ, camYQ, flash);
  }

  // 9 — les projectiles ennemis, **au-dessus de tout ce qui vit**. Dans un jeu
  //     où l'on meurt en un coup, ne pas voir ce qui vous tue est le seul
  //     défaut de lisibilité impardonnable.
  l.debutCouche[COUCHE.projectilesEnnemis] = l.nb;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (c.genre[i] !== GENRE.TIR_ENNEMI) continue;
    boite(
      l, FORME.disque, c.anim[i]!, HIT, c.x[i]!, c.y[i]!,
      c.regard[i]! < 0 ? -1 : 1, camXQ, camYQ, COULEUR.ROSE,
    );
  }

  // 10 — les effets. Le peintre y pose son mode de fusion additif.
  l.debutCouche[COUCHE.effets] = l.nb;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    const g = c.genre[i]!;
    if (g === GENRE.SOUFFLE) {
      // Geste 2 — l'anneau de chaleur. Le souffle émettait sa boîte de
      // collision : soixante-quatre pixels d'orange qui apparaissent et
      // disparaissent d'un bloc, ce que le rapport a vu comme « une pastille ».
      // Il pousse maintenant en huit images, puis s'éteint en vingt.
      //
      // L'âge se lit à la minuterie, qui décroît : rien n'est stocké en plus
      // dans l'entité, et le rendu reste une lecture pure.
      const age = VIE_SOUFFLE - c.minuterie[i]!;
      const pousse = age < PHASE_CROISSANCE_SOUFFLE;
      const rayon = pousse
        ? plancherDiv(RAYON_SOUFFLE_ECRAN * (age + 1), PHASE_CROISSANCE_SOUFFLE)
        : RAYON_SOUFFLE_ECRAN;
      // Le halo s'éteint sur ce qu'il lui reste à vivre : plein à la sortie de
      // la croissance, presque rien à la dernière image. Il ne tombe jamais à
      // zéro — une commande invisible est une commande à ne pas émettre, et
      // c'est la minuterie qui décide de la fin, pas l'arrondi.
      const alpha = pousse
        ? OPAQUE
        : plancherDiv(OPAQUE * c.minuterie[i]!, PHASE_HALO_SOUFFLE);
      disque(
        l, c.x[i]!, c.y[i]!, camXQ, camYQ, rayon,
        pousse ? COULEUR.JAUNE : COULEUR.ORANGE, alpha,
      );
    } else if (g === GENRE.DEBRIS) {
      pastille(l, c.x[i]!, c.y[i]!, camXQ, camYQ, TAILLE_DEBRIS, COULEUR.BRUME);
    }
  }

  // 11 — l'interface. Elle est en coordonnées écran : ni caméra, ni secousse.
  l.debutCouche[COUCHE.interface] = l.nb;
  interfaceJoueur(l, p);
}

/**
 * Les vies, les grenades, et où l'on en est du couloir.
 *
 * Le prototype n'a ni score, ni barre de vie — on meurt en un coup. Ce qu'il
 * reste à afficher tient en trois carrés d'os, dix témoins jaunes, et une
 * barre au bas de l'écran ; l'audit avait trouvé les trois carrés seuls
 * (« HUD indigent », P1). Le nom du niveau reste sur la carte : il vit dans
 * le catalogue, pas dans la partition, et `dessin.ts` n'a pas à le connaître.
 */
const COTE_VIE = 4; // check-reglages: le côté d'un témoin de vie en pixels d'écran
const PAS_VIE = 6; // check-reglages: l'écart entre deux témoins de vie en pixels d'écran
const MARGE_INTERFACE = 4; // check-reglages: la marge de l'interface en pixels d'écran
const COTE_GRENADE = 3; // check-reglages: le côté d'un témoin de grenade en pixels d'écran
const PAS_GRENADE = 5; // check-reglages: l'écart entre deux témoins de grenade en pixels d'écran
/** Sous la ligne des vies du même joueur. */
const Y_GRENADES = MARGE_INTERFACE + PAS_VIE + 3;
/** Une ligne de vies et une de grenades par joueur. */
const PAS_JOUEUR = 2 * PAS_VIE + 3;
const HAUTEUR_BARRE = 2; // check-reglages: l'épaisseur de la barre de progression en pixels d'écran
const LARGEUR_BARRE = LARGEUR_ECRAN - 2 * MARGE_INTERFACE;

function interfaceJoueur(l: ListeDessin, p: Partie): void {
  for (let j = 0; j < p.nbJoueurs; j += 1) {
    const vies = lire(p.joueurs, CHAMP.VIES, j);
    const ligne = MARGE_INTERFACE + j * PAS_JOUEUR;
    for (let k = 0; k < vies; k += 1) {
      emettre(
        l, FORME.quad,
        MARGE_INTERFACE + k * PAS_VIE, ligne,
        COTE_VIE, COTE_VIE, 0, COULEUR.OS,
      );
    }

    const grenades = lire(p.joueurs, CHAMP.GRENADES, j);
    for (let k = 0; k < grenades; k += 1) {
      emettre(
        l, FORME.quad,
        MARGE_INTERFACE + k * PAS_GRENADE, Y_GRENADES + j * PAS_JOUEUR,
        COTE_GRENADE, COTE_GRENADE, 0, COULEUR.JAUNE,
      );
    }
  }

  // La progression : le fond, puis une barre pleine proportionnelle à la
  // caméra dans la largeur totale du couloir. En coordonnées écran, comme le
  // reste de l'interface — elle ne bouge pas avec la caméra, elle *dit* où
  // est la caméra. Une division entière par image : c'est de l'affichage,
  // pas de l'état, et `check-transcendantes` n'y voit rien.
  const largeurCouloir = p.partition.decor.largeurPx;
  const yBarre = HAUTEUR_ECRAN - MARGE_INTERFACE - HAUTEUR_BARRE;
  emettre(l, FORME.quad, MARGE_INTERFACE, yBarre, LARGEUR_BARRE, HAUTEUR_BARRE, 0, COULEUR.ARDOISE);
  let pleine = 1;
  if (largeurCouloir > 0) {
    const avance = Math.min(largeurCouloir, cameraXPx(p) + LARGEUR_ECRAN);
    pleine = Math.max(1, Math.floor((LARGEUR_BARRE * avance) / largeurCouloir));
  }
  emettre(l, FORME.quad, MARGE_INTERFACE, yBarre, pleine, HAUTEUR_BARRE, 0, COULEUR.JAUNE);
}
