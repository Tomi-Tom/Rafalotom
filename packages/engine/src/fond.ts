/**
 * Le fond : cinq plans de parallaxe, six bandes de ciel, et **seize entiers par
 * niveau**.
 *
 * ─── POURQUOI C'EST DANS `engine` ET NON DANS LE CLIENT ─────────────────────
 *
 * `dessin.ts` renvoyait les fonds au client au motif que « l'arrondi de la
 * caméra appartient au rendu ». L'argument tombe pour trois raisons, dans
 * l'ordre de poids :
 *
 * 1. `camera.ts` publie déjà `camX` **en Q24.8, avant arrondi**. Le plancher par
 *    plan est `(camXQ * FACTEUR_X[p]) >> 16` : trois caractères. Le moteur a
 *    donc tout ce qu'il faut pour arrondir plan par plan lui-même, ce qui est
 *    exactement la chose que le client était censé faire à sa place.
 * 2. Le descripteur de fond est une propriété du **niveau**, et le niveau vit
 *    dans `partition.ts`. Le mettre dans le client obligerait à republier la
 *    graine et les densités par une porte que personne ne teste.
 * 3. `palette.ts` et `silhouette.ts` sont déjà ici. **L'art est côté moteur**
 *    dans ce dépôt, parce que c'est le seul côté qui se teste en Node.
 *
 * Le descripteur est **immuable pendant la partie**, donc hors instantané et
 * hors empreinte — le même argument que `decor.ts` fait pour ses tuiles.
 *
 * ─── LA RÈGLE QUI, OMISE, FAIT SCINTILLER LE FOND ───────────────────────────
 *
 * **Chaque plan plancher-arrondit son propre produit.** Dériver le plan 2 du
 * plan 1 déjà arrondi propage l'erreur : les plans se mettent à battre les uns
 * contre les autres, d'un pixel, à des rythmes différents. Et c'est `>> 16`,
 * jamais `Math.trunc(x / 65536)` — le décalage arithmétique est un plancher même
 * sur les négatifs, là où `trunc` arrondit vers zéro et fait sauter tout le fond
 * d'un pixel au passage de `x = 0`.
 *
 * ─── LA HAUTEUR EST UNE FONCTION, PAS UN FLUX ───────────────────────────────
 *
 * Une table de seize colonnes se répète vingt et une fois sur le couloir, et
 * c'est le plan le plus rapide — donc le plus lisible — qui se répète le plus.
 * Un générateur pseudo-aléatoire à état, lui, donnerait une hauteur dépendant de
 * l'ordre de visite des colonnes : le fond changerait selon qu'on arrive par la
 * gauche ou par la droite, et consommer le PRNG de la simulation depuis
 * `construireListe` — qui est une **lecture pure** — casserait le rejeu.
 *
 * Le hachage n'a pas d'état, est indexé par la colonne **absolue**, et
 * `construireListe` reste pure.
 */

import { COULEUR, NB_COULEURS } from './palette.js';
import { HAUTEUR_ECRAN, SUB, UN } from './reglages.js';

/** Cinq plans. Voir `FACTEUR_X` pour la raison du cinquième. */
export const NB_PLANS = 5;

/**
 * Les facteurs horizontaux, en Q0.8 — `UN` vaut 1,00.
 *
 * 1/16, 1/8, 1/4, 1/2, 3/4. Le rapport entre plans voisins vaut deux partout
 * **sauf** entre le plan le plus proche et le sol, où le cinquième plan à 3/4
 * divise le dernier saut par 1,5. C'est là que l'œil est le plus sensible,
 * parce que c'est là qu'il a une référence fixe à comparer : le sol. Cinq quads
 * de plus, et c'est la différence entre « il y a un fond » et « il y a de la
 * profondeur ».
 *
 * Écrits en fractions de `UN` plutôt qu'en littéraux : un facteur Q0.8 *est*
 * une fraction de l'unité, et l'écrire ainsi rend impossible de changer `SUB`
 * sans changer les facteurs.
 */
