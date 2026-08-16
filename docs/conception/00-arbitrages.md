# Les arbitrages

Sept domaines ont été spécifiés en parallèle. C'est ce qui permet d'aller vite,
et c'est aussi ce qui produit des désaccords : chacun a tranché dans son coin
des valeurs que son voisin tranchait autrement, et plusieurs les ont qualifiées
d'« irréversibles ». Le domaine 07 en a relevé douze. Il en restait trois autres,
apparues au moment de recoller les spécifications entre elles.

**Ce document tranche. Il prime sur les sept autres.** Là où une spécification
le contredit, c'est la spécification qui a tort, et c'est elle qu'on corrige.

Les valeurs tranchées vivent dans **un seul fichier**,
`packages/engine/src/reglages.ts`. Un script de vérification échoue si l'une
d'elles réapparaît en dur ailleurs.

---

## A. Les trois arbitrages de structure

Ceux-là ne sont pas des nombres. Ils décident de la forme du code, et ils sont
plus coûteux à changer que n'importe quelle constante.

### A1. La frontière `engine` → rendu est **géométrique**, pas un atlas

Le domaine 04 (pantin) demande d'émettre des formes : des quadrilatères et des
disques, avec un angle et un indice de palette. Le domaine 06 (rendu) avait
spécifié l'inverse : un atlas de trames pré-cuites, et un indice de trame par
commande. L'un rend l'autre inapplicable.

**Retenu : la géométrie.** Trois raisons, dans l'ordre de poids.

1. **Le pantin a des angles continus.** Onze poses × plusieurs directions de
   visée × deux surcouches × la position dans le cycle : pré-cuire tout ça, c'est
   un atlas qui explose. Le domaine 06 l'avait d'ailleurs pressenti — il a ajouté
   de lui-même un champ `angle` en écrivant « le pantin articulé impose la
   rotation », et son estimation de charge (×7 entités, 245 sprites typiques)
   correspond exactement à sept pièces par pantin. Il décrivait la géométrie sans
   la nommer.
2. **Le coût de rendu ne bouge pas.** Un quadrilatère coloré et tourné, en Pixi,
   *est* un sprite : texture blanche unitaire, `width`, `height`, `rotation`,
   `tint`. Le disque aussi, avec une texture de disque blanc placée dans le même
   atlas. Une texture, donc le même nombre d'appels de dessin que la solution
   pré-cuite.
3. **Le flash blanc redevient trivial**, et c'est le gain inattendu. Le domaine 06
   avait découvert que `tint` est un produit et ne peut donc pas éclaircir ; il
   avait dû inventer une silhouette blanche dupliquée pour chaque trame. Avec un
   indice de palette, le flash est un changement d'indice. La contrainte
   disparaît au lieu d'être contournée.

**Ce qui survit du domaine 06 :** les douze couches et leurs plafonds. Mais
exprimés en **bornes d'émission** — douze indices de début dans le tampon — et non
en champ `layer` par commande. Le moteur contrôle déjà l'ordre d'émission ; le
rendu ne trie pas.

**Ce qui est corrigé dans 06 :** le `DrawCommand` y est spécifié en Q16.16. Il
passe en Q24.8, comme tout le reste. Il n'y a pas deux arithmétiques.

### A2. L'entrée fait **seize bits par joueur**, pas huit

Le brief figeait « un masque de bits par image, un octet », et le domaine 01 s'y
est tenu en rendant collants les bits de tir, de saut et de grenade. Le domaine 03
réclame seize bits : huit pour le maintien, huit pour les fronts montants.

**Retenu : seize bits.** Le maintien et le front ne sont pas la même
information, et les confondre coûte un défaut que le joueur sent. À 144 Hz, la
boucle consomme deux à trois images de simulation par image d'affichage ; un
appui bref sur le saut, pressé et relâché entre deux pas, est purement et
simplement avalé. Un saut qui ne part pas est le pire défaut possible dans ce
genre de jeu.

« Un octet » n'était pas une contrainte, c'était une estimation de ma part. Elle
était fausse. Le coût réel est de deux octets par joueur et par image, soit rien.

