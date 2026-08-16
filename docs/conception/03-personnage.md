# Spécification : le personnage jouable — machine à états, réglage, visée, retour de coup

Domaine 03. Prototype vertical de **Rafalotom**.

---

## Ce que ça fait, en cinq lignes

Le personnage court sans inertie à 2 px/image, saute à hauteur variable avec
flottement au sommet, s'accroupit, vise dans huit directions par une table de
64 octets, verrouille sa direction pour viser sans marcher, tire une arme unique
à 8 images de cadence et lance des grenades en arc tabulé. Il meurt en un coup,
possède trois vies et des reprises illimitées. Son état est **un entier**, toute
son arithmétique est en **Q24.8**, et il ne connaît ni `dt`, ni `Math.random`,
ni `atan2`. Le retour de coup — hitstop local sur la victime, tremblement
d'écran — est spécifié ici mais vit pour moitié **hors** de la simulation.

---

## Les fichiers

| Chemin | Contenu |
|---|---|
| `packages/engine/src/reglages.ts` | **La table de réglage unique.** Toutes les constantes chiffrées du personnage, en Q24.8, avec la provenance de chaque valeur en commentaire. Aucune logique. Aucun autre fichier ne déclare de nombre magique. |
| `packages/engine/src/visee.ts` | `TABLE_VISEE` (64 octets), `TABLE_TIR` (11 vecteurs), `TABLE_LANCER` (11 vecteurs), `TABLE_BOUCHE` (11 décalages de bouche à feu), et `calculerVisee()`. |
| `packages/engine/src/personnage.ts` | La machine à états : `ETAT`, `CHAMP`, `pasPersonnage()`, et les sous-étapes dans l'ordre d'exécution. |
| `packages/engine/src/tir.ts` | Émission des balles et des grenades, cadence, plafonds de projectiles, intégration de l'arc de grenade, mèche et rebond. |
| `packages/engine/src/impact.ts` | Hitstop local (`gel`), invulnérabilité, mort, réapparition, émission des événements de secousse. |
| `packages/engine/src/reglages.test.ts` | Fige les constantes et leurs conséquences dérivées (hauteur de saut, durée de vol, portée de grenade). |
| `packages/engine/src/visee.test.ts` | Fige les 64 octets et le comportement du verrouillage. |
| `packages/engine/src/personnage.test.ts` | Fige la machine à états, les tolérances, les trajectoires. |
| `packages/client/src/rendu/secousse.ts` | **Hors simulation.** Modèle `trauma²`, `TABLE_BRUIT`, décalage de caméra au rendu. |
| `packages/client/src/rendu/clignotement.ts` | **Hors simulation.** Clignotement d'invulnérabilité, flash blanc, recul visuel au tir. |

Fichiers appartenant à d'autres domaines et que je ne crée pas :
`boucle.ts`, `entrees.ts`, `fixe.ts` (domaine 01) ; `entites.ts`, `boites.ts`,
`collision.ts`, `camera.ts` (domaine 02).

---

## Les types et signatures

### `reglages.ts` — l'unité

```ts
/**
 * Toute la simulation est en Q24.8 : un entier vaut 1/256 de pixel.
 * Ce n'est pas un choix esthétique, c'est la technique historique du genre
 * (la machine d'origine de 1988 est en 8.8 sur entiers) et c'est ce qui rend
 * l'instantané et la somme de contrôle triviaux.
 */
export const PX = 256 as const;

/** Conversion pour le rendu uniquement. Jamais appelée dans une règle. */
export const enPixels = (q: number): number => q >> 8;
```

### `visee.ts`

```ts
/**
 * Onze codes d'orientation. Pas d'angle, pas de flottant, pas d'`atan2` :
 * un entier et des tables indexées dessus.
 */
export const enum Orientation {
  HautDroite = 0,      // vertical, corps tourné à droite
  HautDiagDroite = 1,
  Droite = 2,
  BasDiagDroite = 3,   // en l'air uniquement
  AccroupiDroite = 4,
  AccroupiGauche = 5,
  BasDiagGauche = 6,   // en l'air uniquement
  Gauche = 7,
  HautDiagGauche = 8,
  HautGauche = 9,      // vertical, corps tourné à gauche
  BasVertical = 10,    // en l'air uniquement
}

/** Sélecteur de ligne dans TABLE_VISEE. */
export const enum LigneVisee {
  SolDroite = 0,
  SolGauche = 1,
  AirDroite = 2,
  AirGauche = 3,
}

/** 64 octets : 4 lignes × 16 combinaisons de croix. */
export const TABLE_VISEE: Readonly<Uint8Array>;

/** 11 vecteurs (vx, vy) en Q24.8, aplatis : [vx0, vy0, vx1, vy1, …]. */
export const TABLE_TIR: Readonly<Int32Array>;      // longueur 22
export const TABLE_LANCER: Readonly<Int32Array>;   // longueur 22
export const TABLE_BOUCHE: Readonly<Int32Array>;   // longueur 22

/**
 * @param nibbleCroix  bits de la croix : R | G<<1 | H<<2 | B<<3
 * @param auSol        true si le personnage a un appui
 * @param sens         +1 droite, −1 gauche (déjà figé par le verrouillage)
 */
export function calculerVisee(
  nibbleCroix: number,
  auSol: boolean,
  sens: number,
): Orientation;
```

### `personnage.ts`

```ts
/** L'état est un entier. Jamais un pointeur de fonction, jamais une chaîne. */
export const enum Etat {
  Repos = 0,
  Course = 1,
  Saut = 2,
  Chute = 3,
  Accroupi = 4,
  Touche = 5,
  Mort = 6,
}

/** Colonnes de la structure de tableaux `Int32Array`. */
export const enum Champ {
  Etat = 0,
  X = 1,              // Q24.8, centre horizontal
  Y = 2,              // Q24.8, pieds
  Vx = 3,             // Q24.8 / image
  Vy = 4,             // Q24.8 / image
  Sens = 5,           // +1 / −1 — sélecteur de ligne de visée
  Orientation = 6,    // Orientation (0..10)
  AuSol = 7,          // 0 / 1
  Coyote = 8,         // images restantes
  TamponSaut = 9,     // images restantes
  TamponTir = 10,
  TamponGrenade = 11,
  RechargeTir = 12,   // images avant le prochain tir possible
  Invuln = 13,        // images restantes d'invulnérabilité de réapparition
  Gel = 14,           // hitstop — TOUJOURS 0 sur un joueur (invariant testé)
  ChronoEtat = 15,    // images passées dans l'état courant
  Vies = 16,
  Grenades = 17,
  BallesVives = 18,
  GrenadesVives = 19,
  AmorceGrenade = 20, // images restantes d'amorce de lancer
  VerrouActif = 21,   // 0 / 1 — recopié pour l'instantané et le rendu
  FlashBouche = 22,   // images restantes de flash de bouche à feu (rendu)
}
export const NB_CHAMPS = 23;

/**
 * Un pas de personnage. Aucun `dt` : le tick EST l'unité de temps.
 * @param j     index du joueur dans la structure de tableaux
 * @param mot   entrées du tick : bits 0-7 = tenu, bits 8-15 = fronts montants
 */
export function pasPersonnage(monde: Monde, j: number, mot: number): void;
```

