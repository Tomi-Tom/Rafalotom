/**
 * Le combat : cinq croisements bipartites nommés, et rien d'autre.
 *
 * Un run-and-gun ne fait **jamais** du tous-contre-tous. Il fait cinq questions
 * précises — le tir du joueur atteint-il un ennemi, le tir ennemi atteint-il le
 * joueur, un ennemi le touche-t-il au contact, un souffle atteint-il quelqu'un,
 * le joueur ramasse-t-il quelque chose — et le motif réel, quarante balles
 * contre trente ennemis, coûte deux microsecondes. Il n'y a rien à
 * partitionner ; la structure spatiale qu'on serait tenté d'écrire coûterait
 * plus en reconstruction de seaux qu'elle ne rapporterait avant deux cent
 * cinquante entités actives, et le bassin en contient deux cent cinquante-six
 * au total. Le cas ne peut pas se produire.
 *
 * **Les trois boîtes ne fusionnent jamais.** Le corps se cogne au décor, la
 * `hurt` reçoit, la `hit` donne, et ce sont trois rectangles indépendants. C'est
 * *le* réglage de justice du jeu : la `hurt` du joueur fait huit pixels de large
 * pour un personnage de vingt-quatre de haut — elle exclut la tête, les pieds et
 * l'arme — tandis que la `hurt` du fantassin déborde son corps de deux pixels de
 * chaque côté. La générosité va toujours dans le sens du joueur, des deux côtés
 * à la fois. Les confondre avec le corps rendrait le jeu injuste dans les deux
 * sens le même jour.
 *
 * **L'ordre de parcours est la seule chose qui compte pour le déterminisme** :
 * les deux boucles vont par indice d'emplacement croissant, et les paires
 * retenues sont appliquées en une seconde passe — ainsi une balle qui touche
 * deux ennemis dans la même image se comporte indépendamment de l'ordre
 * d'application.
 */

import { NB_ENTITES } from './contrat.js';
import { DRAPEAU, GENRE, SCA, type Monde } from './entites.js';
import { SUB } from './reglages.js';

// ─── Les couches de collision ───────────────────────────────────────────────

/**
 * Qui je suis (`couche`) et ce que je peux atteindre (`masque`).
 *
 * À ne pas confondre avec les douze couches de dessin du contrat : celles-ci
 * décident qui touche qui, celles-là dans quel ordre on peint. Elles n'ont ni la
 * même cardinalité ni la même durée de vie.
 */
export const COUCHE_COLLISION = {
  JOUEUR: 1,
  ENNEMI: 2,
  TIR_JOUEUR: 4,
  TIR_ENNEMI: 8,
  SOUFFLE: 16,
  RAMASSABLE: 32,
  // 64 et 128 réservés
} as const;

export const EFFET = {
  DEGATS: 0,
  RAMASSAGE: 1,
} as const;

/** L'état d'un projectile qui a rencontré une entité, distinct de l'impact décor. */
export const ETAT_IMPACT_ENTITE = 2;

// ─── Les boîtes ─────────────────────────────────────────────────────────────

/**
 * Une silhouette : la posture ou l'archétype qui décide des deux boîtes.
 *
 * Elle se lit dans le canal `anim`, qui est déjà l'index d'animation. Quand
 * l'atlas de boîtes par image d'animation existera, il remplacera la table
 * ci-dessous et **rien d'autre** : les deux lectures sont le seul point de
 * contact, les boucles de croisement ne le sauront pas.
 */
export const SILHOUETTE = {
  AUCUNE: 0,
  JOUEUR_DEBOUT: 1,
  JOUEUR_ACCROUPI: 2,
  JOUEUR_COUCHE: 3,
  BALLE_JOUEUR: 4,
  FANTASSIN: 5,
  TOURELLE: 6,
  BALLE_ENNEMIE: 7,
  SOUFFLE: 8,
  RAMASSABLE: 9,
  /** Le guetteur replié derrière son bloc : deux fois plus dur à toucher. */
  GUETTEUR_TAPI: 10,
  /** Le guetteur dressé, c'est-à-dire la fenêtre de riposte du joueur. */
  GUETTEUR_DEBOUT: 11,
} as const;

