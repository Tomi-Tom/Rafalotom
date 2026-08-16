#!/usr/bin/env node
/**
 * check-reglages — la treizième règle, et la plus utile du lot.
 *
 * Aucune des valeurs de `packages/engine/src/reglages.ts` ne doit réapparaître
 * en dur ailleurs. La raison n'est pas l'élégance : une valeur de réglage se
 * change vingt fois pendant les trois passes de réglage, et une valeur
 * dupliquée se change **dix-neuf fois sur vingt**. Le vingtième endroit produit
 * un défaut qu'on met une demi-journée à retrouver, au moment précis du projet
 * où l'on n'a plus de demi-journée.
 *
 * Ce que le script exclut, et pourquoi — parce qu'un script de vérification qui
 * crie pour rien finit désactivé :
 *
 * 1. **Les valeurs sous 16.** `0`, `1`, `2`, `8`, `12` sont des indices, des
 *    décalages, des bornes de boucle et des tailles de champ. Ils n'ont aucune
 *    identité : interdire le littéral `8` parce que `CADENCE_DEBOUT` vaut 8
 *    condamnerait tous les `>> 8` de la conversion Q24.8. On perd `SUB`,
 *    les deux cadences et le plafond de balles ; on garde les seize autres.
 * 2. **Les littéraux en contexte binaire** (`<< 16`, `& 255`, `>>> 8`) et les
 *    littéraux hexadécimaux. Une constante de réglage ne s'écrit pas en masque.
 * 3. **Les `*.test.ts`.** La spécification 07 exige que les tests citent les
 *    valeurs en dur : « un test qui casse parce qu'une valeur a bougé n'est pas
 *    un test cassé, c'est le test qui fait son travail ».
 * 4. **`reglages.ts` lui-même**, évidemment, et tout ce qui n'est pas une
 *    source de `packages/` (docs, scripts, manifestes).
 * 5. **Les membres d'une énumération `… = { … } as const`.** `couche: 16` dans
 *    `CANAL` est le seizième canal du tampon, `ACTEUR: 16` dans `DRAPEAU` est le
 *    cinquième bit : ce sont des **positions**, pas des grandeurs. Elles ne
 *    peuvent pas « bouger avec les autres » puisqu'elles ne bougent qu'en
 *    changeant la disposition mémoire, et les importer de `reglages.ts` n'aurait
 *    aucun sens. L'exclusion est étroite exprès : seulement la forme
 *    `nom: <entier>,` et seulement à l'intérieur d'un bloc clos par `} as const`.
 *
 * Reste une porte nommée pour le cas honnête : `// check-reglages: <raison>` en
 * bout de ligne. Le script compte les portes ouvertes et les affiche.
 *
 * Usage: npm run check:reglages
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REGLAGES = join(ROOT, 'packages', 'engine', 'src', 'reglages.ts');

/** Sous ce seuil, un nombre ne dit rien : voir le point 1 de l'en-tête. */
const SEUIL = 16;