### Bits d'entrée — le contrat avec le domaine 01

```ts
export const enum BitEntree {
  Droite = 0, Gauche = 1, Haut = 2, Bas = 3,
  Tir = 4, Saut = 5, Grenade = 6, Verrou = 7,
}
export const MASQUE_CROIX = 0b0000_1111;
export const tenu    = (mot: number) => mot & 0xff;
export const fronts  = (mot: number) => (mot >>> 8) & 0xff;
```

---

## Les constantes

### 1. Course et gravité

Résolution interne 320×180. Personnage : boîte 12×22 px debout.
Chaque ligne donne la valeur en Q24.8 (unité brute du code), sa lecture en
px/image, et sa provenance.

| Constante | Q24.8 | Lecture | D'où ça sort |
|---|---:|---|---|
| `MARCHE` | **512** | 2,00 px/img = 120 px/s | rapport 01 § table de réglage ; 2× la valeur mesurée dans le désassemblage de 1988 (±1 px/img), calibré sur la référence 1996. Traverse les 320 px en 2,67 s |
| `MARCHE_ACCROUPI` | **256** | 1,00 px/img | moitié — rapport 01 |
| `ACCELERATION_SOL` | **0** | — | **posée, pas intégrée.** `set_player_positive_x_velocity` charge `#$01` et l'écrit directement : ni accélération, ni friction, ni sous-pixel horizontal. Tranché au jour 1 (rapport 01, piège n° 4) |
| `CONTROLE_AERIEN` | **1/1** | total | rapport 01 : l'inertie aérienne punit sans récompenser. Pas d'`AirMult` |
| `V_SAUT` | **−1368** | −5,34375 px/img | **= −18 × `GRAVITE_MONTEE`** — donc exactement 18 images de montée pleine. Cible du rapport 01 : −5,33 px/img |
| `V_SAUT_COUPE` | **−760** | −2,96875 px/img | **= −10 × `GRAVITE_MONTEE`** — 10 images de montée restantes. Donne 42 % de la hauteur maximale, cible du rapport 01 (« ≈ 19 px, soit 40 % ») |
| `GRAVITE_MONTEE` | **76** | +0,296875 px/img² | rapport 01 : +0,296. Arrondi au 1/256 supérieur pour que `V_SAUT` en soit un multiple entier |
| `GRAVITE_DESCENTE` | **122** | +0,4765625 px/img² | ×1,605 la montée — rapport 01 : ×1,6. Descente en 14 images contre 18 à la montée |
| `SEUIL_FLOTTEMENT` | **256** | \|vy\| < 1,00 px/img | modèle `HalfGravThreshold` de Celeste (40 px/s = 0,67 px/img), remonté à 1,00 pour élargir la fenêtre de correction |
| `GRAVITE_FLOTTEMENT` | `g >> 1` | ×0,5 | décalage entier, exact en Q24.8. Aucune constante séparée : **une seule gravité, divisée par deux dans la fenêtre** |
| `VY_MAX` | **2048** | 8,00 px/img = 480 px/s | rapport 01. **Plus rapide que la tuile de 16 px → balayage vertical obligatoire côté domaine 02** |
| `V_POP_MORT` | **−512** | −2,00 px/img | petit soubresaut à l'entrée dans `Touche`. Valeur de mise en scène, pas de source |

**Conséquences exactes, calculées sur la simulation discrète** (Euler
semi-implicite : `vy += g` puis `y += vy`, dans cet ordre) :