export const NB_SILHOUETTES = 12;

/** Décalages dans le bloc de huit d'une silhouette. */
export const HURT = 0;
export const HIT = 4;

/**
 * Huit entiers par silhouette : `hurt(x, y, l, h)` puis `hit(x, y, l, h)`.
 *
 * Coordonnées relatives au pivot — le **milieu des pieds** — pour une entité
 * tournée vers la droite, `y` vers le bas. Une largeur nulle veut dire que la
 * silhouette n'a pas cette boîte : une balle ne reçoit pas, une tourelle ne
 * donne pas au contact.
 *
 * Deux valeurs demandent une justification, parce qu'elles s'écartent du
 * tableau de la spécification :
 *
 * 1. **La `hurt` couchée fait six pixels de haut et non cinq.** À cinq, le
 *    seuil de traversée du couple « tir ennemi × joueur couché » tombe à
 *    5 + 4 = 9 px par image, sous le plafond de 10 posé par l'arbitrage : une
 *    balle ennemie tirée en diagonale sauterait par-dessus un joueur à plat
 *    ventre sans jamais le voir. Le tableau d'origine n'avait regardé que la
 *    posture accroupie. Six pixels ramènent le seuil à exactement 10, et un
 *    test le tient.
 * 2. **Le joueur a une `hit`**, qui est sa portée de ramassage. Elle vaut
 *    aujourd'hui les mêmes nombres que son corps, mais c'est une coïncidence de
 *    réglage et non une identité : elles sont deux entrées distinctes de la
 *    table, et elles divergeront le jour où l'on voudra ramasser d'un peu plus
 *    loin qu'on ne se cogne.
 */
export const BOITES = Int16Array.of(
  // AUCUNE
  0, 0, 0, 0, 0, 0, 0, 0,
  // JOUEUR_DEBOUT — hurt sans la tête, sans les pieds, sans l'arme
  -4, -18, 8, 14, -6, -22, 12, 22,
  // JOUEUR_ACCROUPI
  -4, -10, 8, 8, -6, -12, 12, 12,
  // JOUEUR_COUCHE
  -6, -6, 12, 6, -10, -8, 20, 8,
  // BALLE_JOUEUR — ne reçoit rien
  0, 0, 0, 0, -3, -3, 6, 6,
  // FANTASSIN — sa hurt déborde son corps de 2 px de chaque côté
  -9, -26, 18, 26, -7, -22, 14, 22,
  // TOURELLE — ne donne pas au contact
  -10, -20, 20, 20, 0, 0, 0, 0,
  // BALLE_ENNEMIE
  0, 0, 0, 0, -2, -2, 4, 4,
  // SOUFFLE — ne reçoit rien, et ne meurt pas au contact
  0, 0, 0, 0, -32, -40, 64, 64,
  // RAMASSABLE
  -6, -12, 12, 12, 0, 0, 0, 0,
  // GUETTEUR_TAPI — replié derrière son bloc, aucune hit : il est perché
  -6, -12, 12, 12, 0, 0, 0, 0,
  // GUETTEUR_DEBOUT — dressé, il double sa hurt ; toujours aucune hit
  -10, -20, 20, 20, 0, 0, 0, 0,
);

/**
 * Écrit `x, y, l, h` en pixels monde dans `sortie[o..o+3]`, miroir compris.
 *
 * Renvoie faux quand la silhouette n'a pas cette boîte — et n'écrit alors rien,
 * pour qu'une lecture ratée ne laisse pas les valeurs de la lecture précédente
 * passer pour les siennes.
 *
 * **Le miroir agit autour du pivot, pas autour de zéro** : `x' = −(x + l)`, et
 * non `x' = −x`. C'est le piège du premier jour, et il est invisible tant que
 * toutes les boîtes sont centrées — ce qui est justement le cas de toutes les
 * silhouettes du prototype. Il se déclarerait au premier coup de poing.
 */
