# Spécification : la direction artistique engendrée par code — le pantin articulé

## Ce que ça fait, en cinq lignes

Le jeu ne charge aucune image. Chaque personnage est un **pantin de 15 primitives
géométriques** (quads effilés et disques, plus l'éclair de bouche conditionnel) dont la position est recalculée à chaque
image par cinématique directe, à partir d'un **vecteur de 12 entiers** — dix angles
en 1/256 de tour et deux décalages en Q24.8. Une animation est une **table de poses
tenues**, jamais une suite d'images. La fonction `pose()` est pure : mêmes entrées,
mêmes octets, et elle **n'ajoute pas un seul mot au snapshot** parce qu'elle ne lit
que des compteurs que la simulation possède déjà. Le décor est fait de quatre plans
de parallaxe engendrés par table, arrondis à l'entier **indépendamment plan par
plan**. Sortie : une liste de `DrawCommand` que le domaine 01 traduit en triangles.

Budget : ~35 h d'art au lieu de ~170. Zéro octet d'asset.

---

## Les fichiers

| Chemin | Contenu |
|---|---|
| `packages/engine/src/rendu/tampon.ts` | `TamponDessin` (Int32Array plate), `videTampon`, `pousseQuad`, `pousseDisque`, `pousseSegment` (le seul endroit qui tourne un rectangle) |
| `packages/engine/src/rendu/palette.ts` | Les 12 couleurs, leur valeur (luma) calculée, les invariants de contraste. **Un seul fichier, aucune couleur ailleurs dans le dépôt.** |
| `packages/engine/src/pantin/table-sin.ts` | `SIN`: `Int32Array(256)` littérale, Q24.8. Générée, jamais calculée à l'exécution |
| `packages/engine/src/pantin/squelette.ts` | `Squelette` (longueurs, demi-largeurs, couleurs, ordre de dessin) + `SQUELETTE_HEROS`, `SQUELETTE_MARCHEUR`, `SQUELETTE_POSTE` |
| `packages/engine/src/pantin/poses.ts` | Toutes les tables d'angles et de durées. C'est **le fichier de direction artistique** : le régler, c'est éditer ces nombres |
| `packages/engine/src/pantin/pose.ts` | `pose()`, `angleVisee()`, `applique Surcouche()`. Pure, sans allocation |
| `packages/engine/src/pantin/emet.ts` | `emetPantin()`, `pointeArme()`, `pointPoignet()`, `boiteVisuelle()` |
| `packages/engine/src/decor/parallaxe.ts` | `emetParallaxe()` : quatre plans, arrondi indépendant |
| `packages/engine/src/pantin/pantin.test.ts` | Les tests de la section « Les tests » |
| `scripts/genere-table-sin.ts` | Génère `table-sin.ts` avec `Math.sin`. **Hors `packages/engine/src`**, donc hors de la règle ESLint |
| `scripts/apercu-pantin.ts` | Écrit `docs/apercu-pantin.svg` : planche de contact de toutes les poses, sans navigateur ni dépendance. C'est l'outil du test juridique « côte à côte » |
| `docs/JALONS-ART.md` | Journal daté des trois jalons de silhouette (§7) |

Ce que je **n'écris pas** : la couche Pixi (`client/src/rendu/`), le HUD, les
particules d'explosion. Je fournis leur palette et leur contrat.

---

## Les types et signatures

### Le contrat de sortie — ce que j'attends du domaine 01

C'est le seul point de contact. Le `DrawCommand` du rapport 06 était pensé pour des
sprites d'atlas (`atlas`, `frame`, `flipX`) ; **rien de tout cela n'existe ici**.
Je demande sa version géométrique, qui est plus petite :

```ts
// packages/engine/src/rendu/tampon.ts

/** Deux formes suffisent à tout le jeu : un quad convexe, un disque. */
export const enum Forme { QUAD = 0, DISQUE = 1 }

export const CMD_STRIDE = 12;
export const CMD_MAX = 2048;

/**
 * Tampon plat, alloué une fois au démarrage, jamais réalloué.
 * Disposition d'un enregistrement (12 × Int32) :
 *   [0]  forme
 *   [1..8] QUAD   : x0,y0,x1,y1,x2,y2,x3,y3 — Q24.8, monde, sens horaire écran
 *          DISQUE : cx,cy,r,0,0,0,0,0
 *   [9]  couleur  : index de palette 0..11
 *   [10] options  : bit0 = additif, bit1 = repère écran (pas de caméra), bit2 = flash blanc
 *   [11] réservé  : 0
 */
export interface TamponDessin {
  readonly mots: Int32Array;   // CMD_MAX * CMD_STRIDE
  n: number;                   // nombre de commandes valides
  rejets: number;              // débordements, pour l'affichage de debug
}
```

**Ce que le domaine 01 doit garantir, mot pour mot :**

1. **L'ordre d'émission est l'ordre de dessin.** Aucun tri, aucun champ `layer`.
   Un tri coûte un temps non borné et introduit une classe de bugs (deux commandes
   de même couche permutées d'une image à l'autre) ; le peintre suffit.
2. **Le rendu ne calcule aucune géométrie.** Un `QUAD` devient deux triangles avec
   ses quatre sommets tels quels. Un `DISQUE` devient un octogone construit sur la
   table unitaire `OCTOGONE` que j'exporte (8 paires Q24.8 constantes). Aucun appel
   trigonométrique côté client non plus : la seule source de vérité angulaire du
   jeu est `SIN`.
3. **Pas de culling de faces.** La direction gauche est obtenue en niant les `x`
   locaux, ce qui inverse le sens de parcours des sommets. J'émets les sommets
   dans l'ordre `[0,1,2,3]` à droite et `[1,0,3,2]` à gauche pour conserver le sens
   horaire ; le rendu ne doit néanmoins pas dépendre du sens.
4. **La palette vit côté client.** Le moteur n'émet que des index 0..11. Le client
   possède le `Uint32Array` de 12 couleurs importé de `palette.ts`.
5. **Monde → écran** : `xEcran = (xMonde - camX) >> 8` (décalage arithmétique, donc
   plancher), sauf si `bit1` est levé — auquel cas `x` est déjà en pixels écran
   Q24.8. Jamais `Math.round`, jamais `Math.trunc` : le plancher est le seul
   arrondi qui ne saute pas d'un pixel en passant par zéro.
6. **Le flash blanc à l'impact** (rg-01 : 3 images) est `bit2`, pas une couleur.
   C'est ce bit qui justifie PixiJS plutôt que Canvas 2D.
7. Débordement : `pousse*` incrémente `rejets` et **ne lance jamais**. Une image
   incomplète vaut mieux qu'un crash dans une boucle à 60 Hz.

### Le squelette

```ts
// packages/engine/src/pantin/squelette.ts

/** Indices dans le vecteur de pose. Douze entiers, c'est tout un personnage. */
export const enum A {
  TORSE = 0, TETE = 1,
  CUISSE_N = 2, TIBIA_N = 3,      // N = jambe proche (dessinée devant)
  CUISSE_F = 4, TIBIA_F = 5,      // F = jambe éloignée (dessinée derrière)
  EPAULE_N = 6, COUDE_N = 7,      // bras armé
  EPAULE_F = 8, COUDE_F = 9,      // bras libre
  DX = 10, DY = 11,               // décalage du bassin, Q24.8 (pas un angle)
}
export const POSE_LONGUEUR = 12;

export interface Squelette {
  readonly hanche: number;        // hauteur du bassin au repos, Q24.8
  readonly torse: number; readonly cou: number; readonly teteR: number;
  readonly cuisse: number; readonly tibia: number; readonly pied: number;
  readonly bras: number; readonly avantBras: number; readonly arme: number;
  readonly ecartF: number;        // recul en x des membres éloignés (profondeur feinte)
  readonly tablier: number;
  /** demi-largeurs base/pointe par segment, Q24.8, dans l'ordre de `SEGMENTS` */
  readonly largeurs: Int32Array;
  /** index de palette par segment */
  readonly couleurs: Int32Array;
  /** 1 si le squelette a des jambes, 0 s'il est posté sur un trépied */
  readonly jambes: number;
}
```

### La fonction de pose

```ts
// packages/engine/src/pantin/pose.ts

export const enum Etat {
  REPOS = 0, COURSE = 1, SAUT = 2, CHUTE = 3, ACCROUPI = 4,
  TOUCHE = 5, MORT = 6,
}
export const enum Surcouche { AUCUNE = 0, TIR = 1, GRENADE = 2 }
/** Visée canonique, toujours exprimée « vers l'avant ». */
export const enum Visee { HAUT = 0, HAUT_AVANT = 1, AVANT = 2, BAS_AVANT = 3, BAS = 4 }

/**
 * Écrit la pose dans `hors` (12 entiers). Pure : ne lit que ses arguments et des
 * tables `const`, n'alloue rien, ne branche sur aucune horloge.
 *
 * `dir` n'est PAS un paramètre : le pantin est toujours calculé face à droite, et
 * la direction se réduit à nier les x locaux au moment de l'émission. C'est ce qui
 * divise par deux la surface de test et supprime toute table miroir.
 */
export function pose(
  hors: Int32Array,      // longueur POSE_LONGUEUR, propriété de l'appelant
  etat: Etat,
  tickEtat: number,      // ticks écoulés depuis l'entrée dans l'état
  visee: Visee,
  surcouche: Surcouche,
  tickSurcouche: number,
): void;

/** L'angle absolu du bras armé pour une visée. Cinq nombres pour huit directions. */
export function angleVisee(v: Visee): number;
```

### L'émission

```ts
// packages/engine/src/pantin/emet.ts

/**
 * Empile 29 commandes (30 en tirant) : une passe de contour (13 quads + 1 disque,
 * couleur 00, géométrie élargie de 1 px) puis une passe de remplissage
 * (14 quads + 1 disque, + l'éclair de bouche).
 * `x`,`y` = origine du pantin en Q24.8 monde : le sol, entre les pieds.
 * `dir` = +1 (droite) ou -1 (gauche). `options` est propagé tel quel (flash blanc).
 */
export function emetPantin(
  t: TamponDessin, sq: Squelette, angles: Int32Array,
  x: number, y: number, dir: number, options: number,
): void;

/** Pointe de l'arme en Q24.8 monde. Le projectile naît exactement où il est dessiné. */
export function pointeArme(sq: Squelette, angles: Int32Array, x: number, y: number, dir: number, hors: Int32Array): void;

/** Poignet du bras armé : point de lâcher de la grenade. */
export function pointPoignet(sq: Squelette, angles: Int32Array, x: number, y: number, dir: number, hors: Int32Array): void;

/** Boîte englobante visuelle, pour le culling caméra. Constante, généreuse. */
export function boiteVisuelle(sq: Squelette): { dx: number; dy: number; l: number; h: number };
```

---

## Les constantes

### 1. L'unité d'angle

**1/256 de tour.** `0` = vers l'avant (+x), `64` = vers le bas, `128` = vers
l'arrière, `192` = vers le haut. Les angles croissent dans le sens horaire à
l'écran, parce que `y` croît vers le bas. Un pas vaut 1,40625°.

Tous les angles sont **absolus** (repère monde), jamais relatifs au parent. Une
table se lit alors directement — « cuisse à 64 » veut dire « verticale » — et il
n'y a aucune accumulation d'erreur le long de la chaîne.

Symétrie utile, employée dans les tests seulement : `miroir(a) = (128 - a) & 255`.
Vérifications : `miroir(0)=128`, `miroir(32)=96`, `miroir(224)=160`,
`miroir(192)=192`, `miroir(64)=64`.

### 2. La table de sinus — 256 entrées, Q24.8

`SIN[i] = round(256 · sin(2πi/256))`. Erreur maximale mesurée : **0,499/256 =
0,20 %**, soit moins d'un cinquième de pixel sur un membre de 7 px. Générée par
`scripts/genere-table-sin.ts`, **commitée en littéral**, jamais recalculée.

Premier quadrant (`i = 0..64`) ; le reste par symétrie
`SIN[128-i] = SIN[i]`, `SIN[128+i] = -SIN[i]`, `SIN[256-i] = -SIN[i]` :

```
0,6,13,19,25,31,38,44,50,56,62,68,74,80,86,92,98,104,109,115,121,126,132,137,
142,147,152,157,162,167,172,177,181,185,190,194,198,202,206,209,213,216,220,
223,226,229,231,234,237,239,241,243,245,247,248,250,251,252,253,254,255,255,
256,256,256
```

`cos(a) = SIN[(a + 64) & 255]`. Une rotation coûte deux lectures et deux
multiplications ; c'est tout le budget trigonométrique du jeu.

### 3. Le squelette du héros — longueurs en Q24.8

Résolution interne 320×180, personnage de 24 px (rg-01, décision 5). Origine au
sol entre les pieds, ce qui colle à la boîte de collision 12×22.

| Segment | px | Q24.8 | Point d'attache |
|---|---|---|---|
| `hanche` (hauteur du bassin) | 14,00 | **3584** | origine + `(DX, -hanche + DY)` |
| `torse` | 5,00 | **1280** | bassin → épaule |
| `cou` | 3,00 | **768** | épaule → centre de la tête |
| `teteR` (rayon) | 2,25 | **576** | — |
| `cuisse` | 6,00 | **1536** | bassin → genou |
| `tibia` | 7,00 | **1792** | genou → cheville |
| `pied` | 2,00 | **512** | cheville → orteil |
| `bras` | 4,00 | **1024** | épaule → coude |
| `avantBras` | 4,00 | **1024** | coude → poignet |
| `arme` | 5,00 | **1280** | poignet → bouche |
| `tablier` | 5,00 | **1280** | bassin, angle `(TORSE+128)&255` |
| `ecartF` | 1,00 | **256** | recul en x des membres éloignés |

Conséquences vérifiées numériquement (pose de repos, `dir=+1`) :
sommet du crâne à **-24,23 px**, épaule à **(0,49 ; -18,98)**, chevilles à
**-1,00** et **-1,02 px** — les deux pieds posés au sol à 1/256 px près.

Demi-largeurs, en px (base → pointe). Épaisses et contrastées : un membre de
moins de 1,5 px de large disparaît à 320×180.

| Segment | base | pointe |
|---|---|---|
| cuisse | 0,90 | 0,75 |
| tibia | 0,75 | 0,55 |
| pied | 0,55 | 0,40 |
| bras | 0,85 | 0,70 |
| avant-bras | 0,70 | 0,55 |
| **torse** | **2,50** | **1,50** |
| **tablier** | **1,50** | **4,50** |
| arme | 0,75 | 0,45 |
| visière | 0,60 | 0,60 |

Le torse rétrécit vers le haut et le tablier s'évase vers le bas : la silhouette
est un **triangle qui s'élargit en descendant**. C'est l'inverse exact du V du
genre, et c'est mesurable (§7).

### 4. L'ordre de dessin — 15 primitives, 16 en tirant

Peintre strict, du plus lointain au plus proche. La passe de contour émet d'abord
la même géométrie élargie de 1 px en couleur 00 : le pantin reçoit un contour noir
uniforme sans que le rendu ait à savoir ce qu'est un contour.

| # | Primitive | Racine | Angle | Couleur |
|---|---|---|---|---|
| 0 | cuisse F | bassin + (-`ecartF`, 0) | `CUISSE_F` | 07 |
| 1 | tibia F | genou F | `TIBIA_F` | 07 |
| 2 | pied F | cheville F | dérivé | 07 |
| 3 | bras F | épaule + (-`ecartF`, 0) | `EPAULE_F` | 07 |
| 4 | avant-bras F | coude F | `COUDE_F` | 07 |
| 5 | tablier | bassin | `(TORSE+128)&255` | 06 |
| 6 | torse | bassin | `TORSE` | 06 |
| 7 | tête (disque) | épaule + `cou`·dir(`TETE`) | — | 06 |
| 8 | visière | centre tête | `(TETE+64)&255` | 05 |
| 9 | cuisse N | bassin | `CUISSE_N` | 07 |
| 10 | tibia N | genou N | `TIBIA_N` | 07 |
| 11 | pied N | cheville N | dérivé | 07 |
| 12 | bras N | épaule | `EPAULE_N` | 06 |
| 13 | avant-bras N | coude N | `COUDE_N` | 06 |
| 14 | arme | poignet N | `COUDE_N` | 07 |
| 15 | bouche (disque, si `TIR` et `tickSurcouche < 2`) | pointe de l'arme | — | 10, additif |

Le tablier est dessiné **avant** le torse (le torse recouvre son attache) et
**avant** la jambe proche (qui passe devant lui). Trois lignes de tableau
remplacent tout un système de couches.

L'arme est colinéaire à l'avant-bras armé : elle n'a pas d'angle propre. C'est ce
qui rend le §4 (huit directions = un nombre) possible.

**Angle du pied, dérivé — zéro donnée supplémentaire :**

```
anglePied = borne(TIBIA - 64, -32, +32)
si chevilleY >= -1,5 px  →  anglePied = 0     // pied posé à plat
```
Vérifié sur toutes les poses : debout `+2`→0 (posé), attaque de course `-20`
(orteils relevés avant le contact), poussée `+22` (orteils tendus), vol `+32`
(borné), accroupi 0.

### 5. Les tables de poses

Toutes les valeurs sont **face à droite**. `V` = l'emplacement est remplacé par
l'angle de visée. Colonnes : `TORSE, TETE, CUISSE_N, TIBIA_N, CUISSE_F, TIBIA_F,
EPAULE_N, COUDE_N, EPAULE_F, COUDE_F, DX, DY` — `DX`/`DY` en Q24.8.

**REPOS** — une pose, plus une respiration d'1 px toutes les 32 images (0,94 Hz) :

| | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| repos | 196 | 193 | 62 | 66 | 68 | 62 | V | V | 70 | 76 | 0 | 0 |

```
DY = ((tickEtat >> 5) & 1) ? -256 : 0
```

**COURSE** — 6 poses, **3 ticks chacune, cycle de 18 ticks (0,30 s)**. À
2,00 px/image (rg-01) le cycle parcourt 36 px pour une foulée géométrique réelle
de 15,6 px par pas : **13 % de glissement**, invisible à 320×180 et assumé — le
genre entier glisse. Les poses 3-5 sont les poses 0-2 avec les rôles de jambes
échangés, ce qui rend la moitié de la table testable par symétrie.

| # | phase | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | attaque | 200 | 195 | 44 | 44 | 86 | 86 | V | V | 44 | 20 | 0 | 0 |
| 1 | appui bas | 200 | 195 | 48 | 80 | 34 | 124 | V | V | 62 | 36 | 0 | +256 |
| 2 | poussée / vol | 200 | 195 | 84 | 86 | 6 | 64 | V | V | 84 | 60 | 0 | -256 |
| 3 | attaque (autre) | 200 | 195 | 86 | 86 | 44 | 44 | V | V | 88 | 64 | 0 | 0 |
| 4 | appui bas | 200 | 195 | 34 | 124 | 48 | 80 | V | V | 70 | 44 | 0 | +256 |
| 5 | poussée / vol | 200 | 195 | 6 | 64 | 84 | 86 | V | V | 50 | 24 | 0 | -256 |

Le bassin monte et descend de ±1 px (`DY`), soit 4 % de la hauteur : c'est le
signal de course. Le torse est penché de 4 pas de plus qu'au repos (200 contre
196, soit +5,6°). Le bras libre balaye de 44 à 88.

Positions de cheville vérifiées : appui à **-0,96 px** (pied au sol), vol à
**-7,86 px** (talon replié sous la fesse), attaque avant à **+6,14 px**, poussée
arrière à **-6,45 px**.

**SAUT** (montée) et **CHUTE** (descente) — une pose chacune :

| | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| saut | 200 | 196 | 6 | 82 | 36 | 110 | V | V | 216 | 200 | 0 | 0 |
| chute | 196 | 193 | 24 | 76 | 48 | 92 | V | V | 100 | 96 | 0 | 0 |

Au saut, genou avant à l'horizontale et bras libre **levé** (216/200) : la
silhouette d'envol se lit d'un coup d'œil. À la chute les jambes se déplient vers
le sol et le bras libre traîne en arrière. Transition pilotée par le signe de
`vy`, donc gratuite. L'atterrissage réutilise `ACCROUPI` pendant 4 ticks.

**ACCROUPI** — bassin descendu de 6 px, ce qui fait passer la silhouette de 24 à
18 px, cohérent avec la boîte 12×12 :

| | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| accroupi | 190 | 188 | 10 | 92 | 28 | 108 | V | V | 40 | 60 | 0 | +1536 |

Chevilles à **-1,13** et **-0,89 px** : accroupi, pieds au sol, sans retoucher les
longueurs.

**TOUCHÉ** — 6 ticks, puis retour à l'état précédent. Le bras armé est repris à la
visée (colonnes chiffrées, pas de `V`) :

| | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| touché | 184 | 178 | 52 | 84 | 42 | 62 | 210 | 226 | 200 | 216 | -256 | +256 |

Torse cambré en arrière, deux bras en l'air, bassin reculé d'1 px. Combiné au
flash blanc de 3 images et au hitstop de 2-3 images (rg-01), c'est tout le
vocabulaire de l'impact.

**MORT** — 5 poses, durées 2 / 4 / 6 / 6 / ∞ ticks (18 ticks jusqu'au cadavre,
puis pose tenue — rg-01 : « permanence des cadavres ») :

| # | dur. | TOR | TET | cuN | tiN | cuF | tiF | épN | coN | épF | coF | DX | DY |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 0 | 2 | 186 | 180 | 52 | 84 | 42 | 62 | 206 | 224 | 200 | 218 | -256 | +256 |
| 1 | 4 | 172 | 166 | 44 | 88 | 36 | 70 | 190 | 210 | 186 | 206 | -512 | +768 |
| 2 | 6 | 156 | 150 | 28 | 92 | 24 | 80 | 172 | 196 | 170 | 192 | -768 | +1536 |
| 3 | 6 | 144 | 140 | 12 | 60 | 16 | 52 | 152 | 176 | 150 | 172 | -1024 | +2304 |
| 4 | ∞ | 136 | 132 | 0 | 12 | 4 | 8 | 140 | 160 | 138 | 158 | -1280 | +2944 |

Le torse passe de 186 à 136 (de « debout » à « couché sur le dos »), le bassin
descend de 11,5 px et recule de 5 px. Cadavre final : bassin à -2,50 px, crâne à
-12,9 px en arrière, pieds à +7,7 px devant — une masse horizontale de 21 px qui
ne se confond avec aucun vivant.

**TIR** — surcouche de 3 ticks appliquée **par-dessus** l'état de locomotion.
C'est ici que se joue la leçon torse/jambes du rapport 09 : le tir ne multiplie
jamais les poses de jambes.

| tickSurcouche | Δ `EPAULE_N` | Δ `COUDE_N` | Δ `DX` |
|---|---|---|---|
| 0 | -10 | -10 | -256 |
| 1 | -5 | -5 | -128 |
| 2 | -2 | -2 | 0 |
| ≥3 | 0 | 0 | 0 |

Le delta est négatif, donc l'arme se relève (recul), et le bassin est repoussé
d'1 px vers l'arrière. Comme la surcouche est appliquée **avant** la négation des
x, le recul part dans le bon sens dans les deux directions sans une ligne de plus.
Éclair de bouche pendant `tickSurcouche < 2` (rg-01 : 2 images) : disque de rayon
1,5 px, couleur 10, additif.

**GRENADE** — surcouche de 16 ticks, 4 poses de 4 ticks. Elle écrase `TORSE`,
`EPAULE_N`, `COUDE_N` et laisse les jambes à la locomotion (rg-01 : « l'amorce de
lancer ne cloue pas le joueur »).

| # | ticks | TORSE | EPAULE_N | COUDE_N |
|---|---|---|---|---|
| 0 | 0-3 | 188 | 168 | 150 |
| 1 | 4-7 | 184 | 150 | 128 |
| 2 | 8-11 | 202 | 226 | 246 |
| 3 | 12-15 | 198 | 8 | 24 |

**Le projectile part au tick 8**, exactement à l'entrée de la pose 2 — ce qui
correspond à l'amorce de 8 images de rg-01 — et sa position d'apparition est
`pointPoignet()`, c'est-à-dire le pixel où la main est dessinée.

### 6. Les huit directions de tir — cinq nombres

C'est l'économie centrale du projet, et elle tient dans un tableau :

```ts
const ANGLE_VISEE = [192, 224, 0, 32, 64] as const;
//                   haut  ht-av  av  bs-av  bas
```

Le bras armé est **tendu** : `EPAULE_N = COUDE_N = ANGLE_VISEE[visee]`, et l'arme
est colinéaire à l'avant-bras. Une direction de tir, c'est donc **un seul nombre
écrit dans deux cases**. Les quatre directions gauches ne sont pas des données :
elles sortent de la négation des `x` locaux à l'émission. Les onze codes
d'orientation relevés dans le désassemblage de la référence (rg-01) se projettent
ainsi :

| code rg-01 | signification | `dir` | `visee` |
|---|---|---|---|
| 00 / 09 | haut | +1 / -1 | HAUT |
| 01 / 08 | haut-diagonale | +1 / -1 | HAUT_AVANT |
| 02 / 07 | horizontal | +1 / -1 | AVANT |
| 03 / 06 | bas-diagonale | +1 / -1 | BAS_AVANT |
| 0a | bas vertical (en saut seulement) | ±1 | BAS |
| 04 / 05 | accroupi | +1 / -1 | AVANT + état `ACCROUPI` |

**Vingt images d'atlas remplacées par cinq entiers.** Et la bouche de l'arme,
c'est-à-dire le point d'apparition des balles, se déduit de la même table —
mesurée sur la pose de repos, décalage depuis l'origine du pantin :

| visée | angle | bouche Q24.8 | bouche px |
|---|---|---|---|
| HAUT | 192 | (125, -8187) | (0,49 ; -31,98) |
| HAUT_AVANT | 224 | (2478, -7212) | (9,68 ; -28,17) |
| AVANT | 0 | (3453, -4859) | (13,49 ; -18,98) |
| BAS_AVANT | 32 | (2478, -2506) | (9,68 ; -9,79) |
| BAS | 64 | (125, -1531) | (0,49 ; -5,98) |
| AVANT accroupi | 0 | (3263, -3328) | (12,75 ; -13,00) |

Ces valeurs ne sont **pas** codées en dur : `pointeArme()` refait la cinématique,
pour que la balle suive le recul et la respiration. La table ci-dessus est le
golden test.

Boîte visuelle du héros pour le culling : `x ∈ [-9, +18]·dir`, `y ∈ [-34, +2]`,
soit 27×36 px. Elle englobe le bras levé et le cadavre.

### 7. La palette — 12 couleurs, un seul fichier

La règle de méthode : **la valeur avant la teinte**. On choisit d'abord douze
niveaux de gris qui se distinguent, on vérifie au filtre noir et blanc, et
seulement ensuite on colore. Une palette qui tient en noir et blanc tient toujours
en couleur ; l'inverse est faux et c'est la faute la plus courante.

`L` est la luma perçue `(0,299R + 0,587V + 0,114B)/255 × 100`, calculée et figée
dans le fichier.

| # | Nom | Hex | L | Emploi — exclusif |
|---|---|---|---|---|
| 00 | `CONTOUR` | `#0a0810` | **3,7** | Contour des entités. **Le décor n'y a pas droit** |
| 01 | `NUIT` | `#141a2a` | 10,2 | Ciel bas, plan de parallaxe 4 (le plus proche) |
| 02 | `ARDOISE` | `#232c42` | 17,2 | Plan 3, corps des tuiles de collision |
| 03 | `BASALTE` | `#39435c` | 26,2 | Plan 2 |
| 04 | `BRUME` | `#565f78` | 37,3 | Plan 1 (le plus lointain), lèvre de 1 px des tuiles |
| 05 | `OS` | `#ece7d9` | **90,5** | Visière du héros, cœur des projectiles, éclats |
| 06 | `JADE` | `#3fd0b4` | 63,3 | Corps du héros (torse, tablier, tête, bras armé) |
| 07 | `JADE_SOMBRE` | `#17554f` | 25,8 | Membres du héros, arme |
| 08 | `ROSE` | `#ff6f9a` | 62,4 | Corps ennemi |
| 09 | `GRENAT` | `#6b1030` | 18,4 | Membres ennemis |
| 10 | `JAUNE` | `#ffd23f` | 81,1 | **Explosions, éclair de bouche, ramassages. Rien d'autre** |
| 11 | `ORANGE` | `#f2701a` | 55,3 | **Explosions. Rien d'autre** |

**Les quatre invariants, testés dans `palette.test.ts` :**

1. `max(L[01..04]) = 37,3 < 40` — aucun décor ne monte dans la bande claire.
2. `min(L[grandes surfaces d'entité]) = 62,4` (ROSE) — soit **25 points d'écart**
   avec le décor le plus clair. Le seuil retenu est 20 ; en dessous, deux aplats
   voisins se confondent une fois désaturés.
3. `L[00] = 3,7 ≤ 8`, et la couleur 00 n'apparaît dans aucune commande de décor.
4. Les couleurs 10 et 11 n'apparaissent que dans des commandes portant le bit
   `additif`, ou dans la liste blanche `{éclair de bouche, ramassage}`.

**La convention de camp**, à ne jamais transgresser :

- **rouges et roses = adverse.** Tout ce qui peut tuer le joueur est dans
  `[08 ROSE, 09 GRENAT]` : corps ennemis, projectiles ennemis, zones de danger.
- **jade et os = le joueur.** Aucun ennemi, aucun projectile ennemi n'a le droit
  au jade.
- **jaune et orange = explosion.** Réservés absolument. Conséquence
  recherchée : un pixel jaune à l'écran signifie « énergie, maintenant », jamais
  « décor ». C'est une information de jeu obtenue gratuitement, et elle survit à
  l'écran saturé de trente projectiles que rg-09 décrit.
- Le décor n'a **aucune couleur saturée** : les quatre plans sont des bleus
  désaturés qui montent en valeur avec la distance (perspective aérienne). Un
  décor coloré est un décor qui vole la lecture.

Test opérationnel, cinq minutes : `npm run apercu:pantin` produit un SVG ; on
applique `filter: grayscale(1)` dans le navigateur. Si une entité disparaît dans
un plan, c'est la palette qui est fausse, pas le dessin.

### 8. Les quatre plans de parallaxe

Verticalement, les plans sont **fixes à l'écran** (facteur 0) : le couloir est
plat, un facteur vertical n'apporterait qu'un tremblement. Horizontalement :

| Plan | facteur (Q0.8) | fraction | période | couleur | base y | hauteurs |
|---|---|---|---|---|---|---|
| 1 (loin) | 16 | 1/16 | 48 px | 04 BRUME | 128 | 8..40 |
| 2 | 32 | 1/8 | 32 px | 03 BASALTE | 136 | 6..34 |
| 3 | 64 | 1/4 | 24 px | 02 ARDOISE | 144 | 5..28 |
| 4 (près) | 128 | 1/2 | 16 px | 01 NUIT | 152 | 4..20 |

Tables de hauteurs, 16 colonnes chacune, en px — c'est la ligne d'horizon du jeu,
et elle se règle ici et nulle part ailleurs :

```ts
const H1 = [24,40,16,28,12, 36,20,32, 8,26,18,38,14,30,22,34]; // mâts lointains
const H2 = [18,10,30,22,34, 14,26, 6,20,32,12,28,16,24, 8,30]; // dalles
const H3 = [12,22, 8,18,26,10,20, 5,16,28,14,24, 9,19,27,11];  // blocs proches
const H4 = [ 6,14, 4,10,18, 8,16, 5,12,20, 7,15, 9,17, 4,13];  // haubans
```

Le plan 4 n'est dessiné qu'une colonne sur trois (`c % 3 === 0`) : dense, il
mangerait le jeu. Total : 9 + 12 + 15 + 5 ≈ **41 quads pour tout le fond**.

**L'arrondi entier, indépendant par plan** — c'est le point de la spécification
qui, omis, fait scintiller le fond :

```ts
for (let p = 0; p < 4; p++) {
  const decal = (camX * FACTEUR[p]) >> 8;   // Q24.8
  const decalPx = decal >> 8;               // plancher, propre à ce plan
  // ... et JAMAIS decalPx dérivé de decalPx du plan précédent
}
```

Deux règles derrière ces trois lignes :

1. **Chaque plan plancher-arrondit son propre produit.** Dériver le plan 2 du
   plan 1 arrondi propage l'erreur d'arrondi et fait battre les plans les uns
   contre les autres, d'un pixel, à des rythmes différents. C'est exactement le
   scintillement décrit.
2. **`>> 8`, pas `Math.trunc(x/256)`.** Le décalage arithmétique est un plancher
   même sur les négatifs ; `trunc` arrondit vers zéro et fait sauter tout le fond
   d'un pixel au passage de `x = 0`.

---

## L'algorithme

Dans l'ordre où il s'exécute, une image :

1. **Le domaine 01 vide le tampon** (`t.n = 0`, `t.rejets = 0`). Rien n'est
   réalloué.
2. **`emetParallaxe(t, camX)`** — pour `p` de 1 à 4 : calcul du décalage entier
   propre au plan, index de la première colonne
   `c0 = floorDiv(decalPx, periode[p])`, puis pour chaque colonne visible un quad
   `(x, base - h, largeur = periode, hauteur = h)` avec `h = H[p][c & 15]`. Bit
   `repère écran` levé : la caméra a déjà été appliquée.
3. **Le décor de collision** (domaine 05) : corps de tuile en 02, lèvre de 1 px en
   04. Deux quads par segment de sol contigu, pas un par tuile.
4. **Pour chaque entité visible** (culling par `boiteVisuelle`), dans l'ordre
   ennemis puis joueurs — le joueur est toujours au-dessus :
   1. `pose(angles, etat, tickEtat, visee, surcouche, tickSurcouche)`
      - lecture de la table de l'état ; pour `COURSE`,
        `i = ((tickEtat / 3) | 0) % 6` ; pour `MORT`, recherche dans le tableau de
        durées cumulées `[2,6,12,18]` ; sinon pose unique ;
      - copie des 12 entiers dans `hors` ;
      - si l'état utilise la visée (tout sauf `TOUCHE` et `MORT`) :
        `hors[EPAULE_N] = hors[COUDE_N] = ANGLE_VISEE[visee]` ;
      - surcouche `TIR` : ajout des trois deltas ;
      - surcouche `GRENADE` : écrasement de `TORSE`, `EPAULE_N`, `COUDE_N` ;
      - `REPOS` : respiration sur `DY`.
      Aucune allocation, aucune branche sur une horloge, aucun appel externe.
   2. `emetPantin(t, sq, angles, x, y, dir, options)` :
      - **cinématique directe une seule fois**, dans le repère local face à
        droite, 8 points calculés : bassin, épaule, tête, genou N, cheville N,
        genou F, cheville F, coude N/F, poignet N ;
      - **passe de contour** : 13 quads + 1 disque, demi-largeurs +256, longueur
        +512, racine reculée de 256, couleur 00 ;
      - **passe de remplissage** : les 15 primitives du tableau §4, plus l'éclair
        de bouche s'il y a lieu ;
      - chaque quad est produit par `pousseSegment(x0, y0, angle, longueur, wBase,
        wPointe)` : deux lectures dans `SIN`, quatre sommets, une écriture ;
      - **négation des `x` locaux si `dir < 0`**, puis translation par `(x, y)`.
        Une seule fois, à l'écriture des sommets.
5. **Les effets** (domaine à part) : couleurs 10/11, bit additif.
6. **Le HUD** : bit repère écran.
7. Le client parcourt `t.mots[0 .. t.n*12]` et remplit un buffer de triangles.

### Pourquoi l'animation ne coûte rien au snapshot

`pose()` ne lit que : `etat`, `tickEtat`, `visee`, `surcouche`, `tickSurcouche`.
Ces cinq entiers **existent déjà** dans la simulation pour des raisons de jeu :

| Champ | Existe déjà pour |
|---|---|
| `etat` | la machine à états du personnage (rg-01) |
| `tickEtat` | le coyote time, l'invulnérabilité, la sortie d'accroupi |
| `visee` | la table de visée à 8 directions et le calcul du vecteur de balle |
| `surcouche` + `tickSurcouche` | la cadence de tir (8 images) et l'amorce de grenade (8 images) |

**L'animation ajoute donc zéro mot à l'état, zéro octet au snapshot, zéro entrée à
la somme de contrôle.** Un atlas de sprites, lui, aurait exigé un index d'image et
un compteur de frame par entité, à sérialiser et à resynchroniser. C'est le
corollaire que le rapport 09 annonçait et que cette spécification rend littéral.

### Pas d'interpolation entre poses

Les poses sont **tenues**, jamais interpolées. À 320×180 la sortie est quantifiée
au pixel : une interpolation produirait du tremblement sous-pixel sans gain
visible. Les durées de 2 à 4 ticks donnent 15 à 30 poses/seconde, ce qui recouvre
exactement les cadences mesurées par SLYNYRD (120 ms/image au repos, 60 ms/image
en course). Si un jalon montre que la course saccade, l'interpolation s'ajoute en
six lignes dans `pose()` (mélange linéaire en Q24.8 avec la règle du plus court
arc sur 256) sans toucher aux tables ni au reste — mais elle n'est pas dans le
prototype.

---

## Les tests

Tout se teste dans `packages/engine`, sans DOM, sans navigateur.

| # | Test | Valeur attendue |
|---|---|---|
| 1 | `SIN` est bien la table de sinus | `SIN[0]=0`, `SIN[32]=181`, `SIN[64]=256`, `SIN[128]=0`, `SIN[192]=-256`, et pour tout `i`, `\|SIN[i] - 256·sin(2πi/256)\| ≤ 0,5` (le test peut appeler `Math.sin`, il n'est pas dans `src/`) |
| 2 | Symétries de la table | `SIN[128-i] === SIN[i]` et `SIN[128+i] === -SIN[i]` pour `i` de 0 à 64 |
| 3 | `pose` est pure | Deux appels consécutifs avec les mêmes arguments écrivent des tampons `Int32Array` bit-à-bit égaux ; `JSON.stringify` de l'état de simulation inchangé après 1 000 appels |
| 4 | `pose` n'alloue pas | Un compteur de `new` maison ou une comparaison `Int32Array` fournie par l'appelant ; signature sans valeur de retour |
| 5 | Repos, pieds au sol | `emetPantin` sur `REPOS`, `dir=+1` : cheville N à `y = -256` (soit -1,00 px), cheville F à `-262` (-1,02 px) |
| 6 | Golden de la pose de repos | épaule `(125, -4859)`, centre tête `(143, -5627)`, cheville F `(-315, -262)` |
| 7 | La direction est une négation | Pour les 15 poses et les 5 visées : `fk(pose, dir=+1).x === -fk(pose, dir=-1).x`, et les `y` sont identiques |
| 8 | Cycle de course symétrique | Pose 3 = pose 0 avec `(CUISSE_N,TIBIA_N)` et `(CUISSE_F,TIBIA_F)` échangés ; idem 4↔1, 5↔2 |
| 9 | Le cycle de course boucle | `pose(COURSE, 0)` et `pose(COURSE, 18)` donnent le même vecteur ; `pose(COURSE, 3)` ≠ `pose(COURSE, 0)` |
| 10 | Bouche de l'arme | Les six lignes de la table §6, en Q24.8, à l'unité près : `AVANT → (3453, -4859)`, `HAUT → (125, -8187)`, `ACCROUPI/AVANT → (3263, -3328)` |
| 11 | La grenade part au bon tick | `pointPoignet` appelé à `tickSurcouche = 8` correspond à la pose 2 de la table grenade ; à `tickSurcouche = 7` il correspond à la pose 1 |
| 12 | Genoux physiologiques | Pour toutes les poses, `-8 ≤ TIBIA − CUISSE ≤ 100` sur les deux jambes, soit de 11° d'hyperextension (jambe d'appui relâchée du repos : -6) à 140° de flexion. Au-delà de 100, le genou se plie plus qu'un genou ; en dessous de -8, il se plie à l'envers — les deux se voient immédiatement et ne se rattrapent pas au réglage |
| 13 | Hauteurs de silhouette | `REPOS` : sommet du crâne entre -24,0 et -24,5 px. `ACCROUPI` : entre -18,0 et -18,5 px. Écart ≥ 5,5 px, sans quoi l'accroupissement ne se lit pas |
| 14 | Nombre de commandes | `emetPantin` sur `REPOS` sans tir : exactement **29** commandes (14 de contour, 15 de remplissage) ; avec `TIR` au tick 0 : **30** |
| 15 | Débordement sans crash | Émettre 3 000 pantins : `t.n === 2048`, `t.rejets > 0`, aucune exception |
| 16 | Palette — invariants | Les quatre invariants du §7, calculés depuis les hex, pas recopiés |
| 17 | Palette — camp | Aucun `Squelette` d'ennemi n'utilise 05, 06 ou 07 ; aucun squelette de joueur n'utilise 08 ou 09 |
| 18 | Parallaxe — indépendance | Pour `camX` de 0 à 65 536 par pas de 1 : le décalage entier de chaque plan est monotone et n'avance jamais de plus d'1 px entre deux `camX` consécutifs |
| 19 | Parallaxe — plancher | `camX = -1` donne un décalage de `-1` px pour un facteur de 1/1 et jamais `0` (piège de `trunc`) |
| 20 | Parallaxe — ordre | Les plans sont émis dans l'ordre 1, 2, 3, 4 ; la première commande de plan a un index inférieur à toute commande d'entité |
| 21 | Silhouette hors-archétype | Les six critères mesurables du §7 juridique, calculés depuis `SQUELETTE_HEROS` : au moins 5 sur 6 hors des plages de l'archétype |
| 22 | Aucun flottant dans les sorties | Tous les mots de `t.mots` satisfont `Number.isInteger` après 10 000 émissions |

---

## Hors-archétype : la direction visuelle, et comment on la prouve

### La direction : « les Arpenteurs »

Un poste de relevé géodésique abandonné. Le personnage n'est pas un soldat : c'est
un **porte-mire**, un arpenteur en combinaison, et son arme est un **émetteur de
visée** tenu à une main, dans le prolongement du bras — un instrument de mesure
détourné, pas une carabine. Il n'a pas de visage : un casque ovoïde lisse traversé
d'une **fente lumineuse horizontale** qui est le seul point clair de la
silhouette, et qui indique la direction du regard mieux qu'un visage de 4 px.

Trois traits portent l'identité, et ils sont tous dans les nombres du §3 :

- **l'allongement** — 5,4 têtes, jambes = 58 % de la hauteur ;
- **le triangle inversé** — épaules étroites et tombantes, tablier rigide qui
  s'évase vers le bas ; le corps s'élargit en descendant ;
- **le bras unique tendu** — pas de position de tir à deux mains, pas de crosse,
  pas de chargeur.

Palette : jade et bleu-ardoise. Ni kaki, ni olive, ni rouge, ni chair.

### Le test rendu exécutable

L'archétype du genre est un faisceau documenté par rg-11 (§12) : « bandana rouge +
débardeur + treillis + carrure trapue + bottes ». On en extrait six critères
**mesurables**, chacun calculé depuis `SQUELETTE_HEROS` par le test n° 21 :

| # | Critère | Archétype | Ce squelette | Hors |
|---|---|---|---|---|
| 1 | hauteur / diamètre de tête | 2,5 – 3,0 | **24,23 / 4,50 = 5,38** | ✅ |
| 2 | hauteur de hanche / hauteur totale | 0,40 – 0,45 | **14,00 / 24,23 = 0,578** | ✅ |
| 3 | largeur épaules / largeur hanches | ≥ 1,4 | **3,00 / 9,00 = 0,33** | ✅ |
| 4 | surface de visage visible | > 0 px² | **0 px²** (casque plein, une fente) | ✅ |
| 5 | arme : mains, crosse, chargeur | 2 mains, crosse | **1 main, colinéaire au bras, aucun sous-élément** | ✅ |
| 6 | teinte dominante | 20°–45° (kaki) ou 0° (rouge) | **168° (jade)** | ✅ |

**Six sur six.** Le seuil que je fixe est **cinq sur six** : le test échoue si un
réglage ultérieur ramène la silhouette dans deux plages d'archétype à la fois. Ce
n'est pas une garantie juridique — c'est un garde-fou qui rend visible en
intégration continue une dérive que l'œil, à force de regarder son propre jeu,
cesse de voir.

Les ennemis suivent la même discipline : le **marcheur** n'a pas de tête distincte
(torse-fût vertical avec un œil rose unique, jambes courtes de 4 px, 20 px de
haut) ; le **posté** n'a pas de jambes (trépied de trois segments fixes à 64±20,
canon de 7 px, 22 px de haut). Aucun casque à visière rabattue, aucune coiffe,
aucun uniforme.

