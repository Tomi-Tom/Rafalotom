/**
 * L'arme unique, la cadence, et l'arc de grenade en table.
 *
 * **Aucune trigonométrie.** L'angle de lancer n'existe pas : seul existe le
 * couple `(vx, vy)` initial, et la gravité fait le reste. Onze couples pour le
 * tir, onze pour la grenade, onze pour la bouche à feu — trente-trois paires
 * d'entiers qui remplacent un `atan2`, une normalisation et le débat sur
 * l'arrondi qui va avec. Un script (`check:transcendantes`) vérifie que la
 * tentation n'est jamais revenue.
 *
 * Les trajectoires annoncées dans les commentaires ne sont pas des formules
 * continues : elles sont **mesurées sur la simulation discrète**, avec le même
 * ordre d'intégration que le jeu (`vy += g` puis `y += vy`). L'écart avec la
 * formule est réel — le lancer horizontal porte à 108,5 px et non 119 — et c'est
 * la simulation qui fait foi.
 *
 * Ce fichier tient l'étape 10 de l'algorithme du personnage, appelée après
 * `pasJoueur`, plus le vieillissement des projectiles du joueur. Il **déplace
 * lui-même** ce qu'il a émis : la grenade a besoin de sa vitesse d'avant la
 * passe pour rebondir, et `deplacerTout` l'a déjà mise à zéro.
 */

import { BIT, EVENEMENT, NB_ENTITES, type FileEvenements } from './contrat.js';
import { COUCHE_COLLISION, ETAT_IMPACT_ENTITE, SILHOUETTE } from './combat.js';
import type { Decor } from './decor.js';
import {
  creerEntite,
  DRAPEAU,
  GENRE,
  indexDe,
  SCA,
  type Monde,
} from './entites.js';
import { MASQUE_MAINTIEN } from './entrees.js';
import {
  CHAMP,
  ETAT,
  GRAVITE_MONTEE,
  indice,
  entiteDe,
  SIGNAL,
  type Joueurs,
} from './joueur.js';
import { pousserAuCadre } from './impact.js';
import { deplacerActeur, deplacerProjectile, ETAT_IMPACT_DECOR } from './physique.js';
import {
  CADENCE_ACCROUPI,
  CADENCE_DEBOUT,
  MAX_BALLES_JOUEUR,
  SUB,
  UN,
  V_BALLE,
  V_MAX_PROJECTILE_ALLIE,
} from './reglages.js';

// ─── Le réglage ─────────────────────────────────────────────────────────────

/**
 * `2048 / √2 = 1448,2`, écrit en dur.
 *
 * La diagonale a **la même norme** que l'axe — à 0,02 % près — et cette norme
 * est calculée une fois pour toutes, ici, à l'écriture. Une racine carrée à
 * l'exécution donnerait la même valeur et coûterait un appel par balle pour
 * reconstruire un nombre qu'on connaît déjà.
 */
export const V_BALLE_DIAG = 1448;

/** Quarante images : la portée vaut exactement la largeur de l'écran interne. */
export const VIE_BALLE = 40;

/**
 * **Dix**, et non le point de dégât qu'annonçait `03-personnage`.
 *
 * Les deux domaines ont chiffré la même chose dans deux unités qui ne se
 * parlaient pas. Le rapport 03 posait « `DEGAT_BALLE` = 1, l'arme unique du
 * prototype est l'étiage » ; le rapport 05, qui devait bien fixer des points de
 * vie, a chiffré les siens **en balles** — « 10 : une balle de pistolet »,
 * « 30 : trois balles ; sa difficulté est de le *toucher*, pas de l'*user* ».
 *
 * Avec un point de dégât, le fantassin encaisse dix coups et le guetteur trente,
 * soit quatre secondes de tir soutenu à découvert : exactement l'usure que le
 * second rapport refuse noir sur blanc, et la raison pour laquelle un pilote qui
 * traverse le couloir en tirant tout droit meurt avant le troisième ennemi.
 *
 * C'est le barème d'en face qui prime, parce qu'il porte une décision de jeu là
 * où « un point de dégât » ne portait qu'un ordre de grandeur. La grenade garde
 * ses dix : elle ne vaut plus dix balles mais **une balle sur trente-deux
 * pixels de rayon**, et c'est le souffle qui la justifie, pas le chiffre.
 */
export const DEGAT_BALLE = 10;

export const MAX_GRENADES_VOL = 2;

