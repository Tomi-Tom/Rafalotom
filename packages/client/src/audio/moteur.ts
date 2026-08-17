/**
 * Le moteur audio : contexte, deux bus, interprète de couches.
 *
 * Les **bruitages** du jeu sont synthétisés à la volée par Web Audio — zéro
 * fichier, zéro `decodeAudioData`. Les sons eux-mêmes sont des données, dans
 * `bruitages.ts` ; ce fichier ne sait que les jouer. La **musique**, elle, est un
 * vrai fichier, et elle vit dans `musique.ts` : ce fichier-ci lui ouvre un bus et
 * ne sait rien d'autre d'elle.
 *
 * Repris de `Wolfenstom3D/src/engine/audio/engine.ts`, à trois différences près :
 * le contexte est créé **paresseusement dans le geste utilisateur** (Wolfenstom
 * le crée à l'import, ce qui échoue silencieusement sur iOS), un panoramique
 * stéréo est inséré avant le gain de bus, et un plafond de voix protège le
 * mixage.
 *
 * ─── Deux bus, et pourquoi ils ne se rejoignent qu'à la sortie ───────────────
 *
 *   bruitages → panoramique → gainBruitages → compresseur ─┐
 *   musique   →                gainMusique   ──────────────┴→ gainVeille → sortie
 *
 * Le compresseur est ce qui empêche l'écrêtage quand quatre explosions se
 * superposent. La musique ne le traverse **pas** : c'est un fichier déjà
 * masterisé, et le lui coller dessus ne « produirait » rien — ça la ferait
 * pomper au rythme des tirs. Deux volumes séparés, aussi, parce que ce sont deux
 * décisions différentes : on baisse une musique dont on se lasse sans vouloir
 * perdre le tir qui prévient qu'on est visé.
 */

import { IDENTIFIANT } from '../../../engine/src/nom';

/** Mode de transition vers une valeur d'enveloppe. */
export type Rampe = 'set' | 'lin' | 'exp';

/**
 * Point d'enveloppe : `[décalage en secondes depuis le début de la couche,
 * valeur cible, mode]`. La cible accepte une fonction pour les sons dont la
 * hauteur est tirée au hasard à chaque déclenchement.
 */
export type PointEnveloppe = [number, number | (() => number), Rampe];

export interface SpecFiltre {
  type: BiquadFilterType;
  freq: number | (() => number);
  q?: number;
}

interface CoucheBase {
  /** Décalage de démarrage par rapport au déclenchement du son. */
  delai?: number;
  duree: number;
  filtre?: SpecFiltre;
  gain: PointEnveloppe[];
}

export interface CoucheOsc extends CoucheBase {
  genre: 'osc';
  type: OscillatorType;
  freq: number | (() => number);
  freqEnv?: PointEnveloppe[];
}

export interface CoucheBruit extends CoucheBase {
  genre: 'bruit';
  /** Constante de temps de la décroissance du bruit, en secondes. */
  decroissance: number;
}

export type CoucheSon = CoucheOsc | CoucheBruit;

/** Un son est une pile de couches jouées ensemble. */
export interface SpecSon {
  couches: CoucheSon[];
}

// ─── Le contexte, et le geste utilisateur ───────────────────────────────────

let ctx: AudioContext | null = null;
let gainBruitages: GainNode | null = null;
let gainMusiqueNoeud: GainNode | null = null;
let gainVeille: GainNode | null = null;
let voix = 0;

/**
 * Vingt-quatre couches en vol. Ce n'est pas une question de processeur — un
 * déclenchement coûte une médiane de 0,0 ms — mais de mixage : au-delà, le
 * compresseur écrase tout et on n'entend plus rien de distinct.
 */
const VOIX_MAX = 24; // check-reglages: un nombre de voix Web Audio, sans rapport avec la hauteur du personnage

// ─── Les deux volumes, et leur mémoire ──────────────────────────────────────

