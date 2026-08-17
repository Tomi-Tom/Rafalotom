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
import { DECALAGE_TUILE, drapeauTuile, TUILE_DRAPEAU, type Decor } from './decor.js';
import { DRAPEAU, GENRE, SCA, type Monde } from './entites.js';
import {
  appliquerTransition,
  CHAMP,
  ETAT,
  entiteDe,
  indice,
  LIGNE,
  SIGNAL,
  type Joueurs,
} from './joueur.js';
import { SUB, UN } from './reglages.js';

// ─── Le réglage du retour de coup ───────────────────────────────────────────

/**
 * Réexport : le hitstop de la victime blessée est **posé et appliqué** par
 * `combat.ts`, qui est le seul à voir un croisement de boîtes. Il se relit ici
 * parce que c'est ici qu'on parle du retour de coup, et parce qu'une valeur
 * n'existe qu'une fois dans le dépôt.
 */
export { GEL_TOUCHE } from './combat.js';

/** Hitstop d'une victime tuée. Le plancher de Vlambeer est à 1,2 image ; on relève. */
export const GEL_MORT = 3;

/**
 * Les doses de traumatisme, cumulatives, en Q24.8 de « un » traumatisme.
 *
 * **Elles étaient calculées pour un modèle linéaire et lues par un modèle
 * quadratique, et le résultat était zéro pixel.** Le rendu applique
 * `amplitude = 4 × trauma² / 255²`, donc il faut `trauma ≥ 128` pour obtenir
 * ne serait-ce qu'**un** pixel de secousse. À 38, abattre un homme secouait
 * l'écran de 0,08 px — c'est-à-dire de rien du tout, à chaque fois, depuis le
 * premier jour. La grenade à 64 valait 0,25 px : rien non plus. Seule la mort
 * du joueur, à 128, franchissait le seuil, et de justesse : un pixel.
 *
 * Les doses sont donc reposées **en lisant la courbe qui les consomme**, et
 * elles n'ont plus rien d'arbitraire :
 *
 * | Dose | Amplitude | Images au-dessus de 1 px |
 * |---|---|---|
 * | 150 (homme abattu) | 1 px | 5 |
 * | 200 (grenade) | 2 px | 15 |
 * | 255 (mort du joueur) | 4 px | 32 |
 *
 * C'est la seule correction de ce lot qu'on entend avant de la voir : le tir
 * avait déjà son bruitage, il lui manquait la seule chose qui distingue une
 * balle qui touche d'une balle qui passe.
 */
export const TRAUMA_GROS_ENNEMI = 150;
/** 255 et non 256 : la file d'événements porte la force sur un octet. */
export const TRAUMA_MORT_JOUEUR = 255;

/** Borné à un : au-delà, le modèle `trauma²` du rendu n'a plus de sens. */
export const TRAUMA_MAX = UN;

/**
 * 8 par image, et non 5.
 *
 * Les doses ayant triplé, la décroissance doit suivre, sinon deux hommes
 * abattus coup sur coup laissent l'écran trembler une demi-seconde et la
 * secousse cesse de désigner un évènement. À 8, une dose d'homme abattu est
 * éteinte en dix-neuf images et la mort du joueur en trente-deux.
 */
export const TRAUMA_DECROISSANCE = 8;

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

/**
 * Le même empilement, depuis une position **monde** en Q24.8.
 *
 * Le contrat est explicite — « position en pixels d'**écran**, pour la
 * spatialisation et les effets » — et les quatre points d'émission poussaient
 * pourtant un `x` monde. Le client, lui, panoramique le son sur `x − 160` :
 * cinq mille pixels de couloir donnaient donc un tir toujours plein à droite,
 * et un défaut qu'on n'entend qu'au casque, en jouant, cinq minutes après avoir
 * cru le branchement terminé.
 *
 * La soustraction se fait ici et pas dans le client, pour la raison qui vaut
 * partout ailleurs dans ce moteur : un calcul laissé au client est un calcul
 * qui n'est pas testé.
 */
export function pousserAuCadre(
  m: Monde,
  f: FileEvenements,
  type: number,
  xQ: number,
  yQ: number,
  force: number,
): boolean {
  return pousser(
    f,
    type,
    (xQ - m.s[SCA.cameraX]!) >> SUB,
    (yQ - m.s[SCA.cameraY]!) >> SUB,
    force,
  );
}

