# Spécification : les ennemis et la partition du couloir

Domaine 05. Périmètre : **deux archétypes**, la partition du couloir unique, le
format de décor, l'outillage de débogage. Pas de boss, pas de véhicule, pas de
troisième archétype.

---

## Ce que ça fait, en cinq lignes

Deux ennemis, chacun une machine à états à **entier** (6 et 5 nœuds), sans
pathfinding ni perception : les seuls capteurs sont une distance approchée sur
une bande en X et une bande en Y. Ils **réfléchissent à 10 Hz**, décalés les uns
des autres par un déphasage dérivé de leur identifiant — donc déterministe et
non sérialisé. Leurs attaques sont précédées d'un télégraphe de **24 ou 30
images** exprimé par un **changement de pose du pantin**, jamais par un effet.
Le couloir est une **partition triée par X de caméra** lue par un curseur
monotone, positions relatives aux bords de caméra ; le décor est une liste de
**segments de sol plats** et de blocs. Un validateur pur fait échouer le CI sur
une partition incohérente.

---

## Le choix des deux archétypes

Le rapport 03 en propose cinq (§1.5, ordre de priorité **1, 2, 5, 9, 7**). Je
retiens **le #2 (tireur au sol) et le #5 (tireur en hauteur immobile)**, et je
laisse tomber le #1 (mêlée), le #9 (aérien) et le #7 (tourelle).

| Retenu | Nom maison | Ce qu'il prouve | Nœuds | Lignes |
|---|---|---|---|---|
| #2 | **fantassin** | Le tir ennemi horizontal rend le terrain pertinent : se déplacer latéralement, sauter par-dessus, verrouiller la direction en reculant. Livre **gratuitement le #6** (le même, apparu au bord gauche) qui prouve le retournement et le verrouillage de direction. | 6 | ~200 |
| #5 | **guetteur** | **La seule raison d'exister du tir à huit directions.** Immobile, perché : il oblige à se placer pour que la diagonale porte. Deux nœuds de comportement, coût d'art quasi nul. | 5 | ~150 |

Pourquoi les trois autres sortent :

- **#1 mêlée** — il n'apprend qu'une chose (« ne reste pas immobile ») et il
  n'apprend rien sur la visée ni sur le terrain. Le rapport 03 le dit lui-même :
  « avec des ennemis de mêlée seuls, l'environnement ne compte pas du tout ». Le
  fantassin en état `REPLI`/`MARCHE` avec dégâts de contact couvre déjà 80 % de
  sa fonction, pour zéro nœud supplémentaire.
- **#9 aérien** — 4 nœuds, une trajectoire, une bombe : c'est un troisième jeu
  de règles physiques (pas de gravité, pas de sol) et une deuxième catégorie de
  projectile. Il prouve la pression verticale, que le guetteur prouve déjà à
  moitié, pour trois fois le code.
- **#7 tourelle** — c'est un guetteur avec plus de PV et sans perchoir. Zéro
  information nouvelle ; c'est une **variante** du guetteur (`variante: 3`), pas
  un archétype.

Ces deux-là couvrent la grille de différenciation orthogonale sur ses deux axes
utiles au prototype : **mobile ↔ immobile** et **tir horizontal ↔ tir en
diagonale descendante**. C'est le maximum d'information par ligne de code.

---

## Les fichiers

```
engine/src/rafalotom/ennemis/
  etats.ts            Les deux énumérations d'états (entiers) + la table de noms pour le debug.
  catalogue.ts        Les deux DefEnnemi : PV, boîtes, marge de purge, id d'archétype.
  parametres.ts       Les tables 8 difficultés × 4 variantes, remplies au chargement du module.
  pensee.ts           doitPenser() : cadence 10 Hz + déphasage par identifiant.
  capteurs.ts         distanceX, bandeY, joueurLePlusProche, estDevant, sortiDuCadre.
  fantassin.ts        La machine à états du fantassin (tick 60 Hz + pensée 10 Hz). ~200 lignes.
  guetteur.ts         La machine à états du guetteur. ~150 lignes.
  ennemis.ts          La boucle : parcours du pool, aiguillage par archétype, queue commune.

engine/src/rafalotom/partition/
  schema.ts           Les types TypeScript de la partition et du décor.
  valider.ts          validerPartition() : fonction pure, renvoie une liste d'erreurs.
  lecteur.ts          Le curseur monotone, la résolution des X relatifs, la file des délais,
                      la machine des verrous (vagues, grâce, ennemi maître).
  couloir-01.json     LA partition du prototype. Livrée en entier plus bas.
  decor-01.json       Le décor du prototype (sol en segments, blocs, tampons de déco).

engine/src/rafalotom/debug/
  inspection.ts       Snapshot lisible de l'état (pur) : boîtes, curseur, mesures à venir,
                      noms d'états. Renvoie des DrawCommand, ne dessine rien.
  outils.ts           sautA(), sautAMesure(), tuerTout(), remplacerPartition().

client/src/rafalotom/debug/
  SurcoucheDebug.tsx  Le rendu de l'overlay à partir des DrawCommand d'inspection.ts.
  raccourcis.ts       Les touches : pause, pas-à-pas, ralenti, saut, boîtes.
  rechargement.ts     import.meta.hot sur couloir-01.json → engine.remplacerPartition().

engine/test/rafalotom/
  fantassin.test.ts  guetteur.test.ts  pensee.test.ts
  partition.test.ts  valider.test.ts   couloir-01.test.ts
```

Les deux `.json` vivent dans `engine` (importés directement par les tests) et
sont servis tels quels au client, qui les recharge à chaud en développement.
**JSON strict, pas de JSONC** : les commentaires passent par un champ `note`
présent sur chaque mesure, ignoré par le moteur et borné à 60 caractères par le
validateur.

---

## Les types et signatures

### Les états — des entiers

```ts
// engine/src/rafalotom/ennemis/etats.ts

/** Un identifiant d'archétype. C'est lui qui décide quel `switch` s'applique. */
export const enum Archetype {
  FANTASSIN = 0,
  GUETTEUR = 1,
}

/**
 * L'état est un entier et rien d'autre — jamais un pointeur de fonction ni une
 * closure : sinon le snapshot et le rejeu deviennent impossibles (R133).
 * Le couple qui identifie un comportement est (archetype, etat).
 */
export const enum EtatFantassin {
  ENTREE = 0,   // entre par un bord, marche jusqu'à son poste, n'engage pas
  MARCHE = 1,   // se replace dans la bande de tir
  VISEE = 2,    // TÉLÉGRAPHE — pose épaulée tenue, aucun déplacement
  RAFALE = 3,   // N coups le long d'une direction figée au début de VISEE
  REPLI = 4,    // récupération + petit pas en arrière, puis cooldown
  MORT = 5,     // animation de chute, puis libération de l'entrée du pool
}

export const enum EtatGuetteur {
  TAPI = 0,          // accroupi derrière son perchoir, hurtbox réduite
  VISEE = 1,         // TÉLÉGRAPHE — se dresse, bras tendu en diagonale basse
  TIR = 2,
  RECUPERATION = 3,  // fenêtre sûre pour riposter
  MORT = 4,          // tombe du perchoir
}

/** Uniquement pour la surcouche de débogage. Jamais lu par la simulation. */
export const NOMS_ETATS: readonly (readonly string[])[] = [
  ['entrée', 'marche', 'visée', 'rafale', 'repli', 'mort'],
  ['tapi', 'visée', 'tir', 'récupération', 'mort'],
];
```

### Les colonnes que je réserve dans le pool d'entités

Le pool appartient au domaine 02. Je lui demande **cinq colonnes `Int32Array`**
en propre ; je n'écris nulle part ailleurs.

