/**
 * L'assemblage : une image de jeu, et l'ordre dans lequel les vingt modules
 * s'appellent.
 *
 * **Ce fichier ne contient aucune règle de jeu.** Pas une gravité, pas une
 * cadence, pas un seuil. Tout ce qu'il fait, c'est appeler dans le bon ordre —
 * et l'ordre, ici, est la seule chose qui compte, parce qu'il n'est pas
 * observable autrement que par les défauts qu'il produit trois semaines plus
 * tard.
 *
 * ─── L'ORDRE RETENU, ET POURQUOI ────────────────────────────────────────────
 *
 * Quatre domaines ont écrit en parallèle et ont chacun documenté l'ordre qu'ils
 * supposaient. Les quatre contraintes se recouvrent partiellement ; celles qui
 * suivent les satisfont toutes, et il n'existe pas d'autre disposition qui le
 * fasse.
 *
 *  0. `viderFile` — la file d'événements ne porte rien d'une image à l'autre et
 *     elle est **exclue de l'empreinte** : la vider en tête plutôt qu'en queue
 *     laisse le client la lire jusqu'à l'appel suivant.
 *  1. `numeroImage += 1` — **en tout premier, sans exception.** Trois minuteries
 *     de la simulation sont des numéros d'image **absolus** et non des
 *     décomptes : `invulnJusqua`, `gelJusqua`, `traverseeJusqua`. Une seule
 *     ligne écrite avant l'incrément les daterait de l'image précédente, et le
 *     défaut ne se verrait qu'à la frontière — un coup encaissé une image trop
 *     tôt, une fois sur cent vingt.
 *  2. `pasJoueur` — étapes 1 à 9 du personnage. Il **déplace lui-même** le
 *     joueur (son étape 8).
 *  3. `majCamera` puis `bornerAuVerrou` — après que le joueur a bougé, sinon la
 *     caméra suivrait la position de l'image précédente. Elle est dans la
 *     simulation parce qu'elle décide des apparitions. Les murs invisibles
 *     viennent avec elle, et les deux passent **avant** l'étape des dégâts :
 *     un mur qui repousse le joueur après `pasImpact` fabriquerait un
 *     chevauchement que seul `resoudreCombat` verrait — et celui-là retranche
 *     les points de vie sans passer par la table de transitions, donc
 *     l'emplacement du joueur finirait purgé.
 *  4. `pasTir` — étape 10 : cadence, balle, amorce de grenade. Il a besoin de
 *     l'orientation que l'étape 4 du personnage vient d'écrire.
 *  5. `pasProjectiles` — vieillissement **et déplacement** des balles, grenades
 *     et souffles du joueur. La grenade relit sa vitesse d'avant la passe pour
 *     rebondir ; une passe générale la lui aurait déjà remise à zéro.
 *  6. `pasImpact` — étape 11, et **la seule autorité** sur les dégâts subis par
 *     le joueur, vide mortel sous la carte compris — d'où le décor en argument.
 *     Elle passe **avant** `resoudreCombat` : c'est ce qui donne au
 *     joueur le premier refus sur tout contact nuisible, après quoi sa
 *     silhouette a disparu et son `invulnJusqua` couvre la séquence entière —
 *     de sorte que la boucle de croisement ne le voit jamais comme cible. Rien
 *     ne doit déplacer le joueur entre cette étape et la huitième.
 *  7. `avancerApparitions` — **après la caméra et avant les ennemis**, comme le
 *     demandent `partition.ts` et `apparition.ts` : la mesure se déclenche à
 *     l'image où la caméra atteint son `camX`, et l'ennemi qui en naît joue sa
 *     première image dans la foulée.
 *  8. `resoudreCombat` — les cinq croisements. Il retranche les points de vie
 *     et pose `DRAPEAU.MORT` **sur place** : il n'existe pas de marqueur
 *     « touché cette image ».
 *  9. `avancerEnnemis` — **entre le combat et la purge**, et c'est la contrainte
 *     la plus fine du lot. C'est ici qu'on reprend à l'ennemi le drapeau que
 *     `croiser` vient de lui poser, pour lui rendre ses dix-huit images de
 *     chute. Placé avant le combat, tout marcherait encore — les corps
 *     disparaîtraient simplement à l'instant du coup, sans chute.
 * 10. `purger` — on marque pendant l'image, on ne libère qu'à la fin : une
 *     entité effacée au milieu d'un parcours verrait ses canaux s'annuler sous
 *     les pieds de la passe en cours.
 *
 * **`deplacerTout` n'est pas appelé, et c'est délibéré.** Chaque domaine
 * déplace ce qu'il émet — le joueur à l'étape 2, ses projectiles à l'étape 4,
 * les ennemis et leurs tirs à l'étape 9. Une passe générale par-dessus ferait
 * avancer tout le monde **deux fois par image**. Elle reste exportée par
 * `physique.ts` pour les genres qu'aucun domaine ne possède encore (ramassables,
 * débris) et pour ses propres tests ; le jour où l'un d'eux existera, il faudra
 * la rappeler ici — restreinte à ces genres-là, jamais aux autres.
 *
 * ─── OÙ VIT L'ÉTAT ──────────────────────────────────────────────────────────
 *
 * Le contrat veut que **tout** l'état simulé vive dans le tampon. Trois choses
 * n'y sont pas : les vingt et un compteurs par joueur (`joueur.ts`), les trois
 * scalaires de la caméra (`camera.ts`) et l'état du lecteur de partition
 * (`partition.ts`). Leurs auteurs l'ont assumé en écrivant « ce sont des
 * scalaires de mise en scène » — mais le curseur de partition décide des
 * naissances et le verrou de caméra décide de la position, donc les deux
 * décident de la suite. C'est un **défaut**, et il est traité ici de la seule
 * façon honnête : `capturerPartie`, `restaurerPartie` et `empreintePartie`
 * couvrent les quatre tampons à la fois, de sorte que la somme de contrôle sur
 * dix mille pas prouve ce qu'elle prétend prouver.
 */

