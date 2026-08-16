/**
 * La façade publique du moteur : **ce dont le client a besoin, et rien de plus.**
 *
 * Le critère de sélection est unique et il est facile à appliquer : une chose
 * n'entre ici que si le client ne peut pas jouer sans elle. Ni les tables de
 * poses, ni les squelettes, ni la machine à états du fantassin, ni les cinq
 * croisements du combat — ce sont des règles de jeu, elles n'ont aucun sens hors
 * de la simulation, et les exporter les transformerait en surface d'API qu'on
 * ne pourrait plus retoucher sans prévenir.
 *
 * La règle vaut aussi dans l'autre sens, et c'est sa moitié la plus utile : ce
 * qui n'est **pas** exporté ne peut pas être appelé au mauvais moment. Il n'y a
 * pas d'export de `deplacerTout`, pas d'export de `croiser`, pas d'export de
 * `avancerEnnemis` — l'ordre du pas est une décision de `pas.ts`, et un client
 * qui pourrait rappeler l'un des trois ferait avancer le monde deux fois par
 * image sans que rien ne casse bruyamment.
 *
 * **Les niveaux n'entrent pas ici.** `couloir.json` est une donnée, pas du code :
 * `tsc` ne la recopie pas dans `dist`, et l'exporter d'ici casserait le paquet
 * compilé. Le client charge son couloir lui-même et le passe à `creerPartie` —
 * ce qui est de toute façon ce qu'on veut le jour où il y aura deux niveaux.
 */

// ─── Le contrat : les types que les deux côtés partagent ────────────────────

export type {
  Canaux,
  Entrees,
  FileEvenements,
  Fixe,
  ListeDessin,
  Pas,
  Peintre,
  Simulation,
  VersPixels,
} from './contrat.js';
export {
  BIT,
  CANAL,
  COUCHE,
  EVENEMENT,
  FORME,
  FRONT,
  NB_CANAUX,
  NB_COUCHES,
  NB_ENTITES,
} from './contrat.js';

// ─── Les valeurs tranchées, pour cadrer et mettre à l'échelle ───────────────

export {
  HAUTEUR_ECRAN,
  INVULN_REAPPARITION,
  LARGEUR_ECRAN,
  SUB,
  TUILE,
  UN,
} from './reglages.js';

// ─── Le nom, et les douze couleurs ──────────────────────────────────────────

export { IDENTIFIANT, NOM_DU_JEU } from './nom.js';
export { COULEUR, NB_COULEURS, NOMS_COULEUR, PALETTE } from './palette.js';

// ─── L'entrée : composer un mot de seize bits ───────────────────────────────

/**
 * Le client possède le clavier, donc les fronts montants : il doit pouvoir
 * fabriquer le mot d'entrée, et c'est la seule chose qu'il ait à fabriquer.
 */
export { MASQUE_MAINTIEN, MASQUE_PAVE, composerMot } from './entrees.js';

// ─── La partie ──────────────────────────────────────────────────────────────

export type { Partie, InstantanePartie } from './pas.js';
export {
  CAPACITE_EVENEMENTS,
  DIFFICULTE_DEFAUT,
  NB_JOUEURS_DEFAUT,
  camXPartie,
  capturerPartie,
  construireDecor,
  creerInstantanePartie,
  creerPartie,
  empreintePartie,
  pas,
  restaurerPartie,
  simulationDe,
  yJoueurPx,
} from './pas.js';

/** La caméra en Q24.8, **avant arrondi** : la parallaxe arrondit par plan. */
export { cameraXPx, cameraYPx } from './camera.js';

// ─── La liste de dessin ─────────────────────────────────────────────────────

export { CAPACITE_DESSIN, construireListe, creerListeDessin } from './dessin.js';

// ─── Les niveaux : leur forme, pas leur contenu ─────────────────────────────

/**
 * Le schéma d'une partition et son validateur.
 *
 * Le validateur est exporté parce qu'il sert au client — un niveau chargé
 * depuis un fichier n'a aucune raison d'être supposé correct, et c'est lui qui
 * dit *pourquoi* il ne l'est pas plutôt que de laisser la simulation le
 * découvrir cinq mille images plus tard.
 */
export type { Decor as SchemaDecor, Mesure, Partition } from './partition.js';
export type { ErreurPartition } from './valideur.js';
export { validerDecor, validerPartition } from './valideur.js';
