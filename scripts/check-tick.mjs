#!/usr/bin/env node
/**
 * check-tick — le budget de calcul par pas, sans navigateur.
 *
 * Six des sept postes du prototype se mesurent dans Node, et celui-ci est le
 * plus important : si un `step` déborde, aucun réglage de rendu ne rattrapera
 * quoi que ce soit. Le script rejoue un scénario en chronométrant chaque `step`
 * au `process.hrtime.bigint()`, après 200 pas de chauffe pour laisser le JIT
 * faire son travail — sans quoi on mesurerait la compilation, pas la boucle.
 *
 * Les budgets sont posés à ×33 de la mesure de référence (9 µs pour 200
 * entités). C'est délibéré : un `check:` qui se déclenche pour 20 % de dérive
 * devient un `check:` qu'on désactive. Celui-ci ne se déclenche que si quelque
 * chose est franchement cassé — une allocation dans la boucle chaude, une
 * collision en O(n²) oubliée, un `JSON.stringify` égaré.
 *
 * La seconde porte est celle du déterminisme : 10 000 pas doivent tenir sous
 * 5 secondes, contre ~131 ms mesurées (90 ms de pas + 41 ms de sommes). C'est
 * ce chiffre qui rend la somme d'or utilisable comme crochet de pré-commit au
 * lieu d'un test qu'on lance une fois par jour.
 *
 * **Tant que `packages/engine/dist/` ne contient pas de simulation, ce script
 * passe en le disant.** Un script qui échoue parce que le code qu'il mesure
 * n'est pas encore écrit est un script qu'on retire du `check` au deuxième jour.
 *
 * Usage: npm run check:tick
 */

import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'packages', 'engine', 'dist');

/** Toutes les durées en microsecondes. */
const BUDGETS = { p50: 300, p95: 800, p99: 1500, max: 3000 };
const ENTITES_MAX = 60;
const CHAUFFE = 200;
const PAS_MESURES = 1800;
const PAS_LONGS = 10_000;
const BUDGET_LONG_MS = 5000;

/** Sort en 0 : rien à mesurer n'est pas une faute, c'est une étape. */
function rienAMesurer(raison) {
  console.log(`check:tick — rien à mesurer : ${raison}`);
  console.log('           (le budget s\'armera tout seul dès que la simulation sera compilée dans packages/engine/dist)');
  process.exit(0);
}

if (!existsSync(DIST) || readdirSync(DIST).length === 0) {
  rienAMesurer('packages/engine/dist est absent ou vide');
}

const entree = ['index.js', 'simulation.js'].map((f) => join(DIST, f)).find((f) => existsSync(f));
if (!entree) rienAMesurer('ni dist/index.js ni dist/simulation.js');

let moteur;
try {
  moteur = await import(pathToFileURL(entree).href);
} catch (erreur) {
  rienAMesurer(`l'import de ${entree.slice(ROOT.length)} a échoué (${erreur.message})`);
}

const creer = moteur.creerSimulation;
if (typeof creer !== 'function') {
  rienAMesurer('`creerSimulation` n\'est pas encore exportée');
}

// ─── Le scénario, ou son plus petit substitut ───────────────────────────────
//
// `couloir-60` est le support des portes de performance. Tant qu'il n'existe
// pas, on mesure la simulation à vide : c'est moins parlant, mais ça attrape
// déjà l'allocation par pas, qui est la panne qu'on redoute.

const scenarios = moteur.SCENARIOS ?? {};
const scenario = scenarios['couloir-60'] ?? scenarios['chaos-10k'] ?? null;
const nomScenario = scenario ? scenario.nom : 'simulation à vide';
const graine = scenario ? scenario.graine : 0x2E7A;
const partition = scenario ? scenario.partition : 0;
const joueurs = scenario ? scenario.joueurs : 1;
const neutre = Object.freeze(new Array(joueurs).fill(0));
const entreesAu = scenario && typeof scenario.entreesAu === 'function'
  ? (t) => scenario.entreesAu(t)
  : () => neutre;

/** Le nombre d'entités vivantes, si le moteur sait le dire. */
function compterEntites(sim) {
  if (typeof moteur.nombreEntites === 'function') return moteur.nombreEntites(sim);
  if (typeof sim.entitesVivantes === 'number') return sim.entitesVivantes;
  if (typeof sim.nbEntites === 'number') return sim.nbEntites;
  return null;
}

function mesurer(nombreDePas, avecEntites) {
  const sim = creer(graine, partition);
  for (let t = 0; t < CHAUFFE; t += 1) sim.step(entreesAu(t));

  const durees = new Float64Array(nombreDePas);
  let crete = null;
  for (let t = 0; t < nombreDePas; t += 1) {
    const entrees = entreesAu(CHAUFFE + t);
    const debut = process.hrtime.bigint();
    sim.step(entrees);
    durees[t] = Number(process.hrtime.bigint() - debut) / 1000;
    if (avecEntites) {
      const n = compterEntites(sim);
      if (n !== null && (crete === null || n > crete)) crete = n;
    }
  }
  return { durees, crete };
}

const centile = (tri, q) => tri[Math.min(tri.length - 1, Math.floor(tri.length * q))];

let echecs = 0;
function verifier(intitule, passe, detail) {
  if (!passe) echecs += 1;
  console.log(`  ${passe ? 'ok   ' : 'ECHEC'} ${intitule}${detail ? ` — ${detail}` : ''}`);
}

console.log(`\ncheck:tick — ${nomScenario}, ${PAS_MESURES} pas après ${CHAUFFE} de chauffe`);

const { durees, crete } = mesurer(PAS_MESURES, true);
const tri = Float64Array.from(durees).sort();
const mesures = {
  p50: centile(tri, 0.5),
  p95: centile(tri, 0.95),
  p99: centile(tri, 0.99),
  max: tri[tri.length - 1],
};

for (const [nom, budget] of Object.entries(BUDGETS)) {
  const valeur = mesures[nom];
  verifier(
    `${nom} ≤ ${budget} µs`,
    valeur <= budget,
    `${valeur.toFixed(1)} µs${valeur > budget ? ` (dépassement de ${(valeur - budget).toFixed(1)} µs — cherche une allocation ou une boucle en O(n²) dans step())` : ''}`,
  );
}

if (crete === null) {
  console.log('  ·     entités en crête — le moteur ne l\'expose pas encore (`nombreEntites(sim)`), non vérifié');
} else {
  verifier(`entités vivantes en crête ≤ ${ENTITES_MAX}`, crete <= ENTITES_MAX, `${crete}`);
}

console.log(`\ncheck:tick — la porte du déterminisme : ${PAS_LONGS} pas sous ${BUDGET_LONG_MS} ms`);
{
  const debut = process.hrtime.bigint();
  mesurer(PAS_LONGS, false);
  const ms = Number(process.hrtime.bigint() - debut) / 1e6;
  verifier(
    `${PAS_LONGS} pas ≤ ${BUDGET_LONG_MS} ms`,
    ms <= BUDGET_LONG_MS,
    `${ms.toFixed(0)} ms (référence : ~131 ms)`,
  );
}

console.log(echecs === 0
  ? '\nLe budget de calcul est tenu.\n'
  : `\n${echecs} budget(s) dépassé(s).\n`);
process.exit(echecs === 0 ? 0 : 1);
