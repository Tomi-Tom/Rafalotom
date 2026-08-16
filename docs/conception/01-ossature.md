# Spécification : ossature, boucle, frontière `engine` / rendu

## Ce que ça fait, en cinq lignes

Le dépôt `Rafalotom` est un monorepo npm à deux paquets : `engine` (TypeScript
pur, zéro dépendance, zéro accès à un hôte) et `client` (Vite + React 19 +
PixiJS). Le client possède le temps réel — un accumulateur à pas fixe de 1/60,
borné à 5 pas, mis en pause quand l'onglet passe en arrière-plan. Le moteur
possède les règles : il expose `step(sim, entrees)` qui **mute** un unique
`Int32Array` pré-alloué, et `emettre(sim, liste)` qui remplit une liste plate de
commandes de dessin en pixels écran entiers. Le rendu ne connaît que cette liste,
le moteur ne connaît ni Pixi, ni `document`, ni `Math.random` — et trois scripts
`check:` le prouvent à chaque commit.

---

## Les fichiers

### Racine

```
Rafalotom/
  package.json              workspaces, scripts npm, npm-run-all
  package-lock.json
  tsconfig.base.json        copié de Yamstom, strict + noUncheckedIndexedAccess
  eslint.config.js          plat (ESLint 9), la règle des transcendantes ciblée sur engine
  vercel.json               statique, aucune fonction — le jeu est hors ligne
  .gitignore                node_modules, dist, .vercel
  README.md                 le désaveu d'affiliation (kit juridique, rg-11)
  CREDITS.md                vide de fait : zéro asset acheté (rg-09)
  scripts/
    check-purete.mjs        interdits dans engine + zéro dépendance npm
    check-nom.mjs           le nom du jeu n'apparaît qu'à un seul endroit
    bless-empreinte.ts      régénère la référence de somme de contrôle
```

Pas de `packages/server`, pas de `api/`, pas de `worker/`. Le prototype est
hors ligne : aucun de ces répertoires ne doit apparaître, même vide.

### `packages/engine`

```
packages/engine/
  package.json              @rafalotom/engine, "dependencies": {} — vérifié par check:purete
  tsconfig.json             extends ../../tsconfig.base.json, noEmit
  tsconfig.build.json       outDir dist, exclut *.test.ts
  src/
    index.ts                réexporte tout, dans l'ordre des dépendances
    nom.ts                  LA constante unique du nom (5 lignes)
    fixe.ts                 Q24.8 : SUB, ONE, fx, toPx, roundPx, fmul, fdiv, fsqrt, fclamp
    dir8.ts                 les 8 directions, la table de résolution du pavé
    alea.ts                 xorshift32 entier, état stocké DANS le buffer
    etat.ts                 disposition du buffer, creerSim, sauver, restaurer
    entree.ts               masque de bits, BITS, decoderEntree
    pas.ts                  step() — l'ordre d'appel des sous-systèmes
    dessin.ts               ListeDessin, COUCHE_*, emettre(), pousser()
    empreinte.ts            FNV-1a sur le buffer
    evenements.ts           file plate d'évènements sortants (audio, écran)
    camera.ts               (domaine caméra — je réserve l'emplacement)
    physique/               (domaine physique — units.ts remplacé par ../fixe.ts)
    perso/                  (domaine personnage)
    ennemis/                (domaine ennemis)
    armes/                  (domaine armes)
    niveau/                 (domaine niveaux)
    fixe.test.ts  dir8.test.ts  entree.test.ts  dessin.test.ts
    determinisme.test.ts    les 10 000 ticks
    empreinte-ref.json      la valeur de référence, versionnée
```

### `packages/client`

```
packages/client/
  package.json              @rafalotom/client
  tsconfig.json  vite.config.ts  index.html
  src/
    main.tsx                createRoot, StrictMode
    App.tsx                 écran courant : 'titre' | 'jeu' | 'pause' | 'mort'
    boucle.ts               planifier() pur + Boucle (rAF, visibilitychange)
    clavier.ts              event.code → masque de bits, held + pressés collants
    manette.ts              Gamepad API, croix + 4 boutons, OR dans le même masque
    rendu/
      peintre.ts            interface Peintre + implémentation Pixi (domaine rendu)
      atlas.ts              génération des textures au démarrage (domaine art)
      echelle.ts            facteur entier, bandes noires, image-rendering
      decor.ts              particules décoratives du client (hors simulation)
    audio/                  (domaine audio)
    ecrans/                 Titre.tsx, Pause.tsx, Mort.tsx — React, rendus rares
```

### Les scripts npm

`package.json` de la racine :

```json
{
  "name": "rafalotom",
  "private": true,
  "type": "module",
  "workspaces": ["packages/engine", "packages/client"],
  "scripts": {
    "dev": "npm run build -w @rafalotom/engine && npm-run-all --parallel dev:engine dev:client",
    "dev:engine": "npm run dev -w @rafalotom/engine",
    "dev:client": "npm run dev -w @rafalotom/client",
    "build": "npm run build -w @rafalotom/engine && npm run build -w @rafalotom/client",
    "typecheck": "npm run typecheck -w @rafalotom/engine && npm run typecheck -w @rafalotom/client",
    "lint": "eslint .",
    "test": "npm run test -w @rafalotom/engine",
    "check:purete": "node scripts/check-purete.mjs",
    "check:nom": "node scripts/check-nom.mjs",
    "check": "npm run typecheck && npm run lint && npm run check:purete && npm run check:nom && npm run test && npm run build"
  },
  "devDependencies": { "npm-run-all": "^4.1.5", "typescript": "^5.9.3", "eslint": "^9.0.0", "typescript-eslint": "^8.0.0" },
  "engines": { "node": ">=20" }
}
```

`packages/engine/package.json` : identique à celui de Yamstom, à trois détails
près — `"dependencies": {}` (présent et vide, pour que le check ait quelque chose
à lire), `"scripts": { "dev": "tsc -p tsconfig.build.json --watch", "build":
"tsc -p tsconfig.build.json", "test": "vitest run", "test:alloc": "node
--expose-gc ./node_modules/.bin/vitest run allocation", "typecheck": "tsc
--noEmit" }`.

`packages/client/package.json` : dépendances `@rafalotom/engine: "*"`,
`pixi.js: "^8.19.0"`, `react`/`react-dom` `^19`. **Rien d'autre.** Pas de
`@pixi/react` (rg-06 §7), pas de state manager, pas de moteur physique.

`vercel.json` :

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": null,
  "buildCommand": "npm run build",
  "outputDirectory": "packages/client/dist"
}
```

---

## Les types et signatures

### `nom.ts` — la constante unique

```ts
/**
 * Le nom du jeu, à un seul endroit.
 *
 * L'historique git est permanent : si le nom doit changer pour une raison
 * juridique, il ne doit y avoir qu'une ligne à toucher, et `check:nom` échoue
 * si une deuxième occurrence apparaît dans les sources.
 */
