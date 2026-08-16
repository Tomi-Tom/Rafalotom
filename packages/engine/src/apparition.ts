/**
 * Le raccord entre la partition et le bassin : ce qui fait naître les ennemis.
 *
 * `partition.ts` sait quand une mesure est due, comment se résout un `"+40"` et
 * comment s'enchaînent les vagues d'un verrou — mais il ne connaît **ni le
 * bassin, ni la caméra, ni les joueurs**. C'est délibéré : c'est ce qui permet
 * de tester le curseur avant que les ennemis existent. Le prix de cette
 * ignorance est ce fichier, qui implémente le port `MondeLecteur` et rien
 * d'autre :
 *
 * - **naître** — traduire une `Naissance` en entité, orientation comprise ;
 * - **compter** — combien d'ennemis d'une vague sont encore debout ;
 * - **verrouiller** — figer la caméra pendant la rencontre, la rouvrir après.
 *
 * Deux choix méritent d'être dits.
 *
 * **Un cadavre ne tient pas un verrou.** Un ennemi en état de mort occupe encore
 * son emplacement le temps de sa chute — dix-huit images pour le fantassin. S'il
 * comptait comme vivant, chaque vague coûterait au joueur une demi-seconde
 * d'attente devant une caméra figée, sans rien à faire. Il est donc décompté dès
 * l'instant du coup, ce que le joueur ressent comme « la vague est finie quand
 * le dernier tombe », et non « quand le dernier a fini de tomber ».
 *
 * **Un ennemi qu'on ne peut pas faire naître est un ennemi qui n'existe pas.**
 * Si le bassin est plein ou si sa position au sol est un trou, `naitre` rend
 * `-1` plutôt que de fabriquer une entité en équilibre au-dessus du vide. Le
 * lecteur de partition sait vivre avec : une vague vide se termine à l'image
 * suivante et le verrou se rouvre. Une entité qui tombe éternellement, elle,
 * bloquerait la rencontre pour toujours — c'est le seul mode de panne de tout ce
 * fichier qui coûterait une partie au joueur.
 */

import { cameraXPx, libererCamera, verrouillerCamera, type Camera } from './camera.js';
import { NB_ENTITES } from './contrat.js';
import { GENRE, SCA, estVivant, indexDe, type Monde } from './entites.js';
import {
  ARCHETYPE,
  archetypeDe,
  creerEnnemi,
  etatMortDe,
  mesureDe,
  vagueDe,
} from './ennemis.js';
import {
  REGARD,
  avancerPartition,
  creerLecteur,
  repositionnerLecteur,
  type EtatLecteur,
  type MondeLecteur,
  type Naissance,
  type Partition,
} from './partition.js';
import { SUB } from './reglages.js';

/** Aucun point de reprise franchi. */
export const SANS_REPRISE = -1;

/**
 * Tout ce que la lecture d'un niveau retient d'une image à l'autre, en plus du
 * curseur.
 *
 * Hors du tampon d'état, comme l'état du lecteur et celui de la caméra : ce sont
 * des scalaires de mise en scène, et les seize mots réservés du monde sont
 * maintenus à zéro par contrat.
 */
export interface Apparitions {
  readonly monde: Monde;
  readonly camera: Camera;
  readonly lecteur: EtatLecteur;
  /** L'implémentation du port, allouée une fois : la boucle n'alloue rien. */
  readonly portail: MondeLecteur;
  difficulte: number;
  /** X de caméra du dernier point de reprise franchi, ou `SANS_REPRISE`. */
  xReprise: number;
  /** X de caméra du verrou en cours, ou `SANS_REPRISE`. Pour l'inspection. */
  xVerrou: number;
}

/**
 * Vers qui regarde un ennemi dont la partition ne dit rien.
 *
 * Vers le joueur le plus proche, décidé **à la naissance et une seule fois** :
 * un ennemi qui entre par le bord gauche doit se retourner pour engager, et
 * c'est précisément ce que la mesure « par derrière » du couloir met en scène.
 */
function versLeJoueur(m: Monde, xPx: number): number {
  const c = m.c;
  let meilleur = -1;
  let distance = 0;
  for (let j = 0; j < NB_ENTITES; j += 1) {
    if (c.genre[j] !== GENRE.JOUEUR) continue;
    if (c.pv[j]! <= 0) continue;
    const xj = c.x[j]! >> SUB;
    const d = xj > xPx ? xj - xPx : xPx - xj;
    if (meilleur >= 0 && d >= distance) continue;
    meilleur = xj;
    distance = d;
  }
  // Aucun joueur en vie : il regarde vers la gauche, c'est-à-dire vers l'arrivée
  // du joueur. Un ennemi qui apparaît dos au couloir n'a aucun sens.
  if (meilleur < 0) return -1;
  return meilleur >= xPx ? 1 : -1;
}

