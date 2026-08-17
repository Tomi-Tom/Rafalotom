/**
 * Le personnage jouable : sept entiers d'état, douze transitions ordonnées.
 *
 * Trois décisions structurent ce fichier, et elles se paient toutes le premier
 * jour ou jamais.
 *
 * 1. **L'état est un entier, et les transitions sont une table.** Pas un
 *    pointeur de fonction, pas une chaîne : un entier entre dans l'instantané
 *    et dans l'empreinte sans cérémonie, et une table se relit dans l'ordre —
 *    donc « la première ligne dont la garde est vraie l'emporte » est une
 *    propriété du code, pas une convention qu'on se rappelle.
 * 2. **Les tolérances sont des compteurs d'images.** Coyote, tampon de saut,
 *    tampon de tir : jamais des millisecondes. Un compteur se teste à la borne
 *    — six passe, sept échoue — et c'est le seul test qui prouve qu'on a le bon
 *    nombre. Une durée en millisecondes ne se teste qu'approximativement, donc
 *    ne se teste pas.
 * 3. **Les vitesses de saut sont des multiples entiers de la gravité.**
 *    `V_SAUT = -18 × GRAVITE_MONTEE` : « dix-huit images de montée » est
 *    littéralement vrai, et le reste — apex, temps de vol, hauteur du saut
 *    coupé — tombe de l'intégration discrète, pas d'une formule continue.
 *
 * **L'ordre d'exécution fait partie de la spécification.** Il est numéroté dans
 * `pasJoueur` de 1 à 9 ; les étapes 10 (tir, grenade) et 11 (dégâts) vivent dans
 * `tir.ts` et `impact.ts`, appelées dans cet ordre par la boucle :
 *
 *     pasJoueur → pasTir → pasProjectiles → pasImpact → resoudreCombat → purger
 *
 * `pasJoueur` **déplace lui-même** le joueur (étape 8). La boucle ne doit donc
 * pas repasser `deplacerTout` sur lui : il bougerait deux fois par image.
 */

import { BIT, FRONT } from './contrat.js';
import { COUCHE_COLLISION, SILHOUETTE } from './combat.js';
import {
  IGNORE_TRAVERSABLE,
  positionLibre,
  type Decor,
} from './decor.js';
import {
  creerEntite,
  DRAPEAU,
  GENRE,
  indexDe,
  SCA,
  type Monde,
} from './entites.js';
import { MASQUE_MAINTIEN } from './entrees.js';
import { deplacerActeur } from './physique.js';
import { VISEE_CANON } from './pose.js';
import {
  INVULN_REAPPARITION,
  JOUEURS_MAX,
  SUB,
  UN,
  VY_MAX_JOUEUR,
} from './reglages.js';

// ─── Les sept états ─────────────────────────────────────────────────────────

/**
 * L'alphabet est le même que celui du pantin (`ETAT_POSE`), et ce n'est pas une
 * coïncidence : le pantin est la face dessinable de cette machine. Un test fige
 * l'égalité des deux, pour que le jour où l'on ajoute la position couchée on ne
 * puisse pas l'ajouter d'un seul côté.
 */
export const ETAT = {
  REPOS: 0,
  COURSE: 1,
  SAUT: 2,
  CHUTE: 3,
  ACCROUPI: 4,
  TOUCHE: 5,
  MORT: 6,
} as const;

export const NB_ETATS = 7;

// ─── Les onze orientations de visée ─────────────────────────────────────────

/**
 * Onze codes, aucun angle, aucun `atan2`.
 *
 * Les codes 0 et 9 visent tous deux vers le haut : ils diffèrent par le sens du
 * corps. C'est de cette distinction que sortent gratuitement les vingt images
 * d'animation qu'on n'a pas à dessiner — et c'est aussi la raison pour laquelle
 * `TABLE_VISEE` fait soixante-quatre octets et non trente-deux.
 */
export const ORIENTATION = {
  HAUT_DROITE: 0,
  HAUT_DIAG_DROITE: 1,
  DROITE: 2,
  BAS_DIAG_DROITE: 3,
  ACCROUPI_DROITE: 4,
  ACCROUPI_GAUCHE: 5,
  BAS_DIAG_GAUCHE: 6,
  GAUCHE: 7,
  HAUT_DIAG_GAUCHE: 8,
  HAUT_GAUCHE: 9,
  BAS_VERTICAL: 10,
} as const;

export const NB_ORIENTATIONS = 11;

/** Sélecteur de ligne : quatre lignes de seize colonnes. */
export const LIGNE_VISEE = {
  SOL_DROITE: 0,
  SOL_GAUCHE: 1,
  AIR_DROITE: 2,
  AIR_GAUCHE: 3,
} as const;

/**
 * Soixante-quatre octets : `ligne << 4 | quartet`, avec
 * `quartet = droite | gauche<<1 | haut<<2 | bas<<3`.
 *
 * Quatre règles y sont encodées, et aucune n'est ailleurs :
 *
 * 1. **Bas au sol vaut accroupi**, jamais tir vers le bas : les codes 3, 6 et
 *    10 n'apparaissent dans aucune ligne « sol ».
 * 2. **Haut bat Bas** sur les paires contradictoires (colonne 12).
 * 3. **Gauche + Droite garde le sens courant** (colonne 3) — d'où la différence
 *    entre la ligne 0 (`2`) et la ligne 1 (`7`) sur cette même colonne.
 * 4. **Aucun index ne renvoie rien.** Les soixante-quatre entrées existent, y
 *    compris les combinaisons physiquement improbables : une table à trous se
 *    paie en `undefined` au pire moment.
 */