export const FACTEUR_X: Int32Array = Int32Array.of(
  UN >> 4, UN >> 3, UN >> 2, UN >> 1, (UN >> 1) + (UN >> 2),
);

/**
 * Le facteur vertical vaut la moitié de l'horizontal.
 *
 * Un facteur nul — « le couloir est plat » — est faux : `couloir.json` fait
 * descendre le sol de 144 à 96 entre x = 3 600 et x = 4 500. Un fond cloué à
 * l'écran glisserait de cinquante pixels contre le terrain en une seconde et
 * demie, ce qui se lit comme un décor qui tombe. Amortir en plus d'un facteur
 * 0,2 amortirait deux fois : la caméra a déjà une fenêtre verticale de 108 px et
 * ne suit pas les sauts.
 */
export const FACTEUR_Y: Int32Array = Int32Array.of(
  FACTEUR_X[0]! >> 1, FACTEUR_X[1]! >> 1, FACTEUR_X[2]! >> 1,
  FACTEUR_X[3]! >> 1, FACTEUR_X[4]! >> 1,
);

/**
 * Le pas entre deux colonnes d'un plan, en pixels de plan.
 *
 * C'est lui, avec la plage de hauteur et la densité, qui donne sa **forme** à un
 * plan. Il n'y a aucun code de dessin par plan : cinq plans qui partageraient le
 * même triplet liraient comme un seul plan flou, et c'est tout ce que le triplet
 * a à empêcher.
 */
export const PERIODE: Int32Array = Int32Array.of(64, 40, 24, 16, 12); // check-reglages: des pas de motif de parallaxe en pixels, ni la tuile ni la hauteur du personnage

/**
 * La largeur d'un quad, en pixels de plan.
 *
 * Le plan 1 est **contigu** — sa largeur est sa période — parce que c'est une
 * crête : une ligne d'horizon percée de trous ne se lit pas comme un relief.
 * Les quatre autres sont des objets posés dessus : mâts étroits, dalles larges
 * et basses, haubans d'un cheveu, balises de deux pixels.
 */
export const LARGEUR: Int32Array = Int32Array.of(64, 6, 16, 2, 2); // check-reglages: des largeurs de motif de parallaxe en pixels, pas le pas de la grille de tuiles

/**
 * L'ordonnée de la ligne de pose de chaque plan, caméra à zéro.
 *
 * **Corrigées vers le haut par rapport à la spécification** (128/134/142/150/158),
 * et ce n'est pas un goût — c'est une mesure prise à l'écran.
 *
 * Le couloir déclare 180 px de haut, mais `construireDecor` arrondit à douze
 * rangées de tuiles, soit **192** : la caméra descend donc jusqu'à `y = 12`, et
 * la ligne de sol déclarée à 144 se peint à **132**. En dessous, `construireDecor`
 * remplit la roche jusqu'au bas de la carte. Une base à 142, à plus forte raison
 * à 158, met le plan **derrière la pierre**, où il n'est jamais vu : on paierait
 * quatorze quads par image pour rien, et on perdrait les deux plans les plus
 * rapides — ceux qui portent toute la sensation de vitesse.
 *
 * Les cinq lignes restent strictement croissantes : la perspective est intacte,
 * elle est seulement comprimée dans les trente pixels réellement visibles au-
 * dessus du sol. Là où le terrain monte — le plateau à 128, la descente à 96 —
 * les plans proches passent derrière lui, et c'est le comportement juste : on
 * est sur une hauteur, le fond proche est en contrebas.
 */
export const BASE_Y: Int32Array = Int32Array.of(104, 112, 120, 126, 130); // check-reglages: des lignes d'horizon de parallaxe en pixels d'écran, pas les ancres de caméra