| Grandeur | Valeur mesurée |
|---|---|
| Saut plein, apex | **46,76 px** (11 970 Q24.8), atteint aux images **20-21** |
| Saut plein, temps de vol | **37 images** (0,617 s) |
| Saut plein, portée horizontale | **74 px** (37 × 2,00) — 4,6 tuiles de 16 px |
| Saut minimal (tape d'1 image), apex | **19,74 px** = **42 %** du maximum |
| Saut minimal, temps de vol | **25 images** (0,417 s) |
| Flottement — images gagnées au sommet | **+5** (37 images au lieu de 32 sans flottement) |
| Formule continue `v²/2g` (pour mémoire) | 48,1 px — **ce n'est pas la valeur du jeu**, l'écart de 2,7 px vient du demi-pas de la discrétisation |

Le fait que le rapport annonce « apex 48 px » et que le jeu en donne 46,76 est
normal et attendu : le rapport applique la formule continue, le jeu intègre par
pas. **La valeur qui fait foi est 46,76.**

### 2. Tolérances

| Constante | Images à 60 Hz | Où elle s'applique |
|---|---:|---|
| `COYOTE` | **6** | armé à la transition `Repos`/`Course`/`Accroupi` → `Chute` **et seulement si `vy ≥ 0`** (on a quitté un rebord, on n'a pas sauté). Décrémenté chaque image en l'air. Remis à 0 dès qu'un saut part |
| `TAMPON_SAUT` | **6** | armé sur le **front montant** de `Saut`, quel que soit l'état. Consommé — et remis à 0 — à la première image où `auSol \|\| coyote > 0` |
| `TAMPON_TIR` | **4** | armé sur le front montant de `Tir`. Consommé à la première image où `rechargeTir === 0` et où l'état autorise le tir |
| `TAMPON_GRENADE` | **4** | idem, consommé à la première image où `grenades > 0`, `grenadesVives < 2` et `amorceGrenade === 0` |
| `INVULN_REAPPARITION` | **120** | armé à l'entrée dans `Repos` depuis `Mort`. Décrémenté chaque image. Tant que > 0, `impact.ts` ignore toute boîte nuisible touchant le joueur |
| `CLIGNOTEMENT` | 4 on / 4 off | rendu seul : `visible = ((invuln >> 2) & 1) === 0`. Un décalage de 2 bits, pas un modulo |
| `TRANSITION_ACCROUPI` | **3** | **rendu seul.** La boîte rétrécit dès l'image 1 de l'accroupissement, le pantin met 3 images à suivre. Tolérance invisible : le joueur est protégé avant que le dessin ne le montre |
| `GEL_TOUCHE` | **2** | hitstop local, victime blessée non tuée |
| `GEL_MORT` | **3** | hitstop local, victime tuée |
| `AMORCE_LANCER` | **8** | images d'amorce de grenade, **déplacement conservé** : le lancer ne cloue jamais le joueur |
| `FLASH_BOUCHE` | **2** | rendu seul : la première image de la balle est remplacée par un disque |

Sources : `JumpGraceTime` de Celeste (0,1 s = 6 images) pour le coyote,
5 images mesurées en jeu pour la mémorisation, arrondies à 6 vers le haut ;
`NEW_LIFE_INVINCIBILITY_TIMER = #$80` (128 images) du désassemblage de 1988,
arrondi à 120 = exactement 2 s ; hitstop = plancher Vlambeer de 20 ms (1,2 image)
relevé à 2-3, raisonnement du rapport 01 et non citation.

**Pourquoi 6 images pour les deux tolérances.** La latence bout-en-bout du
navigateur — sondage manette imposé à la fréquence d'animation, composition,
écran — est estimée à 3-5 images sans avoir pu être mesurée. Six images (100 ms)
absorbe cette latence sans que le joueur perçoive un décalage. C'est une marge,
pas un cadeau.

### 3. Arme unique et grenade

| Constante | Valeur | D'où ça sort |
|---|---:|---|
| `CADENCE_DEBOUT` | **8 images** (7,5 tirs/s) | rapport 01. Maintien = automatique, **jamais de martèlement** |
| `CADENCE_ACCROUPI` | **6 images** (10 tirs/s) | la cadence accroupie supérieure fait de l'accroupissement une décision tactique et pas seulement une réduction de boîte (NamuWiki, série de référence, à partir du 2ᵉ épisode) |
| `V_BALLE` | **2048** | 8,00 px/img = 480 px/s. Traverse l'écran en 40 images. Astuce n° 7 de Nijman : les balles du joueur doivent être plus rapides que réaliste |
| `V_BALLE_DIAG` | **1448** | 5,65625 px/img par axe = **même norme** que 2048 sur un axe (2048/√2 = 1448,2). Valeur en dur dans `TABLE_TIR`, pas de racine à l'exécution |
| `VIE_BALLE` | **40 images** | portée = 320 px = la largeur de l'écran interne |
| `MAX_BALLES_JOUEUR` | **6** | **plafond de sûreté du pool, pas un levier de jeu** : 40/8 = 5 balles vivantes au maximum théorique, la cadence borne déjà. À 6 il n'est jamais atteignant — c'est voulu, on ne veut pas d'un plafond qui mange des tirs |
| `DEGAT_BALLE` | **1** | l'arme unique du prototype est l'étiage. Les archétypes 1 à 8 du rapport 02 sont hors périmètre |
| `GRENADES_PAR_VIE` | **10** | rapport 02, valeur canonique du genre |
| `MAX_GRENADES_VOL` | **2** | rapport 02 : le seul frein anti-spam, et il est géométrique, pas économique |
| `GRAVITE_GRENADE` | **76** | = `GRAVITE_MONTEE`. **Aucune asymétrie sur les objets** : l'asymétrie est une affordance de contrôle, la grenade ne se contrôle pas |
| `MECHE_GRENADE` | **90 images** (1,5 s) | rapport 01 |
| `REBOND_GRENADE` | `(v * 3) >> 3` = 0,375 | approximation à décalage seul de 0,4 (rapport 01). **Aucune division** |
| `RAYON_SOUFFLE` | **8192** | 32 px — rapport 01 |
| `DEGAT_GRENADE` | **10** | ×10 le tir de base — rapport 02, mesuré à la main |

### 4. `TABLE_LANCER` — l'arc de la grenade, en table

Onze vitesses initiales `(vx, vy)` en Q24.8, indexées par le code d'orientation.
**Aucune trigonométrie : l'angle de lancer n'existe pas, seul le couple de
vitesses existe.** La gravité fait le reste.

| Code | Nom | `vx` | `vy` | px/img | Vol | Portée | Apex |
|---:|---|---:|---:|---|---:|---:|---:|
| 0 | Haut (droite) | 256 | −1728 | (1,00 ; −6,75) | 45 img | 45,0 px | 73,4 px |
| 1 | Haut-diag droite | 640 | −1520 | (2,50 ; −5,94) | 39 img | 97,5 px | 56,4 px |
| 2 | Droite | 896 | −1216 | (3,50 ; −4,75) | 31 img | **108,5 px** | 35,6 px |
| 3 | Bas-diag droite | 1152 | −512 | (4,50 ; −2,00) | 13 img | 58,5 px | 5,8 px |
| 4 | Accroupi droite | 1024 | −768 | (4,00 ; −3,00) | 20 img | 80,0 px | 13,7 px |
| 5 | Accroupi gauche | −1024 | −768 | miroir | 20 img | 80,0 px | 13,7 px |
| 6 | Bas-diag gauche | −1152 | −512 | miroir | 13 img | 58,5 px | 5,8 px |
| 7 | Gauche | −896 | −1216 | miroir | 31 img | 108,5 px | 35,6 px |
| 8 | Haut-diag gauche | −640 | −1520 | miroir | 39 img | 97,5 px | 56,4 px |
| 9 | Haut (gauche) | −256 | −1728 | miroir | 45 img | 45,0 px | 73,4 px |
| 10 | Bas vertical | 0 | 256 | (0,00 ; +1,00) | — | 0 px | — lâchée |

Vol, portée et apex sont **calculés sur la simulation discrète**, pas sur une
formule. La portée de référence — 108,5 px pour le lancer horizontal — encadre
la valeur du rapport 01 (~119 px, obtenue par formule continue).

Trois lectures de conception tombent gratuitement de cette table :
le lancer vertical (code 0/9) est un **mortier** — 73 px de haut, retombe à
45 px de soi ; le lancer bas-diagonal en l'air (3/6) est un **jet tendu** ;
le code 10 **lâche** la grenade sous soi, ce qui est la seule façon de la faire
tomber d'une plateforme.

### 5. `TABLE_TIR` — les huit directions du projectile

| Code | `vx` | `vy` | Norme |
|---:|---:|---:|---|
| 0 Haut (d) | 0 | −2048 | 8,00 |
| 1 Haut-diag d | 1448 | −1448 | 8,00 |
| 2 Droite | 2048 | 0 | 8,00 |
| 3 Bas-diag d | 1448 | 1448 | 8,00 |
| 4 Accroupi d | 2048 | 0 | 8,00 |
| 5 Accroupi g | −2048 | 0 | 8,00 |
| 6 Bas-diag g | −1448 | 1448 | 8,00 |
| 7 Gauche | −2048 | 0 | 8,00 |
| 8 Haut-diag g | −1448 | −1448 | 8,00 |
| 9 Haut (g) | 0 | −2048 | 8,00 |
| 10 Bas vertical | 0 | 2048 | 8,00 |

`TABLE_BOUCHE`, décalages de la bouche à feu par rapport au centre du corps,
en pixels (à multiplier par `PX` à la construction) :
`0:(0,−13) · 1:(7,−9) · 2:(9,−2) · 3:(7,5) · 4:(9,4) · 5:(−9,4) · 6:(−7,5) ·
7:(−9,−2) · 8:(−7,−9) · 9:(0,−13) · 10:(0,12)`.

### 6. Boîtes, vies, retour de coup

| Constante | Valeur | Note |
|---|---:|---|
| `BOITE_DEBOUT` | 12 × 22 px | rapport 01 |
| `BOITE_ACCROUPI` | 12 × 12 px | doit passer sous un tir horizontal |
| `PV` | **1** | **un coup = mort.** Contrat du genre, rend chaque balle ennemie signifiante |
| `VIES_INITIALES` | **3** | |
| `REPRISES` | **illimitées** | le contrat d'arcade sans les pièces |
| `RECUL_DEGAT` | **0** | **aucun.** Un recul plus une mort en un coup = injustice pure |
| `IMAGES_TOUCHE` | 12 | durée de l'état `Touche` |
| `IMAGES_MORT` | 48 | durée de l'état `Mort` avant réapparition — 60 images au total du coup à la reprise du contrôle |
| `SECOUSSE_MAX` | **1536** (6 px) | ≈ 3 % de la largeur interne. Modèle `trauma²` d'Eiserloh |
| `SECOUSSE_ROTATION` | **0** | **zéro, définitivement.** Une caméra qui tourne casse la mise à l'échelle entière du pixel art |
| `TRAUMA_GRENADE` | 64 (0,25) | apport cumulatif |
| `TRAUMA_GROS_ENNEMI` | 38 (0,15) | |
| `TRAUMA_MORT_JOUEUR` | 128 (0,50) | |
| `TRAUMA_MAX` | 256 (1,00) | borné |
| `TRAUMA_DECROISSANCE` | **5 / image** | = 1,17 par seconde (cible du rapport : 1,2). Une secousse de 0,50 s'éteint en **26 images (0,43 s)** |
| `RECUL_TIR_RENDU` | 2 px, 2 images | astuce n° 16 de Nijman. **Rendu seul**, décalage du pantin, jamais de la boîte |

### 7. `TABLE_BRUIT` — le bruit du tremblement, hors simulation

64 valeurs signées en Q24.8 dans [−256, 256], engendrées une fois pour toutes
et écrites en dur. Somme = 16 (biais de 0,001 px, négligeable). Le tremblement
ne tire **jamais** un aléa à l'exécution : il indexe cette table par le compteur
d'images **de rendu**, ce qui garantit qu'un instantané rejoué ne dépend pas
de la fréquence d'affichage.

```ts
export const TABLE_BRUIT = Int32Array.of(
  -116,  170,  -31, -256,  182,  221,   94,  228,
    60,   85, -225,  220,  -58, -136, -254, -142,
  -249,  -42, -248,  214,  -12,   52,  -35, -256,
    82, -179,  140, -117,  221,  225,   67,  -14,
   101,  187,  229, -133, -221, -107,   82,   17,
  -223,  -73, -217,  -31,  119,  181,  194,  231,
   -27,  145,   39,  -90, -237, -132,  109,  -32,
   202,  -64, -236,   25,  -65,   40,   17,   95,
);
```

---

## La machine à états

### Le diagramme

```
                        ┌───────────────────────────────────────────┐
                        │                                           │
              vx=0      │                    Bas + auSol            │
        ┌───────────► REPOS ◄──────────────────────────────────────┐│
        │        (0)  │  ▲                                          ││
        │             │  │ vx≠0                                     ││
        │  vx=0       ▼  │                                          ││
        └────────── COURSE (1) ────────┐                            ││
                     │  ▲              │                            ││
      Bas + auSol    │  │              │ !auSol && vy≥0             ││
        ┌────────────┘  └──────────┐   │  → coyote := 6             ││
        ▼                          │   │                            ││
    ACCROUPI (4) ──────────────────┘   │                            ││
        │   ▲   !Bas && plafond libre  │                            ││
        │   │                          │                            ││
        │   └── Bas + auSol ───────────┘                            ││
        │                                                            │
        │  tamponSaut>0 && (auSol||coyote>0)                        │
        │  → vy := V_SAUT ; auSol := 0 ; coyote := 0                │
        ▼                                                            │
      SAUT (2) ─────── vy ≥ 0 ────────► CHUTE (3) ─── auSol ────────┘
        │                                  │            (atterrissage)
        │  relâche Saut && vy < V_COUPE    │
        │  → vy := V_COUPE                 │
        └──────────────────────────────────┘

  DEPUIS N'IMPORTE QUEL ÉTAT SAUF Touche/Mort, si invuln == 0 et
  qu'une boîte nuisible chevauche la boîte du joueur :

      ────────► TOUCHE (5)  ── chronoEtat ≥ 12 ──►  MORT (6)
                vy := −512                            │
                vx := 0                               │ chronoEtat ≥ 48
                pas de contrôle                       │ et vies > 0
                pas de collision nuisible             ▼
                                                    REPOS
                                              invuln := 120
                                              grenades := 10
                                              vies −= 1

                                    vies == 0 → écran de reprise
                                    (reprises illimitées, vies := 3)
```

### La table de transitions

Lue **dans l'ordre** : la première ligne dont la garde est vraie l'emporte.
`t` = tenu, `f` = fronts montants.

| # | Depuis | Garde | Vers | Effet de bord |
|---:|---|---|---|---|
| 1 | `Touche` | `chronoEtat ≥ 12` | `Mort` | `vx := 0`, `vy := 0` |
| 2 | `Mort` | `chronoEtat ≥ 48 && vies > 0` | `Repos` | `vies -= 1`, `invuln := 120`, `grenades := 10`, `ballesVives` inchangé, repositionnement au dernier point de contrôle |
| 3 | `Mort` | `chronoEtat ≥ 48 && vies === 0` | `Mort` | reste — l'écran de reprise prend la main. À la reprise : `vies := 3`, puis règle 2 |
| 4 | tout sauf `Touche`/`Mort` | `invuln === 0 && contactNuisible` | `Touche` | `vy := −512`, `vx := 0`, `trauma += 128`, hitstop **local sur l'agresseur** (`gel := 3`), jamais sur le joueur |
| 5 | tout sauf `Touche`/`Mort` | `tamponSaut > 0 && (auSol \|\| coyote > 0)` | `Saut` | `vy := −1368`, `auSol := 0`, `coyote := 0`, `tamponSaut := 0` |
| 6 | `Saut` | `vy ≥ 0` | `Chute` | — |
| 7 | `Saut`/`Chute` | `auSol` | `Repos` ou `Course` selon `vx` | `vy := 0`, `coyote := 0` |
| 8 | `Repos`/`Course`/`Accroupi` | `!auSol` | `Chute` | si `vy ≥ 0` alors `coyote := 6` (on a quitté un rebord) — **sinon rien** (on a sauté, la règle 5 a déjà remis `coyote` à 0) |
| 9 | `Repos`/`Course` | `(t & Bas) && auSol` | `Accroupi` | boîte 12×12 **dès cette image** |
| 10 | `Accroupi` | `!(t & Bas) && boîteDeboutLibre` | `Repos` ou `Course` | boîte 12×22 dès cette image ; le pantin met 3 images à se relever (rendu) |
| 11 | `Repos` | `vx ≠ 0` | `Course` | — |
| 12 | `Course` | `vx === 0` | `Repos` | — |

**Invariants testés.**
`Gel` d'un joueur est toujours 0 — le hitstop ne fige jamais le joueur.
`Coyote > 0` implique `!auSol`.
`Accroupi` implique `auSol`.
`Touche` et `Mort` impliquent `tamponSaut === 0` (on ne tampon-mémorise pas
pendant la mort, sinon on saute à la réapparition).

---

## La visée à huit directions

### La table de 64 octets

Index = `ligne × 16 + nibble`, avec `nibble = R | G<<1 | H<<2 | B<<3`.
Quatre lignes : sol/droite, sol/gauche, air/droite, air/gauche. La distinction
droite/gauche est nécessaire même pour le tir vertical : les codes 0 et 9 tirent
tous deux vers le haut, mais avec un corps orienté différemment — c'est de là
que sortent gratuitement les vingt images d'animation qu'on n'a pas à dessiner.

```ts
export const TABLE_VISEE = Uint8Array.of(
  // ligne 0 — au sol, corps tourné à DROITE
  //  ·   R   G  RG   H  HR  HG HRG   B  BR  BG BRG  BH BHR BHG   ·
      2,  2,  7,  2,  0,  1,  8,  0,  4,  4,  5,  4,  0,  1,  8,  0,
  // ligne 1 — au sol, corps tourné à GAUCHE
      7,  2,  7,  7,  9,  1,  8,  9,  5,  4,  5,  5,  9,  1,  8,  9,
  // ligne 2 — en l'air, corps tourné à DROITE
      2,  2,  7,  2,  0,  1,  8,  0, 10,  3,  6, 10,  0,  1,  8,  0,
  // ligne 3 — en l'air, corps tourné à GAUCHE
      7,  2,  7,  7,  9,  1,  8,  9, 10,  3,  6, 10,  9,  1,  8,  9,
);
```

Les quatre règles encodées dans ces 64 octets :

1. **Bas au sol = accroupi, jamais tir vers le bas.** Les codes 3, 6 et 10
   n'apparaissent dans aucune ligne « sol ». Tirer vers le bas exige d'être en
   l'air — c'est la mécanique d'origine, confirmée indépendamment par le guide
   communautaire de 1988.
2. **Haut bat Bas** sur les paires contradictoires (`BH`, colonne 12).
3. **Une paire gauche+droite garde le sens courant** (colonne 3) — d'où la
   différence entre la ligne 0 (`2`) et la ligne 1 (`7`) sur cette même colonne.
4. **Aucun index ne renvoie une valeur indéfinie.** Les 64 entrées sont
   définies, y compris les combinaisons physiquement improbables.

### Le sens du corps

Le `sens` est calculé **avant** la lecture de table, et c'est lui qui choisit la
ligne :

```ts
// Le sens ne change QUE si le verrouillage est relâché.
// C'est toute la mécanique du verrouillage tenant en trois lignes.
if (!verrou) {
  if (r && !g) sens = +1;
  else if (g && !r) sens = -1;
  // r && g, ou ni l'un ni l'autre : inchangé
}
const ligne = (auSol ? 0 : 2) + (sens > 0 ? 0 : 1);
orientation = TABLE_VISEE[ligne * 16 + nibble];
```

### Le verrouillage de direction

**Sans lui, huit directions sur quatre touches est injouable au clavier.** Le
problème est trivial à énoncer : pour viser en haut-arrière il faut presser
Gauche, et presser Gauche fait reculer. On ne peut pas viser où l'on ne va pas.

**La touche.** `ShiftLeft` au clavier (`event.code`, jamais `event.key`),
`buttons[4]` (gâchette haute gauche) à la manette en `mapping === "standard"`.
Séparée physiquement de saut/tir/grenade à cause du ghosting des claviers
membrane, qui ne détectent que 2 ou 3 touches par rangée de matrice — or la
combinaison minimale du genre est déjà de quatre touches.

**Comportement exact, en cinq points, tous testables.**

| # | Ce que fait le verrouillage | Ce qu'il ne fait pas |
|---:|---|---|
| 1 | **Fige les pieds** : `vx := 0` inconditionnellement, **dans tous les états**, sol et air compris. Presser Verrou en plein saut fait tomber à la verticale — c'est prévisible, et c'est un outil d'atterrissage précis | Il ne fige pas `vy` : la gravité continue de s'appliquer, on ne lévite pas |
| 2 | **Fige le `sens`** à sa valeur de l'image où le verrou a été pressé. Presser Gauche en verrouillé face à droite donne le code `7` — on tire en arrière sans se retourner ni reculer | Il ne fige pas l'`orientation` : la croix vise librement les huit secteurs |
| 3 | **Laisse l'accroupissement** : Verrou + Bas au sol donne `Accroupi` (règle 9). L'accroupissement est une posture, le verrou ne gère que les pieds et le sens | |
| 4 | **Laisse le saut** : on saute verrouillé, en montant à la verticale | |
| 5 | **Ne touche ni la cadence, ni les dégâts, ni les grenades** | Ce n'est pas un mode de tir, c'est un mode de déplacement |

**Pourquoi les lignes 0 et 1 de la table ne sont pas redondantes.** Verrou
relâché, la ligne 0 colonne 2 (`G` seul) n'est jamais atteinte, parce que le
`sens` a déjà basculé à gauche et qu'on lit la ligne 1. Verrou tenu, cette
entrée est atteinte à chaque image, et vaut `7` — viser à gauche en étant tourné
à droite. **La table est écrite pour les deux modes ; c'est la seule raison
pour laquelle elle fait 64 octets et pas 32.**

Le verrouillage se paie une table de 64 entrées et un bit d'entrée le jour 1.
L'ajouter après coup obligerait à rejouer toutes les tables d'angles du pantin
et à reconcevoir les rencontres.

---

## L'algorithme

`pasPersonnage(monde, j, mot)` — dans cet ordre exact, et l'ordre fait partie
de la spécification (c'est lui qui produit l'écart d'une image entre les 6 du
code et les 5 mesurées en jeu chez la référence).

```
 1. LIRE          t = mot & 0xff ; f = (mot >>> 8) & 0xff
                  nibble = t & 0b1111 ; verrou = (t >> 7) & 1

 2. CHRONOS       chronoEtat++
                  décrémenter (bornés à 0) : coyote, tamponSaut, tamponTir,
                    tamponGrenade, rechargeTir, invuln, amorceGrenade,
                    flashBouche
                  armer sur front montant : f&Saut → tamponSaut := 6
                                            f&Tir → tamponTir := 4
                                            f&Grenade → tamponGrenade := 4

 3. MORT/TOUCHE   si état ∈ {Touche, Mort} : appliquer les règles 1–3, intégrer
                  la gravité pour Touche, et SORTIR. Aucune entrée n'est lue.

 4. SENS + VISÉE  mettre à jour `sens` (sauf si verrou), lire TABLE_VISEE

 5. HORIZONTAL    si verrou            → vx := 0
                  sinon si état=Accroupi → vx := (droite−gauche) × 256
                  sinon                 → vx := (droite−gauche) × 512
                  (`droite−gauche` vaut −1, 0 ou +1 : une paire s'annule)
                  AUCUNE accélération, AUCUNE friction, AUCUN reste sous-pixel

 6. SAUT          si tamponSaut > 0 et (auSol ou coyote > 0) :
                       vy := −1368 ; auSol := 0 ; coyote := 0 ; tamponSaut := 0
                  sinon si vy < 0 et !(t & Saut) et vy < −760 :
                       vy := −760            ← hauteur variable, idempotente

 7. VERTICAL      g := (vy < 0) ? 76 : 122
                  si |vy| < 256 alors g := g >> 1        ← flottement au sommet
                  vy := min(vy + g, 2048)

 8. COLLISION     domaine 02 : deplacerEtResoudre(id, vx, vy) → drapeaux
                  balayage vertical obligatoire (vy peut valoir 8 px > tuile 16)
                  auSol := drapeaux & SOL
                  si drapeaux & PLAFOND alors vy := 0
                  si drapeaux & MUR alors vx := 0

 9. ÉTAT          appliquer la table de transitions, dans l'ordre

10. ACTIONS       tir : si (t & Tir ou tamponTir > 0) et rechargeTir === 0
                        et ballesVives < 6 :
                          émettre une balle depuis TABLE_BOUCHE[orientation]
                          avec TABLE_TIR[orientation]
                          rechargeTir := (état = Accroupi) ? 6 : 8
                          tamponTir := 0 ; flashBouche := 2
                  grenade : si (tamponGrenade > 0) et grenades > 0
                            et grenadesVives < 2 et amorceGrenade === 0 :
                              amorceGrenade := 8 ; tamponGrenade := 0
                            si amorceGrenade descend à 0 sur cette image :
                              émettre la grenade avec TABLE_LANCER[orientation]
                              grenades-- ; grenadesVives++

11. DÉGÂTS        si invuln === 0 et le domaine 02 signale un chevauchement
                  avec une boîte nuisible → règle 4 (état := Touche)
```

**Le hitstop, en trois lignes qui décident du genre.** À l'entrée de chaque
entité — ennemis, projectiles, pas le joueur :

```ts
// Le gel est un compteur DANS la simulation, jamais un tick sauté :
// sauter un tick détruirait le rejeu, et avec lui tout ce que le pas fixe
// nous a coûté.
if (monde.gel[i] > 0) { monde.gel[i]--; continue; }
```

Le joueur n'a **jamais** de gel : dans un jeu où l'on tue cinq ennemis par
seconde, un hitstop global de 8 images transformerait la partie en boue. La
victime se fige 2 ou 3 images, le joueur continue de courir. Le hitstop global
existe dans la table (8 images) mais il est **hors périmètre du prototype** :
il n'a de sens que sur une mort de boss, et il n'y a pas de boss.

**Le tremblement, hors simulation.** `packages/client/src/rendu/secousse.ts` :

```ts
// Le trauma est une valeur de RENDU. S'il entrait dans une position lue par
// une collision, la partie cesserait d'être déterministe — c'est le piège n° 7
// du rapport 01, et il est silencieux.
let trauma = 0;                                  // Q24.8, borné à 256

export function appliquerSecousse(imageRendu: number): { dx: number; dy: number } {
  const t2 = (trauma * trauma) >> 8;             // trauma² : les petits chocs
  const ampl = (SECOUSSE_MAX * t2) >> 8;         // deviennent invisibles,
  // `>> 16` et non `>> 8` : on multiplie deux Q24.8, on veut des PIXELS ENTIERS
  // directement — pas de position sous-pixel, sinon le pantin vibre d'un pixel
  // sous la mise à l'échelle entière. Amplitude maximale : 6 px, vérifiée.
  const dx = (ampl * TABLE_BRUIT[(imageRendu * 2) & 63]) >> 16;   // les gros claquent
  const dy = (ampl * TABLE_BRUIT[(imageRendu * 2 + 1) & 63]) >> 16;
  trauma = Math.max(0, trauma - TRAUMA_DECROISSANCE);
  return { dx, dy };                             // pixels entiers, JAMAIS de rotation
}
```

`dx` et `dy` sont ajoutés à la position de caméra **au moment de produire les
`DrawCommand`**, jamais à la caméra de `engine`. La rotation est à zéro et le
restera : elle casserait la mise à l'échelle entière du pixel art.

---

## Les tests

Tous dans `packages/engine`, sous `vitest`, colocalisés à côté du source selon
la convention de la maison. Aucun ne touche au DOM.

### `reglages.test.ts` — figer les conséquences, pas seulement les valeurs

| Cas | Attendu |
|---|---|
| `V_SAUT === -18 * GRAVITE_MONTEE` | vrai — la relation est la justification de la valeur |
| `V_SAUT_COUPE === -10 * GRAVITE_MONTEE` | vrai |
| Saut plein simulé jusqu'à retour à `y = 0` | **37 images**, apex **11 970** Q24.8 = 46,76 px, apex atteint aux images 20-21 |
| Saut avec relâche à l'image 1 | **25 images**, apex **5 054** Q24.8 = 19,74 px, soit **42 %** du saut plein |
| Saut plein sans flottement (`SEUIL_FLOTTEMENT = 0`) | 32 images, apex 45,42 px — prouve que le flottement offre **+5 images** |
| Portée horizontale du saut plein | 37 × 512 = 18 944 Q24.8 = 74 px |
| Grenade code 2, jusqu'à retour à `y = 0` | **31 images**, `x` final = 27 776 Q24.8 = **108,5 px**, apex 35,6 px |
| Grenade code 0 (mortier) | 45 images, portée 45,0 px, apex 73,4 px |
| Toutes les entrées de `TABLE_TIR` | norme au carré = 2048² ± 0,1 % (les diagonales à 1448 sont à 0,02 % près) |
| Toute constante de `reglages.ts` | est un entier (`Number.isInteger`) — aucun flottant n'entre dans la simulation |
| Décroissance du trauma depuis 128 | atteint 0 en **26 images** |

### `visee.test.ts`

| Cas | Attendu |
|---|---|
| `TABLE_VISEE.length` | 64 |
| Toutes les valeurs | dans `[0, 10]` |
| Aucun code 3, 6 ou 10 dans les lignes 0 et 1 | vrai — pas de tir vers le bas au sol |
| Ligne 0, nibble 0 (rien) | 2 (Droite) |
| Ligne 1, nibble 0 | 7 (Gauche) |
| Ligne 0, nibble 3 (G+D) | 2 — la paire contradictoire garde le sens |
| Ligne 0, nibble 12 (B+H) | 0 — Haut bat Bas |
| Ligne 2, nibble 8 (B en l'air) | 10 — Bas vertical |
| Ligne 0, nibble 8 (B au sol) | 4 — accroupi, pas tir vers le bas |
| Ligne 2 et ligne 3, nibble 9 (B+D) | 3 dans les deux — la diagonale basse ne dépend pas du sens |
| Symétrie : pour tout nibble, `miroir(ligne0[n])` | `= ligne1[miroirNibble(n)]` sauf sur les colonnes 0 et 3 (garde du sens), et idem pour 2/3 |

### `visee.test.ts` — le verrouillage

| Cas | Attendu |
|---|---|
| Face droite, verrou tenu, presser Gauche | `sens` reste +1, `orientation === 7`, `vx === 0` |
| Face droite, verrou relâché, presser Gauche | `sens` devient −1, `orientation === 7`, `vx === -512` |
| Verrou tenu + Haut + Gauche, face droite | `orientation === 8` (haut-diag gauche), `vx === 0` |
| Verrou pressé en plein saut (image 10) | `vx === 0` à partir de l'image 10, `vy` inchangé, la trajectoire devient verticale |
| Verrou tenu + Bas au sol | `état === Accroupi`, `vx === 0` |
| Verrou tenu + front montant de Saut au sol | le saut part, `vy === -1368`, `vx === 0` pendant tout le vol |
| Verrou relâché en cours de maintien de Gauche | `sens` bascule à −1 à cette image, `orientation` reste 7 (continuité) |
| Cadence de tir verrouillé vs non verrouillé | identique — le verrou n'est pas un mode de tir |

### `personnage.test.ts` — les tolérances

| Cas | Attendu |
|---|---|
| Quitter un rebord sans sauter, presser Saut à l'image 6 après | le saut part |
| Idem, à l'image 7 | le saut ne part pas |
| Sauter depuis le sol, puis presser Saut en l'air | **aucun second saut** — `coyote` a été remis à 0 par le saut |
| Presser Saut 6 images avant de toucher le sol | saute **à l'image d'atterrissage** |
| Idem 7 images avant | ne saute pas |
| Presser Saut pendant `Touche` ou `Mort` | `tamponSaut` reste 0, aucun saut à la réapparition |
| Prendre un coup avec `invuln = 1` | passage en `Touche` |
| Prendre un coup avec `invuln = 2` | rien, `invuln` descend à 1 |
| Réapparition | `invuln === 120`, `grenades === 10`, `vies` décrémenté de 1 |
| Séquence coup → jouable | exactement **60 images** (12 `Touche` + 48 `Mort`) |
| `((invuln >> 2) & 1)` sur 120 images | alterne par blocs de 4, 15 blocs visibles / 15 invisibles |

### `personnage.test.ts` — la course et l'absence d'inertie

| Cas | Attendu |
|---|---|
| Presser Droite depuis l'arrêt | `vx === 512` **dès l'image de l'appui**, pas d'accélération |
| Relâcher Droite | `vx === 0` **dès l'image du relâchement**, pas de friction |
| Presser Droite et Gauche ensemble | `vx === 0` |
| Course accroupie | `vx === 256` |
| Course en l'air | `vx === 512` — contrôle aérien total, identique au sol |

### `personnage.test.ts` — tir et grenade

| Cas | Attendu |
|---|---|
| Maintenir Tir 60 images debout | exactement **8 balles** (cadence 8) |
| Maintenir Tir 60 images accroupi | exactement **10 balles** (cadence 6) |
| Marteler Tir plus vite que la cadence | pas une balle de plus — jamais de martèlement |
| Tirer avec `orientation = 1` | balle à `(1448, -1448)` depuis `(x + 7·256, y - 9·256)` |
| Lancer une grenade | émission à l'image **8** après le front montant, `grenades` passe de 10 à 9 |
| Se déplacer pendant l'amorce | `vx` normal — l'amorce ne cloue pas |
| Lancer une 3ᵉ grenade avec 2 en vol | refusé, `tamponGrenade` retombe à 0 sans consommer |
| Grenade au sol après 90 images | explosion, rayon 8192 |
| Rebond de grenade | `vy` post-rebond `=== -(vy * 3) >> 3`, aucune division |
| Mourir avec 3 grenades | à la réapparition, `grenades === 10` |

### `personnage.test.ts` — invariants et déterminisme

| Cas | Attendu |
|---|---|
| 10 000 ticks d'entrées pseudo-aléatoires à graine fixe | somme de contrôle FNV-1a de l'`Int32Array` d'état égale à une valeur figée |
| Sur ces 10 000 ticks, `gel[joueur]` | vaut 0 à **chaque** image — le joueur ne se fige jamais |
| Sur ces 10 000 ticks, `état` | toujours dans `[0, 6]` |
| Sur ces 10 000 ticks, `coyote > 0` | implique `auSol === 0` |
| Sur ces 10 000 ticks, `état === Accroupi` | implique `auSol === 1` |
| Grep du source de `personnage.ts`, `visee.ts`, `tir.ts`, `reglages.ts` | aucune occurrence de `Math.`, `/`, `.5`, `dt` |

---

## Ce qui est hors périmètre du prototype

| Écarté | Où ça se brancherait |
|---|---|
| **La position couchée** (`20×8`, entrée/sortie 4+4 images) | un 8ᵉ état + 2 lignes dans `TABLE_VISEE` ; à ajouter quand un niveau demande de passer sous un tir horizontal |
| **Le corps à corps** (4 amorce / 4 actives / 6 récupération, zone 24×20, substitution automatique du bouton de tir sous 24 px) | entièrement spécifié dans le rapport 01, ~3 h de travail ; sorti parce qu'il ne répond pas à « est-ce agréable de courir et tirer » |
| **Les 3 armes spéciales** (mitrailleuse 200, dispersion 30, roquette 30) et l'emplacement unique | `WeaponDef` du rapport 02 ; le prototype n'a qu'une arme, donc pas d'économie de puissance à valider |
| **Le hitstop global 8 images** | prêt dans la table, activé à la première mort de boss |
| **Le recul de l'ennemi** (2-3 px/img amorti sur 6 images) et le **flash blanc 3 images** | domaine ennemis ; je fournis `gel` et l'événement, eux fournissent le rendu |
| **Le double saut, la glissade murale, la ruée, l'accroche de rebord, les échelles, la nage** | ce ne sont pas des mécaniques du genre, et chacune double la complexité de la machine à états |
| **Le contrôle aérien réduit** (`AirMult`) | non : ce genre veut du contrôle aérien total, définitivement |
| **Le stick analogique** | croix uniquement ; le stick imposerait zone morte, secteurs, hystérésis et flottant dans le chemin d'entrée |
| **Le tactile** | c'est un **mode**, pas un habillage : tir automatique, visée assistée, tolérances doublées à 10-12 images, deux boutons. Décision prise : bandeau « manette ou clavier » dans le prototype |
| **Le second joueur** | ma structure de tableaux est indexée par `j` dès maintenant, le coût aujourd'hui est nul |

---

## Ce dont je dépends

### Du domaine 01 — ossature, Q24.8, entrées

1. **`step(entrees: Int32Array): void`, sans `dt`, jamais.** Le tick est
   l'unité de temps. Toutes mes constantes sont en px/image et en images ; un
   `dt` les rendrait toutes fausses.
2. **Un mot de 16 bits par joueur et par tick** : bits 0-7 = état tenu,
   bits 8-15 = fronts montants depuis le tick précédent. Les fronts sont
   **indispensables** : sans eux, un appui de saut plus court que 16 ms est
   perdu à 144 Hz, et le joueur jure que le jeu rate des sauts. La disposition
   des bits est celle déclarée plus haut :
   `Droite=0, Gauche=1, Haut=2, Bas=3, Tir=4, Saut=5, Grenade=6, Verrou=7`.
3. **`ShiftLeft` au clavier et `buttons[4]` à la manette** mappés sur le bit 7.
   Lecture par `event.code`, jamais `event.key` — sinon le losange ZQSD casse
   sur clavier français. Deux jeux de touches (flèches **et** ZQSD) à cause du
   ghosting.
4. **`PX = 256`, `enPixels(q) = q >> 8`**, et une structure de tableaux
   `Int32Array` allouée une fois, jamais réallouée en cours de partie.
5. **Un compteur de ticks** dans l'état, distinct du compteur d'images de rendu.
   Rien de ma logique n'indexe le compteur de rendu ; `secousse.ts`, qui est
   hors simulation, n'indexe que lui.
6. **Une liste d'événements de rendu explicitement exclue de la somme de
   contrôle**, où je pousse `{ type: 'trauma', valeur }`, `{ type: 'flash' }`
   et `{ type: 'bouche', orientation }`.

### Du domaine 02 — entités, boîtes, collisions

1. **`deplacerEtResoudre(id, dx, dy): number`** — déplacement d'une AABB en
   Q24.8 avec résolution **axe par axe, X puis Y**, retournant des drapeaux
   `SOL | PLAFOND | MUR_GAUCHE | MUR_DROIT`. **Balayage obligatoire sur l'axe
   vertical** : `VY_MAX` vaut 8 px/image, la tuile fait 16 px, un pas naïf
   traverserait un sol fin.
2. **`boiteLibre(x, y, l, h): boolean`** — pour la règle 10 : on ne se relève
   pas sous un plafond.
3. **Un champ `gel: Int32Array`** sur **toutes** les entités, décrémenté en tête
   de leur propre mise à jour et jamais par un tick sauté. Je m'engage à ne
   jamais l'écrire sur un joueur.
4. **`premierContactNuisible(boite): number`** rendant `-1` ou un id, avec un
   ordre de parcours **stable** (index croissant dans le pool, jamais l'ordre
   d'itération d'un `Map` ou d'un `Set`).
5. **Un pool de projectiles préalloué** avec `emettre(type, x, y, vx, vy, vie)`
   retournant l'index ou `-1` si plein, et un compteur par propriétaire pour que
   je puisse tester `ballesVives < 6` et `grenadesVives < 2` en O(1). Zéro
   allocation par image : une pause de ramasse-miettes à 60 Hz se voit.
6. **Les boîtes du joueur** : 12×22 debout, 12×12 accroupi, changées **dans
   l'image même** de la transition, jamais interpolées.
7. **La caméra en Q24.8 dans `engine`**, sans le décalage de secousse : celui-ci
   est ajouté au moment de produire les `DrawCommand`, et lui seul.