### Le rituel des cinq minutes

`npm run apercu:pantin` écrit `docs/apercu-pantin.svg` : les quinze poses, à
l'échelle ×4, sur fond de parallaxe. Trois jalons obligatoires, chacun consigné et
daté dans `docs/JALONS-ART.md` :

- **J+1** — la silhouette de repos seule ;
- **J+4** — course et tir dans les cinq visées ;
- **J+7** — scène complète avec ennemis et décor.

À chaque jalon : capture du jeu et capture d'une référence du genre, côte à côte, à
taille égale, montrées à quelqu'un qui ne connaît ni l'une ni l'autre. **S'il faut
plisser les yeux pour trouver les différences, on redessine.** Le §21 est le
garde-fou automatique ; ce test-ci est le juge. Coût : cinq minutes par jalon,
trois fois.

---

## Ce qui est hors périmètre du prototype

| Écarté | Où ça se brancherait |
|---|---|
| **Interpolation entre poses** | six lignes dans `pose()`, mélange Q24.8, sans toucher aux tables |
| **Boss articulé** | un `Squelette` parent + N enfants ; le vecteur de pose passe de 12 à 12+3N. La cinématique directe est déjà générique — c'est la promesse du « 1,5 jour au lieu de 5 » de la synthèse |
| **Véhicule** | un `Squelette` sans jambes, une tourelle qui réutilise `ANGLE_VISEE` étendue à 16 entrées |
| **Animations de vie** (provocation, victoire, repos animé) | une entrée de plus dans `Etat` et une table |
| **Marche accroupie, position couchée, rampé** | rg-01 les exclut aussi ; une pose chacune |
| **Second personnage jouable** | un `Squelette` de plus, mêmes tables de poses |
| **Deux couches de vêtement, cape, châle** | une primitive de plus dans l'ordre de dessin |
| **Ombre portée** | un quad aplati sous l'origine, couleur 01, 1 commande |
| **Particules et explosions** | domaine séparé ; je fournis les couleurs 10/11 et le bit additif |
| **Écran-titre illustré, portraits, cinématiques** | rien de tout cela n'utilise le pantin |

