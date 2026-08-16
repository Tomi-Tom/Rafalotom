# Spécification : la couche de rendu PixiJS, la caméra de rendu, et l'audio synthétisé

> Domaine 06. Périmètre : `packages/client/src/rendu/**` et `packages/client/src/audio/**`,
> plus le montage React du canvas. Rien de ce qui est décrit ici ne vit dans `engine`.

## Ce que ça fait, en cinq lignes

Le client reçoit à chaque image un **tampon de commandes de dessin** rempli par `engine`
(structure de tableaux typés, zéro allocation) et une position de caméra en Q24.8.
Il transforme ça en appels PixiJS : douze couches explicites, un pool de `Sprite`
recyclés, un atlas unique **engendré par code** au démarrage, deux modes de mélange et
jamais plus. La caméra devient un décalage entier calculé **indépendamment par plan de
parallaxe** ; le tremblement s'applique après l'arrondi. Le son est entièrement
synthétisé en Web Audio, six bruitages décrits en données, déverrouillés par le clic de
l'écran titre. React monte le canvas une fois et se tait.

---

## Les fichiers

### `packages/client/src/rendu/`

| Fichier | Contenu | ~lignes |
|---|---|---|
| `couches.ts` | L'énumération `Couche`, les capacités par couche, les facteurs de parallaxe. **Aucun import.** C'est le fichier qu'on lit pour comprendre l'ordre de dessin. | 60 |
| `tampon.ts` | `TamponDeCommandes` (structure de tableaux `Int32Array`), `creerTampon()`, `viderTampon()`, `ajouter()`. Alloué une fois, jamais réalloué. | 90 |
| `atlas.ts` | `construireAtlas(peintres)` : peint les trames dans un `OffscreenCanvas` 512×512, empaquetage en étagères, padding 2 + extrusion 1, produit la table `Texture[]`, les pivots et les **silhouettes**. | 180 |
| `empaquetage.ts` | L'algorithme d'étagères pur (entrée : tailles ; sortie : rectangles). Testable sans navigateur. | 70 |
| `pool-sprites.ts` | `PoolDeCouche` : croissance par blocs de 32, jamais de rétrécissement, masquage des surplus par plage. | 90 |
| `dessinateur.ts` | Le cœur : `Dessinateur.dessiner(tampon, camera)`. Prend une `FabriqueSprite` en paramètre → testable en Node avec une fausse fabrique. | 220 |
| `camera-rendu.ts` | `decalagesParPlan(camXQ, camYQ, sortieX, sortieY)` — arrondi entier indépendant par plan. Pur, testé. | 60 |
| `tremblement.ts` | `secousse(traumatisme, noImage)` → `{dx, dy}` entiers. PRNG xorshift32 **local au client**. Pur, testé. | 55 |
| `echelle.ts` | `calculerCadrage(largeurFenetre, hauteurFenetre)` → `{facteur, largeurCss, hauteurCss, gauche, haut, portrait}`. Pur, testé. | 70 |
| `plans-de-fond.ts` | Ciel dégradé + deux plans répétables, 5 `Sprite` fixes hors tampon. | 110 |
| `police.ts` | Police bitmap 5×7 engendrée : glyphes `0-9 A-Z . : × ◇ - / %`. Table nom→trame. | 90 |
| `hud.ts` | `ecrireHud(tampon, etatAffiche)` : ajoute des commandes sur la couche `Interface`. Pur, testé. | 130 |
| `moteur-de-rendu.ts` | Cycle de vie : `creerRendu(conteneur)` → `{dessiner, redimensionner, detruire}`. C'est le seul fichier qui appelle `renderer.init()` et `renderer.destroy()`. | 160 |
| `index.ts` | Réexports. | 15 |

### `packages/client/src/audio/`

| Fichier | Contenu | ~lignes |
|---|---|---|
| `contexte.ts` | `AudioContext` créé **paresseusement dans le geste utilisateur**, chaîne maître (gain → compresseur → sortie), `deverrouiller()`, `suspendre()`, `reprendre()`, `estActif()`. Copie assumée de `Wolfenstom3D/src/engine/audio/engine.ts`. | 110 |
| `interprete.ts` | `playSpec` / `playLayer` / `applyEnvelope` / `buildNoiseBuffer` — repris **tels quels** de Wolfenstom3D, plus un `StereoPannerNode` inséré avant le gain maître. | 130 |
| `banque.ts` | Les six bruitages en données (`Record<IdSon, SoundSpec>`). Aucun fichier. | 150 |
| `lecteur.ts` | `jouerEvenements(evenements, camXPx)` : panoramique, atténuation, anti-répétition, plafond de voix. | 100 |
| `index.ts` | Réexports. | 10 |

### Ailleurs

| Fichier | Contenu |
|---|---|
| `packages/client/src/composants/ToileDeJeu.tsx` | Le composant React. ~70 lignes, ne rend jamais rien après le montage. |
| `packages/client/src/composants/OverlayPortrait.tsx` | Le voile « tourne ton appareil ». DOM, pas canvas. |
| `packages/engine/src/rendu/trames.ts` | **Partagé.** La table `Trame` (nom → index) : `engine` émet des index de trame, `atlas.ts` les peint. Aucun pixel dedans, que des noms et des entiers. |
| `scripts/check-rendu.ts` | Vérifie : `@pixi/react` absent de `package.json` ; `new Application(` absent du dépôt ; aucun `import` de `pixi.js` hors de `src/rendu/` ; aucun littéral objet/tableau dans `dessinateur.ts` entre les marqueurs `/* CHEMIN CHAUD */`. |
| `scripts/check-poids.ts` | Échoue si le bundle client dépasse **150 Ko brotli**. |

---

## Les types et signatures

### La frontière : le tampon de commandes

> **C'est mon contrat le plus important avec le domaine 01.** Un `readonly DrawCommand[]`
> tel qu'écrit dans le rapport 06 alloue 300 à 600 objets par image, soit 18 000 à
> 36 000 objets par seconde : c'est exactement le motif qui déclenche le ramasse-miettes
> au pire moment. Je demande une structure de tableaux, remplie en place.

```ts
// packages/client/src/rendu/tampon.ts

/** Capacité dure du tampon. 2048 × 8 champs ≈ 40 Ko, alloués une seule fois. */
export const CAPACITE_COMMANDES = 2048;

/**
 * Structure de tableaux : une commande de dessin est un indice `i` commun à tous
 * les tableaux. Aucun objet n'est créé pendant la partie.
 */
export interface TamponDeCommandes {
  /** Couche de dessin, voir `Couche`. */
  readonly couche: Uint8Array;
  /** Index de trame dans l'atlas (voir `Trame`). */
  readonly trame: Uint16Array;
  /** Position monde, virgule fixe Q24.8 (256 sous-unités par pixel). */
  readonly xQ: Int32Array;
  readonly yQ: Int32Array;
  /** Teinte multiplicative, 0xFFFFFF = neutre. */
  readonly teinte: Uint32Array;
  /** Opacité 0..255. */
  readonly alpha: Uint8Array;
  /** Orientation, 0..63 (1/64 de tour). 0 = pas de rotation. */
  readonly angle: Uint8Array;
  /** bit 0 : miroir horizontal. bit 1 : coordonnées écran (ignore la caméra). */
  readonly drapeaux: Uint8Array;
  /** Nombre de commandes valides. Remis à 0 au début de chaque image. */
  nb: number;
}

export function creerTampon(): TamponDeCommandes;
export function viderTampon(t: TamponDeCommandes): void;

/** Ajout d'une commande. Renvoie false si la capacité est atteinte. */
export function ajouter(
  t: TamponDeCommandes,
  couche: number, trame: number, xQ: number, yQ: number,
  teinte: number, alpha: number, angle: number, drapeaux: number,
): boolean;
```