export const TABLE_VISEE: Readonly<Uint8Array> = Uint8Array.of(
  // ligne 0 — au sol, corps tourné à DROITE
  //  ·   R   G  RG   H  HR  HG HRG   B  BR  BG BRG  BH BHR BHG   ·
  2, 2, 7, 2, 0, 1, 8, 0, 4, 4, 5, 4, 0, 1, 8, 0,
  // ligne 1 — au sol, corps tourné à GAUCHE
  7, 2, 7, 7, 9, 1, 8, 9, 5, 4, 5, 5, 9, 1, 8, 9,
  // ligne 2 — en l'air, corps tourné à DROITE
  2, 2, 7, 2, 0, 1, 8, 0, 10, 3, 6, 10, 0, 1, 8, 0,
  // ligne 3 — en l'air, corps tourné à GAUCHE
  7, 2, 7, 7, 9, 1, 8, 9, 10, 3, 6, 10, 9, 1, 8, 9,
);

/**
 * Les onze orientations projetées sur les cinq visées canoniques du pantin.
 *
 * Le pantin est toujours calculé face à l'avant : viser à gauche en étant tourné
 * à droite — le cas du verrouillage — lui est indiscernable de viser devant. La
 * **balle**, elle, part bien à gauche : c'est `TABLE_TIR` qui décide de sa
 * vitesse, pas le dessin. La réserve est assumée et elle est visible ici.
 */
export const VISEE_CANON_PAR_ORIENTATION: Readonly<Int32Array> = Int32Array.of(
  VISEE_CANON.HAUT,
  VISEE_CANON.HAUT_AVANT,
  VISEE_CANON.AVANT,
  VISEE_CANON.BAS_AVANT,
  VISEE_CANON.AVANT,
  VISEE_CANON.AVANT,
  VISEE_CANON.BAS_AVANT,
  VISEE_CANON.AVANT,
  VISEE_CANON.HAUT_AVANT,
  VISEE_CANON.HAUT,
  VISEE_CANON.BAS,
);

// ─── Le réglage du mouvement ────────────────────────────────────────────────

/**
 * `+0,296875 px/img²`. La valeur visée était 0,296 ; elle est arrondie au
 * 1/256 supérieur pour la seule raison qui vaille : que `V_SAUT` en soit un
 * multiple entier.
 */
export const GRAVITE_MONTEE = 76;

/**
 * **Exactement le double de la montée.** `× 2` et non `× 1,6`.
 *
 * À 122, la chute prenait dix-sept images pour dix-huit de montée : le saut
 * était presque symétrique, donc il traînait. Trente-sept images de vol, c'est
 * plus de six dixièmes de seconde pendant lesquelles un jeu qui tue en un coup
 * ne vous rend pas la main. Le doublement ramène la chute à quatorze images
 * sans toucher à l'apogée (45,6 px) : on monte pareil, on retombe comme une
 * pierre — l'asymétrie est une affordance de contrôle, et la sous-doser
 * revenait à ne pas l'avoir.
 */
export const GRAVITE_DESCENTE = 2 * GRAVITE_MONTEE;

/**
 * `-1368`, et il est écrit comme un produit exprès.
 *
 * Dix-huit images de montée pleine n'est pas une approximation : la vitesse
 * s'annule exactement à la dix-huitième addition de gravité. Écrire `-1368` en
 * clair laisserait la relation se perdre au premier réglage.
 */
export const V_SAUT = -18 * GRAVITE_MONTEE;

/** `-760` : dix images de montée restantes, soit 42 % de la hauteur maximale. */
export const V_SAUT_COUPE = -10 * GRAVITE_MONTEE;

/**
 * La fenêtre de flottement au sommet : sous **un demi**-pixel par image, la
 * gravité est divisée par deux.
 *
 * Une seule gravité, décalée d'un bit — pas de troisième constante. Le décalage
 * est exact en Q24.8.
 *
 * Le seuil valait `UN`, et la spécification lui prêtait « +5 images » au
 * sommet. Compté sur la simulation, il en offrait **onze** : la fenêtre
 * `|vy| < 1 px/image` est traversée à demi-gravité des deux côtés, ce qui
 * double sa largeur apparente. Onze images de planement au sommet d'un saut de
 * trente-sept, ça ne s'appelle plus une fenêtre de correction, ça s'appelle
 * flotter. À `UN >> 1` on en garde **quatre** — assez pour rattraper une
 * trajectoire, trop peu pour qu'on sente le personnage suspendu.
 */
export const SEUIL_FLOTTEMENT = UN >> 1;

