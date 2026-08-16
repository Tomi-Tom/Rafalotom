#!/usr/bin/env node
/**
 * gen-angles — le seul fichier du dépôt qui a le droit d'appeler `Math.sin`.
 *
 * Il tourne hors ligne et écrit `packages/engine/src/poses.ts`. Le jeu ne lit
 * jamais ce script : il lit le tableau d'entiers qu'il a produit, versionné dans
 * le dépôt. C'est la raison même de l'exemption accordée par
 * `check-transcendantes` — `Math.sin` n'est pas spécifiée bit-à-bit par
 * ECMA-262, donc deux moteurs JavaScript ont le droit de ne pas s'accorder au
 * dernier bit. Une seule occurrence dans la simulation et le rejeu ne rejoue
 * plus. Ici, l'incertitude est consommée une fois, à la génération, par un
 * humain qui relit le résultat.
 *
 * Ce qu'il engendre :
 *
 * 1. `SIN`, 256 entrées en Q24.8. Le premier quadrant est calculé, le reste est
 *    **recopié par symétrie** plutôt que recalculé : c'est ce qui garantit
 *    `SIN[128-i] === SIN[i]` exactement, y compris si un arrondi tombait pile
 *    sur un demi.
 * 2. Les tables de poses du héros, reprises telles quelles de
 *    `docs/conception/04-pantin.md` §5 — leurs valeurs ont été vérifiées
 *    numériquement, on ne les retouche pas ici.
 * 3. Les onze poses nommées d'ennemi réclamées par `docs/conception/05-ennemis.md`.
 *
 * Pourquoi engendrer des tables qu'on aurait pu taper : parce qu'une table tapée
 * à la main se désaligne. Ici la largeur d'une pose, l'ordre des colonnes et les
 * durées cumulées sont *calculés* depuis une seule description, et une colonne
 * oubliée fait échouer la génération au lieu de décaler silencieusement dix
 * poses.
 *
 * Chaque table est émise sur **une seule ligne**, avec une exemption nommée
 * `check-reglages` en bout de ligne : un angle qui vaut 192 est un trois-quarts
 * de tour, il n'a rien à voir avec `ANCRE_DROITE`. La ligne unique fait que
 * l'exemption se lit d'un coup d'œil au lieu d'être répétée cent fois.
 *
 * Usage: node scripts/gen-angles.mjs
 */

import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SORTIE = fileURLToPath(new URL('../packages/engine/src/poses.ts', import.meta.url));

// ─── 1. La table de sinus ───────────────────────────────────────────────────

const TOUR = 256;
const UN = 256; // 1,0 px en Q24.8 — voir reglages.ts

/**
 * `SIN[i] = round(256 · sin(2πi/256))`.
 *
 * Seul le premier quadrant sort de `Math.sin` ; les trois autres en sont déduits
 * par les identités exactes du sinus. Un arrondi ne peut donc pas casser la
 * symétrie, et le test n° 2 du pantin devient une tautologie vérifiée plutôt
 * qu'une coïncidence.
 */
function tableSinus() {
  const sin = new Int32Array(TOUR);
  for (let i = 0; i <= TOUR / 4; i += 1) {
    sin[i] = Math.round(UN * Math.sin((2 * Math.PI * i) / TOUR)) | 0;
  }
  for (let i = 0; i <= TOUR / 4; i += 1) {
    sin[TOUR / 2 - i] = sin[i];
    sin[TOUR / 2 + i] = -sin[i] | 0;
    sin[(TOUR - i) % TOUR] = -sin[i] | 0;
  }
  return sin;
}

// ─── 2. Les colonnes du vecteur de pose ─────────────────────────────────────

/**
 * L'ordre est celui de `A` dans `pose.ts`, et il est écrit ici une fois pour
 * toutes : les tables ci-dessous se lisent comme le tableau de la spécification,
 * et c'est la génération qui les met dans l'ordre machine.
 */
