/**
 * La palette : douze couleurs du monde plus le blanc du flash, et **le seul
 * fichier du dépôt où un `#rrggbb` a le droit d'exister**.
 *
 * Le moteur n'émet jamais une couleur, seulement un indice de 0 à 12. Trois
 * conséquences, dans l'ordre d'importance :
 *
 * 1. **Le flash blanc est un changement d'indice**, et c'est tout ce qu'il est.
 *    En PixiJS, `tint` est un produit : il ne peut qu'assombrir. Avec un atlas
 *    il aurait fallu dupliquer une silhouette blanche par image d'animation ;
 *    ici la contrainte disparaît au lieu d'être contournée.
 * 2. **Régler la couleur du jeu, c'est éditer douze lignes.** Un littéral de
 *    couleur qui essaime est un jeu dont on ne peut plus changer l'ambiance.
 * 3. **La convention de camp devient vérifiable.** Un test relit les squelettes
 *    et refuse le jade à un ennemi.
 *
 * La méthode, et elle n'est pas négociable : **la valeur avant la teinte**. On
 * choisit d'abord douze niveaux de gris qui se distinguent, on vérifie au filtre
 * noir et blanc, et seulement ensuite on colore. Une palette qui tient en noir
 * et blanc tient toujours en couleur ; l'inverse est faux, et c'est la faute la
 * plus courante. `LUMA` est donc **calculée depuis les hex**, jamais recopiée :
 * une couleur retouchée met sa luma à jour toute seule, et les invariants
 * échouent d'eux-mêmes si la retouche casse la lecture.
 */

/** Les douze indices. Le moteur ne connaît que ceux-là. */
export const COULEUR = {
  CONTOUR: 0,
  NUIT: 1,
  ARDOISE: 2,
  BASALTE: 3,
  BRUME: 4,
  OS: 5,
  JADE: 6,
  JADE_SOMBRE: 7,
  ROSE: 8,
  GRENAT: 9,
  JAUNE: 10,
  ORANGE: 11,
  /** Le flash d'impact, et lui seul. Voir le bloc « le treizième indice ». */
  BLANC: 12,
} as const;

export const NB_COULEURS = 13;

/** Uniquement pour l'inspection et les messages d'erreur. */
export const NOMS_COULEUR: readonly string[] = [
  'CONTOUR', 'NUIT', 'ARDOISE', 'BASALTE', 'BRUME', 'OS',
  'JADE', 'JADE_SOMBRE', 'ROSE', 'GRENAT', 'JAUNE', 'ORANGE',
  'BLANC',
];

/**
 * Les douze couleurs, et l'emploi **exclusif** de chacune.
 *
 * — 00 contour des entités ; le décor n'y a pas droit.
 * — 01 à 04 les quatre plans de parallaxe et les tuiles : des bleus désaturés
 *   qui montent en valeur avec la distance. Aucune couleur saturée dans le
 *   décor — un décor coloré est un décor qui vole la lecture.
 * — 05 à 07 le joueur : os et jade. Aucun ennemi n'y a droit.
 * — 08 et 09 l'adversaire : tout ce qui peut tuer est rose ou grenat.
 * — 10 et 11 les explosions, et rien d'autre. Un pixel jaune à l'écran veut
 *   dire « énergie, maintenant », jamais « décor » : c'est une information de
 *   jeu obtenue gratuitement, et elle survit à l'écran saturé de projectiles.
 */
const HEX: readonly string[] = [
  '#0a0810', // 00 CONTOUR
  '#141a2a', // 01 NUIT
  '#232c42', // 02 ARDOISE
  '#39435c', // 03 BASALTE
  '#565f78', // 04 BRUME
  '#ece7d9', // 05 OS
  '#3fd0b4', // 06 JADE
  '#63aaa3', // 07 JADE_SOMBRE — remontée de L 25,8 à 58,0 ; voir ci-dessous
  '#ff6f9a', // 08 ROSE
  '#c37a93', // 09 GRENAT — remontée de L 18,4 à 57,5 ; voir ci-dessous
  '#ffd23f', // 10 JAUNE
  '#f2701a', // 11 ORANGE
  '#ffffff', // 12 BLANC — le flash, et rien d'autre
];

/**
 * ─── LE TREIZIÈME INDICE, ET POURQUOI IL N'EST PAS UNE COULEUR DE PLUS ──────
 *
 * Les douze premiers décrivent le monde : un décor, deux camps, des explosions.
 * Le treizième ne décrit rien — c'est l'indice qu'une entité **emprunte** pendant
 * les quelques images qui suivent un coup encaissé, et qu'elle rend aussitôt.
 * Aucun squelette, aucun plan, aucune tuile, aucun projectile ne le porte à
 * l'arrêt ; un test le tient.
 *
 * Il vaut le blanc plein plutôt qu'un blanc cassé pour une raison mécanique :
 * `OS` culmine déjà à 90,55 de luma, et le flash doit **dépasser tout le reste**.
 * Cent est le seul nombre qui reste au-dessus quoi qu'il arrive aux douze autres.
 *
 * Les écarts, mesurés et non supposés : 36,7 points contre `JADE` et 37,7 contre
 * `ROSE` — les deux corps —, 42,0 contre `JADE_SOMBRE` et 42,5 contre `GRENAT`
 * — les deux membres. Toutes les grandes surfaces d'entité passent donc la barre
 * des vingt points, celle-là même qui sépare une entité du décor.
 *
 * **La seule couleur qui ne la passe pas est `OS`, à 9,45 points**, et c'est
 * assumé : `OS` n'est porté que par la visière du héros, une fente d'un pixel et
 * demi, et par les balles — qui ne flashent jamais. Le reste du pantin saute de
 * quarante points dans la même image. Ce qui se lit d'ailleurs, plus que la
 * clarté, c'est que **toute** la silhouette prend une seule valeur d'un coup :
 * un pantin qui a douze nuances devient une découpe blanche.
 */