/**
 * 3,00 px/image — 180 px/s. Aucune accélération, aucune friction, aucun reste
 * sous-pixel : c'est toujours un entier de pixels par image.
 *
 * Elle valait 2,00, héritée du désassemblage de 1988 (1 px/image) simplement
 * doublé. Ce doublement n'a jamais été jugé à l'écran, et à 320 px de large il
 * ne suffit pas : traverser le cadre prenait 2,67 s, et le couloir entier
 * 45 s de marche pure — 101 s en jeu, alors que la porte du prototype vise
 * 60 à 90 s. On avançait sans jamais avoir l'impression de courir.
 *
 * À 3,00 le cadre se traverse en 1,78 s et le couloir tombe à 30 s de marche.
 * Trois et pas 2,5 : un demi-pixel par image ferait alterner les pas de 2 et
 * 3 px à l'écran, et cette alternance se voit à l'échelle entière ×4.
 */
export const MARCHE = 3 * UN;

/**
 * 1,50 px/image, la moitié — et le seul endroit du personnage où un demi-pixel
 * est acceptable : accroupi, on ne parcourt jamais assez de distance pour que
 * l'alternance 1-2 px devienne un défilement saccadé.
 */
export const MARCHE_ACCROUPI = MARCHE >> 1;

/** Le soubresaut à l'entrée dans `Touche`. Mise en scène, pas physique. */
export const V_POP_MORT = -2 * UN;

// ─── Les tolérances, en images ──────────────────────────────────────────────

/**
 * Six images de grâce après avoir quitté un rebord.
 *
 * Six et pas trois : la latence bout-en-bout du navigateur — sondage de manette
 * à la fréquence d'affichage, composition, écran — est de trois à cinq images.
 * Six (100 ms) l'absorbe sans que le joueur perçoive un décalage. C'est une
 * marge, pas un cadeau.
 */
export const COYOTE = 6;

/** Même raison, même nombre, de l'autre côté du saut. */
export const TAMPON_SAUT = 6;

export const TAMPON_TIR = 4;
export const TAMPON_GRENADE = 4;

export const IMAGES_TOUCHE = 12;
export const IMAGES_MORT = 48;
export const VIES_INITIALES = 3;

/** Les grenades rendues à chaque vie. Valeur canonique du genre. */
export const GRENADES_A_LA_REPRISE = 10;

/** Un coup tue. C'est le contrat du genre, et il rend chaque balle signifiante. */
export const PV_JOUEUR = 1;

// ─── Les boîtes ─────────────────────────────────────────────────────────────

export const BOITE_LARGEUR = 12;
export const BOITE_HAUTEUR_DEBOUT = 22;
export const BOITE_HAUTEUR_ACCROUPI = 12;

// ─── La structure de tableaux du joueur ─────────────────────────────────────

/**
 * Les compteurs du joueur, hors des vingt-six canaux d'entité.
 *
 * Ils n'y entrent pas parce qu'ils n'appartiennent qu'au joueur : ajouter
 * quatorze canaux au bassin de deux cent cinquante-six entités pour deux
 * joueurs coûterait quatorze mille mots pour en utiliser vingt-huit. La
 * disposition est canal-majeur, comme le bassin, pour la même raison — un
 * `.set` suffit à tout copier.
 */
export const CHAMP = {
  /** `index | generation << 8` de l'entité portante. */
  ID: 0,
  SENS: 1,
  ORIENTATION: 2,
  AU_SOL: 3,
  COYOTE: 4,
  TAMPON_SAUT: 5,
  TAMPON_TIR: 6,
  TAMPON_GRENADE: 7,
  RECHARGE_TIR: 8,
  INVULN: 9,
  CHRONO_ETAT: 10,
  VIES: 11,
  GRENADES: 12,
  BALLES_VIVES: 13,
  GRENADES_VIVES: 14,
  AMORCE_GRENADE: 15,
  VERROU_ACTIF: 16,
  FLASH_BOUCHE: 17,
  REPRISE_X: 18,
  REPRISE_Y: 19,
  /** Ce qui vient d'arriver, en bits. Remis à zéro en tête de chaque image. */
  SIGNAUX: 20,
} as const;

export const NB_CHAMPS = 21;

/**
 * Ce que l'image a produit, pour qui doit le sonoriser ou le dessiner.
 *
 * Un masque de bits plutôt qu'une file d'événements : la file existe pour le
 * client (`impact.ts`), celle-ci sert aux couches qui s'enchaînent dans la même
 * image et n'alloue rien du tout.
 */
export const SIGNAL = {
  SAUT: 1,
  ATTERRISSAGE: 2,
  TIR: 4,
  GRENADE: 8,
  COUP: 16,
  MORT: 32,
  REAPPARITION: 64,
} as const;

export interface Joueurs {
  readonly mots: Int32Array;
}

export const creerJoueurs = (): Joueurs => ({
  mots: new Int32Array(NB_CHAMPS * JOUEURS_MAX),
});

/** `mots[champ * JOUEURS_MAX + j]`. Canal-majeur, comme le bassin d'entités. */
export const indice = (champ: number, j: number): number => champ * JOUEURS_MAX + j;

export const lire = (jo: Joueurs, champ: number, j: number): number =>
  jo.mots[champ * JOUEURS_MAX + j]!;