**Si le domaine 01 refuse la structure de tableaux** et impose `DrawCommand[]`, alors la
seule variante acceptable est un tableau **réutilisé d'une image à l'autre**, dont les
objets sont eux aussi réutilisés (pool d'objets côté `engine`), avec un champ `nb` séparé
plutôt que `.length`. Un `adaptateur.ts` de 30 lignes le recopie dans le tampon : coût
mesurable ~0,02 ms pour 600 commandes, zéro allocation. **Ce qui est rédhibitoire, c'est
un tableau frais et des littéraux objets par image.**

### L'état de caméra pour le rendu

```ts
// packages/client/src/rendu/camera-rendu.ts

/** Ce que `engine` publie chaque image. Lecture seule côté rendu. */
export interface CameraSimulee {
  /** Position du coin haut-gauche de la vue, en Q24.8, monde. */
  readonly xQ: number;
  readonly yQ: number;
  /** Traumatisme courant, 0..255. 255 = secousse maximale. */
  readonly traumatisme: number;
}

/**
 * Remplit `sortieX`/`sortieY` (12 entiers chacun) avec le décalage en pixels
 * entiers de chaque couche. L'arrondi est fait **par plan**, jamais mutualisé.
 */
export function decalagesParPlan(
  cam: CameraSimulee,
  sortieX: Int32Array,
  sortieY: Int32Array,
): void;
```

### Le dessinateur

```ts
// packages/client/src/rendu/dessinateur.ts
import type { Container, Sprite, Texture } from 'pixi.js';

/** Injectée pour rendre le dessinateur testable en Node avec une fausse fabrique. */
export interface FabriqueSprite {
  creerSprite(): Sprite;
  creerConteneur(): Container;
}

export interface Atlas {
  readonly textures: readonly Texture[];
  readonly ancreX: Float32Array;
  readonly ancreY: Float32Array;
  /** `silhouette[t]` = index de la version blanche de la trame `t`. */
  readonly silhouette: Uint16Array;
}

export class Dessinateur {
  constructor(fabrique: FabriqueSprite, atlas: Atlas, racine: Container);
  /** Un appel par image. Ne fait aucune allocation. */
  dessiner(tampon: TamponDeCommandes, cam: CameraSimulee, noImage: number): void;
  /** Statistiques de développement (F3). */
  readonly stats: { spritesDessines: number; commandesRejetees: number };
}
```

### L'échelle

```ts
// packages/client/src/rendu/echelle.ts

export const LARGEUR_INTERNE = 320;
export const HAUTEUR_INTERNE = 180;

export interface Cadrage {
  /** Facteur d'agrandissement. Entier ≥ 1, sauf fenêtre plus petite que 320×180. */
  readonly facteur: number;
  /** Taille CSS du canvas, en pixels CSS. */
  readonly largeurCss: number;
  readonly hauteurCss: number;
  /** Position CSS du canvas dans son conteneur — **entière**, jamais un pourcentage. */
  readonly gauche: number;
  readonly haut: number;
  /** Vrai si la fenêtre est plus haute que large : on affiche le voile de rotation. */
  readonly portrait: boolean;
}

export function calculerCadrage(largeurFenetre: number, hauteurFenetre: number): Cadrage;
```

### L'audio

```ts
// packages/client/src/audio/banque.ts — types repris de Wolfenstom3D

export type IdSon = 'tir' | 'impact' | 'saut' | 'explosion' | 'mort' | 'ramassage';

export const SONS: Record<IdSon, SoundSpec>;

// packages/client/src/audio/lecteur.ts

/** Ce que `engine` publie chaque image : structure de tableaux, capacité 32. */
export interface EvenementsSonores {
  readonly id: Uint8Array;    // index dans ORDRE_SONS
  readonly xPx: Int32Array;   // position monde en pixels entiers, pour le panoramique
  nb: number;
}

export function jouerEvenements(ev: EvenementsSonores, camXPx: number): void;
```

---

## Les constantes

### Couches de dessin — l'ordre est figé au premier commit

```ts
export const enum Couche {
  Ciel               = 0,
  FondLointain       = 1,
  FondProche         = 2,
  Decor              = 3,
  Ramassables        = 4,
  Joueurs            = 5,
  Ennemis            = 6,
  ProjectilesAllies  = 7,
  ProjectilesEnnemis = 8,   // TOUJOURS au-dessus de tout ce qui précède
  Effets             = 9,
  EffetsAdditifs     = 10,  // seule couche en mélange additif
  Interface          = 11,  // jamais décalée par la caméra, jamais secouée
}
export const NB_COUCHES = 12;
```

Les couches 0, 1, 2 ne sont **pas** alimentées par le tampon : ce sont cinq `Sprite` fixes
gérés par `plans-de-fond.ts` (le décor lointain n'influence aucune règle, il n'a rien à
faire dans `engine`). Les couches 3 à 11 sont alimentées par le tampon.

**Pourquoi les projectiles ennemis au-dessus :** dans un jeu où l'on meurt en un coup
(rg-05 §E), un projectile ennemi caché derrière un sprite d'ennemi est une mort que le
joueur n'a pas vue venir. C'est une règle de lisibilité, pas d'esthétique.

### Capacités et budget de sprites

| # | Couche | Capacité dure | Typique observé attendu | Pourquoi ce plafond |
|---|---|---|---|---|
| 0-2 | Plans de fond | 5 (fixes) | 5 | 1 ciel + 2 × 2 tuiles répétées |
| 3 | Décor | 264 | ~90 | 21 colonnes × 12 rangées de tuiles 16 px visibles |
| 4 | Ramassables | 12 | 2 | 1 arme + 1 grenade à l'écran |
| 5 | Joueurs | 24 | 8 | 1 joueur × 8 pièces de pantin ; 2 joueurs en coop plus tard |
| 6 | Ennemis | 96 | 40 | 10 ennemis simultanés × 6 pièces (2 archétypes) |
| 7 | Projectiles alliés | 32 | 12 | cadence de tir max × durée de vie |
| 8 | Projectiles ennemis | 48 | 16 | 10 ennemis × 4 projectiles en vol |
| 9 | Effets | 48 | 12 | douilles, poussière, éclats |
| 10 | Effets additifs | 48 | 16 | 2 explosions × 8 halos |
| 11 | Interface | 64 | 34 | HUD complet + compteur de développement |
| | **Total** | **636** | **~245** | |

Une commande dont la couche est pleine est **ignorée silencieusement en production** et
comptée dans `stats.commandesRejetees` (assertion en développement). Les plafonds sont
choisis pour que la priorité soit structurelle : les couches critiques (projectiles
ennemis, interface) ne peuvent jamais être privées de place par un excès d'effets.

**Seuil d'alerte : 400 sprites.** Au-delà, `F3` passe le compteur en rouge.

### Parallaxe — facteurs en Q0.8 (256 = 1,0)

| Couche | Facteur X | Q0.8 | Facteur Y | Q0.8 | Justification |
|---|---|---|---|---|---|
| Ciel | 0 | 0 | 0 | 0 | dégradé fixe, 0 octet (rg-05 §C) |
| FondLointain | 0,250 | **64** | 0,050 | **13** | rg-05 §C ; vertical amorti ×0,2 |
| FondProche | 0,551 | **141** | 0,109 | **28** | rg-05 §C : 0,55 ; 141/256 = 0,5508 |
| Décor → EffetsAdditifs | 1,0 | **256** | 1,0 | **256** | le plan de jeu |
| Interface | 0 | 0 | 0 | 0 | coordonnées écran |

Les facteurs verticaux sont amortis d'un facteur 0,2 (rg-05 §C : « sinon l'horizon bondit
à chaque saut »).

### Résolution et échelle

