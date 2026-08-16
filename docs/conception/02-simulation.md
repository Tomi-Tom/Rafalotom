# Spécification : modèle d'entités, physique et collisions

Domaine 02 du prototype vertical **Rafalotom**. Paquet `@rafalotom/engine`,
TypeScript pur, zéro dépendance, zéro accès hôte, zéro flottant.

> **État de vérification.** Tout le TypeScript de ce document a été extrait,
> compilé sous `tsc --strict` (0 erreur) et **exécuté** : les 25 valeurs
> attendues des tableaux de test sont des sorties réelles, pas des prédictions.
> L'exécution a démasqué un défaut de conception dans une première version de
> cette spécification (un plafond de vitesse de projectile global au lieu de
> deux plafonds par couche — §« constantes », invariant anti-tunneling).

## Ce que ça fait, en cinq lignes

Un pool fixe de 256 entités stocké en **tableaux typés parallèles** (structure de
tableaux) dans **un seul `Int32Array`**, ce qui rend l'instantané littéralement
`dst.set(src)` et l'empreinte FNV-1a un `Math.imul` par mot. Chaque entité porte
trois boîtes — `body` contre le décor, `hurt` qui reçoit, `hit` qui donne — lues
par image d'animation dans des `Int16Array` plats, miroir compris. Le déplacement
résout **X puis Y**, un pixel à la fois, contre une tilemap `Uint8Array` qui est
déjà la grille de partitionnement : pas de phase large, pas de tunneling, pas de
blocage d'angle, par construction. Les pentes sont hors périmètre, et ça se paie
en level design, pas en dette technique.

---

## Les fichiers

Tous sous `packages/engine/src/simulation/`. Tests colocalisés en `*.test.ts`
(vitest, comme `@belotom/engine`).

| Fichier | Contenu | Lignes |
|---|---|---|
| `entites.ts` | disposition mémoire, canaux, `creerMonde`, `creerEntite`, `detruireEntite`, générations, pile de libres | ~190 |
| `boites.ts` | `AtlasBoites`, lecture des boîtes par image, miroir horizontal, chevauchement AABB | ~120 |
| `tuiles.ts` | tilemap `Uint8Array` de drapeaux, `drapeauTuile`, `positionLibre`, `auSol`, hors-carte | ~110 |
| `deplacement.ts` | `deplacerActeur` : X puis Y, sous-pas 1 px, plafonds, plateformes traversables, drapeaux d'appui | ~200 |
| `projectiles.ts` | `avancerProjectile` : marche de Bresenham entière en pixels, impact décor | ~110 |
| `combat.ts` | les cinq croisements bipartites, i-frames, masques de couche, tampon de paires | ~150 |
| `phaselarge.ts` | interface `PhaseLarge` + `PhaseLargeTriviale` (seaux par couche) | ~70 |
| `instantane.ts` | `capturer`, `restaurer`, `empreinte` (FNV-1a par mot) | ~80 |
| `constantes.ts` | toutes les constantes chiffrées de ce document | ~90 |

Total ≈ **1 020 lignes** hors tests. Le rapport 04 estimait 730 pour la seule
physique ; l'écart est le pool d'entités et l'instantané, qui n'y étaient pas.

Ce qui **n'est pas** dans ce domaine : `base/fixe.ts` (Q24.8), `base/prng.ts`,
`pas()` et la boucle — domaine 01. La caméra — domaine 05. Les particules
décoratives — client, jamais des entités.

---

## Les types et signatures

### 1. Le stockage : structure de tableaux, dans un seul tampon

**La décision.** Structure de tableaux (SoA), tout dans **un unique
`Int32Array`**, vues nommées par `subarray`.

**Pourquoi, et ce que dit exactement le rapport 08.** Le facteur 70 mesuré
(0,86 µs contre 62,5 µs) n'oppose pas SoA et tableau d'objets : il oppose un
instantané *écrit champ par champ en dur* à un instantané *écrit par boucle de
clés dynamiques*, les deux en AoS. L'écart SoA/AoS propre est de ×4
(0,21 contre 0,86 µs) — dérisoire. Ce qui tranche n'est donc pas la vitesse,
c'est **qui garantit la discipline**. En AoS, les 0,86 µs dépendent d'un
développeur qui n'écrira jamais `for (const k of Object.keys(a))` ni
`structuredClone`, aujourd'hui et dans six mois ; le jour où il le fait, le coût
est multiplié par 70 et *rien ne casse* — ça devient juste lentement injouable.
En SoA à tampon unique, l'instantané est `s.mots.set(m.mots)` : il n'existe pas
de version lente à écrire. Le facteur 70 se supprime **structurellement** au lieu
de se surveiller.

Trois bénéfices qui viennent avec, et qui décident vraiment :
`empreinte()` lit un `Int32Array` mot par mot (5,5 µs mesuré, contre 11,1 µs
octet par octet) ; la disposition est identique en mémoire et sur le fil, donc
le netcode du palier 2 n'a rien à convertir ; et `Object.keys` sur des id
numériques, qui réordonne (piège §8 du rapport 04), ne peut pas exister.

**Ce qu'on perd, et qu'il faut assumer :** `m.c.x[i]` se lit moins bien que
`e.x`. On le compense par des noms de canaux en français et un formateur de
debug ; on ne le compense pas par des objets-vues, qui rallouent.

**Combien d'entités : 256.** Quatre raisons, dans l'ordre de poids :

1. **C'est la taille à laquelle toutes les mesures du dossier ont été faites** —
   instantané 0,21 µs, tick gras 9,06 µs, empreinte 5,52 µs. Choisir 256, c'est
   choisir des chiffres déjà vérifiés plutôt que des chiffres extrapolés.
2. **L'occupation réelle du prototype plafonne à ~120.** 2 joueurs + 12 ennemis
   à l'écran + 40 balles joueur + 24 balles ennemies + 4 grenades + 8 explosions
   + 32 débris/ramassables = 122. 256 laisse un facteur 2 sans jamais
   réallouer, et le critère de sortie du palier 0 est « 60 im/s sur mobile avec
   40 entités ».
3. **256 = 2⁸ :** l'index tient dans un octet, l'identité est
   `id = index | (generation << 8)`, un seul `int32` porte index + génération.
4. **27 Ko d'état total** (calcul plus bas) : ça tient en L2 partout, l'instantané
   est une seule copie, et 8 images d'historique de rollback font 222 Ko — la
   brique du palier 2 est offerte.

Au-delà de 256, le rapport 04 place le seuil de rentabilité d'une grille vers
250 entités actives. **Le plafond de 256 est donc aussi ce qui garantit que la
phase large du §5 n'est jamais nécessaire.** Les deux décisions se tiennent.

