#!/usr/bin/env node
/**
 * check-transcendantes — les fonctions que la spécification interdit.
 *
 * `Math.sin` et compagnie ne sont pas spécifiées bit-à-bit par ECMA-262 : deux
 * moteurs JavaScript, ou deux versions du même, ont le droit de rendre des
 * valeurs différentes au dernier bit. Une seule d'entre elles dans la
 * simulation, et le rejeu ne rejoue plus.
 *
 * **Le périmètre est `packages/engine/src/`, et rien d'autre.** L'interdit
 * existe pour le déterminisme de la simulation ; le client ne simule pas. Un
 * `Math.exp` dans l'enveloppe d'un bruitage ou un `Math.sin` dans une table
 * d'angles de rendu ne peuvent faire diverger aucun rejeu — les étendre au
 * client, c'était condamner du code parfaitement légitime, et un `check:` qui
 * crie pour rien finit désactivé. Le pantin, lui, vit dans le moteur (arbitrage
 * A1 : la frontière est géométrique), donc la tentation d'écrire `Math.cos` est
 * bien dans le champ.
 *
 * `Math.sqrt` est **autorisée** : ECMA-262 l'impose correctement arrondie, donc
 * bit-exacte. C'est écrit ici pour que personne ne la retire « par prudence ».
 * Sont également autorisées, et la liste est fermée : `abs`, `min`, `max`,
 * `floor`, `ceil`, `round`, `trunc`, `sign`, `imul`, `sqrt`.
 *
 * Une seule exemption, nommée : `scripts/gen-angles.mjs`, qui **engendre** les
 * tables d'angles hors ligne. Son résultat est un tableau d'entiers versionné,
 * et le jeu ne lit que le tableau — le script vérifie donc aussi que personne
 * ne l'importe.
 *
 * Usage: npm run check:transcendantes
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * Les noms sont écrits en chaînes, et les regex sont construites à partir
 * d'elles : le script se dépouille lui-même de ses chaînes avant analyse, donc
 * il ne se dénonce pas si un jour quelqu'un élargit le périmètre à `scripts/`.
 */
const INTERDITES = [
  'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2',
  'pow', 'exp', 'expm1', 'log', 'log2', 'log10', 'log1p',
  'hypot', 'cbrt', 'sinh', 'cosh', 'tanh', 'fround',
];

/** L'exemption. Un seul chemin, et le script refuse qu'il y en ait deux. */
const EXEMPTS = ['scripts/gen-angles.mjs'];

/**
 * Hors du champ :
 * — `packages/client/`, qui ne simule rien : son rendu et son audio ont le
 *   droit d'approximer ;
 * — `*.test.ts`, qui a le droit de calculer une valeur attendue en double
 *   précision pour la comparer à la table d'entiers ;
 * — `scripts/`, qui tourne hors du jeu et dont le résultat est versionné.
 * Ce qui reste est exactement ce dont dépend le rejeu bit-exact.
 */
const RACINES = [join('packages', 'engine', 'src')];

function depouiller(source) {
  const out = new Array(source.length);
  let mode = 0; // 0 code · 1 // · 2 /* */ · 3 '…' · 4 "…" · 5 `…`
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    const d = source[i + 1];
    if (c === '\n') {
      out[i] = '\n';
      if (mode === 1) mode = 0;
      continue;
    }
    if (mode === 0) {
      if (c === '/' && d === '/') { mode = 1; out[i] = ' '; continue; }
      if (c === '/' && d === '*') { mode = 2; out[i] = ' '; continue; }
      if (c === "'" || c === '"' || c === '`') {
        mode = c === "'" ? 3 : c === '"' ? 4 : 5;
        out[i] = ' ';
        continue;
      }
      out[i] = c;
      continue;
    }
    out[i] = ' ';
    if (mode === 2 && c === '*' && d === '/') { out[i + 1] = ' '; i += 1; mode = 0; continue; }
    if (mode === 3 && c === "'") { mode = 0; continue; }
    if (mode === 4 && c === '"') { mode = 0; continue; }
    if (mode === 5 && c === '`') { mode = 0; continue; }
    if (mode >= 3 && c === '\\') { out[i + 1] = ' '; i += 1; }
  }
  return out.join('');
}

