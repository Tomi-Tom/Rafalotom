/**
 * Le point d'entrée. Il monte l'application, et rien d'autre.
 *
 * `<StrictMode>` est **gardé**, et ce n'est pas de la discipline gratuite : il
 * monte, démonte et remonte chaque effet en développement, ce qui est exactement
 * le scénario qui révèle les deux fuites de cette application — une seconde
 * boucle `requestAnimationFrame` laissée derrière, et surtout un second contexte
 * WebGL créé pendant que le premier s'initialisait encore. Sans lui, ces deux
 * défauts n'apparaissent qu'en production, sous la forme d'un écran noir chez un
 * joueur et de rien du tout chez nous.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './App';
// Le cadre commun d'abord, la feuille du jeu ensuite : c'est elle qui redéfinit
// les quatre variables `--arcade-*` et qui a le dernier mot.
import '@tombp/arcade/arcade.css';
import './app.css';

const racine = document.getElementById('racine');
if (!racine) throw new Error('montage : #racine est absent de index.html');

createRoot(racine).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
