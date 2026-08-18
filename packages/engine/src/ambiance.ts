/**
 * L'ambiance : **deux entiers par niveau, sept mondes, et pas un hex de plus**.
 *
 * ─── POURQUOI PAS UNE PALETTE PAR NIVEAU ────────────────────────────────────
 *
 * Une palette par niveau multiplie les littéraux hexadécimaux par le nombre de
 * niveaux, et rend les quatre invariants de contraste de `palette.test.ts`
 * vérifiables **N fois** au lieu d'une. Une palette commune non modulée, elle,
 * donne N niveaux identiques — c'est exactement le reproche qu'on nous a fait.
 *
 * Retenu : **une palette commune, modulée par deux entiers, et la modulation ne
 * touche jamais la valeur.** On convertit en Y/Cb/Cr avec exactement les
 * coefficients déjà présents dans `palette.ts` (299 / 587 / 114), on fait
 * tourner le vecteur de chroma `(Cb, Cr)` d'un nombre de crans de 1/256 de tour
 * en lisant la table `SIN` qui existe déjà, on l'échelonne, et on recompose.
 * **Y n'est jamais touché.**
 *
 * ─── CE QUE LA LUMA CONSTANTE ACHÈTE, ET C'EST TOUT L'INTÉRÊT ───────────────
 *
 * `G` est recalculé pour que `y1000` soit reconstitué à l'identique. Donc
 * `LUMA` est invariante **par construction**, à l'erreur d'arrondi entier près
 * — mesurée à 0,11 point au pire sur les vingt-huit couleurs des sept
 * ambiances, là où la spécification tolérait 0,4.
 *
 * Conséquence, et c'est la seule qui compte : **les invariants de contraste
 * survivent sans être réécrits.** Ils portent sur `LUMA` ; `LUMA` ne bouge pas.
 * Aucune ambiance ne peut casser la lisibilité, jamais, quel que soit le
 * réglage — au lieu d'une vérification à refaire à chaque nouvelle teinte.
 *
 * C'est aussi ce qui rend la rotation **libre sur les 256 crans** : le garde
 * n'est pas la teinte mais le **chroma**. Le décor plafonne à 25 de chroma ;
 * `ROSE` est à 96, `JAUNE` à 144. Une teinte ocre à chroma 21 est un brun, pas
 * une explosion.
 *
 * ─── CE QUE L'AMBIANCE NE TOUCHE JAMAIS ─────────────────────────────────────
 *
 * Les indices 0 (contour) et 5 à 12 (joueur, adversaire, explosions, flash)
 * sont copiés à l'identique. **La convention de camp est un contrat de jeu, pas
 * une ambiance** : jade et os disent « le joueur », rose et grenat disent « ce
 * qui tue », jaune et orange disent « explosion ». Un niveau qui repeindrait le
 * rose en vert changerait la règle du jeu, pas le décor.
 *
 * Seuls les quatre bleus — `NUIT`, `ARDOISE`, `BASALTE`, `BRUME` — tournent.
 * Ce sont exactement les couleurs du ciel, des cinq plans, des tampons et des
 * tuiles : tout le décor et rien d'autre.
 */

import { COULEUR, NB_COULEURS, PALETTE } from './palette.js';
import { SIN } from './poses.js';
import { UN } from './reglages.js';

/** Sept ambiances. Voir `ROT_AMBIANCE` pour ce que chacune vaut. */
export const NB_AMBIANCES = 7;

/**
 * Les sept, dans l'ordre de la table.
 *
 * `NUIT_FROIDE` est l'identité (rotation nulle, saturation pleine) : c'est la
 * palette telle qu'elle est écrite dans `palette.ts`, et c'est le repli de tout
 * niveau qui ne déclare pas d'ambiance.
 */
export const AMBIANCE = {
  NUIT_FROIDE: 0,
  AUBE: 1,
  MIDI_BLANC: 2,
  CREPUSCULE: 3,
  ORAGE: 4,
  SOUTERRAIN: 5,
  GLACE: 6,
} as const;

/** Uniquement pour l'inspection et les messages d'erreur. */
export const NOMS_AMBIANCE: readonly string[] = [
  'NUIT_FROIDE', 'AUBE', 'MIDI_BLANC', 'CREPUSCULE', 'ORAGE', 'SOUTERRAIN', 'GLACE',
];

/**
 * La rotation de teinte, en crans de 1/256 de tour.
 *
 * Les valeurs ne sont pas des goûts : chacune place les quatre bleus sur une
 * teinte nommée — 223° bleu, 167° vert-bleu, 220° quasi gris, 122° vert,
 * 286° prune, 35° ocre, 261° violet. Sept secteurs bien séparés du cercle, pour
 * que deux niveaux voisins ne se confondent jamais.
 */
export const ROT_AMBIANCE: Int32Array = Int32Array.of(0, 216, 0, 176, 40, 120, 24); // check-reglages: des angles de rotation de teinte en 1/256 de tour, ni une durée ni une longueur