```ts
// entites.ts
export const NB_ENTITES = 256;      // 2⁸ : l'index tient dans un octet
export const NB_CANAUX  = 26;

/** Indice de canal. `m.mots[canal * NB_ENTITES + i]`, ou la vue `m.c.<nom>[i]`. */
export const CANAL = {
  genre:           0,  // GENRE_*, 0 = emplacement libre
  generation:      1,  // incrémentée à chaque libération, pour l'identité
  x:               2,  // Q24.8, pivot = milieu des pieds
  y:               3,  // Q24.8, axe écran, y vers le bas
  vx:              4,  // Q24.8 par image
  vy:              5,
  etat:            6,  // entier, jamais un pointeur de fonction (décision du brief)
  etatDepuis:      7,  // numéro d'image d'entrée dans l'état
  anim:            8,  // index d'animation dans l'AtlasBoites
  animImage:       9,  // index d'image dans l'animation
  animHorloge:    10,  // images restantes avant l'image suivante
  regard:         11,  // +1 vers la droite, -1 vers la gauche
  visee:          12,  // code de visée 0..10 (table du rapport 01)
  pv:             13,
  invulnJusqua:   14,  // numéro d'image ; hurtbox ignorée tant que image < valeur
  gelJusqua:      15,  // hitstop local ; l'entité est gelée tant que image < valeur
  couche:         16,  // COUCHE_* : ce que je suis
  masque:         17,  // COUCHE_* : ce que je peux toucher
  drapeaux:       18,  // DRAPEAU_*
  bodyL:          19,  // largeur de la body en pixels entiers, PAIRE
  bodyH:          20,  // hauteur de la body en pixels entiers
  degats:         21,
  variante:       22,  // archétype d'ennemi, type d'arme
  proprietaire:   23,  // id du tireur, ou 0
  minuterie:      24,  // compte à rebours générique (mèche, cadence, recul)
  traverseeJusqua:25,  // descente volontaire : traversables ignorées tant que image <
} as const;

/** Vues `subarray` sur `mots`. Elles partagent le tampon : `set()` les met à jour. */
export interface Canaux {
  readonly genre: Int32Array;        readonly generation: Int32Array;
  readonly x: Int32Array;            readonly y: Int32Array;
  readonly vx: Int32Array;           readonly vy: Int32Array;
  readonly etat: Int32Array;         readonly etatDepuis: Int32Array;
  readonly anim: Int32Array;         readonly animImage: Int32Array;
  readonly animHorloge: Int32Array;  readonly regard: Int32Array;
  readonly visee: Int32Array;        readonly pv: Int32Array;
  readonly invulnJusqua: Int32Array; readonly gelJusqua: Int32Array;
  readonly couche: Int32Array;       readonly masque: Int32Array;
  readonly drapeaux: Int32Array;     readonly bodyL: Int32Array;
  readonly bodyH: Int32Array;        readonly degats: Int32Array;
  readonly variante: Int32Array;     readonly proprietaire: Int32Array;
  readonly minuterie: Int32Array;    readonly traverseeJusqua: Int32Array;
}
```

**Disposition mémoire exacte du tampon `mots`** (`Int32Array`, ordre canal-majeur) :

| Plage (mots) | Octets | Contenu |
|---|---|---|
| `[0, 6656)` | 26 624 | 26 canaux × 256 entités, canal-majeur : `mots[c*256 + i]` |
| `[6656, 6912)` | 1 024 | `libres` : pile des emplacements libres |
| `[6912, 6928)` | 64 | `scalaires` : 6 utilisés, 10 réservés à zéro |
| **6 928 mots** | **27 712 o** | **= 27,1 Ko, une seule allocation, à vie** |

Canal-majeur et non entité-majeur : une passe qui ne lit que `x`, `y`, `vx`, `vy`
touche 4 Ko contigus au lieu de balayer 27 Ko par sauts de 104 octets.

```ts
export const SCA = {
  numeroImage: 0,   // incrémenté par pas() du domaine 01, avant tout le reste
  prngEtat:    1,   // domaine 01
  nbLibres:    2,
  cameraX:     3,   // Q24.8, domaine 05 — dans l'état parce qu'elle décide des apparitions
  cameraY:     4,
  grainePartie:5,
  // 6..15 réservés, maintenus à zéro, hachés quand même
} as const;

export const DEPART_CANAUX = 0;
export const DEPART_LIBRES = NB_CANAUX * NB_ENTITES;          // 6656
export const DEPART_SCALAIRES = DEPART_LIBRES + NB_ENTITES;   // 6912
export const NB_SCALAIRES = 16;
export const NB_MOTS = DEPART_SCALAIRES + NB_SCALAIRES;       // 6928

export interface Monde {
  /** Tout l'état sérialisable, et rien d'autre. L'instantané, c'est ce tampon. */
  readonly mots: Int32Array;
  readonly c: Canaux;              // vues sur mots
  readonly libres: Int32Array;     // vue sur mots
  readonly s: Int32Array;          // vue sur mots (scalaires)

  /** Décor. Immuable dans le prototype, donc hors instantané et hors empreinte. */
  readonly tuiles: Uint8Array;
  readonly largeurTuiles: number;
  readonly hauteurTuiles: number;

  /** Brouillons pré-alloués, reconstruits à chaque image, hors instantané. */
  readonly phaseLarge: PhaseLarge;
  readonly paires: Int32Array;     // 512 mots = 256 paires (attaquant, cible)
  readonly boitesLues: Int16Array; // 64 mots = 16 boîtes lues d'un coup
}

export function creerMonde(
  tuiles: Uint8Array, largeurTuiles: number, hauteurTuiles: number, graine: number,
): Monde;

/** Renvoie l'id (`index | generation << 8`), ou -1 si le pool est plein. */
export function creerEntite(m: Monde, genre: number, xQ: number, yQ: number): number;

/** Empile l'emplacement, incrémente la génération : les id anciens deviennent morts. */
export function detruireEntite(m: Monde, i: number): void;

export function indexDe(id: number): number;              // id & 0xff
export function estVivant(m: Monde, id: number): boolean; // genre ≠ 0 ET génération concordante
```

**Itération : toujours les 256 emplacements dans l'ordre d'index, jamais une
liste dense.** 256 lectures d'`int32` coûtent moins que le maintien d'une liste
dense, et surtout ça supprime par construction toute dépendance de l'ordre de
simulation à l'ordre d'allocation — le piège n°9 du rapport 04. La pile de
libres est dans l'instantané, donc même une restauration reproduit l'ordre
d'allocation à l'identique.

```ts
export const GENRE = {
  LIBRE: 0, JOUEUR: 1, ENNEMI: 2, TIR_JOUEUR: 3, TIR_ENNEMI: 4,
  GRENADE: 5, SOUFFLE: 6, RAMASSABLE: 7, DEBRIS: 8,
} as const;

export const COUCHE = {
  JOUEUR: 1, ENNEMI: 2, TIR_JOUEUR: 4, TIR_ENNEMI: 8,
  SOUFFLE: 16, RAMASSABLE: 32,   // 64 et 128 réservés
} as const;

export const DRAPEAU = {
  AU_SOL: 1, MUR_GAUCHE: 2, MUR_DROITE: 4, PLAFOND: 8,
  ACTEUR: 16,        // subit gravité + résolution X/Y ; sinon marche de projectile
  IGNORE_DECOR: 32,  // souffle, ramassables flottants
  MORT: 64,          // purgé en fin d'image
} as const;
```

### 2. Les trois boîtes

```ts
// boites.ts
/**
 * Boîtes par image d'animation, en pixels entiers, relatives au pivot
 * (milieu des pieds), pour un personnage **tourné vers la droite**.
 * 4 int16 par boîte : x, y, l, h. En axe écran, y vers le bas :
 * la boîte occupe les colonnes [x, x+l-1] et les lignes [y, y+h-1].
 * Aucun objet alloué : le GC ne voit jamais une boîte.
 */
export interface AtlasBoites {
  readonly debutAnim: Uint16Array;   // nAnims+1 : image globale = debutAnim[anim] + animImage
  readonly dureeImage: Uint8Array;   // nImages : durée en images de simulation
  readonly body: Int16Array;         // nImages × 4 — quasi constante, voir piège n°8
  readonly boitesHit: Int16Array;    // 4 int16 par boîte
  readonly debutHit: Uint16Array;    // nImages+1 : offsets en *boîtes*, pas en int16
  readonly boitesHurt: Int16Array;
  readonly debutHurt: Uint16Array;
}

/** Miroir horizontal autour du pivot. LE piège du jour 1. */
export function miroirX(x: number, l: number): number { return -(x + l); }

/**
 * Copie dans `sortie` les boîtes `hit` de l'image, déjà mises au miroir si
 * `regard < 0`, et déjà translatées en pixels monde. Renvoie le nombre de boîtes.
 * `sortie` est pré-allouée (m.boitesLues) : zéro allocation.
 */
export function lireHit(
  a: AtlasBoites, image: number, regard: number, pxX: number, pxY: number,
  sortie: Int16Array,
): number;

export function lireHurt(
  a: AtlasBoites, image: number, regard: number, pxX: number, pxY: number,
  sortie: Int16Array,
): number;

/** AABB en pixels entiers, bornes incluses des deux côtés. */
export function chevauchent(
  ax: number, ay: number, al: number, ah: number,
  bx: number, by: number, bl: number, bh: number,
): boolean {
  return ax < bx + bl && bx < ax + al && ay < by + bh && by < ay + ah;
}
```

