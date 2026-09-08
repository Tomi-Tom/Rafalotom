import { describe, expect, it } from 'vitest';
import { BIT, FRONT } from './contrat.js';
import { creerDecor, poserSegment, type Decor } from './decor.js';
import { creerMonde, DRAPEAU, type Monde } from './entites.js';
import {
  creerJoueur, creerJoueurs, entiteDe, pasJoueur, type Joueurs,
} from './joueur.js';
import { UN } from './reglages.js';

const SAUT = 1 << BIT.saut;
const mot = (tenu: number, fronts = 0): number => tenu | (fronts << FRONT);

/** La hauteur, en px, de tous les blocs des trois couloirs — voir les JSON. */
const HAUTEUR_BLOC_PX = 32;

interface Scene { m: Monde; d: Decor; jo: Joueurs }

function plaine(): Scene {
  const m = creerMonde(1);
  const d = creerDecor(64, 16);
  for (let tx = 0; tx < 64; tx += 1) poserSegment(d, tx, 10, 1);
  const jo = creerJoueurs();
  creerJoueur(m, jo, 0, 4 * 16 * UN, 10 * 16 * UN);
  return { m, d, jo };
}

function image(s: Scene, m2: number): void {
  pasJoueur(s.m, s.d, s.jo, 0, m2);
}

/** Culmine à quelle hauteur (px) si le bouton est relâché à l'image `coupe`. */
function apexPx(coupe: number): number {
  const s = plaine();
  for (let k = 0; k < 4; k += 1) image(s, 0); // stabiliser au sol
  const i = entiteDe(s.jo, 0);
  const y0 = s.m.c.y[i]!;
  let apex = 0;
  image(s, mot(SAUT, SAUT));
  for (let n = 1; n <= 200; n += 1) {
    const h = y0 - s.m.c.y[i]!;
    if (h > apex) apex = h;
    if ((s.m.c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0 && n > 5) break;
    image(s, n + 1 < coupe ? mot(SAUT) : 0);
  }
  return apex >> 8;
}

describe('le saut minimal, banc de timings (P0 : 18,55 px sous des blocs de 32)', () => {
  it('un tapotement — relâché à la deuxième image — clarifie un bloc plein', () => {
    expect(apexPx(2)).toBeGreaterThanOrEqual(HAUTEUR_BLOC_PX);
  });

  it('aucun relâchement, quelle que soit son image, ne redescend sous le tapotement le plus court', () => {
    let pire = Infinity;
    for (let coupe = 1; coupe <= 32; coupe += 1) pire = Math.min(pire, apexPx(coupe));
    expect(pire).toBeGreaterThanOrEqual(HAUTEUR_BLOC_PX);
  });
});