import {
  bornerAuVerrou,
  cameraXPx,
  centrerCamera,
  creerCamera,
  majCamera,
  type Camera,
} from './camera.js';
import type { Entrees, FileEvenements, Simulation } from './contrat.js';
import { resoudreCombat } from './combat.js';
import {
  creerDecor,
  DECALAGE_TUILE,
  poserBloc,
  poserSegment,
  type Decor,
} from './decor.js';
import { creerMonde, NB_MOTS, purger, SCA, type Monde } from './entites.js';
import { avancerEnnemis } from './ennemis.js';
import { empreinte } from './empreinte.js';
import {
  avancerApparitions,
  creerApparitions,
  SANS_REPRISE,
  type Apparitions,
} from './apparition.js';
import {
  creerJoueur,
  creerJoueurs,
  entiteDe,
  NB_CHAMPS,
  poserReprise,
  type Joueurs,
} from './joueur.js';
import {
  creerFileEvenements,
  pasImpact,
  pousserSignauxJoueur,
  viderFile,
} from './impact.js';
import { pasJoueur } from './joueur.js';
import {
  creerLecteur,
  ySolSous,
  type Decor as SchemaDecor,
  type Partition,
} from './partition.js';
import { pasProjectiles, pasTir } from './tir.js';
import { ANCRE_GAUCHE, JOUEURS_MAX, LARGEUR_ECRAN, SUB, TUILE, UN } from './reglages.js';

// ─── La partie ──────────────────────────────────────────────────────────────

/**
 * Tout ce qu'une partie possède, et rien de plus.
 *
 * Elle **étend** `Monde` — donc `Simulation` — plutôt que de le contenir : les
 * vingt modules prennent un `Monde` en premier argument, et une partie en est
 * un. Les champs ajoutés sont soit immuables pendant la partie (le décor, la
 * partition), soit les trois tampons hors instantané dont l'en-tête parle.
 */