Implémentation de `lireHit`, pour lever toute ambiguïté sur le miroir :

```ts
export function lireHit(
  a: AtlasBoites, image: number, regard: number, pxX: number, pxY: number,
  sortie: Int16Array,
): number {
  const d = a.debutHit[image], f = a.debutHit[image + 1];
  for (let k = d; k < f; k++) {
    const x = a.boitesHit[k * 4], y = a.boitesHit[k * 4 + 1];
    const l = a.boitesHit[k * 4 + 2], h = a.boitesHit[k * 4 + 3];
    const o = (k - d) * 4;
    // le miroir agit sur x seul ; y, l et h sont invariants
    sortie[o]     = pxX + (regard < 0 ? miroirX(x, l) : x);
    sortie[o + 1] = pxY + y;
    sortie[o + 2] = l;
    sortie[o + 3] = h;
  }
  return f - d;
}
```

### 3. La tilemap

```ts
// tuiles.ts
export const TUILE = 16;          // px
export const DECALAGE_TUILE = 4;  // 1 << 4 === 16 ; on indexe par >> 4, jamais par /

export const TUILE_DRAPEAU = {
  SOLIDE: 1,
  TRAVERSABLE: 2,   // « one-way » : bloque par le haut seulement
  MORTEL: 4,
  // bits 3..7 réservés à l'identifiant de pente (hors périmètre, voir plus bas)
} as const;

/** Hors carte : murs invisibles à gauche/droite, ciel libre en haut, vide mortel en bas. */
export function drapeauTuile(m: Monde, tx: number, ty: number): number;

/**
 * L'entité tient-elle à cette position en pixels, sans chevaucher de solide ?
 * `basAvant` = ligne des pieds AVANT la passe en cours ; passer
 * `IGNORE_TRAVERSABLE` pour désactiver la règle des plateformes traversables
 * (obligatoire sur l'axe X, et pendant une descente volontaire).
 */
export function positionLibre(
  m: Monde, pxX: number, pxY: number, l: number, h: number, basAvant: number,
): boolean;

export const IGNORE_TRAVERSABLE = 0x7fffffff;

export function auSol(m: Monde, pxX: number, pxY: number, l: number, h: number): boolean {
  return !positionLibre(m, pxX, pxY + 1, l, h, pxY);
}
```

**Convention de boîte, à ne jamais réinterpréter.** Le pivot est le **milieu des
pieds**. Pour une largeur `l` paire et une hauteur `h`, la body occupe les
colonnes `[pxX - l/2, pxX + l/2 - 1]` et les lignes `[pxY - h, pxY - 1]`. La
ligne `pxY` est donc la **première ligne sous les pieds** : c'est le sol.
Toute l'arithmétique de ±1 du moteur découle de cette phrase.

```ts
export function positionLibre(
  m: Monde, pxX: number, pxY: number, l: number, h: number, basAvant: number,
): boolean {
  const g = pxX - (l >> 1), d = g + l - 1;
  const ht = pxY - h,       b = pxY - 1;
  const tg = g >> DECALAGE_TUILE, td = d >> DECALAGE_TUILE;
  const th = ht >> DECALAGE_TUILE, tb = b >> DECALAGE_TUILE;
  for (let ty = th; ty <= tb; ty++) {
    for (let tx = tg; tx <= td; tx++) {
      const f = drapeauTuile(m, tx, ty);
      if ((f & TUILE_DRAPEAU.SOLIDE) !== 0) return false;
      // règle POSITIONNELLE, pas cinématique : le haut de la tuile est ty*16
      if ((f & TUILE_DRAPEAU.TRAVERSABLE) !== 0 &&
          basAvant <= (ty << DECALAGE_TUILE)) return false;
    }
  }
  return true;
}
```

> **Invariant démontrable** (et testé) : un acteur ne peut jamais se retrouver
> coincé *dans* une plateforme traversable. Si `basAvant ≤ hautPlateforme`, alors
> le corps entier est aux lignes `≤ basAvant - 1 < hautPlateforme` : il n'y a pas
> de chevauchement. Et s'il y a chevauchement, c'est que `basAvant >
> hautPlateforme`, donc la tuile n'est pas solide. Aucun état incohérent
> n'existe. C'est pour ça que `prevBottom` est une **variable locale de la passe
> Y** et pas un champ d'état, contrairement à ce que suggérait le rapport 04 :
> la passe Y est une seule fonction, la valeur ne survit pas à l'image.

### 4. Le déplacement

```ts
// deplacement.ts
export function deplacerActeur(m: Monde, i: number): void;
export function deplacerProjectile(m: Monde, i: number, vMax: number): void;

/** Appelée par pas() : boucle sur les 256 emplacements, dans l'ordre d'index. */
export function deplacerTout(m: Monde): void;
```

### 5. La phase large

```ts
// phaselarge.ts
/**
 * Contrat : `interroger` renvoie un **sur-ensemble** des candidats. Aucun faux
 * négatif autorisé ; les faux positifs sont la charge normale de la phase
 * étroite. C'est le seul contrat qu'une grille uniforme devra respecter pour se
 * substituer à l'implémentation triviale sans toucher au gameplay.
 * L'ordre renvoyé est **croissant par index d'emplacement**, toujours : c'est ce
 * qui rend la résolution de combat déterministe.
 */
export interface PhaseLarge {
  /** Appelée une fois par image, après le déplacement, avant le combat. */
  reconstruire(m: Monde): void;
  /**
   * Écrit dans `sortie` les index d'emplacement de la couche demandée dont la
   * boîte peut croiser l'AABB donnée. Renvoie le nombre écrit.
   * Passer `x0 = y0 = -0x7fffffff`, `x1 = y1 = 0x7fffffff` pour « tout ».
   */
  interroger(
    m: Monde, couche: number,
    x0: number, y0: number, x1: number, y1: number,
    sortie: Int32Array,
  ): number;
}

/** Prototype : six seaux par couche, remplis dans l'ordre d'index. AABB ignorée. */
export class PhaseLargeTriviale implements PhaseLarge { /* … */ }
```

### 6. L'instantané et l'empreinte

```ts
// instantane.ts
export interface Instantane { readonly mots: Int32Array; }   // longueur NB_MOTS

export function creerInstantane(): Instantane {
  return { mots: new Int32Array(NB_MOTS) };
}

/** 0,24 µs. Une ligne, et il n'existe pas de version lente à écrire. */
export function capturer(m: Monde, dest: Instantane): void {
  dest.mots.set(m.mots);
}

/** Idem en sens inverse. Les vues `subarray` restent valides : même tampon. */
export function restaurer(m: Monde, src: Instantane): void {
  m.mots.set(src.mots);
}

/**
 * FNV-1a 32 bits, **un mot à la fois**. 6 928 mots ≈ 6,2 µs par extrapolation
 * du 5,52 µs mesuré sur 6 144 mots (rapport 08) — soit 0,04 % d'une image.
 * Calculable à chaque image, inutile d'espacer.
 * Variante assumée : le FNV-1a canonique est octet par octet ; mot par mot est
 * 2× plus rapide (5,5 contre 11,1 µs) et suffit pour détecter une divergence.
 */
export function empreinte(m: Monde): number {
  let h = 0x811c9dc5 | 0;
  const d = m.mots;
  for (let k = 0; k < d.length; k++) h = Math.imul(h ^ d[k], 0x01000193);
  return h >>> 0;
}
```

Ce qui est **dans** l'empreinte : les 26 canaux des 256 emplacements (y compris
les libres, dont les canaux sont remis à zéro à la libération — sinon deux états
jouables identiques hachent différemment), la pile de libres, les 16 scalaires.
Ce qui est **dehors** : la tilemap (immuable), les seaux de phase large et le
tampon de paires (reconstruits à chaque image), tout ce qui vit dans le client.

> Ajouter un canal change la valeur de référence du test de rejouabilité. C'est
> voulu : le test doit se mettre à jour **délibérément**, dans le même commit.

---

## Les constantes

