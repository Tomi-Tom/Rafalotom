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
