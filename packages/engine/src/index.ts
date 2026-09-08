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

/**
 * Le descripteur de fond : seize entiers, et c'est tout ce qu'un niveau choisit
 * de sa parallaxe. Le reste — périodes, bases, couleurs, facteurs — est une
 * constante du jeu, parce que le faire varier ferait varier la profondeur
 * apparente du monde d'un niveau à l'autre.
 */
export type { Fond } from './fond.js';
export { FOND_DEFAUT, NB_PLANS } from './fond.js';

/**
 * L'ambiance : deux entiers de plus par niveau, sept mondes, zéro hex ajouté.
 *
 * La rotation de teinte se fait à **luma rigoureusement constante**, donc elle
 * ne peut pas casser les vingt points d'écart qui séparent le décor des
 * entités. C'est ce qui autorise un niveau à choisir sa couleur sans qu'on
 * revérifie la lisibilité à chaque fois.
 */
export {
  AMBIANCE,
  CHROMA_DECOR_MAX,
  NB_AMBIANCES,
  NOMS_AMBIANCE,
  ROT_AMBIANCE,
  SAT_AMBIANCE,
  SAT_NEUTRE,
  paletteAmbiance,
  paletteDe,
} from './ambiance.js';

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

/**
 * Le catalogue : six fiches, quelques centaines d'octets, **chargé d'emblée**.
 *
 * Il entre ici alors que les partitions n'y entrent pas, et c'est toute la
 * différence : la carte a besoin de six titres pour se dessiner, elle n'a pas
 * besoin des vingt-quatre kilo-octets de mesures qui vont avec. Le client charge
 * la partition au moment d'entrer dans le niveau, et à ce moment-là seulement.
 */
export type { FicheNiveau } from './niveaux/catalogue.js';
export {
  CATALOGUE_NIVEAUX,
  NB_NIVEAUX,
  NIVEAUX_OUVERTS_DEMBLEE,
  ficheDe,
} from './niveaux/catalogue.js';

// ─── La carte-menu ──────────────────────────────────────────────────────────

/**
 * Un écran de jeu, pas un menu : 320×180, un pas de 1/60, les mêmes seize bits
 * d'entrée, la même `ListeDessin`.
 *
 * `VueCarte` est un objet nu que l'hôte fabrique à partir de sa sauvegarde. Le
 * moteur ne lit jamais `localStorage` — `check:purete` échouerait, et il aurait
 * raison : une carte qui lit le stockage n'est ni rejouable ni testable.
 */
export type { EtatCarte, FicheCarte, VueCarte } from './carte.js';
export {
  ACTION_CARTE,
  ETAT_NIVEAU,
  NB_NOEUDS,
  avancerCarte,
  construireCarte,
  creerEtatCarte,
} from './carte.js';

// ─── La police ──────────────────────────────────────────────────────────────

/**
 * Quarante et un glyphes de 3×5, et pas un fichier de fonte : `check:poids`
 * interdit tout `.woff`, `.ttf` ou `.png`, et une police de code n'a ni requête
 * ni licence.
 */
export { largeurTexte, texte, texteCentre } from './police.js';

// ─── Ce que le client lit pour savoir où il en est ──────────────────────────
//
// Quatre choses de plus que le contrat d'origine, toutes lues aujourd'hui en
// contournant cette façade (`App.tsx` importe `entites.ts`, `impact.ts` et
// `joueur.ts` directement). Le critère ne change pas : le client ne peut pas
// savoir s'il a perdu, ni gérer sa propre secousse d'écran, ni lire la vie du
// joueur, sans elles.
export { GENRE, SCA } from './entites.js';
export { cumulerTrauma, decroitreTrauma } from './impact.js';
export { CHAMP, ETAT, entiteDe, lire } from './joueur.js';