```ts
// Colonnes réservées au domaine 05, taille = TAILLE_POOL (128)
export interface ColonnesIA {
  readonly archetype: Int32Array;  // Archetype
  readonly etat: Int32Array;       // EtatFantassin | EtatGuetteur
  readonly minuteur: Int32Array;   // images restantes dans l'état courant, décrémenté à 60 Hz
  readonly compteur: Int32Array;   // coups restants dans la rafale, réutilisé ailleurs
  readonly memo: Int32Array;       // 3 champs empaquetés (voir MEMO_*)
}

// Empaquetage de `memo` — un seul entier pour éviter trois colonnes de plus.
export const MEMO_VARIANTE = 0x0000_0003;   // bits 0-1  : variante 0..3
export const MEMO_DIRECTION = 0x0000_001c;  // bits 2-4  : index de direction de tir figé 0..7
export const MEMO_ORIENTATION = 0x0000_0020;// bit  5    : 0 = regarde à droite, 1 = à gauche
export const MEMO_POSTE = 0x1fff_ffc0;      // bits 6-28 : X monde du poste, en pixels
```

### Le catalogue

```ts
// engine/src/rafalotom/ennemis/catalogue.ts

export interface Boite { readonly dx: number; readonly dy: number;
                         readonly l: number;  readonly h: number; }

export interface DefEnnemi {
  readonly archetype: Archetype;
  readonly nom: 'fantassin' | 'guetteur';
  /** Boîte de collision avec le monde. Ancrée aux pieds : dy est négatif. */
  readonly corps: Boite;
  /** Là où il encaisse. Une par état « posture », indexée par l'état. */
  readonly hurtbox: readonly Boite[];
  /** Là où il blesse au contact. Boîte vide (l = 0) si l'ennemi ne blesse pas au contact. */
  readonly hitbox: Boite;
  /** Marge hors cadre au-delà de laquelle l'entité est détruite. Rapport 03, piège 7. */
  readonly margePurgePx: number;
}
```

### La cadence de réflexion

```ts
// engine/src/rafalotom/ennemis/pensee.ts

/** 6 images = 10 Hz. Le Think() du clone de référence tourne à 0,1 s, pas à 60 Hz. */
export const PERIODE_PENSEE = 6;

/**
 * Déphasage déterministe dérivé de l'identifiant d'entité.
 * 5 est premier avec 6, donc id → (5·id+3) mod 6 est une bijection : quatre
 * ennemis créés par la même mesure (identifiants consécutifs dans le pool)
 * tombent forcément sur quatre images différentes. Aucun Math.random, aucune
 * donnée à sérialiser : le déphasage se recalcule à partir de l'identifiant.
 */
export function dephasage(id: number): number {
  return (id * 5 + 3) % PERIODE_PENSEE;
}

export function doitPenser(id: number, numeroImage: number): boolean {
  return (numeroImage + dephasage(id)) % PERIODE_PENSEE === 0;
}
```

### La partition

```ts
// engine/src/rafalotom/partition/schema.ts

/** "+40" = 40 px au-delà du bord droit ; "-40" = 40 px au-delà du bord gauche ;
 *  un entier nu = X monde absolu (perchoirs, tourelles). */
export type PositionX = number | `+${number}` | `-${number}`;

/** "sol" = plaqué sur le segment de sol sous le X résolu, au chargement.
 *  Un entier = ordonnée des PIEDS, en pixels monde (dessus d'un bloc). */
export type PositionY = 'sol' | number;

export interface Apparition {
  /** Identifiant d'archétype, tel qu'écrit dans le catalogue. */
  readonly e: 'fantassin' | 'guetteur';
  readonly x: PositionX;
  readonly y?: PositionY;              // défaut : "sol"
  readonly face?: 'gauche' | 'droite'; // défaut : vers le joueur le plus proche
  readonly variante?: 0 | 1 | 2 | 3;   // défaut : 0
  readonly delai?: number;             // images (60 Hz), jamais des millisecondes
  readonly poste?: number;             // X monde où l'ennemi va se poster après son entrée
  readonly maitre?: true;              // sa mort termine la rencontre (verrou seulement)
}

export interface Vague {
  readonly entrees: readonly Apparition[];
  /** Images de silence obligatoire après la vague précédente. Défaut 0. */
  readonly grace?: number;
}

export interface Verrou {
  /** X de caméra où elle se fige. Doit valoir le camX de la mesure porteuse. */
  readonly camera: number;
  readonly vagues: readonly Vague[];
  /** Images de réouverture des bornes après libération. Défaut 30. */
  readonly reouverture?: number;
}

export interface Mesure {
  /** X du bord GAUCHE de la caméra qui déclenche la mesure. Liste triée strictement. */
  readonly camX: number;
  readonly entrees?: readonly Apparition[];
  readonly verrou?: Verrou;
  readonly reprise?: true;   // point de reprise
  readonly fin?: true;       // fin du couloir
  readonly note?: string;    // ≤ 60 caractères, ignoré par le moteur
}

export interface Partition {
  readonly id: string;
  readonly largeurPx: number;
  readonly decor: string;    // nom du fichier de décor associé
  readonly mesures: readonly Mesure[];
}
```

### Le décor

```ts
/** [xDebut, xFin, ySolPx] — ySol = ordonnée du DESSUS du sol. -1 = trou.
 *  Segments plats uniquement : les pentes sont hors périmètre. */
export type SegmentSol = readonly [number, number, number];

/** [x, yDessus, largeur, hauteur] — bloc solide plein.
 *  Un bloc est le seul endroit où un ennemi a le droit d'apparaître dans le cadre. */
export type Bloc = readonly [number, number, number, number];

/** [nomDuTampon, xPx, yPx] — géométrie engendrée par code, zéro asset. */
export type Tampon = readonly [string, number, number];

export interface Decor {
  readonly id: string;
  readonly largeurPx: number;
  readonly hauteurPx: 180;
  readonly sol: readonly SegmentSol[];
  readonly blocs: readonly Bloc[];
  readonly deco: readonly Tampon[];
}
```

### Le lecteur et le validateur

```ts
// engine/src/rafalotom/partition/valider.ts
export interface ErreurPartition {
  readonly regle: string;   // "V6"
  readonly mesure: number;  // index, -1 si global
  readonly message: string;
}
export function validerPartition(p: Partition, d: Decor): ErreurPartition[];
export function validerDecor(d: Decor): ErreurPartition[];

// engine/src/rafalotom/partition/lecteur.ts
export interface EtatLecteur {
  curseur: number;              // index de la prochaine mesure — MONOTONE
  differees: Int32Array;        // file plate : [imageCible, indexMesure, indexEntree] × 32
  verrouActif: number;          // index de mesure, -1 si aucun
  vagueCourante: number;
  minuteurGrace: number;
  idMaitre: number;             // -1 si la vague courante n'en a pas
}
export function avancerPartition(l: EtatLecteur, p: Partition, camXPx: number,
                                 numeroImage: number): void;
export function remplacerPartition(l: EtatLecteur, ancienne: Partition,
                                   nouvelle: Partition, camXPx: number)
  : { ok: true } | { ok: false; erreurs: ErreurPartition[] };
```

### Ce que la boucle appelle

```ts
// engine/src/rafalotom/ennemis/ennemis.ts
export function avancerEnnemis(monde: Monde, numeroImage: number): void;
```

---

## Les constantes

Unités : **px monde** pour les distances, **images à 60 Hz** pour les durées,
**Q24.8** pour les vitesses et positions (`1,0 px/image = 256`).

### Table de base — fantassin (difficulté 3 = Normal, variante 0)