export const NOM_DU_JEU = 'Rafalotom';
```

### `fixe.ts` — Q24.8

```ts
/** Type nominal : le compilateur refuse de mélanger pixels et Q24.8. */
export type Fixe = number & { readonly __q248: unique symbol };

export const SUB = 8;
export const ONE = 1 << SUB;          // 256 unités = 1 px
export const DEMI = ONE >> 1;         // 128

/**
 * Construit une valeur Q24.8 depuis des pixels.
 * C'est le SEUL endroit du moteur où un littéral décimal est autorisé —
 * `check:purete` vérifie qu'aucun `1.5` ne traîne ailleurs.
 */
export const fx = (px: number): Fixe => ((px * ONE) | 0) as Fixe;

/** Pixels entiers, arrondi vers le bas y compris pour les négatifs. */
export const toPx = (q: Fixe): number => (q as number) >> SUB;

/** Pixels entiers, arrondi au plus proche. Ce que le rendu utilise. */
export const roundPx = (q: Fixe): number => ((q as number) + DEMI) >> SUB;

/**
 * Produit en Q24.8, calculé en float64.
 *
 * Le passage par float64 n'est pas un pis-aller : c'est ce qui rend le produit
 * EXACT. Le rapport 04 a mesuré le produit intermédiaire maximal à 3,3e10 en
 * Q24.8 contre 2,194e15 en Q16.16 — soit 5 ordres de grandeur de marge sous
 * 2⁵³ d'un côté, et un dépassement silencieux de l'autre (écart max mesuré :
 * 3,4e10 unités, du bruit pur). Décomposer en 16 bits avec `Math.imul` serait
 * plus lent (0,78 µs contre 0,49 µs pour 1000 multiplications) ET moins juste.
 *
 * Contrat : |a| < 2²⁶ et |b| < 2²⁶ (soit 262 144 px), donc |a·b| < 2⁵² < 2⁵³.
 * Le niveau du prototype fait 8 192 px de long : la marge est de 32×.
 */
export const fmul = (a: Fixe, b: Fixe): Fixe =>
  (Math.round(((a as number) * (b as number)) / ONE) | 0) as Fixe;

/**
 * Quotient en Q24.8. Rare, mais légitime : la division IEEE 754 est
 * exactement arrondie par spécification, donc reproductible.
 * `b === 0` lève — un quotient infini serait un bug silencieux.
 */
export const fdiv = (a: Fixe, b: Fixe): Fixe => {
  if ((b as number) === 0) throw new RangeError('fdiv : division par zéro');
  return (Math.round(((a as number) * ONE) / (b as number)) | 0) as Fixe;
};

/** Racine en Q24.8. Math.sqrt est exactement arrondi par spécification. */
export const fsqrt = (q: Fixe): Fixe =>
  (Math.round(Math.sqrt((q as number) * ONE)) | 0) as Fixe;

export const fabs = (q: Fixe): Fixe => (Math.abs(q as number) | 0) as Fixe;
export const fsign = (q: Fixe): -1 | 0 | 1 => Math.sign(q as number) as -1 | 0 | 1;
export const fclamp = (q: Fixe, bas: Fixe, haut: Fixe): Fixe =>
  (Math.min(Math.max(q as number, bas as number), haut as number) | 0) as Fixe;

/** Multiplication par une fraction entière, sans passer par Q24.8. */
export const fscale = (q: Fixe, num: number, den: number): Fixe =>
  (Math.round(((q as number) * num) / den) | 0) as Fixe;
```

Note sur `Math.round` : `Math.round(-0.5) === -0`, donc l'arrondi à la
demi-unité penche vers `+∞`. L'asymétrie vaut 1/512 de pixel, elle est
parfaitement déterministe, et `Math.round` est dans la liste des fonctions
autorisées par le rapport 04. On ne cherche pas mieux.

### `dir8.ts` — les huit directions

```ts
export type Dir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Ordre canonique, trigonométrique, écran (y vers le bas). */
export const DROITE = 0, HAUT_DROITE = 1, HAUT = 2, HAUT_GAUCHE = 3,
             GAUCHE = 4, BAS_GAUCHE = 5, BAS = 6, BAS_DROITE = 7;

/** Vecteurs unitaires en Q24.8. 181 = round(0.70710678 × 256). */
export const DIR8_X: readonly Fixe[] = [256, 181, 0, -181, -256, -181, 0, 181] as Fixe[];
export const DIR8_Y: readonly Fixe[] = [0, -181, -256, -181, 0, 181, 256, 181] as Fixe[];

/**
 * Résolution du pavé directionnel : index = HAUT | BAS<<1 | GAUCHE<<2 | DROITE<<3.
 * -1 signifie « conserve la visée précédente » — la visée n'est jamais neutre.
 * Deux touches opposées s'annulent, sans mémoire : c'est la seule règle SOCD
 * qui reste pure.
 */
export const VISEE_PAR_PAVE: readonly number[] = [
  /* 0000 */ -1, /* 0001 H */ 2, /* 0010 B */ 6, /* 0011 HB */ -1,
  /* 0100 G */ 4, /* 0101 GH */ 3, /* 0110 GB */ 5, /* 0111 GHB */ 4,
  /* 1000 D */ 0, /* 1001 DH */ 1, /* 1010 DB */ 7, /* 1011 DHB */ 0,
  /* 1100 GD */ -1, /* 1101 GDH */ 2, /* 1110 GDB */ 6, /* 1111 */ -1,
];
```

### `entree.ts` — un octet par image et par joueur

```ts
/** L'entrée d'un run-and-gun tient dans un octet (rg-01). */
export const BIT_HAUT    = 1 << 0;
export const BIT_BAS     = 1 << 1;
export const BIT_GAUCHE  = 1 << 2;
export const BIT_DROITE  = 1 << 3;
export const BIT_TIR     = 1 << 4;
export const BIT_SAUT    = 1 << 5;
export const BIT_GRENADE = 1 << 6;
export const BIT_VERROU  = 1 << 7;

/** Les bits à front montant, qui survivent une image s'ils ont été tapotés. */
export const BITS_COLLANTS = BIT_TIR | BIT_SAUT | BIT_GRENADE;

/** Les quatre bits de direction, isolés. */
export const MASQUE_PAVE = BIT_HAUT | BIT_BAS | BIT_GAUCHE | BIT_DROITE;

export interface EntreeDecodee {
  /** Sens de marche : -1, 0 ou +1. Toujours 0 si le verrou est tenu. */
  readonly marche: -1 | 0 | 1;
  /** Direction de visée, jamais neutre. */
  readonly visee: Dir8;
  readonly tir: boolean;
  readonly saut: boolean;
  readonly grenade: boolean;
  readonly verrou: boolean;
}

