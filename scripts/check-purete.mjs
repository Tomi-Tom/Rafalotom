#!/usr/bin/env node
/**
 * check-purete — l'`engine` ne connaît pas son hôte.
 *
 * Le moteur est la seule partie du dépôt qui doit pouvoir tourner dans Node,
 * dans un navigateur, dans un test et dans dix ans. Tout ce qui le lie à un
 * hôte — un DOM, une horloge, un réseau, PixiJS — le rend intestable sans
 * navigateur et non rejouable. Ce script relit `packages/engine/src` et échoue
 * sur les motifs qui rompent cette promesse.
 *
 * Il vérifie aussi les sept règles de déterminisme ajoutées par la
 * spécification 07 : `for…in`, `Object.keys`, `.sort()` sans comparateur,
 * `new Map` / `new Set`, un paramètre nommé `dt`, un import qui sort de
 * `packages/engine/src`, et `dependencies` non vide dans le paquet. La
 * treizième règle — une valeur de `reglages.ts` écrite en dur ailleurs — vit
 * dans `check-reglages.mjs`, parce que son périmètre est le dépôt entier.
 *
 * Une exemption, nommée et unique : un `*.test.ts` peut importer `vitest`. La
 * règle « aucune dépendance » vise le code de production du moteur — celui qui
 * part dans le paquet et doit tourner partout — pas les fichiers de test, qui
 * ne partent nulle part. Sans cette exemption, la règle interdisait d'écrire des
 * tests, ce qui n'a jamais été son objet.
 *
 * Pas d'ESLint : la maison n'en a nulle part (voir `00-arbitrages.md`, A3).
 *
 * Usage: npm run check:purete
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'packages', 'engine', 'src');

/**
 * Les commentaires et les chaînes sont remplacés par des espaces, jamais
 * supprimés : les numéros de ligne et de colonne restent exacts, et un
 * commentaire qui dit « jamais de `Math.random` » ne fait pas échouer le
 * script — c'est le premier faux positif que tout le monde écrit.
 */
function depouiller(source, { commentaires = true, chaines = true } = {}) {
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
      if (commentaires && c === '/' && d === '/') { mode = 1; out[i] = ' '; continue; }
      if (commentaires && c === '/' && d === '*') { mode = 2; out[i] = ' '; continue; }
      if (chaines && (c === "'" || c === '"' || c === '`')) {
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
    else if (/\.(ts|tsx|mts)$/.test(entree)) out.push(complet);
  }
  return out;
}

const chemin = (f) => relative(ROOT, f).split(sep).join('/');

/**
 * Les règles dures. Aucune échappatoire : si l'une saute, ce n'est plus le même
 * moteur.
 */
const DURES = [
  {
    motif: /\bpixi\b/i,
    quoi: 'PixiJS',
    pourquoi: 'la frontière avec le rendu est `DrawCommand` — le moteur émet de la géométrie, il ne dessine pas',
  },
  {
    motif: /\b(document|window|navigator|localStorage|sessionStorage)\b/,
    quoi: "un objet d'hôte",
    pourquoi: "le moteur tourne aussi dans Node : aucun DOM, aucun stockage",
  },
  {
    // `globalThis` est toléré dans les tests : `allocation.test.ts` appelle
    // `globalThis.gc()` sous `--expose-gc`, et c'est légitime.
    motif: /\bglobalThis\b/,
    quoi: 'un accès à `globalThis`',
    pourquoi: "le moteur ne lit rien de son hôte",
    horsTests: true,
  },
  {
    motif: /\b(requestAnimationFrame|cancelAnimationFrame|setTimeout|setInterval|queueMicrotask)\b/,
    quoi: "un ordonnanceur de l'hôte",
    pourquoi: "la boucle appartient au `client` ; le moteur n'avance que par `step()`",
  },
  {
    motif: /\bMath\s*\.\s*random\b/,
    quoi: 'Math.random',
    pourquoi: 'le rejeu bit-exact : tout aléa passe par le PRNG à graine',
  },
  {
    motif: /\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bperformance\s*\.\s*now\b/,
    quoi: 'une horloge',
    pourquoi: 'le tick est la seule horloge — une horloge dans `step` casse le déterminisme',
  },
  {
    motif: /\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b/,
    quoi: 'du réseau',
    pourquoi: 'le jeu est hors ligne, et le moteur ne fait pas d\'entrées-sorties',
  },
  {
    motif: /\bfor\s*\([^)]*\bin\b/,
    quoi: 'une boucle `for…in`',
    pourquoi: "l'ordre d'énumération remonte les clés numériques en tête : deux rejeux peuvent diverger. Utilise `for (let i = 0; i < n; i += 1)`",
  },
  {
    motif: /\.\s*sort\s*\(\s*\)/,
    quoi: 'un `.sort()` sans comparateur',
    pourquoi: "l'ordre par défaut est lexicographique, et il ne départage pas les égalités. Trie explicitement par identifiant croissant",
  },
  {
    motif: /\b(dt|elapsed)\b/,
    quoi: 'un identifiant `dt` ou `elapsed`',
    pourquoi: "`step()` avance d'exactement 1/60 s, jamais d'un delta. C'est la décision la plus structurante du projet",
  },
  {
    motif: /\b(delta|deltaTime|deltaMs|dtMs)\s*[:,)]/,
    quoi: 'un paramètre nommé `delta`',
    pourquoi: 'même raison : aucun temps écoulé ne rentre dans le moteur',
  },
];