/** Les bruitages portent l'information de jeu : ils partent haut. */
export const VOLUME_BRUITAGES_DEFAUT = 0.7;
/**
 * La musique part **plus bas** que les bruitages, et c'est le point qui compte :
 * on vient jouer, pas écouter. Une musique qui couvre le tir d'un ennemi hors
 * champ ne fait pas qu'agacer, elle fait perdre.
 */
export const VOLUME_MUSIQUE_DEFAUT = 0.45;

const CLEF_BRUITAGES = `${IDENTIFIANT}.volume.bruitages`;
const CLEF_MUSIQUE = `${IDENTIFIANT}.volume.musique`;

/**
 * Tout accès au stockage passe par un `try` : Safari en navigation privée lève
 * sur `setItem`, et un jeu qui refuse de démarrer parce qu'un réglage de confort
 * n'a pas pu s'écrire serait un très mauvais échange.
 */
function lireVolume(clef: string, defaut: number): number {
  try {
    const brut = globalThis.localStorage?.getItem(clef);
    if (brut === null || brut === undefined) return defaut;
    const v = Number.parseFloat(brut);
    return Number.isFinite(v) ? borner(v) : defaut;
  } catch {
    return defaut;
  }
}

function ecrireVolume(clef: string, v: number): void {
  try {
    globalThis.localStorage?.setItem(clef, v.toFixed(3));
  } catch {
    /* tant pis : le réglage vaudra pour la session */
  }
}