/**
 * Décode un octet d'entrée. Fonction pure, sans branchement coûteux : toute la
 * logique des huit directions est dans une table de 16 entrées.
 */
export function decoderEntree(octet: number, viseePrecedente: Dir8): EntreeDecodee;
```

### `etat.ts` — la disposition du buffer

```ts
/** Tout l'état simulé tient dans UN Int32Array. C'est ce qui rend le
 *  snapshot un `.set` et la somme de contrôle une seule passe. */
export const MOTS_GLOBAL = 32;
export const ACTEURS_MAX = 256;
export const CHAMPS_ACTEUR = 24;
export const PROJECTILES_MAX = 512;
export const CHAMPS_PROJECTILE = 12;

export const OFF_GLOBAL = 0;                                    // 0
export const OFF_ACTEURS = MOTS_GLOBAL;                         // 32
export const OFF_PROJECTILES = OFF_ACTEURS + CHAMPS_ACTEUR * ACTEURS_MAX;  // 6176
export const MOTS_TOTAL = OFF_PROJECTILES + CHAMPS_PROJECTILE * PROJECTILES_MAX; // 12320

/** Indices dans la zone globale. Les autres domaines réservent ici. */
export const G_TICK = 0;
export const G_ETAT_PARTIE = 1;
export const G_ALEA = 2;          // l'état du PRNG vit DANS le buffer, sinon le snapshot ment
export const G_CAM_X = 3;         // Q24.8
export const G_CAM_Y = 4;
// 5..7 réservés caméra, 8..15 réservés indices des joueurs, 16..31 libres

export const JOUEURS_MAX = 2;     // un tableau dès le départ, même si le prototype est solo

export interface Sim {
  /** L'état simulé, et rien d'autre. Tout ce qui est ici est checksummé. */
  readonly buf: Int32Array;
  /** Le niveau : constant pendant la partie, donc hors buffer et hors snapshot. */
  readonly tuiles: Uint8Array;
  readonly largeurTuiles: number;
  readonly hauteurTuiles: number;
  /** File d'évènements sortants, remise à zéro au début de chaque step. */
  readonly evenements: Int32Array;   // 2 mots par évènement : type, param
  nbEvenements: number;
  /** Visée précédente de chaque joueur — dans le buffer, pas ici. Ce champ
   *  n'existe pas : il est en G_… . Rien de mutable ne vit hors de `buf`. */
}

export function creerSim(tuiles: Uint8Array, l: number, h: number, graine: number): Sim;

/** Snapshot : un seul `.set`, mesuré à 0,21 µs pour 6 Ko (rg-08). */
export function sauver(sim: Sim, dest: Int32Array): void;   // dest.set(sim.buf)
export function restaurer(sim: Sim, src: Int32Array): void; // sim.buf.set(src)
export function creerSnapshot(): Int32Array;                // new Int32Array(MOTS_TOTAL)
```

**Règle non négociable : rien de mutable ne vit en dehors de `sim.buf`.** Pas
d'état dans une variable de module, pas de `Map`, pas de champ d'objet. Un
compteur oublié hors du buffer est un bug de rejeu qu'on ne trouve qu'au bout de
trois heures. `nbEvenements` est la seule exception, et elle est justifiée : la
file est repartie de zéro à chaque tick, elle ne porte aucune information d'une
image à l'autre, et elle est explicitement exclue du checksum.

### `pas.ts` — le contrat `step`

```ts
/**
 * Fait avancer la partie d'exactement une image.
 *
 * MUTATION EN PLACE, et volontairement. `step(state, inputs) → state`
 * obligerait à produire un nouvel état chaque image : soit en l'allouant
 * (mesuré 79,8 µs/tick contre 9,06 µs — 9× plus cher, plus 60 objets/s de
 * déchets qui déclenchent le GC), soit en le recopiant. Or la recopie n'est
 * bon marché que si elle est écrite d'une seule manière : `Int32Array.set`
 * coûte 0,21 µs, la copie champ par champ 0,86 µs, mais la boucle générique
 * `for (k of KEYS) b[k] = a[k]` coûte 62,5 µs — un facteur 70 pour le même
 * octet copié (rg-08). Une signature qui IMPOSE une copie à chaque image est
 * une signature qui invite à écrire la mauvaise copie.
 *
 * On inverse donc : `step` ne copie jamais, et la copie devient un appel
 * explicite (`sauver`) qu'on ne fait que si on en a besoin. Le prototype n'en
 * a pas besoin ; le rejeu et le rollback l'auront, gratuitement.
 *
 * Aucune allocation dans cette fonction ni dans ses appelées. Aucune lecture
 * de l'horloge. Aucun `Math.random`.
 *
 * @param entrees un octet par joueur, longueur JOUEURS_MAX, lu et non modifié
 */
export function step(sim: Sim, entrees: Uint8Array): void;
```

Ordre d'exécution à l'intérieur de `step` — il est stable et il fait partie du
contrat, parce que le changer change le checksum :

```ts
export function step(sim: Sim, entrees: Uint8Array): void {
  sim.nbEvenements = 0;
  sim.buf[G_TICK]++;
  // 1. entrées → intentions              (domaine personnage)
  // 2. joueurs : mouvement, tir, grenade (domaine personnage / armes)
  // 3. ennemis : machine à états entière (domaine ennemis)
  // 4. projectiles : intégration + DDA   (domaine armes)
  // 5. collisions et dégâts              (domaine physique)
  // 6. spawns et fin de couloir          (domaine niveaux)
  // 7. caméra                            (domaine caméra)
}
```

### `dessin.ts` — la frontière avec le rendu

```ts
/**
 * Une commande de dessin. Le moteur ne connaît ni Pixi, ni Sprite, ni Texture :
 * il connaît un index d'atlas et un index d'image, et des pixels écran ENTIERS.
 *
 * Les coordonnées sont déjà en espace écran : le moteur possède la caméra
 * (décision de la synthèse), il l'arrondit à l'entier une fois par image et la
 * soustrait lui-même. Le rendu ne fait aucune arithmétique de caméra, donc il
 * ne peut pas introduire le demi-pixel qui fait trembler toute la scène.
 *
 * Ce type n'est PAS la structure de transport — il documente un élément de la
 * ListeDessin, qui est un tableau de tableaux typés (voir plus bas). Il sert
 * aux tests, qui décodent une commande à la fois.
 */
export interface CommandeDessin {
  readonly couche: number;   // COUCHE_*, croissante : la liste est déjà triée
  readonly atlas: number;    // index d'atlas, ou ATLAS_AUCUN (255) = rectangle plein
  readonly image: number;    // index d'image dans l'atlas
  readonly x: number;        // px écran entiers, coin haut-gauche
  readonly y: number;
  readonly w: number;        // 0 = taille naturelle de l'image ; obligatoire si atlas = 255
  readonly h: number;
  readonly teinte: number;   // 0xRRGGBB, 0xFFFFFF = neutre
  readonly alpha: number;    // 0..255, 255 = opaque
  readonly drapeaux: number; // MIROIR_X | MIROIR_Y | ADDITIF
}

