#!/usr/bin/env node
/**
 * check-poids — le budget de poids du build.
 *
 * Cinq chiffres, et chacun garde une décision qui se perd silencieusement.
 *
 * — **250 Ko de JavaScript au premier écran**, en brotli. PixiJS coûte 84 Ko
 *   construit sur mesure et 137 Ko à l'usage courant : l'écart est un `import`
 *   distrait, et ce script est le seul endroit du dépôt qui le verra.
 * — **400 Ko pour tout ce qui part sur le réseau au premier écran.** À
 *   1,5 Mbit/s en 4G, 400 Ko font 1,5 s, et l'écran-titre doit tenir sous 2 s.
 * — **Zéro fichier d'asset dans `dist`, sauf la musique.** Ce n'est pas une
 *   coquetterie : c'est la décision qui fait passer le budget d'art de
 *   170 heures à 35. Le jour où quelqu'un dépose un PNG « en attendant », ce
 *   script est ce qui l'arrête.
 * — **1 Mo pour la musique**, et rien d'autre que la musique.
 * — **Six requêtes au premier écran**, au plus.
 *
 * Le « premier écran » n'est pas `dist/` en entier : c'est `index.html`, ce
 * qu'il référence, et la fermeture transitive de leurs imports **statiques**.
 * Un morceau chargé à la demande ne coûte rien au démarrage, et le compter
 * pousserait à ne plus découper.
 *
 * ─── L'exception de la musique, et pourquoi elle n'ouvre pas la porte ───────
 *
 * L'interdit d'origine visait le **budget d'art** : des images livrées au lieu
 * d'être dessinées par le code. Il attrapait au passage tous les formats audio,
 * ce qui était juste tant que tout le son était synthétisé. Une vraie piste de
 * musique est une autre décision, prise en connaissance de cause, et elle est
 * bornée de trois façons plutôt qu'une :
 *   1. un seul dossier — `musique/` — et deux extensions, `.opus` et `.m4a` ;
 *   2. un plafond de poids, vérifié ici ;
 *   3. et surtout : elle doit rester **hors du premier écran**, ce que le
 *      budget de requêtes vérifie déjà. Chargée paresseusement, elle ne retarde
 *      pas le démarrage d'une milliseconde.
 * Un PNG déposé « en attendant » échoue toujours, et un fichier audio déposé
 * ailleurs que dans `musique/` aussi.
 *
 * Usage: npm run check:poids  (après `npm run build`)
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as zlib } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'packages', 'client', 'dist');
const KO = 1024;

const BUDGET_JS = 250 * KO;
const BUDGET_TOTAL = 400 * KO;
const BUDGET_REQUETES = 6;
const BUDGET_MUSIQUE = 1024 * KO;

/** Tout ce qui trahit un asset livré au lieu d'être synthétisé ou dessiné. */
const ASSETS = /\.(png|jpe?g|gif|webp|avif|svg|bmp|ico|mp3|wav|ogg|opus|m4a|flac|ttf|otf|woff2?|eot|mp4|webm)$/i;

/** La seule exception : la piste de musique, dans son dossier et ses formats. */
const MUSIQUE = /^musique\/[\w-]+\.(opus|m4a)$/;

if (!existsSync(DIST)) {
  console.error(
    `\ncheck:poids — ${relative(ROOT, DIST)} est absent.\n`
    + '  Le poids ne se mesure que sur un build : lance `npm run build` d\'abord.\n',
  );
  process.exit(1);
}

/** brotli -q 11 : la qualité que sert un hébergeur statique, pas la valeur par défaut. */
const brotli = (octets) => brotliCompressSync(octets, {
  params: { [zlib.BROTLI_PARAM_QUALITY]: 11 },
}).length;

function collecter(dir, out = []) {
  for (const entree of readdirSync(dir)) {
    const complet = join(dir, entree);
    if (statSync(complet).isDirectory()) collecter(complet, out);
    else out.push(complet);
  }
  return out;
}

const chemin = (f) => relative(DIST, f).split(sep).join('/');

let echecs = 0;
function verifier(intitule, passe, detail) {
  if (!passe) echecs += 1;
  console.log(`  ${passe ? 'ok   ' : 'ECHEC'} ${intitule}${detail ? ` — ${detail}` : ''}`);
}

// ─── Ce qui part au premier écran ───────────────────────────────────────────

const page = join(DIST, 'index.html');
if (!existsSync(page)) {
  console.error('\ncheck:poids — dist/index.html est absent : le build n\'a rien produit à mesurer.\n');
  process.exit(1);
}