| Paramètre | Symbole | Valeur | Unité | D'où ça sort |
|---|---|---|---|---|
| Points de vie | `PV` | 10 | pts | 1 balle de pistolet (rapport 03, §1.5 : 10 pts) |
| Vitesse d'approche | `V_AVANT` | 140 | Q24.8 = 0,547 px/img = 33 px/s | ≈ ¼ de la vitesse du joueur (120 px/s) : c'est le joueur qui ferme la distance |
| Vitesse de repli | `V_ARRIERE` | 220 | Q24.8 = 0,86 px/img = 52 px/s | le recul doit se voir en 20 images |
| Bande de tir, min | `PORTEE_MIN` | 56 | px | en deçà, il se replie : sans ça il colle au joueur |
| Bande de tir, max | `PORTEE_MAX` | 168 | px | ½ écran + 8 : il tire depuis le bord visible, jamais hors champ |
| Bande d'engagement en Y | `BANDE_Y` | 40 | px | > hauteur de personnage (28) : un ressaut de 24 px ne le désengage pas |
| **Télégraphe** | `TELEGRAPHE` | **24** | images (400 ms) | plancher humain 12-16 images + marge (rapport 03, §3.4) |
| dont transition de pose | `TELEGRAPHE_POSE` | 8 | images | le mouvement d'épaulement |
| dont maintien immobile | `TELEGRAPHE_TENU` | 16 | images | c'est l'immobilité qui se lit, pas le mouvement |
| Coups par rafale | `RAFALE` | 3 | coups | |
| Cadence intra-rafale | `CADENCE` | 10 | images | 3 coups étalés sur 30 images, esquivables en marchant |
| Récupération | `RECUP` | 28 | images | ≥ télégraphe (rapport 03, §3.4) |
| Cooldown inter-rafales | `COOLDOWN` | 45 | images | 0,75 s ; `#$5A`=90 et `#$1E`=30 encadrent |
| Vitesse du projectile | `V_TIR` | 768 | Q24.8 = 3,0 px/img = 180 px/s | 160 px franchis en 53 images : esquivable en marchant |
| Dégâts de contact | `DEG_CONTACT` | 1 | mort du joueur en un coup | décision maison |
| Durée de mort | `MORT` | 18 | images | |
| Marge de purge | `PURGE` | 112 | px hors cadre | `$70` du désassemblage (112 décimal), repris tel quel |

### Table de base — guetteur (difficulté 3, variante 0)

| Paramètre | Valeur | Unité | D'où ça sort |
|---|---|---|---|
| `PV` | 30 | pts | 3 balles : sa difficulté est de le **toucher**, pas de l'user (rapport 03 : 20-30) |
| `PORTEE_EVEIL` | 176 | px (bande X) | ½ écran + 16 : il se réveille juste avant d'être à portée diagonale |
| **`TELEGRAPHE`** | **30** | images (500 ms) | plus long que le fantassin : le tir vient d'en haut, hors du regard naturel |
| dont `SURGISSEMENT` | 12 | images | il se dresse |
| dont `TENU` | 18 | images | il tient la pose bras tendu |
| `RAFALE` | 1 | coup | |
| `CADENCE` | 12 | images | utile en variante 1 (2 coups) |
| `RECUP` | 36 | images | ≥ télégraphe. **C'est la fenêtre de riposte** |
| `COOLDOWN` | 40 | images | |
| `V_TIR` | 640 | Q24.8 = 2,5 px/img = 150 px/s | plus lent : il descend en diagonale, il faut voir où il tombe |
| `DEG_CONTACT` | 0 | — | perché, il ne blesse pas au contact |
| `MORT` | 22 | images | il tombe de son perchoir |
| `PURGE` | 112 | px | |

### Les variantes (multiplicateurs Q8 sur la ligne de base ; 256 = ×1,00)

**Fantassin**

| Variante | Nom | Effet |
|---|---|---|
| 0 | standard | tout ×256 |
| 1 | agressif | `COOLDOWN` ×169 (→ 30), `RAFALE` +1 (→ 4), `V_AVANT` ×320 (→ 175) |
| 2 | timide | `PORTEE_MIN` 88, `V_ARRIERE` ×307 (→ 270), `COOLDOWN` ×333 (→ 58) |
| 3 | sentinelle | `V_AVANT` 0 — ne quitte jamais son poste, `COOLDOWN` ×294 (→ 52) |

**Guetteur**

| Variante | Nom | Effet |
|---|---|---|
| 0 | standard | tout ×256 |
| 1 | doublé | `RAFALE` 2 |
| 2 | lent | `TELEGRAPHE` 36, `RECUP` 48 — la version « tutoriel » |
| 3 | tourelle | `PV` 60, `RAFALE` 2 — remplace l'archétype #7 pour zéro nœud |

### Les difficultés (multiplicateurs Q8, indexées 0..7)

Le prototype n'utilise que **la difficulté 3**. La table existe quand même : le
rapport 03 est formel, disperser les constantes de temps rend l'équilibrage
impossible (§1.3, piège 5).

| Difficulté | 0 | 1 | 2 | **3** | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| `MULT_COOLDOWN` | 366 | 329 | 293 | **256** | 230 | 210 | 193 | 179 |
| `MULT_V_TIR` | 205 | 218 | 236 | **256** | 269 | 282 | 294 | 307 |
| `MULT_TELEGRAPHE` | 307 | 294 | 275 | **256** | 243 | 230 | 220 | 210 |

Correspondance avec le rapport 05 §E : difficulté 1 ≈ Décontracté (cadence
×0,7 → cooldown ×1,29), difficulté 3 = Normal, difficulté 5 ≈ Vétéran
(cadence ×1,3, projectiles ×1,10).

> **Plancher dur, non négociable et testé :**
> ```ts
> export const PLANCHER_TELEGRAPHE = 20; // images
> telegraphe = Math.max(PLANCHER_TELEGRAPHE, (base * MULT_TELEGRAPHE[d]) >> 8);
> ```
> À la difficulté 7, le fantassin donnerait 24×210/256 = 19 images : **le clamp
> le ramène à 20**. Aucune difficulté ne descend sous le plancher de réaction
> humaine.

### Remplissage de la table, au chargement du module

```ts
// 15 paramètres × 8 difficultés × 4 variantes = 480 entiers 16 bits = 960 octets par archétype.
export const NB_PARAMS = 15;
export const indexParam = (difficulte: number, variante: number, param: number): number =>
  ((difficulte * 4 + variante) * NB_PARAMS) + param;
```

Rempli une fois, à l'import, à partir de la ligne de base + les deux tables de
multiplicateurs. Le calcul est en entiers (`(base * mult) >> 8`), donc
reproductible : ce n'est pas une donnée d'exécution, c'est une constante.

### Les boîtes

| Ennemi | État | Corps (collision monde) | Hurtbox (encaisse) | Hitbox (blesse) |
|---|---|---|---|---|
| fantassin | tous sauf MORT | 12 × 26 | 14 × 26 | 12 × 22 |
| fantassin | MORT | 12 × 26 | — (nulle) | — |
| guetteur | TAPI | 12 × 12 | **14 × 12** | — |
| guetteur | VISEE, TIR, RECUP | 12 × 22 | **14 × 22** | — |
| guetteur | MORT | 12 × 22 | — | — |

Ancrage aux pieds : `dy = -h`. Les trois rectangles sont distincts (rapport 03,
piège 6).

> **La hurtbox du guetteur double de hauteur pendant le télégraphe.** Ce n'est
> pas un détail : tapi, il est deux fois plus dur à toucher ; il ne devient une
> vraie cible que lorsqu'il annonce son tir. Le joueur qui lit le télégraphe est
> donc **récompensé**, et pas seulement averti. C'est la boucle qui justifie ses
> 5 nœuds.

### Les huit directions de tir

Index de la table de directions partagée avec le domaine 02 (0 = droite, sens
horaire vers le bas) :

| Index | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| Direction | → | ↗ | ↑ | ↖ | ← | ↙ | ↓ | ↘ |

- **Fantassin : 0 ou 4 uniquement.** Il ne tire jamais en diagonale. C'est
  exactement ce qui rend le saut par-dessus les tirs une réponse valable.
- **Guetteur : 5 ou 7 uniquement.** Diagonale descendante. C'est exactement ce
  qui rend son perchoir dangereux au sol et son pied sûr.

> **Règle de loyauté, testée : la direction est figée à la PREMIÈRE image du
> télégraphe et n'est jamais recalculée.** Un ennemi qui réviserait sa visée
> pendant l'anticipation rendrait le télégraphe inutile — le joueur ne pourrait
> plus rien décider avec l'information donnée.

