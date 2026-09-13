#!/usr/bin/env node
/**
 * check:credits — le README ne ment pas sur le son, et CREDITS.md existe.
 *
 * L'audit (P1) avait trouvé « zéro fichier de son » dans le README à côté de
 * 832 Ko de `mars.opus` + `mars.m4a`, et le crédit CC0 dans un commentaire de
 * code. Tant qu'un fichier audio est livré, cette garde tient les deux.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
const creditsExiste = existsSync(join(ROOT, 'CREDITS.md'));

const mensonge = /z[eé]ro (fichier|octet).{0,40}son/i.test(readme);
const echecs = [];
if (mensonge) echecs.push('README.md affirme encore « zéro fichier/octet de son »');
if (!creditsExiste) echecs.push('CREDITS.md est absent');

if (echecs.length > 0) {
  console.error(`\ncheck:credits — ${echecs.join(' ; ')}\n`);
  process.exit(1);
}
console.log('check:credits — ok : README honnête, CREDITS.md présent');
