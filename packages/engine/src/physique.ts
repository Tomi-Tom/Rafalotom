/**
 * Le déplacement contre le décor : X puis Y, un pixel à la fois.
 *
 * Le mode d'échec que cette séparation élimine s'appelle le **blocage d'angle**.
 * En résolvant une diagonale d'un seul coup, on constate un chevauchement puis
 * il faut *décider* sur quel axe repousser — et la règle classique, celle de la
 * plus petite pénétration, est juste en géométrie et fausse en jeu : le long
 * d'un sol de tuiles jointives, la pénétration verticale est la plus petite,
 * jusqu'à ce qu'un coin de tuile entre dans le calcul et éjecte le personnage
 * horizontalement. Il s'accroche alors aux joints d'un sol pourtant plat. En
 * séparant les axes, la question ne se pose jamais : quand on résout X, la
 * réponse est horizontale par construction. Il n'y a rien à décider, donc rien
 * à décider mal — et le glissement le long du mur vient gratuitement.
 *
 * **X d'abord et non Y d'abord**, alors que sans pentes l'ordre est indifférent
 * au comportement observable : c'est celui qu'exigerait l'ajout de pentes, où
 * la correction de hauteur et la gravité doivent être la même passe. On prend
 * l'ordre qui survit à l'extension plutôt que celui qui se lit mieux.
 *
 * **Le sous-pas d'un pixel est un balayage continu déguisé** : il ne peut pas
 * tunneliser, il donne le point d'impact exact, et il coûte 0,0014 ms par image
 * pour deux cents projectiles. Les plafonds de vitesse ci-dessous n'existent
 * donc pas pour empêcher la traversée — ils majorent le nombre d'itérations et
 * gardent le point d'impact lisible.
 */

import type { Fixe } from './contrat.js';
import { NB_ENTITES } from './contrat.js';
import {
  auSol,
  DECALAGE_TUILE,
  drapeauTuile,
  IGNORE_TRAVERSABLE,
  positionLibre,
  TUILE_DRAPEAU,
  type Decor,
} from './decor.js';
import { DRAPEAU, GENRE, SCA, type Monde } from './entites.js';
import { borner } from './fixe.js';
import {
  SUB,
  UN,
  V_CHUTE_MAX,
  V_MAX_PROJECTILE_ALLIE,
  V_MAX_PROJECTILE_ENNEMI,
} from './reglages.js';

/**
 * Dix pixels par image en horizontal.
 *
 * Ce n'est pas un réglage de jeu — le domaine du personnage se limite bien plus
 * bas de lui-même — mais la borne du nombre de tours de la boucle de sous-pas.
 * Elle vit ici parce qu'elle décrit cette boucle, et non le ressenti.
 */
export const V_X_MAX = 10 * UN;

/** Symétrique du plafond de chute : même raison, même valeur, même boucle. */
export const V_MONTEE_MAX = V_CHUTE_MAX;

/**
 * L'état d'un projectile qui a rencontré le décor.
 *
 * Un entier et jamais un pointeur de fonction : c'est ce qui permet à l'état
 * d'entrer dans l'instantané et dans l'empreinte.
 */
export const ETAT_IMPACT_DECOR = 1;

/**
 * `borner` parle en Q24.8 marqué ; les canaux sont des entiers nus.
 *
 * Le marquage n'existe qu'à la compilation. Le traduire ici une fois évite de
 * saupoudrer les assertions sur chaque plafond, où elles finiraient par cacher
 * un vrai mélange d'unités.
 */
const brider = (q: number, bas: number, haut: number): number =>
  borner(q as Fixe, bas as Fixe, haut as Fixe);

/**
 * Un acteur : gravité subie, résolution X puis Y, appui testé.
 *
 * L'appui se **teste** en fin de passe, il ne se déduit pas du blocage. Un
 * acteur posé depuis dix images a une vitesse verticale nulle : il ne bloque
 * rien, et s'il fallait qu'il bloque pour être au sol, il perdrait son appui
 * l'image suivant son atterrissage.
 */
