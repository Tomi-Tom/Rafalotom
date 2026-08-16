/**
 * Le retour de coup : hitstop local, mort, réapparition, événements.
 *
 * **Le joueur n'a jamais de gel.** C'est la décision qui décide du genre : dans
 * un jeu où l'on tue cinq ennemis par seconde, un hitstop global de huit images
 * transformerait la partie en boue. La victime se fige deux ou trois images, le
 * joueur continue de courir. Le hitstop global existe dans le réglage et il est
 * hors périmètre — il n'a de sens que sur une mort de boss, et il n'y a pas de
 * boss. Un invariant testé sur dix mille pas tient la promesse : `gel[joueur]`
 * vaut zéro à chaque image.
 *
 * **Le gel est un compteur, jamais un pas sauté.** Sauter un tick détruirait le
 * rejeu, et avec lui tout ce que le pas fixe nous a coûté. `physique.ts` le lit
 * comme un numéro d'image absolu, et c'est cette convention qu'on suit ici.
 *
 * **Le traumatisme sort par la file d'événements**, qui est explicitement
 * exclue de l'empreinte. S'il entrait dans une position lue par une collision,
 * la partie cesserait d'être déterministe — et le défaut serait silencieux.
 *
 * Ce fichier tient l'étape 11 de l'algorithme du personnage. Il est **la seule
 * autorité** sur les dégâts subis par le joueur : `resoudreCombat` ne le voit
 * jamais comme cible, parce que dès l'image du coup sa silhouette disparaît et
 * son `invulnJusqua` couvre toute la séquence jusqu'à la fin de la réapparition.
 */

import {
  chevauchent,
  COUCHE_COLLISION,
  ETAT_IMPACT_ENTITE,
  HIT,
  HURT,
  lireBoite,
} from './combat.js';
import { EVENEMENT, NB_ENTITES, type FileEvenements } from './contrat.js';
import { DRAPEAU, GENRE, SCA, type Monde } from './entites.js';
import {
  appliquerTransition,
  CHAMP,
  ETAT,
  entiteDe,
  indice,
  LIGNE,
  type Joueurs,
} from './joueur.js';
import { SUB, UN } from './reglages.js';

// ─── Le réglage du retour de coup ───────────────────────────────────────────

/** Hitstop d'une victime blessée mais vivante. */
export const GEL_TOUCHE = 2;

/** Hitstop d'une victime tuée. Le plancher de Vlambeer est à 1,2 image ; on relève. */
export const GEL_MORT = 3;

/** Les doses de traumatisme, cumulatives, en Q24.8 de « un » traumatisme. */
export const TRAUMA_GROS_ENNEMI = 38;
export const TRAUMA_MORT_JOUEUR = 128;

/** Borné à un : au-delà, le modèle `trauma²` du rendu n'a plus de sens. */
export const TRAUMA_MAX = UN;

/** 5 par image : une secousse de 0,50 s'éteint en vingt-six images. */
export const TRAUMA_DECROISSANCE = 5;

/** Rendu seul : `visible = ((invuln >> 2) & 1) === 0`. Un décalage, pas un modulo. */
export const DECALAGE_CLIGNOTEMENT = 2;

// ─── La file d'événements ───────────────────────────────────────────────────

/**
 * Ce qui sort de la simulation sans en faire partie.
 *
 * Elle est allouée une fois et remplie en place : `nb` remis à zéro suffit à la
 * vider. Un tableau frais d'objets à soixante images par seconde, ce sont trente
 * mille allocations par seconde pour porter cinq entiers.
 */
export function creerFileEvenements(capacite: number): FileEvenements {
  return {
    nb: 0,
    type: new Uint8Array(capacite),
    x: new Int32Array(capacite),
    y: new Int32Array(capacite),
    force: new Uint8Array(capacite),
  };
}

/**
 * Empile un événement. Renvoie faux si la file est pleine — et **ne lève pas** :
 * perdre un bruitage parce qu'il y en a eu deux cent cinquante-six dans la même
 * image est acceptable ; interrompre la simulation ne l'est pas.
 */
export function pousser(
  f: FileEvenements,
  type: number,
  x: number,
  y: number,
  force: number,
): boolean {
  if (f.nb >= f.type.length) return false;
  f.type[f.nb] = type;
  f.x[f.nb] = x;
  f.y[f.nb] = y;
  f.force[f.nb] = force > 255 ? 255 : force < 0 ? 0 : force;
  f.nb += 1;
  return true;
}

export const viderFile = (f: FileEvenements): void => {
  f.nb = 0;
};

// ─── Le hitstop ─────────────────────────────────────────────────────────────

/**
 * Fige une entité pour `images` images, en numéro d'image absolu.
 *
 * `physique.ts` compare `image < gelJusqua` : le compteur vit donc dans le futur
 * plutôt que dans le passé, et il n'a pas besoin d'être décrémenté par qui que
 * ce soit. Une entité gelée reste dans le monde, dans l'empreinte, et à sa
 * place.
 */
export function geler(m: Monde, i: number, images: number): void {
  const cible = m.s[SCA.numeroImage]! + images;
  if (cible > m.c.gelJusqua[i]!) m.c.gelJusqua[i] = cible;
}

// ─── La détection ───────────────────────────────────────────────────────────

/** Ce qui peut nuire au joueur : un ennemi au contact, son tir, un souffle. */
const COUCHES_NUISIBLES =
  COUCHE_COLLISION.ENNEMI | COUCHE_COLLISION.TIR_ENNEMI | COUCHE_COLLISION.SOUFFLE;