/**
 * Les règles heuristiques. Elles attrapent la faute habituelle mais peuvent se
 * tromper : `new Set` de nombres est déterministe, `Object.keys` sur un objet
 * de configuration hors boucle chaude aussi. On ne les affaiblit pas, on leur
 * donne une porte nommée : ajouter `// check-purete: <raison>` en bout de ligne
 * lève la règle pour cette ligne, et le script compte les portes ouvertes pour
 * qu'elles restent visibles.
 */
const HEURISTIQUES = [
  {
    motif: /\bObject\s*\.\s*(keys|values|entries)\s*\(/,
    quoi: 'un `Object.keys` / `values` / `entries`',
    pourquoi: "sur des identifiants numériques l'ordre est celui du moteur JS, pas le tien",
  },
  {
    motif: /\bnew\s+(Map|Set|WeakMap|WeakSet)\b/,
    quoi: 'un `Map` / `Set`',
    pourquoi: "l'ordre d'insertion est garanti, l'identité des objets ne l'est pas d'un rejeu à l'autre. Le moteur travaille en tableaux de structures",
  },
];

/** Un décimal hors d'un appel `fx(` : la simulation est entière, en Q24.8. */
const FLOTTANT = /(?<![\w.])\d+\.\d+/;

/**
 * La seule dépendance qu'un `*.test.ts` a le droit d'importer.
 *
 * Elle est nommée, et pas « tout ce qui n'est pas relatif dans un test » : le
 * jour où un test importe `node:fs` pour lire un fichier, c'est que le moteur a
 * recommencé à dépendre de son hôte, et on veut le savoir.
 */
const CADRE_DE_TEST = /^vitest(\/.*)?$/;

const problemes = [];
const portes = [];

const fichiers = collecter(SRC);
if (fichiers.length === 0) {
  console.log('check:purete — aucune source dans packages/engine/src, rien à vérifier.');
}

for (const fichier of fichiers) {
  const rel = chemin(fichier);
  const brut = readFileSync(fichier, 'utf8');
  const code = depouiller(brut);
  const lignesBrutes = brut.split('\n');
  const lignes = code.split('\n');
  const estTest = /\.test\.tsx?$/.test(rel);

  for (let i = 0; i < lignes.length; i += 1) {
    const ligne = lignes[i];
    const brute = lignesBrutes[i] ?? '';
    const num = i + 1;

    for (const regle of DURES) {
      // `horsTests` était déclaré sans être lu : la règle s'appliquait quand même
      // aux tests, et `globalThis.gc()` sous `--expose-gc` échouait. Le drapeau
      // existe pour être consulté, sinon autant ne pas l'écrire.
      if (regle.horsTests && estTest) continue;
      const m = ligne.match(regle.motif);
      if (m) problemes.push(`${rel}:${num}:${m.index + 1} — ${regle.quoi} (« ${m[0]} ») : ${regle.pourquoi}`);
    }

    for (const regle of HEURISTIQUES) {
      const m = ligne.match(regle.motif);
      if (!m) continue;
      const porte = brute.match(/\/\/\s*check-purete\s*:\s*(.+)$/);
      if (porte) { portes.push(`${rel}:${num} — ${porte[1].trim()}`); continue; }
      problemes.push(
        `${rel}:${num}:${m.index + 1} — ${regle.quoi} (« ${m[0]} ») : ${regle.pourquoi}`
        + '\n      (si c\'est justifié : `// check-purete: <raison>` en bout de ligne)',
      );
    }

    // Les tests citent des valeurs décimales en clair, c'est leur travail.
    // La simulation, elle, n'a pas de flottants : `fx(1.5)` est la seule
    // porte d'entrée, et elle se voit.
    if (!estTest && !/\bfx\s*\(/.test(ligne)) {
      const m = ligne.match(FLOTTANT);
      if (m) {
        problemes.push(
          `${rel}:${num}:${m.index + 1} — un littéral décimal (« ${m[0]} ») : `
          + 'la simulation est entière en Q24.8. Écris la valeur en unités fixes, ou passe par `fx(…)`',
        );
      }
    }
  }

  // Les spécificateurs d'import sont des chaînes : ils ont été dépouillés
  // ci-dessus, on les relit donc dans la source brute.
  const dossier = dirname(fichier);
  const imports = [
    ...brut.matchAll(/\bfrom\s*['"]([^'"]+)['"]/g),
    ...brut.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]/g),
    ...brut.matchAll(/\bimport\s+['"]([^'"]+)['"]/g),
  ];
  for (const m of imports) {
    const spec = m[1];
    const num = brut.slice(0, m.index).split('\n').length;
    if (!spec.startsWith('.')) {
      // Un test a le droit d'importer son cadre de test, et lui seul. La règle
      // « aucune dépendance » vise le code de production du moteur : c'est lui
      // qui doit tourner dans Node, dans un navigateur et dans dix ans. Le
      // fichier de test, lui, ne part jamais dans le paquet — le refuser
      // reviendrait à interdire d'écrire des tests, ce qui n'a jamais été la
      // règle.
      if (estTest && CADRE_DE_TEST.test(spec)) continue;
      problemes.push(
        `${rel}:${num} — import de « ${spec} » : le moteur n'a aucune dépendance, `
        + "pas même `node:`. Tout ce dont il a besoin vit dans packages/engine/src",
      );
      continue;
    }
    const cible = resolve(dossier, spec);
    if (!cible.startsWith(SRC + sep) && cible !== SRC) {
      problemes.push(
        `${rel}:${num} — import de « ${spec} » : il sort de packages/engine/src. `
        + "L'isolement du moteur est ce qui le rend testable sans navigateur",
      );
    }
  }
}

// Un paquet sans dépendance ne peut pas se faire déposséder.
const manifeste = join(ROOT, 'packages', 'engine', 'package.json');
if (existsSync(manifeste)) {
  const paquet = JSON.parse(readFileSync(manifeste, 'utf8'));
  const deps = Object.keys(paquet.dependencies ?? {});
  if (deps.length > 0) {
    problemes.push(
      `packages/engine/package.json — "dependencies" contient ${deps.join(', ')} : `
      + 'le moteur se compile et se teste sans rien installer, comme `@yamstom/engine`',
    );
  }
} else {
  problemes.push('packages/engine/package.json est introuvable.');
}

if (portes.length > 0) {
  console.log(`\n${portes.length} exemption(s) nommée(s) :`);
  for (const porte of portes) console.log(`  · ${porte}`);
}

if (problemes.length > 0) {
  console.error(`\nPureté du moteur — ${problemes.length} manquement(s) :`);
  for (const probleme of problemes) console.error(`  - ${probleme}`);
  console.error('');
  process.exit(1);
}

console.log(`check:purete — ${fichiers.length} fichier(s) : le moteur ne connaît pas son hôte.`);