function collecter(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entree of readdirSync(dir).sort()) {
    if (entree === 'node_modules' || entree === 'dist' || entree.startsWith('.')) continue;
    const complet = join(dir, entree);
    if (statSync(complet).isDirectory()) collecter(complet, out);
    else if (/\.(ts|tsx|mts|js|mjs|jsx)$/.test(entree) && !/\.test\.(ts|tsx|js|mjs)$/.test(entree)) {
      out.push(complet);
    }
  }
  return out;
}

const chemin = (f) => relative(ROOT, f).split(sep).join('/');

const problemes = [];

// Une exemption qui s'allonge n'est plus une exemption.
if (EXEMPTS.length !== 1) {
  problemes.push(`L'exemption doit couvrir un seul chemin, elle en couvre ${EXEMPTS.length}.`);
}

const fichiers = RACINES.flatMap((racine) => collecter(join(ROOT, racine)))
  .filter((f) => !EXEMPTS.includes(chemin(f)));

for (const fichier of fichiers) {
  const rel = chemin(fichier);
  const lignes = depouiller(readFileSync(fichier, 'utf8')).split('\n');

  for (let i = 0; i < lignes.length; i += 1) {
    const ligne = lignes[i];
    const num = i + 1;

    for (const nom of INTERDITES) {
      // `Math.sin`, `Math . sin`, et l'accès indirect `Math['sin']` — ce
      // dernier est justement ce qu'une règle de lint laisserait passer.
      const direct = new RegExp(`\\bMath\\s*\\.\\s*${nom}\\b`);
      const indirect = new RegExp(`\\bMath\\s*\\[[^\\]]*${nom}`);
      const m = ligne.match(direct) ?? ligne.match(indirect);
      if (m) {
        problemes.push(
          `${rel}:${num}:${m.index + 1} — « ${m[0]} » : `
          + "ECMA-262 ne spécifie pas son dernier bit, donc deux rejeux peuvent diverger. "
          + 'Passe par la table d\'angles engendrée par scripts/gen-angles.mjs, ou par une valeur en Q24.8',
        );
      }
    }

    // L'opérateur `**` est une `Math.pow` déguisée. On écarte `**=` et le
    // cadre des bandeaux de commentaires, déjà dépouillés de toute façon.
    const puissance = ligne.match(/[\w)\]]\s*\*\*(?!\*)/);
    if (puissance) {
      problemes.push(
        `${rel}:${num}:${puissance.index + 1} — l'opérateur « ** » : `
        + 'même problème que `Math.pow`. Un décalage de bits, une multiplication, ou une table',
      );
    }
  }
}

// L'exemption ne vaut que si le fichier exempté reste hors du jeu : le jour où
// quelqu'un l'importe, la double précision rentre par la porte de derrière.
for (const exempt of EXEMPTS) {
  const base = exempt.split('/').pop().replace(/\.(mjs|ts|js)$/, '');
  for (const fichier of fichiers) {
    const brut = readFileSync(fichier, 'utf8');
    for (const m of brut.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]/g)) {
      const spec = m[1] ?? m[2];
      if (!spec.includes(base)) continue;
      const num = brut.slice(0, m.index).split('\n').length;
      problemes.push(
        `${chemin(fichier)}:${num} — importe « ${spec} », c'est-à-dire l'exemption ${exempt}. `
        + 'Elle engendre les tables hors ligne ; le jeu ne doit lire que le tableau d\'entiers qu\'elle produit',
      );
    }
  }
}

if (problemes.length > 0) {
  console.error(`\nFonctions transcendantes — ${problemes.length} manquement(s) :`);
  for (const probleme of problemes) console.error(`  - ${probleme}`);
  console.error('');
  process.exit(1);
}

console.log(
  `check:transcendantes — ${fichiers.length} fichier(s) : aucune fonction approximée `
  + `(exemption : ${EXEMPTS.join(', ')}, importée par personne).`,
);
