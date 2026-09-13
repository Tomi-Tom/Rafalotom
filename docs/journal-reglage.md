# Journal de réglage

Une ligne par paramètre touché, comme le demande `07-plan.md` § « la règle de la
passe ». Ce fichier est ce qui déclenche la porte « troisième passe ».

---

## Passe n° 1 — 17/08/2026 — le déplacement, la caméra, le retour de coup

**Contexte.** Le moteur avait été écrit avec cinq cents tests verts sans jamais
tourner à l'écran. Aucune des trois passes de réglage prévues n'avait eu lieu :
toutes les valeurs de ce lot venaient d'un calcul ou d'un rapport, aucune d'un
essai. C'est la première passation du protocole manette en main.

| Date | Passe | Poste | Paramètre | Avant | Après | La phrase de ressenti qui l'a motivé |
|---|---|---|---|---|---|---|
| 2026-08-17 | 1 | caméra | `ANCRE_GAUCHE` | 112 | 52 | « je meurs de choses que je n'ai pas vues » (questions 7 et 8 à −1) |
| 2026-08-17 | 1 | caméra | `ANCRE_DROITE` | 192 | 132 | idem — en avançant, le joueur était à 60 % de la largeur **dans le sens de sa marche** et ne voyait que 128 px devant lui |
| 2026-08-17 | 1 | marche | `MARCHE` | 512 | 768 | « j'avance, mais je ne cours jamais » (question 12 à −1). 45 s de marche pure pour un couloir dont la porte vise 60 à 90 s au total |
| 2026-08-17 | 1 | marche | `MARCHE_ACCROUPI` | 256 | 384 | conséquence : toujours la moitié |
| 2026-08-17 | 1 | saut | `GRAVITE_DESCENTE` | 122 | 152 | « à l'apogée ça traîne, et je retombe en flottant » (question 5 à −1). ×2 la montée au lieu de ×1,605 |
| 2026-08-17 | 1 | saut | `SEUIL_FLOTTEMENT` | 256 | 128 | idem — la fenêtre offrait **onze** images de planement, pas les cinq annoncées |
| 2026-08-17 | 1 | retour de coup | `TRAUMA_GROS_ENNEMI` | 38 | 150 | « tuer un homme ne fait rien du tout » (question 9 à 0). Sous la loi quadratique du rendu, 38 valait **zéro pixel** de secousse |
| 2026-08-17 | 1 | retour de coup | `TRAUMA_GRENADE` | 64 | 200 | idem : 0,25 px, arrondi à zéro |
| 2026-08-17 | 1 | retour de coup | `TRAUMA_MORT_JOUEUR` | 128 | 255 | idem : un pixel, pour sa propre mort |
| 2026-08-17 | 1 | retour de coup | `TRAUMA_DECROISSANCE` | 5 | 8 | conséquence des trois lignes ci-dessus : les doses ayant triplé, la secousse doit s'éteindre plus vite pour continuer à désigner un évènement |
| 2026-08-17 | 1 | retour de coup | `GEL_TOUCHE` | déclaré, jamais appelé | appliqué dans `croiser` | « je ne sais pas si je touche » — deux des trois balles qu'il faut pour tuer un guetteur ne produisaient aucun signal |

**Ce que les tests ont dû suivre**, et pourquoi :

| Test | Ce qui a bougé |
|---|---|
| `joueur.test.ts` — « descend 1,605 fois plus vite » | ×2 désormais, et la relation est écrite comme un produit |
| `joueur.test.ts` — trajectoire du saut | 37 images / apex 11 970 → **32 images / apex 11 666** |
| `joueur.test.ts` — saut coupé | 25 images / 42 % → **21 images / 41 %** |
| `joueur.test.ts` — portée horizontale | 74 px → **96 px** (32 images × 3 px) |
| `joueur.test.ts` — course accroupie | `UN` → `UN + (UN >> 1)` |
| `impact.test.ts` — décroissance du trauma | 26 images → **32** |
| `pas.test.ts` — un seul déplacement par image | comparé à `MARCHE` au lieu du littéral `2 * UN` |
| `pas.test.ts` — `SOMME_OR_10K` | `0xfbf91c92` → `0xa7e4e696`, quatre valeurs du personnage sont entrées dans l'état |
| `pas.test.ts` — `SOMME_OR_PILOTE` | `0x2f7406ec` → `0x083e1a16`, les mêmes plus les ancres et le hitstop |
| `pas.test.ts` — « il reste une vie » | **assertion affaiblie, et c'est un fait relevé** : le pilote est calibré pour 2 px/image et épuise ses trois vies à 3. Preuve qu'il s'agit du bot et non du jeu : à 1,5 et à 2,75 px/image il n'atteint même plus le bout du couloir |

**Ce qui n'a pas convergé, et reste ouvert :**

1. **La lecture d'un ennemi dépend encore du fait qu'on charge ou non.** À
   l'arrêt, le fantassin donne 68 images de préavis ; en marchant vers lui,
   31. Le levier suivant est `PARAM.PORTEE_MAX` du fantassin (168), qui le fait
   s'arrêter au-delà des deux tiers de la vue avant.