export function lireBoite(
  m: Monde,
  i: number,
  quelle: number,
  sortie: Int16Array,
  o: number,
): boolean {
  const base = m.c.anim[i]! * 8 + quelle;
  const l = BOITES[base + 2]!;
  const h = BOITES[base + 3]!;
  if (l <= 0 || h <= 0) return false;
  const x = BOITES[base]!;
  sortie[o] = (m.c.x[i]! >> SUB) + (m.c.regard[i]! < 0 ? -(x + l) : x);
  sortie[o + 1] = (m.c.y[i]! >> SUB) + BOITES[base + 1]!;
  sortie[o + 2] = l;
  sortie[o + 3] = h;
  return true;
}

/**
 * Chevauchement de deux rectangles en pixels entiers.
 *
 * Les bornes sont exclues à droite et en bas : deux boîtes exactement
 * adjacentes ne se touchent pas, un pixel commun suffit à toucher. Cette
 * frontière-là n'est pas négociable après coup — c'est elle qui décide si un
 * joueur qui frôle est mort ou vivant, et un demi-pixel de flou se ressent.
 */
export function chevauchent(
  ax: number,
  ay: number,
  al: number,
  ah: number,
  bx: number,
  by: number,
  bl: number,
  bh: number,
): boolean {
  return ax < bx + bl && bx < ax + al && ay < by + bh && by < ay + ah;
}

// ─── Le croisement ──────────────────────────────────────────────────────────

/**
 * Le sur-ensemble de candidats d'une couche, dans l'ordre d'index.
 *
 * Alloué une fois au chargement, jamais par image. C'est la phase large du
 * prototype, réduite à ce qu'elle doit être ; le jour où un profileur montrerait
 * plus d'une milliseconde ici, une grille uniforme se substituerait **à cette
 * boucle et à elle seule**, à deux conditions qu'elle devrait tenir : renvoyer
 * un sur-ensemble sans faux négatif, et respecter l'ordre croissant d'index.
 */
const cibles = new Int32Array(NB_ENTITES);

/** Le tampon de paires en contient 256 : deux mots chacune. */
const MAX_PAIRES = NB_ENTITES;

/** Ce qui meurt au contact. Un souffle et un ennemi, eux, traversent leur cible. */
const COUCHES_PROJECTILE = COUCHE_COLLISION.TIR_JOUEUR | COUCHE_COLLISION.TIR_ENNEMI;

/**
 * Hitstop d'une victime blessée mais vivante, en images.
 *
 * Il vit **ici**, dans le seul fichier qui sache qu'une boîte vient d'en
 * toucher une autre — et non dans `impact.ts`, qui importe déjà celui-ci et ne
 * pourrait donc pas être importé en retour. Le plancher perceptible est de
 * 1,2 image (20 ms) : deux est le premier chiffre entier qui se sent.
 */
export const GEL_TOUCHE = 2;

/**
 * Un croisement bipartite. Renvoie le nombre de paires retenues, laissées
 * lisibles dans `m.paires` pour les tests et le débogage.
 *
 * Une cible est écartée si elle est morte, si elle est encore invulnérable, si
 * la couche de l'attaquant ne la vise pas, ou si elle est le **propriétaire** de
 * l'attaquant — c'est ce dernier point qui empêche une balle de tuer son tireur
 * et une grenade son lanceur.
 */