/**
 * Un octet du littéral, lu par `Number` plutôt que par `parseInt(…, 16)`.
 *
 * La base seize s'écrirait alors en clair, et `check-reglages` la confondrait —
 * à juste titre — avec le pas de la grille de tuiles.
 */
const octet = (hex: string, i: number): number => Number(`0x${hex.slice(i, i + 2)}`);

/** `0xRRGGBB`, ce que le client charge une fois pour toutes. */
export const PALETTE: Uint32Array = new Uint32Array(NB_COULEURS);

/**
 * La luma perçue, en **centièmes de point** : 6331 se lit « 63,31 % ».
 *
 * Des centièmes entiers plutôt qu'un flottant, parce que la simulation est
 * entière et qu'un seuil de contraste doit se comparer sans surprise.
 */
export const LUMA: Int32Array = new Int32Array(NB_COULEURS);

/** La teinte en degrés, `-1` pour un gris. Elle sert au garde-fou d'archétype. */
export const TEINTE: Int32Array = new Int32Array(NB_COULEURS);

/**
 * ─── LES DEUX COULEURS DE MEMBRE, ET POURQUOI ELLES ONT CHANGÉ DE VALEUR ────
 *
 * `GRENAT` valait `#6b1030`, soit une luma de **18,4**. `ARDOISE`, la couleur
 * des plateformes traversables, vaut 17,2 ; `BASALTE`, celle des tuiles solides,
 * 26,2. Un tibia ennemi de 1,5 px de large posé sur une plateforme différait
 * donc du fond de **1,2 point de luma** — autant dire qu'il n'existait pas.
 * `JADE_SOMBRE` était pire encore contre `BASALTE` : **0,4 point**.
 *
 * Dans un jeu où l'on meurt en un coup, un membre d'ennemi invisible sur le
 * décor n'est pas un défaut d'esthétique, c'est une mort que le joueur n'a pas
 * vue venir.
 *
 * Les deux sont remontées **en valeur seulement** : la teinte ne bouge pas d'un
 * degré (174° et 339°), et le chroma de chacune vaut exactement la moitié de
 * celui de sa couleur de corps — 49 contre 98 pour `JADE`, 48 contre 96 pour
 * `ROSE`. Le membre garde donc l'aspect d'une pièce « un cran plus loin », la
 * profondeur feinte que `ecartF` fait déjà en géométrie, faite ici en couleur.
 *
 * Ce que ça produit, et c'est tout l'objet du changement : `min(L entité)` passe
 * de 18,4 à **57,5** contre `max(L décor)` à 37,3. Les vingt points d'écart
 * deviennent **structurels** — ils tiennent sur toutes les surfaces d'entité,
 * membres compris, au lieu des seules grandes surfaces.
 */

/** Aucun plan de décor au-dessus de 40 % : la bande claire est aux entités. */
export const SEUIL_DECOR = 4000;

/**
 * Vingt points de luma entre une grande surface d'entité et le décor le plus
 * clair. En dessous, deux aplats voisins se confondent une fois désaturés.
 */
export const SEUIL_ECART = 2000;

/** Le contour est presque noir, sans quoi il cesse de tenir la silhouette. */
export const SEUIL_CONTOUR = 800;

function teinteDe(r: number, v: number, b: number): number {
  const max = Math.max(r, v, b);
  const min = Math.min(r, v, b);
  const d = max - min;
  if (d === 0) return -1;
  let t = 0;
  if (max === r) t = Math.round((60 * (v - b)) / d);
  else if (max === v) t = Math.round((60 * (b - r)) / d) + 120; // check-reglages: 120 est ici le secteur vert du cercle des teintes, en degrés, et non une durée d'invulnérabilité
  else t = Math.round((60 * (r - v)) / d) + 240;
  return ((t % 360) + 360) % 360;
}

for (let i = 0; i < NB_COULEURS; i += 1) {
  const hex = HEX[i]!;
  const r = octet(hex, 1);
  const v = octet(hex, 3);
  const b = octet(hex, 5);
  PALETTE[i] = ((r << 16) | (v << 8) | b) >>> 0;
  // Rec. 601 : 0,299 R + 0,587 V + 0,114 B, ramené sur cent points et exprimé
  // en centièmes. Tout est entier, donc la valeur est la même partout.
  LUMA[i] = Math.round(((299 * r + 587 * v + 114 * b) * 10) / 255);
  TEINTE[i] = teinteDe(r, v, b);
}