/**
 * La grenade subit **la gravité de montée**, dans les deux sens.
 *
 * L'asymétrie montée/descente est une affordance de contrôle : elle existe pour
 * que le joueur corrige sa trajectoire au sommet. Une grenade ne se contrôle
 * pas, donc elle n'a rien à corriger, donc elle n'y a pas droit.
 */
export const GRAVITE_GRENADE = GRAVITE_MONTEE;

/** Quatre-vingt-dix images, soit une seconde et demie de mèche. */
export const MECHE_GRENADE = 90;

export const DEGAT_GRENADE = 10;

/** 32 px, exactement la demi-largeur de la boîte `SOUFFLE`. Un test le tient. */
export const RAYON_SOUFFLE = 32 * UN;

/**
 * Huit images (133 ms) de croissance : le disque part d'un huitième de sa
 * taille et atteint `RAYON_SOUFFLE` à la dernière. C'est le temps qu'il faut
 * pour qu'une poussée se lise comme une poussée — plus court, elle redevient
 * une apparition ; plus long, la grenade paraît molle.
 */
export const PHASE_CROISSANCE_SOUFFLE = 8;

/**
 * Vingt images (333 ms) de halo : le disque ne bouge plus et s'éteint en
 * opacité. C'est la trace de chaleur, pas l'explosion — elle ne doit plus
 * attirer l'œil, seulement l'empêcher de croire que rien ne s'est passé.
 */
export const PHASE_HALO_SOUFFLE = 20;

/**
 * Vingt-huit images (467 ms) : la croissance plus le halo, et rien d'autre.
 *
 * C'était dix, valeur unique posée à la tâche 5 pour que l'arme se voie
 * seulement — « l'explosion reste visible dix images au lieu d'une ». Le geste 2
 * de l'identité la met en scène : la durée se découpe en deux phases, que le
 * rendu lit sans les redécouper.
 *
 * Le souffle ne **frappe** qu'à sa première image, quoi qu'il vive : la
 * mèche vaut `VIE_SOUFFLE` en images visibles, jamais en coups portés. Passer
 * de dix à vingt-huit n'ajoute donc pas un point de dégât.
 */
export const VIE_SOUFFLE = PHASE_CROISSANCE_SOUFFLE + PHASE_HALO_SOUFFLE;

/** Huit images d'amorce, **déplacement conservé** : le lancer ne cloue jamais. */
export const AMORCE_LANCER = 8;

/** Rendu seul : la première image de la balle est remplacée par un disque. */
export const FLASH_BOUCHE = 2;

/**
 * L'apport de traumatisme d'une explosion. Cumulatif, borné par le rendu.
 *
 * 64 donnait `4 × 64² / 255² = 0,25 px`, arrondi à **zéro** : la grenade ne
 * secouait rien. Voir la table des doses dans `impact.ts` — la courbe du rendu
 * est quadratique, et en dessous de 128 elle rend zéro. 200 vaut deux pixels,
 * soit le double d'un homme abattu : une explosion doit se distinguer d'une
 * balle sans pour autant saturer.
 */
export const TRAUMA_GRENADE = 200;

/**
 * Le rebond, `×3/8 = 0,375`, en décalage seul.
 *
 * La cible était 0,4 ; 3/8 s'en approche à 6 % et s'écrit sans division. Une
 * division par 10 dans un chemin appelé pour chaque grenade et chaque image
 * introduirait un arrondi à défendre, pour un demi pour cent de restitution.
 */
export const rebond = (v: number): number => (v * 3) >> 3;

// ─── Les trois tables de onze ───────────────────────────────────────────────

/**
 * Onze vitesses de balle, aplaties : `[vx0, vy0, vx1, vy1, …]`.
 *
 * Toutes de norme 8,00 px/image. Traverser l'écran en quarante images n'est pas
 * réaliste et c'est exactement le but : une balle de joueur doit arriver avant
 * que le joueur ne se demande si elle est partie.
 */
export const TABLE_TIR: Readonly<Int32Array> = Int32Array.of(
  0, -V_BALLE, // 0 haut (corps à droite)
  V_BALLE_DIAG, -V_BALLE_DIAG, // 1 haut-diagonale droite
  V_BALLE, 0, // 2 droite
  V_BALLE_DIAG, V_BALLE_DIAG, // 3 bas-diagonale droite
  V_BALLE, 0, // 4 accroupi droite
  -V_BALLE, 0, // 5 accroupi gauche
  -V_BALLE_DIAG, V_BALLE_DIAG, // 6 bas-diagonale gauche
  -V_BALLE, 0, // 7 gauche
  -V_BALLE_DIAG, -V_BALLE_DIAG, // 8 haut-diagonale gauche
  0, -V_BALLE, // 9 haut (corps à gauche)
  0, V_BALLE, // 10 bas vertical
);