export const ATLAS_AUCUN = 255;
export const MIROIR_X = 1 << 0;
export const MIROIR_Y = 1 << 1;
export const ADDITIF  = 1 << 2;

/** Les couches, dans l'ordre de dessin. Les deux dernières sont additives. */
export const COUCHE_CIEL = 0;
export const COUCHE_PARALLAXE_LOIN = 1;
export const COUCHE_PARALLAXE_PRES = 2;
export const COUCHE_DECOR_ARRIERE = 3;
export const COUCHE_TUILES = 4;
export const COUCHE_ENNEMIS = 5;
export const COUCHE_JOUEURS = 6;
export const COUCHE_PROJECTILES = 7;
export const COUCHE_DECOR_AVANT = 8;
export const COUCHE_ADDITIF = 9;      // explosions, étincelles, lueurs de tir
export const COUCHE_FLASH = 10;       // flash blanc plein écran
export const COUCHE_HUD = 11;
export const COUCHE_DEBUG = 12;
export const COUCHES_TOTAL = 13;
/** Première couche que le client a le droit de remplir lui-même. */
export const COUCHE_CLIENT_MIN = COUCHE_ADDITIF;

export const COMMANDES_MAX = 1024;

/**
 * La liste plate. Structure de tableaux, pré-allouée une fois, jamais
 * réallouée : à 300 sprites et 60 Hz, un objet par sprite ferait 18 000
 * allocations par seconde, et un seul pic de GC de 3 ms se voit à l'œil.
 */
export interface ListeDessin {
  readonly couche: Uint8Array;      // COMMANDES_MAX
  readonly atlas: Uint8Array;
  readonly image: Uint16Array;
  readonly x: Int16Array;
  readonly y: Int16Array;
  readonly w: Int16Array;
  readonly h: Int16Array;
  readonly teinte: Uint32Array;
  readonly alpha: Uint8Array;
  readonly drapeaux: Uint8Array;
  /** Nombre de commandes valides. Les cases au-delà sont du rebut. */
  nb: number;
}

export function creerListeDessin(): ListeDessin;

/**
 * Empile une commande. Retourne false si la liste est pleine — le moteur
 * abandonne silencieusement le surplus plutôt que de grossir : à 1024
 * commandes pour un budget de 300, être plein est déjà un bug.
 */
export function pousser(
  liste: ListeDessin, couche: number, atlas: number, image: number,
  x: number, y: number, w: number, h: number,
  teinte: number, alpha: number, drapeaux: number,
): boolean;

/**
 * Remplit la liste depuis l'état. Remet `liste.nb` à 0 en entrée.
 * Ne modifie JAMAIS `sim` — un test le vérifie par somme de contrôle.
 * Émet couche par couche, dans l'ordre croissant : la liste sort triée, et le
 * rendu n'a jamais à trier.
 */
export function emettre(sim: Sim, liste: ListeDessin): void;
```

Trois propriétés de ce contrat, à ne pas casser :

1. **La liste sort triée par couche croissante.** Le rendu parcourt en ligne
   droite. Corollaire : les commandes additives (couches 9 et 10) sont
   contiguës et en fin de liste, donc le rendu fait **exactement deux
   changements de `blendMode` par image**, jamais un par sprite — le seul cas
   que le rapport 06 signale comme réellement catastrophique et non mesuré.
2. **Le client peut appendre**, mais uniquement à `couche >= COUCHE_CLIENT_MIN`.
   C'est ainsi que les particules décoratives (qui ne doivent pas entrer dans le
   checksum, donc pas dans `engine`) rejoignent le même chemin de dessin.
3. **Les coordonnées sont des pixels entiers.** Pas de Q24.8 dans la liste :
   l'arrondi a déjà eu lieu, dans le moteur, avec `roundPx`. C'est ce qui rend
   le rendu incapable de faire scintiller le pixel art.

L'interface que le domaine du rendu implémente :

```ts
export interface Peintre {
  /** Dessine la liste. Appelée une fois par image de rendu, même si 0 pas de
   *  simulation ont eu lieu (écran 144 Hz : on redessine le même état). */
  dessiner(liste: ListeDessin): void;
  /** Recalcule le facteur d'échelle entier et les bandes noires. */
  redimensionner(largeurCss: number, hauteurCss: number): void;
  detruire(): void;
}
```

### `boucle.ts` — l'accumulateur (client)

```ts
export const PAS_HZ = 60;
export const PAS_MS = 1000 / PAS_HZ;      // 16,6667
export const PAS_MAX_PAR_IMAGE = 5;

export interface Plan {
  /** Nombre de pas de simulation à exécuter cette image. 0 à 5. */
  readonly pas: number;
  /** Accumulateur restant, à reporter sur l'image suivante. */
  readonly reste: number;
  /** Vrai si la borne a mordu : du temps a été JETÉ, pas reporté. */
  readonly ecrete: boolean;
}

/**
 * Fonction pure, testable sans navigateur. C'est tout le cœur de la boucle.
 *
 * Quand la borne mord, on remet l'accumulateur à zéro au lieu de reporter le
 * retard : reporter construirait une dette permanente, et le personnage
 * traverserait le niveau pendant plusieurs secondes au retour d'un onglet.
 * Le temps perdu est perdu. C'est le comportement correct pour un jeu solo.
 */
export function planifier(accumulateur: number, dtMs: number): Plan;

export interface OptionsBoucle {
  readonly sim: Sim;
  readonly peintre: Peintre;
  readonly lireEntrees: (dest: Uint8Array) => void;
  readonly surPause: (enPause: boolean) => void;
}

export interface Boucle {
  demarrer(): void;
  /** Idempotent, et sûr même appelé entre l'appel à rAF et son exécution. */
  arreter(): void;
  mettreEnPause(v: boolean): void;
}