/**
 * La couleur de chaque plan, indice de palette **palier compris**.
 *
 * `couleur % 12` choisit la teinte, `couleur / 12` le palier d'ombre. Les
 * paliers sont réservés au décor — aucune entité n'est jamais émise à un palier
 * différent de zéro — et c'est ce qui rend l'écart entité/décor indestructible :
 * assombrir ne peut que l'augmenter.
 *
 * La luma décroît strictement avec la proximité : 37,3 / 26,2 / 17,2 / 10,2 /
 * 9,1, puis le corps de tuile à 7,8. C'est la perspective aérienne, et un test
 * la vérifie plutôt que l'œil.
 */
export const COULEUR_PLAN: Int32Array = Int32Array.of(
  COULEUR.BRUME,
  COULEUR.BASALTE,
  COULEUR.ARDOISE,
  COULEUR.NUIT,
  COULEUR.NUIT + NB_COULEURS * 2,
);

/**
 * Le seul plan qui se prolonge jusqu'au bas de l'écran.
 *
 * Le plan 1 n'est pas un objet, c'est la masse de terre lointaine : sa crête
 * porte une silhouette, et sous la crête il y a de la terre, pas du ciel. Les
 * quatre autres sont posés **dessus** — leurs lignes de pose, de 120 à 142,
 * tombent toutes dans la zone que le plan 1 remplit. Sans ce prolongement, les
 * mâts et les balises flotteraient dans le vide.
 */
export const PLAN_MASSE = 0;

// ─── Le ciel ────────────────────────────────────────────────────────────────

/** Six bandes : c'est le seul gradient du cadre, et il coûte six quads. */
export const NB_BANDES_CIEL = 6;

/** Trente pixels par bande. Six bandes couvrent exactement les cent quatre-vingts. */
export const HAUTEUR_BANDE = HAUTEUR_ECRAN / NB_BANDES_CIEL;

/**
 * Du zénith à l'horizon, monotone croissant en luma : 9,1 → 35,4.
 *
 * La lumière s'accumule en bas, comme dans un ciel réel. Un aplat plein écran
 * était le seul endroit du jeu où cinquante-sept mille six cents pixels
 * portaient la même valeur ; six lignes de table le remplacent. Tout reste sous
 * 37,3, donc l'invariant de bande du décor tient.
 */
export const CIEL: Int32Array = Int32Array.of(
  COULEUR.NUIT + NB_COULEURS * 2,
  COULEUR.NUIT,
  COULEUR.ARDOISE + NB_COULEURS,
  COULEUR.ARDOISE,
  COULEUR.BASALTE,
  COULEUR.BRUME + NB_COULEURS,
);

// ─── La coulée : le seul mouvement permanent du cadre ───────────────────────

/**
 * Une nappe qui descend lentement derrière la parallaxe, sans jamais s'arrêter.
 *
 * C'est le premier des huit gestes de l'identité, et le seul qui joue quand
 * personne ne fait rien. Le reproche du rapport tient en une phrase — « une nuit
 * géométrique qui ne raconte ni matière, ni lieu, ni époque » — et une image
 * rigoureusement fixe est ce qui la rend vraie : un joueur immobile regarde une
 * capture d'écran. La nappe lui donne une fonderie qui coule.
 *
 * ─── Pourquoi une teinte d'entité a le droit d'être là ──────────────────────
 *
 * `fond.test.ts` interdit au ciel et aux plans toute teinte hors de la bande 1
 * à 4, et pour une bonne raison : un pixel jaune de décor annulerait la seule
 * information que le joueur obtient gratuitement dans un écran saturé de
 * projectiles. La nappe emprunte pourtant la coulée, indice 11.
 *
 * Ce qui l'en sépare n'est pas la teinte mais le **palier**, et la séparation se
 * mesure comme partout ailleurs dans ce dépôt — en luma. Aux paliers 15 et 17,
 * la coulée tombe à 18,7 et 12,8 : sous le plafond du décor (25,1), et à plus de
 * quarante points sous l'explosion à palier zéro (63,0). Un dégradé brun chaud
 * ne se confond pas avec un souffle de grenade ; c'est le même argument que
 * celui qui autorise deux bleus voisins dans les plans, appliqué à une autre
 * teinte. Un test le tient, plutôt que la parole.
 */

