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
 */

import { BIT, FRONT } from '../../engine/src/contrat';
import type { SourceAppoint } from './tactile';

/**
 * Deux jeux de touches, aucune touche en commun : un droitier et un gaucher
 * peuvent les mélanger sans conflit. Les touches d'action sont sur des rangées
 * de matrice différentes des directions, ce qui limite le *ghosting* sur clavier
 * membrane — la combinaison minimale d'un run-and-gun (gauche + haut + tir +
 * saut) fait déjà quatre touches simultanées.
 */
const TOUCHES: Record<string, number> = {
  ArrowRight: BIT.droite,
  ArrowLeft: BIT.gauche,
  ArrowUp: BIT.haut,
  ArrowDown: BIT.bas,
  KeyX: BIT.tir,
  KeyC: BIT.saut,
  KeyV: BIT.grenade,
  ShiftLeft: BIT.verrou,

  KeyD: BIT.droite,
  KeyA: BIT.gauche,
  KeyW: BIT.haut,
  KeyS: BIT.bas,
  KeyJ: BIT.tir,
  KeyK: BIT.saut,
  KeyL: BIT.grenade,
  ShiftRight: BIT.verrou,
};

/**
 * Les bits collants : un appui plus court qu'un pas reste vu par le pas suivant.
 *
 * **Les directions n'y sont pas**, et c'est un point tranché : rendre une
 * direction collante corromprait la visée, qui se lit sur le maintien.
 */
const MASQUE_COLLANT = (1 << BIT.tir) | (1 << BIT.saut) | (1 << BIT.grenade);

/** Touches dont le comportement par défaut du navigateur gêne le jeu. */
const A_NEUTRALISER = new Set([
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Space',
  'Tab',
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
  detruire(): void;
}

/**
 * @param appoint une troisième source de bits — le tactile, en pratique. Elle
 *   entre **ici** et pas ailleurs : le front montant se calcule sur le mot
 *   complet, une fois. Deux endroits qui composent le mot, ce sont deux
 *   détections de front qui se contredisent, et un saut sur deux qui part.
 */
export function creerClavier(appoint?: SourceAppoint): Clavier {
  let maintenu = 0;
  let collant = 0;
  let manette = 0;
  let precedent = 0;

  function surAppui(e: KeyboardEvent): void {
    const bit = TOUCHES[e.code];
    if (bit === undefined) return;
    if (A_NEUTRALISER.has(e.code)) e.preventDefault();
    if (e.repeat) return;
    const masque = 1 << bit;
    maintenu |= masque;
    collant |= masque & MASQUE_COLLANT;
  }

  function surRelache(e: KeyboardEvent): void {
    const bit = TOUCHES[e.code];
    if (bit === undefined) return;
    maintenu &= ~(1 << bit);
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

    toutRelacher(): void {
      maintenu = 0;
      manette = 0;
      collant = 0;
      precedent = 0;
    },

    detruire(): void {
      window.removeEventListener('keydown', surAppui);
      window.removeEventListener('keyup', surRelache);
    },
  };
}