| Constante | Valeur | Unité | Origine |
|---|---|---|---|
| `LARGEUR_INTERNE` | 320 | px | Décision figée du README (×6 = 1920) |
| `HAUTEUR_INTERNE` | 180 | px | idem |
| `resolution` du renderer | **1** | — | On n'applique **jamais** `devicePixelRatio` (rg-06 §5) |
| `antialias` | `false` | — | |
| `scaleMode` de l'atlas | `'nearest'` | — | rg-06 §5, règle 3 |
| `image-rendering` CSS | `pixelated` | — | rg-06 §5, règle 3 |
| Facteur minimal | 1 | — | |
| Facteur maximal | 8 | — | 2560×1440 → ×8 = 2560×1440 exact |
| Tuile de décor | 16 | px | rg-05 §F |
| Hauteur du joueur | 24 | px | 180/24 = 7,5 hauteurs à l'écran ; l'arcade cadre à ~7 (rg-05 §A). **Hypothèse à confirmer par le domaine 09.** |

### Atlas

| Constante | Valeur | Justification |
|---|---|---|
| Taille | 512×512 | 512×512×4 = **1 Mio de VRAM**. Le rapport 06 plafonne à ~12 Mo ; on en utilise un douzième |
| Padding entre trames | 2 px | rg-06 §5 : bavure des voisins |
| Extrusion du bord | 1 px | idem |
| Rotation dans l'empaquetage | interdite | rg-06 : mauvais échange |
| Nombre de trames estimé | ~150 utiles + ~150 silhouettes = **300** | pantin 8 pièces × 4 variantes, 2 ennemis × 6 pièces × 3, projectiles, tuiles, ramassages, effets, 40 glyphes |
| Coût de construction | **3 à 8 ms** au montage | 300 dessins de formes géométriques dans un canvas 512² |
| Format en mémoire | RGBA8 non compressé | pas de fichier, donc pas de question de PNG/WebP/AVIF |

**Il n'y a aucun fichier d'image dans ce projet.** Tout le §5 « pipeline d'assets » du
rapport 06 (free-tex-packer, PNG contre AVIF, préchargement) tombe : l'art est engendré
par code (décision du README). L'empaquetage devient 70 lignes maison exécutées au
démarrage, et le poids réseau de l'art est **zéro octet**.

### Tremblement d'écran

| Constante | Valeur | Unité | Origine |
|---|---|---|---|
| `AMPLITUDE_MAX` | 4 | px internes | 1,25 % de la largeur : visible, sous le seuil de nausée (rg-05 §1) |
| Loi d'amplitude | `amplitude = AMPLITUDE_MAX × (trauma/255)²` | — | modèle « trauma » quadratique, rg-05 §A |
| Décroissance attendue | **4 par tick** | /image à 60 Hz | 255 → 0 en 64 ticks ≈ 1,07 s. **Décroissance à la charge de `engine`.** |
| Traumatisme : tir du joueur | 24 | — | ≈ 0,35 px d'amplitude : perceptible, jamais gênant |
| Traumatisme : impact ennemi | 60 | — | ≈ 0,22 × 4 = 0,88 px |
| Traumatisme : explosion de grenade | 180 | — | ≈ 2,0 px |
| Traumatisme : mort du joueur | 255 | — | 4 px |
| PRNG du tremblement | xorshift32 **client**, graine = `noImage` | — | voir « L'algorithme », étape 4 |

### Teintes

| Usage | Valeur | Note |
|---|---|---|
| Neutre | `0xFFFFFF` | |
| Flash d'impact (silhouette) | `0xFFFFFF` | 3 images, cf. hitstop 2-3 images du README |
| Flash de mort (silhouette) | `0xFF6060` | 6 images |
| Ennemi variante « blindé » | `0x8090C0` | échange de palette gratuit |
| Invulnérabilité de réapparition | alternance `alpha` 255 / 96, période 8 images, 120 images | README : invulnérabilité 120 images |
| Explosion, images 0-3 | `0xFFFFFF`, alpha 255 | couche `EffetsAdditifs` |
| Explosion, images 4-9 | `0xFF9030`, alpha 230 → 100 | |
| Explosion, images 10-15 | `0x802000`, alpha 100 → 0 | |
| Halo de projectile | `0xFFD060`, alpha 140 | couche `EffetsAdditifs`, en plus du sprite opaque |

### Audio — la banque, chiffrée

Format repris de `Wolfenstom3D/src/engine/audio/sfx.ts` : un son est une pile de couches,
chaque couche est un oscillateur ou une rafale de bruit, avec une enveloppe de gain en
points `[décalage secondes, valeur, mode]`.

| Son | Couche | Forme | Hauteur départ → arrivée | Durée | Enveloppe de gain | Filtre |
|---|---|---|---|---|---|---|
| **tir** | 1 | `square` | 620 → 90 Hz (exp, 50 ms) | 0,070 s | 0,22 → 0,001 (exp) | passe-bande 1800 Hz, Q 1,5 |
| | 2 | `noise` | — (decay 0,020 s) | 0,060 s | 0,14 → 0,001 (exp) | passe-haut 2500 Hz |
| **impact** | 1 | `square` | 1500 → 240 Hz (exp, 60 ms) | 0,080 s | 0,20 → 0,001 (exp) | — |
| | 2 | `noise` | — (decay 0,015 s) | 0,050 s | 0,16 → 0,001 (exp) | passe-haut 3500 Hz |
| **saut** | 1 | `sine` | 220 → 520 Hz (exp, 90 ms) — **montante** | 0,100 s | 0 → 0,14 (lin, 10 ms) → 0,001 (exp) | — |
| **explosion** | 1 | `noise` | — (decay 0,180 s) | 0,600 s | 0,45 → 0,001 (exp) | passe-bas 420 Hz |
| | 2 | `sine` | 90 → 28 Hz (exp, 400 ms) | 0,450 s | 0,35 → 0,001 (exp) | — |
| | 3 | `noise`, délai 0,015 s | — (decay 0,040 s) | 0,150 s | 0,25 → 0,001 (exp) | passe-haut 2000 Hz |
| **mort** | 1 | `sawtooth` | 480 → 42 Hz (exp, 700 ms) | 0,750 s | 0,28 → 0,001 (exp) | passe-bas 1600 Hz |
| | 2 | `noise` | — (decay 0,220 s) | 0,500 s | 0,18 → 0,001 (exp) | passe-bande 700 Hz, Q 0,8 |
| **ramassage** | 1-3 | 3 × `sine`, délais 0 / 0,060 / 0,120 s | 523 / 659 / 880 Hz (fixes) | 0,130 s | 0 → 0,13 (lin, 12 ms) → 0,001 (exp) | — |

Détails de mise en œuvre :

- **Hauteurs randomisées** (comme `between()` dans Wolfenstom3D, pour éviter la mitraille
  monotone) : `tir` couche 1 tire sa fréquence de départ dans **[560, 680] Hz** ;
  `impact` dans **[1350, 1650] Hz**. Le `Math.random()` du client est autorisé — il est
  hors simulation. **Il ne doit jamais remonter dans `engine`.**
- **Aucune rampe exponentielle vers 0** : toujours vers 0,001 (contrainte de Web Audio,
  déjà gérée par `applyEnvelope`).
- Gain maître **0,7**, puis `DynamicsCompressor` par défaut, comme Wolfenstom3D — c'est
  lui qui empêche l'écrêtage quand quatre explosions se superposent.

### Audio — latence, panoramique, plafonds