### Unités et plafonds

| Constante | Valeur | Q24.8 | D'où ça sort |
|---|---|---|---|
| `TUILE` | 16 px | — | rapport 04, piège n°2 : fixe le seuil de tunneling et la lisibilité |
| `NB_ENTITES` | 256 | — | mesures du rapport 08 faites à 256 ; occupation réelle ≈ 120 |
| `NB_CANAUX` | 26 | — | 27,1 Ko d'état total |
| `V_X_MAX` | 10 px/img | 2 560 | rapport 04 §4 : borne le sous-pas à 10 itérations |
| `V_CHUTE_MAX` | **12 px/img** | 3 072 | rapport 04 : sous le seuil de tunneling d'une tuile de 16 px, marge pour les plateformes de 8 px |
| `V_MONTEE_MAX` | 12 px/img | 3 072 | symétrie, et borne le sous-pas |
| `V_TIR_JOUEUR_MAX` | **16 px/img** | 4 096 | ≤ 24, seuil de traversée d'une `hurt` ennemie (voir invariant) |
| `V_TIR_ENNEMI_MAX` | **10 px/img** | 2 560 | ≤ 12, seuil de traversée de la `hurt` du joueur — **beaucoup plus étroite** |
| `IGNORE_TRAVERSABLE` | `0x7fffffff` | — | sentinelle entière, jamais `Infinity` |

**Arbitrage explicite `V_CHUTE_MAX`.** Le rapport 01 fixe la vitesse de chute
maximale du personnage à **8 px/img** (valeur de *feel*, domaine 01) ; le
rapport 04 impose **12 px/img** (valeur de *sûreté*, ce domaine). Les deux ont
raison et ne parlent pas de la même chose. Décision : le domaine 02 **borne à
12 px/img toute entité, sans exception**, et le domaine 01 s'auto-limite à 8
pour le personnage. Un ennemi lourd ou un débris peut donc chuter plus vite que
le joueur sans jamais mettre le moteur en danger.

### Les trois boîtes — valeurs du prototype

Personnage de 24 px de haut, tuile 16 px, résolution 320×180 (décision 5 du
rapport 01). Coordonnées relatives au pivot (milieu des pieds), y vers le bas.

| Entité / état | `body` (x, y, l, h) | `hurt` | `hit` |
|---|---|---|---|
| Joueur debout | (−6, −22, 12, 22) | (−4, −18, 8, 14) | — |
| Joueur accroupi | (−6, −12, 12, 12) | (−4, −10, 8, 8) | — |
| Joueur couché | (−10, −8, 20, 8) | (−6, −6, 12, 5) | — |
| Balle joueur | (−1, −1, 2, 2) | — | (−3, −3, 6, 6) |
| Ennemi fantassin | (−6, −22, 12, 22) | (−9, −26, 18, 26) | (−7, −22, 14, 22) |
| Ennemi tourelle | (−8, −16, 16, 16) | (−10, −20, 20, 20) | — |
| Balle ennemie | (−1, −1, 2, 2) | — | (−2, −2, 4, 4) |
| Souffle de grenade | — | — | (−32, −40, 64, 64) |

Lecture de la table, qui est **le** réglage de justice du jeu : la `hurt` du
joueur fait 8×14 pour un sprite de 24 px de haut — elle exclut la tête (4 px du
haut), les pieds (4 px du bas) et l'arme. La `hurt` de l'ennemi fantassin fait
18×26 pour un sprite de 24 : elle **déborde** de 2 px de chaque côté. La
générosité va toujours dans le sens du joueur, des deux côtés à la fois.

> **Invariant anti-tunneling entité-contre-entité, testé — et il n'est pas
> global.** La boucle de combat teste les boîtes à leur position d'arrivée : un
> projectile qui, en une image, saute par-dessus une cible ne la touche jamais.
> La condition est `vitesseMax(attaquant) ≤ largeurMin(hurt cible) +
> largeur(hit attaquant)`, **par couple**, et sur chaque axe :
>
> | Couple | seuil | plafond posé |
> |---|---|---|
> | tir joueur (hit 6×6) × hurt ennemi (min 18×26) | 24 px/img | **16** ✓ |
> | tir ennemi (hit 4×4) × hurt joueur (min **8**×8 accroupi) | **12 px/img** | **10** ✓ |
>
> C'est la contrepartie exacte de la hurtbox avare du joueur : en la réduisant à
> 8 px, on divise par deux la vitesse admissible des balles ennemies. Un plafond
> global à 16 px/img aurait laissé les balles ennemies traverser le joueur —
> défaut trouvé en exécutant le code de cette spécification, pas en le relisant.
> Toute arme plus rapide casse le test et devra passer par un balayage d'entité.

### Décor du prototype

| | Valeur | Pourquoi |
|---|---|---|
| Couloir | 200 × 12 tuiles = 3 200 × 192 px | 27 s de marche pure à 2 px/img, ~90 s avec les combats : la bonne taille pour « est-ce agréable ? » |
| Poids de la tilemap | 2 400 octets | tient en L1, `drapeauTuile` est un accès `Uint8Array` |
| Sol praticable | plat par segments, **aligné aux tuiles** | conséquence directe du hors-périmètre « pentes » |

---

## L'algorithme

### Ordre d'une image (contrat avec le domaine 01)

```
 1. m.s[SCA.numeroImage]++                                 (domaine 01)
 2. entrées → intentions du joueur : écrit vx, vy, etat    (domaine 01)
 3. IA ennemie : écrit vx, vy, etat                        (domaine 03)
 4. deplacerTout(m)                                        ← ce domaine
 5. m.phaseLarge.reconstruire(m)                           ← ce domaine
 6. resoudreCombat(m)                                      ← ce domaine
 7. purger(m)   — détruit les DRAPEAU.MORT                 ← ce domaine
 8. caméra                                                 (domaine 05)
 9. empreinte(m) — en test uniquement                      ← ce domaine
```

Les étapes 2 et 3 **écrivent `vx`/`vy`, jamais `x`/`y`**. Seul ce domaine
déplace. Une entité gelée (`numeroImage < gelJusqua`) saute les étapes 3 et 4
mais reste dans le monde et dans l'empreinte : le hitstop est un compteur *dans*
la simulation, jamais un tick sauté.

### `deplacerActeur`, pas à pas