export const ecrire = (jo: Joueurs, champ: number, j: number, v: number): void => {
  jo.mots[champ * JOUEURS_MAX + j] = v;
};

/** L'index d'emplacement de l'entité portante. */
export const entiteDe = (jo: Joueurs, j: number): number =>
  indexDe(jo.mots[CHAMP.ID * JOUEURS_MAX + j]!);

// ─── La table de transitions ────────────────────────────────────────────────

/**
 * Les gardes, en entiers.
 *
 * Un entier et non une fonction : c'est ce qui permet à la table d'être une
 * `Int32Array`, donc d'être lisible, comparable et figeable par un test — et
 * c'est ce qui interdit qu'une garde capture une variable au passage.
 */
export const GARDE = {
  CHRONO_TOUCHE: 0,
  MORT_AVEC_VIE: 1,
  MORT_SANS_VIE: 2,
  CONTACT_NUISIBLE: 3,
  SAUT_ARME: 4,
  VY_POSITIF: 5,
  AU_SOL: 6,
  HORS_SOL: 7,
  BAS_AU_SOL: 8,
  DEBOUT_LIBRE: 9,
  VX_NON_NUL: 10,
  VX_NUL: 11,
} as const;

/** Les effets de bord, en entiers, pour la même raison. */
export const EFFET = {
  AUCUN: 0,
  ARRET: 1,
  REAPPARITION: 2,
  ENCAISSER: 3,
  DECOLLER: 4,
  ATTERRIR: 5,
  QUITTER_REBORD: 6,
  ACCROUPIR: 7,
  REDRESSER: 8,
} as const;

/** « Repos ou Course selon `vx` » : la colonne `vers` ne tranche pas seule. */
export const VERS_SELON_VX = -1;

/** Les douze lignes, nommées : `impact.ts` a besoin de désigner la quatrième. */
export const LIGNE = {
  TOUCHE_VERS_MORT: 0,
  REAPPARITION: 1,
  ATTENTE_DE_REPRISE: 2,
  DEGAT: 3,
  DECOLLAGE: 4,
  SOMMET: 5,
  ATTERRISSAGE: 6,
  REBORD: 7,
  ACCROUPISSEMENT: 8,
  REDRESSEMENT: 9,
  DEMARRAGE: 10,
  ARRET: 11,
} as const;

export const NB_TRANSITIONS = 12;
export const COLONNES_TRANSITION = 4;

const bitEtat = (e: number): number => 1 << e;
const TOUCHE_OU_MORT = bitEtat(ETAT.TOUCHE) | bitEtat(ETAT.MORT);
const VIVANTS =
  bitEtat(ETAT.REPOS) |
  bitEtat(ETAT.COURSE) |
  bitEtat(ETAT.SAUT) |
  bitEtat(ETAT.CHUTE) |
  bitEtat(ETAT.ACCROUPI);
const AU_SOL_STABLE = bitEtat(ETAT.REPOS) | bitEtat(ETAT.COURSE) | bitEtat(ETAT.ACCROUPI);
const EN_VOL = bitEtat(ETAT.SAUT) | bitEtat(ETAT.CHUTE);

/**
 * Quatre colonnes : masque des états de départ, garde, état d'arrivée, effet.
 *
 * **Lue dans l'ordre : la première ligne dont la garde est vraie l'emporte**, et
 * une seule s'applique par image. L'ordre n'est donc pas décoratif — il dit,
 * ligne par ligne, ce qui prime sur quoi. Une mort prime sur un saut, un saut
 * prime sur un atterrissage, un atterrissage prime sur un accroupissement.
 */
export const TABLE_TRANSITIONS: Readonly<Int32Array> = Int32Array.of(
  // 1 — le blessé meurt au bout de douze images
  bitEtat(ETAT.TOUCHE), GARDE.CHRONO_TOUCHE, ETAT.MORT, EFFET.ARRET,
  // 2 — le mort réapparaît s'il lui reste une vie
  bitEtat(ETAT.MORT), GARDE.MORT_AVEC_VIE, ETAT.REPOS, EFFET.REAPPARITION,
  // 3 — sinon il attend l'écran de reprise, et reste mort
  bitEtat(ETAT.MORT), GARDE.MORT_SANS_VIE, ETAT.MORT, EFFET.AUCUN,
  // 4 — une boîte nuisible, hors invulnérabilité : appliquée par `impact.ts`
  VIVANTS, GARDE.CONTACT_NUISIBLE, ETAT.TOUCHE, EFFET.ENCAISSER,
  // 5 — le décollage, évalué dès l'étape 6 : la physique en dépend
  VIVANTS, GARDE.SAUT_ARME, ETAT.SAUT, EFFET.DECOLLER,
  // 6 — le sommet
  bitEtat(ETAT.SAUT), GARDE.VY_POSITIF, ETAT.CHUTE, EFFET.AUCUN,
  // 7 — l'atterrissage
  EN_VOL, GARDE.AU_SOL, VERS_SELON_VX, EFFET.ATTERRIR,
  // 8 — le rebord quitté sans sauter : c'est là que naît le coyote
  AU_SOL_STABLE, GARDE.HORS_SOL, ETAT.CHUTE, EFFET.QUITTER_REBORD,
  // 9 — l'accroupissement, boîte rétrécie dans l'image même
  bitEtat(ETAT.REPOS) | bitEtat(ETAT.COURSE), GARDE.BAS_AU_SOL, ETAT.ACCROUPI, EFFET.ACCROUPIR,
  // 10 — le redressement, refusé sous un plafond
  bitEtat(ETAT.ACCROUPI), GARDE.DEBOUT_LIBRE, VERS_SELON_VX, EFFET.REDRESSER,
  // 11 — le démarrage
  bitEtat(ETAT.REPOS), GARDE.VX_NON_NUL, ETAT.COURSE, EFFET.AUCUN,
  // 12 — l'arrêt
  bitEtat(ETAT.COURSE), GARDE.VX_NUL, ETAT.REPOS, EFFET.AUCUN,
);

