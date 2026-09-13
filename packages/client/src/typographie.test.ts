/**
 * Les deux polices de l'identité, vérifiées là où elles se déclarent.
 *
 * jsdom ne charge aucune police réseau et ne mesure aucun glyphe : ce qu'on
 * peut honnêtement affirmer ici, c'est que `index.html` demande les bonnes
 * familles, dans le bon sous-ensemble, et que `app.css` les range aux bons
 * endroits. Le rendu, lui, se regarde — et il se capture, partie 6.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

/*
 * `process.cwd()` et non `import.meta.url` : en jsdom, l'URL d'un module est
 * une adresse `http://localhost`, dont `readFileSync` ne veut pas. La racine de
 * vitest est celle du paquet client, ce qui est exactement ce qu'on veut lire.
 */
const racine = process.cwd();
const html = readFileSync(resolve(racine, 'index.html'), 'utf8');
const css = readFileSync(resolve(racine, 'src/app.css'), 'utf8');

describe('la typographie de l’identité (D : Chakra Petch, IBM Plex Mono)', () => {
  it('index.html charge les deux polices, en latin seulement', () => {
    expect(html).toContain('Chakra+Petch');
    expect(html).toContain('IBM+Plex+Mono');
    // Un sous-ensemble et un seul : `latin-ext`, `cyrillic` ou `greek`
    // tripleraient le poids pour des glyphes que ce jeu n'écrit jamais.
    expect(html).toMatch(/subset=latin(?!-)/);
  });

  it('ouvre les deux origines à l’avance, la seconde en anonyme', () => {
    // Sans `preconnect`, la poignée de main TLS de `fonts.gstatic.com` ne
    // commence qu'une fois la feuille de `fonts.googleapis.com` lue : deux
    // allers-retours en série au lieu de deux en parallèle.
    expect(html).toContain('rel="preconnect" href="https://fonts.googleapis.com"');
    expect(html).toContain('rel="preconnect" href="https://fonts.gstatic.com" crossorigin');
  });

  it('ne bloque pas le premier écran : les polices arrivent en `swap`', () => {
    // Le jeu doit s'afficher en 2 s sur une 4G à 1,5 Mbit/s. Une police qui
    // bloque le texte pendant trois secondes rendrait le voile d'accueil muet
    // exactement au moment où il explique les commandes.
    expect(html).toContain('display=swap');
  });

  it('range les deux piles : le titre à Chakra Petch, le technique au mono', () => {
    expect(css).toContain("--pile: 'Chakra Petch'");
    expect(css).toContain("--pile-mono: 'IBM Plex Mono'");
    // La police système reste en repli derrière chacune : `swap` affiche le
    // texte avant que la police arrive, et rien ne doit être illisible entre-temps.
    expect(css).toMatch(/--pile:\s*'Chakra Petch',[^;]*system-ui/);
    expect(css).toMatch(/--pile-mono:\s*'IBM Plex Mono',[^;]*monospace/);
  });
});