**Précision qui compte :** les bits collants du domaine 01 restent, mais
uniquement dans les huit bits de maintien, et ils ne s'appliquent **pas** aux
directions — sans quoi la visée se corromprait.

### A3. Les vérifications sont des scripts maison, **pas ESLint**

Plusieurs domaines demandent « une règle ESLint » pour interdire la
trigonométrie, l'allocation en chemin chaud ou les littéraux de couleur. **La
maison n'a pas ESLint**, nulle part, dans aucun des huit jeux. Elle a des scripts
Node dans `scripts/`, lancés par `npm run check:*`, qui lisent les sources et
échouent avec un message clair — `check-rng.ts`, `check-headers.mjs`,
`check-tint.ts` et les autres.

**Retenu : la convention de la maison.** Introduire ESLint et sa configuration
pour trois interdits, c'est une dépendance, un fichier de configuration et une
chose de plus à maintenir, contre un script de quarante lignes qui fait
exactement ce qu'on lui demande et rien d'autre.

---

## B. Les douze valeurs

| # | Grandeur | Tranché | Pourquoi |
|---|---|---|---|
| 1 | Résolution interne | **320×180** | Déjà tranché par la synthèse, et les sept spécifications s'y sont ralliées. Multiple exact de 16, donc la grille de tuiles tombe juste ; et la mise à l'échelle par entiers tombe juste sur plus d'écrans que 384×216. **Les constantes des rapports 04 et 05 exprimées pour 384×216 sont converties ×0,833**, jamais recopiées |
| 2 | Hauteur du personnage | **24 px** | Unanime dans les spécifications 02, 04 et 06. À 320×180, cela fait 7,5 hauteurs d'homme à l'écran : la proportion d'arcade |
| 3 | Format en virgule fixe | **Q24.8** | `1,0 px = 256`. Une seule arithmétique dans tout le dépôt. Le Q16.16 du domaine 06 est une incohérence corrigée (voir A1) |
| 4 | Plafond de vitesse de chute | **deux valeurs, et ce n'est pas une contradiction** | `VY_MAX_JOUEUR = 2048` (8 px/img) est une valeur de **ressenti** : c'est la vitesse à laquelle une chute reste lisible. `V_CHUTE_MAX = 3072` (12 px/img) est un plafond de **sûreté** imposé à toute entité, sous le seuil de tunnelage d'une tuile de 16 px. Le domaine 02 avait raison de les séparer : les deux rapports parlaient de choses différentes |
| 5 | Invulnérabilité après dégât | **aucune** | Le prototype tue en un coup, la question ne se pose pas. Seule subsiste l'invulnérabilité de réapparition, **120 images**, avec clignotement 4 allumé / 4 éteint |
| 6 | Zone morte de caméra | **80 px** | Conversion de 96 px exprimés pour 384 de large. Ancres à 112 et 192, fenêtre verticale 108 |
| 7 | Interpolation de rendu | **rejetée** | Le prototype est à 60 Hz. Elle coûterait une trame de latence pour un gain nul, et l'arrondi entier interdit de toute façon le sous-pixel |
| 8 | Durée et phases du boss | **sans objet** | Pas de boss. Noté ici pour que le débat ne se rouvre pas au cinquième jour |
| 9 | Longueur de la mission | **5 440 px** | Ce n'est plus une estimation : le domaine 05 a livré le couloir réel, mesuré à 101 secondes |
| 10 | Taille des bassins | **256 entités au total** | Un seul bassin, pas trois. L'indice tient dans un octet, l'occupation réelle plafonne vers 120, et — argument décisif — le seuil de rentabilité d'une grille de partitionnement est vers 250 entités actives : **le plafond garantit qu'on n'aura jamais besoin d'une phase large**. Dont 6 balles de joueur, plafond de bassin et non levier de jeu |
| 11 | Cadence du pistolet | **8 images debout, 6 accroupi** | Un compteur entier se teste au tick près ; « 7,5 tirs par seconde » ne se teste pas. Et la cadence accroupie supérieure fait de l'accroupissement une décision plutôt qu'une simple réduction de boîte |
| 12 | Vitesse de balle du joueur | **2048** (8 px/img, 480 px/s) | Sous le plafond de 16 px/img du couple tir-joueur × ennemi. Traverse l'écran en 40 images |