// ─── La naissance ───────────────────────────────────────────────────────────

/**
 * Pose un joueur dans le monde et lui donne ses vies.
 *
 * Le point de reprise est le lieu de naissance tant que la partition n'en a pas
 * posé d'autre : mourir avant le premier point de contrôle doit ramener au
 * départ, pas à l'origine du monde.
 */
export function creerJoueur(m: Monde, jo: Joueurs, j: number, xQ: number, yQ: number): number {
  const id = creerEntite(m, GENRE.JOUEUR, xQ, yQ);
  if (id < 0) return -1;
  const i = indexDe(id);
  const c = m.c;
  c.drapeaux[i] = DRAPEAU.ACTEUR;
  c.bodyL[i] = BOITE_LARGEUR;
  c.bodyH[i] = BOITE_HAUTEUR_DEBOUT;
  c.anim[i] = SILHOUETTE.JOUEUR_DEBOUT;
  c.couche[i] = COUCHE_COLLISION.JOUEUR;
  c.masque[i] = COUCHE_COLLISION.RAMASSABLE;
  c.pv[i] = PV_JOUEUR;
  c.etat[i] = ETAT.REPOS;
  c.etatDepuis[i] = m.s[SCA.numeroImage]!;
  c.regard[i] = 1;
  c.visee[i] = VISEE_CANON.AVANT;

  const b = jo.mots;
  b[indice(CHAMP.ID, j)] = id;
  b[indice(CHAMP.SENS, j)] = 1;
  b[indice(CHAMP.ORIENTATION, j)] = ORIENTATION.DROITE;
  b[indice(CHAMP.VIES, j)] = VIES_INITIALES;
  b[indice(CHAMP.GRENADES, j)] = GRENADES_A_LA_REPRISE;
  b[indice(CHAMP.REPRISE_X, j)] = xQ;
  b[indice(CHAMP.REPRISE_Y, j)] = yQ;
  return id;
}

/** Le point de reprise, posé par la partition. En Q24.8, comme tout le reste. */
export function poserReprise(jo: Joueurs, j: number, xQ: number, yQ: number): void {
  jo.mots[indice(CHAMP.REPRISE_X, j)] = xQ;
  jo.mots[indice(CHAMP.REPRISE_Y, j)] = yQ;
}

// ─── Les gardes et les effets ───────────────────────────────────────────────