/**
 * Les signaux du personnage qui ont un bruitage, versés dans la file.
 *
 * `CHAMP.SIGNAUX` est un masque de bits remis à zéro en tête de `pasJoueur` : il
 * sert aux couches qui s'enchaînent **dans** l'image et n'alloue rien. La file,
 * elle, sort de la simulation. Les deux existaient déjà ; personne ne les
 * reliait, et le saut — le seul des six bruitages qui n'ait aucun autre
 * émetteur — était donc muet. Un jeu où l'on saute deux cents fois par
 * traversée sans un bruit, ça ne se voit dans aucun test et ça s'entend à la
 * première seconde.
 *
 * **Ni `COUP`, ni `MORT` ici** : `pasImpact` les publie lui-même, avec la dose
 * de traumatisme qui va avec, et les republier doublerait le son. On ne prend
 * que ce dont personne d'autre n'est l'auteur.
 *
 * La dose vaut zéro : un saut ne secoue pas l'écran. Le champ `force` est
 * partagé entre l'intensité du son et la dose de secousse, et le client cumule
 * la seconde — une valeur non nulle ferait trembler l'image à chaque bond.
 */
export function pousserSignauxJoueur(
  m: Monde,
  jo: Joueurs,
  j: number,
  file: FileEvenements | null,
): void {
  if (file === null) return;
  const signaux = jo.mots[indice(CHAMP.SIGNAUX, j)]!;
  if ((signaux & SIGNAL.SAUT) === 0) return;
  const i = entiteDe(jo, j);
  pousserAuCadre(m, file, EVENEMENT.saut, m.c.x[i]!, m.c.y[i]!, 0);
}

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

// ─── Le flash blanc ─────────────────────────────────────────────────────────

/**
 * Ce que le flash ajoute au hitstop, en images.
 *
 * **Le flash n'a pas de durée à lui : il a celle du gel, plus cette rallonge.**
 * Deux images sur un blessé et trois sur un tué donnent donc six et sept, et le
 * jour où l'un des deux hitstops bouge, le blanc suit sans qu'on ait à s'en
 * souvenir. C'est la seule façon d'éviter le défaut classique — un flash réglé
 * une fois, un hitstop réglé une autre, et les deux qui cessent de parler du
 * même évènement.
 *
 * La rallonge existe parce que **pendant le gel, l'image ne bouge pas**. Un
 * blanc posé sur une image arrêtée ne dit pas « ça vient d'arriver » ; ce sont
 * les images d'après, celles où la victime repart, qui font lire le coup.
 *
 * Quatre, et le nombre n'est pas tiré au sort : c'est `1 << DECALAGE_CLIGNOTEMENT`,
 * la demi-période du clignotement de réapparition. C'est la plus courte durée
 * dont ce jeu ait déjà la preuve à l'écran qu'elle se voit — quatre images
 * allumé, quatre éteint, et personne n'a jamais eu de mal à lire le
 * clignotement. En prendre une cinquième serait inventer une durée de plus.
 */
export const RALLONGE_FLASH = 1 << DECALAGE_CLIGNOTEMENT;

/**
 * Vrai si l'entité `i` doit se dessiner en blanc à cette image.
 *
 * **Aucun canal n'a été ajouté pour ça.** `gelJusqua` est déjà un numéro d'image
 * absolu posé exactement là où un coup est porté — par `croiser` sur la victime
 * blessée, par `geler` sur l'agresseur d'une mort — et il n'existe pas de
 * seconde source de vérité à tenir d'accord avec la première. L'état simulé ne
 * grossit pas d'un mot, et la somme de contrôle ne bouge pas.
 *
 * Le test `g !== 0` n'est pas de la prudence : `gelJusqua` vaut zéro tant que
 * rien n'a touché l'entité, et `image < 0 + 4` serait vrai aux quatre premières
 * images de la partie. Tout l'écran naîtrait blanc, une fois, au démarrage.
 */
export function enFlash(m: Monde, i: number): boolean {
  const g = m.c.gelJusqua[i]!;
  if (g === 0) return false;
  return m.s[SCA.numeroImage]! < g + RALLONGE_FLASH;
}