export function deplacerActeur(m: Monde, d: Decor, i: number): void {
  const c = m.c;
  const l = c.bodyL[i]!;
  const h = c.bodyH[i]!;
  const descenteVolontaire = m.s[SCA.numeroImage]! < c.traverseeJusqua[i]!;

  // ─── L'axe X ──────────────────────────────────────────────────────────────
  const vx = brider(c.vx[i]!, -V_X_MAX, V_X_MAX);
  c.vx[i] = vx;

  const xVise = (c.x[i]! + vx) | 0;
  let px = c.x[i]! >> SUB;
  const pxVise = xVise >> SUB;
  const py = c.y[i]! >> SUB;
  const pas = pxVise > px ? 1 : pxVise < px ? -1 : 0;

  // Sur l'axe X une plateforme traversable n'est **jamais** un obstacle : elle
  // ne bloque que par le haut, et « le haut » n'a pas de sens en horizontal.
  let bloque = false;
  while (px !== pxVise) {
    if (!positionLibre(d, px + pas, py, l, h, IGNORE_TRAVERSABLE)) {
      bloque = true;
      break;
    }
    px += pas;
  }

  // On jette la fraction en se collant au mur. La conserver ré-accumulerait un
  // reste sous-pixel qui ferait franchir la limite une image sur deux : l'acteur
  // vibrerait contre le mur au lieu de s'y appuyer.
  c.x[i] = bloque ? px << SUB : xVise;
  c.drapeaux[i] = c.drapeaux[i]! & ~(DRAPEAU.MUR_GAUCHE | DRAPEAU.MUR_DROITE);
  if (bloque) {
    c.vx[i] = 0;
    c.drapeaux[i] = c.drapeaux[i]! | (pas > 0 ? DRAPEAU.MUR_DROITE : DRAPEAU.MUR_GAUCHE);
  }

  // ─── L'axe Y ──────────────────────────────────────────────────────────────
  const vy = brider(c.vy[i]!, -V_MONTEE_MAX, V_CHUTE_MAX);
  c.vy[i] = vy;

  // La ligne des pieds **avant** la passe. C'est une variable locale et pas un
  // canal : la règle des traversables est positionnelle, donc la valeur ne
  // survit pas à l'image, et un champ d'état ne servirait qu'à désynchroniser.
  const basAvant = descenteVolontaire ? IGNORE_TRAVERSABLE : c.y[i]! >> SUB;

  const yVise = (c.y[i]! + vy) | 0;
  let pyCourant = c.y[i]! >> SUB;
  const pyVise = yVise >> SUB;
  // X est déjà résolu : on balaie depuis la colonne d'arrivée, pas l'ancienne.
  const pxFinal = c.x[i]! >> SUB;
  const pasY = pyVise > pyCourant ? 1 : pyVise < pyCourant ? -1 : 0;

  let bloqueY = false;
  while (pyCourant !== pyVise) {
    if (!positionLibre(d, pxFinal, pyCourant + pasY, l, h, basAvant)) {
      bloqueY = true;
      break;
    }
    pyCourant += pasY;
  }

  c.y[i] = bloqueY ? pyCourant << SUB : yVise;
  c.drapeaux[i] = c.drapeaux[i]! & ~DRAPEAU.PLAFOND;
  if (bloqueY) {
    c.vy[i] = 0;
    if (pasY < 0) c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.PLAFOND;
  }

  if (auSol(d, c.x[i]! >> SUB, c.y[i]! >> SUB, l, h)) {
    c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.AU_SOL;
  } else {
    c.drapeaux[i] = c.drapeaux[i]! & ~DRAPEAU.AU_SOL;
  }
}

/**
 * Un projectile : une marche de Bresenham entière, sans division.
 *
 * Un projectile n'est pas un acteur — c'est un point qui ne glisse pas et qui
 * meurt au contact. Lui faire X entièrement puis Y entièrement lui donnerait un
 * chemin en L, donc un point d'impact faux en diagonale : il exploserait contre
 * une tuile que sa trajectoire ne traverse pas. On entrelace donc les deux axes.
 *
 * Réserve assumée : un pas diagonal peut couper le coin entre deux tuiles
 * solides diagonalement adjacentes, ce qu'un balayage strict refuserait. Le
 * décor du prototype ne contient aucune configuration de ce type, et un test
 * fige le comportement pour que le jour où il en contiendra une, le changement
 * soit délibéré.
 */
