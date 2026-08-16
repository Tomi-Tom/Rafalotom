# Spécification : le plan des sept jours, la stratégie de test, les portes de sortie

## Ce que ça fait, en cinq lignes

Ce domaine ne construit rien de jouable. Il décide **dans quel ordre** les six
autres écrivent, **comment on sait** que ce qu'ils ont écrit marche, et **à quel
moment on arrête**. Il pose sept journées nommées, un chemin critique, une
batterie de tests qui tourne sans navigateur, huit scripts `check:*`, un
protocole de test de ressenti reproductible, cinq portes de sortie chiffrées, et
une obligation de publier un verdict le soir du septième jour, quel qu'il soit.

---

## Le fait qui commande tout le reste

Le rapport 10 mesure, sur le MVP complet : **13 jours d'écriture, 18 jours de
réglage**. Un pour 1,4. Plus de la moitié du projet est du travail que rien
n'accélère.

Sept jours n'achètent pas ce rapport. Le tableau du § « Les constantes » donne
**4,6 jours d'écriture pour 2,4 jours de réglage**, soit un pour 0,52. Ce n'est
pas une contradiction avec le rapport 10, c'est la **définition** du butoir :

> Sept jours n'achètent pas le réglage d'un jeu. Ils achètent la **première
> passe de réglage du seul poste qui compte** — le contrôle du personnage — et
> avec elle la réponse à la seule question posée : *est-ce agréable ?*

Deux conséquences opérationnelles, et ce sont les deux règles les plus
importantes de cette spécification :

**Règle A — le rab est un rab de réglage.** Le butoir dur est à 10 jours. Les
trois jours entre J+7 et J+10 sont **réservés au réglage**. Aucune
fonctionnalité nouvelle n'a le droit d'y entrer, jamais, sous aucun prétexte.
Dans le pire cas le projet finit à 4,6 j d'écriture pour 5,4 j de réglage, soit
un pour 1,17 — le rapport du rapport 10, retrouvé.