export interface Partie extends Monde {
  /** La grille de drapeaux, immuable : le terrain n'est pas destructible. */
  readonly decor: Decor;
  readonly partition: Partition;
  readonly joueurs: Joueurs;
  readonly camera: Camera;
  readonly apparitions: Apparitions;
  /** Hors empreinte, par contrat : le ressenti n'est pas de l'état. */
  readonly evenements: FileEvenements;
  readonly nbJoueurs: number;
}

/** Le prototype est solo ; le tableau existe depuis le premier jour. */
export const NB_JOUEURS_DEFAUT = 1;

/** La difficulté que joue le prototype. Les sept autres tables existent déjà. */
export const DIFFICULTE_DEFAUT = 3;

/**
 * Deux cent cinquante-six événements par image, soit un par emplacement du
 * bassin : au-delà, c'est le bassin qui a un problème, pas la file.
 */
export const CAPACITE_EVENEMENTS = 256; // check-reglages: la capacité de la file d'événements, pas l'unité Q24.8

/**
 * Où le joueur se pose quand l'appelant ne le dit pas : un huitième d'écran
 * après le bord gauche du couloir.
 *
 * Ce n'est pas une règle de jeu, c'est un défaut de placement — il se remplace
 * par le paramètre `departPx`, et la partition ne porte aucun point de départ.
 */
export const DEPART_DEFAUT_PX = LARGEUR_ECRAN >> 3;

// ─── Le point de reprise ────────────────────────────────────────────────────

/**
 * Rend le point de reprise **effectif**, des deux côtés.
 *
 * La partition savait poser une reprise, `joueur.ts` savait en faire renaître un
 * joueur — mais personne ne reliait les deux : `poserReprise` n'était appelé de
 * nulle part, et `Apparitions.xReprise` n'était qu'un chiffre d'inspection. Le
 * couloir en mourait en silence : chaque mort renvoyait au tout premier pixel du
 * niveau, pendant qu'une caméra encore verrouillée restait figée trois mille
 * pixels plus loin. Le retour se jouait donc **hors cadre**, et la rencontre
 * attendait un joueur qu'elle ne voyait plus.
 *
 * L'abscisse se déduit d'un X de caméra et d'un retrait, et les deux appelants
 * n'ont pas le même retrait — voir le pas, plus bas. Aucun des deux ne fait
 * entrer de nouveau réglage.
 *
 * @param camXPx le X de caméra où l'on renaîtra, en pixels.
 * @param ancre le retrait depuis le bord gauche du cadre, en pixels.
 */
function poserRepriseAuxJoueurs(p: Partie, camXPx: number, ancre: number): void {
  if (camXPx === SANS_REPRISE) return;
  const xPx = camXPx + ancre;
  const ySol = ySolSous(p.partition.decor, xPx);
  if (ySol < 0) return; // une reprise au-dessus d'un trou n'en est pas une
  for (let j = 0; j < p.nbJoueurs; j += 1) poserReprise(p.joueurs, j, xPx * UN, ySol * UN);
}

// ─── Le décor, traduit depuis la partition ──────────────────────────────────

/**
 * La grille de tuiles d'un schéma de décor.
 *
 * **Le schéma n'est pas aligné à la tuile**, et c'est un défaut du couloir plus
 * que de ce code : `decor.ts` pose que « chaque segment est aligné à la tuile »,
 * alors que `couloir.json` place ses sols à 148, 124, 100, 76, 52 et 112 px —
 * aucun n'est multiple de seize. On arrondit donc la ligne de sol **vers le
 * bas** de l'écran, à la première frontière de tuile au niveau ou en dessous de
 * l'altitude déclarée. C'est le seul arrondi sûr des deux : dans l'autre sens,
 * un ennemi que la partition pose sur le sol déclaré naîtrait **dans** la
 * pierre, alors qu'ici il naît au-dessus et tombe de quelques pixels.
 */
