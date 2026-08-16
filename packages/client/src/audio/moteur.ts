/**
 * Le moteur audio : contexte, chaîne maître, interprète de couches.
 *
 * Tout le son du jeu est synthétisé à la volée par Web Audio — **zéro fichier**,
 * zéro octet de réseau, zéro `decodeAudioData`. Les sons eux-mêmes sont des
 * données, dans `bruitages.ts` ; ce fichier ne sait que les jouer.
 *
 * Repris de `Wolfenstom3D/src/engine/audio/engine.ts`, à trois différences près :
 * le contexte est créé **paresseusement dans le geste utilisateur** (Wolfenstom
 * le crée à l'import, ce qui échoue silencieusement sur iOS), un panoramique
 * stéréo est inséré avant le gain maître, et un plafond de voix protège le
 * mixage.
 */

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
let gainMaitre: GainNode | null = null;
let voix = 0;

/**
 * Vingt-quatre couches en vol. Ce n'est pas une question de processeur — un
 * déclenchement coûte une médiane de 0,0 ms — mais de mixage : au-delà, le
 * compresseur écrase tout et on n'entend plus rien de distinct.
 */
const VOIX_MAX = 24; // check-reglages: un nombre de voix Web Audio, sans rapport avec la hauteur du personnage

/**
 * À appeler **de manière synchrone dans le gestionnaire de clic**.
 *
 * Pas de `await` avant le `resume()` : sur iOS Safari, une continuation
 * asynchrone perd le jeton du geste et le déblocage échoue *silencieusement* —
 * un jeu muet sans message, c'est-à-dire un bug que personne ne signale.
 */
export function deverrouiller(): void {
  if (!ctx) {
    ctx = new AudioContext({ latencyHint: 'interactive' });
    gainMaitre = ctx.createGain();
    gainMaitre.gain.value = 0.7;
    // Le compresseur est ce qui empêche l'écrêtage quand quatre explosions se
    // superposent. Ses réglages par défaut suffisent ; on n'y touche pas.
    const compresseur = ctx.createDynamicsCompressor();
    gainMaitre.connect(compresseur);
    compresseur.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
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
  const maitre = gainMaitre;
  if (!c || !maitre || c.state !== 'running') return;

  const panoramique = c.createStereoPanner();
  panoramique.pan.value = pan;
  panoramique.connect(maitre);

  const quand = c.currentTime;
  for (const couche of spec.couches) jouerCouche(c, panoramique, couche, quand);

  // Le panoramique se libère après la plus longue couche. On le fait à la main
  // parce qu'il n'a pas d'`onended` à lui.
  let fin = 0;
  for (const couche of spec.couches) fin = Math.max(fin, (couche.delai ?? 0) + couche.duree);
  window.setTimeout(() => panoramique.disconnect(), (fin + 0.2) * 1000);
}