const COLONNES = [
  'TORSE', 'TETE',
  'CUISSE_N', 'TIBIA_N', 'CUISSE_F', 'TIBIA_F',
  'EPAULE_N', 'COUDE_N', 'EPAULE_F', 'COUDE_F',
  'DX', 'DY',
];

/** Une pose est décrite par ses douze colonnes nommées. Rien n'est positionnel. */
function vecteur(p) {
  const out = [];
  for (let i = 0; i < COLONNES.length; i += 1) {
    const nom = COLONNES[i];
    if (!(nom in p)) throw new Error(`pose incomplète : colonne « ${nom} » absente`);
    const v = p[nom];
    if (!Number.isInteger(v)) throw new Error(`colonne « ${nom} » : ${v} n'est pas un entier`);
    out.push(v | 0);
  }
  for (const nom of Object.keys(p)) {
    if (!COLONNES.includes(nom)) throw new Error(`colonne inconnue : « ${nom} »`);
  }
  return out;
}

/** Aplatit une liste de poses en une seule table, sans jamais compter à la main. */
function aplatit(poses) {
  const out = [];
  for (const p of poses) out.push(...vecteur(p));
  return out;
}

const pose = (TORSE, TETE, CUISSE_N, TIBIA_N, CUISSE_F, TIBIA_F,
  EPAULE_N, COUDE_N, EPAULE_F, COUDE_F, DX, DY) => ({
  TORSE, TETE, CUISSE_N, TIBIA_N, CUISSE_F, TIBIA_F,
  EPAULE_N, COUDE_N, EPAULE_F, COUDE_F, DX, DY,
});

// ─── 3. Les poses du héros — 04-pantin.md §5, valeurs vérifiées ─────────────

/** `V` marque les deux cases que la visée remplace. La valeur écrite est inerte. */
const V = 0;

const REPOS = pose(196, 193, 62, 66, 68, 62, V, V, 70, 76, 0, 0);

/**
 * Six poses de trois ticks : dix-huit ticks de cycle, 0,30 s. Les poses 3 à 5
 * sont les poses 0 à 2 avec les rôles de jambes échangés — la moitié de la table
 * est donc testable par symétrie plutôt que relue.
 */
const COURSE = [
  pose(200, 195, 44, 44, 86, 86, V, V, 44, 20, 0, 0),
  pose(200, 195, 48, 80, 34, 124, V, V, 62, 36, 0, UN),
  pose(200, 195, 84, 86, 6, 64, V, V, 84, 60, 0, -UN),
  pose(200, 195, 86, 86, 44, 44, V, V, 88, 64, 0, 0),
  pose(200, 195, 34, 124, 48, 80, V, V, 70, 44, 0, UN),
  pose(200, 195, 6, 64, 84, 86, V, V, 50, 24, 0, -UN),
];

const SAUT = pose(200, 196, 6, 82, 36, 110, V, V, 216, 200, 0, 0);
const CHUTE = pose(196, 193, 24, 76, 48, 92, V, V, 100, 96, 0, 0);
const ACCROUPI = pose(190, 188, 10, 92, 28, 108, V, V, 40, 60, 0, 6 * UN);
const TOUCHE = pose(184, 178, 52, 84, 42, 62, 210, 226, 200, 216, -UN, UN);
const DUREE_TOUCHE = 6;

/** La respiration du repos : ±1 px toutes les 32 images, soit 0,94 Hz. */
const DECALAGE_RESPIRATION = 5;

/** Cinq poses, durées 2 / 4 / 6 / 6 / ∞. Le cadavre est permanent. */
const MORT = [
  pose(186, 180, 52, 84, 42, 62, 206, 224, 200, 218, -UN, UN),
  pose(172, 166, 44, 88, 36, 70, 190, 210, 186, 206, -2 * UN, 3 * UN),
  pose(156, 150, 28, 92, 24, 80, 172, 196, 170, 192, -3 * UN, 6 * UN),
  pose(144, 140, 12, 60, 16, 52, 152, 176, 150, 172, -4 * UN, 9 * UN),
  pose(136, 132, 0, 12, 4, 8, 140, 160, 138, 158, -5 * UN, 11 * UN + (UN >> 1)),
];
const DUREES_MORT = [2, 4, 6, 6];