export function construireDecor(schema: SchemaDecor): Decor {
  const largeurTuiles = (schema.largeurPx + TUILE - 1) >> DECALAGE_TUILE;
  const hauteurTuiles = (schema.hauteurPx + TUILE - 1) >> DECALAGE_TUILE;
  const d = creerDecor(largeurTuiles, hauteurTuiles);

  for (const s of schema.sol) {
    if (s[2] < 0) continue; // un trou n'est pas un sol bas, c'est l'absence de sol
    const tx = s[0] >> DECALAGE_TUILE;
    const nb = ((s[1] - 1) >> DECALAGE_TUILE) - tx + 1;
    if (nb <= 0) continue;
    const haut = (s[2] + TUILE - 1) >> DECALAGE_TUILE;
    for (let ty = haut; ty < hauteurTuiles; ty += 1) poserSegment(d, tx, ty, nb);
  }

  for (const b of schema.blocs) {
    const tx = b[0] >> DECALAGE_TUILE;
    const ty = (b[1] + TUILE - 1) >> DECALAGE_TUILE;
    const nbX = ((b[0] + b[2] - 1) >> DECALAGE_TUILE) - tx + 1;
    const nbY = ((b[1] + b[3] - 1) >> DECALAGE_TUILE) - ty + 1;
    if (nbX > 0 && nbY > 0) poserBloc(d, tx, ty, nbX, nbY);
  }

  return d;
}

// ─── La naissance d'une partie ──────────────────────────────────────────────

/**
 * Assemble une partie prête à recevoir son premier `pas`.
 *
 * La caméra est **centrée d'emblée** : sans cela, la première image repartirait
 * de l'origine et la partition déclencherait ses mesures dans le désordre.
 */
export function creerPartie(
  partition: Partition,
  graine: number,
  difficulte: number = DIFFICULTE_DEFAUT,
  nbJoueurs: number = NB_JOUEURS_DEFAUT,
  departPx: number = DEPART_DEFAUT_PX,
): Partie {
  if (nbJoueurs < 1 || nbJoueurs > JOUEURS_MAX) {
    throw new RangeError('creerPartie : nombre de joueurs hors du tableau');
  }

  const monde = creerMonde(graine);
  const decor = construireDecor(partition.decor);
  const joueurs = creerJoueurs();
  const camera = creerCamera();
  const apparitions = creerApparitions(monde, camera, difficulte);

  // Le `y` du départ se lit dans le schéma, comme celui de tout ennemi : c'est
  // la même source, donc le même arrondi, donc aucune divergence possible.
  const ySol = ySolSous(partition.decor, departPx);
  const yDepart = ySol < 0 ? 0 : ySol;
  for (let j = 0; j < nbJoueurs; j += 1) {
    creerJoueur(monde, joueurs, j, (departPx + j * TUILE) * UN, yDepart * UN);
  }

  const i0 = entiteDe(joueurs, 0);
  centrerCamera(camera, monde, decor, monde.c.x[i0]!, monde.c.y[i0]!);

  return {
    mots: monde.mots,
    c: monde.c,
    libres: monde.libres,
    s: monde.s,
    paires: monde.paires,
    boitesLues: monde.boitesLues,
    decor,
    partition,
    joueurs,
    camera,
    apparitions,
    evenements: creerFileEvenements(CAPACITE_EVENEMENTS),
    nbJoueurs,
  };
}

// ─── Le pas ─────────────────────────────────────────────────────────────────

/**
 * Fait avancer la partie d'exactement une image.
 *
 * **Mutation en place, et pas de `dt`.** Une signature `état → état` coûterait
 * soit une allocation par image, soit une copie ; l'instantané existe, mais
 * explicitement, et seulement quand on en a besoin.
 *
 * @param entrees seize bits par joueur : 0-7 tenu, 8-15 fronts montants.
 */