```ts
export function deplacerActeur(m: Monde, i: number): void {
  const c = m.c;
  const l = c.bodyL[i], h = c.bodyH[i];
  const image = m.s[SCA.numeroImage];
  const traverse = image < c.traverseeJusqua[i];

  // ---------------------------------------------------------------- axe X
  // 1. borner : la borne existe pour majorer le nombre de sous-pas, pas pour
  //    corriger le gameplay — le domaine 01 se limite plus bas de lui-même.
  const vx = borner(c.vx[i], -V_X_MAX, V_X_MAX);
  c.vx[i] = vx;

  // 2. viser en Q24.8, puis raisonner en pixels entiers.
  const xVise = (c.x[i] + vx) | 0;
  let px = c.x[i] >> SUB;              // >> et non |0 : floor arithmétique, correct à x < 0
  const pxVise = xVise >> SUB;
  const py = c.y[i] >> SUB;
  const pas = pxVise > px ? 1 : pxVise < px ? -1 : 0;

  // 3. avancer d'UN pixel à la fois en testant devant. Au plus 10 tours.
  //    Sur l'axe X, une plateforme traversable n'est JAMAIS un obstacle.
  let bloque = false;
  while (px !== pxVise) {
    if (!positionLibre(m, px + pas, py, l, h, IGNORE_TRAVERSABLE)) { bloque = true; break; }
    px += pas;
  }

  // 4. si bloqué, on se colle au mur et on JETTE la fraction : sinon on
  //    ré-accumulerait un reste qui ferait vibrer l'acteur contre le mur.
  c.x[i] = bloque ? (px << SUB) : xVise;
  c.drapeaux[i] &= ~(DRAPEAU.MUR_GAUCHE | DRAPEAU.MUR_DROITE);
  if (bloque) {
    c.vx[i] = 0;
    c.drapeaux[i] |= pas > 0 ? DRAPEAU.MUR_DROITE : DRAPEAU.MUR_GAUCHE;
  }

  // ---------------------------------------------------------------- axe Y
  const vy = borner(c.vy[i], -V_MONTEE_MAX, V_CHUTE_MAX);
  c.vy[i] = vy;

  // basAvant : la ligne des pieds AVANT la passe. Variable locale, pas un champ.
  const basAvant = traverse ? IGNORE_TRAVERSABLE : c.y[i] >> SUB;

  const yVise = (c.y[i] + vy) | 0;
  let py2 = c.y[i] >> SUB;
  const pyVise = yVise >> SUB;
  const pxFinal = c.x[i] >> SUB;       // X est déjà résolu : on l'utilise, pas l'ancien
  const pasY = pyVise > py2 ? 1 : pyVise < py2 ? -1 : 0;

  let bloqueY = false;
  while (py2 !== pyVise) {
    if (!positionLibre(m, pxFinal, py2 + pasY, l, h, basAvant)) { bloqueY = true; break; }
    py2 += pasY;
  }
  c.y[i] = bloqueY ? (py2 << SUB) : yVise;
  c.drapeaux[i] &= ~DRAPEAU.PLAFOND;
  if (bloqueY) {
    c.vy[i] = 0;
    if (pasY < 0) c.drapeaux[i] |= DRAPEAU.PLAFOND;
  }

  // 5. l'appui se TESTE, il ne se déduit pas du blocage : un acteur qui n'a pas
  //    bougé de l'image (vy = 0 après un atterrissage) doit rester au sol.
  if (auSol(m, c.x[i] >> SUB, c.y[i] >> SUB, l, h)) c.drapeaux[i] |= DRAPEAU.AU_SOL;
  else c.drapeaux[i] &= ~DRAPEAU.AU_SOL;
}
```

**Pourquoi X puis Y, et pas l'inverse ni les deux ensemble.**