| Constante | Valeur | Origine |
|---|---|---|
| `latencyHint` | `'interactive'` | |
| `AudioContext.baseLatency` attendu | **5,80 ms** (= 256/44100) | rapport 06 §4, mesuré |
| Coût d'un déclenchement | médiane **0,0 ms**, p95 0,1 ms, max 0,3 ms | rapport 06 §4, mesuré |
| Anticipation de planification | **0** — on joue à `audioCtx.currentTime` | anticiper ajouterait de la latence pour rien |
| Panoramique | `pan = clamp((xPx − camXPx − 160)/160, −1, 1) × 0,6` | 0,6 : au-delà, un son plein à gauche devient inaudible au casque |
| Atténuation hors-champ | son ignoré si `|xPx − camXPx − 160| > 320` | un pixel hors-champ sur deux écrans |
| Anti-répétition | même `id` au plus **une fois par 2 images** (33 ms) | sinon huit tirs simultanés se peignent en filtre en peigne |
| Plafond de voix | **24 couches en vol** ; au-delà, la nouvelle est rejetée | pas un souci de CPU (0,0 ms) mais de mixage |
| Pool d'objets audio | **aucun** | rapport 06 §4 : « il ne faut pas construire de pool », les nœuds sont jetables |
| Musique | **hors périmètre du prototype** | et si elle arrive : `<audio>` + `MediaElementAudioSourceNode`, jamais `decodeAudioData` (42 Mo pour 2 min) |

---

## L'algorithme

### A. Au montage (une fois)

1. `ToileDeJeu` monte, `useEffect([])` démarre. Drapeau `vivant = true`.
2. `new WebGLRenderer()` puis `await renderer.init({ width: 320, height: 180,
   resolution: 1, antialias: false, background: 0x000000, preference: 'webgl',
   powerPreference: 'high-performance', hello: false })`.
   **`init` est asynchrone en Pixi v8** : c'est le piège n°1 de `<StrictMode>` (voir §F).
3. `construireAtlas()` : pour chaque entrée de la table `Trame`, appeler le peintre fourni
   par le domaine 09 dans un `OffscreenCanvas`, empaqueter en étagères (tri par hauteur
   décroissante), padding 2, extrusion 1 px. Puis **peindre la silhouette** de chaque
   trame : même canvas, `globalCompositeOperation = 'source-in'` sur un remplissage blanc.
   Créer **une** `TextureSource` (`scaleMode: 'nearest'`) et N `Texture` partageant la
   source, chacune avec son `Rectangle` de trame. Remplir `ancreX/ancreY` avec les pivots
   fournis par le domaine 09 (normalisés : `pivotPx / tailleTrame`).
4. Créer 12 `Container` enfants d'un `Container` racine, dans l'ordre de `Couche`.
   **L'ordre des enfants est l'ordre de dessin ; on ne le change jamais, on ne trie
   jamais.** Fixer `container.sortableChildren = false` partout.
5. Créer les 5 sprites des plans de fond, dont le ciel : une texture 1×180 de dégradé
   peinte au canvas, étirée horizontalement à 320 (étirement exact, pas d'échantillonnage
   intermédiaire).
6. Poser le canvas dans le conteneur, appliquer `calculerCadrage`, brancher le
   `ResizeObserver` et `visibilitychange`.
7. Démarrer la boucle `requestAnimationFrame`.

### B. Par image, le dessin (dans l'ordre exact)

1. **Décalages de caméra.** `decalagesParPlan(cam, DECALAGE_X, DECALAGE_Y)` :

   ```ts
   for (let c = 0; c < NB_COUCHES; c++) {
     // Math.floor et non >>16 : camXQ × 256 dépasse l'entier 32 bits au-delà
     // de 32 768 px de niveau. Le couloir fait 14 000 px, mais on ne veut pas
     // d'une bombe à retardement dans la longueur des niveaux.
     sortieX[c] = Math.floor((cam.xQ * PARALLAXE_X[c]) / 65536);
     sortieY[c] = Math.floor((cam.yQ * PARALLAXE_Y[c]) / 65536);
   }
   ```

   **C'est ici que se joue le scintillement du fond.** L'erreur à ne pas commettre est de
   calculer `camPx = floor(camXQ/256)` **une fois** puis `decalage = floor(camPx × 0,25)` :
   le plan lointain ne bougerait alors que d'un pixel tous les quatre pixels de caméra, par
   à-coups corrélés à l'arrondi du plan de jeu. Chaque plan doit arrondir **son propre
   produit**.

2. **Position des sprites.** Pour une commande d'indice `i`, couche `c` :

   ```ts
   sx = (xQ[i] >> 8) - DECALAGE_X[c] + secousseX;
   sy = (yQ[i] >> 8) - DECALAGE_Y[c] + secousseY;
   ```

   **On arrondit la position de l'entité et la caméra séparément, jamais leur
   différence.** Contre-exemple à garder en tête : avec `floor((x − cam)/256)`, une tuile
   à x=100,0 et un ennemi à x=100,4 basculent d'un pixel à des fractions de caméra
   différentes — l'ennemi se met à trembler d'un pixel par rapport au sol sur lequel il
   marche. Avec deux arrondis séparés, la distance affichée entre deux objets d'un même
   plan vaut `floor(a) − floor(b)`, indépendante de la caméra : le plan glisse d'un bloc.
   `>> 8` est un plancher correct y compris pour les valeurs négatives (décalage
   arithmétique sur `Int32`).

3. **Commandes en coordonnées écran** (`drapeaux & 2`, et toute la couche `Interface`) :
   `DECALAGE = 0`, `secousse = 0`. Le HUD ne tremble pas.

4. **Tremblement** — calculé une fois par image, **après** les décalages, **jamais** avant :

   ```ts
   // PRNG local au client : le tremblement n'entre pas dans la simulation, donc
   // il n'a pas besoin du PRNG à graine de `engine` (et ne doit pas le consommer,
   // ce qui décalerait la suite pseudo-aléatoire des règles).
   let etat = (noImage * 0x9E3779B1) | 0;
   const suivant = () => { etat ^= etat << 13; etat ^= etat >>> 17; etat ^= etat << 5; return etat; };
   const amp = Math.floor((AMPLITUDE_MAX * cam.traumatisme * cam.traumatisme) / 65025);
   secousseX = amp === 0 ? 0 : (suivant() % (2 * amp + 1)) - amp;
   secousseY = amp === 0 ? 0 : (suivant() % (2 * amp + 1)) - amp;
   ```

   Le tremblement est **entier**, appliqué à toutes les couches sauf `Interface`, et il
   n'est jamais relu par quoi que ce soit. `noImage` comme graine rend la fonction pure et
   donc testable ; et un rejeu produit le même tremblement, sans que la simulation n'en
   dépende.

5. **Distribution par couche.** Un premier passage compte les commandes par couche
   (`compteur: Int32Array(12)`), un second les place. Deux passages sur 600 entiers coûtent
   quelques microsecondes et évitent d'avoir à trier — **on ne trie jamais par image**.

6. **Application sur les sprites.** Pour chaque couche, pour `j` de 0 à `compteur[c]−1` :

   ```ts
   const s = pool.obtenir(j);           // agrandit par blocs de 32 si nécessaire
   s.texture = atlas.textures[trame];   // même TextureSource pour toutes : 0 changement de texture
   s.anchor.set(atlas.ancreX[trame], atlas.ancreY[trame]);
   s.x = sx; s.y = sy;
   s.scale.x = (drapeaux & 1) ? -1 : 1;
   s.rotation = ANGLES_RAD[angle];      // table de 64 réels précalculée au démarrage
   s.tint = teinte;
   s.alpha = alpha / 255;
   s.visible = true;
   ```

   Puis masquer la plage `[compteur[c], precedent[c])` et mémoriser `precedent[c] =
   compteur[c]`. **On ne parcourt jamais tout le pool** : seulement le delta.

7. **`renderer.render(racine)`.** Un seul appel.

### C. Nombre d'appels de dessin