export function creerBoucle(o: OptionsBoucle): Boucle;
```

---

## Les constantes

| Constante | Valeur | Unité | D'où elle sort |
|---|---|---|---|
| `PAS_HZ` | 60 | Hz | Synthèse — pas fixe, `step` sans `dt` |
| `PAS_MS` | 16,6667 | ms | 1000/60 |
| `PAS_MAX_PAR_IMAGE` | **5** | pas | rg-06 §3 : un onglet non focalisé tombe à 30 Hz, un onglet caché suspend `rAF` |
| `LARGEUR` × `HAUTEUR` | 320 × 180 | px | rg-06 §5 : ×6 = 1920×1080 |
| `ECHELLE_MAX` | 6 | entier | 1920/320 |
| `SUB` | 8 | bits | Q24.8 |
| `ONE` | 256 | unités/px | 1 px = 256 |
| `DEMI` | 128 | unités | arrondi au plus proche |
| Résolution | 0,0039 px = 0,234 px/s | px | rg-04 §… : très en dessous du perceptible |
| Portée Q24.8 | ±8 388 608 | px | 2³¹/256 |
| Diagonale unitaire | **181** | Q24.8 | round(0,70710678 × 256) ; norme mesurée 255,97 |
| Domaine de `fmul` | \|a\|,\|b\| < 2²⁶ = 262 144 px | — | produit < 2⁵² < 2⁵³ ; le niveau fait 8 192 px |
| `JOUEURS_MAX` | 2 | joueurs | tableau dès le départ (coût ≈ 0 aujourd'hui, 3-5 j plus tard) |
| `ACTEURS_MAX` | 256 | entités | rg-04 : pools à taille fixe |
| `CHAMPS_ACTEUR` | 24 | mots int32 | rg-08 : 256 × 24 = 6 Ko |
| `PROJECTILES_MAX` | 512 | — | rg-04 |
| `CHAMPS_PROJECTILE` | 12 | mots int32 | — |
| `MOTS_GLOBAL` | 32 | mots int32 | tick, PRNG, caméra, indices joueurs |
| `MOTS_TOTAL` | **12 320** | mots = **49 280 o** | 32 + 6144 + 6144 |
| Coût snapshot | 0,21 µs (`.set`) | — | rg-08 (6 Ko ; ×8 ici ≈ 1,7 µs) |
| `COMMANDES_MAX` | 1024 | commandes | 3,4× le budget de 300 sprites (rg-06) |
| Poids `ListeDessin` | 18 432 o | octets | 18 o/commande × 1024 |
| `COUCHES_TOTAL` | 13 | couches | dont 2 additives, contiguës |
| Budget JS/image | ≤ 3 ms | ms | rg-06 §2 : sous 3 ms sur ce bureau ⇒ 60 Hz sur mobile milieu de gamme |
| dont simulation | ≤ 1,5 ms | ms | rg-06 ; mesuré à 9 µs pour 200 entités |
| dont soumission rendu | ≤ 0,5 ms | ms | rg-06 ; mesuré à 0,3 ms pour 300 sprites |
| Ticks du test de déterminisme | **10 000** | ticks | rg-01 décision 2 |
| Seuil du test d'allocation | < 2 Mo sur 10 000 ticks | octets | 10 000 ticks × 300 commandes allouées ferait des centaines de Mo |

Les huit bits d'entrée :

| Bit | Valeur | Nom | Collant |
|---|---|---|---|
| 0 | 0x01 | `BIT_HAUT` | non |
| 1 | 0x02 | `BIT_BAS` | non |
| 2 | 0x04 | `BIT_GAUCHE` | non |
| 3 | 0x08 | `BIT_DROITE` | non |
| 4 | 0x10 | `BIT_TIR` | **oui** |
| 5 | 0x20 | `BIT_SAUT` | **oui** |
| 6 | 0x40 | `BIT_GRENADE` | **oui** |
| 7 | 0x80 | `BIT_VERROU` | non |

Le mapping clavier (`event.code`, jamais `event.key` — la position physique de
la touche est indépendante de la disposition, `KeyW/A/S/D` reste le losange
ZQSD sur un clavier français) :

| Action | Jeu 1 (flèches, main droite) | Jeu 2 (WASD, main gauche) |
|---|---|---|
| Haut | `ArrowUp` | `KeyW` |
| Bas | `ArrowDown` | `KeyS` |
| Gauche | `ArrowLeft` | `KeyA` |
| Droite | `ArrowRight` | `KeyD` |
| Tir | `KeyX` | `KeyJ` |
| Saut | `KeyC` | `KeyK` |
| Grenade | `KeyV` | `KeyL` |
| Verrou | `ShiftLeft` | `ShiftRight` |

Aucune touche n'apparaît deux fois : les deux jeux peuvent être mélangés sans
conflit. Les touches d'action sont sur trois rangées de matrice différentes des
touches de direction, ce qui limite le *ghosting* sur clavier membrane — la
combinaison minimale d'un run-and-gun (gauche + haut + tir + saut) fait déjà
quatre touches simultanées (rg-01 §5).

Manette (`mapping === "standard"` seulement) : `buttons[12..15]` = croix
haut/bas/gauche/droite, `buttons[0]` = saut, `buttons[2]` = tir, `buttons[1]` =
grenade, `buttons[4]|buttons[6]` = verrou. Le stick analogique est **ignoré** :
il forcerait une zone morte et des frontières de secteurs, donc du flottant dans
le chemin d'entrée. Sondage une fois par image de rendu, juste avant la boucle
de pas — il n'existe aucun moyen d'échantillonner plus vite.

---

## L'algorithme

### La boucle, dans l'ordre où elle s'exécute

```
creerBoucle:
  vivant = true ; enPause = false ; acc = 0 ; dernierT = -1 ; raf = 0
  entrees = new Uint8Array(JOUEURS_MAX)      // alloué UNE fois

image(t):
  raf = requestAnimationFrame(image)
  si !vivant : retour                        // le drapeau couvre le démontage
                                             // survenu entre l'appel et l'exécution
                                             // (StrictMode de React 19 monte deux fois)
  si dernierT < 0 : dernierT = t ; peintre.dessiner(liste) ; retour
  si enPause : dernierT = t ; retour         // on ne dessine pas, on n'accumule pas

  dt = t - dernierT ; dernierT = t
  plan = planifier(acc, dt)
  acc = plan.reste

  manette.sonder()                           // une seule fois par image

  pour i de 0 à plan.pas - 1 :
      clavier.remplir(entrees)               // held | collants, puis collants = 0
      step(sim, entrees)
      audio.consommer(sim)                   // vide la file d'évènements du tick

  emettre(sim, liste)                        // même si plan.pas === 0
  decor.emettre(liste)                       // particules du client, couches >= 9
  peintre.dessiner(liste)
```

`planifier` :

```
planifier(acc, dt):
  acc += dt
  pas = floor(acc / PAS_MS)
  si pas <= PAS_MAX_PAR_IMAGE : retour { pas, reste: acc - pas*PAS_MS, ecrete: false }
  retour { pas: PAS_MAX_PAR_IMAGE, reste: 0, ecrete: true }