---

## L'algorithme

### Ordre dans le pas de simulation (`step(entrees)`)

Le domaine 01 appelle, dans cet ordre exact :

1. `avancerJoueurs()` — domaine 01.
2. `avancerCamera()` — domaine 01. La caméra ne recule jamais.
3. **`avancerPartition(lecteur, partition, camera.xPx(), numeroImage)`** — mon
   curseur consomme les mesures, crée les entités, alimente la file des délais,
   arme les verrous.
4. **`avancerEnnemis(monde, numeroImage)`** — le parcours du pool.
5. `avancerProjectiles()` puis `resoudreCollisions()` — domaine 02. C'est là que
   le drapeau `TOUCHE_CETTE_IMAGE` est posé.

Conséquence assumée : mes ennemis lisent les dégâts **de l'image précédente**.
Une image de latence sur la mort, invisible, et cela évite tout ordre de
dépendance circulaire entre 02 et 05.

### `avancerPartition` — le curseur monotone

```
tant que curseur < mesures.length et mesures[curseur].camX <= camXPx :
    m = mesures[curseur]
    si m.verrou :   verrouActif = curseur ; vagueCourante = -1 ; minuteurGrace = 0
                    camera.verrouiller(m.verrou.camera)
    sinon si m.entrees : pour chaque entrée, dans l'ordre du tableau :
                    si delai > 0 → empiler (numeroImage + delai) dans `differees`
                    sinon        → creerEnnemi(entree, camXPx)
    si m.reprise : poserReprise(camXPx)
    curseur += 1                       ← une mesure déclenchée ne l'est jamais deux fois

dépiler `differees` dont imageCible == numeroImage, dans l'ordre d'empilement

si verrouActif >= 0 : avancerVerrou()
```

Coût par image : **une comparaison** tant qu'aucune mesure n'est due. Le curseur
est monotone, donc le rejeu est bit-identique.

`creerEnnemi(entree, camXPx)` — la résolution des positions :

```
si typeof x === 'number'          → xMonde = x
sinon si x commence par '+'       → xMonde = camXPx + LARGEUR_VUE + n     (LARGEUR_VUE = 320)
sinon (commence par '-')          → xMonde = camXPx - n
yMonde = (y === 'sol' || absent) ? ySolSous(xMonde) : y
orientation = face ?? (xMonde > xJoueurLePlusProche ? gauche : droite)
memo.poste = poste ?? xMonde
```

`camXPx` vaut exactement `mesures[curseur].camX` à l'image du déclenchement,
donc **tout X relatif se résout en un X monde connu statiquement** : le
validateur peut vérifier le sol, les blocs et les trous hors exécution.

### `avancerVerrou` — les vagues

```
si vagueCourante == -1 :  vagueCourante = 0 ; lancerVague(0)
sinon si minuteurGrace > 0 : minuteurGrace -= 1
sinon :
    vivantsDeLaVague = compter les ennemis nés de la vague courante et encore vivants
    si idMaitre >= 0 et le maître est mort  → libérer
    sinon si vivantsDeLaVague == 0 :
        si vagueCourante + 1 < vagues.length :
            vagueCourante += 1 ; minuteurGrace = vagues[vagueCourante].grace ?? 0
            lancerVague(vagueCourante)
        sinon → libérer
libérer : camera.liberer(reouverture ?? 30) ; verrouActif = -1
```

Purge : un ennemi qui sort par le bord gauche au-delà de `cam.x - PURGE` est
détruit **et décompté de la vague** (rapport 05, piège 5 — sinon le verrou ne se
rouvre jamais).

### `avancerEnnemis` — le parcours

```
pour id de 0 à TAILLE_POOL-1, si vivant et archetype ∈ {FANTASSIN, GUETTEUR} :
    1. queue commune AMONT :
         si drapeaux & TOUCHE_CETTE_IMAGE et etat != MORT :
             pv -= degatsRecus ; si pv <= 0 → entrerEtat(MORT)
         si sortiDuCadre(id, margePurge) → libérer l'entrée du pool ; continuer
    2. tick60(id)          ← physique, minuteurs, transitions PILOTÉES PAR LE TEMPS
    3. si doitPenser(id, numeroImage) → penser(id)   ← décisions, 10 Hz
```

### Le partage 60 Hz / 10 Hz — la règle

| À 60 Hz (`tick60`) | À 10 Hz (`penser`) |
|---|---|
| Déplacement, gravité, appel à `deplacerEtCollisionner` | Choisir la cible parmi le tableau de joueurs |
| Décrément de `minuteur` | Décider d'engager : `MARCHE → VISEE` |
| `VISEE → RAFALE` quand le minuteur atteint 0 | Décider du sens de marche |
| Cadence intra-rafale, émission des projectiles | `REPLI → MARCHE` quand le cooldown est fini |
| `RAFALE → REPLI`, `REPLI → …`, `MORT →` libération | `TAPI → VISEE`, `RECUPERATION → VISEE`/`TAPI` |
| Interpolation de la pose du pantin | `ENTREE → MARCHE` quand le poste est atteint |

> **Aucune durée de télégraphe ne dépend de la cadence de pensée.** Le passage
> `VISEE → RAFALE` est un minuteur à 60 Hz. La pensée à 10 Hz ne peut
> qu'**ajouter** jusqu'à 5 images de latence avant le début du télégraphe —
> jamais le raccourcir. C'est la seule façon de garantir le plancher de 20
> images quoi qu'il arrive.

### La machine du fantassin

```
ENTREE
  tick60 : marche vers memo.poste à V_AVANT. Ne tire pas. Ne subit pas de purge
           tant que |x - camGauche| < 40 (il vient de naître au bord).
  penser : si |x - poste| <= 8 px          → MARCHE
           si distanceX(joueur) < PORTEE_MAX et bandeY ok → MARCHE (il est déjà engagé)

MARCHE
  tick60 : marche à V_AVANT dans le sens choisi par la dernière pensée.
           minuteur = cooldown restant, décrémenté.
  penser : cible = joueurLePlusProche(id)
           orientation = signe(cible.x - x)                     ← il se retourne ici, et nulle part ailleurs
           d = distanceX(id, cible) ; dy = |y - cible.y|
           si dy > BANDE_Y            → sens = vers la cible ; rester MARCHE
           si d > PORTEE_MAX          → sens = vers la cible
           sinon si d < PORTEE_MIN    → sens = à l'opposé ; si prng.borne(4) == 0 → REPLI
           sinon si minuteur == 0     → VISEE
           sinon                        sens = 0 (il tient sa position)

VISEE                                  ← LE TÉLÉGRAPHE, 24 images
  entrée  : minuteur = TELEGRAPHE
            memo.direction = (orientation == droite) ? 0 : 4     ← FIGÉE ICI
            vitesse = 0
  tick60  : pose = interpoler(POSE_MARCHE, POSE_EPAULE, min(1, imageDansEtat/8))
            minuteur -= 1 ; si 0 → RAFALE
  penser  : rien. On ne renonce pas à un télégraphe commencé.

RAFALE
  entrée  : compteur = RAFALE ; minuteur = 0
  tick60  : si minuteur == 0 :
                tirerProjectile(id, canon(), memo.direction, V_TIR, DEG_TIR)
                compteur -= 1 ; minuteur = CADENCE
                si compteur == 0 → REPLI
            sinon minuteur -= 1
  penser  : rien.

REPLI
  entrée  : minuteur = RECUP
  tick60  : les 12 premières images, recule à V_ARRIERE ; ensuite immobile.
            pose = interpoler(POSE_EPAULE, POSE_MARCHE, imageDansEtat/RECUP)
            minuteur -= 1
  penser  : si minuteur == 0 → MARCHE, minuteur = COOLDOWN

MORT
  entrée  : hurtbox nulle, hitbox nulle, vitesse.x = ±80 selon coteImpact(id), vy = -300
  tick60  : chute libre, minuteur -= 1 ; si 0 → libérer l'entrée du pool
```

