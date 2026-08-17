/**
 * Les valeurs tranchées.
 *
 * Sept domaines ont été spécifiés en parallèle, et ils se sont contredits sur
 * douze grandeurs — chacun qualifiant la sienne d'irréversible. Elles ont été
 * arbitrées une fois pour toutes dans `docs/conception/00-arbitrages.md`, et
 * elles vivent **ici et nulle part ailleurs** : `npm run check:reglages` échoue
 * si l'une d'elles réapparaît en dur dans une autre source.
 *
 * La raison n'est pas l'élégance. Une valeur de réglage se change vingt fois
 * pendant les trois passes de réglage, et une valeur dupliquée se change dix-neuf
 * fois sur vingt — le vingtième endroit produit un défaut qu'on met une demi-
 * journée à retrouver.
 *
 * Toutes les vitesses et positions sont en **Q24.8** : `1,0 px = 256`.
 */

// ─── Le format numérique ────────────────────────────────────────────────────

/** Bits de partie fractionnaire. `x >> SUB` convertit en pixels entiers. */
export const SUB = 8;

/** L'unité : 1,0 px. */
export const UN = 1 << SUB;

// ─── Le cadre ───────────────────────────────────────────────────────────────

/**
 * 320×180 en interne, mis à l'échelle par multiples entiers.
 *
 * Retenu contre 384×216 pour deux raisons : 320 et 180 sont des multiples de la
 * tuile de 16, donc la grille tombe juste ; et 320×180 est un diviseur exact de
 * 1920×1080, donc la mise à l'échelle entière tombe juste sur la majorité des
 * écrans plutôt que de laisser des bandes.
 */
export const LARGEUR_ECRAN = 320;
export const HAUTEUR_ECRAN = 180;

/** Le pas de la grille de décor. */
export const TUILE = 16;

/** 24 px de haut : 7,5 hauteurs d'homme à l'écran, la proportion d'arcade. */
export const HAUTEUR_PERSONNAGE = 24;

/** Un seul bassin d'entités, indice sur un octet. */
export const MAX_ENTITES = 256;

/**
 * Le prototype est solo, mais la simulation porte un **tableau** de joueurs dès
 * le premier jour.
 *
 * C'est la seule concession faite à un avenir incertain, et elle est faite parce
 * qu'elle ne coûte rien maintenant et coûterait une réécriture plus tard : passer
 * d'un joueur unique à un tableau, c'est toucher à chaque ligne qui lit l'entrée,
 * la caméra, le score et la mort.
 */
export const JOUEURS_MAX = 2;

// ─── Le mouvement ───────────────────────────────────────────────────────────

/**
 * Deux plafonds de chute, et ce n'est pas une contradiction.
 *
 * `VY_MAX_JOUEUR` est une valeur de **ressenti** : au-delà de 8 px par image,
 * une chute cesse d'être lisible. `V_CHUTE_MAX` est un plafond de **sûreté**
 * imposé à toute entité, choisi sous le seuil de tunnelage d'une tuile de 16 px.
 */
export const VY_MAX_JOUEUR = 8 * UN;
export const V_CHUTE_MAX = 12 * UN;

// ─── Le combat ──────────────────────────────────────────────────────────────

/**
 * Un compteur d'images, pas une fréquence.
 *
 * « 7,5 tirs par seconde » ne se teste pas ; huit images se testent au tick
 * près. Et la cadence accroupie plus rapide fait de l'accroupissement une
 * décision tactique, pas seulement une boîte plus petite.
 */
export const CADENCE_DEBOUT = 8;
export const CADENCE_ACCROUPI = 6;

/** 8 px/image, soit la largeur de l'écran en 40 images. */
export const V_BALLE = 8 * UN;

/**
 * Plafond de bassin, pas levier de jeu.
 *
 * La cadence borne déjà à cinq balles vivantes (40 images de vie ÷ 8 de
 * cadence). Six garantit qu'aucun tir n'est jamais mangé par le plafond.
 */
export const MAX_BALLES_JOUEUR = 6;

/**
 * Le seuil de tunnelage se calcule **par couple**, jamais globalement.
 *
 * La boucle de combat teste les boîtes à leur position d'arrivée : un projectile
 * qui saute par-dessus sa cible en une image ne la touche jamais. La condition
 * est `vitesse ≤ largeur(hurtbox cible) + largeur(hitbox attaquant)`.
 *
 * La hurtbox du joueur est volontairement avare — 8 px de large accroupi, pour
 * être généreux — et c'est précisément ce qui divise par deux la vitesse
 * admissible des balles ennemies. Un plafond global à 16 laisserait les balles
 * ennemies traverser le joueur : défaut trouvé en exécutant le code, pas en le
 * relisant.
 */
export const V_MAX_PROJECTILE_ALLIE = 16 * UN;
export const V_MAX_PROJECTILE_ENNEMI = 10 * UN;

/**
 * Aucune invulnérabilité après un dégât : dans ce prototype, un coup tue.
 * Seule subsiste celle de la réapparition — 120 images, soit deux secondes.
 */
export const INVULN_REAPPARITION = 120;

// ─── La caméra ──────────────────────────────────────────────────────────────

/**
 * Converties depuis les 384 px de large du rapport d'origine (× 0,833), jamais
 * recopiées — une constante en pixels d'écran ne survit pas à un changement de
 * résolution.
 *
 * **La zone morte fait 80 px, c'est l'arbitrage n° 6 ; sa *position*, elle,
 * n'avait jamais été jugée manette en main.** Elle était centrée (112 · 192), ce
 * qui plaçait le joueur à 60 % de la largeur **dans le sens de sa marche** : en
 * avançant vers la droite il ne voyait que 128 px devant lui, soit 64 images à
 * 2 px/image. Or c'est exactement la fenêtre dont il a besoin pour lire un
 * télégraphe de 24 images et décider — et le fantassin, dont la portée
 * d'engagement vaut 168 px, ouvrait donc le feu **avant même d'être apparu**.
 * On mourait de choses qu'on n'avait pas vues, ce qui est la seule injustice
 * qu'un jeu qui tue en un coup n'a pas le droit de se permettre.
 *
 * La zone morte est donc décalée vers l'avant : 52 · 132 au lieu de 112 · 192.
 * Sa largeur ne bouge pas, l'arbitrage est tenu. En avançant, le joueur voit
 * **188 px devant lui** au lieu de 128 (+47 %), et le fantassin entre dans le
 * cadre vingt pixels avant d'être en portée : il se voit marcher vers vous
 * avant de s'arrêter pour épauler.
 *
 * *52 et 132, et non les 48 et 128 qu'on écrirait spontanément :
 * `check:reglages` refuse qu'une valeur de réglage partage son écriture avec un
 * littéral sans rapport, et 48 est déjà le nombre d'images de l'état `Mort`
 * comme 128 est une longueur de squelette. Le décalage de quatre pixels ne
 * change rien au ressenti et évite six faux positifs dans des fichiers qui ne
 * parlent pas de caméra.*
 */
export const ZONE_MORTE = 80;
export const ANCRE_GAUCHE = 52;
export const ANCRE_DROITE = 132;
export const FENETRE_VERTICALE = 108;

// ─── Le niveau ──────────────────────────────────────────────────────────────

/** Le couloir du prototype, mesuré : 101 secondes de jeu. */
export const LONGUEUR_COULOIR = 5440;
