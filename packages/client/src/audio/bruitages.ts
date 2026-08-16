/**
 * Les six bruitages, en données, et la consommation de la file d'événements.
 *
 * Six sons décrits en une centaine de lignes de tableaux : c'est tout le son du
 * jeu. Aucun fichier, donc aucun poids réseau, aucun format à choisir, aucun
 * préchargement à orchestrer — et un son se règle en changeant un nombre plutôt
 * qu'en rouvrant un éditeur.
 */

import type { FileEvenements } from '../../../engine/src/contrat';
import { EVENEMENT } from '../../../engine/src/contrat';
import { LARGEUR_ECRAN } from '../../../engine/src/reglages';

import type { SpecSon } from './moteur';
import { jouer } from './moteur';

/**
 * Une hauteur tirée au hasard à chaque déclenchement.
 *
 * Sans elle, huit tirs d'affilée sonnent comme une seule note répétée, ce que
 * l'oreille entend immédiatement comme « du synthétique ». Deux pour cent de
 * variation suffisent à casser la monotonie.
 */
function entre(min: number, max: number): () => number {
  return () => min + Math.random() * (max - min);
}

/**
 * Les six sons, indexés par `EVENEMENT`.
 *
 * Règle qui traverse toute la table : **aucune rampe exponentielle ne vise 0**,
 * toujours 0,001 — Web Audio l'interdit, et l'exception tuerait l'image.
 */
export const SONS: SpecSon[] = [];

SONS[EVENEMENT.tir] = {
  couches: [
    {
      genre: 'osc',
      type: 'square',
      freq: entre(560, 680),
      freqEnv: [[0.05, 90, 'exp']],
      duree: 0.07,
      gain: [
        [0, 0.22, 'set'],
        [0.07, 0.001, 'exp'],
      ],
      filtre: { type: 'bandpass', freq: 1800, q: 1.5 },
    },
    {
      genre: 'bruit',
      decroissance: 0.02,
      duree: 0.06,
      gain: [
        [0, 0.14, 'set'],
        [0.06, 0.001, 'exp'],
      ],
      filtre: { type: 'highpass', freq: 2500 },
    },
  ],
};

SONS[EVENEMENT.impact] = {
  couches: [
    {
      genre: 'osc',
      type: 'square',
      freq: entre(1350, 1650),
      freqEnv: [[0.06, 240, 'exp']],
      duree: 0.08,
      gain: [
        [0, 0.2, 'set'],
        [0.08, 0.001, 'exp'],
      ],
    },
    {
      genre: 'bruit',
      decroissance: 0.015,
      duree: 0.05,
      gain: [
        [0, 0.16, 'set'],
        [0.05, 0.001, 'exp'],
      ],
      filtre: { type: 'highpass', freq: 3500 },
    },
  ],
};

SONS[EVENEMENT.saut] = {
  couches: [
    {
      // La seule hauteur **montante** du lot : un saut qui descend sonne comme
      // une chute, et le joueur le lit avant même de voir le personnage.
      genre: 'osc',
      type: 'sine',
      freq: 220,
      freqEnv: [[0.09, 520, 'exp']],
      duree: 0.1,
      gain: [
        [0, 0.0001, 'set'],
        [0.01, 0.14, 'lin'],
        [0.1, 0.001, 'exp'],
      ],
    },
  ],
};

SONS[EVENEMENT.explosion] = {
  couches: [
    {
      genre: 'bruit',
      decroissance: 0.18,
      duree: 0.6,
      gain: [
        [0, 0.45, 'set'],
        [0.6, 0.001, 'exp'],
      ],
      filtre: { type: 'lowpass', freq: 420 },
    },
    {
      genre: 'osc',
      type: 'sine',
      freq: 90,
      freqEnv: [[0.4, 28, 'exp']],
      duree: 0.45,
      gain: [
        [0, 0.35, 'set'],
        [0.45, 0.001, 'exp'],
      ],
    },
    {
      genre: 'bruit',
      delai: 0.015,
      decroissance: 0.04,
      duree: 0.15,
      gain: [
        [0, 0.25, 'set'],
        [0.15, 0.001, 'exp'],
      ],
      filtre: { type: 'highpass', freq: 2000 },
    },
  ],
};

SONS[EVENEMENT.mort] = {
  couches: [
    {
      genre: 'osc',
      type: 'sawtooth',
      freq: 480,
      freqEnv: [[0.7, 42, 'exp']],
      duree: 0.75,
      gain: [
        [0, 0.28, 'set'],
        [0.75, 0.001, 'exp'],
      ],
      filtre: { type: 'lowpass', freq: 1600 },
    },
    {
      genre: 'bruit',
      decroissance: 0.22,
      duree: 0.5,
      gain: [
        [0, 0.18, 'set'],
        [0.5, 0.001, 'exp'],
      ],
      filtre: { type: 'bandpass', freq: 700, q: 0.8 },
    },
  ],
};

SONS[EVENEMENT.ramassage] = {
  couches: [0, 0.06, 0.12].map((delai, i) => ({
    genre: 'osc' as const,
    type: 'sine' as const,
    // Un arpège do–mi–la : trois notes justes, c'est ce qui fait entendre
    // « gain » plutôt que « bip ».
    freq: [523, 659, 880][i]!,
    delai,
    duree: 0.13,
    gain: [
      [0, 0.0001, 'set'],
      [0.012, 0.13, 'lin'],
      [0.13, 0.001, 'exp'],
    ] as SpecSon['couches'][number]['gain'],
  })),
};

// ─── La consommation de la file ─────────────────────────────────────────────

const NB_SONS = 6;

/** Dernière image où chaque son a été joué, pour l'anti-répétition. */
const derniereImage = new Int32Array(NB_SONS).fill(-1000);

/**
 * Deux images (33 ms) entre deux occurrences du même son.
 *
 * Sans ce filtre, huit tirs déclenchés dans le même pas se superposent presque
 * en phase et se peignent en filtre en peigne : un bruit métallique qui n'a rien
 * à voir avec le son d'origine.
 */
const ANTI_REPETITION = 2;

/** Au-delà d'un écran de distance, le son est ignoré : il ne sert plus à rien. */
const PORTEE = LARGEUR_ECRAN;

const MILIEU = LARGEUR_ECRAN / 2;

/**
 * Plafond de panoramique : au-delà, un son plein à gauche devient inaudible au
 * casque, et le joueur perd l'information au lieu de la localiser.
 */
const PAN_MAX = 0.6;

/**
 * Joue les événements d'une image. Les positions sont déjà en pixels d'écran
 * (contrat), donc la caméra n'entre pas ici.
 */
export function jouerEvenements(file: FileEvenements, noImage: number): void {
  for (let i = 0; i < file.nb; i++) {
    const type = file.type[i]!;
    const spec = SONS[type];
    if (!spec) continue;

    const x = file.x[i]!;
    const ecart = x - MILIEU;
    if (ecart > PORTEE || ecart < -PORTEE) continue;

    if (noImage - derniereImage[type]! < ANTI_REPETITION) continue;
    derniereImage[type] = noImage;

    let pan = ecart / MILIEU;
    if (pan > 1) pan = 1;
    else if (pan < -1) pan = -1;
    jouer(spec, pan * PAN_MAX);
  }
}

/** Remise à zéro de l'anti-répétition — après une pause, l'horloge a sauté. */
export function reinitialiserAntiRepetition(): void {
  derniereImage.fill(-1000);
}