Un seul tirage aléatoire dans toute la machine (`prng.borne(4)` sur le repli à
courte portée), et il passe par le PRNG à graine : l'ennemi est varié **et**
rejouable.

### La machine du guetteur

Aucun tirage aléatoire. Le guetteur est une horloge : le joueur doit pouvoir
l'apprendre.

```
TAPI
  entrée  : minuteur = SURGISSEMENT (12) — il finit de se mettre en place
  tick60  : immobile. hurtbox = celle de TAPI (12 px de haut).
            les 12 premières images, pose interpolée « enfoui → accroupi ».
  penser  : si distanceX(joueurLePlusProche) <= PORTEE_EVEIL → VISEE

VISEE                                  ← LE TÉLÉGRAPHE, 30 images
  entrée  : minuteur = TELEGRAPHE
            memo.direction = (cible.x > x) ? 7 : 5              ← FIGÉE ICI
            hurtbox = celle de la posture debout (22 px)        ← il devient une vraie cible
  tick60  : pose = interpoler(POSE_TAPI, POSE_BRAS_TENDU, min(1, imageDansEtat/12))
            minuteur -= 1 ; si 0 → TIR
  penser  : rien.

TIR
  entrée  : compteur = RAFALE ; minuteur = 0
  tick60  : identique au fantassin, direction memo.direction, V_TIR = 640
            compteur == 0 → RECUPERATION

RECUPERATION
  entrée  : minuteur = RECUP (36)
  tick60  : minuteur -= 1 ; pose revient vers POSE_BRAS_TENDU → POSE_DEBOUT
  penser  : si minuteur > 0 → rien
            si distanceX(cible) <= PORTEE_EVEIL → VISEE (minuteur = COOLDOWN d'abord)
            sinon                               → TAPI

MORT
  tick60  : il tombe de son perchoir : vx = ±64, gravité, minuteur = 22 → libération
```

---

## La partition du couloir — `couloir-01.json`, en entier

### Le plan chiffré

Vitesse de marche du joueur : 120 px/s. Vitesse effective de progression de la
caméra : ~70 px/s en combat, ~120 px/s à vide, ~90 px/s en repli.

| Zone | camX | Contenu | Archétypes | Ennemis | Durée |
|---|---|---|---|---|---|
| A | 0 → 900 | Exposition. **Fantassin seul**, isolé puis par paire | 1 | 4 | 13 s |
| B | 900 → 1700 | Le **guetteur seul** (leçon de la diagonale), puis l'arrivée par derrière | 2 | 4 | 11 s |
| C | 1700 | **Verrou 1** — court, 2 vagues, maître = le guetteur sur la caisse | 2 | 3 | 15 s |
| D | 2020 → 2900 | **RESPIRATION** — 880 px, zéro ennemi, un trou à sauter, une reprise | 0 | 0 | 9 s |
| E | 2900 → 4000 | Montée : guetteur perché haut, fantassins en pince | 2 | 3 | 16 s |
| F | 4000 | **Verrou 2** — 3 vagues, deux perchoirs, maître = guetteur variante 3 | 2 | 6 | 26 s |
| G | 4320 → 5120 | Queue : un fantassin par derrière, le dernier guetteur, sortie | 2 | 2 | 11 s |

**Total : 101 s, 22 ennemis (16 fantassins, 6 guetteurs), 2 verrous, une
respiration de 9 s au milieu exact du parcours.** Largeur du couloir : 5 440 px
(17 écrans), caméra de 0 à 5 120.

Densité : jamais plus de **4 ennemis vivants** hors verrou, **5** en verrou —
soit un ennemi tué toutes les 2 à 3 s en phase d'action, la cible du rapport 03
§2.4. La règle « jamais plus de 2 archétypes simultanés » est structurellement
tenue puisqu'il n'y en a que deux ; elle se traduit ici en **règle de densité**
et en **passages mono-archétype** : la zone A n'a que des fantassins, la mesure
4 place un guetteur isolé de tout fantassin vivant.

### Le fichier

```json
{
  "id": "couloir-01",
  "largeurPx": 5440,
  "decor": "decor-01",
  "mesures": [
    { "camX": 120, "note": "A - le tout premier, isole, pour lire le telegraphe",
      "entrees": [ { "e": "fantassin", "x": "+40" } ] },

    { "camX": 420, "note": "A - sentinelle : elle ne vient pas a toi",
      "entrees": [ { "e": "fantassin", "x": "+40", "variante": 3 } ] },

    { "camX": 700, "note": "A - premiere paire, deux telegraphes decales",
      "entrees": [ { "e": "fantassin", "x": "+40" },
                   { "e": "fantassin", "x": "+96", "delai": 40 } ] },

    { "camX": 996, "note": "B - LE GUETTEUR, seul : lecon de la diagonale",
      "entrees": [ { "e": "guetteur", "x": 1356, "y": 100 } ] },

    { "camX": 1260, "note": "B - par derriere : se retourner, verrouiller la direction",
      "entrees": [ { "e": "fantassin", "x": "-40", "face": "droite" } ] },

    { "camX": 1480, "note": "B - paire, avec le trou dans le dos",
      "entrees": [ { "e": "fantassin", "x": "+40" },
                   { "e": "fantassin", "x": "+92", "delai": 30 } ] },

    { "camX": 1700, "note": "C - VERROU 1, court, 2 vagues",
      "verrou": {
        "camera": 1700,
        "vagues": [
          { "entrees": [ { "e": "fantassin", "x": "+30" },
                         { "e": "fantassin", "x": "-30", "face": "droite" } ] },
          { "grace": 45,
            "entrees": [ { "e": "guetteur", "x": 1926, "y": 112, "maitre": true } ] }
        ]
      } },

    { "camX": 2600, "note": "D - respiration : reprise, apres le trou" ,
      "reprise": true },

    { "camX": 2900, "note": "E - guetteur haut perche, sur le plateau",
      "entrees": [ { "e": "guetteur", "x": 3286, "y": 76 } ] },

    { "camX": 3120, "note": "E - pince : un devant, un derriere",
      "entrees": [ { "e": "fantassin", "x": "+40" },
                   { "e": "fantassin", "x": "-40", "face": "droite", "delai": 45 } ] },

    { "camX": 4000, "note": "F - VERROU 2, 3 vagues, deux perchoirs",
      "verrou": {
        "camera": 4000,
        "vagues": [
          { "entrees": [ { "e": "fantassin", "x": "+30" },
                         { "e": "fantassin", "x": "-30", "face": "droite" } ] },
          { "grace": 50,
            "entrees": [ { "e": "guetteur",  "x": 4006, "y": 52 },
                         { "e": "fantassin", "x": "+30", "variante": 1 } ] },
          { "grace": 50,
            "entrees": [ { "e": "guetteur",  "x": 4206, "y": 52,
                           "variante": 3, "maitre": true },
                         { "e": "fantassin", "x": "-30", "face": "droite" } ] }
        ]
      } },

    { "camX": 4620, "note": "G - un dernier dans le dos, pendant la descente",
      "entrees": [ { "e": "fantassin", "x": "-40", "face": "droite", "variante": 1 } ] },

    { "camX": 4700, "note": "G - dernier guetteur, sur la caisse finale",
      "entrees": [ { "e": "guetteur", "x": 5066, "y": 112 } ] },

    { "camX": 5000, "note": "fin du couloir", "fin": true }
  ]
}
```

### Vérification des X résolus (ce que le validateur recalcule)