Le mode d'échec qu'on élimine s'appelle le *blocage d'angle*. En déplacement
diagonal d'un coup, on constate un chevauchement puis il faut **décider** sur
quel axe repousser. La règle classique — repousser sur l'axe de plus petite
pénétration — est juste en géométrie et fausse en jeu : en longeant un sol de
tuiles jointives, la pénétration verticale (1 à 2 px, la gravité de l'image) est
la plus petite, on repousse verticalement, correct ; mais dès qu'un coin de
tuile entre dans le calcul, le plus petit axe bascule, le personnage est éjecté
horizontalement, et il s'accroche sur les joints d'un sol pourtant parfaitement
plat. Le correctif partiel (plus grand chevauchement d'abord) laisse subsister
une oscillation infinie dans les passages étroits.

**En séparant les axes, la question ne se pose jamais : quand on résout X, la
réponse est horizontale par construction. Il n'y a rien à décider, donc rien à
décider mal.** Le « collide and slide » vient gratuitement : on s'arrête en X
contre le mur, et on avance quand même en Y — donc on glisse le long du mur au
lieu d'y coller. Même mécanisme pour glisser sous un plafond.

**L'ordre X d'abord** est celui que Monteiro impose pour que les pentes soient
ajoutables : une pente est un obstacle que le mouvement *horizontal* doit
traverser en ajustant Y. Résoudre Y d'abord plaquerait l'acteur à la hauteur de
pente de sa position *actuelle*, puis l'avancer en X le laisserait enfoncé dans
la pente à la nouvelle position — il faudrait corriger Y une deuxième fois. Avec
X d'abord, la correction de pente et la gravité sont la **même passe**. Sans
pentes, l'ordre est indifférent au comportement observable ; on prend quand même
X d'abord, parce que c'est l'ordre qui survit à l'ajout du §« hors périmètre ».

**Pourquoi le sous-pas de 1 pixel, et pas un test à l'arrivée.** Le déplacement
pixel par pixel *est* un balayage continu déguisé : il est impossible de le
tunneliser, il donne le point d'impact exact, il gère le glissement sans y
penser, et il coûte **0,0014 ms/image mesuré** pour 200 projectiles à 24 px/img
contre un test discret à 0,00009 ms — 16× plus cher, et 0,008 % du budget
d'image. Le débat de performance n'existe pas.

### `deplacerProjectile` : marche de Bresenham entière

Un projectile n'est pas un acteur : c'est un point qui ne glisse pas et qui meurt
au contact. Faire X entièrement puis Y entièrement lui ferait suivre un chemin en
L et donnerait un point d'impact faux en diagonale. On marche donc les deux axes
entrelacés, en entiers, sans division :

```ts
/** `vMax` vient de la couche : V_TIR_JOUEUR_MAX ou V_TIR_ENNEMI_MAX. */
export function deplacerProjectile(m: Monde, i: number, vMax: number): void {
  const c = m.c;
  const vx = borner(c.vx[i], -vMax, vMax);
  const vy = borner(c.vy[i], -vMax, vMax);
  c.vx[i] = vx; c.vy[i] = vy;      // on réécrit : la vitesse stockée ne doit pas mentir
  const xa = (c.x[i] + vx) | 0, ya = (c.y[i] + vy) | 0;

  let px = c.x[i] >> SUB, py = c.y[i] >> SUB;
  const pxA = xa >> SUB, pyA = ya >> SUB;
  let dx = pxA - px, dy = pyA - py;
  const sx = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const sy = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  dx = dx < 0 ? -dx : dx;
  dy = dy < 0 ? -dy : dy;

  let err = dx - dy;                 // au plus max(dx, dy) = 16 tours
  while (px !== pxA || py !== pyA) {
    const e2 = err << 1;
    if (e2 > -dy) { err -= dy; px += sx; }
    if (e2 <  dx) { err += dx; py += sy; }
    if ((drapeauTuile(m, px >> DECALAGE_TUILE, py >> DECALAGE_TUILE)
         & TUILE_DRAPEAU.SOLIDE) !== 0) {
      // on s'arrête au dernier pixel libre : l'explosion se dessine devant le mur
      c.x[i] = (px - sx) << SUB;
      c.y[i] = (py - sy) << SUB;
      c.vx[i] = 0; c.vy[i] = 0;
      c.etat[i] = ETAT_IMPACT_DECOR;
      return;
    }
  }
  c.x[i] = xa; c.y[i] = ya;          // fraction conservée : pas de dérive
}
```

Une réserve, assumée et documentée : un pas diagonal peut couper le coin entre
deux tuiles solides diagonalement adjacentes, ce qu'un DDA strict
(Amanatides–Woo) ne fait pas. Le décor du prototype ne contient aucune
configuration de ce type, et le cas est figé par un test.

### `resoudreCombat` : cinq croisements bipartites, nommés

```ts
export function resoudreCombat(m: Monde): void {
  croiser(m, COUCHE.TIR_JOUEUR, COUCHE.ENNEMI,     EFFET.DEGATS);
  croiser(m, COUCHE.TIR_ENNEMI, COUCHE.JOUEUR,     EFFET.DEGATS);
  croiser(m, COUCHE.ENNEMI,     COUCHE.JOUEUR,     EFFET.DEGATS);   // contact
  croiser(m, COUCHE.SOUFFLE,    COUCHE.ENNEMI | COUCHE.JOUEUR, EFFET.DEGATS);
  croiser(m, COUCHE.JOUEUR,     COUCHE.RAMASSABLE, EFFET.RAMASSER);
}
```

`croiser` lit la couche attaquante via `phaseLarge.interroger`, la couche cible
de même, puis teste `hit × hurt` en double boucle, dans l'ordre croissant
d'index d'emplacement des deux côtés — l'ordre est la seule chose qui compte
pour le déterminisme. Une cible est ignorée si `numeroImage < invulnJusqua`, si
`proprietaire` de l'attaquant est son propre id, ou si `(attaquant.masque &
cible.couche) === 0`. Les paires retenues sont empilées dans `m.paires`, puis
l'effet est appliqué en une seconde passe — ainsi une balle qui touche deux
ennemis dans la même image se comporte de façon indépendante de l'ordre
d'application.

Coût mesuré du motif réel — 40 balles × 30 ennemis, 1 200 tests : **0,0020 ms**.
Trois ordres de grandeur sous le budget de 2 ms alloué à toute la simulation.

---

## Le tunneling : les chiffres, et pourquoi il n'existe pas ici

**La condition d'échec d'un test discret** : une entité de largeur `w` traverse
sans être vue un mur d'épaisseur `T` si son déplacement par image `d` vérifie
`d > T + w`.

| Cas, tuile de 16 px à 60 Hz | seuil | px/s |
|---|---|---|
| projectile ponctuel contre un mur d'une tuile | d > 16 px/img | 960 |
| balle de 4 px contre un mur d'une tuile | d > 20 px/img | 1 200 |
| balle de 4 px contre une plateforme de 8 px | d > 12 px/img | 720 |
| joueur de 12 px de large contre un mur d'une tuile | d > 28 px/img | 1 680 |

**Le seuil de *gêne* est deux fois plus bas : d ≈ T/2 = 8 px/img (480 px/s).**
Bien avant de traverser, un test discret détecte l'impact en retard : la balle
apparaît *dans* le mur avant d'exploser. C'est le vrai seuil de décision, et la
vitesse de balle du rapport 01 (8 px/img) est pile dessus — raison
supplémentaire pour ne pas se contenter d'un test à l'arrivée.

**Ce que ce domaine décide :**

1. **Sous-pas de 1 px pour les acteurs, marche de Bresenham pour les
   projectiles.** Les deux sont des balayages continus : le tunneling contre le
   décor est **impossible par construction**, à n'importe quelle vitesse. Les
   plafonds ci-dessous n'existent donc pas pour empêcher le tunneling, mais pour
   **majorer le nombre d'itérations** et garder un point d'impact lisible.
2. **Plafond de vitesse de chute : 12 px/img (720 px/s), appliqué à toute
   entité, sans exception.** Sans plafond, une gravité de 0,4 px/img² atteint
   16 px/img en 40 images (0,66 s) et 32 px/img en 80 images : une chute de
   quatre tuiles suffirait à traverser le sol si on retirait un jour le
   sous-pas. C'est le piège n°3 du rapport 04, celui qui « n'apparaît que sur le
   premier grand puits, à deux jours de la sortie ». On le pose au premier
   commit ; il coûte une ligne.
3. **Projectiles rapides : plafond par couche, 16 px/img pour le joueur,
   10 px/img pour les ennemis.** Contre le décor, la marche de Bresenham reste
   exacte à n'importe quelle vitesse — seul le nombre de tours augmente. Le
   plafond est donc contraint par **le tunneling entité-contre-entité**, qui lui
   n'est pas balayé : la boucle de combat teste les boîtes à leur position
   d'arrivée. Le seuil dépend du couple attaquant/cible, et la hurtbox avare du
   joueur (8 px) le divise par deux du côté des balles ennemies — d'où deux
   plafonds et non un (voir l'invariant du §« constantes »). La roquette et le
   laser du palier 1, qui voudront 24 à 32 px/img, casseront le test et devront
   brancher un balayage d'entité : le point d'extension est nommé et gardé.

---

## La phase large : pourquoi il n'en faut pas, et l'interface quand même

**Aucune structure spatiale dans le prototype.** Trois raisons, chiffrées :

1. **La collision décor, qui est 95 % des requêtes, est déjà O(1).** La tilemap
   *est* la grille uniforme : `drapeauTuile` est un accès `Uint8Array` indexé par
   `(py >> 4) * largeur + (px >> 4)`. Le couloir fait 2 400 octets — il tient
   dans le L1. Il n'y a rien à partitionner.
2. **Un run-and-gun ne fait jamais du tous-contre-tous.** Il fait cinq tests
   **bipartites** nommés, et le motif réel — 40 balles × 30 ennemis, 1 200
   tests — coûte **0,0020 ms**. La grille uniforme, elle, ne devient rentable
   qu'à partir de n ≈ 80–100 en tous-contre-tous, et *coûte* plus qu'elle ne
   rapporte en dessous (reconstruction des seaux).
3. **Le seuil où elle deviendrait utile est au-dessus de notre capacité.** Le
   rapport 04 place l'ajout d'une grille à « le profileur montre > 1 ms sur la
   phase de collision », ce qui n'arrive qu'au-delà de ~250 entités actives. Le
   pool en contient 256 au total, particules exclues. Le cas ne peut pas se
   produire.

**Mais l'interface existe dès le premier commit**, parce qu'elle coûte 20 lignes
et qu'elle est la différence entre une demi-journée et une réécriture : toute
requête entité-contre-entité passe par `PhaseLarge.interroger`, jamais par une
boucle sur les 256 emplacements écrite en dur dans `combat.ts`. Une grille
uniforme (cellule = 2 tuiles = 32 px, seaux pré-alloués en `Int32Array` avec
compteurs, reconstruits chaque image sans allocation) se substitue alors sans
toucher au gameplay, à deux conditions que le contrat écrit : **sur-ensemble
sans faux négatif**, et **ordre croissant par index d'emplacement**. Un quadtree
ne sert à rien ici : les entités sont de taille comparable et réparties
uniformément sur un écran, c'est le cas où la grille uniforme domine.

---

## Les pentes : hors périmètre, explicitement

**Il n'y a pas de pentes dans le prototype, et il n'y aura pas de code de pente
écrit « au cas où ».** Le rapport 04 les chiffre à **1,5 jour** — un cinquième du
budget total de sept jours — et « la moitié des bugs », pour cinq règles dont
aucune n'est optionnelle (X avant Y ; l'arête la plus haute côté X ; la tuile
pleine adjacente ignorée en horizontal ; le `groundSnapTolerance` de 8 px
conditionné à `auSol && vy ≥ 0` ; la tuile sous le centre X prioritaire en
descente). Ce n'est pas le genre de code qu'on écrit à moitié.

**Ce qui reste préparé, et qui coûte zéro :** les bits 3 à 7 du drapeau de tuile
sont **réservés à l'identifiant de pente** et maintenus à zéro ; l'ordre X puis Y
est déjà celui qu'exigent les pentes ; `positionLibre` est le seul point où une
hauteur de sol par colonne s'insérerait. L'ajout se fait dans un fichier
`pentes.ts` et une branche dans `positionLibre`, sans toucher à `deplacement.ts`.

**Ce que ça impose au level design — c'est une contrainte, pas une gratuité, et
elle appartient au domaine 05 :**

- **Le sol est plat par segments, et chaque segment est aligné à la tuile.** Il
  n'y a **pas de montée automatique de marche** (`step-up`) : un rebord de 1 px
  arrête la course aussi net qu'un mur de 3 tuiles. Toute surface praticable doit
  donc être un bord de tuile entier.
- **Les changements de hauteur se franchissent au saut, jamais à la marche.**
  Avec les valeurs du rapport 01 (apex 48 px, portée horizontale 64 px), les
  bornes du level design sont : **marche montante ≤ 32 px (2 tuiles)** pour rester
  confortable, 48 px (3 tuiles) au maximum absolu ; **trouée ≤ 48 px (3 tuiles)**
  confortable, 64 px (4 tuiles) au maximum absolu.
- **La verticalité passe par les plateformes traversables**, qui sont le décor
  par défaut d'un run-and-gun à étages, pas l'exception — c'est ce qui permet le
  rythme « je monte, je tire en diagonale vers le bas ». C'est un drapeau de
  tuile, jamais un type d'entité.
- **Le relief décoratif ne doit pas être solide.** Gravats, tuyaux, caisses
  penchées : du dessin, avec la tuile solide alignée derrière.
- **Un décor urbain / industriel — passerelles de métal, toits, conteneurs,
  escaliers en marches d'une tuile — se conçoit entièrement comme ça.** Le
  rapport 04 le dit et je le confirme : c'est une contrainte de thème, tenable
  sur un couloir, et à rouvrir au niveau 2 si le jeu tient.

---

## Hors périmètre, et où ça se branche plus tard

| Écarté | Pourquoi | Point de branchement |
|---|---|---|
| **Les pentes** | 1,5 j, la moitié des bugs (ci-dessus) | bits 3–7 du drapeau de tuile, branche dans `positionLibre`, fichier `pentes.ts` |
| **Les solides mobiles** (plateforme mobile, presse, pic descendant) | le prototype est un couloir sans boss ni véhicule : rien ne les réclame. Le rapport 04 les chiffre à 1 j | passe `deplacerSolides()` **avant** l'étape 4, avec `riding`/push/carry/squish, ordre Solides → Acteurs → Combat écrit en commentaire en tête de la boucle dès aujourd'hui |
| **Toute phase large** (grille, quadtree) | 0,0020 ms mesuré sur le motif réel | interface `PhaseLarge` déjà en place, contrat écrit |
| **Balayage continu (swept AABB)** | ne rapporte rien de plus que le sous-pas et le Bresenham, exige une division en virgule fixe | — |
| **Entités qui se poussent (dynamique/dynamique)** | **jamais**, même après le prototype. Les ennemis se traversent ; seul le décor est solide | — |
| **Destruction du terrain** | faisable (c'est un `Uint8Array`), mais fait entrer la tilemap dans l'instantané et dans l'empreinte, et casse le rendu de tuiles en lot | ajouter `tuiles` au tampon `mots` |
| **Échelles, accroche de corniche, saut mural, friction, glace, eau** | ne sont pas des mécaniques de ce genre | — |
| **Les particules** | ne sont **pas** des entités : elles vivent dans le client, hors simulation, hors empreinte | — |
| **Le rollback** | pas de réseau dans le prototype | `capturer`/`restaurer` existent déjà ; 8 images = 222 Ko |

---

## Les tests

Tous dans `packages/engine`, sans hôte, `vitest run`.

### `boites.test.ts` — le miroir, écrit le jour 1

| Cas | Entrée | Attendu |
|---|---|---|
| **Le piège** : boîte décentrée | `miroirX(3, 6)` | `-9` (et **pas** `-3`) |
| Boîte symétrique autour du pivot | `miroirX(-4, 8)` | `-4` — **invariante**. C'est le cas qui démasque le bug `x' = -x`, lequel renverrait `4` |
| Boîte de 1 px sur le pivot | `miroirX(0, 1)` | `-1` — le cas qui ne se voit qu'à 1 px près |
| Involution | `miroirX(miroirX(x,l), l) === x` pour tout `(x,l)` de la table du prototype | vrai |
| Arêtes | arête droite du miroir `= -(arête gauche de l'original)` | vrai |
| Largeur et vertical | `l`, `y`, `h` inchangés par le miroir | vrai |
| `lireHurt` du joueur debout, `regard = -1`, pivot en (100, 50) | — | une boîte `(96, 32, 8, 14)` — car `miroirX(-4, 8) = -4` |
| `lireHit` de la balle joueur, `regard = -1`, pivot en (0, 0) | — | `(-3, -3, 6, 6)` — symétrique, donc invariante |
| Image sans boîte active (frame data) | `debutHit[i+1] === debutHit[i]` | `lireHit` renvoie `0`, n'écrit rien dans `sortie` |

### `tuiles.test.ts`

- `drapeauTuile(-1, 5)` et `drapeauTuile(largeur, 5)` → `SOLIDE` (murs de couloir).
- `drapeauTuile(3, -1)` → `0` (on peut sauter au-dessus de l'écran).
- `drapeauTuile(3, hauteur)` → `MORTEL`, non solide (on tombe dans le vide).
- Indexation négative : `(-1) >> 4 === -1`, pas `0` — un test qui fige le
  `>>` contre une régression en `(x / 16) | 0`.
- `positionLibre` sur une body 12×22 dont le coin touche exactement l'arête d'une
  tuile : libre à 1 px près des deux côtés.

### `deplacement.test.ts`

Carte de test engendrée en code : couloir de 40×12 tuiles, sol plein sur la
ligne `ty = 10` (pixels 160–175), mur plein en colonne `tx = 7` (pixels 112–127),
plateforme traversable sur la ligne `ty = 7` (haut = pixel 112). Acteur de
body 12×22.

**Toutes les valeurs de ce tableau ont été obtenues en exécutant le code de
cette spécification, pas en le raisonnant.**

| Cas | Situation | Attendu |
|---|---|---|
| Arrêt net contre le mur | body 12 large, `x = px(100)`, `vx = px(4)`, sol | image 1 : `x === px(104)`. Image 2 : la marche s'arrête à `px = 106` (arête droite 111), `x === 106 << 8` exactement, `vx === 0`, `MUR_DROITE` levé |
| Fraction jetée au blocage | même cas avec `x = px(100) + 128` | `x === 106 << 8`, **pas** `106 << 8 + 128` |
| Fraction conservée sinon | `x = px(10) + 100`, `vx = 200`, aucun obstacle | `x === px(10) + 300` (le reste sous-pixel est le `& 0xFF`, aucun champ dédié) |
| Glissement le long du mur | `vx = px(4)` bloqué **et** `vy = px(2)` libre | X bloqué, Y appliqué en entier : l'acteur descend le long du mur |
| **Pas de blocage d'angle** | 600 images à `vx = px(2)`, `vy = px(1)` sur un sol de tuiles jointives | `x` passe de 20 à 1 220 px, **exactement +2 px à chaque image**, 0 interruption, aucun `MUR_*` levé, `AU_SOL` levé les 600 images, `y === px(160)` sans un pixel d'enfoncement |
| Atterrissage | chute depuis `y = px(100)`, sol à `ty = 10` | s'arrête à `y === px(160)`, `vy === 0`, `AU_SOL` levé, corps aux lignes 138–159 |
| Appui persistant | 60 images au repos sur le sol, gravité appliquée | `AU_SOL` reste levé les 60 images et `y` ne bouge pas (l'appui se **teste**, il ne se déduit pas du blocage) |
| Plafond | montée à `vy = -px(6)` sous un plafond | `vy === 0`, `PLAFOND` levé, `AU_SOL` bas |
| **Plafonnement de la chute** | `vy` forcée à `px(40)`, sans obstacle | après l'appel : `vy === px(12)` et le déplacement vaut exactement 12 px |
| Anti-tunneling par balayage | `vy = px(12)` répété, sol 16 px d'épaisseur | s'arrête sur le sol, jamais dessous, quel que soit le point de départ sous-pixel |
| Nombre de sous-pas borné | instrumentation : compteur d'itérations | ≤ 10 en X, ≤ 12 en Y, pour toute entrée |
| **Traversable, atterrissage** | chute depuis `y = px(100)` sur la plateforme `ty = 7` (haut = 112) | s'arrête à `y === px(112)`, `AU_SOL` levé |
| **Traversable, montée par le bas** | depuis `y = px(145)`, `vy = -px(8)` ×4 | aucun blocage, `y === px(113)` : `basAvant (145) > hautPlateforme (112)` |
| **Traversable, le piège du rapport 04** | pieds à `y = px(120)`, donc corps chevauchant la plateforme, puis retombée | **retraverse vers le bas** et atterrit sur le sol à `y === px(160)` — il n'atterrit **pas** à 112 |
| Descente volontaire | deux traversables empilées (`ty = 7` et `ty = 8`), `traverseeJusqua = numeroImage + 1` | traverse la première et **atterrit sur la seconde à `y === px(128)`** — un timer de 10 images ferait traverser les deux, c'est le bug rageant à ne pas écrire |
| Traversable sur l'axe X | course horizontale dans une colonne `TRAVERSABLE` | jamais d'obstacle |
| Jamais coincé dedans | 3 600 images de saut aléatoire (graine fixe) sous/sur des traversables | l'invariant `positionLibre(position courante)` est vrai à chaque image |

### `projectiles.test.ts`

Mur = tuile `tx = 2`, soit les pixels 32 à 47. Tir depuis `x = 0` à `px(8)`.

| Cas | Attendu (valeurs exécutées) |
|---|---|
| Progression libre | images 1 à 3 : `x >> 8` = 8, 16, 24 ; `etat === 0` |
| Impact | image 4 : `x === 31 << 8` — **le dernier pixel libre**, pas le premier pixel du mur ; `etat === ETAT_IMPACT_DECOR` ; `vx === 0` |
| Tir diagonal `(px(6), px(6))` | arrive en `(6, 6)` en passant par les 6 pixels **diagonaux**, jamais par un chemin en L |
| Plafond | `vx = px(40)` → après l'appel `vx === px(16)` et `x >> 8 === 16` (la vitesse stockée est réécrite, elle ne ment pas) |
| Nombre de tours | ≤ 16 pour toute vitesse admissible |
| **Invariant de non-tunneling entité** | pour chacun des 5 croisements : `vitesseMax(attaquant) ≤ largeurMin(hurt cible) + largeur(hit attaquant)`, sur les deux axes. Assertion statique. C'est le garde-fou qui cassera quand la roquette du palier 1 arrivera — et c'est lui qui a démasqué le plafond global erroné pendant la rédaction |
| Coin diagonal | deux tuiles solides diagonalement adjacentes, tir dans le coin → le test **fige le comportement actuel** (passage) avec un commentaire disant ce qu'un DDA strict ferait |

### `combat.test.ts`

- Balle joueur × hurt ennemi : touche à 1 px de chevauchement, ne touche pas à
  0 px (bornes incluses des deux côtés).
- `invulnJusqua` : la cible est ignorée tant que `numeroImage < invulnJusqua`,
  touchée à l'image exacte d'expiration.
- `proprietaire` : une balle ne touche jamais son tireur.
- Masques : `(masque & couche) === 0` → aucun test effectué.
- **Ordre déterministe** : une balle qui chevauche deux ennemis dans la même
  image produit les paires dans l'ordre croissant d'index d'emplacement, quel que
  soit l'ordre de création des ennemis.

### `instantane.test.ts`

- `capturer` puis `restaurer` sur un monde arbitraire : `empreinte` identique.
- **Aller-retour** : 100 images → `capturer` → 100 images → `restaurer` → 100
  images rejouées avec les mêmes entrées → même empreinte que la première fois.
- Emplacement libéré : tous ses canaux sont à zéro, donc deux mondes jouablement
  identiques mais d'historiques d'allocation différents ont la **même** empreinte.
- Les vues `subarray` survivent à `restaurer` (même tampon).
- Coût : `capturer` < 5 µs et `empreinte` < 50 µs sur la machine de CI —
  bornes larges d'un facteur 8 sur les mesures (0,24 et 6,2 µs), pour ne pas
  rendre la CI instable tout en attrapant une régression de classe.

### `rejouabilite.test.ts` — le test qui protège tout le reste

Rejouer **3 600 images** (une minute) d'un flux d'entrées enregistré à graine
fixe, et comparer l'empreinte finale à une constante figée dans le dépôt. Trente
lignes. Il attrape un `Math.random` oublié, un flottant glissé dans une
trajectoire, un `Object.keys` sur des id numériques, un tri instable, un `dt`
qui se serait invité. Il doit exister **avant la troisième journée de code**.
Il doit aussi tourner dans les trois navigateurs — c'est la seule preuve
empirique de déterminisme inter-moteurs que le dossier n'a pas pu produire.

---

## Ce dont je dépends

### Du domaine 01 — le contrat exact que j'attends

```ts
// packages/engine/src/base/fixe.ts
export const SUB: 8;
export const UN: 256;                                   // 1 px
export function px(n: number): number;                  // (n * UN) | 0
export function versPx(q: number): number;              // q >> SUB — floor, jamais |0
export function arrondiPx(q: number): number;           // (q + 128) >> SUB
export function fmul(a: number, b: number): number;     // Math.round(a * b / 256) | 0
export function signe(n: number): number;
export function borner(v: number, min: number, max: number): number;

// packages/engine/src/pas.ts
export function pas(m: Monde, entrees: Uint8Array): void;   // un octet par joueur, jamais de dt
```

Cinq exigences, dans l'ordre où elles me casseraient :

1. **`versPx` est `q >> SUB`, pas `(q / 256) | 0`.** Le décalage fait un *floor*
   arithmétique (`-1 >> 8 === -1`) ; la division tronque vers zéro et introduit
   une asymétrie à `x < 0`. Tout mon indexage de tuiles en dépend. Un test chez
   vous, un test chez moi.
2. **`pas()` appelle mes fonctions dans l'ordre du §« Ordre d'une image », et
   n'écrit jamais `x` ni `y`** — seulement `vx`, `vy`, `etat`. Les étapes 4 à 7
   sont à moi. L'ordre est à écrire en commentaire en tête de `pas()`.
3. **`m.s[SCA.numeroImage]` est incrémenté en tout premier**, avant les entrées.
   `invulnJusqua`, `gelJusqua` et `traverseeJusqua` sont des **numéros d'image
   absolus** comparés à cette valeur, pas des compteurs décrémentés.
4. **Le personnage s'auto-limite à 8 px/img en chute** (valeur de feel du
   rapport 01). Je borne à 12 pour toute entité de toute façon ; si vous
   dépassez 12, je vous corrige silencieusement et votre courbe de saut ne sera
   pas celle que vous avez réglée.
5. **Aucun flottant, aucun `Math.sin/cos/atan2/pow/exp/log/hypot`, aucun `**`,
   `Date.now`, `performance.now`, `for…in`** dans `engine`. La règle ESLint et
   le `check:` du brief sont notre garde-fou commun ; mon empreinte est le
   détecteur.

Je fournis en retour : `Monde`, `creerMonde`, `creerEntite`, `detruireEntite`,
`deplacerTout`, `resoudreCombat`, `purger`, `capturer`, `restaurer`,
`empreinte`, et la disposition mémoire ci-dessus — le domaine 01 n'a pas à
connaître l'intérieur du tampon `mots`, seulement `m.c.<canal>[i]` et `m.s[…]`.

### Du domaine 03 (ennemis)

L'état ennemi est **l'entier `CANAL.etat`**, avec `etatDepuis` pour l'ancienneté.
Les ennemis écrivent `vx`, `vy`, `etat`, `anim`, `regard` — jamais `x`, `y`,
`drapeaux`, ni les canaux de boîte. Ils lisent `DRAPEAU.AU_SOL`,
`DRAPEAU.MUR_GAUCHE`, `DRAPEAU.MUR_DROITE` pour leurs demi-tours.

### Du domaine 09 (art engendré par code)

L'`AtlasBoites` est **une donnée engendrée**, pas un fichier : `debutAnim`,
`dureeImage`, `body`, `boitesHit`/`debutHit`, `boitesHurt`/`debutHurt`. Deux
exigences : **le pivot est le milieu des pieds** (toute autre convention casse
le miroir et la body), et **la `body` ne change pas d'une image d'animation à
l'autre à l'intérieur d'une même posture** — sinon on se retrouve coincé dans un
mur en changeant d'animation. Un changement de posture (debout → accroupi →
debout) doit tester `positionLibre` à la nouvelle taille et **refuser** si
bloqué ; je fournis la fonction.

### Du domaine 05 (niveaux)

La tilemap `Uint8Array` de `largeurTuiles × hauteurTuiles`, tuiles de 16 px,
drapeaux `SOLIDE | TRAVERSABLE | MORTEL`, bits 3–7 à zéro. Et les trois
contraintes de level design du §« pentes » : sol plat par segments aligné à la
tuile, marche montante ≤ 32 px (48 px absolu), trouée ≤ 48 px (64 px absolu).
`cameraX`/`cameraY` vivent dans mes scalaires parce qu'elles décident des
apparitions : elles sont dans l'empreinte.

### Du client

Rien. Il lit `m.c.x[i] >> 8` et `m.c.y[i] >> 8` pour dessiner, à l'entier, sans
interpolation. L'overlay de debug des trois boîtes est du client et appelle
`lireHit`/`lireHurt` — c'est le meilleur demi-jour du projet, il n'est pas
optionnel.
