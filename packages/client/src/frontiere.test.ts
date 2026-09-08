import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function fichiersSource(dir: string, acc: string[] = []): string[] {
  for (const nom of readdirSync(dir, { withFileTypes: true })) {
    const chemin = join(dir, nom.name);
    if (nom.isDirectory()) fichiersSource(chemin, acc);
    else if (/\.(ts|tsx)$/.test(nom.name) && !nom.name.endsWith('.test.ts')) {
      acc.push(chemin);
    }
  }
  return acc;
}

describe('la frontière du moteur', () => {
  it('aucun fichier du client n’importe les sources du moteur', () => {
    const coupables: string[] = [];
    for (const f of fichiersSource(join(__dirname))) {
      const src = readFileSync(f, 'utf8');
      if (/from ['"].*engine\/src/.test(src) && !/engine\/src\/niveaux\//.test(src)) {
        coupables.push(f);
      }
    }
    expect(coupables).toEqual([]);
  });
});