/**
 * Onze vitesses initiales de grenade. **Aucun angle.**
 *
 * Trois lectures de conception tombent gratuitement de cette table, et aucune
 * n'a été conçue séparément :
 *
 * — le lancer vertical (0 et 9) est un **mortier** : 73 px de haut, retombe à
 *   45 px de soi, c'est l'arme des tourelles en surplomb ;
 * — le bas-diagonal, disponible en l'air seulement (3 et 6), est un **jet
 *   tendu** de 58 px en treize images ;
 * — le code 10 **lâche** la grenade sous soi, ce qui est la seule façon de la
 *   faire tomber d'une plateforme.
 *
 * Vol, portée et apex sont mesurés sur la simulation discrète : (1,00 ; −6,75)
 * vole 45 images et culmine à 73,4 px ; (3,50 ; −4,75) porte à 108,5 px.
 */
export const TABLE_LANCER: Readonly<Int32Array> = Int32Array.of(
  UN, -1728, // 0 haut droite — 45 img, 45,0 px, apex 73,4 px
  640, -1520, // 1 haut-diag droite — 39 img, 97,5 px
  896, -1216, // 2 droite — 31 img, 108,5 px, apex 35,6 px
  1152, -512, // 3 bas-diag droite — 13 img, 58,5 px
  1024, -768, // 4 accroupi droite — 20 img, 80,0 px
  -1024, -768, // 5 accroupi gauche
  -1152, -512, // 6 bas-diag gauche
  -896, -1216, // 7 gauche
  -640, -1520, // 8 haut-diag gauche
  -UN, -1728, // 9 haut gauche
  0, UN, // 10 bas vertical — lâchée, pas lancée
);

/**
 * Les onze bouches à feu, en Q24.8, relatives au **milieu des pieds** —
 * c'est-à-dire à l'origine de l'entité, comme tout le reste du moteur.
 *
 * **Ces valeurs sont celles que le pantin dessine**, et pas d'autres : chacune
 * est `pointeArme()` appliquée à la pose de repos de la visée correspondante.
 * Un test les recalcule une par une plutôt que de les croire.
 *
 * Elles ont longtemps valu autre chose — `(9, -2)` pour un tir horizontal, par
 * exemple — et l'écart n'était pas un réglage, c'était un défaut de repère : la
 * table de la spécification 03 est écrite **depuis le centre du corps**, et elle
 * était appliquée à la ligne des pieds. Onze à dix-neuf pixels plus bas, donc :
 * la balle sortait des chevilles pendant que le personnage tenait son arme à
 * l'épaule, le lâcher de grenade tombait douze pixels **dans** la pierre, et le
 * tir vers le haut naissait dans le ventre. Rien de tout cela ne se voit dans un
 * test unitaire ; tout se voit à la première image affichée.
 *
 * `y` est négatif vers le haut, et **aucune bouche ne sort sous les pieds** :
 * même le lâcher vertical (code 10) part six pixels au-dessus, sans quoi la
 * grenade naîtrait sous le sol.
 */
export const TABLE_BOUCHE: Readonly<Int32Array> = Int32Array.of(
  125, -8187, // 0 haut (corps à droite) — 0,49 ; −31,98 px
  2478, -7212, // 1 haut-diagonale droite — 9,68 ; −28,17 px
  3453, -4859, // 2 droite — 13,49 ; −18,98 px
  2478, -2506, // 3 bas-diagonale droite — 9,68 ; −9,79 px
  3263, -3328, // 4 accroupi droite — 12,75 ; −13,00 px
  -3263, -3328, // 5 accroupi gauche
  -2478, -2506, // 6 bas-diagonale gauche
  -3453, -4859, // 7 gauche
  -2478, -7212, // 8 haut-diagonale gauche
  -125, -8187, // 9 haut (corps à gauche)
  125, -1531, // 10 bas vertical — 0,49 ; −5,98 px, la grenade qu'on pose
);

// ─── Le comptage ────────────────────────────────────────────────────────────

/**
 * Recompte les projectiles vivants d'un joueur, par balayage du bassin.
 *
 * Un compteur incrémental serait en O(1) et **faux** : une entité peut mourir
 * par le décor, par une cible, par la mèche ou par la purge de fin d'image, et
 * il suffit d'un chemin qui oublie de décrémenter pour que le joueur perde le
 * droit de tirer sans que rien ne casse. Deux cent cinquante-six lectures
 * d'entier par image coûtent moins que ce défaut-là, et elles ne peuvent pas
 * mentir.
 */