Une seule `TextureSource` pour tout le jeu (l'atlas engendré), plus deux textures de plan
de fond → le lot ne se vide que sur le **changement de mode de mélange**. Les sprites de
la couche `EffetsAdditifs` reçoivent `blendMode = 'add'` **une fois, à leur création dans
le pool**, jamais par image. Résultat attendu : **2 appels de dessin par image** (normal,
puis additif), quel que soit le nombre de sprites. C'est la mise en œuvre littérale de la
règle du rapport 06 : « ne change pas de `blendMode` sprite par sprite ; dessine tous les
normaux, puis tous les additifs ».

### D. La teinte : ce qu'elle peut et ce qu'elle ne peut pas

**Le point technique qui gouverne tout le reste : `tint` en Pixi est un produit.**
`couleurFinale = couleurTexture × tint`. Une teinte ne peut donc que **noircir**. Écrire
`sprite.tint = 0xFFFFFF` sur un ennemi ne le blanchit pas — c'est le neutre. Le « flash
blanc à l'impact » ne s'obtient pas avec `tint`, contrairement à ce que le raccourci
habituel laisse croire.

**La solution retenue, et elle est gratuite ici : la silhouette.** Comme l'art est
engendré par code, l'atlas contient pour chaque trame `t` une version entièrement blanche
`silhouette[t]`, peinte au moment de la construction par un `source-in` blanc sur la même
forme. Le flash consiste alors à **changer d'index de trame**, pas à ajouter un sprite :

- `engine` émet `trame = silhouette[t]` et `teinte = 0xFFFFFF` pendant les 3 images de
  flash d'impact (cohérent avec le hitstop de 2-3 images du README) ;
- pour un flash coloré (mort, ennemi enflammé), `teinte = 0xFF6060` sur la même
  silhouette — le produit d'une silhouette blanche par une teinte donne exactement la
  teinte. **C'est le seul cas où `tint` peint une couleur pure.**

Coût : zéro sprite supplémentaire, zéro changement de mode de mélange, zéro branchement
dans le chemin chaud, et le doublement de l'atlas (300 trames au lieu de 150) reste à
1 Mio de VRAM.

**L'additif des explosions.** Couche `EffetsAdditifs` uniquement, `blendMode = 'add'` posé
à la création du sprite. Avec de l'alpha prémultiplié (le défaut de Pixi v8), l'équation
est `dst + src × alpha` : baisser `alpha` baisse exactement la contribution lumineuse, ce
qui donne un fondu propre sans changer de mode. D'où la rampe chiffrée du tableau des
teintes : blanc plein pendant 4 images, orange pendant 6, rouge sombre qui s'éteint en 6.
Un projectile lumineux émet **deux** commandes : son sprite opaque sur
`ProjectilesAllies`/`ProjectilesEnnemis`, et un halo `0xFFD060` alpha 140 sur
`EffetsAdditifs`. Jamais de `blendMode` additif ailleurs — c'est vérifié par une assertion
en développement : `additif ⟺ couche === EffetsAdditifs`.

**Ce qu'on ne fait pas :** aucun filtre, aucun shader, aucun `ColorMatrixFilter`. Un filtre
force un rendu dans une cible intermédiaire et vide le lot — c'est le pire cas non mesuré
du rapport 06. Le MVP du rapport 06 le dit : « la teinte et le mélange additif suffisent à
faire 90 % de l'impact visuel d'un run-and-gun ».

### E. La mise à l'échelle

```ts
export function calculerCadrage(W: number, H: number): Cadrage {
  const portrait = H > W;
  let facteur = Math.min(Math.floor(W / 320), Math.floor(H / 180));
  if (facteur < 1) {
    // Fenêtre plus petite que 320×180 : on préfère un pixel inégal à la perte
    // de la moitié du champ de jeu. C'est le seul cas de facteur non entier.
    facteur = Math.min(W / 320, H / 180);
  }
  facteur = Math.min(facteur, 8);
  const largeurCss = Math.round(320 * facteur);
  const hauteurCss = Math.round(180 * facteur);
  return {
    facteur, largeurCss, hauteurCss,
    // Positions ENTIÈRES. `transform: translate(-50%,-50%)` donnerait un demi-pixel
    // sur une largeur impaire de bandes, et tout le jeu deviendrait flou.
    gauche: Math.floor((W - largeurCss) / 2),
    haut: Math.floor((H - hauteurCss) / 2),
    portrait,
  };
}
```

Le tampon interne reste **320×180 quoi qu'il arrive** : `renderer.resize()` n'est jamais
appelé après le montage. Seule la taille CSS du canvas change. Corollaire : le coût de
remplissage GPU augmente avec le facteur, pas le coût CPU.

**Sur un écran qui n'est pas un multiple exact.** On tombe au facteur entier inférieur et
le reste devient des bandes noires. Trois cas réels :

| Fenêtre | `floor(W/320)` | `floor(H/180)` | Facteur | Canvas affiché | Bandes |
|---|---|---|---|---|---|
| 1920×1080 | 6 | 6 | **6** | 1920×1080 | aucune |
| 1440×900 | 4 | 5 | **4** | 1280×720 | 80 px à gauche/droite, 90 px en haut/bas |
| 1366×768 | 4 | 4 | **4** | 1280×720 | 43 px / 24 px |
| 2560×1440 | 8 | 8 | **8** | 2560×1440 | aucune |
| 1280×800 | 4 | 4 | **4** | 1280×720 | 0 px / 40 px |

Le conteneur est `background: #000`, donc « letterboxing » et « pillarboxing » sont la
même chose : du noir autour. On ne remplit pas les bandes avec du décor — ce serait
donner à certains joueurs un champ de vision plus large, ce qui change les règles
(rg-05 : le cadrage détermine où apparaissent les ennemis).

**Sur mobile en portrait.** 390×844 donne `min(floor(390/320)=1, floor(844/180)=4) = 1` :
un timbre-poste de 320×180 au milieu d'un écran noir. C'est injouable, et ce n'est pas un
problème d'échelle mais d'orientation. Décision :

1. `calculerCadrage` renvoie `portrait: true` dès que `H > W` ;
2. le composant React affiche `<OverlayPortrait/>`, un voile DOM plein écran « Tourne ton
   appareil » (et, en dessous, le rappel du rapport 06 : « clavier ou manette
   recommandés ») ;
3. **la boucle est mise en pause** exactement comme sur `visibilitychange`, et
   `audioCtx.suspend()` est appelé. On ne joue pas en aveugle derrière un voile.
4. On ne s'appuie **pas** sur `screen.orientation.lock()` : il exige le plein écran et
   n'existe pas sur iOS Safari.

En paysage sur mobile (844×390) : `min(2, 2) = 2` → 640×360 affiché, bandes de 102 px de
part et d'autre. Jouable.

### F. Le montage React 19, et le vrai piège de `<StrictMode>`

Le piège connu est la double boucle `requestAnimationFrame`. **Le piège plus grave avec
Pixi v8 est que `renderer.init()` est asynchrone :** en `<StrictMode>`, l'effet est monté,
démonté, remonté avant que la première `init` n'ait résolu. Sans garde, on obtient **deux
renderers WebGL et deux canvas**, dont un orphelin qui garde son contexte GPU — un bug qui
se manifeste par un écran noir et une fuite de mémoire, et qui n'apparaît qu'en
développement.

```tsx
// packages/client/src/composants/ToileDeJeu.tsx
export function ToileDeJeu({ moteur }: { moteur: Moteur }) {
  const conteneur = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hote = conteneur.current;
    if (!hote) return;

    let vivant = true;
    let raf = 0;
    let rendu: Rendu | null = null;

    void (async () => {
      const r = await creerRendu(hote);          // contient le `await renderer.init()`
      // Le démontage a pu survenir PENDANT l'init : on jette ce qu'on vient de créer.
      if (!vivant) { r.detruire(); return; }
      rendu = r;

      const tick = (t: number) => {
        if (!vivant) return;                     // couvre le démontage entre l'appel et l'exécution
        moteur.avancer(t);                       // accumulateur borné à 5 pas (domaine 01)
        r.dessiner(moteur.tampon, moteur.camera, moteur.noImage);
        jouerEvenements(moteur.sons, moteur.camXPx);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    })();

    return () => {
      vivant = false;
      cancelAnimationFrame(raf);
      rendu?.detruire();
    };
  }, [moteur]);

  return <div ref={conteneur} className="scene" />;
}
```

`detruire()` fait, **dans cet ordre** : retirer le `ResizeObserver` et les écouteurs →
détacher le canvas du DOM → `renderer.destroy({ removeView: true })` → détruire la
`TextureSource` de l'atlas → `audioCtx.suspend()`.

**Aucun singleton de module.** L'atlas, le renderer et les pools appartiennent à
l'instance renvoyée par `creerRendu`. Un atlas en variable de module survivrait au
démontage et fuiterait 1 Mio de VRAM à chaque remontage `<StrictMode>`. Le coût est de
reconstruire l'atlas au remontage : 3 à 8 ms, deux fois, en développement seulement.

**Ce que React a le droit de faire :**

| Composant | Rendu React | Fréquence |
|---|---|---|
| `<EcranTitre/>` | oui | 1 fois |
| `<Pause/>`, `<Resultats/>` | oui | à l'ouverture |
| `<OverlayPortrait/>` | oui | au changement d'orientation |
| `<ToileDeJeu/>` | **jamais après le montage** | 1 fois |
| HUD | **il n'existe pas en React** | — |

**Le HUD est dessiné dans le canvas.** `ecrireHud(tampon, etatAffiche)` est appelé par la
boucle après que `engine` a rempli le tampon, et ajoute ~34 commandes sur la couche
`Interface` en coordonnées écran : points de vie, munitions, grenades, score sur 7
chiffres, indicateur de son coupé. La police est une police bitmap 5×7 engendrée dans
l'atlas (`police.ts`), avance de 6 px. Conséquence : **plus aucun `useState`, plus aucun
`useSyncExternalStore`, plus aucun abonnement dans le chemin chaud.** Le §7 du rapport 06
consacrait deux pages à amortir le HUD React à 10 Hz ; en le dessinant dans le canvas, le
problème disparaît au lieu d'être atténué. Le prix — perte de l'accessibilité du texte du
HUD — est acceptable pour un run-and-gun de prototype, et est noté dans « hors périmètre ».

**`@pixi/react` n'est pas installé.** Ni pour la scène (il remet le réconciliateur React
dans la boucle à 60 Hz), ni pour les menus (une dépendance et un modèle mental de plus
pour un bénéfice nul). `scripts/check-rendu.ts` échoue si le paquet apparaît dans
`package.json`.