const estAuSol = (m: Monde, i: number): boolean =>
  (m.c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0;

/**
 * Évalue une garde. `contact` vaut 1 quand `impact.ts` a trouvé une boîte
 * nuisible ; partout ailleurs il vaut 0, et la ligne 4 ne peut donc pas partir
 * toute seule au milieu de l'étape 9.
 */
export function evaluerGarde(
  m: Monde,
  d: Decor,
  jo: Joueurs,
  j: number,
  code: number,
  tenu: number,
  contact: number,
): boolean {
  const i = entiteDe(jo, j);
  const c = m.c;
  const b = jo.mots;
  switch (code) {
    case GARDE.CHRONO_TOUCHE:
      return b[indice(CHAMP.CHRONO_ETAT, j)]! >= IMAGES_TOUCHE;
    case GARDE.MORT_AVEC_VIE:
      return (
        b[indice(CHAMP.CHRONO_ETAT, j)]! >= IMAGES_MORT && b[indice(CHAMP.VIES, j)]! > 0
      );
    case GARDE.MORT_SANS_VIE:
      return (
        b[indice(CHAMP.CHRONO_ETAT, j)]! >= IMAGES_MORT && b[indice(CHAMP.VIES, j)]! === 0
      );
    case GARDE.CONTACT_NUISIBLE:
      return contact !== 0 && b[indice(CHAMP.INVULN, j)]! === 0;
    case GARDE.SAUT_ARME:
      return (
        b[indice(CHAMP.TAMPON_SAUT, j)]! > 0 &&
        (estAuSol(m, i) || b[indice(CHAMP.COYOTE, j)]! > 0)
      );
    case GARDE.VY_POSITIF:
      return c.vy[i]! >= 0;
    case GARDE.AU_SOL:
      return estAuSol(m, i);
    case GARDE.HORS_SOL:
      return !estAuSol(m, i);
    case GARDE.BAS_AU_SOL:
      return ((tenu >> BIT.bas) & 1) !== 0 && estAuSol(m, i);
    case GARDE.DEBOUT_LIBRE:
      return (
        ((tenu >> BIT.bas) & 1) === 0 &&
        positionLibre(
          d,
          c.x[i]! >> SUB,
          c.y[i]! >> SUB,
          BOITE_LARGEUR,
          BOITE_HAUTEUR_DEBOUT,
          IGNORE_TRAVERSABLE,
        )
      );
    case GARDE.VX_NON_NUL:
      return c.vx[i]! !== 0;
    default:
      return c.vx[i]! === 0;
  }
}

/** La boîte change **dans l'image de la transition**, jamais l'image d'après. */
function poserSilhouette(m: Monde, i: number, accroupi: boolean): void {
  m.c.bodyH[i] = accroupi ? BOITE_HAUTEUR_ACCROUPI : BOITE_HAUTEUR_DEBOUT;
  m.c.anim[i] = accroupi ? SILHOUETTE.JOUEUR_ACCROUPI : SILHOUETTE.JOUEUR_DEBOUT;
}

/**
 * Applique une ligne de la table : l'effet de bord, puis l'état d'arrivée.
 *
 * Publique parce que `impact.ts` doit pouvoir déclencher la ligne 4 à l'étape 11
 * sans réécrire ses effets — la table reste la seule autorité sur ce que valent
 * `vy`, la boîte et les compteurs après un coup.
 */
export function appliquerTransition(m: Monde, jo: Joueurs, j: number, ligne: number): void {
  const base = ligne * COLONNES_TRANSITION;
  const vers = TABLE_TRANSITIONS[base + 2]!;
  const effet = TABLE_TRANSITIONS[base + 3]!;
  const i = entiteDe(jo, j);
  const c = m.c;
  const b = jo.mots;

  switch (effet) {
    case EFFET.ARRET:
      c.vx[i] = 0;
      c.vy[i] = 0;
      break;
    case EFFET.REAPPARITION:
      b[indice(CHAMP.VIES, j)] = b[indice(CHAMP.VIES, j)]! - 1;
      c.x[i] = b[indice(CHAMP.REPRISE_X, j)]!;
      c.y[i] = b[indice(CHAMP.REPRISE_Y, j)]!;
      c.vx[i] = 0;
      c.vy[i] = 0;
      c.pv[i] = PV_JOUEUR;
      c.drapeaux[i] = DRAPEAU.ACTEUR;
      poserSilhouette(m, i, false);
      // Le compteur est l'autorité ; `invulnJusqua` n'en est que le miroir pour
      // `combat.ts`, qui raisonne en numéro d'image absolu.
      b[indice(CHAMP.INVULN, j)] = INVULN_REAPPARITION;
      c.invulnJusqua[i] = m.s[SCA.numeroImage]! + INVULN_REAPPARITION;
      b[indice(CHAMP.GRENADES, j)] = GRENADES_A_LA_REPRISE;
      b[indice(CHAMP.TAMPON_SAUT, j)] = 0;
      b[indice(CHAMP.COYOTE, j)] = 0;
      b[indice(CHAMP.AMORCE_GRENADE, j)] = 0;
      b[indice(CHAMP.RECHARGE_TIR, j)] = 0;
      b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.REAPPARITION;
      break;
    case EFFET.ENCAISSER:
      c.vy[i] = V_POP_MORT;
      c.vx[i] = 0;
      // Plus de silhouette, donc plus de boîte à recevoir : un cadavre en vol
      // ne se fait pas tuer une seconde fois. Et `invulnJusqua` couvre toute la
      // séquence jusqu'à la fin de l'invulnérabilité de réapparition, pour que
      // `combat.ts` n'ait jamais le joueur dans ses cibles.
      c.anim[i] = SILHOUETTE.AUCUNE;
      c.invulnJusqua[i] =
        m.s[SCA.numeroImage]! + IMAGES_TOUCHE + IMAGES_MORT + INVULN_REAPPARITION;
      b[indice(CHAMP.TAMPON_SAUT, j)] = 0;
      b[indice(CHAMP.COYOTE, j)] = 0;
      b[indice(CHAMP.TAMPON_TIR, j)] = 0;
      b[indice(CHAMP.TAMPON_GRENADE, j)] = 0;
      b[indice(CHAMP.AMORCE_GRENADE, j)] = 0;
      b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.COUP;
      break;
    case EFFET.DECOLLER:
      c.vy[i] = V_SAUT;
      c.drapeaux[i] = c.drapeaux[i]! & ~DRAPEAU.AU_SOL;
      b[indice(CHAMP.AU_SOL, j)] = 0;
      b[indice(CHAMP.COYOTE, j)] = 0;
      b[indice(CHAMP.TAMPON_SAUT, j)] = 0;
      poserSilhouette(m, i, false);
      b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.SAUT;
      break;
    case EFFET.ATTERRIR:
      c.vy[i] = 0;
      b[indice(CHAMP.COYOTE, j)] = 0;
      b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.ATTERRISSAGE;
      break;
    case EFFET.QUITTER_REBORD:
      // `vy >= 0` **et seulement là** : on a quitté un rebord, on n'a pas sauté.
      // Sans cette condition, le saut rendrait son propre coyote et l'on
      // sauterait deux fois.
      if (c.vy[i]! >= 0) b[indice(CHAMP.COYOTE, j)] = COYOTE;
      break;
    case EFFET.ACCROUPIR:
      poserSilhouette(m, i, true);
      break;
    case EFFET.REDRESSER:
      poserSilhouette(m, i, false);
      break;
    default:
      break;
  }

  const etat = vers === VERS_SELON_VX ? (c.vx[i]! === 0 ? ETAT.REPOS : ETAT.COURSE) : vers;
  if (etat !== c.etat[i]!) {
    c.etat[i] = etat;
    c.etatDepuis[i] = m.s[SCA.numeroImage]!;
    b[indice(CHAMP.CHRONO_ETAT, j)] = 0;
  }
  if (etat === ETAT.MORT && effet === EFFET.ARRET) {
    b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.MORT;
  }
}

/**
 * Parcourt la table dans l'ordre et applique la première ligne dont la garde
 * est vraie. Renvoie l'index de la ligne, ou `-1`.
 *
 * `sauf` permet d'écarter une ligne déjà évaluée dans l'image : la ligne 5 l'est
 * à l'étape 6, parce que la physique du saut doit précéder l'intégration.
 */
export function passeEtat(
  m: Monde,
  d: Decor,
  jo: Joueurs,
  j: number,
  tenu: number,
  contact: number,
  sauf: number,
): number {
  const i = entiteDe(jo, j);
  const etat = m.c.etat[i]!;
  for (let l = 0; l < NB_TRANSITIONS; l += 1) {
    if (l === sauf) continue;
    const base = l * COLONNES_TRANSITION;
    if (((TABLE_TRANSITIONS[base]! >> etat) & 1) === 0) continue;
    if (!evaluerGarde(m, d, jo, j, TABLE_TRANSITIONS[base + 1]!, tenu, contact)) continue;
    appliquerTransition(m, jo, j, l);
    return l;
  }
  return -1;
}

// ─── Le pas ─────────────────────────────────────────────────────────────────

const decroitre = (b: Int32Array, k: number): void => {
  const v = b[k]!;
  if (v > 0) b[k] = v - 1;
};

/**
 * Une image de personnage. Aucun `delta`, aucune horloge : le tick **est**
 * l'unité de temps, et toutes les constantes ci-dessus sont en images.
 *
 * @param mot seize bits : 0-7 tenu, 8-15 fronts montants.
 */
export function pasJoueur(m: Monde, d: Decor, jo: Joueurs, j: number, mot: number): void {
  const c = m.c;
  const b = jo.mots;
  const i = entiteDe(jo, j);

  // ─── 1. LIRE ──────────────────────────────────────────────────────────────
  const tenu = mot & MASQUE_MAINTIEN;
  const fronts = (mot >>> FRONT) & MASQUE_MAINTIEN;
  const quartet = tenu & 0b1111;

  // ─── 2. CHRONOS ───────────────────────────────────────────────────────────
  // On décrémente **puis** on arme : un front montant vaut ses six images
  // pleines, et non cinq. C'est cette ligne qui rend la borne testable.
  b[indice(CHAMP.SIGNAUX, j)] = 0;
  b[indice(CHAMP.CHRONO_ETAT, j)] = b[indice(CHAMP.CHRONO_ETAT, j)]! + 1;
  decroitre(b, indice(CHAMP.COYOTE, j));
  decroitre(b, indice(CHAMP.TAMPON_SAUT, j));
  decroitre(b, indice(CHAMP.TAMPON_TIR, j));
  decroitre(b, indice(CHAMP.TAMPON_GRENADE, j));
  decroitre(b, indice(CHAMP.RECHARGE_TIR, j));
  decroitre(b, indice(CHAMP.INVULN, j));
  decroitre(b, indice(CHAMP.FLASH_BOUCHE, j));

  if (((fronts >> BIT.saut) & 1) !== 0) b[indice(CHAMP.TAMPON_SAUT, j)] = TAMPON_SAUT;
  if (((fronts >> BIT.tir) & 1) !== 0) b[indice(CHAMP.TAMPON_TIR, j)] = TAMPON_TIR;
  if (((fronts >> BIT.grenade) & 1) !== 0) {
    b[indice(CHAMP.TAMPON_GRENADE, j)] = TAMPON_GRENADE;
  }

  // ─── 3. MORT / TOUCHÉ ─────────────────────────────────────────────────────
  const etatEntrant = c.etat[i]!;
  if (((TOUCHE_OU_MORT >> etatEntrant) & 1) !== 0) {
    // On ne mémorise pas un saut pendant la mort : sinon le joueur décolle à la
    // réapparition sans l'avoir demandé, et c'est un défaut qu'on met une
    // demi-journée à attribuer au bon fichier.
    b[indice(CHAMP.TAMPON_SAUT, j)] = 0;
    passeEtat(m, d, jo, j, tenu, 0, -1);
    if (c.etat[i]! === ETAT.TOUCHE) {
      const vy = c.vy[i]!;
      c.vy[i] = vy + (vy < 0 ? GRAVITE_MONTEE : GRAVITE_DESCENTE);
      deplacerActeur(m, d, i);
    }
    b[indice(CHAMP.AU_SOL, j)] = (c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0 ? 1 : 0;
    return;
  }

  // ─── 4. SENS ET VISÉE ─────────────────────────────────────────────────────
  const droite = (tenu >> BIT.droite) & 1;
  const gauche = (tenu >> BIT.gauche) & 1;
  const verrou = (tenu >> BIT.verrou) & 1;
  let sens = b[indice(CHAMP.SENS, j)]!;
  if (verrou === 0) {
    // Une paire contradictoire, ou rien du tout : le sens ne bouge pas. C'est
    // toute la mécanique du verrouillage, et elle tient en trois lignes.
    if (droite !== 0 && gauche === 0) sens = 1;
    else if (gauche !== 0 && droite === 0) sens = -1;
  }
  b[indice(CHAMP.SENS, j)] = sens;
  b[indice(CHAMP.VERROU_ACTIF, j)] = verrou;

  const auSolAvant = estAuSol(m, i);
  const ligneVisee =
    (auSolAvant ? LIGNE_VISEE.SOL_DROITE : LIGNE_VISEE.AIR_DROITE) + (sens > 0 ? 0 : 1);
  const orientation = TABLE_VISEE[(ligneVisee << 4) + quartet]!;
  b[indice(CHAMP.ORIENTATION, j)] = orientation;
  c.regard[i] = sens;
  c.visee[i] = VISEE_CANON_PAR_ORIENTATION[orientation]!;

  // ─── 5. HORIZONTAL ────────────────────────────────────────────────────────
  // Le verrouillage fige les pieds **dans tous les états, air compris**. Presser
  // Verrou en plein saut fait tomber à la verticale : ce n'est pas un effet de
  // bord, c'est un outil d'atterrissage précis, et il est prévisible.
  const dir = droite - gauche;
  const allure = c.etat[i]! === ETAT.ACCROUPI ? MARCHE_ACCROUPI : MARCHE;
  c.vx[i] = verrou !== 0 ? 0 : dir * allure;

  // ─── 6. SAUT ──────────────────────────────────────────────────────────────
  // La ligne 5 de la table est évaluée ici et non à l'étape 9 : sa vitesse doit
  // entrer dans l'intégration de la même image, sinon le saut prend une image de
  // retard — le pire défaut possible dans ce genre de jeu.
  const decolle = evaluerGarde(m, d, jo, j, GARDE.SAUT_ARME, tenu, 0);
  if (decolle) {
    appliquerTransition(m, jo, j, LIGNE.DECOLLAGE);
  } else {
    // Hauteur variable, et idempotente : relâcher deux images de suite ne coupe
    // pas deux fois.
    const vy = c.vy[i]!;
    if (vy < 0 && ((tenu >> BIT.saut) & 1) === 0 && vy < V_SAUT_COUPE) {
      c.vy[i] = V_SAUT_COUPE;
    }
  }

  // ─── 7. VERTICAL ──────────────────────────────────────────────────────────
  const vy = c.vy[i]!;
  if (auSolAvant && vy >= 0 && !decolle) {
    // Un acteur posé ne cumule pas la gravité. S'il le faisait, sa position
    // dériverait dans le sous-pixel jusqu'à franchir un pixel, se ferait
    // recoller au sol une image sur cinq, et l'empreinte vibrerait sans que
    // rien ne bouge à l'écran. L'appui se **teste** à chaque image
    // (`auSol` est positionnel) : on n'a pas besoin de coller par la vitesse.
    c.vy[i] = 0;
  } else {
    let g = vy < 0 ? GRAVITE_MONTEE : GRAVITE_DESCENTE;
    const norme = vy < 0 ? -vy : vy;
    // Le flottement au sommet : une seule gravité, divisée par deux dans la
    // fenêtre. Cinq images gagnées au sommet, et c'est exactement ce qui rend
    // la correction de trajectoire possible en l'air.
    if (norme < SEUIL_FLOTTEMENT) g = g >> 1;
    const vySuivant = vy + g;
    c.vy[i] = vySuivant > VY_MAX_JOUEUR ? VY_MAX_JOUEUR : vySuivant;
  }

  // ─── 8. COLLISION ─────────────────────────────────────────────────────────
  deplacerActeur(m, d, i);
  b[indice(CHAMP.AU_SOL, j)] = (c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0 ? 1 : 0;

  // ─── 9. ÉTAT ──────────────────────────────────────────────────────────────
  passeEtat(m, d, jo, j, tenu, 0, LIGNE.DECOLLAGE);
}

/**
 * Le gel du joueur, qui vaut **toujours** zéro.
 *
 * Le hitstop est local à la victime : dans un jeu où l'on tue cinq ennemis par
 * seconde, figer le joueur deux images à chaque mort transformerait la partie en
 * boue. Cette fonction existe pour que l'invariant se teste au lieu de se
 * raconter.
 */
export const gelDuJoueur = (m: Monde, jo: Joueurs, j: number): number => {
  const i = entiteDe(jo, j);
  const restant = m.c.gelJusqua[i]! - m.s[SCA.numeroImage]!;
  return restant > 0 ? restant : 0;
};