/** Résout une URL du build vers un fichier de `dist`, ou `null` si externe. */
function resoudre(url, depuis) {
  if (!url || /^(https?:|data:|blob:|#|mailto:)/i.test(url)) return null;
  const propre = url.split('?')[0].split('#')[0];
  const complet = propre.startsWith('/')
    ? join(DIST, propre.slice(1))
    : resolve(dirname(depuis), propre);
  return existsSync(complet) && statSync(complet).isFile() ? complet : null;
}

const premierEcran = new Map(); // chemin absolu → octets brotli
const aVisiter = [page];

while (aVisiter.length > 0) {
  const fichier = aVisiter.pop();
  if (premierEcran.has(fichier)) continue;
  const contenu = readFileSync(fichier);
  premierEcran.set(fichier, brotli(contenu));

  const texte = contenu.toString('utf8');
  const references = [];

  if (fichier.endsWith('.html')) {
    for (const m of texte.matchAll(/<(?:script|link|img|audio|source)\b[^>]*\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
      references.push(m[1]);
    }
  } else if (fichier.endsWith('.js') || fichier.endsWith('.mjs')) {
    // Imports statiques uniquement : `import(...)` est du chargement à la
    // demande, il ne pèse pas sur le premier écran.
    for (const m of texte.matchAll(/\b(?:from|import)\s*["']([^"']+)["']/g)) references.push(m[1]);
  } else if (fichier.endsWith('.css')) {
    for (const m of texte.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)) references.push(m[1]);
  }

  for (const reference of references) {
    const cible = resoudre(reference, fichier);
    if (cible) aVisiter.push(cible);
  }
}

const totalJs = [...premierEcran.entries()]
  .filter(([f]) => /\.m?js$/.test(f))
  .reduce((somme, [, taille]) => somme + taille, 0);
const total = [...premierEcran.values()].reduce((somme, taille) => somme + taille, 0);

const ko = (n) => `${(n / KO).toFixed(1)} Ko`;

console.log(`\ncheck:poids — ${premierEcran.size} fichier(s) au premier écran, brotli -q 11`);
for (const [fichier, taille] of [...premierEcran].sort((a, b) => b[1] - a[1])) {
  console.log(`  · ${chemin(fichier).padEnd(40)} ${ko(taille).padStart(10)}`);
}

verifier(
  `JavaScript du premier écran ≤ ${ko(BUDGET_JS)}`,
  totalJs <= BUDGET_JS,
  `${ko(totalJs)}${totalJs > BUDGET_JS ? ' — PixiJS importé en entier ? il coûte 137 Ko à l\'usage courant contre 84 en construction sur mesure' : ''}`,
);
verifier(`tout le premier écran ≤ ${ko(BUDGET_TOTAL)}`, total <= BUDGET_TOTAL, ko(total));
verifier(
  `requêtes au premier écran ≤ ${BUDGET_REQUETES}`,
  premierEcran.size <= BUDGET_REQUETES,
  `${premierEcran.size}`,
);

// ─── Zéro asset, dans tout `dist` ───────────────────────────────────────────

const assets = collecter(DIST).filter((f) => ASSETS.test(f));
const pistes = assets.filter((f) => MUSIQUE.test(chemin(f)));
const trouves = assets.filter((f) => !MUSIQUE.test(chemin(f)));
verifier(
  'zéro fichier d\'asset dans dist (hors musique/)',
  trouves.length === 0,
  trouves.length === 0
    ? '0'
    : `${trouves.length} : ${trouves.map(chemin).join(', ')}\n        `
      + '(tout est géométrie et Web Audio ; un fichier livré ici, c\'est le budget d\'art qui repart de 35 à 170 heures)',
);

// Le poids brut, et non brotli : un fichier audio est déjà compressé, et le
// recompresser ne dirait rien de ce qui part vraiment sur le réseau.
const poidsMusique = pistes.reduce((somme, f) => somme + statSync(f).size, 0);
verifier(
  `musique ≤ ${ko(BUDGET_MUSIQUE)}`,
  poidsMusique <= BUDGET_MUSIQUE,
  `${ko(poidsMusique)} en ${pistes.length} fichier(s)`,
);

// Elle est hors du premier écran, et c'est ce qui rend l'exception acceptable :
// si un jour un `<audio src>` ou un import statique la ramenait devant, le
// démarrage paierait trois cents kilo-octets sans que personne ne le voie.
const musiqueDevant = [...premierEcran.keys()].filter((f) => MUSIQUE.test(chemin(f)));
verifier(
  'la musique reste hors du premier écran',
  musiqueDevant.length === 0,
  musiqueDevant.length === 0
    ? 'chargée à la demande'
    : `${musiqueDevant.map(chemin).join(', ')} — elle doit être chargée par import() ou fetch()`,
);

console.log(echecs === 0
  ? '\nLe budget de poids est tenu.\n'
  : `\n${echecs} budget(s) dépassé(s).\n`);
process.exit(echecs === 0 ? 0 : 1);