| Mesure | Entrée | X résolu | Sol / bloc |
|---|---|---|---|
| 120 | `+40` | 480 | sol 148 |
| 420 | `+40` | 780 | sol 148 |
| 700 | `+40`, `+96` | 1060, 1116 | sol 148 |
| 996 | 1356 | 1356 | perchoir A, dessus 100 ✔ (bord droit 1316 → +40) |
| 1260 | `-40` | 1220 | sol 148 |
| 1480 | `+40`, `+92` | 1840, 1892 | sol 148 |
| 1700 v1 | `+30`, `-30` | 2050, 1670 | sol 148 |
| 1700 v2 | 1926 | 1926 | caisse, dessus 112 ✔ (dans le cadre → bloc obligatoire) |
| 2900 | 3286 | 3286 | perchoir B, dessus 76 ✔ (bord droit 3220 → +66) |
| 3120 | `+40`, `-40` | 3440, 3080 | sol 124 |
| 4000 v1 | `+30`, `-30` | 4350, 3970 | sol 100 |
| 4000 v2 | 4006, `+30` | 4006, 4350 | perchoir C dessus 52 ✔ / sol 100 |
| 4000 v3 | 4206, `-30` | 4206, 3970 | perchoir D dessus 52 ✔ / sol 100 |
| 4620 | `-40` | 4580 | sol 148 |
| 4700 | 5066 | 5066 | caisse finale, dessus 112 ✔ (bord droit 5020 → +46) |

Aucun X résolu ne tombe dans un trou (1560-1608 et 2820-2868).

---

## Le format du décor — `decor-01.json`, en entier

Sol en **segments plats uniquement**. Les pentes sont hors périmètre : un
changement d'altitude est un **ressaut vertical**, que le domaine 02 traite comme
un mur.

```json
{
  "id": "decor-01",
  "largeurPx": 5440,
  "hauteurPx": 180,

  "sol": [
    [0,    1560, 148],
    [1560, 1608,  -1],
    [1608, 2100, 148],
    [2100, 2820, 124],
    [2820, 2868,  -1],
    [2868, 3600, 124],
    [3600, 4500, 100],
    [4500, 4560, 124],
    [4560, 5440, 148]
  ],

  "blocs": [
    [1330, 100, 52, 48],
    [1900, 112, 60, 36],
    [3260,  76, 52, 48],
    [3980,  52, 52, 48],
    [4180,  52, 52, 48],
    [5040, 112, 60, 36]
  ],

  "deco": [
    ["poteau",   240, 148], ["poteau",  1020, 148], ["poteau",  1780, 148],
    ["barils",   860, 148], ["barils",  2260, 124], ["barils",  4820, 148],
    ["grillage", 1600, 148], ["grillage", 2860, 124],
    ["antenne",  3300,  76], ["antenne",  4000,  52],
    ["panneau",  2500, 124], ["panneau",  5200, 148]
  ]
}
```

**Poids mesurable** : 9 segments + 6 blocs + 12 tampons ≈ **900 octets bruts**,
et la partition ≈ **2,6 Ko**. Total **3,5 Ko bruts, ~1,2 Ko gzippés** — bien en
dessous du plafond de 8-20 Ko du rapport 05, parce que le décor est engendré par
code : les tampons sont des noms de primitives géométriques, pas des grilles de
tuiles. Un niveau trois fois plus long resterait sous 10 Ko.

**Recherche du sol** : `ySolSous(x)` fait une **recherche dichotomique** dans
`sol` (trié, contigu, couvrant `[0, largeurPx]`). 9 segments → 4 comparaisons.
C'est le §F règle 3 du rapport 05 : les 340 colonnes de tuiles se réduisent à 9
segments.

### Lecture des altitudes

| Sol | Ressaut | Ce que ça oblige |
|---|---|---|
| 148 → 124 à x=2100 | +24 px | un saut simple pendant la respiration |
| 124 → 100 à x=3600 | +24 px | un saut sous le feu du guetteur de la mesure 2900 |
| 100 → 124 → 148 à x=4500 | −48 px en deux marches | une chute, pas un saut |
| trous à 1560 et 2820 | 48 px | franchissables d'un saut standard |

Les perchoirs font tous **48 px** de haut : depuis le sol local, le canon du
joueur est à ~16 px sous sa tête, le centre du guetteur à ~11 px sous ses pieds,
soit un écart vertical de **~42 px**. La diagonale à 45° porte donc quand le
joueur se tient **à 42 px ± 16** du perchoir (la demi-largeur de la hurtbox plus
la demi-hauteur) : **une bande utile de 32 px de large**. C'est étroit, c'est
volontaire, et c'est la raison d'être du guetteur.

---

## Le validateur

`validerPartition(p, d)` est **pure**, ne lève jamais, renvoie un tableau
d'erreurs. Un tableau non vide fait échouer le CI (`couloir-01.test.ts`), jamais
le jeu.