/** Un `NaN` qui traverse jusqu'à un `AudioParam` rend la chaîne muette pour de bon. */
function borner(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/**
 * La courbe du curseur. L'oreille entend le volume en puissance, pas en
 * amplitude : un curseur linéaire donne l'impression que tout se joue entre 0 et
 * 20 %. L'exposant 1,5 étale le réglage utile sur toute la course sans écraser
 * le bas comme le ferait un carré.
 */
export function gainDepuisVolume(v: number): number {
  return Math.pow(borner(v), 1.5);
}

let volBruitages = lireVolume(CLEF_BRUITAGES, VOLUME_BRUITAGES_DEFAUT);
let volMusique = lireVolume(CLEF_MUSIQUE, VOLUME_MUSIQUE_DEFAUT);

export function volumeBruitages(): number {
  return volBruitages;
}

export function volumeMusique(): number {
  return volMusique;
}

/**
 * La rampe de 30 ms n'est pas de la coquetterie : un saut de gain sur un signal
 * en cours produit un clic parfaitement audible.
 */
const LISSAGE = 0.03;

export function reglerVolumeBruitages(v: number): void {
  volBruitages = borner(v);
  ecrireVolume(CLEF_BRUITAGES, volBruitages);
  if (ctx && gainBruitages) {
    gainBruitages.gain.setTargetAtTime(gainDepuisVolume(volBruitages), ctx.currentTime, LISSAGE);
  }
}

export function reglerVolumeMusique(v: number): void {
  volMusique = borner(v);
  ecrireVolume(CLEF_MUSIQUE, volMusique);
  if (ctx && gainMusiqueNoeud) {
    gainMusiqueNoeud.gain.setTargetAtTime(gainDepuisVolume(volMusique), ctx.currentTime, LISSAGE);
  }
}

// ─── La chaîne ──────────────────────────────────────────────────────────────

function construireChaine(c: AudioContext): void {
  gainVeille = c.createGain();
  gainVeille.gain.value = 1;
  gainVeille.connect(c.destination);

  gainBruitages = c.createGain();
  gainBruitages.gain.value = gainDepuisVolume(volBruitages);
  // Le compresseur est ce qui empêche l'écrêtage quand quatre explosions se
  // superposent. Ses réglages par défaut suffisent ; on n'y touche pas.
  const compresseur = c.createDynamicsCompressor();
  gainBruitages.connect(compresseur);
  compresseur.connect(gainVeille);

  gainMusiqueNoeud = c.createGain();
  gainMusiqueNoeud.gain.value = gainDepuisVolume(volMusique);
  gainMusiqueNoeud.connect(gainVeille);
}

/**
 * À appeler **de manière synchrone dans le gestionnaire de clic**.
 *
 * Pas de `await` avant le `resume()` : sur iOS Safari, une continuation
 * asynchrone perd le jeton du geste et le déblocage échoue *silencieusement* —
 * un jeu muet sans message, c'est-à-dire un bug que personne ne signale.
 */
export function deverrouiller(): AudioContext | null {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    construireChaine(ctx);
    installerVeille();
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function contexte(): AudioContext | null {
  return ctx;
}

/** Le bus où la musique se branche. `null` tant que le contexte n'existe pas. */
export function busMusique(): GainNode | null {
  return gainMusiqueNoeud;
}

export function estActif(): boolean {
  return ctx !== null && ctx.state === 'running';
}

export function suspendre(): void {
  if (ctx && ctx.state === 'running') void ctx.suspend();
}

export function reprendre(): void {
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

/** Le temps courant du contexte, ou 0 s'il n'existe pas encore. */
export function maintenant(): number {
  return ctx ? ctx.currentTime : 0;
}

// ─── La fenêtre qu'on quitte ────────────────────────────────────────────────

let veilleInstallee = false;
let minuteurVeille = 0;

/**
 * Le son se tait quand la **fenêtre** nous quitte, et pas quand le jeu se met en
 * pause.
 *
 * C'est une distinction qui se paie cher si on la rate. Suspendre le contexte au
 * moindre arrêt de la simulation rendrait l'écran de réglage du son muet — on y
 * pousserait un curseur sans rien entendre bouger, ce qui est exactement le
 * contraire de ce qu'un réglage de volume doit faire. À l'inverse, laisser le
 * son tourner derrière un onglet caché est impoli et coûte de la batterie.
 *
 * L'autorité est la même que celle de la boucle : `document.hidden` et
 * `document.hasFocus()`, relus à chaque événement plutôt que reconstitués à
 * partir de leur ordre d'arrivée — un état déduit de trois événements finit
 * toujours par mentir.
 *
 * On coupe d'abord le gain (250 ms, sinon un clic), *puis* on suspend : un
 * contexte suspendu arrête `currentTime`, donc la musique reprend exactement où
 * elle en était au lieu d'avoir tourné dans le vide.
 */
function installerVeille(): void {
  if (veilleInstallee || typeof document === 'undefined') return;
  veilleInstallee = true;

  const relire = (): void => {
    const c = ctx;
    if (!c || !gainVeille) return;
    window.clearTimeout(minuteurVeille);
    const absent = document.hidden || !document.hasFocus();
    if (absent) {
      gainVeille.gain.setTargetAtTime(0, c.currentTime, 0.08);
      minuteurVeille = window.setTimeout(() => {
        if ((document.hidden || !document.hasFocus()) && c.state === 'running') void c.suspend();
      }, 250);
    } else {
      if (c.state === 'suspended') void c.resume();
      gainVeille.gain.setTargetAtTime(1, c.currentTime, 0.15);
    }
  };

  document.addEventListener('visibilitychange', relire);
  window.addEventListener('blur', relire);
  window.addEventListener('focus', relire);
}

// ─── L'interprète ───────────────────────────────────────────────────────────

/**
 * `exp` ne tolère ni zéro ni valeur négative : on borne à une valeur infime.
 * C'est une contrainte de Web Audio, pas un choix — une rampe exponentielle
 * vers 0 lève une exception qui tue le reste de l'image.
 */
function appliquerEnveloppe(param: AudioParam, env: PointEnveloppe[], depart: number): void {
  for (const [dt, cible, rampe] of env) {
    const quand = depart + dt;
    const valeur = typeof cible === 'function' ? cible() : cible;
    if (rampe === 'set') param.setValueAtTime(valeur, quand);
    else if (rampe === 'lin') param.linearRampToValueAtTime(valeur, quand);
    else param.exponentialRampToValueAtTime(Math.max(valeur, 0.0001), quand);
  }
}

function construireFiltre(c: AudioContext, spec: SpecFiltre): BiquadFilterNode {
  const filtre = c.createBiquadFilter();
  filtre.type = spec.type;
  filtre.frequency.value = typeof spec.freq === 'function' ? spec.freq() : spec.freq;
  if (spec.q !== undefined) filtre.Q.value = spec.q;
  return filtre;
}

/** Bruit blanc à décroissance exponentielle, matérialisé dans un tampon. */
function construireBruit(c: AudioContext, duree: number, decroissance: number): AudioBuffer {
  const n = Math.max(1, Math.floor(c.sampleRate * duree));
  const tampon = c.createBuffer(1, n, c.sampleRate);
  const data = tampon.getChannelData(0);
  const echantillons = c.sampleRate * decroissance;
  for (let i = 0; i < n; i++) {
    // `Math.random` est autorisé ici : c'est du client, hors simulation. Il ne
    // doit jamais remonter dans `engine`, où il rendrait tout rejeu impossible.
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / echantillons);
  }
  return tampon;
}

/**
 * Joue une couche et câble sa libération.
 *
 * Chaque nœud se déconnecte dans son `onended` : sans cette discipline le graphe
 * Web Audio grossit indéfiniment au fil de la partie, et la chute de performance
 * arrive une heure plus tard, quand plus personne ne fait le lien.
 */
function jouerCouche(c: AudioContext, sortie: AudioNode, couche: CoucheSon, quand: number): void {
  if (voix >= VOIX_MAX) return;
  voix++;

  const depart = quand + (couche.delai ?? 0);
  const arret = depart + couche.duree;

  const gain = c.createGain();
  appliquerEnveloppe(gain.gain, couche.gain, depart);

  const filtre = couche.filtre ? construireFiltre(c, couche.filtre) : null;

  let source: AudioScheduledSourceNode;
  if (couche.genre === 'osc') {
    const osc = c.createOscillator();
    osc.type = couche.type;
    const base = typeof couche.freq === 'function' ? couche.freq() : couche.freq;
    osc.frequency.setValueAtTime(base, depart);
    if (couche.freqEnv) appliquerEnveloppe(osc.frequency, couche.freqEnv, depart);
    source = osc;
  } else {
    const bruit = c.createBufferSource();
    bruit.buffer = construireBruit(c, couche.duree, couche.decroissance);
    source = bruit;
  }

  if (filtre) {
    source.connect(filtre);
    filtre.connect(gain);
  } else {
    source.connect(gain);
  }
  gain.connect(sortie);

  source.onended = () => {
    voix--;
    source.disconnect();
    filtre?.disconnect();
    gain.disconnect();
  };
  source.start(depart);
  source.stop(arret);
}

/**
 * Joue un son, panoramiqué.
 *
 * On joue à `currentTime`, sans anticipation de planification : anticiper
 * ajouterait de la latence pour rien, la médiane de déclenchement étant déjà
 * sous la milliseconde. Aucun bassin d'objets non plus — les nœuds Web Audio
 * sont jetables, et un bassin ne ferait que garder des références vivantes.
 */
export function jouer(spec: SpecSon, pan: number): void {
  const c = ctx;
  const bus = gainBruitages;
  if (!c || !bus || c.state !== 'running') return;

  const panoramique = c.createStereoPanner();
  panoramique.pan.value = pan;
  panoramique.connect(bus);

  const quand = c.currentTime;
  for (const couche of spec.couches) jouerCouche(c, panoramique, couche, quand);

  // Le panoramique se libère après la plus longue couche. On le fait à la main
  // parce qu'il n'a pas d'`onended` à lui.
  let fin = 0;
  for (const couche of spec.couches) fin = Math.max(fin, (couche.delai ?? 0) + couche.duree);
  window.setTimeout(() => panoramique.disconnect(), (fin + 0.2) * 1000);
}