Ce que je **refuse d'ajouter** même si on le demande : un champ `layer` dans la
commande de dessin, une couleur hors de `palette.ts`, un fichier binaire quelconque
dans le dépôt.

---

## Ce dont je dépends

### Du domaine 01 — le noyau et la frontière de rendu

1. **Le `TamponDessin` tel que défini plus haut** : `Int32Array` de
   `2048 × 12`, alloué une fois, vidé par lui au début de chaque image.
   Les sept garanties énumérées en tête de la section « types ». C'est le contrat
   le plus important de cette spécification : si `DrawCommand` reste la version
   « atlas + frame » du rapport 06, **rien de ce document ne fonctionne**.
2. **Cinq entiers lisibles par entité** : `etat`, `tickEtat`, `visee`,
   `surcouche`, `tickSurcouche`. Aucun n'est nouveau ; je demande seulement qu'ils
   soient nommés ainsi et exposés, pas reconstruits.
3. **`tickEtat` remis à zéro à chaque transition d'état**, sans exception. Un
   cycle de course qui ne redémarre pas au contact se voit immédiatement.
4. **La règle ESLint qui interdit `sin/cos/tan/atan2/pow/exp/log`** doit exclure
   `*.test.ts` et `scripts/` — sinon le test n° 1 et le générateur de table sont
   impossibles à écrire.