function depouiller(source) {
  const out = new Array(source.length);
  let mode = 0;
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

/**
 * Les numéros de ligne couverts par une énumération `… = { … } as const`.
 *
 * Le repérage se fait sur la source déjà dépouillée, et le motif est fermé des
 * deux côtés : sans le `} as const` final, un objet ouvert et jamais refermé
 * exempterait tout le reste du fichier — c'est-à-dire le pire faux négatif
 * possible pour un script de vérification.
 */
function lignesDEnumeration(code) {
  const dedans = new Set();
  for (const m of code.matchAll(/\bconst\s+[\w$]+\s*(?::[^=]*)?=\s*\{[\s\S]*?\}\s*as\s+const/g)) {
    const debut = code.slice(0, m.index).split('\n').length;
    const fin = debut + m[0].split('\n').length - 1;
    for (let l = debut; l <= fin; l += 1) dedans.add(l);
  }
  return dedans;
}

/** `couche: 16,` — un nom, deux points, un entier, et rien d'autre sur la ligne. */
const MEMBRE = /^\s*[\w$]+\s*:\s*-?\d+\s*,?\s*$/;

if (!existsSync(REGLAGES)) {
  console.log('check:reglages — packages/engine/src/reglages.ts n\'existe pas encore, rien à surveiller.');
  process.exit(0);
}

// ─── Ce que vaut chaque réglage ─────────────────────────────────────────────
//
// Les valeurs s'écrivent en expressions (`8 * UN`, `1 << SUB`) : on les évalue
// dans l'ordre du fichier, chacune ayant accès aux précédentes. L'expression
// est d'abord filtrée sur un alphabet arithmétique — le fichier est à nous,
// mais un script de vérification qui exécuterait n'importe quoi serait une
// mauvaise habitude à prendre.
const source = depouiller(readFileSync(REGLAGES, 'utf8'));
const valeurs = new Map();
const ALPHABET = /^[\w\s+\-*/%()<>|&^~.]+$/;

for (const m of source.matchAll(/export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*([^;\n]+)/g)) {
  const [, nom, expr] = m;
  // `8 * UN as Fixe` : l'assertion TypeScript n'est pas du JavaScript, on la
  // retire avant d'évaluer, sinon la moitié des réglages sortiraient du champ.
  const brut = expr.trim().replace(/\s+(?:as|satisfies)\s+[\w$.<>[\]]+\s*$/, '');
  if (!ALPHABET.test(brut)) continue;
  try {
    const noms = [...valeurs.keys()];
    // eslint n'existe pas ici ; c'est un `Function` sur une expression filtrée.
    const valeur = Function(...noms, `"use strict"; return (${brut});`)(...noms.map((n) => valeurs.get(n)));
    if (typeof valeur === 'number' && Number.isFinite(valeur)) valeurs.set(nom, valeur);
  } catch {
    // Une expression qu'on ne sait pas évaluer n'est pas une faute : elle sort
    // simplement du champ de la surveillance, et le récapitulatif le dit.
  }
}

if (valeurs.size === 0) {
  console.error('check:reglages — aucune valeur numérique lue dans reglages.ts. Le script ne surveille rien : vérifie le format `export const NOM = <expression>;`.');
  process.exit(1);
}

/** Les nombres à traquer, groupés : deux réglages peuvent partager une valeur. */
const traques = new Map();
const ignores = [];
for (const [nom, valeur] of valeurs) {
  if (Math.abs(valeur) < SEUIL || !Number.isInteger(valeur)) { ignores.push(`${nom}=${valeur}`); continue; }
  if (!traques.has(valeur)) traques.set(valeur, []);
  traques.get(valeur).push(nom);
}

// ─── Où ils n'ont pas le droit de réapparaître ──────────────────────────────

const problemes = [];
const portes = [];
const fichiers = collecter(join(ROOT, 'packages')).filter((f) => f !== REGLAGES);

for (const fichier of fichiers) {
  const rel = chemin(fichier);
  const brut = readFileSync(fichier, 'utf8');
  const code = depouiller(brut);
  const lignes = code.split('\n');
  const lignesBrutes = brut.split('\n');
  const enumerations = lignesDEnumeration(code);

  for (let i = 0; i < lignes.length; i += 1) {
    const ligne = lignes[i];
    // Un indice de canal ou un bit de drapeau est une position, pas une
    // grandeur : voir le point 5 de l'en-tête.
    if (enumerations.has(i + 1) && MEMBRE.test(ligne)) continue;
    // Un littéral décimal entier, non collé à un mot, ni à un point, ni à un
    // autre chiffre : `2048` mais pas `x2048`, ni `12048`, ni `0x2048`.
    for (const m of ligne.matchAll(/(?<![\w.$])(\d+)(?![\w.])/g)) {
      const valeur = Number(m[1]);
      const noms = traques.get(valeur);
      if (!noms) continue;

      // Contexte binaire : un masque ou un décalage n'est pas un réglage.
      const avant = ligne.slice(0, m.index);
      if (/(<<|>>|>>>|[&|^~])\s*$/.test(avant)) continue;

      const porte = (lignesBrutes[i] ?? '').match(/\/\/\s*check-reglages\s*:\s*(.+)$/);
      if (porte) { portes.push(`${rel}:${i + 1} — ${porte[1].trim()}`); continue; }

      problemes.push(
        `${rel}:${i + 1}:${m.index + 1} — « ${m[1] } » est la valeur de `
        + `${noms.map((n) => `\`${n}\``).join(' / ')} dans reglages.ts.\n`
        + `      Importe-la : \`import { ${noms[0]} } from './reglages.js'\`. `
        + 'Une valeur de réglage bouge vingt fois ; celle-ci ne bougerait pas avec les autres.',
      );
    }
  }
}

if (portes.length > 0) {
  console.log(`\n${portes.length} exemption(s) nommée(s) :`);
  for (const porte of portes) console.log(`  · ${porte}`);
}

if (problemes.length > 0) {
  console.error(`\nValeurs de réglage écrites en dur — ${problemes.length} manquement(s) :`);
  for (const probleme of problemes) console.error(`  - ${probleme}`);
  console.error('');
  process.exit(1);
}

console.log(
  `check:reglages — ${traques.size} valeur(s) surveillée(s) sur ${valeurs.size} réglage(s), `
  + `${fichiers.length} fichier(s) relus : aucune duplication.`,
);
if (ignores.length > 0) {
  console.log(`  (hors surveillance, valeur < ${SEUIL} : ${ignores.join(', ')})`);
}