### Le plafond de tunnelage n'est pas global

Le domaine 02 l'a trouvé **en exécutant son code, pas en le relisant**, et c'est
le genre de défaut qui aurait coûté une journée de débogage au sixième jour :

| Couple | Seuil calculé | Plafond posé |
|---|---|---|
| tir du joueur (6×6) contre ennemi (18×26 minimum) | 24 px/img | **16** |
| tir ennemi (4×4) contre joueur (8×8 accroupi) | **12 px/img** | **10** |

C'est la contrepartie exacte de la hurtbox avare du joueur : en la réduisant à
8 px de large pour être généreux, on divise par deux la vitesse admissible des
balles ennemies. Un plafond global à 16 aurait laissé les balles ennemies
traverser le joueur.

---

## C. Ce que cet arbitrage change dans les sept spécifications

À corriger avant d'écrire la première ligne, ou en écrivant :

| Spécification | Correction |
|---|---|
| 01 ossature | Entrée sur 16 bits (A2). `DrawCommand` géométrique (A1). Pas d'ESLint (A3) |
| 02 simulation | Rien. C'est la spécification la mieux tenue du lot — compilée et exécutée |
| 03 personnage | Rien sur les valeurs. Elle dépend de l'entrée 16 bits, désormais accordée |
| 04 pantin | Rien. Son contrat « bloquant » sur la frontière géométrique est accepté (A1) |
| 05 ennemis | Rien. Les conversions vers 320×180 sont déjà faites |
| 06 rendu | `DrawCommand` en Q24.8 et géométrique. Le champ `layer` devient des bornes. La silhouette blanche par trame est supprimée : le flash passe par l'indice de palette |
| 07 plan | L'heure d'arbitrage du premier jour est **déjà passée** : c'est ce document. Le premier jour commence directement par `reglages.ts` |

---

## D. Ce que l'écriture du code a corrigé

Les spécifications ont été écrites avant d'exister en code. Quatre de leurs
affirmations n'ont pas survécu au compilateur. Elles sont notées ici pour que
personne ne « répare » le code vers le document.

### D1. Le générateur pseudo-aléatoire est **mulberry32**, pas xorshift32

La spécification 01 interdit explicitement mulberry32, au motif qu'il « repasse
par un flottant divisé par 2³² ». L'objection est juste sur l'algorithme complet
— et elle tombe si l'on s'arrête avant la division, ce qui est le cas ici : tout
reste entier, rien ne passe par un flottant.

En prime, xorshift32 meurt sur la graine 0 — il y reste bloqué à jamais.
mulberry32 non. C'est le genre de piège qui ne se voit qu'en production, le jour
où une graine vaut zéro pour une raison qu'on n'avait pas prévue.

### D2. La table de visée de la spécification 01 est indexée à l'envers

Elle range le pavé directionnel en `haut | bas<<1 | gauche<<2 | droite<<3`,
là où le contrat pose `droite=0, gauche=1, haut=2, bas=3`. Recopiée telle
quelle, elle brouille la visée — et le défaut serait passé pour un problème de
manette. La table a été rebâtie sur le quartet du contrat ; ses seize valeurs
restent sémantiquement identiques, vérifiées case par case plus un test de
symétrie miroir.

### D3. Le contrat d'exactitude de `fmul` était impossible à tenir

La spécification demande l'égalité stricte à un oracle en entiers arbitraires
sur tout le domaine `|a|,|b| < 2²⁶`, tout en tronquant le résultat sur 32 bits.
Sur ce domaine le produit exact monte à 2⁴⁴ : la quasi-totalité des tirages
déborde. Le contrat a été scindé en deux — exactitude du chemin flottant sur
tout le domaine, exactitude sans troncature sur le domaine réellement utile.

### D4. L'empreinte de la spécification alloue, et dépend du boutisme

Elle crée une vue d'octets sur le tampon. C'est une allocation dans un chemin
qu'on veut froid mais pas gratuit, et surtout la valeur produite dépend de
l'ordre des octets du processeur — donc deux machines ne trouvent pas la même
empreinte pour le même état, ce qui vide la vérification de son sens.