export function pas(p: Partie, entrees: Entrees): void {
  // 0 — la file ne porte rien d'une image à l'autre, et n'entre pas dans l'empreinte.
  viderFile(p.evenements);

  // 1 — en tout premier : trois minuteries sont des numéros d'image absolus.
  p.s[SCA.numeroImage] = p.s[SCA.numeroImage]! + 1;

  const d = p.decor;
  const jo = p.joueurs;
  const n = p.nbJoueurs;

  // 2 — le personnage, étapes 1 à 9. Il se déplace lui-même.
  for (let j = 0; j < n; j += 1) pasJoueur(p, d, jo, j, entrees[j] ?? 0);

  // 3 — la caméra suit le joueur 0 ; le prototype est solo. Puis les murs
  // invisibles d'une rencontre, qui n'ont de sens qu'une fois la caméra posée.
  // Les deux passent **avant** l'étape des dégâts, et ce n'est pas cosmétique :
  // le mur déplace le joueur, et un déplacement postérieur à `pasImpact`
  // fabriquerait un chevauchement que seul `resoudreCombat` verrait — lequel
  // retire des points de vie et pose `DRAPEAU.MORT` sans passer par la table de
  // transitions. L'emplacement du joueur serait alors purgé en fin d'image.
  const i0 = entiteDe(jo, 0);
  majCamera(p.camera, p, d, p.c.x[i0]!, p.c.y[i0]!);
  for (let j = 0; j < n; j += 1) bornerAuVerrou(p.camera, p, entiteDe(jo, j));

  // 3 bis — les bruitages du personnage, **après** la caméra et pas avant : la
  // file publie des positions d'écran, et les publier avec la caméra de l'image
  // précédente panoramiquerait le son d'un saut sur la mauvaise oreille. Ce
  // n'est pas de l'état : rien de ce qui suit ne le relit.
  for (let j = 0; j < n; j += 1) pousserSignauxJoueur(p, jo, j, p.evenements);

  // 4 — étape 10 : la cadence, la balle, l'amorce de lancer.
  for (let j = 0; j < n; j += 1) pasTir(p, jo, j, entrees[j] ?? 0, p.evenements);
  // 5 — balles, grenades et souffles du joueur : ils se déplacent ici.
  pasProjectiles(p, d, p.evenements);
  // 6 — étape 11, avant le combat : le joueur a le premier refus sur les coups.
  for (let j = 0; j < n; j += 1) pasImpact(p, d, jo, j, p.evenements);

  // 7 — après la caméra, avant les ennemis.
  const repriseAvant = p.apparitions.xReprise;
  const verrouAvant = p.apparitions.xVerrou;
  avancerApparitions(p.apparitions, p.partition);
  // Une reprise franchie ne vaut que si le joueur y revient : on la lui pose
  // dans l'image même, et une comparaison suffit à ne pas la reposer ensuite.
  if (p.apparitions.xReprise !== repriseAvant) {
    // Une reprise déclarée se joue à l'ancre gauche : c'est là que la caméra
    // tient le joueur quand elle le suit, donc là où il se retrouve après avoir
    // marché jusqu'ici.
    poserRepriseAuxJoueurs(p, p.apparitions.xReprise, ANCRE_GAUCHE);
  } else if (p.apparitions.xVerrou !== verrouAvant && p.apparitions.xVerrou !== SANS_REPRISE) {
    // **Un verrou qui se ferme est un point de reprise, et il le faut.**
    // La partition n'écrit ses `reprise` que là où le rythme respire — dans le
    // couloir, une seule, et elle tombe **après** le premier verrou. Mourir
    // dans cette première rencontre renvoyait donc au tout premier pixel du
    // niveau pendant que la caméra restait figée seize cents pixels plus loin :
    // le joueur renaissait hors champ, invisible, devant une arène qui
    // l'attendait sans le voir, et il n'avait plus qu'à marcher quatorze
    // secondes à l'aveugle en espérant rentrer dans l'image. `bornerAuVerrou`
    // refuse de le rattraper, et il a raison — un mur repousse, il n'attire pas.
    //
    // Un verrou est un combat qu'on doit gagner sur place : le seul endroit
    // justifiable pour y renaître est celui d'où on l'a engagé.
    //
    // **Une tuile après le bord du cadre, et non l'ancre.** L'ancre vaut 192 px
    // et poserait le joueur au milieu de l'arène, c'est-à-dire au milieu des
    // caisses et des perchoirs qui la meublent — coincé contre l'un d'eux une
    // fois sur deux. On revient par où l'on est entré, et cette bande-là est la
    // seule dont on sache qu'elle est dégagée : la caméra l'avait déjà traversée
    // quand le verrou s'est fermé.
    poserRepriseAuxJoueurs(p, p.apparitions.xVerrou, TUILE);
  }

  // 8 — les cinq croisements : les dégâts sont posés sur place.
  resoudreCombat(p);
  // 9 — entre le combat et la purge : c'est là que naissent les chutes, et
  // c'est le seul endroit qui sache qu'un ennemi vient de tomber — d'où la file.
  avancerEnnemis(p, d, p.apparitions.difficulte, p.evenements);
  // 10 — on libère ce qui a été marqué, et rien d'autre.
  purger(p);
}

