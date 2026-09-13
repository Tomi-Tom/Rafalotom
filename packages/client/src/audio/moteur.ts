/**
 * Le moteur audio : deux bus posés sur le contexte partagé de la collection.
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
 *   musique   →                gainMusique   ──────────────┴→ gainVeille → bus()
 *
 * Le compresseur est ce qui empêche l'écrêtage quand quatre explosions se
 * superposent. La musique ne le traverse **pas** : c'est un fichier déjà
 * masterisé, et le lui coller dessus ne « produirait » rien — ça la ferait
 * pomper au rythme des tirs.
 *
 * ─── Le contexte et le volume appartiennent au cadre commun ──────────────────
 *
 * Le jeu n'ouvre plus son `AudioContext` : il prend celui de `@tombp/arcade`.
 * Un onglet n'a droit qu'à un petit nombre de contextes, et les quatre
 * bruitages du cadre (`clic`, `claque`, `cloche`, `verdict`) vivent déjà dans
 * celui-là. La sortie des deux bus est donc `bus()`, le nœud que le paquet
 * pilote depuis `localStorage:tombp.volume` — un volume pour les onze jeux et
 * pour le hub.
 *
 * Ce qui disparaît avec lui : les deux curseurs du jeu, et les deux clés
 * `rafalotom.volume.*`. L'équilibre musique / bruitages n'était pas la même
 * question que « est-ce que ça a le droit de faire du bruit ? » ; il reste,
 * mais comme un **mixage**, en dur ci-dessous, et non comme un réglage qu'il
 * faudrait repousser onze fois.
 */

import { bus, deverrouiller as deverrouillerArcade } from '@tombp/arcade';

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

// ─── Le mixage, sous le volume partagé ──────────────────────────────────────

/**
 * L'équilibre des deux bus, en dur, et la seule chose que le jeu décide encore
 * du son : le volume, lui, est celui de la collection.
 *
 * Les valeurs reprennent **exactement** le rapport des deux anciens curseurs à
 * leur position d'usine — bruitages 0,70, musique 0,45, passés par la courbe
 * ci-dessous, soit des gains de 0,586 et 0,302. Le rapport 0,52 est conservé au
 * millième ; ce qui change est qu'un seul curseur les monte et les descend
 * ensemble. La raison d'origine tient toujours : on vient jouer, pas écouter, et
 * une musique qui couvre le tir d'un ennemi hors champ fait perdre.
 */
const MIX_BRUITAGES = 1;
const MIX_MUSIQUE = 0.64;

/**
 * Le rattrapage du plafond du bus partagé.
 *
 * `bus()` sort à `0,32 × volume` : un plafond taillé pour les quatre bips du
 * cadre, pas pour un mixage de jeu entier. Sans rattrapage, Rafalotom à fond
 * serait trois fois plus bas qu'avant. On rend donc au jeu sa pleine échelle
 * — `1 / 0,32` — et le volume partagé reprend la main par-dessus.
 *
 * **La constante 0,32 est privée au paquet** : elle est recopiée ici, donc elle
 * peut dériver. À remplacer par un export du jour où `@tombp/arcade` en
 * publiera un.
 */
const RATTRAPAGE_BUS = 1 / 0.32; // check-reglages: un gain audio, sans rapport avec une distance

/** Un `NaN` qui traverse jusqu'à un `AudioParam` rend la chaîne muette pour de bon. */
function borner(v: number): number {
  return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/**
 * La courbe du curseur. L'oreille entend le volume en puissance, pas en
 * amplitude : un curseur linéaire donne l'impression que tout se joue entre 0 et
 * 20 %. L'exposant 1,5 étale le réglage utile sur toute la course sans écraser
 * le bas comme le ferait un carré.
 *
 * Elle ne sert plus qu'au mixage : le curseur, lui, appartient au paquet, qui
 * applique son volume linéairement.
 */
export function gainDepuisVolume(v: number): number {
  return Math.pow(borner(v), 1.5);
}

// ─── La chaîne ──────────────────────────────────────────────────────────────

function construireChaine(c: AudioContext): void {
  gainVeille = c.createGain();
  gainVeille.gain.value = 1;
  // `bus()` plutôt que `c.destination` : c'est ce nœud-là que le volume partagé
  // pilote. Le repli sur la destination n'arrive que si le paquet n'a pas encore
  // ouvert son contexte — auquel cas on n'a pas de bus, mais on a du son.
  gainVeille.connect(bus() ?? c.destination);

  gainBruitages = c.createGain();
  gainBruitages.gain.value = gainDepuisVolume(MIX_BRUITAGES) * RATTRAPAGE_BUS;
  // Le compresseur est ce qui empêche l'écrêtage quand quatre explosions se
  // superposent. Ses réglages par défaut suffisent ; on n'y touche pas.
  const compresseur = c.createDynamicsCompressor();
  gainBruitages.connect(compresseur);
  compresseur.connect(gainVeille);

  gainMusiqueNoeud = c.createGain();
  gainMusiqueNoeud.gain.value = gainDepuisVolume(MIX_MUSIQUE) * RATTRAPAGE_BUS;
  gainMusiqueNoeud.connect(gainVeille);
}

/**
 * À appeler **de manière synchrone dans le gestionnaire de clic**.
 *
 * Pas de `await` avant le `resume()` : sur iOS Safari, une continuation
 * asynchrone perd le jeton du geste et le déblocage échoue *silencieusement* —
 * un jeu muet sans message, c'est-à-dire un bug que personne ne signale.
 *
 * Le contexte vient du paquet ; ce qu'on construit ici est la chaîne du jeu
 * posée dessus, une seule fois.
 */
export function deverrouiller(): AudioContext | null {
  // Le paquet ouvre le contexte, le reprend s'il dort, **et** réapplique le
  // volume partagé sur son bus. C'est aussi ce qui fait qu'un curseur poussé
  // pendant que la musique joue s'entend tout de suite : `regler()` n'écrit que
  // `localStorage`, ce rappel-ci porte la valeur au graphe.
  const c = deverrouillerArcade();
  if (!c) return null;
  if (ctx !== c) {
    ctx = c;
    construireChaine(c);
    installerVeille();
  }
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