**On n'utilise pas `Application`.** `new Application()` démarre son propre `Ticker` — une
seconde boucle `requestAnimationFrame` qu'on ne contrôle pas, exactement ce qu'on cherche
à éviter, et le premier responsable du gonflement du bundle (205 Ko contre 84 Ko brotli,
rapport 06 §1). On instancie `WebGLRenderer` directement et on appelle `render()`
nous-mêmes. `scripts/check-rendu.ts` échoue sur `new Application(`.

**Sur le bundle Pixi :** on démarre avec l'ensemble d'imports courant (137 Ko brotli
mesurés) pour ne pas se battre avec l'enregistrement manuel des extensions le premier
jour ; `scripts/check-poids.ts` fixe le plafond à **150 Ko brotli** et une tâche de suivi
de 0,5 j vise le build sur mesure à 84 Ko une fois la scène fonctionnelle.

### G. L'audio, pas à pas

1. **Rien n'existe avant le clic.** Aucun `AudioContext` n'est construit au chargement du
   module — un contexte créé avant le geste naît `suspended` et, sur iOS, reste
   inutilisable. `contexte.ts` expose `deverrouiller()` et rien d'autre au démarrage.
2. **Le clic « APPUYEZ POUR JOUER » de l'écran titre appelle `deverrouiller()` de manière
   synchrone.** Pas de `await` avant le `resume()` : sur iOS Safari, une continuation
   asynchrone perd le jeton du geste et le déblocage échoue **silencieusement**.

   ```ts
   export function deverrouiller(): void {
     if (!ctx) {
       ctx = new AudioContext({ latencyHint: 'interactive' });
       gainMaitre = ctx.createGain(); gainMaitre.gain.value = 0.7;
       const comp = ctx.createDynamicsCompressor();
       gainMaitre.connect(comp); comp.connect(ctx.destination);
     }
     if (ctx.state === 'suspended') void ctx.resume();  // synchrone dans le gestionnaire
   }
   ```

3. **Vérification 300 ms après.** Si `ctx.state !== 'running'`, le HUD affiche en
   permanence un pictogramme « 🔇 » dans le coin ; un clic n'importe où retente
   `deverrouiller()`. Un jeu muet sans message est un bug que personne ne signale.
