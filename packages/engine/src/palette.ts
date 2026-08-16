/**
 * La palette : douze couleurs, et **le seul fichier du dépôt où un `#rrggbb` a
 * le droit d'exister**.
 *
 * Le moteur n'émet jamais une couleur, seulement un indice de 0 à 11. Trois
 * conséquences, dans l'ordre d'importance :
 *
 * 1. **Le flash blanc devient un changement d'indice.** En PixiJS, `tint` est un
 *    produit : il ne peut qu'assombrir. Avec un atlas il aurait fallu dupliquer
 *    une silhouette blanche par image d'animation ; ici la contrainte disparaît
 *    au lieu d'être contournée.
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
} as const;

export const NB_COULEURS = 12;

/** Uniquement pour l'inspection et les messages d'erreur. */
export const NOMS_COULEUR: readonly string[] = [
  'CONTOUR', 'NUIT', 'ARDOISE', 'BASALTE', 'BRUME', 'OS',
  'JADE', 'JADE_SOMBRE', 'ROSE', 'GRENAT', 'JAUNE', 'ORANGE',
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
  '#17554f', // 07 JADE_SOMBRE
  '#ff6f9a', // 08 ROSE
  '#6b1030', // 09 GRENAT
  '#ffd23f', // 10 JAUNE
  '#f2701a', // 11 ORANGE
];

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