/**
 * Le flash du joueur, qui n'a pas de gel dont l'accrocher.
 *
 * L'invariant du domaine lui interdit le hitstop ; il ne lui reste donc que la
 * rallonge, quatre images, et c'est exactement ce qu'il faut : il meurt en un
 * coup, le blanc **annonce** la mort au lieu de la raconter. Sans lui, la seule
 * chose qui signalait sa propre mort était la secousse — c'est-à-dire un
 * évènement qui ne désigne personne.
 *
 * L'ancrage est `etatDepuis`, l'autre compteur d'images absolu déjà présent dans
 * l'entité, posé par `appliquerTransition` à l'image même du coup.
 */
export function joueurEnFlash(m: Monde, i: number): boolean {
  if (m.c.etat[i]! !== ETAT.TOUCHE) return false;
  return m.s[SCA.numeroImage]! - m.c.etatDepuis[i]! < RALLONGE_FLASH;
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
 * Le vide sous la carte, qui tue.
 *
 * `decor.ts` pose la règle depuis le premier jour — « ciel libre en haut, vide
 * mortel en bas », et `drapeauTuile` rend fidèlement `TUILE_DRAPEAU.MORTEL` sous
 * la dernière rangée. **Personne ne le lisait.** Aucun autre fichier du moteur
 * n'importait ce drapeau : `physique.ts` ne regarde que `SOLIDE`. Un joueur qui
 * rate l'un des deux trous du couloir tombait donc indéfiniment, à seize pixels
 * par image, pendant que la caméra continuait de le suivre en abscisse : plus
 * de sol, plus de mort, plus de réapparition, et une partie qu'il faut recharger
 * à la main. C'est le seul défaut du lot qu'aucun des cinq cents tests ne
 * pouvait attraper — ils ne font jamais tomber personne.
 *
 * On lit la tuile de l'**origine**, c'est-à-dire du milieu des pieds : c'est le
 * repère de tout le moteur, et c'est le point dont `physique.ts` teste déjà
 * l'appui.
 */
export function dansLeVide(m: Monde, d: Decor, i: number): boolean {
  const tx = (m.c.x[i]! >> SUB) >> DECALAGE_TUILE;
  const ty = (m.c.y[i]! >> SUB) >> DECALAGE_TUILE;
  return (drapeauTuile(d, tx, ty) & TUILE_DRAPEAU.MORTEL) !== 0;
}

/**
 * Un coup encaissé, ou rien. Renvoie l'index de l'agresseur, ou `-1`.
 *
 * L'invulnérabilité est testée **après** la décrémentation de l'étape 2 : à un,
 * elle protège encore ; à zéro, elle ne protège plus. C'est ce qui rend la borne
 * observable — prendre un coup avec `invuln = 2` ne fait rien et le fait
 * descendre à un, avec `invuln = 1` il fait passer en `Touche`.
 *
 * **Le vide passe avant l'invulnérabilité, et il n'a pas d'agresseur.** Une
 * invulnérabilité protège d'une balle, pas d'une chute hors de la carte : sinon
 * un joueur qui manque son saut dans les soixante images qui suivent sa
 * réapparition tomberait le temps qu'elle s'épuise, sans plus jamais revenir
 * dans le cadre. Le retour reste `-1` — il n'y a personne à geler.
 */
export function pasImpact(
  m: Monde,
  d: Decor,
  jo: Joueurs,
  j: number,
  file: FileEvenements | null,
): number {
  const c = m.c;
  const i = entiteDe(jo, j);
  const etat = c.etat[i]!;
  if (etat === ETAT.TOUCHE || etat === ETAT.MORT) return -1;

  if (dansLeVide(m, d, i)) {
    appliquerTransition(m, jo, j, LIGNE.DEGAT);
    if (file !== null) {
      pousserAuCadre(m, file, EVENEMENT.mort, c.x[i]!, c.y[i]!, TRAUMA_MORT_JOUEUR);
    }
    return -1;
  }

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
    pousserAuCadre(m, file, EVENEMENT.mort, c.x[i]!, c.y[i]!, TRAUMA_MORT_JOUEUR);
    pousserAuCadre(m, file, EVENEMENT.impact, c.x[i]!, c.y[i]!, TRAUMA_MORT_JOUEUR);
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