```

Un seul mécanisme de garde-fou, pas deux : pas de plafond sur `dt` en plus de la
borne sur les pas. Deux garde-fous qui se recouvrent, c'est un garde-fou qu'on
oublie de tester.

### La pause

```
document.addEventListener('visibilitychange', () => {
  boucle.mettreEnPause(document.hidden)       // hidden : rAF est suspendu de toute façon
})
window.addEventListener('blur', () => {
  clavier.toutRelacher()                      // sans ça, le keyup n'arrive jamais
  boucle.mettreEnPause(true)                  // et le joueur repart en courant tout seul
})
```

`mettreEnPause(false)` remet `dernierT = -1` et `acc = 0`. Sans cette remise à
zéro, la première image après reprise verrait un `dt` de plusieurs secondes.
Le rapport 06 a mesuré la dégradation à 30 Hz sur une simple perte de focus, et
c'est exactement ce cas qui tue le joueur.

### Pourquoi on n'interpole pas

Fiedler recommande d'interpoler entre l'état N-1 et l'état N avec
`alpha = acc / dt`. Ici c'est **contre-productif deux fois** :

1. **Latence.** Interpoler, c'est afficher un état situé entre le précédent et
   le courant : on retarde volontairement l'image d'une trame entière. Or la
   taxe navigateur est déjà de 1 à 2 trames de compositing (16,6 à 33,3 ms,
   rg-06 §3), pour un budget cible de ≤ 80 ms bout en bout dont ≤ 20 ms sous
   notre contrôle. Une trame gratuite ne se refuse pas.
2. **Scintillement.** Une position interpolée est sous-pixel ; arrondie à
   l'entier au moment de dessiner, elle oscille entre deux pixels d'une image à
   l'autre. Sur du pixel art mis à l'échelle ×6, un pixel qui vibre est un
   pixel de 6 pixels d'écran qui vibre. C'est la solution des émulateurs :
   **arrondir tout à l'entier, ne rien interpoler**, et accepter la légère
   saccade sur écran 144 Hz.

Bénéfice secondaire : on économise le double tampon d'état, donc `step` n'a
aucune raison structurelle de produire un nouvel état — ce qui referme la
boucle avec la décision de mutation en place.

Sur écran 120 ou 144 Hz, `rAF` tire plus souvent qu'un pas : certaines images
exécutent 0 pas et redessinent la même liste. C'est correct, et c'est mesuré à
0,3 ms.

### Le PRNG

xorshift32 entier, état dans `buf[G_ALEA]`, jamais dans une variable de module :

```
alea(sim): x = buf[G_ALEA] ; x ^= x << 13 ; x ^= x >>> 17 ; x ^= x << 5
           buf[G_ALEA] = x | 0 ; retour x >>> 0