// ─── L'instantané et l'empreinte, sur les quatre tampons ────────────────────

/**
 * La disposition du tampon d'instantané.
 *
 * Un seul `Int32Array` contigu, comme le monde lui-même : la capture est une
 * poignée de `.set`, et il n'existe pas de version lente à écrire. Les quatre
 * zones sont dans l'ordre où on les copie.
 */
const NB_MOTS_JOUEURS = NB_CHAMPS * JOUEURS_MAX;
/** Lu du lecteur plutôt que recopié : la taille de sa file ne peut pas diverger. */
const NB_MOTS_DIFFEREES = creerLecteur().differees.length;

/** Les scalaires de mise en scène qui vivent hors du tampon de simulation. */
const SCENE = {
  verrouille: 0,
  verrouX: 1,
  reouverture: 2,
  curseur: 3,
  nbDifferees: 4,
  verrouActif: 5,
  vagueCourante: 6,
  vagueLancee: 7,
  minuteurGrace: 8,
  idMaitre: 9,
  difficulte: 10,
  xReprise: 11,
  xVerrou: 12,
} as const;
const NB_SCENE = 13;

const DEBUT_JOUEURS = 0;
const DEBUT_SCENE = DEBUT_JOUEURS + NB_MOTS_JOUEURS;
const DEBUT_DIFFEREES = DEBUT_SCENE + NB_SCENE;
const DEBUT_MONDE = DEBUT_DIFFEREES + NB_MOTS_DIFFEREES;

/** La taille totale : les quatre zones bout à bout, dans l'ordre de copie. */
export const NB_MOTS_PARTIE = DEBUT_MONDE + NB_MOTS;

export interface InstantanePartie {
  readonly mots: Int32Array;
}

export const creerInstantanePartie = (): InstantanePartie => ({
  mots: new Int32Array(NB_MOTS_PARTIE),
});

/** Une capture : quatre `.set`, et il n'existe pas de version lente à écrire. */
export function capturerPartie(p: Partie, dest: InstantanePartie): void {
  ecrireScene(p, dest.mots);
  dest.mots.set(p.mots, DEBUT_MONDE);
}

/** Les vues `subarray` du monde survivent : c'est le même tampon qu'on réécrit. */
export function restaurerPartie(p: Partie, src: InstantanePartie): void {
  lireScene(p, src.mots);
  p.mots.set(src.mots.subarray(DEBUT_MONDE, NB_MOTS_PARTIE));
}