/**
 * Surcouche de tir : trois ticks, trois colonnes touchées — épaule armée, coude
 * armé, et le bassin qui recule d'un pixel. Les jambes ne bougent pas : c'est
 * toute la leçon torse/jambes, et c'est ce qui empêche le tir de multiplier les
 * poses de locomotion par cinq.
 */
const TIR = [
  [-10, -10, -UN],
  [-5, -5, -UN >> 1],
  [-2, -2, 0],
];

/** Quatre poses de quatre ticks. Le projectile part au tick 8, entrée de la pose 2. */
const GRENADE = [
  [188, 168, 150],
  [184, 150, 128],
  [202, 226, 246],
  [198, 8, 24],
];
const TICKS_PAR_POSE_GRENADE = 4;
const TICK_LACHER_GRENADE = 8;

/** Cinq nombres pour huit directions : les quatre gauches sont une négation. */
const ANGLE_VISEE = [192, 224, 0, 32, 64];

// ─── 4. Les onze poses nommées d'ennemi — 05-ennemis.md ─────────────────────

/**
 * Une pose par état des deux machines. Elles sont **pilotées de l'extérieur** :
 * aucune horloge, aucune transition implicite ici. Le domaine des ennemis choisit
 * la pose, celle-ci la dessine — sinon le télégraphe et l'état divergent, et le
 * jeu ment au joueur.
 *
 * Les deux télégraphes sont des poses, jamais un effet :
 * — `FANTASSIN_EPAULE` monte la bouche de l'arme de plus de 14 px par rapport à
 *   `FANTASSIN_MARCHE`, et élargit la silhouette de plus de 5 px ;
 * — `GUETTEUR_BRAS_TENDU` fait plus que doubler la hauteur de `GUETTEUR_ENFOUI`.
 *
 * Les angles de jambes sont choisis pour que la cheville retombe à un pixel du
 * sol dans toutes les poses debout, accroupies et postées — l'épaisseur du pied
 * comble ce pixel. La règle qui le rend automatique est
 * `hanche = cuisse + tibia + 1 px` (voir `silhouette.ts`) : jambe tendue et
 * verticale, la cheville tombe exactement à -1 px.
 */
const ENNEMIS = [
  ['FANTASSIN_MARCHE', pose(198, 195, 48, 80, 34, 124, 58, 62, 70, 50, 0, UN)],
  ['FANTASSIN_EPAULE', pose(192, 190, 58, 70, 66, 64, 0, 0, 20, 0, 0, 0)],
  ['FANTASSIN_TIR', pose(194, 192, 58, 70, 66, 64, 252, 252, 16, 252, -UN, 0)],
  ['FANTASSIN_REPLI', pose(190, 186, 64, 85, 50, 80, 40, 48, 88, 68, -UN, UN)],
  ['FANTASSIN_CHUTE', pose(140, 136, 8, 20, 12, 16, 144, 164, 142, 162, -5 * UN, 11 * UN + (UN >> 1))],
  ['GUETTEUR_ENFOUI', pose(224, 210, 228, 47, 230, 45, 88, 104, 92, 108, -UN, 9 * UN + (UN >> 1))],
  ['GUETTEUR_TAPI', pose(222, 208, 232, 64, 234, 55, 76, 92, 84, 100, -UN >> 1, 8 * UN + (UN >> 1))],
  ['GUETTEUR_BRAS_TENDU', pose(200, 196, 62, 66, 68, 62, 32, 32, 60, 76, UN >> 1, 0)],
  ['GUETTEUR_TIR', pose(202, 198, 62, 66, 68, 62, 28, 28, 58, 74, 0, 0)],
  ['GUETTEUR_DEBOUT', pose(196, 193, 62, 66, 68, 62, 64, 66, 70, 78, 0, 0)],
  ['GUETTEUR_CHUTE', pose(150, 144, 30, 90, 20, 78, 176, 196, 170, 190, -3 * UN, 7 * UN)],
];