2. **Un verrou dont l'ennemi restant est derrière un bloc.** Au verrou n° 1
   (`camX = 1700`), le bloc `[1900, 112, 60, 32]` sépare l'arène en deux : les
   balles du joueur, qui naissent à 19 px du sol, s'y écrasent, et celles du
   fantassin aussi. Aucun des deux ne peut atteindre l'autre. Ce n'est pas un
   blocage définitif — il suffit de revenir sur ses pas — mais on ne le devine
   pas, et c'est de la géométrie de niveau, pas du réglage.

---

## Passe n° 2 — 13/09/2026 — la géométrie des verrous, révélée par le robot

**Contexte.** Aucun test ne faisait jouer un niveau jusqu'au bout
(`docs/refonte/plan.md`, tâche 4). Le robot réactif de `traversee.test.ts` —
il court, saute ce qui le bloque, se plante et tire à plat, rien d'autre —
s'est arrêté trois fois, aux trois premiers verrous des couloirs 02 et 03 et
au second verrou du couloir-03. Chaque arrêt est de la géométrie de niveau ou
un défaut du moteur, pas du réglage de personnage ; aucune constante de
`joueur.ts` ou d'`ennemis.ts` ne bouge ici.

| Date | Passe | Poste | Paramètre | Avant | Après | La phrase de ressenti qui l'a motivé |
|---|---|---|---|---|---|---|
| 2026-09-13 | 2 | niveau | `couloir-02` bloc du verrou 1 | `[1620, 88, 52, 32]` | `[1620, 104, 52, 16]` | « le robot meurt trois fois au même endroit sans jamais toucher personne » — en fait il vide ses dix grenades et reste planté à 108 px, ses balles au sol s'écrasant dans les deux tuiles du perchoir. Même défaut que le verrou 1 du couloir-01, même correctif |
| 2026-09-13 | 2 | niveau | `couloir-02` guetteur maître du verrou 1 | `y: 88` | `y: 104` | descend avec son perchoir |
| 2026-09-13 | 2 | niveau | `couloir-03` bloc du verrou 1 | `[1800, 88, 56, 32]` | `[1680, 104, 56, 16]` | le perchoir commençait **au bord droit de l'arène** (`camera: 1480`, cadre jusqu'à 1800) : le maître naissait derrière le mur invisible. Ramené de 120 px dans l'arène, et à une tuile pour la même raison qu'au-dessus |
| 2026-09-13 | 2 | niveau | `couloir-03` guetteur maître du verrou 1 | `x: 1820, y: 88` | `x: 1700, y: 104` | suit son perchoir |
| 2026-09-13 | 2 | niveau | `couloir-03` verrou 2, 2ᵉ vague, fantassin de droite | `"+80"` | `"+60"` | il naissait à x 2900, sur la marche basse (sol 144) qui suit l'arène (sol 120) : un ennemi ne saute pas, il ne remontait jamais le rebord, et le joueur ne pouvait pas sortir le chercher. La vague ne se vidait jamais |
| 2026-09-13 | 2 | moteur | `avancerEnnemis` — le vide sous la carte | tue le joueur seulement | tue aussi l'ennemi | au verrou 1 du couloir-02 le fantassin de droite naît juste après le trou `[1900, 1948]` et y tombe en venant ; il tombait indéfiniment, hors de portée, et tenait sa vague. Il rend maintenant sa place, comme le joueur (`dansLeVide`) |

**Ce que les tests ont dû suivre :** rien. Les deux sommes d'or de
`pas.test.ts` ne jouent que le couloir-01, qui ne bouge pas.

**Ce qui reste ouvert :**

1. **La grenade n'atteint rien de ce qu'on lui montre.** La mèche dure 90
   images et rien ne freine la grenade au sol : lancée à plat, elle explose à
   315 px, cinq fois plus loin que la « portée » de 108 px de la table, qui
   n'est que son premier point de chute. Le robot ne la lance donc pas, et
   les perchoirs de deux tuiles des seconds verrous (couloir-02 `[3560, 56]`,
   couloir-03 `[2700, 88]`) ne se prennent qu'en grimpant dessus. C'est du
   réglage de `tir.ts` (un frottement au sol, ou une mèche plus courte), à
   passer manette en main, pas dans un test.
2. **Le fantassin de droite du verrou 1 du couloir-02 meurt dans le trou.** Il
   ne peut pas faire autrement : tout X derrière le cadre est au-delà de
   `[1900, 1948]`. La vague se vide, mais le joueur ne l'a pas combattu.

**La durée d'une partie, mesurée (tâche 19).** Le robot met **115,3 s** pour
les trois couloirs enchaînés, graine 1 (42,6 + 38,4 + 34,3), contre une cible
humaine de 180 à 300 s. Aucun réglage touché : le robot est un plancher, pas
une mesure du temps humain — il ne meurt pas, n'hésite pas, ignore ce qui ne
tient pas un verrou, et la marche pure vaut déjà 25 à 30 s par couloir depuis
`MARCHE = 768`. Le hisser à 180 s par les grâces demanderait une minute de
silence répartie sur six verrous. Ce qui reste à mesurer, c'est une partie
manette en main, avec le chronomètre de la troisième passe.
