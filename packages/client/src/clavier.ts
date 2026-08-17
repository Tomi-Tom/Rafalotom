/**
 * Le clavier, la manette et le doigt, vers le mot de seize bits du contrat.
 *
 * Seize bits par joueur et par image : huit pour ce qui est **tenu**, huit pour
 * ce qui vient d'être **pressé**. Les confondre revient à avaler les appuis
 * brefs — à 144 Hz la boucle consomme deux à trois pas par image d'affichage, et
 * un saut pressé puis relâché entre deux pas disparaît purement et simplement.
 * Un saut qui ne part pas est le pire défaut possible dans ce genre de jeu.
 *
 * `event.code`, jamais `event.key` : la position physique de la touche est
 * indépendante de la disposition, donc `KeyW/A/S/D` reste le losange ZQSD sur un
 * clavier français, sans une ligne de configuration.
 *
 * **La table des touches n'est plus ici.** Elle vit dans `commandes.ts`, qui la
 * retient d'une visite à l'autre et refuse les conflits. Ce fichier en reçoit
 * une et ne change pas d'un iota pour autant : c'est ce qu'on voulait de la
 * reconfiguration — qu'elle bouge la table, jamais le mécanisme.
 */

import { BIT, FRONT } from '../../engine/src/contrat';
import type { Attribution } from './commandes';
import { DEFAUT, tableDeTouches } from './commandes';
import type { SourceAppoint } from './tactile';

/**
 * Les bits collants : un appui plus court qu'un pas reste vu par le pas suivant.
 *
 * **Les directions n'y sont pas**, et c'est un point tranché : rendre une
 * direction collante corromprait la visée, qui se lit sur le maintien.
 */
const MASQUE_COLLANT = (1 << BIT.tir) | (1 << BIT.saut) | (1 << BIT.grenade);

/**
 * Touches dont le comportement par défaut du navigateur gêne le jeu.
 *
 * La liste est plus longue qu'avant parce que le joueur peut désormais attribuer
 * ce qu'il veut : `Space` fait défiler, `Slash` ouvre la recherche rapide de
 * Firefox, `Backspace` revenait en arrière sur les navigateurs d'hier. On ne
 * neutralise que les touches **attribuées** — une touche libre garde son
 * comportement normal, et la page reste une page.
 */
const A_NEUTRALISER = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
  'Slash',
  'Quote',
  'Backspace',
  'Enter',
]);

export interface Clavier {
  /**
   * Écrit le mot de seize bits du siège 0 dans `entrees`, puis consomme les
   * bits collants. Appelée **une fois par pas de simulation**, pas par image.
   */
  remplir(entrees: Int32Array): void;
  /**
   * Sonde la manette. Une fois par image de rendu, juste avant la boucle de
   * pas : il n'existe aucun moyen d'échantillonner la Gamepad API plus vite.
   */
  sonder(): void;
  /** Tout relâcher — au `blur`, sinon le `keyup` n'arrive jamais. */
  toutRelacher(): void;
  /**
   * Change la table des touches en cours de partie, et relâche tout.
   *
   * Relâcher n'est pas une précaution : la touche qu'on vient de retirer ne
   * recevra jamais son `keyup`, et son bit resterait tenu pour le reste de la
   * partie — le personnage partirait à droite tout seul.
   */
  reconfigurer(a: Attribution): void;
  /**
   * Coupe l'écoute du clavier sans détruire l'objet — le temps d'un menu.
   *
   * Sans cela, la touche pressée pour naviguer dans le menu resterait tenue au
   * retour au jeu, et surtout la touche qu'on **enfonce pour l'attribuer**
   * partirait dans le mot d'entrée : on réglerait le saut et le personnage
   * sauterait à la reprise.
   */
  figer(v: boolean): void;
  detruire(): void;
}

/**
 * @param appoint une troisième source de bits — le tactile, en pratique. Elle
 *   entre **ici** et pas ailleurs : le front montant se calcule sur le mot
 *   complet, une fois. Deux endroits qui composent le mot, ce sont deux
 *   détections de front qui se contredisent, et un saut sur deux qui part.
 * @param attribution la table des touches. Par défaut celle d'usine — les tests
 *   et les appelants qui ne configurent rien continuent comme avant.
 */
