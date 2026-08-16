#!/usr/bin/env node
/**
 * check-nom — le nom de travail n'existe qu'à un seul endroit.
 *
 * « Rafalotom » est un nom inventé, provisoire, et il changera probablement.
 * L'isoler dans `packages/engine/src/nom.ts` est exactement ce qui rend ce
 * changement gratuit : une ligne à toucher au lieu de quarante, et un historique
 * git qui ne garde pas le vieux nom dans chaque fichier. Le coût de la règle est
 * nul aujourd'hui ; son bénéfice est un après-midi épargné le jour où le nom
 * change.
 *
 * Trois vérifications, reprises du kit de conformité :
 *
 * 1. le nom de travail n'apparaît en dur que dans `packages/engine/src/nom.ts` ;
 * 2. aucun nom d'éditeur, de série ou de personnage existant n'apparaît dans le
 *    code livré ;
 * 3. `index.html` ne nomme ni genre ni série dans ses balises `meta` — le seul
 *    angle de parasitisme réellement caractérisable, pour un gain nul.
 *
 * Ce qui est exclu, et pourquoi :
 * — les **manifestes** (`package.json`), le `README.md`, `vercel.json` et les
 *   `*.html` : le nom du dépôt et le titre de l'onglet doivent bien s'écrire
 *   quelque part, et ce sont des fichiers qu'un changement de nom touche de
 *   toute façon ;
 * — `docs/` : la conception parle du jeu et de ses références, c'est son rôle ;
 * — la **portée npm** `@rafalotom/…` : c'est un identifiant de paquet, pas le
 *   nom du jeu affiché ;
 * — les **commentaires** : ils sont signalés, jamais bloquants. Un bandeau qui
 *   nomme le projet n'est pas une dette.
 *
 * Usage: npm run check:nom
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** Le nom de travail, et le seul fichier qui a le droit de l'écrire. */
const NOM = 'Rafalotom';
const REFUGE = 'packages/engine/src/nom.ts';

/**
 * Ce que le rapport 11 demande de ne pas écrire dans le code livré. La liste
 * n'a pas vocation à être exhaustive : elle couvre ce qui traîne dans la tête
 * de quelqu'un qui écrit un run-and-gun, et c'est là que ça se glisse.
 */
const EMPRUNTS = [
  'Konami', 'Capcom', 'Nintendo', 'Sega', 'SNK', 'Treasure', 'Rare Ltd',
  'Contra', 'Metal Slug', 'Gunstar', 'Mega Man', 'Castlevania', 'Cuphead',
  'Celeste', 'Broforce', 'Blazing Chrome', 'Bill Rizer', 'Lance Bean',
  'Marco Rossi', 'Rambo', 'Terminator', 'Probotector',
];

/** Ce qu'un `meta` n'a pas le droit d'annoncer. */
const GENRES = ['run-and-gun', 'run and gun', 'runandgun', 'metroidvania', 'roguelike', 'shmup', "shoot'em up", 'shoot em up'];

function depouillerCommentaires(source) {
  const out = new Array(source.length);
  let mode = 0; // 0 code · 1 // · 2 /* */ — les chaînes restent, c'est elles qu'on cherche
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
      out[i] = c;
      continue;
    }
    out[i] = ' ';
    if (mode === 2 && c === '*' && d === '/') { out[i + 1] = ' '; i += 1; mode = 0; }
  }
  return out.join('');
}

function collecter(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entree of readdirSync(dir).sort()) {
    if (entree === 'node_modules' || entree === 'dist' || entree.startsWith('.')) continue;
    const complet = join(dir, entree);
    if (statSync(complet).isDirectory()) collecter(complet, out);
    else if (/\.(ts|tsx|mts|js|mjs|jsx|css)$/.test(entree)) out.push(complet);
  }
  return out;
}

const chemin = (f) => relative(ROOT, f).split(sep).join('/');

const problemes = [];
const remarques = [];

const sources = collecter(join(ROOT, 'packages'));

// ─── 1. Le nom de travail ───────────────────────────────────────────────────