function ecrireScene(p: Partie, b: Int32Array): void {
  b.set(p.joueurs.mots, DEBUT_JOUEURS);
  const cam = p.camera;
  const l = p.apparitions.lecteur;
  b[DEBUT_SCENE + SCENE.verrouille] = cam.verrouille;
  b[DEBUT_SCENE + SCENE.verrouX] = cam.verrouX;
  b[DEBUT_SCENE + SCENE.reouverture] = cam.reouverture;
  b[DEBUT_SCENE + SCENE.curseur] = l.curseur;
  b[DEBUT_SCENE + SCENE.nbDifferees] = l.nbDifferees;
  b[DEBUT_SCENE + SCENE.verrouActif] = l.verrouActif;
  b[DEBUT_SCENE + SCENE.vagueCourante] = l.vagueCourante;
  b[DEBUT_SCENE + SCENE.vagueLancee] = l.vagueLancee;
  b[DEBUT_SCENE + SCENE.minuteurGrace] = l.minuteurGrace;
  b[DEBUT_SCENE + SCENE.idMaitre] = l.idMaitre;
  b[DEBUT_SCENE + SCENE.difficulte] = p.apparitions.difficulte;
  b[DEBUT_SCENE + SCENE.xReprise] = p.apparitions.xReprise;
  b[DEBUT_SCENE + SCENE.xVerrou] = p.apparitions.xVerrou;
  b.set(l.differees, DEBUT_DIFFEREES);
}

function lireScene(p: Partie, b: Int32Array): void {
  p.joueurs.mots.set(b.subarray(DEBUT_JOUEURS, DEBUT_JOUEURS + NB_MOTS_JOUEURS));
  const cam = p.camera;
  const l = p.apparitions.lecteur;
  cam.verrouille = b[DEBUT_SCENE + SCENE.verrouille]!;
  cam.verrouX = b[DEBUT_SCENE + SCENE.verrouX]!;
  cam.reouverture = b[DEBUT_SCENE + SCENE.reouverture]!;
  l.curseur = b[DEBUT_SCENE + SCENE.curseur]!;
  l.nbDifferees = b[DEBUT_SCENE + SCENE.nbDifferees]!;
  l.verrouActif = b[DEBUT_SCENE + SCENE.verrouActif]!;
  l.vagueCourante = b[DEBUT_SCENE + SCENE.vagueCourante]!;
  l.vagueLancee = b[DEBUT_SCENE + SCENE.vagueLancee]!;
  l.minuteurGrace = b[DEBUT_SCENE + SCENE.minuteurGrace]!;
  l.idMaitre = b[DEBUT_SCENE + SCENE.idMaitre]!;
  p.apparitions.difficulte = b[DEBUT_SCENE + SCENE.difficulte]!;
  p.apparitions.xReprise = b[DEBUT_SCENE + SCENE.xReprise]!;
  p.apparitions.xVerrou = b[DEBUT_SCENE + SCENE.xVerrou]!;
  l.differees.set(b.subarray(DEBUT_DIFFEREES, DEBUT_DIFFEREES + NB_MOTS_DIFFEREES));
}

/**
 * Le brouillon de l'empreinte, alloué à la première demande et jamais ensuite.
 *
 * Hacher les quatre tampons d'un coup plutôt que de combiner quatre sommes :
 * une combinaison est une convention de plus à tenir, un tampon contigu n'en
 * est pas une.
 */
const MIROIR = creerInstantanePartie();

/**
 * La somme de contrôle de **tout** l'état simulé, y compris ce qui n'a pas su
 * rester dans le tampon.
 *
 * Elle exclut la file d'événements et le décor : la première ne porte rien
 * d'une image à l'autre, le second est immuable pendant la partie.
 */
export function empreintePartie(p: Partie): number {
  capturerPartie(p, MIROIR);
  return empreinte(MIROIR.mots);
}

/** Le monde nu, pour qui n'a besoin que de la partie contractuelle. */
export const simulationDe = (p: Partie): Simulation => p;

/** Le bord gauche de la caméra, en pixels : ce que le rendu et les tests lisent. */
export const camXPartie = (p: Partie): number => cameraXPx(p);

/** La ligne des pieds du joueur, en pixels. Commodité de lecture, pas une règle. */
export const yJoueurPx = (p: Partie, j: number): number => p.c.y[entiteDe(p.joueurs, j)]! >> SUB;