**Règle B — quand ça déborde, on coupe le contenu, jamais le réglage.** Si au
soir de J5 l'écriture n'est pas finie, on retire du périmètre (un archétype
d'ennemi, la grenade, la moitié du couloir) et on garde J6 entière en réglage.
Le prototype qui a tout et n'est pas réglé ne répond à aucune question. Le
prototype amputé mais réglé y répond.

---

## Les fichiers

Racine du dépôt : `Rafalotom/`. Monorepo npm, deux paquets, pas de `server`.

| Chemin | Ce qu'il contient |
|---|---|
| `package.json` | Les scripts `test`, `check`, `check:*`, `bench:*`. La cible `check` est l'agrégat bloquant. |
| `.github/workflows/ci.yml` | Un seul job : `npm ci && npm run check`. Node 24. Bloquant sur `main` à partir de la fin de J2. |
| `packages/engine/src/scenarios.ts` | Les trois scénarios scriptés (`nu-30`, `couloir-60`, `chaos-10k`). Purs, sans navigateur, sans `Math.random`. Le seul endroit où l'on écrit un journal d'entrées à la main. |
| `packages/engine/src/scenarios.test.ts` | Fige les scénarios eux-mêmes : longueur du journal, graine, nombre d'entités atteint. Un scénario qui dérive invalide toutes les mesures qui s'appuient dessus. |
| `packages/engine/src/physique.test.ts` | Q24.8, intégration, gravité, saut, vitesse terminale, collisions AABB balayées, plateformes traversables. |
| `packages/engine/src/personnage.test.ts` | Coyote time, tampon d'entrée, verrouillage de direction, hitstop, invulnérabilité. Le game feel **mesurable**. |
| `packages/engine/src/ennemis.test.ts` | La machine à états entière : entier d'état, table de transitions, télégraphe, mort. |
| `packages/engine/src/partition.test.ts` | Déclenchement des vagues, non-rejeu, budget d'entités. |
| `packages/engine/src/determinisme.test.ts` | Rejeu bit-exact, instantané/restauration, ordre d'itération, zéro allocation par tick. |
| `packages/engine/src/somme.test.ts` | **La somme d'or sur 10 000 ticks.** Un seul `it`, une seule constante. |
| `scripts/check-purete.mjs` | L'`engine` ne connaît pas son hôte. |
| `scripts/check-transcendantes.mjs` | `sin cos tan atan2 pow exp log` et compagnie, bannis de tout le dépôt. |
| `scripts/check-determinisme.ts` | La somme d'or, hors vitest, pour pouvoir la lancer seule et vite. |
| `scripts/check-tick.ts` | Budget de temps par tick, sans navigateur. |
| `scripts/check-poids.ts` | Poids brotli du build, et zéro fichier d'asset. |
| `scripts/check-fps.ts` | Images par seconde sur un scénario scripté, dans un vrai navigateur (Playwright). Non bloquant en CI, bloquant à la main. |
| `scripts/check-entetes.mjs` | Le bandeau d'en-tête maison, repris de `Wolfenstom3D/scripts/check-headers.mjs`. |
| `scripts/check-nom.mjs` | Le nom de travail est isolé dans une constante ; aucun nom d'éditeur ni de série n'apparaît hors de `docs/`. |
| `scripts/gel-somme.ts` | Régénère délibérément la somme d'or. Jamais appelé par `check`. |
| `docs/journal-reglage.md` | Une ligne par paramètre touché. C'est ce fichier qui déclenche la porte « troisième passe ». |
| `docs/protocole-ressenti.md` | Les douze questions, la fiche de relevé, l'historique des passations. |
| `docs/verdict.md` | Écrit le soir de J7. Une page. Obligatoire dans les deux issues. |

---

## Les types et signatures

### Ce que j'exige du domaine 01 (l'ossature)

C'est le contrat minimal sans lequel aucun test de ce document ne peut
s'écrire. Il doit exister **au soir de J1**.

```ts
// packages/engine/src/simulation.ts — propriété du domaine 01

/** Un masque de bits par image et par joueur : gauche, droite, haut, bas, saut, tir, grenade, verrou. */
export type MasqueEntrees = number;

export interface Simulation {
  /** Avance d'exactement un pas de 1/60 s. Aucun `dt`, jamais. */
  step(entrees: readonly MasqueEntrees[]): void;
  /** L'état complet de la simulation, en Q24.8 sur des entiers 32 bits. */
  readonly etat: Int32Array;
  /** Nombre de `step` depuis la création. */
  readonly tick: number;
}

export function creerSimulation(graine: number, partition: number): Simulation;

/** Copie l'état dans `cible`. N'alloue rien si `cible` a la bonne taille. */
export function instantane(sim: Simulation, cible: Int32Array): Int32Array;

/** Reconstruit une simulation identique à celle qui a produit `etat`. */
export function restaurer(etat: Int32Array): Simulation;
```

### Ce que ce domaine ajoute

```ts
// packages/engine/src/somme.ts

/**
 * FNV-1a 32 bits sur les mots de l'état.
 *
 * `Math.imul` est le seul multiplicateur entier exact de JavaScript ; c'est
 * pour ça qu'il est ici et pas un `*`. Mesuré sur cette machine : 4,15 µs pour
 * 4 096 mots, donc 41 ms pour 10 000 ticks. Le prix de la porte est nul.
 */
export function sommeDeControle(etat: Int32Array): number {
  let h = 0x811c9dc5 | 0;
  for (let i = 0; i < etat.length; i += 1) {
    h ^= etat[i];
    h = Math.imul(h, 0x01000193);
  }
  return h | 0;
}
```

```ts
// packages/engine/src/scenarios.ts

import type { MasqueEntrees, Simulation } from './simulation.js';

/**
 * Un scénario est un journal d'entrées reproductible. Il ne dépend d'aucune
 * horloge, d'aucun rendu et d'aucun `Math.random` : c'est ce qui permet de le
 * rejouer à l'identique en test, en banc d'essai et dans le navigateur.
 */
export interface Scenario {
  readonly nom: 'nu-30' | 'couloir-60' | 'chaos-10k';
  readonly graine: number;
  readonly partition: number;
  readonly ticks: number;
  readonly joueurs: number;
  /** Les entrées de chaque joueur à ce tick. Fonction pure du tick. */
  entreesAu(tick: number): readonly MasqueEntrees[];
}

export const SCENARIOS: Readonly<Record<Scenario['nom'], Scenario>>;

/** Rejoue `scenario` jusqu'à `jusqua` ticks (par défaut : sa longueur). */
export function rejouer(scenario: Scenario, jusqua?: number): {
  sim: Simulation;
  somme: number;
  /** La somme après chaque tick, si `traceur` est demandé. Sert au dichotomique. */
  trace?: Int32Array;
};

/** Le premier tick où deux rejeux divergent, ou -1. Sert à déboguer une désynchronisation. */
export function premiereDivergence(a: Int32Array, b: Int32Array): number;
```

```ts
// scripts/check-tick.ts

/** Toutes les durées en microsecondes. */
export interface MesureTick {
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly entitesMax: number;
}

export function mesurerTicks(scenario: Scenario): MesureTick;
```

```ts
// packages/client/src/instrumentation.ts — exposé uniquement si ?mesure=1

/** Le client publie ses temps d'image pour que `check-fps.ts` puisse les lire. */
declare global {
  interface Window {
    __rafalotom?: {
      /** Rejoue un scénario du moteur et rend les temps d'image, en ms. */
      mesurer(nom: Scenario['nom']): Promise<Float64Array>;
    };
  }
}
```

---

## Les constantes

### Le calendrier

Un « jour » = une journée pleine au tempo mesuré dans `Wolfenstom3D` le 20 mars :
**7 heures, 28 commits**. Sept jours = **49 heures**.

| Poste | Domaine | Écriture (j) | Réglage (j) | Journée |
|---|---|---|---|---|
| Ossature, boucle 1/60, Q24.8, entrées, rejeu, harnais | 01 | 0,8 | — | J1 |
| Rendu minimal : un rectangle plein à l'écran | 06a | 0,2 | — | J1 |
| Entités, collisions AABB balayées, caméra | 02 | 1,0 | 0,2 | J2 |
| Personnage : course, saut, 8 directions, verrouillage | 03 | 0,6 | 1,2 | J3 puis J6 |
| Pantin géométrique, tables d'angles | 04 | 0,4 | 0,1 | J4 |
| Rendu Pixi complet, teinte, secousse, audio synthétisé | 06b | 0,4 | 0,1 | J4 |
| Une arme, la grenade | 03/02 | 0,3 | 0,2 | J4 puis J5 |
| Deux archétypes d'ennemis, partition du couloir | 05 | 0,6 | 0,4 | J5 |
| Publication, hub, `GAMES.md`, verdict | 07 | 0,3 | 0,2 | J7 |
| **Total** | | **4,6** | **2,4** | **7,0** |

Réserve J+8 à J+10 : **3,0 jours, réglage exclusivement** (règle A).

### Les seuils des portes

| Porte | Grandeur mesurée | Seuil | Outil | Qui |
|---|---|---|---|---|
| J+2 technique | p50 du temps d'image, `couloir-60`, 60 entités, 1 800 images, **sur le téléphone de l'auteur** | ≤ 16,7 ms | `check:fps` | l'auteur |
| J+2 technique | p95 du temps d'image, même relevé | ≤ 20,0 ms | `check:fps` | l'auteur |
| J+2 technique | pire image, même relevé | ≤ 50,0 ms | `check:fps` | l'auteur |
| J+2 technique | images tombées | ≤ 1,0 % | `check:fps` | l'auteur |
| J+2 déterminisme | `check:determinisme` sur `main` | vert | CI | la CI |
| J+7 plaisir | score du protocole des trente secondes nues, auteur | ≥ 8 / 12 | `docs/protocole-ressenti.md` | l'auteur |
| J+7 plaisir | témoins extérieurs qui relancent **sans qu'on le demande** | 2 sur 2 | chronomètre | l'auteur, en silence |
| J+10 dérive | jours distincts avec au moins un commit | ≤ 10 | `git log --format=%ad --date=short \| sort -u \| wc -l` | l'auteur |
| J+10 dérive | liste de contrôle du prototype | 12 / 12 | `docs/verdict.md` | l'auteur |
| Réglage | passes sur un même poste sans convergence | ≤ 2 | `docs/journal-reglage.md` | l'auteur |
| Réglage | postes gelés | ≤ 1 | `docs/journal-reglage.md` | l'auteur |
| Froid | jours sans commit | ≤ 21 | `git log -1 --format=%ad` | l'auteur |

### Les budgets de `check:*`

Les valeurs mesurées le sont sur cette machine (Darwin arm64, Node 24.13), le
16/08/2026, avec les bancs d'essai du dossier de recherche. Les budgets sont
posés **au-dessus** de la mesure avec une marge explicite : un `check:` n'est
pas un chronomètre de précision, c'est une alarme incendie.

| Grandeur | Mesuré | Budget | Marge | Source de la mesure |
|---|---|---|---|---|
| Tick de 200 entités | 9 µs | — | — | rapport 06 |
| Budget de simulation par image | — | ≤ 1 500 µs | — | rapport 06, § budget d'image |
| Budget de soumission du rendu (≈300 sprites) | 200 µs à 200 sprites | ≤ 500 µs | — | rapport 06 |
| Budget du HUD React, à ≤ 10 Hz | — | ≤ 200 µs | — | rapport 06 |
| **Total JS par image, machine de test** | — | **≤ 2 200 µs** | — | rapport 06 ; ×6 sur Android milieu de gamme ≈ 13 ms |
| p50 du tick, `couloir-60` (60 entités) | — | ≤ 300 µs | ×33 | `check:tick` |
| p95 du tick | — | ≤ 800 µs | — | `check:tick` |
| p99 du tick | — | ≤ 1 500 µs | — | `check:tick`, le plafond du rapport 06 |
| Somme FNV-1a de 4 096 mots | 4,15 µs | — | — | `bench-snap.mjs` |
| Instantané `Int32Array.set()` de 16 Ko | 0,187 µs | — | — | `bench-snap.mjs` |
| `check:determinisme`, 10 000 ticks | ~130 ms attendu | ≤ 5 000 ms | ×38 | 90 ms de ticks + 41 ms de sommes |
| Balayage au pixel d'un projectile | 0,00141 ms/image | — | — | `bench-fixed.mjs` |
| Collisions 40 balles × 30 ennemis | 0,00148 ms/image | — | — | `bench-fixed.mjs` |
| Grille contre force brute, 200 entités | ×8,09 | — | — | `bench-collision.mjs` |
| PixiJS v8, brotli | 137 Ko | — | — | rapport 06 |
| JS total du premier écran, brotli | — | ≤ 250 Ko | — | `check:poids` |
| Tout le premier écran, brotli | — | ≤ 400 Ko | ×5 sous le plancher du rapport 10 (2 Mo) | `check:poids` |
| Fichiers d'asset dans `dist` | — | **0** | aucune | `check:poids` |
| Rendu de 200 sprites | 0,20 ms | — | — | rapport 06 |

### Les scénarios scriptés

| Nom | Graine | Ticks | Entités crête | À quoi il sert |
|---|---|---|---|---|
| `nu-30` | `0x1F0A` | 1 800 | 1 | Le personnage seul, aucun ennemi. Le support du protocole de ressenti et la seule chose que la porte J+7 regarde. |
| `couloir-60` | `0x2E7A` | 1 800 | 60 | Le couloir complet, du départ à l'arrivée, joué par un journal d'entrées écrit à la main. Le support des portes de performance. |
| `chaos-10k` | `0x5A17` | 10 000 | 60 | Entrées tirées du PRNG à graine, bornées pour rester légales. Le support de la somme d'or. |

Les entrées de `chaos-10k` sont **dérivées de la graine**, jamais de
`Math.random` : le scénario est donc un pur nombre, et son journal ne pèse
rien dans le dépôt.

### Les valeurs de départ que les tests figent

Ce ne sont pas mes valeurs : elles viennent de la table de réglage du
rapport 01 et des mesures du rapport 04. Elles sont ici parce que **les tests
de ce document les citent en dur**, et qu'un développeur doit pouvoir les
recopier sans rouvrir cinq fichiers. Elles appartiennent aux domaines 02 et 03,
qui doivent les exporter depuis `reglages.ts` — et elles ont vocation à bouger
pendant les trois passes de réglage. Un test qui casse parce qu'une valeur a
bougé n'est pas un test cassé : c'est le test qui fait son travail.

| Constante | px/image | Q24.8 | Test |
|---|---|---|---|
| `VX_COURSE` | 2,00 | 512 | C8, P9 |
| `ACCEL_SOL` | 0 | 0 | C8 |
| `V0_SAUT` | −5,33 | −1365 | P6 |
| `V0_SAUT_COURT` (plancher au relâchement) | −3,30 | −845 | P8 |
| `GRAVITE_MONTEE` | +0,296 /img² | 76 | P6 |
| `GRAVITE_DESCENTE` | +0,474 /img² | 121 | P4 |
| `SEUIL_FLOTTEMENT` (gravité ÷ 2 sous ce \|vy\|) | 1,00 | 256 | P7 |
| `VY_MAX` | 8,00 | 2048 | P5, arbitrage n° 4 |
| `V_BALLE` | 8,00 | 2048 | P10, arbitrage n° 12 |
| `V0_GRENADE` | (3,50 ; −5,00) | (896 ; −1280) | C16 |
| Diagonale de visée | 0,7071 | 181 | C12 |

| Constante | Images à 60 Hz | Test |
|---|---|---|
| `COYOTE` | 6 | C1, C2 |
| `TAMPON_SAUT` | 6 | C4, C5 |
| `TAMPON_TIR` | 4 | C7 |
| `CADENCE` | 8 | C10 |
| `HITSTOP_LOCAL` | 3 | C13 |
| `INVULN_REAPPARITION` | 120 | C14 |
| `MECHE_GRENADE` | 90 | C16 |
| `TELEGRAPHE_MIN` | 20 | E5 |
| `RECUL_AMORTI` | 6 | E8 |
| `GRACE_ENTRE_VAGUES` | 45 | S6 |
| `DEVERROUILLAGE_ARENE` | 30 | S6 |
| `MAX_PAS_PAR_IMAGE` (accumulateur) | 5 | — |

| Constante | Valeur | Test |
|---|---|---|
| Apogée du saut tenu | 18 images, 48 px | P6 |
| Temps en l'air, saut tenu | 32 images | P6 |
| Portée horizontale du saut | 64 px = 4 tuiles | P9 |
| Hauteur minimale du saut court | 19 px ≈ 40 % | P8 |
| Portée de la grenade | 119 px, apogée 42 px | C16 |
| Grenades par vie | 10 | C17 |
| Points de vie | 1 coup = mort | C15 |
| Hitbox joueur | 12×22 debout, 12×12 accroupi | — |
| Purge d'entité | `camera.x − 64` | E13 |
| Apparition d'ennemi | bord droit + 40 px | S1 |
| Archétypes simultanés | ≤ 3 | S7 |

---

## L'algorithme

### 1. L'ordre imposé par les dépendances, et le chemin critique

```
            ┌──────────────────────────────────────────────┐
  J1        │ 01  ossature · boucle 1/60 · Q24.8 · entrées │  BLOQUE TOUT
            └───────────────┬──────────────────────────────┘
                            │
              ┌─────────────┴───────────────┐
              │                             │
  J1 (2 h)  ┌─▼──────────────┐              │
            │ 06a un rectangle│  ← chemin court, sinon on code à l'aveugle
            └─────────────────┘              │
                                             │
  J2        ┌──────────────────────────────▼─────────────┐
            │ 02  entités · collisions · caméra          │
            └───────┬────────────────────────┬───────────┘
                    │                        │
  J3        ┌───────▼────────┐      J5 ┌─────▼──────────────┐
            │ 03 personnage  │         │ 05 ennemis · partition│
            └───────┬────────┘         └─────┬──────────────┘
                    │                        │
                    └──────────┬─────────────┘
  J6                      ┌────▼─────────────────┐
                          │ réglage, passe 3     │
                          └────┬─────────────────┘
  J7                      ┌────▼─────────────────┐
                          │ 07 publication, verdict│
                          └──────────────────────┘

  En parallèle, hors chemin critique :
  J4        ┌──────────────────┐   ┌──────────────────────────┐
            │ 04 pantin        │   │ 06b rendu Pixi · audio   │
            └──────────────────┘   └──────────────────────────┘
```

**Le chemin critique : 01 → 02 → 03 → 05 → réglage → publication.** Il pèse
0,8 + 1,0 + 0,6 + 0,6 + 1,2 + 0,3 = **4,5 jours d'occupation obligatoire.**
Tout retard sur un de ces cinq maillons décale la publication d'autant.

**Ce qui a du mou : 04 (pantin) et 06b (rendu, audio), 0,8 j de flottement.**
Ce sont les deux seuls postes qu'on peut retarder, amputer ou sous-traiter sans
décaler J7. C'est aussi pour ça que la règle B les désigne en premier quand il
faut couper.

**Les trois précautions d'ordonnancement**, chacune contre une panne précise :

1. **06a avant 02.** Deux heures de rendu bête au soir de J1 — un rectangle
   plein, la caméra, rien d'autre. Sans ça, tout J2 se code sans jamais voir la
   collision qu'on écrit, et le débogage de J2 coûte le double.
2. **Le contrat de 01 est figé à 12 h le J1, pas à 19 h.** `Simulation`,
   `MasqueEntrees`, `instantane`, `restaurer` : les signatures sont publiées à
   la mi-journée même si le corps est vide. Les cinq autres domaines
   commencent leurs tests contre ces signatures l'après-midi.
3. **04 (pantin) ne touche jamais à `engine`.** Le pantin produit des
   `DrawCommand` à partir de l'état ; il lit, il n'écrit pas. C'est ce qui le
   met hors du chemin critique, et `check:purete` est ce qui l'y maintient.

### 2. J1, 11 h — l'arbitrage. Une heure, et elle n'est pas négociable.

Les douze rapports ne sont pas d'accord entre eux sur **douze valeurs**, et
plusieurs des désaccords portent sur des grandeurs que leurs auteurs qualifient
chacun d'« irréversible ». Ce n'est pas un défaut de l'audit : c'est ce qui
arrive quand douze angles travaillent en parallèle. Mais aucun test de ce
document ne peut s'écrire tant qu'elles ne sont pas tranchées, et une valeur
tranchée le jour 4 coûte le double d'une valeur tranchée le jour 1.

**Une heure, le matin de J1, avant la première ligne. Une seule personne
tranche. Le résultat s'écrit dans `packages/engine/src/reglages.ts`, et ce
fichier est le seul endroit du dépôt où ces nombres existent.**

| # | Grandeur | Ce que disent les rapports | Tranché |
|---|---|---|---|
| 1 | Résolution interne | **320×180** (01, 06) · 320×224 (02) · **384×216** (04, 05) | **320×180** — déjà tranché par la synthèse, et c'est la seule des douze qui l'était. Les rapports 04 et 05 ne l'avaient pas vu ; leurs valeurs en pixels d'écran (zone morte 96 px, fenêtre verticale 130 px) doivent être **remises à l'échelle × 0,833**, pas recopiées |
| 2 | Hauteur du personnage | 24 px (01) · 24×32 (02) · 32×48 sprite / 16×32 corps (04) · 32 px (05) | à trancher — mais c'est **la conséquence** de la n° 1 : à 320×180, 24 px donne 7,5 hauteurs à l'écran, la proportion arcade |
| 3 | Format en virgule fixe | **Q24.8** (01, 04, avec démonstration chiffrée) · 16.16 (06) · 1 px = 16 u (02) · 16.8 / 8.8 (03) | **Q24.8** — déjà tranché par la synthèse. Le `DrawCommand` du rapport 06 dit 16.16 : **c'est une incohérence à corriger dans 06**, pas une deuxième arithmétique à faire cohabiter |
| 4 | Plafond de vitesse de chute | 8,0 px/img (01) · **12 px/img** (04) | à trancher. Le rapport 04 note que 8 px/img est **exactement** le seuil de gêne du tunnelage pour des plateformes de 8 px. Le test P5 et le test P10 en dépendent tous les deux |
| 5 | Images d'invulnérabilité après dégât | **aucune** (01 : un coup tue, donc la question ne se pose pas) · 60 images (04) | à trancher, et c'est le plus facile : le prototype tue en un coup, donc **aucune**. Seule reste l'invulnérabilité de réapparition (120 images) |
| 6 | Zone morte de caméra | 40 % centraux (01) · 96 px = 25 % (05, qui précise lui-même que c'est « un choix de conception, pas une mesure ») | à trancher |
| 7 | Interpolation de rendu | rejetée (01, 06 — elle économise une trame de latence) · mentionnée pour le 120/144 Hz (04) | **rejetée.** Le prototype est à 60 Hz |
| 8 | Durée et phases du boss | 30-45 s / 2 phases (03) · 60-90 s / 3 phases (05) | **sans objet** : pas de boss dans le prototype. Noté pour ne pas rouvrir le débat à J5 |
| 9 | Longueur de la mission | 8 192 px (03) · 14 000 px (05) | **sans objet** : le prototype vise 60 à 90 s, soit ~4 000 px à 2 px/image avec les temps d'arrêt |
| 10 | Taille des bassins | 256 projectiles (02) · 512 projectiles + 256 acteurs + 256 particules (04) · 64 ou 128 ennemis (03) | à trancher, mais **le test D5 ne demande que la fixité**, pas une taille. Prendre la plus petite qui passe `couloir-60` et l'écrire |
| 11 | Cadence du pistolet | 8 images = 7,5/s (01) · 8 tirs/s (02) | à trancher : **8 images**, parce qu'un compteur entier de 8 est testable au tick près (C10) et que 8 tirs/s ne l'est pas |
| 12 | Vitesse de balle du joueur | 8 px/img = 480 px/s (01) · 400-500 px/s (02) — et 480 px/s est **exactement** le seuil de tunnelage du rapport 04 | à trancher, en connaissance de cause : quelle que soit la valeur retenue, **le balayage au pixel est obligatoire**, et il coûte 0,00141 ms/image |

**Ce que fait ce domaine ici** : il ne tranche pas à la place des autres, il
**empêche que ça ne soit pas tranché**. Le critère de passage de J1 inclut :
`reglages.ts` existe, il contient les douze lignes, et aucune des douze valeurs
n'apparaît en dur ailleurs dans le dépôt — ce que `check:purete` vérifie par une
treizième règle.

### 3. Les sept journées

---

#### **J1 — l'ossature. Le jour où l'on paie le déterminisme.**

*11 h à 12 h :* **l'arbitrage des douze contradictions** (§ 2), et
`packages/engine/src/reglages.ts`.

*Construit :* le paquet `engine`, `step(entrees)` sans `dt`, l'accumulateur
borné à 5 pas (delta d'entrée écrêté à 250 ms ; accumulateur remis à zéro quand
les 5 pas sont atteints, sinon c'est la spirale de la mort), l'arithmétique
Q24.8 sur `Int32Array`, le masque d'entrées sur un octet, le PRNG à graine,
`instantane`/`restaurer`, `sommeDeControle`, les trois scénarios, et **six des
huit `check:*`** (`purete`, `transcendantes`, `determinisme`, `tick`, `entetes`,
`nom`). Deux heures de `06a` en fin de journée.

*Jouable au soir :* un rectangle blanc de 8×16 px se déplace dans un couloir
vide à 320×180, et **la même partie rejouée depuis la même graine donne
exactement les mêmes pixels**. Ce n'est pas un jeu ; c'est la preuve que tout ce
qu'on écrira ensuite sera testable.

*Critère de passage :* `npm run check` est vert, la CI tourne sur `main`,
`reglages.ts` porte les douze valeurs tranchées, et `check:determinisme` compare
10 000 ticks à une somme d'or figée dans le dépôt.
**Si ce critère n'est pas atteint au soir de J1, J2 ne commence pas : on finit
J1.** C'est le seul jour dont le débordement est autorisé, parce que c'est le
seul dont la reprise après coup coûte une réécriture de la simulation.

---

#### **J2 — les entités et le monde. Le jour de la porte technique.**

*Construit :* le tableau d'entités en structure de tableaux, l'AABB balayé au
pixel, les plateformes traversables, la caméra en virgule fixe dans `engine`,
la partition du couloir en colonnes.

*Jouable au soir :* le rectangle court, saute, retombe, se cogne aux murs, se
pose sur les plateformes et les traverse par le bas ; la caméra le suit avec une
fenêtre morte. Aucun ennemi, aucune arme, aucun dessin.

*Critère de passage :* **la porte J+2** (voir plus bas), et
`physique.test.ts` + `partition.test.ts` verts.

---

#### **J3 — le personnage, puis la première passe de réglage.**

*Matin (0,6 j) :* course posée sans inertie, saut à hauteur variable, coyote
time, mémorisation d'entrée, tir à huit directions, verrouillage de direction,
grenade en arc.

*Après-midi (0,4 j) — **passe de réglage n° 1**, sur le déplacement nu.* Aucune
fonctionnalité nouvelle après 14 h. On joue `nu-30`, on passe le protocole des
trente secondes nues une première fois, on note le score, on touche **un seul
paramètre par itération** et on l'écrit dans `docs/journal-reglage.md`.

*Jouable au soir :* on court, on saute, on vise dans huit directions et on
verrouille. Le tir ne fait encore rien à personne.

*Critère de passage :* `personnage.test.ts` vert, et **le score du protocole est
relevé et écrit**, quelle que soit sa valeur. À J3 on ne juge pas le score, on
le mesure : c'est le point de comparaison de J6.

---

#### **J4 — la peau. La journée hors chemin critique.**

*Construit :* le pantin géométrique articulé et ses tables d'angles (04), le
rendu Pixi complet avec teinte, flash blanc à l'impact et secousse d'écran
(06b), l'audio synthétisé en Web Audio (cinq bruitages), l'arme unique et ses
projectiles.

*Jouable au soir :* le rectangle est devenu une silhouette qui court, qui vise
et qui tire, avec du son.

*Critère de passage :* `check:poids` vert (≤ 400 Ko brotli, **zéro fichier
d'asset dans `dist`**), et le test des captures côte à côte du rapport 11 —
*s'il faut plisser les yeux pour trouver les différences avec une silhouette
existante, c'est trop proche.* Cinq minutes, et ça se fait ce jour-là parce
qu'après, le pantin est partout.

---

#### **J5 — les ennemis, puis la deuxième passe de réglage. Gel des fonctionnalités.**

*Matin (0,6 j) :* les deux archétypes, chacun un entier d'état et une table de
transitions ; leur télégraphe ; les vagues de la partition ; le hitstop, les
images d'invulnérabilité, la mort et la réapparition.

*Après-midi (0,4 j) — **passe de réglage n° 2**, sur le combat.* Cadence,
portée, dégâts, hitstop, longueur des télégraphes.

*Jouable au soir :* **le couloir se joue en entier, du début à la fin.** C'est
le prototype vertical.

*Critère de passage :* `ennemis.test.ts` vert, le couloir se termine sans
blocage, et — c'est le vrai critère de cette journée — **le gel des
fonctionnalités est prononcé et écrit dans `docs/journal-reglage.md` à
l'horodatage du commit.** Après ce commit, plus une seule ligne de
fonctionnalité jusqu'à J7. Le respect de ce gel est ce qui décide si le
prototype répond ou non à sa question.

---

#### **J6 — le réglage, toute la journée. Rien d'autre.**

*Construit :* rien. C'est le sujet.

*Fait :* la **passe de réglage n° 3**, sur tout. On rejoue `nu-30` et
`couloir-60` en boucle. On enregistre trente secondes à 60 im/s et **on les
regarde image par image** — c'est la seule façon de compter les images d'un
hitstop, et le seul moment du projet où l'on a le temps de le faire. On fait
passer le protocole des trente secondes nues aux deux témoins.

*Jouable au soir :* le même jeu qu'hier, mais il répond.

*Critère de passage :* le score du protocole a **augmenté** par rapport à J3, et
aucun poste n'est entré en quatrième passe. Si un poste a dû être gelé, il est
écrit comme tel.

*Pourquoi cette journée est ici et pas ailleurs :* c'est la seule journée
entière de réglage que sept jours permettent, et le rapport 10 dit que c'est le
poste qui décide du succès. La mettre en dernier (J7) reviendrait à la troquer
contre la publication à la première alerte. En J6, la publication de J7 est
encore intacte, donc le réglage n'a rien à céder.

---

#### **J7 — le verdict et la publication. Non négociable.**

*Matin :* le HUD de trois chiffres, l'écran d'accueil, l'écran de mort, le lien
de retour vers le hub aux deux endroits, le déploiement.

*Après-midi :* la passation finale du protocole, le calcul des portes, et
**l'écriture de `docs/verdict.md`** — dans les deux issues.

*Critère de passage :* il n'y en a pas. J7 se termine par un commit dont le
message commence par `verdict:`, et ce commit existe que le prototype passe ou
non. C'est la seule journée du plan qui n'a pas le droit d'être repoussée.

---

### 4. La liste de contrôle « fini » — douze lignes

Elle sert la porte J+10, et elle est écrite **maintenant**, pas au dixième jour.

1. `npm run check` vert : huit scripts.
2. 60 im/s tenus sur `couloir-60`, sur la machine de l'auteur et sur son téléphone.
3. Le personnage : course, saut à hauteur variable, verrouillage de direction, tir à huit directions, grenade.
4. Une arme, cadence et portée réglées, journal de réglage à jour.
5. Deux archétypes d'ennemis, chacun avec un télégraphe ≥ 20 images.
6. Un couloir jouable de bout en bout, entre 60 et 90 secondes.
7. Mort, réapparition, 120 images d'invulnérabilité.
8. Le pantin est lisible à 320×180 sans qu'on plisse les yeux.
9. Cinq bruitages synthétisés, zéro fichier son.
10. Zéro fichier d'asset dans `dist`, poids ≤ 400 Ko brotli.
11. Le retour vers le hub est sur l'écran d'accueil **et** sur l'écran de mort.
12. Le déploiement est en ligne et l'entrée `GAMES.md` est écrite.

---

## Les tests

### Ce qui se teste dans `engine`, sans navigateur

C'est la force de l'ossature maison, et il faut la prendre entièrement : sur les
sept postes du prototype, six sont testables sans ouvrir un onglet. Les tests
figent le comportement, à la manière de `Yamstom/packages/engine/src/game.test.ts` —
ils ne cherchent pas à le corriger.

Convention : `T` désigne un tick, les positions sont en Q24.8 (`256` = 1 px),
les durées en images à 60 Hz.

#### `physique.test.ts` — l'arithmétique et le monde

Les valeurs attendues viennent de la table de réglage du rapport 01, converties
en Q24.8 (× 256). Elles appartiennent au domaine 02, qui doit les exporter
nommées ; le test les fige.

| # | Cas | Valeur attendue |
|---|---|---|
| P1 | `fmul(a, b)` est exact pour \|a\| ≤ 8 000 × 256 et \|b\| ≤ 64 × 256 | écart nul contre `BigInt`, sur 500 000 tirages du PRNG à graine. Produit intermédiaire max mesuré **3,308 × 10¹⁰**, très en dessous de 2⁵³ = 9,007 × 10¹⁵. C'est **la** raison de Q24.8 plutôt que Q16.16 |
| P2 | La même multiplication en Q16.16 **échoue** | produit max **2,194 × 10¹⁵**, écart max **3,4 × 10¹⁰ unités**. Le test l'assert : si un jour il passe, c'est qu'on a changé les bornes sans le dire |
| P3 | `toPx` arrondit vers le bas, y compris en négatif | `(-1) >> 8 === -1`. Le piège classique : un `Math.trunc` mettrait une entité à `x = 0` depuis `x = -1/256`, et la ferait vibrer contre un mur gauche |
| P4 | Chute libre depuis l'immobilité, `GRAVITE_DESCENTE = 121` (0,474 px/img²) | après `n` ticks, `vy = n × 121` et `y = y0 + 121 × n(n+1)/2`, exactement, sans dérive d'arrondi |
| P5 | Vitesse terminale, `VY_MAX = 2048` (8,0 px/img) | `vy` plafonne à 2048 et n'oscille pas : `vy(T) === vy(T+1)` une fois plafonné. **Voir la contradiction n° 4 § arbitrages** : le rapport 04 demande 12 px/img, le rapport 01 en donne 8. Le test fige ce qui a été tranché à J1, pas un avis |
| P6 | Saut tenu complet, `V0_SAUT = -1365` (−5,33 px/img), `GRAVITE_MONTEE = 76` (0,296 px/img²) | apogée atteinte au tick **18** (0,30 s), hauteur **48 px ± 1**, retour au sol au tick **32** (0,53 s). Les trois figés en dur |
| P7 | Flottement au sommet | la gravité est divisée par 2 tant que \|vy\| < 256 (1,0 px/img) : le test compte **4 images** offertes autour de l'apogée, ni 3 ni 5 |
| P8 | Saut à hauteur variable | relâcher le bouton fixe `vy = max(vy, -845)` (−3,3 px/img) → hauteur minimale **19 px ≈ 40 %** du saut plein. Relâcher au tick 2 donne strictement moins qu'au tick 4, qui donne strictement moins que le saut tenu |
| P9 | Portée horizontale du saut, `VX_COURSE = 512` (2,0 px/img) | **64 px = 4 tuiles** (2,0 × 32 images en l'air). C'est la mesure qui décide de la largeur des trous du couloir : le domaine 05 en dépend |
| P10 | Balayage : un projectile à 2 048 (8,0 px/img) contre une plateforme de 8 px | il s'arrête **au** contact. Le rapport 04 place le seuil de gêne à `d ≳ T/2 = 8 px/image` — la vitesse de balle retenue est **exactement** sur ce seuil, donc le balayage n'est pas optionnel. Coût mesuré du balayage au pixel : **0,00141 ms/image** contre 0,00009 sans, soit 0,008 % du budget |
| P11 | Ordre de résolution X puis Y | figé : on résout X, puis Y. Une entité qui rentre dans un coin en diagonale sort par le côté, jamais par le dessus |
| P12 | Plateforme traversable, par le bas | bloque **si et seulement si** `basPrecedent <= plateforme.y`, c'est-à-dire au moins 1 px au-dessus **avant** le mouvement. On la traverse en montant sans jamais y poser le pied |
| P13 | Plateforme traversable, par le haut | on s'y pose, `auSol === 1` |
| P14 | Plateforme traversable, bas pressé | la désactivation dure **une seule image**. Le piège que le rapport 04 nomme : un minuteur de 10 images fait tomber de deux étages. Le test descend une plateforme et vérifie qu'on se pose sur la suivante |
| P15 | Miroir horizontal d'une boîte | `x' = -(x + w)`. Le rapport 04 demande ce test unitaire au jour 1 : c'est la faute la plus fréquente, et elle se voit seulement quand un ennemi tire à travers son propre corps |
| P16 | Une entité collée à un mur ne dérive pas | après 600 ticks contre un mur, `x` est identique au tick 1 |

#### `personnage.test.ts` — le game feel, la part mesurable

Trois choses que tout le monde croit être du ressenti sont en réalité des
compteurs entiers, donc testables au tick près. Il serait absurde de les régler
à la main.

| # | Cas | Valeur attendue |
|---|---|---|
| C1 | Coyote time, dedans | quitter le sol au tick `T`, presser saut à `T+6` → l'entité décolle. `COYOTE = 6` images (100 ms) — la valeur de *Celeste* (`JumpGraceTime = 0,1 s`), mesurée à 5 images en jeu à cause de l'ordre d'exécution : **le test dit lequel des deux on a implémenté**, et c'est exactement pour ça qu'il existe |
| C2 | Coyote time, dehors | même chose à `T+7` → l'entité ne décolle pas. **Le test de la borne est le seul qui vaille** : celui du milieu passerait avec n'importe quelle valeur ≥ 1 |
| C3 | Coyote time, consommé | on ne peut pas sauter deux fois avec le même coyote |
| C4 | Mémorisation du saut, dedans | `TAMPON_SAUT = 6` images : presser saut 6 images avant l'atterrissage → l'entité saute **à l'image de l'atterrissage**, pas une plus tard |
| C5 | Mémorisation du saut, dehors | 7 images avant → rien |
| C6 | Coyote et mémorisation ne se cumulent pas | presser saut 6 images avant l'atterrissage puis attendre 6 images en l'air n'ouvre pas une fenêtre de 12 |
| C7 | Mémorisation du tir | `TAMPON_TIR = 4` images, distinct du saut. Le test vérifie qu'ils ne partagent pas le même compteur — la faute qui fait tirer en sautant |
| C8 | Course posée, sans inertie | à la première image de pression, `vx === VX_COURSE` (512) ; au relâchement, `vx === 0` à l'image suivante. `ACCEL_SOL = 0`, comme *Contra* : « ni accélération, ni décélération, ni friction, ni sous-pixel horizontal » |
| C9 | Contrôle aérien | identique au sol : même `vx` en l'air qu'au sol. C'est une décision, pas un oubli — *Celeste* met `AirMult = 0,65`, et un run-and-gun n'en veut pas |
| C10 | Cadence de tir | `CADENCE = 8` images (7,5 tirs/s) : maintenir le bouton 80 images produit exactement **10** projectiles, pas 9, pas 11 |
| C11 | Verrouillage de direction | verrou tenu, la direction visée ne change pas quelle que soit la croix ; verrou relâché, elle reprend la croix **à l'image suivante**, pas deux plus tard |
| C12 | Huit directions, exhaustif | les 16 combinaisons de la croix (2⁴) donnent une direction définie ; 8 valeurs distinctes en sortie, le neutre reprenant la dernière. **Aucune `atan2`** : le test vérifie que les diagonales valent `(181, 181)` en Q24.8 — 0,7071 × 256 — donc qu'elles viennent bien de la table |
| C13 | Hitstop local | 3 images sur la victime : `x`, `y`, `vx`, `vy` identiques pendant 3 ticks ; l'attaquant, lui, avance. Le plancher perceptible est de **1,2 image** (20 ms), donc 2 ne se sent presque pas et 3 est le premier chiffre honnête |
| C14 | Invulnérabilité de réapparition | `INVULN = 120` images (2 s) pendant lesquelles aucun contact ne retire de vie ; **à la 121ᵉ**, le contact tue. Clignotement 4 images allumé / 4 éteintes — décoratif, donc hors somme de contrôle |
| C15 | Un coup tue | hors invulnérabilité, un contact fait passer à l'état mort en une image. Pas de points de vie, pas de recul au dégât |
| C16 | Grenade en arc | `V0 = (896, -1280)` en Q24.8 (3,5 ; −5,0 px/img), mèche **90 images**, rebond ×0,4. Portée au sol **119 px ± 1**, apogée **42 px ± 1**, et la trajectoire est symétrique à gauche et à droite au pixel près |
| C17 | Grenades comptées | 10 par vie, remises à 10 à la mort, jamais 11 |

#### `ennemis.test.ts` — la machine à états

L'état est un entier, jamais un pointeur de fonction : c'est ce qui rend la
machine énumérable, donc **testable exhaustivement**. C'est le bénéfice concret
de la décision, et le test qui suit est celui qui le fait payer.

| # | Cas | Valeur attendue |
|---|---|---|
| E1 | Exhaustivité | pour chaque couple (état, évènement) du produit cartésien, la table donne un état d'arrivée **ou** une absorption explicite. Aucun `undefined`, aucun `default:` silencieux |
| E2 | Accessibilité | tout état déclaré est atteignable depuis l'état initial en un nombre fini de transitions. Un état inatteignable est du code mort, et il ment sur ce que fait l'ennemi |
| E3 | Terminaison | l'état « mort » est absorbant : aucun évènement n'en sort |
| E4 | Un ennemi mort ne tire pas | après passage en « mort », zéro projectile émis sur 600 ticks |
| E5 | Télégraphe, plancher | pour chaque archétype, le nombre d'images entre l'entrée en état « annonce » et l'ouverture de la hitbox est **≥ 20** (330 ms). Le temps de réaction humain mesuré est de 200 à 265 ms, soit **12 à 16 images** ; 20 est la marge, et c'est un test, pas une intention |
| E6 | Récupération ≥ annonce | le nombre d'images entre la fermeture de la hitbox et le retour en état neutre est **≥** celui de l'annonce. Une attaque sans récupération est imparable quelle que soit la longueur de son télégraphe |
| E7 | Télégraphe, non interruptible par soi-même | recevoir un dégât pendant l'annonce ne raccourcit pas l'annonce |
| E8 | Recul à l'impact | 2 à 3 px/image, amorti sur exactement **6 images**, puis `vx` de recul à 0 |
| E9 | Aucune fonction transcendante dans la visée | l'ennemi qui tire de loin choisit sa direction dans **la même table de 8** que le joueur. Le test compare les deux sorties pour un même vecteur |
| E10 | Le tirage aléatoire n'est pas biaisé | l'IA utilise `(alea16 × max) >>> 16`, jamais un modulo. Sur 100 000 tirages à `max = 3`, l'écart entre le seau le plus rempli et le moins rempli est < 1 % |
| E11 | La distance se teste en bande X | pas de distance euclidienne, donc **pas de `Math.sqrt` dans l'IA** et pas de racine à comparer. Le test vérifie qu'un ennemi 200 px au-dessus mais 10 px à côté est considéré comme « proche » |
| E12 | L'état tient dans l'instantané | pour chaque archétype, faire un `instantane` en plein milieu de **chaque** état puis `restaurer` redonne le même comportement sur les 60 ticks suivants. **Ce test est la vraie justification de la décision « un entier plutôt qu'un pointeur de fonction »** : un pointeur n'est pas sérialisable, et ce test échouerait |
| E13 | Purge par la gauche | un ennemi qui sort de l'écran au-delà de `camera.x - 64` est détruit **et** décrémente le compteur de vagues. Sans le second membre, une arène ne se déverrouille jamais et le couloir devient infranchissable — c'est le blocage de progression le plus fréquent du genre |

#### `partition.test.ts` — le couloir

| # | Cas | Valeur attendue |
|---|---|---|
| S1 | Déclenchement | la vague de la colonne `X` apparaît au tick où le **bord droit de la caméra** franchit `X`, pas un tick avant. Les ennemis apparaissent à **40 px** au-delà du bord, jamais dans le champ |
| S2 | Curseur monotone | la liste des déclencheurs est triée, le curseur ne recule pas : **une comparaison par image**, quel que soit le nombre de vagues. Le test vérifie le coût, pas seulement le résultat |
| S3 | Non-rejeu | revenir en arrière puis repasser `X` ne redéclenche pas la vague |
| S4 | La caméra ne recule pas | `camera.x = max(camera.x, camera.x_precedent)` par section. Le test recule le joueur de 200 px et vérifie que la caméra n'a pas bougé — sans quoi S1 et S3 sont contournables |
| S5 | Zone morte | le joueur peut parcourir **96 px** (25 % de 384, ou l'équivalent proportionnel à 320×180 une fois la résolution tranchée) sans que la caméra bouge d'un pixel |
| S6 | Déverrouillage d'arène | quand la dernière vague est morte, le verrou s'ouvre après exactement **30 ticks**, et le silence entre deux vagues (`grace`) vaut **45 ticks** |
| S7 | Budget | sur `couloir-60` joué en entier, le nombre d'entités vivantes ne dépasse jamais **60**, et jamais plus de **3 archétypes** simultanés — au-delà, le rapport 03 mesure que la scène devient illisible |
| S8 | Terminaison | `couloir-60` atteint la fin du couloir en ≤ 1 800 ticks. Un couloir infranchissable est le seul bug de niveau qu'un test peut attraper, et il se produit dès qu'une vague ne se vide pas |
| S9 | Le couloir est une donnée | la partition se charge depuis un texte ; un texte invalide **lève**, il ne se répare pas en silence. Le sol est en RLE (`[[xDebut, xFin, rangee]]`), un trou vaut `-1` |
| S10 | Empreinte du niveau | la somme FNV-1a du fichier de partition est écrite dans l'en-tête du rejeu. Rejouer un journal contre un niveau modifié **refuse de partir** au lieu de diverger silencieusement au bout de 400 ticks |

#### `determinisme.test.ts` — la propriété qui paie tout le reste

| # | Cas | Valeur attendue |
|---|---|---|
| D1 | Rejeu simple | deux `rejouer(SCENARIOS['couloir-60'])` donnent des `Int32Array` identiques mot à mot |
| D2 | Instantané au milieu | `instantane` au tick 900, `restaurer`, rejouer les 900 restants → même somme que le rejeu direct |
| D3 | Instantané à chaque tick | sur 300 ticks, `restaurer(instantane(sim))` puis un `step` donne le même état qu'un `step` direct. Trois cents occasions d'attraper un champ oublié dans l'instantané |
| D4 | Ordre d'itération | l'ordre de mise à jour des entités ne dépend d'aucun `Map` ni `Set` d'objets ; le retirer et le remettre dans un ordre différent ne change pas la somme |
| D5 | Zéro allocation par tick | 1 000 `step` d'affilée n'augmentent pas la longueur des tableaux d'entités : le bassin est fixe. Un `push` dans `step` finit en pause du ramasse-miettes visible à l'écran |
| D6 | Les entrées suffisent | deux simulations créées avec la même graine et nourries du même journal convergent, même si l'une a été créée 5 secondes après l'autre. Aucune horloge ne rentre dans `step` |
| D7 | Divergence localisable | `premiereDivergence` sur deux traces truquées rend bien le tick fautif. L'outil de débogage se teste aussi, parce qu'on ne s'en sert que le jour où tout va mal |

#### `somme.test.ts` — **la somme de contrôle sur 10 000 ticks**

Deux rapports la réclament avant le troisième jour de code. Elle est écrite **le
premier jour** et rendue bloquante **au soir du deuxième**.

```ts
/**
 * La somme d'or.
 *
 * Ce nombre n'a pas de sens en soi : il vaut par le fait qu'il ne change pas.
 * S'il change, la simulation a changé — et c'est au commit qui le change de
 * dire pourquoi, pas au prochain qui débogue une désynchronisation de
 * l'apprendre.
 *
 * Pour le régénérer volontairement : `npm run gel:somme`. Le commit doit alors
 * porter en corps de message la ligne « somme d'or : <ancienne> → <nouvelle>,
 * parce que … ».
 */
const SOMME_OR_10K = 0x00000000; // gelée au premier commit vert de J1

it('10 000 ticks de chaos-10k donnent toujours la même somme', () => {
  expect(rejouer(SCENARIOS['chaos-10k']).somme).toBe(SOMME_OR_10K);
});
```

Trois précisions qui font la différence entre une somme utile et un test qui
gêne :

- **Elle tourne 10 000 ticks, pas 600.** Une désynchronisation d'arrondi
  n'apparaît pas en dix secondes de jeu ; c'est précisément sa nature. Le prix
  est nul : 90 ms de ticks plus 41 ms de sommes, mesurés, contre un budget de
  5 000 ms.
- **La somme est prise à chaque tick, pas seulement à la fin.** La trace
  complète tient dans un `Int32Array` de 40 Ko. Quand la somme finale bouge,
  `premiereDivergence` donne le tick fautif en une seconde au lieu d'une
  bissection à la main sur 10 000 ticks.
- **Elle est aussi un `check:` autonome.** `npm run check:determinisme` la
  relance hors vitest, en moins d'une seconde, ce qui la rend utilisable comme
  crochet de pré-commit sans rendre le commit pénible.

### Ce qui ne se teste **que** dans un navigateur

Trois choses, et il faut l'admettre au lieu de les tester mal :

1. **Le temps d'image réel** — `check:fps`, Playwright, et un vrai appareil pour
   la porte J+2. Le navigateur sans tête ment sur le GPU : en CI ce script est
   informatif, sur le téléphone de l'auteur il est bloquant.
2. **La latence entre l'appui et le pixel.** Rien dans `engine` ne la mesure, et
   c'est structurel : l'essentiel se passe après `step`. Le rapport 06 la
   décompose — 0 à 16,6 ms d'attente de trame (8,3 en moyenne), **1 à 2 trames
   de compositing (16,6 à 33,3 ms)**, 5 à 20 ms de dalle — pour un total
   réaliste de **45 à 85 ms**, dont seulement **≤ 20 ms sont sous notre
   contrôle**. La cible du jeu est **≤ 80 ms bout-en-bout**. Elle se relève à la
   caméra : filmer l'écran et la manette à 240 im/s, compter les images,
   diviser par 4. C'est une mesure de J6, pas de tous les jours — et c'est ce
   qui donne un sens à la question 9 du protocole, qui sinon mesurerait la dalle
   de l'auteur.
3. **Le son.** Web Audio n'existe pas dans Node. La seule vérification
   automatisable est que la synthèse ne charge aucun fichier, et c'est
   `check:poids` qui la fait.

---

## Le protocole de test de ressenti

Il existe pour une raison : *« c'est bien »* et *« c'est pas ouf »* ne se
comparent pas d'un jour sur l'autre, et la porte J+7 exige une comparaison.
Douze questions fermées, la même scène, les mêmes conditions, un score sur 12.

### Les conditions, identiques à chaque passation

Elles font partie du protocole autant que les questions : changer la manette
entre deux passations invalide la comparaison.

| | |
|---|---|
| Scène | `nu-30` — sol plat, trois hauteurs de plateforme, un trou, un mur. **Aucun ennemi.** |
| Durée | 60 secondes chronométrées, sans but annoncé |
| Résolution | 320×180 mis à l'échelle ×4, plein écran |
| Entrée | une passation au clavier, une à la manette, dans cet ordre |
| Son | actif, volume identique à chaque fois |
| Moment | jamais juste après avoir écrit le code qu'on évalue — au minimum une heure d'écart, ou après une pause |

### Les douze questions

Chacune se répond par **−1 / 0 / +1**, et chacune vise une sensation précise que
l'on peut avoir ou ne pas avoir. Le score est la somme ramenée à /12
(−1 → 0 point, 0 → 0,5, +1 → 1).

*Le démarrage et l'arrêt*
1. Quand j'appuie sur une direction, est-ce que je **pars à l'image même**, ou est-ce que je glisse d'abord ?
2. Quand je lâche, est-ce que je m'arrête **là où j'ai lâché**, ou après ?

*Le saut*
3. Est-ce que **je** décide de la hauteur du saut, ou est-ce qu'elle est décidée pour moi ?
4. Ai-je raté un saut en me sentant **volé** — j'avais appuyé — plutôt que fautif ?
5. À l'apogée, est-ce que ça traîne, ou est-ce que ça retombe comme une pierre ?
6. En l'air, quand je change de direction, est-ce que ça répond ou est-ce que je subis ?

*Le regard*
7. Est-ce que je regarde **mes pieds** ou **devant moi** ? (si je regarde mes pieds, la caméra n'anticipe pas assez)
8. Est-ce que j'ai été surpris par un bord d'écran ?

*Le tir*
9. Le premier projectile part-il **sur l'image du bouton**, ou une fraction après ?
10. Le verrouillage de direction : quand je le lâche, la direction que je récupère est-elle **celle que j'attendais** ?
11. Le son du tir arrive-t-il **avec** le projectile, ou décalé ?

*La seule question qui compte*
12. Au bout de 60 secondes sans un seul ennemi, est-ce que je m'ennuie — ou est-ce que **j'ai envie de refaire le parcours plus vite** ?

### Ce qu'on demande aux témoins, et comment

Un témoin n'est pas un deuxième auteur. On ne lui pose **pas** les douze
questions : il n'a pas le vocabulaire, et il répondra poliment. On l'observe.

**La manette froide** — 3 minutes, aucune explication, aucun commentaire, et
surtout aucune réponse à ses questions pendant la passation. On chronomètre :

| Relevé | Ce que ça mesure | Seuil d'alerte |
|---|---|---|
| Temps avant le premier saut | la lisibilité de la commande | > 10 s |
| Temps avant le premier tir | idem | > 20 s |
| Temps avant le premier tir en diagonale | la découvrabilité des huit directions | > 60 s, ou jamais |
| Nombre d'appuis sur un bouton qui ne fait rien | les attentes déçues | > 3 |
| Nombre de morts par chute avant la première réussite du même saut | la lisibilité du monde | > 4 sur un même saut |
| **La relance spontanée** | **la porte J+7** | absente |

La relance spontanée se relève **en silence** : on note l'heure, on ne propose
rien, on ne demande rien, et si le témoin repose la manette, c'est la réponse.
Poser la question (« tu veux réessayer ? ») détruit la mesure — c'est pour ça
que le rapport 10 écrit « spontanément » en gras.

**La vidéo image par image** — à J6 uniquement. Enregistrer 30 secondes à
60 im/s, et compter à la main : la durée du hitstop, le nombre d'images entre
l'appui et le projectile, le nombre d'images du télégraphe. Aucun ressenti ne
distingue 2 images de 4 ; l'image par image, si.

### La règle de la passe

C'est elle qui rend la porte « troisième passe » opérable.

1. **Un paramètre par itération.** Toucher deux paramètres à la fois, c'est
   perdre l'information de ce qui a marché.
2. **Chaque itération fait une ligne** dans `docs/journal-reglage.md` :

   | Date | Passe | Poste | Paramètre | Avant | Après | La phrase de ressenti qui l'a motivé |
   |---|---|---|---|---|---|---|
   | 2026-08-18 | 1 | saut | `COYOTE` | 4 | 6 | « j'avais appuyé et il n'a pas sauté » (question 4 à −1) |

3. **Une passe converge** si la question correspondante du protocole passe de
   −1 ou 0 à **+1**, et **y reste à la passe suivante**. Sinon elle ne converge
   pas — et c'est un fait relevé, pas une appréciation.
4. **Trois passes non convergentes sur un même poste** → le poste est **gelé**
   à la valeur qui a donné le meilleur score, la ligne est écrite dans le
   journal avec la mention `GELÉ`, et on passe à autre chose. On ne le rouvre
   pas dans ce prototype.
5. **Deux postes gelés** → le jeu ne converge pas : porte de sortie.

---

## Les scripts `check:*`

```json
{
  "scripts": {
    "test": "vitest run --dir packages/engine",
    "typecheck": "tsc --noEmit -p packages/engine && tsc --noEmit -p packages/client",
    "check": "npm run typecheck && npm run check:entetes && npm run check:purete && npm run check:transcendantes && npm run check:nom && npm run test && npm run check:determinisme && npm run check:tick && npm run build && npm run check:poids",
    "check:entetes": "node scripts/check-entetes.mjs",
    "check:purete": "node scripts/check-purete.mjs",
    "check:transcendantes": "node scripts/check-transcendantes.mjs",
    "check:nom": "node scripts/check-nom.mjs",
    "check:determinisme": "vite-node scripts/check-determinisme.ts",
    "check:tick": "vite-node scripts/check-tick.ts",
    "check:poids": "vite-node scripts/check-poids.ts",
    "check:fps": "vite-node scripts/check-fps.ts",
    "gel:somme": "vite-node scripts/gel-somme.ts"
  }
}
```

L'ordre de `check` est délibéré : **du moins cher au plus cher**, et le `build`
en avant-dernier. Une faute d'en-tête doit échouer en 200 ms, pas après une
compilation. Chaque script suit la forme de `Wolfenstom3D/scripts/check-rng.ts` :
une fonction `check(label, passed, detail)`, un compteur `failures`, et
`process.exit(failures === 0 ? 0 : 1)`.

### `check:purete` — l'`engine` ne connaît pas son hôte

Périmètre : `packages/engine/src/**/*.ts`, tests inclus.

| Motif refusé | Pourquoi |
|---|---|
| `pixi`, `PIXI` | la frontière `DrawCommand` |
| `document`, `window`, `navigator`, `localStorage` | pas d'hôte |
| `requestAnimationFrame` | la boucle appartient au `client` |
| `Math.random` | R133 |
| `Date.now`, `performance.now`, `new Date` | aucune horloge dans `step` |
| `fetch`, `XMLHttpRequest`, `WebSocket` | pas une ligne de réseau |
| `import` d'un chemin qui sort de `packages/engine/src` | isolement |
| `dependencies` non vide dans `packages/engine/package.json` | zéro dépendance, comme `@yamstom/engine` |
| `for…in` | l'ordre d'énumération réordonne les clés numériques |
| `Object.keys` sur des identifiants numériques | même raison |
| `.sort(` sans comparateur | l'ordre par défaut est lexicographique, et sur des égalités il dépend du comparateur — le ciblage doit départager par identifiant croissant |
| itération sur un `Map` ou un `Set` **d'objets** | l'ordre d'insertion est garanti par la spec, mais l'identité des objets ne l'est pas d'un rejeu à l'autre |
| un paramètre nommé `dt`, `delta` ou `elapsed` dans `step` | la décision la plus structurante du projet, vérifiée mécaniquement |
| une des douze valeurs de `reglages.ts` écrite en dur ailleurs | la treizième règle, celle qui rend l'arbitrage de J1 durable |

Une exemption unique, explicite et commentée : `scripts/check-fps.ts` importe
les scénarios ; il ne vit pas dans `engine`.

Le tremblement d'écran, le hitstop décoratif, les particules et le clignotement
d'invulnérabilité **ne sont pas dans la simulation**, donc pas dans l'état, donc
pas dans la somme de contrôle. C'est une règle de rangement autant qu'une règle
de déterminisme : un effet qui entre dans l'état est un effet qu'on ne pourra
plus régler sans casser la somme d'or.

### `check:transcendantes` — les fonctions interdites

Périmètre : **tout le dépôt**, `engine` et `client`. Le pantin du domaine 04 est
la première tentation d'écrire un `Math.cos`, et il vit dans le `client`.

Refusés : `Math.sin`, `Math.cos`, `Math.tan`, `Math.asin`, `Math.acos`,
`Math.atan`, `Math.atan2`, `Math.pow`, `Math.exp`, `Math.expm1`, `Math.log`,
`Math.log2`, `Math.log10`, `Math.log1p`, `Math.hypot`, `Math.cbrt`, `Math.sinh`,
`Math.cosh`, `Math.tanh`, et l'opérateur `**`.

Autorisés, et la liste est fermée : `Math.abs`, `Math.min`, `Math.max`,
`Math.floor`, `Math.ceil`, `Math.round`, `Math.trunc`, `Math.sign`, `Math.imul`,
`Math.sqrt`. `Math.sqrt` est dedans parce qu'ECMA-262 l'impose bit-exact — c'est
la correction que la recherche a apportée au brief, et elle vaut d'être écrite
dans le script en commentaire, sans quoi quelqu'un la retirera « par prudence ».

Le script double la règle ESLint plutôt que de la remplacer : ESLint attrape à
l'écriture, `check:` attrape ce qui aurait contourné la règle (un
`Math['s'+'in']`, un fichier hors périmètre du lint).

**Une seule exemption, et elle est nommée :** le fichier qui **engendre** les
tables d'angles a le droit d'utiliser `Math.cos` — il tourne hors du jeu, son
résultat est un tableau d'entiers versionné, et le jeu ne lit que le tableau. Le
script vérifie que cette exemption ne couvre qu'un chemin, `scripts/gen-tables.ts`,
et que ce fichier n'est importé par personne.

### `check:poids` — le budget de poids

| Vérification | Seuil | D'où sort le chiffre |
|---|---|---|
| Somme des `.js` du premier écran, brotli `-q 11` | ≤ 250 Ko | PixiJS **en construction sur mesure** 84 Ko + code du jeu 40 à 60 Ko = 124 à 144 Ko mesurés. Le double, en marge |
| Tout ce qui part sur le réseau au premier écran, brotli | ≤ 400 Ko | le rapport 06 estime 215 à 275 Ko ; à 1,5 Mbit/s en 4G, 400 Ko font 1,5 s, et l'écran-titre doit tenir sous 2 s |
| Fichiers `.png .jpg .jpeg .gif .webp .svg .mp3 .wav .ogg .ttf .woff .woff2` dans `dist/` | **0** | zéro asset, c'est la décision qui divise le budget d'art par cinq |
| Nombre de requêtes au premier écran | ≤ 6 | |

Un piège nommé, parce qu'il se referme silencieusement : **PixiJS coûte 84 Ko
en brotli s'il est construit sur mesure, et 137 Ko à l'usage courant.** L'écart
est un `import` distrait. `check:poids` est le seul endroit qui le verra, et il
le verra à J4 — d'où sa place dans le critère de passage de cette journée-là.

La ligne « zéro asset » n'est pas une coquetterie : c'est la décision qui fait
passer le budget d'art de 170 heures à 35, et c'est le seul endroit du dépôt où
elle est vérifiée. Le jour où quelqu'un dépose un PNG « en attendant », ce
script est ce qui l'arrête.

### `check:tick` — le budget de calcul, sans navigateur

Rejoue `couloir-60` en mesurant chaque `step` au `process.hrtime.bigint()`,
après 200 ticks de chauffe.

| Grandeur | Budget |
|---|---|
| p50 | ≤ 300 µs |
| p95 | ≤ 800 µs |
| p99 | ≤ 1 500 µs — le plafond de simulation du rapport 06 |
| pire tick | ≤ 3 000 µs |
| entités vivantes, crête | ≤ 60 |

Les budgets sont à ×33 de la mesure de référence (9 µs pour 200 entités). Un
`check:` qui se déclenche pour 20 % de dérive devient un `check:` qu'on
désactive ; celui-ci ne se déclenche que si quelque chose est franchement
cassé — une allocation dans la boucle chaude, une collision en O(n²) oubliée,
un `JSON.stringify` égaré.

### `check:fps` — les images par seconde sur un scénario scripté

Playwright, Chromium, `dist` servi en local, `?mesure=1&scenario=couloir-60`.
La page rejoue le scénario **avec ses entrées scriptées** — c'est ce qui rend la
mesure comparable d'un jour sur l'autre, là où jouer soi-même ne l'est pas.

| Grandeur, sur 1 800 images | Budget |
|---|---|
| p50 du temps d'image | ≤ 16,7 ms |
| p95 | ≤ 20,0 ms |
| pire image | ≤ 50,0 ms |
| images tombées | ≤ 1,0 % |

Deux régimes, et il faut les distinguer honnêtement :

- **En CI**, sans tête, sans GPU : le script s'exécute et **écrit ses chiffres**,
  mais ne fait jamais échouer la CI. Un navigateur sans tête ne mesure pas le
  GPU d'un téléphone ; prétendre le contraire donnerait une porte fausse dans
  les deux sens.
- **À la main**, sur la machine puis sur le téléphone de l'auteur, connecté en
  débogage distant : **bloquant**. C'est ce relevé-là, et lui seul, qui arme la
  porte J+2. Il se refait à J6.

### `check:nom` et `check:entetes`

`check:entetes` est repris tel quel de `Wolfenstom3D`. `check:nom` vérifie
trois choses du kit de conformité du rapport 11, et coûte trente lignes :

1. le nom de travail n'apparaît en dur qu'à un seul endroit, `packages/engine/src/nom.ts` ;
2. aucun nom d'éditeur, de série ou de personnage existant n'apparaît hors de `docs/` ;
3. `index.html` ne contient aucun nom de genre ni de série dans ses balises `meta` — le seul angle de parasitisme réellement caractérisable, pour un gain nul.

---

## Les portes de sortie

Cinq portes. Chacune a **une mesure**, **un seuil**, **un outil** et **une
personne**. Une porte sans mesure est un vœu ; le rapport 10 dit que personne ne
les écrit jamais, et que c'est pour ça qu'on s'entête.

### Porte 1 — J+2, la performance

**Ce qui la déclenche :** au soir de J2, quand le rectangle court et saute dans
le couloir, avant d'écrire une ligne du domaine 03.

**La mesure exacte :** `npm run check:fps` sur `couloir-60`, 60 entités,
1 800 images, exécuté **sur le téléphone de l'auteur** via débogage distant —
pas sur un émulateur, pas sur la machine de développement. Un seul relevé, le
premier ; on ne relance pas jusqu'à obtenir un bon chiffre.

**Le seuil :** p50 ≤ 16,7 ms **et** p95 ≤ 20,0 ms **et** pire image ≤ 50,0 ms
**et** images tombées ≤ 1,0 %.

**Les deux replis, dans cet ordre, avant d'envisager l'arrêt :**
1. résolution interne à 256×144 au lieu de 320×180 (−36 % de pixels) ;
2. plafond d'entités à 40 au lieu de 60.

Chaque repli se mesure à nouveau, avec le même protocole. **Si les deux replis
cumulés ne suffisent pas : arrêt.** Un run-and-gun à 40 images par seconde
irrégulières n'est pas un run-and-gun.

**Qui :** l'auteur. **Quand :** au soir de J2, et le relevé s'écrit dans
`docs/verdict.md` même s'il passe.

### Porte 1 bis — J+2, le déterminisme

**La mesure :** `check:determinisme` est vert sur `main`, et la somme d'or est
figée depuis au moins un commit.

**Le seuil :** vert. **Qui :** la CI, automatiquement, sur chaque pousse.

**Ce qui se passe si elle est rouge :** J3 ne commence pas. Deux rapports
réclament cette somme avant le troisième jour de code, et la raison est brutale :
après J3, la simulation contient assez de code pour qu'une désynchronisation
prenne une journée à localiser, contre dix minutes avec une somme par tick.

### Porte 2 — J+7, « pas agréable même sans ennemis »

C'est l'arrêt le moins cher du projet, et le plus utile. Il ne regarde ni les
ennemis, ni le pantin, ni le son.

**La mesure exacte, trois relevés :**
1. **Le score du protocole** des trente secondes nues, passé par l'auteur sur
   `nu-30`, clavier puis manette : **≥ 8 / 12**.
2. **La progression** : le score de J7 est **strictement supérieur** à celui
   relevé à J3. Un score qui stagne malgré trois passes dit que le réglage
   n'attrape pas le problème.
3. **La relance spontanée** : **2 témoins sur 2** relancent une partie sans
   qu'on le leur demande, dans les 5 minutes qui suivent leur première mort.
   Relevé en silence, à la montre.

**Le seuil :** les trois, cumulativement. Un score de 11/12 avec zéro relance ne
passe pas — c'est même le cas le plus informatif du protocole, parce qu'il dit
que l'auteur s'est habitué à son propre jeu.

**Qui :** l'auteur pour les scores ; les deux témoins **sans le savoir** pour la
relance. Les témoins ne doivent pas savoir qu'une décision dépend d'eux.

**Ce qui se passe si elle casse :** arrêt. Rien de ce qui vient après — ennemis,
boss, armes, art — ne rattrape un déplacement qui n'est pas agréable.

### Porte 3 — J+10, la dérive

**La mesure exacte, deux compteurs :**
1. `git log --format=%ad --date=short | sort -u | wc -l` > **10**. On compte les
   **dates distinctes avec au moins un commit**, pas les jours de calendrier :
   le rythme de ce projet est fait de salves, et compter en calendrier
   condamnerait le projet pour avoir attendu un week-end.
2. La liste de contrôle des douze lignes n'est pas à **12/12**.

**Le seuil :** l'arrêt se déclenche si **le premier compteur dépasse 10 alors
que le second n'est pas à 12/12**. Fini en 11 jours n'est pas la même chose que
pas fini en 11 jours ; c'est la combinaison qui compte.

**Qui :** l'auteur, la commande est dans `docs/verdict.md` pour qu'elle ne se
discute pas.

**Le raisonnement, repris du rapport 10 :** le poste le plus prévisible du
projet aurait débordé de 40 %. Tout ce qui suit — contenu, boss, équilibrage —
est moins prévisible, donc dérivera d'autant ou plus.

### Porte 4 — la troisième passe de réglage

**La mesure exacte :** dans `docs/journal-reglage.md`, un même poste (le saut,
la course, la caméra, le tir, le hitstop, le télégraphe, la grenade) compte
**trois passes** sans que la question correspondante du protocole soit passée à
+1 et y soit restée.

**Le seuil, en deux temps :**
- **un poste** en troisième passe non convergente → **gel** du poste à sa
  meilleure valeur, mention `GELÉ` au journal, on avance. Ce n'est pas un arrêt.
- **deux postes gelés** → **arrêt**. Le jeu ne converge pas.

**Qui :** l'auteur, à la lecture du journal, à la fin de J6 et à la fin de
chaque jour de la réserve J8–J10.

**Pourquoi le seuil est à deux et pas à un :** un poste qui résiste est normal —
le rapport 10 chiffre 3 jours de réglage pour le seul contrôle du personnage, et
le prototype n'en achète que 1,2. Deux postes qui résistent, en revanche, ne
sont plus un problème de paramètre : c'est que le modèle est mauvais.

### Porte 5 — le signal froid

**La mesure :** `git log -1 --format=%ad` — **21 jours** sans commit.

**Le seuil :** dépassé, le projet est mort quoi qu'en dise l'envie.

**Qui :** personne n'est là pour le vérifier, et c'est le problème. La parade :
la ligne `GAMES.md` du prototype porte la date de son dernier commit, et le
verdict de J7 fixe la date de relecture à J+21.

### Ce que les portes ne regardent pas

Écrit ici pour qu'on n'invente pas de porte en cours de route : le nombre de
lignes, le nombre de commits, le nombre de fonctionnalités, la ressemblance avec
un jeu existant (c'est un test de conformité de J4, pas une porte de sortie), et
l'avis de qui n'a pas joué.

---

## Ce qu'on publie le soir du septième jour

**Dans les deux issues, un commit `verdict:` existe le soir de J7.** Le projet
ne reste pas en suspens. C'est la règle la plus courte de cette spécification et
c'est la seule qui ne souffre aucune exception.

### Si les portes passent — 🟡 chantier

1. **`GAMES.md`** — une ligne dans le tableau, statut `🟡 en chantier` :

   | TBP-009 | **Rafalotom**, run-and-gun solo | 🟡 en chantier | `Rafalotom/` | https://rafalotom.tombp.fr | [Tomi-Tom/Rafalotom](https://github.com/Tomi-Tom/Rafalotom) |

2. **`hub/src/data/games.ts`** — l'entrée correspondante, `status: 'wip'`,
   `url` renseignée (le prototype est jouable, il est juste inachevé),
   `genre: 'ACTION / RUN-AND-GUN'`, `players: '1 JOUEUR'`, `art: 'bolt'`. Le
   `blurb` dit **ce que c'est**, et dit qu'il est inachevé : un chantier annoncé
   n'est pas une déception, un chantier caché en est une.
3. **`docs/verdict.md`** — une page : les relevés des cinq portes, le score du
   protocole à J3 et à J7, le journal de réglage résumé, et **ce qu'on ferait
   ensuite** si l'on continuait (le palier 1 du rapport 10, et le véhicule en
   premier ajout).
4. **La date de relecture à J+21**, écrite en toutes lettres dans le verdict :
   c'est ce qui arme la porte 5.

### Si une porte casse — la décision d'arrêt, écrite

1. **`IDEES.md`** — une section nouvelle, cinq à dix lignes, sous un titre
   sans détour : `### Rafalotom — arrêté au prototype`. Elle contient :
   - la date, et la porte qui a cassé ;
   - **la mesure exacte** qui l'a fait casser, avec son chiffre. « Ce n'était
     pas assez agréable » n'est pas une entrée de `IDEES.md` ; « score de
     6/12 au protocole des trente secondes nues, zéro relance spontanée sur
     deux témoins » en est une ;
   - ce qu'on garde et qui est réutilisable tel quel : l'ossature Q24.8, le
     rejeu par journal d'entrées, les huit `check:*`, le pantin engendré par
     code — c'est-à-dire la brique « temps réel » que `IDEES.md` réclame depuis
     le début pour Tetristom, Snaketom et Coursetom ;
   - ce qu'on fait à la place, nommé : **Navalotom**, puis Morpiotom.
2. **`docs/verdict.md`** — la même chose en détail, avec les relevés.
3. **Le prototype reste en ligne** en 🟡 chantier, avec la mention de son
   arrêt dans le `blurb`. Le rapport 10 le dit : on le garde comme curiosité.
   Un prototype arrêté et visible coûte zéro et vaut mieux qu'un dossier mort
   sur un disque.
4. **Aucune promesse de reprise.** Pas de « à reprendre plus tard » : c'est la
   formule qui a tué le poste coopératif dans tous les projets cités par le
   rapport 10.

### Ce qui n'est jamais une issue acceptable

- Ne rien écrire et laisser le dossier tel quel.
- Prolonger d'une semaine « parce qu'on y est presque ». La réserve est à
  10 jours, elle est écrite, et elle est réservée au réglage.
- Publier en 🟢 jouable. Le prototype vertical n'est pas un jeu fini, et le
  statut 🟡 existe exactement pour ça.

---

## Ce qui est hors périmètre du prototype

| Hors périmètre | Où ça se brancherait |
|---|---|
| Tests d'intégration navigateur systématiques (Playwright dans la CI) | Au palier 1, quand il y a des menus, des transitions et des sauvegardes — la partie que Derek Yu appelle « the grind », et la seule qu'un test de bout en bout paie vraiment |
| Tests de non-régression par rejeu vidéo | Palier 1 : la rejouabilité déterministe rend presque gratuit un « ce rejeu doit toujours finir avec ce score », mais il faut d'abord un score |
| Bancs d'essai continus avec suivi historique | Palier 1. À 7 jours, `check:tick` avec des budgets larges suffit |
| Couverture de code | Jamais dans ce projet. Le rapport de couverture d'un moteur pur est toujours bon et n'apprend rien ; les tests ci-dessus visent des comportements nommés |
| Tests multi-navigateurs | Palier 1, et seulement Safari — c'est le seul qui surprend |
| Le spike de netcode de 3 jours et ses deux mesures d'une demi-journée | Palier 2, et **jamais** avant que le prototype ait passé sa porte J+7. Les deux mesures (aller-retour réel vers le Durable Object sur 1 000 échantillons ; comptage des messages WebSocket au plafond gratuit) sont déjà spécifiées par le rapport 10 |
| Tests de coopératif, de désynchronisation, de rejeu croisé | Palier 2. Le tableau de joueurs et la somme de contrôle par tick sont posés dès J1 précisément pour que ce jour-là ne coûte pas une réécriture |
| Toute mesure d'audience, de rétention, de session médiane | Palier 1 → 2. À 7 jours il n'y a rien à mesurer et deux témoins suffisent |

---

## Ce dont je dépends

Ce que j'attends de chaque domaine, et **la date**. Un contrat sans date ne
tient pas un plan.

**Du domaine 01 (ossature) — le plus contraignant, et il est au chemin critique.**
- **À 12 h le J1 :** les signatures `Simulation`, `MasqueEntrees`,
  `creerSimulation`, `instantane`, `restaurer`, publiées même avec des corps
  vides. Les cinq autres domaines écrivent leurs tests contre elles l'après-midi.
- **Au soir de J1 :** `step(entrees)` sans `dt`, l'état intégralement dans
  `etat: Int32Array` (rien dans une clôture, rien dans un `Map`),
  `instantane`/`restaurer` complets, et le PRNG à graine. **Si un seul champ de
  l'état vit hors de `etat`, D3 échoue et la somme d'or ne vaut rien.**
- **Une garantie, pas une intention :** `step` n'alloue pas. Le test D5 la
  vérifie ; c'est à 01 de la tenir.

**Du domaine 02 (entités, collisions) — au chemin critique.**
- Toutes les constantes du § « Les valeurs de départ » **exportées depuis
  `reglages.ts`**, nommées, pas enfouies dans un corps de fonction : les tests
  P4 à P10 les lisent, `check:purete` interdit de les recopier ailleurs, et un
  réglage doit se faire à un seul endroit — sans quoi les trois passes de J3,
  J5 et J6 deviennent une chasse au trésor.
- L'ordre de résolution X puis Y, **figé et commenté**. Le test P8 le fige ; s'il
  change un jour, c'est une décision, pas un effet de bord.
- Le balayage au pixel pour tout ce qui va vite. Mesuré à 0,00141 ms par image :
  il n'y a aucune raison de s'en priver, et P7 en dépend.

**Du domaine 03 (personnage) — au chemin critique.**
- Coyote time, mémorisation d'entrée, hitstop et invulnérabilité implémentés
  comme des **compteurs entiers décrémentés dans `step`**, jamais comme des
  minuteries en millisecondes. C1 à C7 et C13 à C14 testent les bornes au tick
  près ; une minuterie en millisecondes les rend intestables.
- La table des huit directions **exportée**, pour que C12 et E9 vérifient
  qu'elle est bien la seule source de vérité de la visée — chez le joueur comme
  chez l'ennemi.
- La liste des postes réglables, nommée une fois pour toutes, parce que c'est
  l'unité de comptage de la porte 4 : `saut`, `course`, `camera`, `tir`,
  `hitstop`, `telegraphe`, `grenade`.

**Du domaine 04 (pantin) — hors chemin critique, 0,8 j de mou.**
- **Aucune écriture dans `engine`.** Le pantin lit l'état et produit des
  `DrawCommand`. `check:purete` le garantit dans un sens ; c'est 04 qui doit ne
  pas essayer dans l'autre.
- Les tables d'angles **engendrées hors ligne** par `scripts/gen-tables.ts`, et
  versionnées en entiers. C'est la seule exemption de `check:transcendantes`, et
  elle ne couvre qu'un fichier, qui n'est importé par personne.
- La capture pour le test des silhouettes côte à côte, disponible à J4.

**Du domaine 05 (ennemis, partition) — au chemin critique.**
- L'état de chaque archétype est un entier, et **la table des transitions est
  exportée** : sans elle, E1 et E2 ne sont pas écrivables, et l'exhaustivité est
  le seul intérêt d'avoir choisi un entier.
- Le nombre d'images de chaque télégraphe, exporté et nommé. E5 vérifie le
  plancher de 20.
- La partition du couloir en texte, chargeable depuis `engine`, avec le tick de
  fin de `couloir-60` tenant en 1 800 images.

**Du domaine 06 (rendu, audio) — hors chemin critique, sauf 06a.**
- **06a, deux heures au soir de J1 :** un rectangle plein, la caméra, la mise à
  l'échelle par entiers. Rien d'autre. Ce n'est pas du confort, c'est ce qui
  rend J2 débogable.
- `window.__rafalotom.mesurer(nom)` derrière `?mesure=1`, disponible **au soir
  de J2** : sans lui, la porte J+2 n'a pas d'outil et devient un avis.
- **La boucle ne démarre pas sous `<StrictMode>`, ou elle démarre une seule
  fois.** React 19 invoque les effets deux fois en développement : une boucle
  lancée dans un `useEffect` tourne alors en double, et `check:tick` ne le verra
  jamais parce qu'il ne passe pas par React. C'est le piège de J1 dont le coût
  se paie à J6, quand on cherche pourquoi le jeu « va trop vite » un jour sur
  deux.
- Le HUD via `useSyncExternalStore` à **≤ 10 Hz**, jamais à 60. Un rendu de
  sous-arbre coûte 0,1 à 1 ms : à 60 Hz c'est 6 à 60 ms gaspillées par seconde,
  à 10 Hz c'est 1 à 10.
- Zéro fichier d'asset dans le build, y compris les polices. `check:poids`
  échoue sur un `.woff`, et le HUD de trois chiffres se dessine.
- La correction du `DrawCommand` : le rapport 06 le spécifie en **16.16**, alors
  que l'arithmétique du projet est en **Q24.8**. Deux formats à la frontière,
  c'est une conversion oubliée un jour sur deux. À aligner sur Q24.8 lors de
  l'arbitrage de J1.

**De tous, à chaque commit :** `npm run check` vert. Le premier commit rouge sur
`main` qu'on laisse passer est celui qui rend tous les suivants négociables.