export function recompterProjectiles(m: Monde, jo: Joueurs, j: number): void {
  const c = m.c;
  const id = jo.mots[indice(CHAMP.ID, j)]!;
  let balles = 0;
  let grenades = 0;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (c.proprietaire[i]! !== id) continue;
    if ((c.drapeaux[i]! & DRAPEAU.MORT) !== 0) continue;
    const genre = c.genre[i]!;
    if (genre === GENRE.TIR_JOUEUR) balles += 1;
    else if (genre === GENRE.GRENADE) grenades += 1;
  }
  jo.mots[indice(CHAMP.BALLES_VIVES, j)] = balles;
  jo.mots[indice(CHAMP.GRENADES_VIVES, j)] = grenades;
}

// ─── L'émission ─────────────────────────────────────────────────────────────

/** Renvoie l'index de l'emplacement, ou `-1` si le bassin est plein. */
export function emettreBalle(m: Monde, jo: Joueurs, j: number, orientation: number): number {
  const i = entiteDe(jo, j);
  const c = m.c;
  const o = orientation << 1;
  const id = creerEntite(
    m,
    GENRE.TIR_JOUEUR,
    c.x[i]! + TABLE_BOUCHE[o]!,
    c.y[i]! + TABLE_BOUCHE[o + 1]!,
  );
  if (id < 0) return -1;
  const k = indexDe(id);
  c.vx[k] = TABLE_TIR[o]!;
  c.vy[k] = TABLE_TIR[o + 1]!;
  c.anim[k] = SILHOUETTE.BALLE_JOUEUR;
  c.couche[k] = COUCHE_COLLISION.TIR_JOUEUR;
  c.masque[k] = COUCHE_COLLISION.ENNEMI;
  c.degats[k] = DEGAT_BALLE;
  c.minuterie[k] = VIE_BALLE;
  c.regard[k] = TABLE_TIR[o]! < 0 ? -1 : 1;
  c.proprietaire[k] = jo.mots[indice(CHAMP.ID, j)]!;
  return k;
}

export function emettreGrenade(m: Monde, jo: Joueurs, j: number, orientation: number): number {
  const i = entiteDe(jo, j);
  const c = m.c;
  const o = orientation << 1;
  const id = creerEntite(
    m,
    GENRE.GRENADE,
    c.x[i]! + TABLE_BOUCHE[o]!,
    c.y[i]! + TABLE_BOUCHE[o + 1]!,
  );
  if (id < 0) return -1;
  const k = indexDe(id);
  c.vx[k] = TABLE_LANCER[o]!;
  c.vy[k] = TABLE_LANCER[o + 1]!;
  // Un acteur, donc gravité subie et résolution X puis Y : c'est ce qui lui
  // donne le rebond et le glissement le long d'un mur sans une ligne de plus.
  c.drapeaux[k] = DRAPEAU.ACTEUR;
  c.bodyL[k] = 4;
  c.bodyH[k] = 4;
  c.anim[k] = SILHOUETTE.AUCUNE;
  c.minuterie[k] = MECHE_GRENADE;
  c.regard[k] = 1;
  c.proprietaire[k] = jo.mots[indice(CHAMP.ID, j)]!;
  return k;
}

/**
 * Le souffle : une boîte de 64 px qui frappe une image, se voit vingt-huit,
 * et n'appartient à personne.
 *
 * `proprietaire` reste nul **exprès**. Sa propre grenade tue son lanceur, et
 * c'est le contrat du genre : sans cela, la grenade devient une arme sans
 * risque, donc sans décision.
 */
export function emettreSouffle(m: Monde, xQ: number, yQ: number): number {
  const id = creerEntite(m, GENRE.SOUFFLE, xQ, yQ);
  if (id < 0) return -1;
  const k = indexDe(id);
  const c = m.c;
  c.anim[k] = SILHOUETTE.SOUFFLE;
  c.couche[k] = COUCHE_COLLISION.SOUFFLE;
  c.masque[k] = COUCHE_COLLISION.ENNEMI | COUCHE_COLLISION.JOUEUR;
  c.degats[k] = DEGAT_GRENADE;
  c.minuterie[k] = VIE_SOUFFLE;
  c.drapeaux[k] = DRAPEAU.IGNORE_DECOR;
  c.regard[k] = 1;
  return k;
}