| Règle | Vérification |
|---|---|
| V1 | `mesures` strictement triée par `camX` croissant |
| V2 | `camX ∈ [0, largeurPx - 320]` |
| V3 | chaque `e` existe dans le catalogue ; `variante ∈ 0..3` |
| V4 | `x` est un entier, ou `"+n"` / `"-n"` avec `n ∈ [24, 240]` |
| V5 | X résolu `∈ [0, largeurPx]` |
| V6 | `y = "sol"` ⇒ le segment sous le X résolu n'est pas un trou (`-1`) |
| V7 | `y` numérique ⇒ il existe un bloc de dessus `= y` dont `[x, x+l]` contient le X résolu à ±8 px |
| V8 | X résolu `∈ [camX, camX+320]` (donc visible à l'écran) ⇒ V7 obligatoire. **Un ennemi ne surgit jamais au milieu de nulle part** (rapport 03, piège 9) |
| V9 | `delai ∈ [0, 120]` images |
| V10 | `poste ∈ [camX - 40, camX + 360]` |
| V11 | verrou : `verrou.camera === mesure.camX` ; 1 à 4 vagues ; 1 à 3 entrées par vague ; `grace ∈ [0, 120]` ; **exactement une** entrée `maitre` dans tout le verrou ; aucun `maitre` hors verrou |
| V12 | densité : deux mesures dont les `camX` diffèrent de moins de 200 px ne cumulent pas plus de **4** entrées |
| V13 | pas plus de **2 archétypes distincts** dans une mesure ou une vague |
| V14 | exactement une mesure porte `fin: true`, et c'est la dernière |
| V15 | les mesures `reprise` sont hors de tout verrou |
| V16 | `note` ≤ 60 caractères, ASCII imprimable |
| V17 | décor : `sol` trié, contigu, couvre `[0, largeurPx]` ; `y ∈ [0, 180]` ou `-1` |
| V18 | décor : aucun bloc ne chevauche un trou ; le dessus d'un bloc est ≥ 24 px au-dessus du sol local (sinon ce n'est pas un perchoir, c'est un décor) |

`validerPartition(couloir01, decor01)` doit renvoyer `[]`. C'est un test.

---

## L'outillage de débogage

Le rapport 03 §2.3 chiffre le retour à ×5 pour un jour investi. Voici le
**minimum vital** — rien de plus, et rien de moins.

| Outil | Touche | Où | Ce que ça fait exactement |
|---|---|---|---|
| **Saut à une position** | `←` `→` en pause, `Maj+←/→` | `debug/outils.ts` | `sautA(xPx)` : téléporte joueur et caméra, **fait avancer le curseur sans créer d'ennemi**, rejoue les `reprise` traversées, libère tout ennemi vivant, vide la file des délais et tout verrou actif. `sautAMesure(i)` = `sautA(mesures[i].camX)`. Sans le « sans créer », un saut de 4 000 px fait apparaître 22 ennemis d'un coup. |
| **Affichage des boîtes** | `F1` | `debug/inspection.ts` | Trois rectangles par entité en trois couleurs (corps blanc, hurtbox vert, hitbox rouge), plus : les deux bords de caméra, une ligne verticale + l'index à chaque `camX` des **3 prochaines mesures**, les bornes du verrou actif, le compteur d'entités vivantes, et le **nom d'état** de chaque ennemi (`NOMS_ETATS[archetype][etat]`) avec son minuteur. |
| **Pas-à-pas** | `F8` pause / `F9` un pas | `client/raccourcis.ts` | `F9` appelle `step()` exactement une fois. Indispensable pour compter les images d'un télégraphe à la main. |
| **Ralenti ×0,25** | `F10` | `client/raccourcis.ts` | Le client appelle `step()` une image sur quatre. **L'engine n'est pas touché** — pas de `dt`, donc le déterminisme est intact et un rejeu enregistré au ralenti se rejoue à vitesse normale. |
| **Rechargement à chaud** | automatique | `client/rechargement.ts` | `import.meta.hot.accept('couloir-01.json')` → `remplacerPartition()` : valide ; si erreur, **garde l'ancienne partition** et affiche les erreurs ; si OK, recalcule `curseur` = index de la première mesure dont `camX > camera.xPx()` (recherche dichotomique), vide la file des délais, et libère la caméra si le verrou actif a disparu. Les ennemis vivants survivent. |
| Bonus 3 lignes | `F2` | `debug/outils.ts` | `tuerTout()` — nécessaire pour sortir d'un verrou dont une vague ne se vide pas. |

Tout ce qui touche à la simulation (`sautA`, `tuerTout`, `remplacerPartition`,
`inspection`) est **dans `engine`, pur, testable, sans DOM**. Le client ne fait
que lier des touches et convertir des `DrawCommand` en Pixi.

---

## Les tests

Tous dans `engine`, sans navigateur.

### `pensee.test.ts`

| Cas | Attendu |
|---|---|
| `dephasage` sur 0..11 | `3,2,1,0,5,4,3,2,1,0,5,4` — bijection sur chaque bloc de 6 |
| 4 entités d'identifiants 12,13,14,15 sur 60 images | chacune pense exactement 10 fois, et **jamais deux à la même image** |
| 128 entités sur 600 images | exactement 12 800 pensées, réparties 2 133 ± 1 par phase |
| `doitPenser` ne lit aucun état mutable | mêmes résultats après un `snapshot`/`restore` |

### `fantassin.test.ts`

| Cas | Attendu |
|---|---|
| Joueur à 300 px, fantassin variante 0 | reste en `MARCHE`, avance de 140 Q24.8 par image |
| Joueur à 100 px, cooldown à 0 | passe en `VISEE` à la première pensée, soit ≤ 6 images |
| Depuis l'entrée en `VISEE` | **aucun projectile pendant 24 images** ; le 1er projectile est émis à l'image 24 exactement |
| Le joueur passe derrière pendant la `VISEE` | `memo.direction` **inchangée** ; le tir part du mauvais côté. C'est voulu |
| Rafale complète | 3 projectiles aux images 24, 34, 44 ; passage en `REPLI` à 44 |
| `REPLI` | recule de 220 Q24.8 pendant 12 images, immobile pendant 16, retour en `MARCHE` à 28 |
| Cycle complet | période = 24 + 30 + 28 + 45 = **127 images** (2,1 s) entre deux débuts de rafale |
| Joueur à 40 px (< `PORTEE_MIN`) | s'éloigne ; avec `prng` gréé à 0, passe en `REPLI` |
| 10 PV encaissés | `MORT` à l'image suivante, hurtbox nulle, libération 18 images après |
| Variante 3 (sentinelle) | `V_AVANT = 0`, ne bouge jamais de son poste, tire quand même |
| Difficulté 7 | `TELEGRAPHE = 20`, jamais 19 — **le clamp du plancher** |
| Sorti à `cam.x - 113` | l'entrée du pool est libérée dans la même image |

### `guetteur.test.ts`

| Cas | Attendu |
|---|---|
| Joueur à 200 px | reste `TAPI`, hurtbox 14×12 |
| Joueur à 170 px | passe en `VISEE` en ≤ 6 images ; hurtbox devient 14×22 **à l'image du changement d'état** |
| `VISEE` | 30 images sans projectile ; tir à l'image 30 |
| Joueur à droite / à gauche | `memo.direction` = 7 / 5, jamais 0, 2, 4 ni 6 |
| Deux exécutions, même graine, joueur identique | suites d'états **bit-identiques** (le guetteur ne tire jamais au hasard) |
| Variante 3 | 60 PV, 2 coups espacés de 12 images |
| Joueur qui s'éloigne pendant `RECUPERATION` | retour en `TAPI`, pas en `VISEE` |

### `partition.test.ts`

| Cas | Attendu |
|---|---|
| Caméra de 0 à 5 120 par pas de 1 px | chaque mesure déclenchée **exactement une fois** ; 22 ennemis créés au total |
| Caméra qui saute de 0 à 2 000 en une image | les mesures 120, 420, 700, 996, 1260, 1480 et le verrou 1700 sont toutes consommées dans l'ordre, sur la même image |
| `"+40"` à `camX = 700` | X monde = 1060 |
| `"-40"` à `camX = 1260` | X monde = 1220 |
| `delai: 40` | l'entité naît exactement 40 images après le déclenchement |
| Verrou 1 : maître tué avant la fin de sa vague | caméra libérée, `verrouActif = -1`, les autres ennemis restent vivants |
| Verrou 2 : ennemi de vague 1 sorti par la gauche | il est purgé **et** décompté ; la vague 2 démarre |
| `grace: 45` | 45 images sans aucune création entre la fin d'une vague et la suivante |
| Deux exécutions, même suite d'entrées | mêmes identifiants d'entités, mêmes états image par image |

### `couloir-01.test.ts` — les tests qui gardent le niveau

| Cas | Attendu |
|---|---|
| `validerPartition(couloir01, decor01)` | `[]` |
| Comptage | 22 entrées, 16 `fantassin`, 6 `guetteur`, 2 verrous, 1 `reprise`, 1 `fin` |
| Respiration | aucune entrée avec `camX ∈ [2020, 2899]` |
| Densité | aucune fenêtre glissante de 200 px de caméra ne cumule plus de 4 entrées |
| Sol | les 22 X résolus tombent tous sur un segment de sol valide ou sur un bloc |
| Durée | rejeu scripté « avance tout droit, tire en continu » → fin atteinte entre **5 400 et 7 200 images** (90 à 120 s) |

Ce dernier test est le seul qui coûte quelque chose à écrire (un pilote
automatique de 30 lignes), et c'est celui qui empêche le couloir de gonfler
silencieusement à 3 minutes.

---

## Ce qui est hors périmètre du prototype

| Écarté | Où ça se brancherait plus tard |
|---|---|
| **Le boss** | Une machine à phases + le parent/enfant. Le parent/enfant est le vrai prérequis, et il n'existe pas ici : je n'ai aucun ennemi multi-parties. Coût de rétrofit annoncé par le rapport 03 : 1 jour. |
| **Les archétypes 1, 4, 7, 8, 9, 10** | Chacun est un nouveau fichier `.ts` de 150-250 lignes + une ligne dans le catalogue + une ligne dans la table de paramètres. Rien d'autre à toucher : c'est l'intérêt de l'aiguillage par entier. |
| **Le parent/enfant** | À introduire avec le premier ennemi multi-parties (tourelle sur véhicule), pas avec le boss (piège 4 du rapport 03). Une colonne `parent: Int32Array` de plus, et une recopie de 5 champs par image. |
| **Les 8 paliers de difficulté exposés** | La table existe déjà, remplie. Il ne manque que le sélecteur d'interface et le passage de l'index à `parametres.ts`. Zéro ligne de logique. |
| **Les pentes** | Le format `sol` accepterait `[x0, x1, y0, y1]` ; c'est le domaine 02 qui paie, pas moi. |
| **Le parallaxe, les tampons de déco riches** | Le champ `deco` est déjà là et ignoré par la simulation. |
| **Tiled** | Le format `sol`/`blocs` est trivialement engendrable par un importeur de ~150 lignes. À ne faire que si un tilemap existe déjà (rapport 03 §2.3). |
| **Les bonus, prisonniers, munitions** | Un champ `ramassage` sur la mesure, résolu comme une apparition. ~15 lignes de lecteur. |
| **Le rejeu vérifié** | Rien à faire : le curseur est monotone, le déphasage est dérivé de l'identifiant, l'unique tirage passe par le PRNG à graine. Il faut seulement ajouter l'empreinte FNV-1a de `couloir-01.json` dans l'en-tête du rejeu (rapport 05 §F règle 5). |

---

## Ce dont je dépends

### Domaine 01 — l'ossature

```ts
// La boucle
step(entrees: Uint8Array): void;        // pas fixe 1/60, sans dt
readonly numeroImage: number;           // compteur d'images, entier, jamais remis à zéro en cours de partie

// La caméra, dans engine, en virgule fixe
interface Camera {
  readonly x: number;                   // Q24.8, bord GAUCHE
  xPx(): number;                        // x >> 8 — c'est CE nombre que compare mon curseur
  bordDroitPx(): number;                // xPx() + 320
  verrouiller(xPx: number): void;       // fige la caméra ET pose les murs invisibles
  liberer(dureeImages: number): void;   // rouvre les bornes en N images
}
export const LARGEUR_VUE = 320;         // décision du brief : 320×180
export const HAUTEUR_VUE = 180;

// Le hasard
interface Prng { suivant(): number;            // 0..65535
                 borne(max: number): number; } // (suivant() * max) >> 16, sans modulo biaisé

// La virgule fixe
export const Q = 8;
export function mulQ(a: number, b: number): number;   // (a * b) >> 8

// La table de directions — 8 entrées, PAS de sin/cos
export const DIRECTIONS: Int32Array;    // [dx0,dy0, dx1,dy1, …] en Q24.8, normées
```

**Ce que je demande explicitement à 01 :**

1. `camera.xPx()` doit être **monotone croissant** hors verrou. Mon curseur en
   dépend ; si la caméra recule d'un pixel, une mesure peut être manquée ou
   redéclenchée. Le rapport 05 §A tranche déjà : elle ne recule jamais.
2. `verrouiller()` doit être **idempotent** et poser les murs invisibles pour
   les joueurs dans la même image. Sinon un joueur sort de l'arène pendant la
   grâce de la vague 1.
3. Les constantes de caméra du rapport 05 sont données pour 384×216 ; à 320×180
   elles deviennent : **zone morte 80 px**, ancres à **112 px (35 %)** et
   **192 px (60 %)**, hystérésis 15 images, fenêtre verticale 108 px, lissage
   `>>3` horizontal / `>>2` vertical. Je n'en ai besoin d'aucune, mais si elles
   changent, la largeur de mes bandes de tir (`PORTEE_MAX = 168`) est à revoir.

### Domaine 02 — entités et collisions

```ts
// Le pool, à taille fixe, préalloué. 128 entrées (rapport 03, piège 2).
export const TAILLE_POOL = 128;
creerEntite(): number;                 // renvoie l'identifiant, -1 si le pool est plein
libererEntite(id: number): void;
estVivant(id: number): boolean;

// Cinq colonnes Int32Array RÉSERVÉES au domaine 05 : archetype, etat, minuteur, compteur, memo.
// Personne d'autre ne les écrit.

// Position et mouvement, Q24.8
x: Int32Array; y: Int32Array; vx: Int32Array; vy: Int32Array; pv: Int32Array;
deplacerEtCollisionner(id: number): void;   // balayage sous-pixel contre `sol` et `blocs`
estAuSol(id: number): boolean;

// Les TROIS rectangles distincts, jamais fusionnés (rapport 03, piège 6)
poserCorps(id: number, b: Boite): void;
poserHurtbox(id: number, b: Boite): void;   // je la change au changement d'état du guetteur
poserHitbox(id: number, b: Boite): void;

// Dégâts
readonly TOUCHE_CETTE_IMAGE = 1 << 3;
drapeaux: Int32Array;
degatsRecus: Int32Array;
coteImpact(id: number): 0 | 1 | 2;     // 1 = touché par la gauche, 2 = par la droite.
                                       // Quatre instructions dans l'original, je m'en sers
                                       // pour la direction de la chute à la mort.

// Tir
tirerProjectile(idAuteur: number, xQ: number, yQ: number,
                indexDirection: number, vitesseQ: number, degats: number): number;

// Le monde
ySolSousPx(xPx: number): number;       // recherche dichotomique dans `sol`, -1 si trou
sortiDuCadre(id: number, margePx: number): boolean;

// Les joueurs sont un TABLEAU dès le départ
joueurs(): Int32Array;                 // identifiants des joueurs vivants
```

**Ce que je demande explicitement à 02 :**

1. **Cinq colonnes en propriété exclusive.** Si l'IA doit partager `minuteur`
   avec les projectiles, le premier bug de recyclage de pool coûtera une journée.
2. **La résolution des collisions tourne APRÈS `avancerEnnemis`**, dans la même
   image. Je lis `TOUCHE_CETTE_IMAGE` posé à l'image précédente : c'est assumé,
   mais il faut que ce soit stable.
3. **`ySolSousPx` renvoie `-1` sur un trou**, il ne devine pas. Mon validateur
   s'appuie dessus pour refuser un `y: "sol"` au-dessus du vide.
4. **`coteImpact` existe.** C'est quatre instructions et ça évite une deuxième
   passe de comparaison à la mort.
5. **Une seule catégorie de projectile ennemi**, à vitesse et direction figées
   à l'émission. Pas de projectile guidé dans le prototype.

### Domaine 04 — le pantin

```ts
export interface Pose { readonly angles: Int16Array; }   // angles en 1/256 de tour

/** Une pose par (archétype, état). C'est le contrat central. */
posePour(archetype: number, etat: number, imageDansEtat: number,
         orientation: 0 | 1): Pose;

/** Interpolation en virgule fixe, adoucissement par TABLE. Aucun pow, aucun sin. */
interpolerPose(a: Pose, b: Pose, tQ8: number): Pose;
```

**Ce que je demande explicitement à 04 :**

1. **Onze poses nommées**, une par état des deux machines :
   `FANTASSIN_MARCHE`, `FANTASSIN_EPAULE`, `FANTASSIN_TIR`, `FANTASSIN_REPLI`,
   `FANTASSIN_CHUTE`, `GUETTEUR_ENFOUI`, `GUETTEUR_TAPI`, `GUETTEUR_BRAS_TENDU`,
   `GUETTEUR_TIR`, `GUETTEUR_DEBOUT`, `GUETTEUR_CHUTE`.

2. **Le télégraphe est une pose, pas un effet.** Aucun flash, aucune aura,
   aucune icône. Le rapport 03 §3.4 exige un **changement de silhouette** :
   - **Fantassin, `FANTASSIN_EPAULE`** : torse pivoté de face vers le joueur,
     genou avant fléchi de ~15°, bras d'arme monté à l'horizontale, canon
     rentrant dans la silhouette. Écart de silhouette contre `FANTASSIN_MARCHE` :
     la hauteur du bras change de ~14 px, la largeur d'épaule de ~5 px. Ça se lit
     sur un pantin de 26 px de haut à mi-distance.
     **8 images de transition, puis 16 images de pose strictement immobile.**
     C'est l'immobilité qui se lit, pas le mouvement.
   - **Guetteur, `GUETTEUR_BRAS_TENDU`** : il passe de accroupi (12 px de haut,
     seul le casque dépasse du bloc) à debout (22 px), bras tendu vers le bas à
     45°. **La silhouette double de hauteur.** 12 images de montée, 18 images
     tenues.

3. **La pose est fonction de l'état et de l'image dans l'état, rien d'autre.**
   Pas de machine d'animation côté 04, pas de transitions implicites : je pilote,
   04 dessine. Sinon le télégraphe et l'état divergent, et le jeu ment au joueur.

4. Le **flash blanc à l'impact** est un tint, il est **hors** du système de
   poses et n'a jamais le droit de servir de télégraphe.

5. Le pantin du guetteur doit être lisible **assis derrière un bloc de 48 px de
   haut** : sa pose `GUETTEUR_TAPI` est dessinée en sachant que ses 10 px
   inférieurs sont masqués par le bloc.