aleaBorne(sim, n): (alea(sim) % n) | 0        // n petit : le biais est sous 1e-7
```

Pas de `Math.random`, pas de `mulberry32` (qui repasse par un flottant divisé
par 2³²). Tout reste entier, donc tout reste dans le buffer, donc tout est
rejouable.

### La somme de contrôle

FNV-1a sur la vue octet du buffer :

```ts
export function empreinte(buf: Int32Array): number {
  const o = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength); // vue, pas copie
  let h = 0x811c9dc5;
  for (let i = 0; i < o.length; i++) { h ^= o[i]!; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
```

Mesuré à 4,1 µs pour 16 Ko (rg-04) ⇒ ≈ 12 µs pour nos 49 Ko. On ne l'appelle
jamais dans la boucle, seulement dans les tests.

---

## Les tests

### `fixe.test.ts`

| Cas | Attendu |
|---|---|
| `fx(1)`, `fx(1.5)`, `fx(-1)` | 256, 384, −256 |
| `toPx(255)`, `toPx(256)`, `toPx(-1)`, `toPx(-256)`, `toPx(-257)` | 0, 1, **−1**, −1, **−2** |
| `roundPx(127)`, `roundPx(128)`, `roundPx(-128)`, `roundPx(-129)` | 0, 1, 0, −1 |
| `fmul(fx(2), fx(3))` | 1536 (= `fx(6)`) |
| `fmul(fx(0.5), fx(0.5))` | 64 (= `fx(0.25)`) |
| `fmul(181, 181)` | **128** — la diagonale au carré vaut bien 0,5 px |
| `fmul(q, ONE) === q` pour 1000 `q` tirés d'une graine fixe | identité |
| `fdiv(fx(3), fx(2))` | 384 |
| `fdiv(fx(1), fx(3))` | 85 (`round(65536/768)`) |
| `fdiv(x, 0)` | lève `RangeError` |
| `fsqrt(fx(4))` | 512 (= `fx(2)`) |

Le test qui compte vraiment : **exactitude de `fmul` contre un oracle BigInt**,
sur 10 000 paires tirées d'une graine fixe dans `|a|,|b| < 2²⁶` :

```ts
const oracle = (a: number, b: number) => {
  const p = BigInt(a) * BigInt(b) + 128n;
  const q = p / 256n;                              // BigInt tronque vers zéro
  return Number(p < 0n && p % 256n !== 0n ? q - 1n : q);  // donc on corrige en floor
};
// assert: fmul(a, b) === oracle(a, b) pour les 10 000 paires
// assert: Math.abs(a * b) < 2 ** 53 pour les 10 000 paires
```

Et la contre-preuve Q16.16, en commentaire exécutable : le même tirage avec
`SUB = 16` fait dépasser 2⁵³ au produit intermédiaire (2,194e15 mesuré par
rg-04, écart max 3,4e10 unités). Le test ne l'assère pas — il documente
pourquoi `SUB` vaut 8.

`toPx(-1) === -1` mérite son propre test : `>>` fait un *floor* arithmétique,
là où `(q / 256) | 0` tronquerait vers zéro et introduirait une asymétrie à
`x < 0`. Une entité qui traverse `x = 0` changerait de comportement.

### `dir8.test.ts`

- `DIR8_X[HAUT] === 0`, `DIR8_Y[HAUT] === -256`
- `DIR8_X[HAUT_DROITE] === 181`, `DIR8_Y[HAUT_DROITE] === -181`
- pour les 8 directions : `fsqrt(fmul(x,x) + fmul(y,y))` ∈ [254, 258]
  (255,97 pour les diagonales)
- symétrie : `DIR8_X[i] === -DIR8_X[(i + 4) & 7]` pour les 8 indices
- `VISEE_PAR_PAVE` a exactement 16 entrées, toutes dans `[-1, 7]`

### `entree.test.ts`

Les 16 lignes de `VISEE_PAR_PAVE`, une par cas, avec la valeur exacte du
tableau ci-dessus. Plus :

| Cas | Attendu |
|---|---|
| `decoderEntree(BIT_DROITE, 0)` | `marche: 1, visee: 0` |
| `decoderEntree(BIT_GAUCHE \| BIT_HAUT, 0)` | `marche: -1, visee: 3` |
| `decoderEntree(BIT_GAUCHE \| BIT_DROITE, 2)` | `marche: 0, visee: 2` (conservée) |
| `decoderEntree(BIT_GAUCHE \| BIT_VERROU, 0)` | `marche: 0, visee: 4` — les pieds se figent, la visée non |
| `decoderEntree(0, 5)` | `marche: 0, visee: 5` — la visée n'est jamais neutre |
| `decoderEntree(BIT_HAUT \| BIT_BAS, 6)` | `visee: 6` — les opposés s'annulent, sans mémoire |

Et le comportement collant, côté client (`clavier.test.ts`) :

- `keydown(KeyC)` puis `keyup(KeyC)` **entre deux ticks** → le tick suivant lit
  `BIT_SAUT`, le tick d'après lit 0. C'est le bogue le plus fréquent des
  boucles à pas fixe en navigateur (« le jeu rate des sauts »), et il coûte
  quatre lignes à éviter.
- `keydown(ArrowLeft)` puis `keyup(ArrowLeft)` entre deux ticks → **aucun** tick
  ne voit `BIT_GAUCHE` figé plus longtemps que le maintien réel : les bits de
  direction ne sont pas collants, sans quoi la visée serait corrompue.
- `toutRelacher()` remet held et collants à 0.

### `boucle.test.ts` (client, `planifier` est pure)

| `acc` | `dt` | `pas` | `reste` | `ecrete` |
|---|---|---|---|---|
| 0 | 16,7 | 1 | 0,033 | non |
| 0 | 8 | 0 | 8 | non |
| 10 | 8 | 1 | 1,333 | non |
| 0 | 33,4 | 2 | 0,067 | non |
| 0 | 100 | **5** | **0** | **oui** |
| 0 | 5000 | **5** | **0** | **oui** |

Le cas à 5000 ms est le cas de l'onglet quitté 5 secondes : 300 pas demandés,
5 exécutés, 295 jetés. Sans ce test, la régression passe inaperçue jusqu'au
jour où un testeur change d'onglet.

### `dessin.test.ts`

- `emettre` remet `nb` à 0 avant de remplir (appeler deux fois de suite donne
  la même liste).
- **`emettre` ne modifie pas `sim`** : `empreinte(sim.buf)` identique avant et
  après. C'est le test qui garde la frontière honnête.
- La liste sort **triée par couche croissante** : `liste.couche[i] <=
  liste.couche[i+1]` pour tout `i < nb - 1`.
- Les commandes additives sont contiguës : l'ensemble des `i` tels que
  `drapeaux & ADDITIF` est un intervalle. C'est ce qui garantit deux
  changements de `blendMode` par image, pas 300.
- Une entité hors caméra n'émet rien (culling au moment de l'émission).
- `pousser` retourne `false` et n'écrit rien à la 1025ᵉ commande.
- Toutes les coordonnées sont des entiers : `Number.isInteger(liste.x[i])`.

### `determinisme.test.ts` — les 10 000 ticks

```
1. sim = creerSim(niveauDeTest, 512, 32, graine = 0x5EED)
2. gen  = xorshift32(0xC0FFEE)     // générateur d'entrées, indépendant du PRNG du jeu
   entrees[j] = gen() & 0xFF à chaque tick — du bruit qui pousse sur tous les bits
3. 10 000 × step(sim, entrees)
4. empreinte(sim.buf) === lu depuis empreinte-ref.json
```

Trois assertions supplémentaires dans le même fichier :

- **Reproductibilité** : deux `creerSim` identiques, deux séquences de 10 000
  ticks, même empreinte. (Attrape un `Math.random` oublié, un `Date.now`, un
  état hors buffer.)
- **Snapshot/restore** : 500 ticks → `sauver` → 100 ticks → `restaurer` → 100
  ticks. L'empreinte finale doit égaler celle d'un run direct de 600 ticks.
  (Attrape un état mutable qui vit hors de `buf` — le bug le plus coûteux à
  trouver a posteriori.)
- **Empreinte intermédiaire** : la valeur au tick 1 000, 5 000 et 10 000 est
  enregistrée. Quand le test casse, savoir *quand* il casse vaut deux heures.

`empreinte-ref.json` est versionné. Il change légitimement à chaque changement
de règle ; on le régénère avec `node scripts/bless-empreinte.ts`, jamais à la
main, et **jamais dans le même commit qu'un changement non intentionnel** — le
diff du fichier est le signal qu'une règle a bougé.

### `allocation.test.ts` (lancé avec `--expose-gc`)

`gc()` ; mesure `heapUsed` ; 10 000 `step` ; `gc()` ; mesure. Delta < 2 Mo.
Test indicatif, seuil volontairement large : il n'attrape pas une allocation de
16 octets, il attrape « quelqu'un a écrit `{ x, y }` dans la boucle », ce qui
ferait des centaines de Mo. C'est exactement le bug qu'on veut attraper.

### Les scripts `check:`

**`check-purete.mjs`** — parcourt `packages/engine/src/**/*.ts` (hors
`*.test.ts`), **retire d'abord les commentaires et les littéraux de chaîne**
(sans quoi un commentaire disant « jamais de `Math.random` » ferait échouer le
script), puis échoue si l'un de ces motifs apparaît :

| Motif | Pourquoi |
|---|---|
| `pixi` | le moteur ne connaît pas le rendu |
| `document`, `window`, `navigator`, `localStorage` | pas d'hôte |
| `Math.random` | R133 — le rejeu |
| `Date.now`, `performance.now` | le tick est la seule horloge |
| `requestAnimationFrame` | le temps réel appartient au client |
| `fetch`, `WebSocket` | le jeu est hors ligne |
| `for (… in …)` | ordre d'itération non garanti |
| `.sort(` sans argument | tri non total |
| un littéral décimal (`\d+\.\d+`) hors d'un appel `fx(` | pas de flottants dans la simulation |

Il vérifie aussi que `packages/engine/package.json` a un champ `dependencies`
vide. Un paquet sans dépendance ne peut pas se faire déposséder.

**`check-nom.mjs`** — le mot `Rafalotom` (insensible à la casse) n'apparaît que
dans `packages/engine/src/nom.ts`, `package.json`, `README.md` et
`index.html`. Partout ailleurs, on importe `NOM_DU_JEU`. L'historique git est
permanent : si le nom doit changer, il doit y avoir une ligne à toucher, pas
quarante.

**La règle ESLint**, dans `eslint.config.js`, ciblée sur `packages/engine/src` :

```js
{
  files: ['packages/engine/src/**/*.ts'],
  rules: {
    'no-restricted-properties': ['error',
      ...['sin','cos','tan','asin','acos','atan','atan2','pow','exp','log',
          'log2','log10','log1p','expm1','hypot','cbrt','sinh','cosh','tanh',
          'random','fround','trunc']
        .map((p) => ({ object: 'Math', property: p,
          message: 'Transcendante ou approximée : utilise une table (dir8.ts) ou fixe.ts.' })),
      { object: 'Date', property: 'now', message: 'Le tick est la seule horloge.' },
      { object: 'performance', property: 'now', message: 'Le tick est la seule horloge.' },
    ],
    'no-restricted-syntax': ['error',
      { selector: "BinaryExpression[operator='**']", message: "L'opérateur ** est interdit : décalages ou tables." },
      { selector: "AssignmentExpression[operator='**=']", message: 'Idem.' },
      { selector: 'ForInStatement', message: "L'ordre d'itération n'est pas garanti." },
      { selector: 'NewExpression', message: 'Aucune allocation dans engine hors de creerSim.' },
    ],
  },
}
```

Autorisés, et à ne pas restreindre : `+ - * / | 0 >> & Math.round Math.floor
Math.ceil Math.abs Math.min Math.max Math.sign Math.sqrt Math.imul`.
`no-restricted-syntax` sur `NewExpression` est volontairement brutal : les
seules allocations légitimes du moteur sont dans `creerSim`,
`creerListeDessin` et `creerSnapshot`, qui portent un
`/* eslint-disable-next-line no-restricted-syntax */` avec la raison en clair.
Une exception qu'on doit écrire est une exception qu'on relit.

---

## Ce qui est hors périmètre du prototype

| Hors périmètre | Où ça se brancherait |
|---|---|
| **Paquet `server`, `api/`, worker** | Le jeu est hors ligne. Le jour où il ne l'est plus : un troisième workspace, et rien à changer dans `engine`. |
| **Rollback / rejeu / fantômes** | `sauver`/`restaurer`/`creerSnapshot` existent déjà et sont testés. Il manque un tampon circulaire d'entrées côté client (60 octets/s/joueur, 1 Ko pour 3 minutes compressé) et une resimulation. C'est un après-midi, pas un projet. |
| **Interpolation de rendu** | Jamais. C'est une décision, pas un report. |
| **Coop locale (2 joueurs sur la même machine)** | `JOUEURS_MAX` vaut 2 et `entrees` est un `Uint8Array` dès aujourd'hui. Il manque un deuxième mapping clavier et le sondage de la 2ᵉ manette : `manette.ts` boucle déjà sur `getGamepads()`. |
| **Écran de remappage des touches** | La table de mapping est une donnée (`Record<string, number>`), pas du code. Un écran React et une sérialisation `localStorage` — côté client uniquement. |
| **Tactile** | Non, et pas plus tard non plus (rg-01 §5). On affiche « clavier ou manette recommandés ». |
| **Atlas généré au build (`free-tex-packer-core`)** | Sans objet : l'art est engendré par code au démarrage (rg-09). Le champ `atlas` de `CommandeDessin` désigne une texture *générée*, pas un PNG. Si un jour un PNG entre dans le jeu, le contrat ne change pas d'une ligne. |
| **Rotation de sprite** | `CommandeDessin` n'a pas de champ d'angle, exprès. Le pantin articulé est **cuit** en images au démarrage à partir des tables d'angles : une rotation au rendu produirait un échantillonnage non entier, c'est-à-dire exactement le scintillement qu'on refuse. Ce qui doit tourner (une grenade) se pré-cuit en 8 ou 16 images. |
| **Shaders, filtres** | Rien dans le contrat ne les exprime. La teinte et l'additif font 90 % de l'impact visuel (rg-06). |
| **HUD React dans la boucle** | Le HUD se dessine dans le canvas, couche 11. React ne gère que titre / pause / résultats. Si un jour il faut du HUD DOM : `useSyncExternalStore`, ≤ 10 Hz, jamais 60. |

---

## Ce dont je dépends

**Domaine physique** — j'attends la liste définitive des champs par acteur, dans
la limite de `CHAMPS_ACTEUR = 24` mots int32. Si 24 ne suffit pas, tu changes la
constante et tu re-bénis `empreinte-ref.json` ; ce n'est pas un drame, mais dis-le,
parce que la taille du snapshot en dépend. Tes positions entières (`a.x`, `a.y`)
sont ce que j'émets dans la `ListeDessin` : garde-les entières, ne les stocke pas
en Q24.8 avec une fraction implicite. Le reste (`a.rx`, `a.ry`) reste en Q24.8
dans le buffer. Utilise `fixe.ts` — n'écris pas un second `units.ts`.

**Domaine personnage** — j'attends que tu consommes `decoderEntree(octet,
viseePrecedente)` et rien d'autre : le moteur ne doit jamais voir un `event.code`
ni un index de manette. Le champ `viseePrecedente` doit vivre dans `buf`
(réserve un mot par joueur dans la zone globale, indices 8..15), pas dans une
variable de module. Le pardon d'entrée (coyote 6 images, mémorisation 6 images)
se compte en ticks, jamais en millisecondes.

**Domaine caméra** — la caméra vit en Q24.8 dans `buf[G_CAM_X]`/`buf[G_CAM_Y]`,
indices globaux 3 à 7 réservés pour toi. **Tu dois exposer `roundPx` de la
position caméra une seule fois par appel à `emettre`**, et c'est cette valeur
entière que je soustrais pour toutes les commandes. Si tu arrondis ailleurs ou
plusieurs fois, la scène tremble d'un demi-pixel — c'est le bug que ce contrat
existe pour empêcher.

**Domaine rendu** — tu implémentes `Peintre`. Tu reçois une liste **déjà triée
par couche, déjà en pixels écran entiers, déjà cullée**. Tu ne tries pas, tu ne
convertis pas, tu ne calcules pas de caméra. Tu changes de `blendMode` deux fois
par image, pas plus : les commandes additives sont contiguës en fin de liste. Ton
pool de `Sprite` est indexé et recyclé, jamais recréé. Tu ne touches jamais à
`sim` — un test vérifie que `emettre` laisse l'empreinte intacte, ajoute le tien
pour `dessiner`. Et tu n'importes `pixi.js` que dans `packages/client/src/rendu/`.

**Domaine art** — tu remplis les atlas générés au démarrage et tu me donnes la
table `atlas → nombre d'images` et la taille naturelle de chaque image. Le moteur
n'émet que des index : si tu réordonnes les images d'un atlas, tu casses le
checksum de tout le monde. Numérote une fois, et depuis une constante partagée.

**Domaine ennemis / armes / niveaux** — vos états sont des entiers dans `buf`,
jamais des pointeurs de fonction ni des `Map`. Vos évènements sortants (son,
secousse, flash) passent par la file `sim.evenements` (type, param) — réservez
vos identifiants de type dans `evenements.ts`, en une seule table, et rien
d'autre ne sort de `step`.

**Domaine audio** — tu consommes `sim.evenements` après chaque `step`, pas après
chaque image : sinon un tick sur cinq perd ses sons quand la boucle rattrape.
La file est remise à zéro au début du `step` suivant.