let refugeVu = false;
let nomEnDur = 0;

for (const fichier of sources) {
  const rel = chemin(fichier);
  if (rel === REFUGE) { refugeVu = true; continue; }

  const brut = readFileSync(fichier, 'utf8');
  const code = depouillerCommentaires(brut);
  const lignesCode = code.split('\n');
  const lignesBrutes = brut.split('\n');

  for (let i = 0; i < lignesCode.length; i += 1) {
    // La portée npm `@rafalotom/engine` est un identifiant de paquet : on la
    // neutralise avant de chercher le nom du jeu.
    const ligne = lignesCode[i].replace(/@rafalotom\//gi, '@portee/');
    const m = ligne.match(new RegExp(NOM, 'i'));
    if (m) {
      nomEnDur += 1;
      problemes.push(
        `${rel}:${i + 1}:${m.index + 1} — « ${m[0]} » écrit en dur. `
        + `Le nom de travail vit dans ${REFUGE} : \`import { NOM_DU_JEU } from '…/nom.js'\`. `
        + 'Il changera, et il doit alors coûter une ligne',
      );
    }
    // Dans un commentaire, le nom ne coûte rien à changer : on le signale.
    const brute = (lignesBrutes[i] ?? '').replace(/@rafalotom\//gi, '@portee/');
    if (!ligne.match(new RegExp(NOM, 'i')) && brute.match(new RegExp(NOM, 'i'))) {
      remarques.push(`${rel}:${i + 1} — le nom apparaît en commentaire (toléré).`);
    }
  }
}

if (!refugeVu) {
  if (nomEnDur > 0) {
    problemes.push(
      `${REFUGE} n'existe pas alors que le nom est écrit ailleurs. `
      + 'Crée-le avec `export const NOM_DU_JEU = \'…\';` et fais pointer tout le monde dessus.',
    );
  } else {
    remarques.push(`${REFUGE} n'existe pas encore — et personne n'écrit le nom en dur, donc rien à isoler pour l'instant.`);
  }
}

// ─── 2. Les emprunts, dans le code livré ────────────────────────────────────

for (const fichier of sources) {
  const rel = chemin(fichier);
  const lignes = depouillerCommentaires(readFileSync(fichier, 'utf8')).split('\n');
  for (let i = 0; i < lignes.length; i += 1) {
    for (const emprunt of EMPRUNTS) {
      const m = lignes[i].match(new RegExp(`\\b${emprunt.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'));
      if (m) {
        problemes.push(
          `${rel}:${i + 1}:${m.index + 1} — « ${m[0]} » : un nom d'éditeur, de série ou de personnage `
          + 'existant n\'a rien à faire dans le code livré. Sa place est dans docs/, où l\'on cite ses sources',
        );
      }
    }
  }
}

// ─── 3. Les balises meta de la page ─────────────────────────────────────────

for (const page of ['packages/client/index.html', 'index.html']) {
  const complet = join(ROOT, page);
  if (!existsSync(complet)) continue;
  const lignes = readFileSync(complet, 'utf8').split('\n');
  for (let i = 0; i < lignes.length; i += 1) {
    if (!/<meta\b/i.test(lignes[i])) continue;
    for (const mot of [...GENRES, ...EMPRUNTS]) {
      if (lignes[i].toLowerCase().includes(mot.toLowerCase())) {
        problemes.push(
          `${page}:${i + 1} — la balise meta annonce « ${mot} ». `
          + 'Le gain de référencement est nul et c\'est le seul angle de parasitisme caractérisable',
        );
      }
    }
  }
}

if (remarques.length > 0) {
  console.log('');
  for (const remarque of remarques) console.log(`  · ${remarque}`);
}

if (problemes.length > 0) {
  console.error(`\nNom de travail et emprunts — ${problemes.length} manquement(s) :`);
  for (const probleme of problemes) console.error(`  - ${probleme}`);
  console.error('');
  process.exit(1);
}

console.log(`check:nom — ${sources.length} fichier(s) : le nom de travail est isolé, aucun emprunt dans le code livré.`);