/** Trois bandes : le voile, le cœur, le voile. Un dégradé coûte trois quads. */
export const NB_BANDES_COULEE = 3;

/** Douze pixels par bande, trente-six en tout : un cinquième de la hauteur. */
export const HAUTEUR_COULEE = 12; // check-reglages: l'épaisseur d'une bande de fond en pixels d'écran, pas la hauteur du personnage

/**
 * Sept secondes pour traverser le cadre de haut en bas.
 *
 * Deux cent seize pixels — la hauteur plus l'épaisseur de la nappe — en quatre
 * cent vingt images, soit trente et un pixels par seconde. Assez lent pour
 * qu'on ne le suive pas des yeux, assez pour qu'on le voie en dix secondes
 * d'arrêt. Plus vite, la nappe devient un objet ; plus lentement, elle
 * redevient une image fixe.
 */
export const PERIODE_COULEE = 420; // check-reglages: une période d'animation de fond en images, pas une durée de vie d'entité

/** Le cœur plus clair, les deux voiles plus sombres. Paliers, pas teintes. */
export const COULEUR_COULEE: Int32Array = Int32Array.of(
  COULEUR.ORANGE + NB_COULEURS * 17,
  COULEUR.ORANGE + NB_COULEURS * 15,
  COULEUR.ORANGE + NB_COULEURS * 17,
);

/** L'épaisseur totale de la nappe, voiles compris. */
const EPAISSEUR_COULEE = NB_BANDES_COULEE * HAUTEUR_COULEE;

/**
 * L'ordonnée du haut de la nappe, pour une image donnée.
 *
 * Le cycle part **au-dessus** du cadre et finit dessous : le retour en haut ne
 * se voit donc jamais, et la boucle n'a pas de saut. Arithmétique entière et
 * aucune transcendante — `check:transcendantes` interdit `sin` dans le moteur,
 * et il a raison : une sinusoïde ferait de la descente un va-et-vient.
 */
export function decalageCoulee(image: number): number {
  const course = HAUTEUR_ECRAN + EPAISSEUR_COULEE;
  return plancherDiv(modulo(image, PERIODE_COULEE) * course, PERIODE_COULEE) - EPAISSEUR_COULEE;
}

// ─── Le descripteur de niveau ───────────────────────────────────────────────

/**
 * Un décor de niveau, en seize entiers.
 *
 * Les périodes, les bases, les couleurs et les facteurs sont des **constantes du
 * jeu**, pas du niveau : les faire varier par niveau ferait varier la
 * perspective, c'est-à-dire la profondeur apparente du monde. Ce qu'un niveau a
 * le droit de choisir, c'est son relief — une graine et une amplitude par plan.
 */
export interface Fond {
  /** La graine du hachage. Un entier, et il change tout le relief. */
  readonly graine: number;
  /** Hauteur minimale du motif, par plan, en pixels. */
  readonly hMin: readonly number[];
  /** Hauteur maximale du motif, par plan, en pixels. */
  readonly hMax: readonly number[];
  /** Une colonne sur `densite[p]` est émise. 1 = toutes. */
  readonly densite: readonly number[];
  /**
   * La rotation de teinte de l'ambiance, en crans de 1/256 de tour.
   *
   * Deux entiers de plus — `rot` et `sat` — et le niveau change de monde sans
   * qu'un seul hexadécimal soit écrit nulle part. La rotation se fait à luma
   * rigoureusement constante (`ambiance.ts`), donc elle ne peut pas casser la
   * lisibilité : c'est ce qui la rend libre sur les 256 crans.
   *
   * Absent, c'est `NUIT_FROIDE` — l'identité.
   */
  readonly rot?: number;
  /** La saturation de l'ambiance, en Q0.8. 256 vaut ×1,00. Absente, ×1,00. */
  readonly sat?: number;
}

/**
 * Le fond du couloir 01, et le fond de repli de tout niveau qui n'en déclare pas.
 *
 * Un niveau sans fond déclaré est un niveau en cours d'écriture, pas un niveau
 * cassé : il reçoit celui-là plutôt qu'un ciel nu, parce qu'un plan de test sans
 * profondeur ment sur ce à quoi le jeu ressemble.
 */
