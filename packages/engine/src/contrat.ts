/**
 * Le contrat entre les domaines.
 *
 * Sept domaines écrivent en parallèle. Ce fichier est ce qu'ils ont en commun :
 * les types, les dispositions mémoire et les signatures. Il ne contient **aucune
 * logique** — c'est ce qui permet à six personnes d'écrire leurs tests avant que
 * la septième ait fini son implémentation.
 *
 * Rien ici ne se négocie sans passer par `docs/conception/00-arbitrages.md`.
 */

import { MAX_ENTITES } from './reglages.js';

// ─── L'arithmétique ─────────────────────────────────────────────────────────

/**
 * Un nombre en virgule fixe Q24.8, marqué nominalement.
 *
 * Le marquage n'existe qu'à la compilation : il coûte zéro à l'exécution, et il
 * empêche la seule erreur qui compte vraiment ici — additionner un pixel entier
 * à une valeur en virgule fixe sans s'en apercevoir.
 */
export type Fixe = number & { readonly __fixe: unique symbol };

/**
 * La conversion en pixels se fait par `q >> SUB`, **jamais** par `(q / 256) | 0`.
 *
 * Les deux diffèrent sur les négatifs : `>>` arrondit vers le bas (−1,5 → −2),
 * `| 0` arrondit vers zéro (−1,5 → −1). Tout l'indexage de tuiles suppose le
 * premier ; mélanger les deux produit un décalage d'un pixel qui n'apparaît
 * qu'à gauche de l'origine, c'est-à-dire nulle part pendant les tests.
 */
export type VersPixels = (q: Fixe) => number;

// ─── Les entrées ────────────────────────────────────────────────────────────

/**
 * Position des bits dans le mot d'entrée.
 *
 * Chaque joueur donne **seize bits par image** : les huit premiers disent ce qui
 * est tenu, les huit suivants ce qui vient d'être pressé. Confondre les deux
 * revient à avaler les appuis brefs — à 144 Hz, la boucle consomme deux à trois
 * pas de simulation par image d'affichage, et un saut pressé puis relâché entre
 * deux pas disparaît purement et simplement. Un saut qui ne part pas est le pire
 * défaut possible dans ce genre de jeu.
 */
export const BIT = {
  droite: 0,
  gauche: 1,
  haut: 2,
  bas: 3,
  tir: 4,
  saut: 5,
  grenade: 6,
  verrou: 7,
} as const;

/** Décalage à ajouter à un `BIT` pour lire le front montant plutôt que le maintien. */
export const FRONT = 8;

/** Un mot de 16 bits par joueur, dans l'ordre des sièges. */
export type Entrees = Int32Array;

// ─── Le stockage des entités ────────────────────────────────────────────────

export const NB_ENTITES = MAX_ENTITES;
export const NB_CANAUX = 26;

/**
 * Indice de canal dans le tampon. `mots[canal * NB_ENTITES + i]`.
 *
 * Disposition canal-majeur, et non entité-majeur : c'est ce qui rend l'
 * instantané un simple `.set` sur un tampon contigu, sans version lente qu'on
 * puisse écrire par inadvertance.
 */
export const CANAL = {
  genre: 0,
  generation: 1,
  x: 2,
  y: 3,
  vx: 4,
  vy: 5,
  etat: 6,
  etatDepuis: 7,
  anim: 8,
  animImage: 9,
  animHorloge: 10,
  regard: 11,
  visee: 12,
  pv: 13,
  invulnJusqua: 14,
  gelJusqua: 15,
  couche: 16,
  masque: 17,
  drapeaux: 18,
  bodyL: 19,
  bodyH: 20,
  degats: 21,
  variante: 22,
  proprietaire: 23,
  minuterie: 24,
  traverseeJusqua: 25,
} as const;

/** Vues `subarray` sur le tampon. Elles le partagent : un `.set` les met à jour. */
export interface Canaux {
  readonly genre: Int32Array;
  readonly generation: Int32Array;
  readonly x: Int32Array;
  readonly y: Int32Array;
  readonly vx: Int32Array;
  readonly vy: Int32Array;
  readonly etat: Int32Array;
  readonly etatDepuis: Int32Array;
  readonly anim: Int32Array;
  readonly animImage: Int32Array;
  readonly animHorloge: Int32Array;
  readonly regard: Int32Array;
  readonly visee: Int32Array;
  readonly pv: Int32Array;
  readonly invulnJusqua: Int32Array;
  readonly gelJusqua: Int32Array;
  readonly couche: Int32Array;
  readonly masque: Int32Array;
  readonly drapeaux: Int32Array;
  readonly bodyL: Int32Array;
  readonly bodyH: Int32Array;
  readonly degats: Int32Array;
  readonly variante: Int32Array;
  readonly proprietaire: Int32Array;
  readonly minuterie: Int32Array;
  readonly traverseeJusqua: Int32Array;
}