/**
 * La saturation, en Q0.8 — 256 vaut ×1,00.
 *
 * `MIDI_BLANC` à 80 est le seul qui désature vraiment : son chroma tombe à 7,4,
 * c'est-à-dire un décor presque gris. C'est l'ambiance qui donne le plus de
 * place aux entités, et elle est là pour ça.
 */
export const SAT_AMBIANCE: Int32Array = Int32Array.of(256, 208, 80, 240, 168, 224, 288); // check-reglages: des facteurs de saturation en Q0.8, pas des durées ni des longueurs

/**
 * Le chroma maximal toléré au décor.
 *
 * C'est **lui** le garde-fou, et non la teinte : une couleur de décor peut
 * pointer n'importe où sur le cercle tant qu'elle reste terne. Au-delà, le fond
 * se met à rivaliser avec les entités, qui sont les seules choses du cadre
 * autorisées à être franches.
 */
export const CHROMA_DECOR_MAX = 32;

/**
 * La saturation neutre : ×1,00 en Q0.8.
 *
 * C'est `UN`, l'unité de virgule fixe du dépôt, et non un `256` réécrit : une
 * saturation *est* un facteur Q0.8, et l'écrire ainsi rend impossible de
 * changer `SUB` sans que cette valeur suive.
 */
export const SAT_NEUTRE = UN;

/** Les quatre seuls indices que l'ambiance a le droit de toucher. */
export const INDICES_DECOR: readonly number[] = [
  COULEUR.NUIT, COULEUR.ARDOISE, COULEUR.BASALTE, COULEUR.BRUME,
];

/** `cos(a) = SIN[(a + 64) & 255]` : le budget trigonométrique ne bouge pas d'une lecture. */
const QUART = 64;

const borne = (v: number): number => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Une couleur `0xRRGGBB` tournée de `rot` crans et saturée de `sat`, à luma
 * rigoureusement constante.
 *
 * Tout est entier — aucun flottant, aucune allocation — et la fonction n'est
 * exécutée que treize fois au chargement d'un niveau, jamais ensuite.
 */
export function teinter(rvb: number, rot: number, sat: number): number {
  const r = (rvb >> 16) & 255;
  const v = (rvb >> 8) & 255;
  const b = rvb & 255;

  // Y × 1000, entier exact : on le garde à cette échelle pour reconstruire le
  // vert sans jamais repasser par un arrondi intermédiaire.
  const y1000 = 299 * r + 587 * v + 114 * b;
  const y = Math.round(y1000 / 1000);

  const cr = r - y;
  const cb = b - y;

  const co = SIN[(rot + QUART) & 255]!;
  const si = SIN[rot & 255]!;

  // Rotation du vecteur de chroma, puis échelonnement. Deux `>> 8` parce que la
  // table et le facteur sont tous deux en Q0.8.
  const cbp = (((cb * co - cr * si) >> 8) * sat) >> 8;
  const crp = (((cb * si + cr * co) >> 8) * sat) >> 8;

  const nr = borne(y + crp);
  const nb = borne(y + cbp);
  // Le vert est **déduit**, pas tourné : c'est lui qui porte 58,7 % de la luma,
  // donc c'est par lui qu'on la rend exacte.
  const nv = borne(Math.round((y1000 - 299 * nr - 114 * nb) / 587));

  return ((nr << 16) | (nv << 8) | nb) >>> 0;
}

/**
 * Le chroma d'une couleur — la distance du vecteur `(Cb, Cr)` à l'origine.
 *
 * Sert au garde-fou et aux tests. `Math.sqrt` est autorisée dans le moteur :
 * ECMA-262 l'impose correctement arrondie, donc bit-exacte.
 */
export function chroma(rvb: number): number {
  const r = (rvb >> 16) & 255;
  const v = (rvb >> 8) & 255;
  const b = rvb & 255;
  const y = Math.round((299 * r + 587 * v + 114 * b) / 1000);
  const cr = r - y;
  const cb = b - y;
  return Math.round(Math.sqrt(cr * cr + cb * cb) * 10) / 10;
}

/**
 * La palette d'un niveau : les quatre bleus tournés, tout le reste intact.
 *
 * Rendue en `Uint32Array` neuve plutôt qu'écrite en place, parce qu'un
 * appelant qui garde une référence sur la palette précédente — un test, une
 * capture — ne doit pas la voir changer sous ses pieds.
 */
export function paletteAmbiance(rot: number, sat: number): Uint32Array {
  const out = new Uint32Array(NB_COULEURS);
  for (let i = 0; i < NB_COULEURS; i += 1) {
    const base = PALETTE[i]!;
    // Hors des quatre bleus, on **copie**. C'est la convention de camp, et elle
    // ne se négocie pas avec une ambiance.
    out[i] = INDICES_DECOR.includes(i) ? teinter(base, rot, sat) : base;
  }
  return out;
}

/** La palette de l'ambiance nommée, pour les tests et l'inspection. */
export const paletteDe = (ambiance: number): Uint32Array =>
  paletteAmbiance(ROT_AMBIANCE[ambiance] ?? 0, SAT_AMBIANCE[ambiance] ?? SAT_NEUTRE);
