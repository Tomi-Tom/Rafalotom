import { configVitestRendu } from '@tombp/arcade/test';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

/**
 * Le socle de test de rendu est celui de la collection (`@tombp/arcade/test`) :
 * jsdom, jest-dom, le démontage entre deux tests, et les doublures de
 * `matchMedia` et d'`AudioContext` que jsdom n'a pas. Rien d'autre à tenir ici.
 */
const socle = configVitestRendu({
  plugins: [react()],
  server: { port: 5173 },
});

export default defineConfig({
  ...socle,
  test: {
    ...socle.test,
    server: {
      deps: {
        /*
         * `@tombp/arcade` est livré en ESM dont les imports relatifs n'ont pas
         * d'extension (`from './fiches'`). Vite les résout, le chargeur ESM de
         * Node non — et vitest sort par défaut du bundler tout ce qui vient de
         * `node_modules`. On le garde donc dedans. À retirer le jour où le
         * paquet publiera un `dist` aux imports complets.
         */
        inline: ['@tombp/arcade'],
      },
    },
  },
});
