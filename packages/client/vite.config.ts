import { configVitestRendu } from '@tombp/arcade/test';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Le socle de test de rendu est celui de la collection (`@tombp/arcade/test`) :
 * jsdom, jest-dom, le démontage entre deux tests, et les doublures de
 * `matchMedia` et d'`AudioContext` que jsdom n'a pas.
 *
 * Un seul ajout : `setup-tests.ts`, qui complète la doublure d'`AudioContext`
 * des deux nœuds que la chaîne du jeu demande en plus (compresseur,
 * panoramique). Le `dist` de `@tombp/arcade` importe désormais avec extension
 * (`0.1.1`) : vitest le charge comme n'importe quel autre paquet, plus besoin
 * de le garder dans le bundler.
 */
export default defineConfig(
  configVitestRendu({
    plugins: [react()],
    server: { port: 5173 },
    test: {
      setupFiles: ['./src/setup-tests.ts'],
    },
  }),
);