4. **Chaque image**, `jouerEvenements` parcourt les événements sonores publiés par
   `engine` : filtre hors-champ, filtre anti-répétition (2 images), calcule le
   panoramique, appelle `playSpec` à `ctx.currentTime`. Le graphe est reconstruit à chaque
   son (nœuds jetables), et chaque nœud se déconnecte dans son `onended` — sinon le graphe
   grossit indéfiniment (c'est déjà la discipline de `playLayer` dans Wolfenstom3D.)
5. **`visibilitychange` → caché** : `ctx.suspend()`. **→ visible** : `ctx.resume()`
   (autorisé une fois le contexte débloqué) et **remise à zéro de l'accumulateur de la
   boucle** avant la reprise.
6. **Pas de musique dans le prototype.** Le son du jeu tient donc dans ~150 lignes de
   données et 0 octet de réseau.

### H. Où sont les vrais risques de performance

Le chiffre du rapport 06 — **200 sprites = 0,20 ms sur 16,6** — est exact et rassurant,
mais il répond à la mauvaise question. Voici les trois risques réels, chiffrés.

**Risque 1 — le pantin articulé multiplie le nombre de sprites par ~7.**
C'est la conséquence non anticipée de la décision « art engendré par code ». Quarante
entités ne font pas 40 sprites : un joueur en fait 8, un ennemi 6. Avec 10 ennemis, un
joueur, 28 projectiles, 28 effets et 90 tuiles de décor visibles, on est à **~245 sprites
typiques et 636 en pire cas structurel**.

| Sprites | Coût extrapolé (0,30 ms / 200, mesuré Pixi batché) | Sur mobile (×6) |
|---|---|---|
| 200 | 0,30 ms | 1,8 ms |
| 245 (typique) | 0,37 ms | 2,2 ms |
| 400 (seuil d'alerte) | 0,60 ms | 3,6 ms |
| 636 (pire cas) | 0,95 ms | 5,7 ms |

Le budget du rapport 06 accorde **0,5 ms de soumission (3 ms extrapolées)** au rendu. Le
cas typique passe, le pire cas ne passe pas. D'où les plafonds durs par couche du tableau
des capacités : ils ne sont pas décoratifs, ils sont la mise en application du budget.
**Levier n°1 si ça coince : réduire le nombre de pièces des ennemis de 6 à 4** (−20
sprites), pas optimiser Pixi.

**Risque 2 — l'allocation par image.** C'est le seul poste qui peut faire perdre une
image entière, d'un coup, sans prévenir. Règles vérifiables :

- le tampon est une structure de tableaux typés allouée une fois (voir la discussion du
  contrat ci-dessus) ;
- dans `dessinateur.ts`, entre les marqueurs `/* CHEMIN CHAUD */`, `scripts/check-rendu.ts`
  interdit : littéral objet, littéral tableau, `.map`, `.filter`, `.forEach`, fonction
  fléchée, `new`, template string ;
- aucun `new Rectangle`, aucun `new Texture` après la construction de l'atlas : les 300
  `Texture` sont créées une fois et indexées ;
- le pool ne crée des `Sprite` que par blocs de 32, et **ne libère jamais** ;
- test de non-régression : 600 images simulées, `pool.length` stable et identité du tampon
  inchangée après la 3ᵉ image.

**Risque 3 — les changements de texture et de mode de mélange.** Résolu par construction :
une seule `TextureSource` (l'atlas engendré) et exactement deux modes de mélange, l'additif
étant posé une fois pour toutes sur les sprites d'une seule couche. Cible : **2 appels de
dessin par image**, vérifiés par le compteur F3. Le pire cas non mesuré du rapport 06 (un
changement de mélange ou un filtre par sprite) est structurellement impossible ici, parce
qu'il n'y a aucun endroit dans le code où l'on peut écrire `sprite.blendMode = ...` dans le
chemin chaud.

**Risque 4 — la fenêtre non focalisée bridée à 30 Hz.** Le rapport 06 l'a rencontré par
accident et c'est son résultat le plus actionnable. Trois comportements distincts à ne pas
confondre :

| Situation | Ce que fait le navigateur | Ce qu'on fait |
|---|---|---|
| Onglet visible, fenêtre non focalisée | `rAF` cadencé à **30 Hz** | Rien de spécial : l'accumulateur exécute 2 pas par image. C'est correct, la simulation reste juste. Le rendu est simplement moins fluide. |
| Onglet caché | `rAF` **suspendu**, potentiellement des minutes | `visibilitychange` → pause explicite, `audioCtx.suspend()`, et **remise à zéro de l'accumulateur et de l'horloge de référence au retour** |
| Retour de veille système | premier `dt` énorme | accumulateur **borné à 5 pas** (décision du README) : au pire, 5 pas de rattrapage |

Le piège précis : si l'on se contente de la borne à 5 pas sans remettre l'horloge à zéro,
le retour d'un onglet caché pendant 30 s produit 5 pas de rattrapage à chaque image
pendant plusieurs secondes — le personnage traverse le niveau au ralenti accéléré. **Il
faut les deux :** la borne *et* la remise à zéro sur `visibilitychange`.

**Ce qui n'est pas un risque, et sur quoi il ne faut pas dépenser de temps :** le
batching (33 % d'écart mesuré, pas un facteur 10), le format des images (il n'y en a
pas), le taux de remplissage à 320×180 (36× moins de pixels que 1080p), le coût de
déclenchement des sons (médiane 0,0 ms mesurée).

---

## Les tests

Tout ce qui suit tourne **en Node, sans navigateur** — c'est la discipline des neuf
`check:*` de Wolfenstom3D appliquée à la couche de rendu. Le dessinateur est testable
parce qu'il reçoit sa `FabriqueSprite` en paramètre : les tests injectent des objets
simples qui enregistrent les écritures.

### `echelle.test.ts`

| Entrée (W×H) | `facteur` | `largeurCss × hauteurCss` | `gauche`, `haut` | `portrait` |
|---|---|---|---|---|
| 1920×1080 | 6 | 1920×1080 | 0, 0 | faux |
| 1440×900 | 4 | 1280×720 | 80, 90 | faux |
| 1366×768 | 4 | 1280×720 | 43, 24 | faux |
| 1280×800 | 4 | 1280×720 | 0, 40 | faux |
| 2560×1440 | 8 | 2560×1440 | 0, 0 | faux |
| 3840×2160 | 8 (plafonné) | 2560×1440 | 640, 360 | faux |
| 844×390 (mobile paysage) | 2 | 640×360 | 102, 15 | faux |
| 390×844 (mobile portrait) | 1 | 320×180 | 35, 332 | **vrai** |
| 300×150 (plus petit que l'interne) | 0,9375 (non entier) | 300×169 | 0, −9 → borné à 0 | faux |

Propriétés à asserter en plus : `gauche` et `haut` sont **entiers** pour tout facteur
entier ; `largeurCss / facteur === 320` exactement pour tout facteur entier.

### `camera-rendu.test.ts`

| Cas | Entrée | Attendu |
|---|---|---|
| Caméra à zéro | `xQ=0` | tous les décalages à 0 |
| Un pixel pile | `xQ=256` | Décor 1, FondProche 0 (`floor(256×141/65536)=0`), FondLointain 0 |
| Quatre pixels | `xQ=1024` | Décor 4, FondProche `floor(1024×141/65536)=2`, FondLointain 1 |
| Sous-pixel | `xQ=1279` (4,996 px) | Décor 4 — la caméra n'a pas encore bougé d'un pixel |
| Négatif | `xQ=−256` | Décor −1, FondLointain −1 (`floor(−0,25)=−1`, jamais 0) |
| **Indépendance des plans** | `xQ` balayé de 0 à 2560 par pas de 1 | La suite des décalages du plan lointain est **monotone croissante et n'avance jamais de plus de 1** ; elle ne coïncide pas avec `floor(floor(xQ/256)×0,25)` (au moins une valeur diffère) |
| Long niveau | `xQ = 14000×256` | Décor 14000, pas de dépassement d'entier |
| Interface | toute valeur | décalage 0 |

### `tremblement.test.ts`

| Cas | Attendu |
|---|---|
| `traumatisme=0` | `dx=0, dy=0` exactement |
| `traumatisme=255` | `|dx| ≤ 4` et `|dy| ≤ 4` |
| `traumatisme=128` | amplitude `floor(4×128²/65025) = 1` → `|dx| ≤ 1` |
| Déterminisme | même `(traumatisme, noImage)` → même sortie, 1000 fois |
| Non-corrélation | sur 600 images à `traumatisme=255`, moyenne de `dx` dans `[−0,5 ; 0,5]` |
| Pureté | l'appel ne consomme aucun PRNG externe (le module n'importe rien de `engine`) |

### `empaquetage.test.ts`

- 300 trames de tailles variées (4×4 à 48×48) tiennent dans 512×512 ; aucun rectangle ne
  se chevauche ; l'écart minimal entre deux rectangles est ≥ 2 px (padding) ; la sortie est
  **identique à chaque exécution** (tri stable → atlas reproductible).
- Une trame plus grande que l'atlas lève une erreur explicite au lieu d'être tronquée.

### `dessinateur.test.ts` (avec fausse fabrique)

| Cas | Attendu |
|---|---|
| 10 commandes puis 4 | Aucun `Sprite` créé à la 2ᵉ image ; 6 sprites passent `visible=false` ; le pool reste à 32 |
| Ordre des couches | Les conteneurs sont ajoutés à la racine dans l'ordre 0..11 et cet ordre n'est jamais modifié après le montage |
| Projectile ennemi sur un ennemi | Le sprite du projectile est dans un conteneur d'index **supérieur** à celui de l'ennemi |
| Additif | Tout sprite de la couche `EffetsAdditifs` a `blendMode==='add'` **posé une seule fois** ; aucune écriture de `blendMode` pendant les 600 images suivantes |
| Miroir | `drapeaux & 1` → `scale.x === -1`, et `anchor.x` inchangé |
| Couche pleine | 300 commandes sur `Ramassables` (capacité 12) → 12 sprites, `stats.commandesRejetees === 288`, aucune exception |
| Interface | Une commande `Interface` à `xQ = 10×256` avec `cam.xQ = 5000×256` et `traumatisme=255` se dessine à `x=10` exactement |
| Zéro allocation | 600 images ; `pool.length` stable après la 3ᵉ ; aucun appel à `creerSprite` après la 3ᵉ |
| Silhouette | `atlas.silhouette[t] !== t` pour toute trame `t` peinte ; la silhouette a exactement la même taille et le même pivot que la trame source |

### `hud.test.ts`

- `ecrireHud` avec `{pv:3, munitions:12, grenades:2, score:1200}` produit un nombre de
  commandes déterministe (**34**), toutes sur la couche `Interface`, toutes avec le drapeau
  « coordonnées écran », toutes à des coordonnées entières dans `[0,320[ × [0,180[`.
- Le score est cadré sur 7 chiffres avec des zéros de tête : `0001200`.
- Aucune commande n'est émise hors du cadre (assertion de débordement).

### `banque.test.ts` (audio, sans `AudioContext`)

- Les 6 sons existent et `SONS` n'a aucune clé en trop.
- Toute couche a `duration > 0`, et `delay + duration ≤ 0,8 s` (aucun son ne traîne).
- Toute enveloppe a ses décalages **strictement croissants** et son dernier point ≤
  `duration`.
- Aucune rampe `exp` ne vise 0 (Web Audio l'interdit).
- Somme des gains de crête d'un son ≤ **0,8** (marge avant le compresseur).
- `lecteur` : deux événements du même `id` à 1 image d'écart → un seul son joué ; à 3
  images d'écart → deux sons.
- Panoramique : `xPx = camXPx + 160` → `pan = 0` ; `xPx = camXPx` → `pan = −0,6` ;
  `xPx = camXPx + 500` → événement ignoré.

### Scripts de vérification

| Script | Échoue si |
|---|---|
| `check:rendu` | `@pixi/react` dans `package.json` ; `new Application(` quelque part ; `import ... 'pixi.js'` hors de `src/rendu/` ; allocation dans le chemin chaud du dessinateur |
| `check:poids` | bundle client > 150 Ko brotli |
| `check:purete` (domaine 01) | `pixi\|document\|window\|Math.random` dans `packages/engine/src` |

---

## Ce qui est hors périmètre du prototype

| Écarté | Où ça se brancherait |
|---|---|
| **Tout filtre et tout shader** (`ColorMatrixFilter`, flou, CRT) | `moteur-de-rendu.ts` : un filtre posé sur le conteneur racine. À ne faire qu'après une mesure — un filtre vide le lot et force une cible intermédiaire |
| **WebGPU** | `preference: 'webgpu'` dans `renderer.init`. Non retenu : le mélange additif en WebGPU sur Safari n'est pas vérifié, et on ne gagne rien à 245 sprites |
| **Interpolation de rendu entre deux pas** | Rien. Décision figée (rapport 06, décision 4) : ça ajoute une image de latence pour un gain nul à 60 Hz |
| **Tri par profondeur dans une couche** | `sortableChildren`. Non : l'ordre d'émission des commandes suffit, et trier 600 éléments par image est un coût gratuit |
| **Fichiers d'images, atlas au build, WebP/PNG/AVIF, préchargement** | Sans objet : l'art est engendré par code |
| **Musique** | `<audio>` + `MediaElementAudioSourceNode` branché sur `gainMaitre`. Jamais `decodeAudioData` (42 Mo pour 2 minutes) |
| **Réverbération, sons en boucle, ambiances** | `ambient.ts` de Wolfenstom3D est le modèle prêt à copier |
| **HUD accessible / lisible par un lecteur d'écran** | Un `<div aria-live>` hors écran qui reflète les PV et les munitions, mis à jour à 2 Hz. ~20 lignes, à faire à la sortie du 🟡 chantier |
| **Commandes tactiles** | Rapport 06 : « un run-and-gun se joue mal au doigt ». Le voile portrait affiche le message de repli |
| **Plein écran, 120 Hz, HDR** | `requestFullscreen()` sur le conteneur ; l'échelle entière fonctionne déjà telle quelle |
| **Avant-plan de parallaxe (facteur 1,25)** | Une 13ᵉ couche entre `EffetsAdditifs` et `Interface`, plus une entrée dans les tables de parallaxe. rg-05 le met hors MVP |
| **Second joueur** | Rien à faire : la couche `Joueurs` a une capacité de 24, soit trois pantins |

---

## Ce dont je dépends

### Du domaine 01 (boucle, frontière, `engine`)

1. **Un `TamponDeCommandes` en structure de tableaux typés, alloué une fois, rempli en
   place**, avec les huit champs listés plus haut, dont **`angle` (0..63)** — le pantin
   articulé impose la rotation, et le `DrawCommand` esquissé dans le rapport 06 ne l'a pas.
   À défaut, un `DrawCommand[]` **réutilisé** dont les objets sont eux-mêmes réutilisés,
   avec un compteur `nb` séparé. Un tableau frais avec des littéraux objets par image est
   un refus de ma part : c'est 36 000 objets par seconde.
2. **La position de caméra en Q24.8** (`camera.xQ`, `camera.yQ`) — coin haut-gauche de la
   vue, en monde. **Pas de conversion en pixels côté `engine`** : c'est moi qui arrondis,
   et je dois arrondir plan par plan.
3. **Un `traumatisme` entier 0..255** publié chaque image, décroissant de 4 par tick. Le
   décalage de tremblement, lui, est à moi et ne remonte jamais.
4. **Des événements sonores en structure de tableaux** (`id`, `xPx`, `nb`), capacité 32,
   remplis en place. Positions en pixels entiers : je n'ai pas besoin de plus de précision
   pour un panoramique.
5. **La convention du flash** : pendant les images de flash, `engine` émet
   `trame = TRAMES.silhouette[t]` et la teinte voulue. C'est une conséquence directe du
   fait que `tint` est un produit et ne peut pas éclaircir.
6. **La règle `additif ⟺ couche === EffetsAdditifs`** : un projectile lumineux émet deux
   commandes. Assertion en développement de mon côté.
7. **La boucle** : accumulateur borné à 5 pas **et** remise à zéro de l'horloge sur
   `visibilitychange`. Les deux, pas l'une des deux.
8. `moteur.avancer(t)` puis mon `dessiner()` : je ne possède ni la boucle ni l'horloge.

### Du domaine 05 (caméra, niveaux)

1. La caméra vit dans `engine` et n'en sort qu'en Q24.8. **Les constantes de zone morte de
   rg-05 sont exprimées pour 384×216 et doivent être converties en 320×180** : zone morte
   96 px → **80 px** (25 % de 320), ancres 35 %/60 % → **112 px / 192 px**, fenêtre
   verticale 130 px → **108 px** (60 % de la hauteur, comme 130/216). À confirmer par le
   domaine 05 ; la conversion est à eux, la valeur m'intéresse seulement pour les tests de
   scintillement.
2. La description des plans de parallaxe (largeur répétable de chaque plan, en pixels) pour
   `plans-de-fond.ts`. Deux plans, largeur répétable **512 px** proposée.
3. La règle « la caméra ne recule jamais » : elle garantit que `DECALAGE_X` est monotone
   croissant, ce dont dépend le test d'indépendance des plans.

### Du domaine 09 (art engendré par code)

1. **Une table ordonnée de peintres** : `{ nom, largeur, hauteur, pivotX, pivotY,
   peindre(ctx: CanvasRenderingContext2D): void }`. L'ordre de cette table **est** la table
   d'index `Trame` partagée avec `engine` — donc elle ne se réordonne jamais, on ajoute en
   fin.
2. Toutes les trames ≤ **48×48 px**, ~150 trames utiles au total, dans les 512×512 de
   l'atlas (silhouettes comprises, donc ~300 rectangles).
3. Le peintre **ne dessine que dans son propre rectangle** en coordonnées locales `(0,0)` →
   `(largeur, hauteur)`. Je m'occupe du placement, du padding, de l'extrusion et de la
   silhouette.
4. La confirmation de la **hauteur du joueur à 24 px** (mon hypothèse pour dimensionner
   l'atlas et le cadrage), et du **nombre de pièces par pantin** : 8 pour le joueur, **6
   maximum pour un ennemi**. Au-delà de 6, le budget de sprites du tableau des capacités
   saute.
5. Les 40 glyphes de la police 5×7 pour le HUD, comme des peintres ordinaires.

### Du domaine 02/03 (armes, ennemis)

1. Le nombre maximal d'ennemis simultanés : **10**. C'est la valeur sur laquelle repose la
   capacité de 96 sprites de la couche `Ennemis`.
2. Le nombre maximal de projectiles en vol : **24 alliés / 40 ennemis**.
3. Les six identifiants sonores et rien de plus dans le prototype : `tir`, `impact`,
   `saut`, `explosion`, `mort`, `ramassage`.
