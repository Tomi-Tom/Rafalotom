import { configVitestRendu } from '@tombp/arcade/test';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Le socle de test de rendu est celui de la collection (`@tombp/arcade/test`) :
 * jsdom, jest-dom, le démontage entre deux tests, et les doublures de
 * `matchMedia` et d'`AudioContext` que jsdom n'a pas.
 *
 * Deux ajouts, et deux seulement :
 * — `setup-tests.ts`, qui complète la doublure d'`AudioContext` des deux nœuds
 *   que la chaîne du jeu demande en plus (compresseur, panoramique) ;
 * — `@tombp/arcade` gardé **dans** le bundler. Son `dist` publié importe
 *   `'./fiches'` sans extension : Vite résout, le chargeur ESM de Node non, et
 *   vitest sort de lui-même tout ce qui vient de `node_modules`. À retirer le
 *   jour où le paquet publiera des imports complets.
 */
export default defineConfig(
  configVitestRendu({
    plugins: [react()],
    server: { port: 5173 },
    test: {
      setupFiles: ['./src/setup-tests.ts'],
      server: { deps: { inline: ['@tombp/arcade'] } },
    },
  }),
);