// ─── 5. L'émission ──────────────────────────────────────────────────────────

const GARDE = '// check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages';

function tableau(nom, valeurs, quoi) {
  return `/** ${quoi} */\nexport const ${nom}: Int32Array = new Int32Array([${valeurs.join(', ')}]); ${GARDE}\n`;
}

/**
 * Même exemption que les tables, et pour la même raison : `DUREE_GRENADE` vaut
 * seize ticks, ce qui est aussi le pas de la grille de décor. Deux grandeurs
 * sans rapport qui partagent un chiffre — sans cette porte nommée,
 * `check-reglages` demanderait d'importer `TUILE` pour compter des images.
 */
function entier(nom, valeur, quoi) {
  return `/** ${quoi} */\nexport const ${nom} = ${valeur}; ${GARDE}\n`;
}

const sin = tableSinus();

/** Durées cumulées : le lecteur de la table de mort compare, il n'additionne pas. */
const finsMort = [];
let cumul = 0;
for (const d of DUREES_MORT) { cumul += d; finsMort.push(cumul); }

const noms = ENNEMIS.map(([n]) => n);
const indices = noms.map((n, i) => `  ${n}: ${i},`).join('\n');

const morceaux = [];

morceaux.push(`/**
 * Les tables d'angles — **engendré par \`scripts/gen-angles.mjs\`, ne pas éditer**.
 *
 * C'est le fichier de direction artistique du pantin : le régler, c'est éditer
 * les nombres du générateur puis relancer \`node scripts/gen-angles.mjs\`. Rien
 * ici n'est calculé à l'exécution — ni sinus, ni interpolation, ni horloge.
 *
 * Toutes les valeurs sont **face à droite**. La direction gauche n'est pas une
 * table : c'est une négation des x locaux au moment de l'émission, et c'est ce
 * qui divise par deux la surface de test.
 *
 * Les angles sont **absolus**, en 1/256 de tour : \`0\` vers l'avant, \`64\` vers
 * le bas, \`128\` vers l'arrière, \`192\` vers le haut. Absolus et non relatifs au
 * parent, pour deux raisons : une table se lit alors directement — « cuisse à
 * 64 » veut dire « verticale » — et aucune erreur ne s'accumule le long de la
 * chaîne cinématique.
 */
`);

morceaux.push(entier('POSE_LONGUEUR', COLONNES.length,
  'Douze entiers, et c\'est tout un personnage : dix angles et deux décalages.'));
morceaux.push('\n');

morceaux.push(tableau('SIN', [...sin],
  'sin(a)·256 en Q24.8, 256 entrées. `cos(a) = SIN[(a + 64) & 255]`. Tout le budget trigonométrique du jeu tient dans deux lectures.'));
morceaux.push('\n');

morceaux.push(tableau('ANGLE_VISEE', ANGLE_VISEE,
  'Haut, haut-avant, avant, bas-avant, bas. Huit directions de tir en cinq nombres : les quatre gauches sortent de la négation des x.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_REPOS', vecteur(REPOS), 'La pose de repos. La respiration s\'ajoute sur DY.'));
morceaux.push(entier('DECALAGE_RESPIRATION', DECALAGE_RESPIRATION,
  'La respiration bascule tous les 32 ticks : `(tickEtat >> 5) & 1`. Un décalage plutôt qu\'un modulo, donc aucune division dans le chemin chaud.'));
morceaux.push(entier('AMPLITUDE_RESPIRATION', -UN,
  'Un pixel vers le haut une image sur deux de la période. Négatif : y croît vers le bas.'));