/**
 * L'état simulé, en entier.
 *
 * **Tout** ce qui influe sur la suite vit dans `mots`, générateur pseudo-aléatoire
 * compris. Un seul champ oublié dans une clôture, et la somme de contrôle sur
 * dix mille pas ne prouve plus rien — elle continuerait de passer en cachant
 * précisément la divergence qu'elle est censée attraper.
 */
export interface Simulation {
  readonly mots: Int32Array;
  readonly c: Canaux;
}

/**
 * Un pas de simulation.
 *
 * **Mutation en place, et pas de `dt`.** Une signature `état → état` coûte
 * 79,8 µs par pas contre 9,06 mesurés : elle force soit l'allocation, soit une
 * copie par image. L'instantané et la restauration existent, mais explicitement,
 * et seulement quand on en a besoin.
 */
export type Pas = (sim: Simulation, entrees: Entrees) => void;

// ─── La frontière de dessin ─────────────────────────────────────────────────

/**
 * Ce que la simulation sait dessiner : des formes, pas des images.
 *
 * Le personnage est un pantin articulé dont les angles sont continus ; pré-cuire
 * chaque pose × chaque direction de visée × chaque surcouche ferait exploser un
 * atlas. On émet donc de la géométrie, et le rendu la traduit en sprites — un
 * quadrilatère coloré et tourné, en PixiJS, *est* un sprite avec une texture
 * blanche unitaire.
 *
 * Bénéfice inattendu : le flash blanc à l'impact devient un simple changement
 * d'indice de palette. `tint` étant un produit, il ne peut pas éclaircir ; avec
 * un atlas il aurait fallu dupliquer une silhouette blanche par image
 * d'animation.
 */
export const FORME = {
  quad: 0,
  disque: 1,
} as const;

/**
 * Les couches, dans l'ordre de dessin.
 *
 * Les projectiles ennemis passent **au-dessus** de tout ce qui est vivant : dans
 * un jeu où l'on meurt en un coup, ne pas voir ce qui vous tue est le seul
 * défaut de lisibilité impardonnable.
 */
export const COUCHE = {
  ciel: 0,
  fond3: 1,
  fond2: 2,
  fond1: 3,
  decor: 4,
  ramassables: 5,
  ennemis: 6,
  projectilesAllies: 7,
  joueur: 8,
  projectilesEnnemis: 9,
  effets: 10,
  interface: 11,
} as const;

export const NB_COUCHES = 12;

/**
 * La liste de dessin, en structure de tableaux pré-allouée.
 *
 * Un tableau frais d'objets, c'est trente-six mille allocations par seconde. Ici
 * rien n'est alloué : on remplit en place et on remet `nb` à zéro.
 *
 * Les commandes sont **déjà** en pixels d'écran entiers, caméra soustraite,
 * triées par couche et hors-champ écarté. Le rendu ne trie pas, ne calcule pas,
 * ne décide pas.
 */
export interface ListeDessin {
  /** Nombre de commandes valides. */
  nb: number;
  /** `FORME.*` */
  readonly forme: Uint8Array;
  /** Coin haut-gauche, en pixels d'écran entiers. */
  readonly x: Int32Array;
  readonly y: Int32Array;
  readonly largeur: Int32Array;
  readonly hauteur: Int32Array;
  /** Angle en 1/256 de tour. Le pivot est le centre de l'arête haute. */
  readonly angle: Int32Array;
  /** Indice dans la palette. Le flash blanc est un changement d'indice. */
  readonly couleur: Uint8Array;
  /** 0..255. Le clignotement d'invulnérabilité passe par là. */
  readonly alpha: Uint8Array;
  /**
   * Bornes des douze couches : `[debut[c], debut[c+1])`.
   *
   * Le rang de couche n'est pas un champ par commande — l'ordre d'émission est
   * déjà l'ordre de dessin. Ces bornes servent au rendu à poser le mode de
   * fusion une fois par couche plutôt qu'une fois par sprite.
   */
  readonly debutCouche: Int32Array;
}

/** Ce que le client implémente, et la seule chose que la simulation lui demande. */
export interface Peintre {
  peindre: (liste: ListeDessin) => void;
}

// ─── Les événements de rendu ────────────────────────────────────────────────

/**
 * Ce qui sort de la simulation sans en faire partie.
 *
 * Le tremblement d'écran, les bruitages et les flashs sont consommés par le
 * client. Ils sont **exclus de la somme de contrôle** : deux machines qui
 * simulent la même partie doivent produire le même état, pas forcément le même
 * ressenti — et un compteur de secousse dans l'empreinte rendrait tout rejeu
 * dépendant de la fenêtre du navigateur.
 */
export const EVENEMENT = {
  tir: 0,
  impact: 1,
  saut: 2,
  explosion: 3,
  mort: 4,
  ramassage: 5,
} as const;

export interface FileEvenements {
  nb: number;
  readonly type: Uint8Array;
  /** Position en pixels d'écran, pour la spatialisation et les effets. */
  readonly x: Int32Array;
  readonly y: Int32Array;
  /** 0..255 : intensité, réutilisée comme dose de traumatisme pour la secousse. */
  readonly force: Uint8Array;
}
