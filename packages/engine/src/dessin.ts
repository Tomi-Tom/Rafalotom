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
 * ─── CE QUE CE FICHIER N'ÉMET PAS, ET POURQUOI ──────────────────────────────
 *
 * **Les trois plans de parallaxe.** L'arrondi de la caméra appartient au rendu,
 * qui le fait **par plan séparément** : un plan à demi-vitesse d'une caméra déjà
 * arrondie à l'entier avance d'un demi-pixel arrondi, c'est-à-dire de zéro ou de
 * un selon la parité, et le fond se met à vibrer sur place. Le moteur ne peut
 * pas arrondir une fois pour quatre vitesses différentes ; il donne donc la
 * caméra en Q24.8 (`camera.ts`) et laisse les fonds au client. Leurs trois
 * couches sortent vides, bornes comprises.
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
import { CHAMP, ETAT, entiteDe, lire } from './joueur.js';
import { COULEUR } from './palette.js';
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
import { AMORCE_LANCER } from './tir.js';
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
 */
function pantin(
  l: ListeDessin,
  sq: Squelette,
  angles: Int32Array,
  xQ: number,
  yQ: number,
  dir: number,
  camXQ: number,
  camYQ: number,
): void {
  cinematique(sq, angles, POINTS);
  const px = (p: number): number => POINTS[p * 2]!;
  const py = (p: number): number => POINTS[p * 2 + 1]!;

  const membre = sq.couleurMembre;
  const corps = sq.couleurCorps;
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
  seg(px(PT.TETE), py(PT.TETE), 0, sq.teteR, SEG.VISIERE, sq.couleurAccent);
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

// ─── Le décor ───────────────────────────────────────────────────────────────

/**
 * Le décor visible, **par suites de tuiles** et non tuile par tuile.
 *
 * Vingt colonnes de sol plein font vingt sprites par ligne si l'on émet
 * naïvement ; fusionnées, elles en font un. C'est le seul endroit où la fusion
 * puisse se faire sans que le rendu ait à décider quoi que ce soit — lui n'a
 * que la liste, il ne sait plus qu'il s'agissait de tuiles.
 */
function decor(l: ListeDessin, d: Decor, camXPx: number, camYPx: number): void {
  const tx0 = camXPx >> DECALAGE_TUILE;
  const tx1 = (camXPx + LARGEUR_ECRAN) >> DECALAGE_TUILE;
  const ty0 = camYPx >> DECALAGE_TUILE;
  const ty1 = (camYPx + HAUTEUR_ECRAN) >> DECALAGE_TUILE;

  for (let ty = ty0; ty <= ty1; ty += 1) {
    if (ty < 0 || ty >= d.hauteurTuiles) continue;
    let debut = -1;
    let teinte = 0;
    for (let tx = tx0; tx <= tx1 + 1; tx += 1) {
      const dans = tx >= 0 && tx <= tx1 && tx < d.largeurTuiles;
      const f = dans ? drapeauTuile(d, tx, ty) : 0;
      const c =
        (f & TUILE_DRAPEAU.SOLIDE) !== 0
          ? COULEUR.BASALTE
          : (f & TUILE_DRAPEAU.TRAVERSABLE) !== 0
            ? COULEUR.ARDOISE
            : 0;
      if (c !== 0 && debut < 0) {
        debut = tx;
        teinte = c;
      } else if (c === teinte && debut >= 0) {
        continue;
      } else if (debut >= 0) {
        emettre(
          l, FORME.quad,
          (debut << DECALAGE_TUILE) - camXPx, (ty << DECALAGE_TUILE) - camYPx,
          (tx - debut) * TUILE, TUILE, 0, teinte,
        );
        debut = c !== 0 ? tx : -1;
        teinte = c;
      }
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

  // 0 — le ciel. Un aplat, et la seule commande qui ne bouge jamais.
  l.debutCouche[COUCHE.ciel] = l.nb;
  emettre(l, FORME.quad, 0, 0, LARGEUR_ECRAN, HAUTEUR_ECRAN, 0, COULEUR.NUIT);

  // 1 à 3 — les plans de parallaxe : vides, par décision. Voir l'en-tête.
  l.debutCouche[COUCHE.fond3] = l.nb;
  l.debutCouche[COUCHE.fond2] = l.nb;
  l.debutCouche[COUCHE.fond1] = l.nb;

  // 4 — le décor.
  l.debutCouche[COUCHE.decor] = l.nb;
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
    pantin(l, sq, ANGLES, c.x[i]!, c.y[i]!, c.regard[i]! < 0 ? -1 : 1, camXQ, camYQ);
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
    // Le clignotement de réapparition : quatre allumé, quatre éteint.
    if (image < c.invulnJusqua[i]! && ((image >> PERIODE_CLIGNOTEMENT) & 1) !== 0) continue;
    const xE = (c.x[i]! - camXQ) >> SUB;
    const yE = (c.y[i]! - camYQ) >> SUB;
    if (!dansLeChamp(xE, yE)) continue;
    poseJoueur(p, j, i);
    const dir = lire(p.joueurs, CHAMP.SENS, j) < 0 ? -1 : 1;
    pantin(l, SQUELETTE_HEROS, ANGLES, c.x[i]!, c.y[i]!, dir, camXQ, camYQ);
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
      boite(l, FORME.disque, c.anim[i]!, HIT, c.x[i]!, c.y[i]!, 1, camXQ, camYQ, COULEUR.ORANGE);
    } else if (g === GENRE.DEBRIS) {
      pastille(l, c.x[i]!, c.y[i]!, camXQ, camYQ, TAILLE_DEBRIS, COULEUR.BRUME);
    }
  }

  // 11 — l'interface. Elle est en coordonnées écran : ni caméra, ni secousse.
  l.debutCouche[COUCHE.interface] = l.nb;
  interfaceJoueur(l, p);
}

/**
 * Les vies restantes, et rien d'autre.
 *
 * Le prototype n'a ni score, ni barre de vie — on meurt en un coup. Ce qu'il
 * reste à afficher tient donc en trois carrés, et les inventer plus riches
 * serait décider d'un jeu que personne n'a spécifié.
 */
const COTE_VIE = 4; // check-reglages: le côté d'un témoin de vie en pixels d'écran
const PAS_VIE = 6; // check-reglages: l'écart entre deux témoins de vie en pixels d'écran
const MARGE_INTERFACE = 4; // check-reglages: la marge de l'interface en pixels d'écran

function interfaceJoueur(l: ListeDessin, p: Partie): void {
  for (let j = 0; j < p.nbJoueurs; j += 1) {
    const vies = lire(p.joueurs, CHAMP.VIES, j);
    const ligne = MARGE_INTERFACE + j * PAS_VIE;
    for (let k = 0; k < vies; k += 1) {
      emettre(
        l, FORME.quad,
        MARGE_INTERFACE + k * PAS_VIE, ligne,
        COTE_VIE, COTE_VIE, 0, COULEUR.OS,
      );
    }
  }
}