// ─── L'étape 10 : les actions ───────────────────────────────────────────────

/**
 * Tir et grenade, dans cet ordre, une fois par image et par joueur.
 *
 * **Le maintien suffit et le martèlement ne sert à rien.** La cadence est un
 * compteur d'images : huit debout, six accroupi. Marteler plus vite que la
 * cadence ne produit pas une balle de plus — et la cadence accroupie supérieure
 * fait de l'accroupissement une décision tactique, pas seulement une boîte plus
 * petite.
 *
 * `AMORCE_GRENADE` est décrémentée **ici** et non à l'étape 2 : la règle est
 * « émettre à l'image où l'amorce atteint zéro », et un compteur décrémenté par
 * un autre fichier ne laisse pas distinguer « vient d'atteindre zéro » de « y
 * est depuis dix images ».
 */
export function pasTir(
  m: Monde,
  jo: Joueurs,
  j: number,
  mot: number,
  file: FileEvenements | null,
): void {
  const b = jo.mots;
  const i = entiteDe(jo, j);
  const c = m.c;
  const etat = c.etat[i]!;

  recompterProjectiles(m, jo, j);

  // Le lancer déjà amorcé aboutit même si le joueur vient d'être touché ? Non :
  // un blessé lâche sa grenade. On efface l'amorce et on sort.
  if (etat === ETAT.TOUCHE || etat === ETAT.MORT) {
    b[indice(CHAMP.AMORCE_GRENADE, j)] = 0;
    return;
  }

  const tenu = mot & MASQUE_MAINTIEN;
  const orientation = b[indice(CHAMP.ORIENTATION, j)]!;

  // ─── L'amorce en cours ────────────────────────────────────────────────────
  const amorce = b[indice(CHAMP.AMORCE_GRENADE, j)]!;
  if (amorce > 0) {
    b[indice(CHAMP.AMORCE_GRENADE, j)] = amorce - 1;
    if (amorce - 1 === 0) {
      const k = emettreGrenade(m, jo, j, orientation);
      if (k >= 0) {
        b[indice(CHAMP.GRENADES, j)] = b[indice(CHAMP.GRENADES, j)]! - 1;
        b[indice(CHAMP.GRENADES_VIVES, j)] = b[indice(CHAMP.GRENADES_VIVES, j)]! + 1;
        b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.GRENADE;
      }
    }
  }

  // ─── Le tir ───────────────────────────────────────────────────────────────
  const veutTirer =
    ((tenu >> BIT.tir) & 1) !== 0 || b[indice(CHAMP.TAMPON_TIR, j)]! > 0;
  if (
    veutTirer &&
    b[indice(CHAMP.RECHARGE_TIR, j)]! === 0 &&
    b[indice(CHAMP.BALLES_VIVES, j)]! < MAX_BALLES_JOUEUR
  ) {
    const k = emettreBalle(m, jo, j, orientation);
    if (k >= 0) {
      b[indice(CHAMP.RECHARGE_TIR, j)] =
        etat === ETAT.ACCROUPI ? CADENCE_ACCROUPI : CADENCE_DEBOUT;
      b[indice(CHAMP.TAMPON_TIR, j)] = 0;
      b[indice(CHAMP.FLASH_BOUCHE, j)] = FLASH_BOUCHE;
      b[indice(CHAMP.BALLES_VIVES, j)] = b[indice(CHAMP.BALLES_VIVES, j)]! + 1;
      b[indice(CHAMP.SIGNAUX, j)] = b[indice(CHAMP.SIGNAUX, j)]! | SIGNAL.TIR;
      if (file !== null) {
        pousserAuCadre(m, file, EVENEMENT.tir, c.x[k]!, c.y[k]!, orientation);
      }
    }
  }

  // ─── L'amorce de lancer ───────────────────────────────────────────────────
  // Le tampon retombe à zéro **sans consommer** quand le plafond de deux
  // grenades en vol est atteint : refuser en gardant la mémoire ferait partir
  // le lancer trois images plus tard, quand le joueur ne le demande plus.
  if (b[indice(CHAMP.TAMPON_GRENADE, j)]! > 0) {
    if (
      b[indice(CHAMP.GRENADES, j)]! > 0 &&
      b[indice(CHAMP.GRENADES_VIVES, j)]! < MAX_GRENADES_VOL &&
      b[indice(CHAMP.AMORCE_GRENADE, j)]! === 0
    ) {
      b[indice(CHAMP.AMORCE_GRENADE, j)] = AMORCE_LANCER;
      b[indice(CHAMP.TAMPON_GRENADE, j)] = 0;
    }
  }
}