export function deplacerProjectile(m: Monde, d: Decor, i: number, vMax: number): void {
  const c = m.c;
  // On réécrit la vitesse plafonnée : une valeur stockée qui ment sur le
  // déplacement réellement effectué se paie en visée et en prédiction d'IA.
  const vx = brider(c.vx[i]!, -vMax, vMax);
  const vy = brider(c.vy[i]!, -vMax, vMax);
  c.vx[i] = vx;
  c.vy[i] = vy;

  const xArrivee = (c.x[i]! + vx) | 0;
  const yArrivee = (c.y[i]! + vy) | 0;

  let px = c.x[i]! >> SUB;
  let py = c.y[i]! >> SUB;
  const pxArrivee = xArrivee >> SUB;
  const pyArrivee = yArrivee >> SUB;

  let dx = pxArrivee - px;
  let dy = pyArrivee - py;
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  dx = dx < 0 ? -dx : dx;
  dy = dy < 0 ? -dy : dy;

  let ecart = dx - dy;
  while (px !== pxArrivee || py !== pyArrivee) {
    const double = ecart << 1;
    if (double > -dy) {
      ecart -= dy;
      px += sx;
    }
    if (double < dx) {
      ecart += dx;
      py += sy;
    }
    const f = drapeauTuile(d, px >> DECALAGE_TUILE, py >> DECALAGE_TUILE);
    if ((f & TUILE_DRAPEAU.SOLIDE) !== 0) {
      // On recule d'un pixel : l'explosion se dessine **devant** le mur. Une
      // gerbe centrée dans la pierre est le genre de détail qu'on ne sait plus
      // expliquer trois semaines plus tard.
      c.x[i] = (px - sx) << SUB;
      c.y[i] = (py - sy) << SUB;
      c.vx[i] = 0;
      c.vy[i] = 0;
      c.etat[i] = ETAT_IMPACT_DECOR;
      return;
    }
  }

  // Fraction conservée : c'est ce qui empêche une balle en diagonale de dériver
  // d'un pixel toutes les quelques images.
  c.x[i] = xArrivee;
  c.y[i] = yArrivee;
}

/**
 * Les 256 emplacements, dans l'ordre d'index, toujours.
 *
 * Jamais une liste dense : 256 lectures d'entier coûtent moins que le maintien
 * d'une liste, et surtout cela supprime par construction toute dépendance de
 * l'ordre de simulation à l'ordre d'allocation. Deux parties qui ont créé les
 * mêmes entités dans un ordre différent se simulent identiquement.
 *
 * Une entité gelée reste dans le monde et dans l'empreinte : le hitstop est un
 * compteur *dans* la simulation, jamais un pas sauté.
 */
export function deplacerTout(m: Monde, d: Decor): void {
  const c = m.c;
  const image = m.s[SCA.numeroImage]!;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    const genre = c.genre[i]!;
    if (genre === GENRE.LIBRE) continue;
    if (image < c.gelJusqua[i]!) continue;

    const drapeaux = c.drapeaux[i]!;
    if ((drapeaux & DRAPEAU.IGNORE_DECOR) !== 0) {
      // Souffle d'explosion, ramassable flottant : rien à traverser, donc aucun
      // sous-pas à majorer, donc aucun plafond à imposer.
      c.x[i] = (c.x[i]! + c.vx[i]!) | 0;
      c.y[i] = (c.y[i]! + c.vy[i]!) | 0;
      continue;
    }
    if ((drapeaux & DRAPEAU.ACTEUR) !== 0) {
      deplacerActeur(m, d, i);
      continue;
    }
    // Le plafond se choisit sur le **genre** et non sur un plafond global : la
    // hurtbox du joueur, volontairement avare, divise par deux la vitesse
    // admissible des balles ennemies. Un seul plafond à 16 px/image les
    // laisserait le traverser — l'invariant par couple est testé dans `combat`.
    deplacerProjectile(
      m,
      d,
      i,
      genre === GENRE.TIR_ENNEMI ? V_MAX_PROJECTILE_ENNEMI : V_MAX_PROJECTILE_ALLIE,
    );
  }
}