morceaux.push(tableau('TABLE_COURSE', aplatit(COURSE), 'Six poses de course, à la suite.'));
morceaux.push(entier('TICKS_PAR_POSE_COURSE', 3, 'Trois ticks par pose : 20 poses par seconde.'));
morceaux.push(entier('NB_POSES_COURSE', COURSE.length, 'Six poses ; les trois dernières sont les trois premières, jambes échangées.'));
morceaux.push(entier('CYCLE_COURSE', COURSE.length * 3, 'Dix-huit ticks, soit 0,30 s de foulée.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_SAUT', vecteur(SAUT), 'Montée : genou avant à l\'horizontale, bras libre levé.'));
morceaux.push(tableau('TABLE_CHUTE', vecteur(CHUTE), 'Descente : jambes dépliées vers le sol, bras libre en arrière.'));
morceaux.push(tableau('TABLE_ACCROUPI', vecteur(ACCROUPI), 'Bassin descendu de 6 px : la silhouette passe de 24 à 18 px.'));
morceaux.push(tableau('TABLE_TOUCHE', vecteur(TOUCHE), 'Torse cambré, deux bras en l\'air. Le bras armé quitte la visée.'));
morceaux.push(entier('DUREE_TOUCHE', DUREE_TOUCHE,
  'Six ticks, puis l\'état précédent revient. C\'est la machine à états qui le tient, pas `pose()`.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_MORT', aplatit(MORT), 'Cinq poses de mort, à la suite. La dernière est tenue indéfiniment.'));
morceaux.push(entier('NB_POSES_MORT', MORT.length, 'Cinq poses ; la cinquième est le cadavre, tenu sans fin.'));
morceaux.push(tableau('FINS_MORT', finsMort,
  'Ticks de fin cumulés des quatre premières poses de mort. La cinquième n\'a pas de fin.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_TIR', TIR.flat(),
  'Surcouche de tir : par tick, l\'écart appliqué à EPAULE_N, COUDE_N et DX. Négatif, donc l\'arme se relève et le bassin recule.'));
morceaux.push(entier('DUREE_TIR', TIR.length, 'Trois ticks de recul, puis plus rien.'));
morceaux.push(entier('DUREE_ECLAIR_BOUCHE', 2, 'Deux images d\'éclair de bouche, pas une de plus.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_GRENADE', GRENADE.flat(),
  'Surcouche de grenade : par pose, les valeurs qui écrasent TORSE, EPAULE_N et COUDE_N. Les jambes restent à la locomotion.'));
morceaux.push(entier('TICKS_PAR_POSE_GRENADE', TICKS_PAR_POSE_GRENADE, 'Quatre ticks par pose.'));
morceaux.push(entier('NB_POSES_GRENADE', GRENADE.length, 'Quatre poses d\'armé et de lancer.'));
morceaux.push(entier('DUREE_GRENADE', GRENADE.length * TICKS_PAR_POSE_GRENADE, 'Seize ticks en tout.'));
morceaux.push(entier('TICK_LACHER_GRENADE', TICK_LACHER_GRENADE,
  'Le projectile part ici, à l\'entrée exacte de la pose 2, et il naît au poignet dessiné.'));
morceaux.push('\n');

morceaux.push(tableau('TABLE_ENNEMI', aplatit(ENNEMIS.map(([, p]) => p)),
  'Les onze poses nommées, une par état des deux machines à états d\'ennemi.'));
morceaux.push(`/**
 * Les onze poses nommées, indexées. Le domaine des ennemis choisit, le pantin
 * dessine : aucun télégraphe ne passe par un effet ou un flash, c'est la pose
 * qui l'exprime.
 */
export const POSE_ENNEMI = {
${indices}
} as const;

/** Uniquement pour l'inspection. La simulation ne lit jamais un nom. */
export const NOMS_POSE_ENNEMI: readonly string[] = [
${noms.map((n) => `  '${n}',`).join('\n')}
];

/** Onze, et le test le vérifie plutôt que de le croire. */
export const NB_POSES_ENNEMI = ${ENNEMIS.length};
`);

writeFileSync(SORTIE, morceaux.join(''), 'utf8');

console.log(
  `gen-angles — ${SORTIE} écrit : ${sin.length} sinus, `
  + `${COURSE.length + MORT.length + ENNEMIS.length + 5} poses, ${COLONNES.length} colonnes.`,
);