// ─── Le vieillissement des projectiles ──────────────────────────────────────

/**
 * Les explosions d'une passe, `[x, y] × NB_ENTITES` : le brouillon d'où
 * naissent les souffles une fois la boucle finie. Rien n'est alloué par image.
 */
const explosions = new Int32Array(NB_ENTITES * 2);

/**
 * Fait vivre balles, grenades et souffles : une passe, par index croissant.
 *
 * L'ordre d'index et non l'ordre d'allocation : deux parties qui ont créé les
 * mêmes entités dans un ordre différent doivent se simuler identiquement.
 *
 * Une entité gelée reste dans le monde et dans l'empreinte — le hitstop est un
 * compteur *dans* la simulation, jamais un pas sauté.
 */
export function pasProjectiles(
  m: Monde,
  d: Decor,
  file: FileEvenements | null,
): void {
  const c = m.c;
  const image = m.s[SCA.numeroImage]!;
  let nbExplosions = 0;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    const genre = c.genre[i]!;
    if (genre === GENRE.LIBRE) continue;
    if ((c.drapeaux[i]! & DRAPEAU.MORT) !== 0) continue;
    if (image < c.gelJusqua[i]!) continue;

    if (genre === GENRE.TIR_JOUEUR) {
      deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
      const reste = c.minuterie[i]! - 1;
      c.minuterie[i] = reste;
      if (
        reste <= 0 ||
        c.etat[i]! === ETAT_IMPACT_DECOR ||
        c.etat[i]! === ETAT_IMPACT_ENTITE
      ) {
        c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
      }
      continue;
    }

    if (genre === GENRE.SOUFFLE) {
      const reste = c.minuterie[i]! - 1;
      c.minuterie[i] = reste;
      if (reste <= 0) c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
      // Il a frappé à l'image de sa naissance, entre ce pas et `resoudreCombat`.
      // Rien ne rend un ennemi invulnérable après un coup : sans cette ligne,
      // chaque image de plus à l'écran serait un coup de plus, et dix images
      // de souffle vaudraient cent points de dégât au lieu de dix.
      c.masque[i] = 0;
      continue;
    }

    if (genre !== GENRE.GRENADE) continue;

    // ─── La grenade ─────────────────────────────────────────────────────────
    const vy = c.vy[i]! + GRAVITE_GRENADE;
    c.vy[i] = vy;
    const vx = c.vx[i]!;
    deplacerActeur(m, d, i);

    // `deplacerActeur` a déjà remis la vitesse à zéro sur l'axe bloqué : c'est
    // pour cela que la vitesse d'avant la passe est relue ici, et non après.
    const drapeaux = c.drapeaux[i]!;
    if (c.vy[i]! === 0 && vy > 0 && (drapeaux & DRAPEAU.AU_SOL) !== 0) {
      c.vy[i] = -rebond(vy);
    }
    if (c.vx[i]! === 0 && vx !== 0 && (drapeaux & (DRAPEAU.MUR_GAUCHE | DRAPEAU.MUR_DROITE)) !== 0) {
      c.vx[i] = -rebond(vx);
    }

    const reste = c.minuterie[i]! - 1;
    c.minuterie[i] = reste;
    if (reste > 0) continue;

    explosions[nbExplosions * 2] = c.x[i]!;
    explosions[nbExplosions * 2 + 1] = c.y[i]!;
    nbExplosions += 1;
    c.drapeaux[i] = c.drapeaux[i]! | DRAPEAU.MORT;
    if (file !== null) {
      pousserAuCadre(m, file, EVENEMENT.explosion, c.x[i]!, c.y[i]!, TRAUMA_GRENADE);
    }
  }

  // **Le souffle naît après la passe, jamais dedans.** Créé dans la boucle, il
  // prenait le premier emplacement libre du bassin ; quand celui-ci venait
  // après la grenade, la boucle le rattrapait dans la même image et le
  // vieillissait à sa naissance — à `VIE_SOUFFLE = 1`, il mourait avant que
  // `resoudreCombat` ne l'ait vu, et les dégâts d'une grenade dépendaient de
  // l'ordre des emplacements. Né ici, il voit exactement un croisement et
  // vit exactement `VIE_SOUFFLE` images, quel que soit son index.
  for (let k = 0; k < nbExplosions; k += 1) {
    emettreSouffle(m, explosions[k * 2]!, explosions[k * 2 + 1]!);
  }
}