export function creerClavier(appoint?: SourceAppoint, attribution: Attribution = DEFAUT): Clavier {
  let maintenu = 0;
  let collant = 0;
  let manette = 0;
  let precedent = 0;
  let touches = tableDeTouches(attribution);
  let fige = false;

  function surAppui(e: KeyboardEvent): void {
    if (fige) return;
    const bit = touches[e.code];
    if (bit === undefined) return;
    if (A_NEUTRALISER.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    const masque = 1 << bit;
    maintenu |= masque;
    collant |= masque & MASQUE_COLLANT;
  }

  function surRelache(e: KeyboardEvent): void {
    if (fige) return;
    const bit = touches[e.code];
    if (bit === undefined) return;
    maintenu &= ~(1 << bit);
  }

  function relacherTout(): void {
    maintenu = 0;
    manette = 0;
    collant = 0;
    precedent = 0;
  }

  window.addEventListener('keydown', surAppui);
  window.addEventListener('keyup', surRelache);

  return {
    remplir(entrees: Int32Array): void {
      // Le tactile se lit une fois par pas, comme le reste, et ses bits tapotés
      // sont consommés par cette lecture — sinon un appui bref vaudrait pour
      // toute la partie au lieu d'un seul pas.
      const doigt = appoint ? appoint.maintenu() : 0;
      const doigtTapote = appoint ? appoint.consommerTapotes() & MASQUE_COLLANT : 0;
      const tenu = (maintenu | manette | collant | doigt | doigtTapote) & 0xff;
      // Le front est ce qui est tenu maintenant et ne l'était pas au pas
      // précédent. On le calcule ici, et pas dans `engine` : la simulation ne
      // doit rien savoir de la fréquence à laquelle on l'appelle.
      const fronts = (tenu & ~precedent) << FRONT;
      entrees[0] = tenu | fronts;
      precedent = tenu;
      // Le collant est consommé : il vaut pour un pas, pas pour la partie.
      collant = 0;
    },

    sonder(): void {
      manette = 0;
      if (fige) return;
      const pads = navigator.getGamepads?.();
      if (!pads) return;
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        // Seul le mapping standard : hors de lui, les index de boutons ne
        // veulent rien dire et on inventerait des appuis.
        if (!pad || pad.mapping !== 'standard') continue;
        const b = pad.buttons;
        if (b[12]?.pressed) manette |= 1 << BIT.haut;
        if (b[13]?.pressed) manette |= 1 << BIT.bas;
        if (b[14]?.pressed) manette |= 1 << BIT.gauche;
        if (b[15]?.pressed) manette |= 1 << BIT.droite;
        if (b[0]?.pressed) manette |= 1 << BIT.saut;
        if (b[2]?.pressed) manette |= 1 << BIT.tir;
        if (b[1]?.pressed) manette |= 1 << BIT.grenade;
        if (b[4]?.pressed || b[6]?.pressed) manette |= 1 << BIT.verrou;
      }
      // Le stick analogique est **ignoré** : il imposerait une zone morte et des
      // frontières de secteurs, donc du flottant dans le chemin d'entrée. Et
      // aucun bit collant n'est ajouté ici : un appui plus court qu'une image ne
      // remonte de toute façon pas de la Gamepad API.
    },

    toutRelacher: relacherTout,

    reconfigurer(a: Attribution): void {
      touches = tableDeTouches(a);
      relacherTout();
    },

    figer(v: boolean): void {
      fige = v;
      relacherTout();
    },

    detruire(): void {
      window.removeEventListener('keydown', surAppui);
      window.removeEventListener('keyup', surRelache);
    },
  };
}

/**
 * Le bouton Start de la manette, surveillé **hors** de la boucle de jeu.
 *
 * `sonder()` ne s'exécute qu'à l'intérieur d'un pas de simulation — et la
 * simulation est précisément arrêtée quand le menu de pause est ouvert. Lire la
 * manette là-dedans donnerait un bouton qui ouvre le menu et ne le referme
 * jamais : le joueur serait enfermé dans sa propre pause, manette en main.
 *
 * D'où ce guetteur à part, sur minuteur. Cent millisecondes suffisent largement
 * pour un bouton de menu — c'est un ordre de grandeur en dessous de ce qu'un
 * doigt sait faire — et coûtent dix lectures par seconde, c'est-à-dire rien.
 *
 * @returns de quoi l'arrêter.
 */
export function surveillerBoutonMenu(surAppui: () => void): () => void {
  const PERIODE_MS = 100;
  /** Index du bouton Start dans le *mapping* standard de la Gamepad API. */
  const BOUTON_START = 9;
  let precedent = false;

  const minuteur = window.setInterval(() => {
    const pads = navigator.getGamepads?.();
    let appuye = false;
    if (pads) {
      for (let i = 0; i < pads.length; i += 1) {
        const pad = pads[i];
        if (!pad || pad.mapping !== 'standard') continue;
        if (pad.buttons[BOUTON_START]?.pressed) appuye = true;
      }
    }
    // Le front montant, et lui seul : sur maintien, le menu clignoterait dix
    // fois par seconde.
    if (appuye && !precedent) surAppui();
    precedent = appuye;
  }, PERIODE_MS);

  return () => window.clearInterval(minuteur);
}