export function creerApparitions(m: Monde, camera: Camera, difficulte: number): Apparitions {
  // L'objet est construit avant son port, et le port se referme sur **lui** :
  // une copie par étalement rendrait un second objet que les fermetures
  // n'écriraient jamais — le verrou courant y resterait éternellement absent.
  const a = {
    monde: m,
    camera,
    lecteur: creerLecteur(),
    portail: null as unknown as MondeLecteur,
    difficulte,
    xReprise: SANS_REPRISE,
    xVerrou: SANS_REPRISE,
  };

  a.portail = {
    naitre: (n: Naissance): number => naitre(a, n),
    vivantsDeLaVague: (mesure: number, vague: number): number => vivantsDeLaVague(m, mesure, vague),
    estVivant: (id: number): boolean => ennemiDebout(m, id),
    verrouillerCamera: (camXPx: number): void => {
      a.xVerrou = camXPx;
      verrouillerCamera(camera, camXPx);
    },
    libererCamera: (dureeImages: number): void => {
      a.xVerrou = SANS_REPRISE;
      libererCamera(camera, dureeImages);
    },
    poserReprise: (camXPx: number): void => {
      a.xReprise = camXPx;
    },
  };

  return a;
}

/** La traduction d'une `Naissance` en entité. Rend `-1` si elle ne peut pas naître. */
function naitre(a: Apparitions, n: Naissance): number {
  // Un `y` non résolu — la partition a rendu `-1` sur un trou — ne donne pas un
  // ennemi mal placé, il ne donne pas d'ennemi. Le validateur interdit le cas en
  // intégration continue (règle V6) ; ceci est la ceinture qui va avec.
  if (n.yPx < 0) return -1;

  const regard =
    n.face === REGARD.versJoueur ? versLeJoueur(a.monde, n.xPx) : n.face === REGARD.gauche ? -1 : 1;

  return creerEnnemi(
    a.monde,
    n.e === 'fantassin' ? ARCHETYPE.FANTASSIN : ARCHETYPE.GUETTEUR,
    n.xPx,
    n.yPx,
    n.variante,
    regard,
    n.postePx,
    n.mesure,
    n.vague,
    a.difficulte,
  );
}

/**
 * Les ennemis d'une vague encore debout.
 *
 * Un parcours des 256 emplacements plutôt qu'un compteur entretenu : le compteur
 * serait faux le jour où un ennemi sort du cadre et se fait purger sans passer
 * par la mort — et un verrou qui ne se rouvre jamais est le pire défaut que
 * puisse produire ce fichier.
 */
export function vivantsDeLaVague(m: Monde, mesure: number, vague: number): number {
  const c = m.c;
  let n = 0;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (c.genre[i] !== GENRE.ENNEMI) continue;
    if (mesureDe(m, i) !== mesure || vagueDe(m, i) !== vague) continue;
    if (c.etat[i] === etatMortDe(archetypeDe(m, i))) continue;
    n += 1;
  }
  return n;
}

/** Vivant **et** pas en train de tomber : un cadavre ne tient pas un verrou. */
export function ennemiDebout(m: Monde, id: number): boolean {
  if (!estVivant(m, id)) return false;
  const i = indexDe(id);
  if (m.c.genre[i] !== GENRE.ENNEMI) return false;
  return m.c.etat[i] !== etatMortDe(archetypeDe(m, i));
}

/**
 * Un pas de lecture. À appeler après la caméra et avant `avancerEnnemis`.
 *
 * Tant qu'aucune mesure n'est due, le coût est **une comparaison** — c'est la
 * propriété du curseur monotone, et elle survit intacte à ce raccord.
 */
export function avancerApparitions(a: Apparitions, p: Partition): void {
  avancerPartition(
    a.lecteur,
    p,
    cameraXPx(a.monde),
    a.monde.s[SCA.numeroImage]!,
    a.portail,
  );
}

/**
 * Replace le curseur sur la caméra **sans rien faire naître**, et rouvre la
 * caméra si le verrou qu'elle attendait n'existe plus.
 *
 * C'est le saut de débogage et le rechargement à chaud. Sans le « sans rien
 * faire naître », un saut de quatre mille pixels ferait apparaître les vingt-deux
 * ennemis du couloir d'un seul coup ; sans la réouverture, la caméra resterait
 * figée sur une rencontre qui ne se jouera jamais.
 */
export function repositionnerApparitions(a: Apparitions, p: Partition, camXPx: number): void {
  repositionnerLecteur(a.lecteur, p, camXPx);
  a.xVerrou = SANS_REPRISE;
  libererCamera(a.camera, 0);
}