export function croiser(
  m: Monde,
  coucheAttaquant: number,
  masqueCible: number,
  effet: number,
): number {
  const c = m.c;
  const image = m.s[SCA.numeroImage]!;

  let nbCibles = 0;
  for (let t = 0; t < NB_ENTITES; t += 1) {
    if (c.genre[t] === GENRE.LIBRE) continue;
    if ((c.drapeaux[t]! & DRAPEAU.MORT) !== 0) continue;
    if ((c.couche[t]! & masqueCible) === 0) continue;
    if (image < c.invulnJusqua[t]!) continue;
    cibles[nbCibles] = t;
    nbCibles += 1;
  }
  if (nbCibles === 0) return 0;

  // Les huit premiers entiers du brouillon : la `hit` de l'attaquant, puis la
  // `hurt` de la cible. Rien n'est alloué, et rien ne survit à l'appel.
  const b = m.boitesLues;
  let nbPaires = 0;
  for (let a = 0; a < NB_ENTITES && nbPaires < MAX_PAIRES; a += 1) {
    if (c.genre[a] === GENRE.LIBRE) continue;
    if ((c.drapeaux[a]! & DRAPEAU.MORT) !== 0) continue;
    if ((c.couche[a]! & coucheAttaquant) === 0) continue;
    if (!lireBoite(m, a, HIT, b, 0)) continue;

    const masque = c.masque[a]!;
    const proprietaire = c.proprietaire[a]!;
    for (let k = 0; k < nbCibles && nbPaires < MAX_PAIRES; k += 1) {
      const t = cibles[k]!;
      if (t === a) continue;
      if ((masque & c.couche[t]!) === 0) continue;
      if (proprietaire !== 0 && proprietaire === (t | (c.generation[t]! << SUB))) continue;
      if (!lireBoite(m, t, HURT, b, 4)) continue;
      if (!chevauchent(b[0]!, b[1]!, b[2]!, b[3]!, b[4]!, b[5]!, b[6]!, b[7]!)) continue;
      m.paires[nbPaires * 2] = a;
      m.paires[nbPaires * 2 + 1] = t;
      nbPaires += 1;
    }
  }

  // Seconde passe. Séparer la collecte de l'application est ce qui rend le
  // résultat indépendant de l'ordre : sans elle, la première cible touchée
  // marquerait la balle morte et la seconde s'en sortirait.
  for (let k = 0; k < nbPaires; k += 1) {
    const a = m.paires[k * 2]!;
    const t = m.paires[k * 2 + 1]!;
    if (effet === EFFET.DEGATS) {
      c.pv[t] = c.pv[t]! - c.degats[a]!;
      if (c.pv[t]! <= 0) c.drapeaux[t] = c.drapeaux[t]! | DRAPEAU.MORT;
      // **Le hitstop de la victime blessée, et non tuée.** `GEL_TOUCHE` était
      // déclaré, documenté, testé unitairement — et appelé de nulle part : rien
      // ne se passait quand une balle touchait un guetteur sans l'abattre, ni
      // arrêt sur image, ni bruit, ni recul. Deux des trois balles nécessaires
      // à le tuer ne produisaient donc **aucun signal**, et le joueur ne savait
      // pas s'il visait juste. Deux images, jamais sur le joueur — l'invariant
      // « le gel d'un joueur vaut toujours zéro » est du contrat, pas du goût.
      if (c.pv[t]! > 0 && c.genre[t] !== GENRE.JOUEUR) {
        const jusqua = image + GEL_TOUCHE;
        if (jusqua > c.gelJusqua[t]!) c.gelJusqua[t] = jusqua;
      }
      if ((c.couche[a]! & COUCHES_PROJECTILE) !== 0) {
        c.drapeaux[a] = c.drapeaux[a]! | DRAPEAU.MORT;
        c.etat[a] = ETAT_IMPACT_ENTITE;
      }
    } else {
      // Le ramassage consomme l'objet ; ce qu'il donne appartient à qui possède
      // les armes et les vies, pas à la boucle de collision.
      c.drapeaux[t] = c.drapeaux[t]! | DRAPEAU.MORT;
    }
  }

  return nbPaires;
}

/**
 * Les cinq questions, dans un ordre figé.
 *
 * L'ordre compte : les tirs se résolvent avant le contact, sinon un ennemi
 * abattu dans l'image tuerait encore le joueur qu'il touche. Et le ramassage
 * vient en dernier, pour qu'on ne ramasse pas une vie dans l'image où l'on
 * meurt.
 */
export function resoudreCombat(m: Monde): void {
  croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS);
  croiser(m, COUCHE_COLLISION.TIR_ENNEMI, COUCHE_COLLISION.JOUEUR, EFFET.DEGATS);
  croiser(m, COUCHE_COLLISION.ENNEMI, COUCHE_COLLISION.JOUEUR, EFFET.DEGATS);
  croiser(
    m,
    COUCHE_COLLISION.SOUFFLE,
    COUCHE_COLLISION.ENNEMI | COUCHE_COLLISION.JOUEUR,
    EFFET.DEGATS,
  );
  croiser(m, COUCHE_COLLISION.JOUEUR, COUCHE_COLLISION.RAMASSABLE, EFFET.RAMASSAGE);
}