export const FOND_DEFAUT: Fond = {
  graine: 0x51f0,
  hMin: [12, 20, 8, 6, 5],
  hMax: [44, 56, 30, 22, 5],
  densite: [1, 1, 1, 3, 4],
};

// ─── Le hachage ─────────────────────────────────────────────────────────────

/**
 * Trois multiplications entières et trois mélanges : de quoi tirer une hauteur
 * d'une colonne sans mémoire et sans ordre.
 *
 * Les trois constantes sont celles de `murmurhash3` — elles ne sont pas
 * réglables, ce sont des multiplicateurs choisis pour leur avalanche, et les
 * changer change les quarante-huit nombres du test d'ancrage.
 */
export function hache(graine: number, plan: number, colonne: number): number {
  let h = (graine ^ Math.imul(plan, 0x9e3779b1 | 0) ^ Math.imul(colonne, 0x85ebca6b | 0)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x2545f491 | 0);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f | 0);
  return (h ^ (h >>> 16)) >>> 0;
}

/** La hauteur brute d'une colonne, avant lissage : du bruit blanc borné. */
function brut(f: Fond, plan: number, colonne: number): number {
  const bas = f.hMin[plan]!;
  const etendue = f.hMax[plan]! - bas + 1;
  if (etendue <= 1) return bas;
  return bas + (hache(f.graine, plan, colonne) % etendue);
}

/**
 * La hauteur d'une colonne, lissée sur trois prises.
 *
 * **C'est le lissage qui fait la différence entre du bruit et une ligne
 * d'horizon.** Mesuré sur quatre cents colonnes du plan 1 : la marche moyenne
 * entre deux colonnes voisines tombe de 11,0 px à 3,8. Le bruit blanc se lit
 * comme un code-barres ; corrélé, il se lit comme une crête.
 *
 * Trois hachages par colonne, soit environ cent trente par image — une dizaine
 * de multiplications entières chacun, et aucune allocation.
 */
export function hauteurColonne(f: Fond, plan: number, colonne: number): number {
  return (
    (2 * brut(f, plan, colonne) + brut(f, plan, colonne - 1) + brut(f, plan, colonne + 1)) >> 2
  );
}

// ─── Le décalage par plan ───────────────────────────────────────────────────

/**
 * Le décalage horizontal d'un plan, en pixels entiers, **planché**.
 *
 * `camXQ` est en Q24.8 et `FACTEUR_X` en Q0.8 : leur produit est en Q16.16, d'où
 * le `>> 16`. La borne d'entier est vérifiée par un test : `camXQ` vaut au plus
 * `5 120 × 256 = 1 310 720`, et `1 310 720 × 192 = 251 658 240 < 2³¹`. La marge
 * est d'un facteur 8,5 ; elle se consomme à 32 768 px de niveau, ce qui n'est
 * pas une limite qu'on atteindra mais une bombe qu'on désamorce en une
 * assertion.
 */
export const decalPlanX = (camXQ: number, plan: number): number =>
  (camXQ * FACTEUR_X[plan]!) >> (SUB * 2);

export const decalPlanY = (camYQ: number, plan: number): number =>
  (camYQ * FACTEUR_Y[plan]!) >> (SUB * 2);

/**
 * La division plancher, y compris à gauche de l'origine.
 *
 * `(a / b) | 0` arrondit vers zéro : la colonne 0 durerait deux périodes au lieu
 * d'une, et le fond sauterait d'un motif au passage de `x = 0`. Le défaut
 * n'apparaît qu'à gauche du départ, c'est-à-dire nulle part pendant les tests.
 */
export function plancherDiv(a: number, b: number): number {
  const q = (a / b) | 0;
  return a < 0 && q * b !== a ? q - 1 : q;
}

/** Le modulo mathématique : `−1 % 3` vaut 2, et non −1. */
export const modulo = (a: number, b: number): number => ((a % b) + b) % b;