/**
 * Le premier agresseur qui chevauche la `hurt` du joueur, ou `-1`.
 *
 * **L'ordre de parcours est croissant par index d'emplacement, toujours.** Pas
 * l'ordre d'une `Map`, pas l'ordre d'allocation : deux rejeux qui ont créé les
 * mêmes ennemis dans un ordre différent doivent désigner le même agresseur, et
 * c'est la seule façon de le garantir.
 *
 * On s'arrête au premier — contrairement à `croiser`, qui collecte puis
 * applique : ici l'effet est une mort, et une mort ne s'additionne pas.
 */
export function premierContactNuisible(m: Monde, iJoueur: number): number {
  const c = m.c;
  const b = m.boitesLues;
  if (!lireBoite(m, iJoueur, HURT, b, 4)) return -1;
  for (let a = 0; a < NB_ENTITES; a += 1) {
    if (c.genre[a]! === GENRE.LIBRE) continue;
    if (a === iJoueur) continue;
    if ((c.drapeaux[a]! & DRAPEAU.MORT) !== 0) continue;
    if ((c.couche[a]! & COUCHES_NUISIBLES) === 0) continue;
    if ((c.masque[a]! & COUCHE_COLLISION.JOUEUR) === 0) continue;
    if (!lireBoite(m, a, HIT, b, 0)) continue;
    if (!chevauchent(b[0]!, b[1]!, b[2]!, b[3]!, b[4]!, b[5]!, b[6]!, b[7]!)) continue;
    return a;
  }
  return -1;
}

// ─── L'étape 11 : les dégâts ────────────────────────────────────────────────

/**
 * Un coup encaissé, ou rien. Renvoie l'index de l'agresseur, ou `-1`.
 *
 * L'invulnérabilité est testée **après** la décrémentation de l'étape 2 : à un,
 * elle protège encore ; à zéro, elle ne protège plus. C'est ce qui rend la borne
 * observable — prendre un coup avec `invuln = 2` ne fait rien et le fait
 * descendre à un, avec `invuln = 1` il fait passer en `Touche`.
 */
export function pasImpact(
  m: Monde,
  jo: Joueurs,
  j: number,
  file: FileEvenements | null,
): number {
  const c = m.c;
  const i = entiteDe(jo, j);
  const etat = c.etat[i]!;
  if (etat === ETAT.TOUCHE || etat === ETAT.MORT) return -1;
  if (jo.mots[indice(CHAMP.INVULN, j)]! > 0) return -1;

  const a = premierContactNuisible(m, i);
  if (a < 0) return -1;

  appliquerTransition(m, jo, j, LIGNE.DEGAT);

  // Le hitstop est **local à l'agresseur**, jamais au joueur. Trois images
  // parce que le coup tue : le prototype n'a pas de dégât non létal sur le
  // joueur, et `GEL_TOUCHE` attend les ennemis.
  geler(m, a, GEL_MORT);
  // Un projectile meurt sur ce qu'il touche ; un ennemi au contact et un souffle
  // le traversent. La distinction est la même que celle de `croiser`.
  if ((c.couche[a]! & (COUCHE_COLLISION.TIR_ENNEMI | COUCHE_COLLISION.TIR_JOUEUR)) !== 0) {
    c.drapeaux[a] = c.drapeaux[a]! | DRAPEAU.MORT;
    c.etat[a] = ETAT_IMPACT_ENTITE;
  }

  if (file !== null) {
    pousser(file, EVENEMENT.mort, c.x[i]! >> SUB, c.y[i]! >> SUB, TRAUMA_MORT_JOUEUR);
    pousser(file, EVENEMENT.impact, c.x[i]! >> SUB, c.y[i]! >> SUB, TRAUMA_MORT_JOUEUR);
  }
  return a;
}

/**
 * Le clignotement d'invulnérabilité, quatre images allumé, quatre éteint.
 *
 * `>> 2 & 1` et non un modulo : le décalage est exact, le modulo sur un entier
 * signé ne l'est pas partout, et de toute façon la puissance de deux est déjà là.
 * Cette fonction est du rendu — elle est ici parce que c'est ici que vit le
 * compteur, et parce qu'un client qui recalculerait la règle finirait par la
 * recalculer autrement.
 */
export const joueurVisible = (jo: Joueurs, j: number): boolean => {
  const invuln = jo.mots[indice(CHAMP.INVULN, j)]!;
  if (invuln === 0) return true;
  return ((invuln >> DECALAGE_CLIGNOTEMENT) & 1) === 0;
};

/**
 * La décroissance du traumatisme, cinq par image, bornée à zéro.
 *
 * Elle vit dans le moteur bien qu'elle serve au rendu, pour la même raison que
 * ci-dessus : la valeur figée — une secousse de 128 s'éteint en vingt-six
 * images — est un fait qu'on teste ici plutôt qu'un comportement qu'on espère.
 */
export const decroitreTrauma = (trauma: number): number => {
  const t = trauma - TRAUMA_DECROISSANCE;
  return t < 0 ? 0 : t;
};

/** Cumule une dose, bornée. Le traumatisme s'ajoute, il ne se remplace pas. */
export const cumulerTrauma = (trauma: number, dose: number): number => {
  const t = trauma + dose;
  return t > TRAUMA_MAX ? TRAUMA_MAX : t;
};