5. **Le `check:` de pureté** doit aussi échouer sur un littéral de couleur
   (`/#[0-9a-fA-F]{6}/`) trouvé ailleurs que dans `palette.ts`.

### Du domaine 02 — armes

- Le point d'apparition des projectiles est `pointeArme()`, pas une constante.
  Le sens du tir est `ANGLE_VISEE[visee]`, la même table que le bras : **la balle
  part exactement du pixel où l'arme est dessinée, et dans l'axe dessiné.** Si les
  deux divergent, c'est l'arme qu'on croit et le tir qu'on subit.
- Le point de lâcher de la grenade est `pointPoignet()` au tick 8 de la surcouche.
- La cadence de tir (8 images, rg-01) pilote `tickSurcouche` ; je n'ai pas de
  compteur à moi.

### Du domaine 03 — ennemis

- Chaque archétype me donne un `Squelette` et **réutilise les tables de poses du
  héros**. C'est ce qui fait tenir « 4 ennemis en 4 heures » : on change onze
  longueurs et deux couleurs, pas une table d'angles.
- L'état ennemi est un entier (décision de la synthèse) : il se projette sur `Etat`
  par une table de correspondance de N entrées que le domaine 03 fournit.

### Du domaine 05 — caméra et niveau

- `camX`, `camY` en Q24.8, **avant** tout arrondi. Si la caméra me donne des
  pixels entiers, je perds l'arrondi indépendant par plan et le fond scintille.
- La liste des segments de sol contigus pour la lèvre de 1 px, pas une tuile à la
  fois.

### Du client (couche Pixi)

- Un batcher de triangles unique, sans tri, sans culling de faces, palette en
  couleurs de sommet. Deux triangles par `QUAD`, huit par `DISQUE` via la table
  `OCTOGONE` que j'exporte. Budget mesuré à respecter : ~1 550 commandes par image
  en scène pleine (40 entités × 29, décor 41, effets ~300, HUD ~40), soit ~3 200
  triangles — deux ordres de grandeur sous ce que le rapport 06 a mesuré.
