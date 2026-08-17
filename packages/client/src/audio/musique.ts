/**
 * La musique du couloir : une vraie piste, chargée paresseusement et bouclée
 * sans couture.
 *
 * ── La piste ────────────────────────────────────────────────────────────────
 * « Mars », extrait de **NES Shooter Music (5 tracks, 3 jingles)** de
 * **SketchyLogic** (OpenGameArt), **CC0 1.0 — domaine public**, donc aucun
 * crédit obligatoire et aucun risque juridique.
 *   Page    : https://opengameart.org/content/nes-shooter-music-5-tracks-3-jingles
 *   Licence : « CC0 » telle que citée sur la page, vers
 *             http://creativecommons.org/publicdomain/zero/1.0/
 *
 * Elle a été composée pour un *shoot'em up* NES abandonné : c'est exactement le
 * registre qu'on cherchait — 164 battements par minute, une basse qui ne
 * s'arrête jamais, et une écriture NES qui laisse le haut du spectre libre pour
 * les six bruitages synthétisés, qui vivent précisément là.
 *
 * ── La boucle ───────────────────────────────────────────────────────────────
 * Le rendu d'origine fait **2 065 203 échantillons à 44,1 kHz**, soit 46,83 s,
 * soit 128 temps à 164 bpm — trente-deux mesures pleines. Le fichier *est* la
 * boucle : rien n'a été coupé, il n'y avait rien à couper. Les quatre-vingts
 * millisecondes de silence en tête sont un silence écrit, pas un défaut de
 * rendu ; c'est une double croche de repos, et elle tombe juste.
 *
 * ── Le format ───────────────────────────────────────────────────────────────
 * Opus 56 kbit/s mono (356 Ko) en premier, AAC 80 kbit/s mono (477 Ko) en repli.
 * Le repli n'existe que pour les Safari antérieurs à 17.5, qui ne savent pas
 * lire l'Opus dans un conteneur Ogg. La source est mono : l'encoder en stéréo
 * doublerait le poids pour dupliquer un canal.
 *
 * ── Le poids, et pourquoi il ne coûte rien au démarrage ─────────────────────
 * Ce module n'est **jamais importé statiquement**. `App.tsx` fait un
 * `import('./audio/musique')` après le premier geste de l'utilisateur, et
 * seulement si le volume de musique n'est pas à zéro. Le premier écran ne voit
 * donc passer ni ce fichier ni ses trois cents kilo-octets, et `check:poids`
 * mesure exactement ça : la fermeture des imports **statiques**.
 */

import { busMusique, contexte, deverrouiller } from './moteur';

/**
 * La longueur exacte de la boucle, en secondes.
 *
 * On ne se fie **pas** à `buffer.duration` : Opus comme AAC ajoutent un bourrage
 * de quelques millisecondes en fin de fichier, et boucler dessus ferait un trou
 * audible à chaque tour — un trou de 46,83 s de période, c'est-à-dire assez rare
 * pour qu'on cherche le défaut ailleurs pendant une heure. On impose donc
 * `loopEnd` à la valeur mesurée sur le PCM d'origine.
 */
export const LONGUEUR_BOUCLE = 2_065_203 / 44_100;

export interface Source {
  readonly url: string;
  readonly mime: string;
}

/** Par ordre de préférence : le meilleur format d'abord, le plus compatible ensuite. */
export const SOURCES: readonly Source[] = [
  { url: '/musique/mars.opus', mime: 'audio/ogg; codecs="opus"' },
  { url: '/musique/mars.m4a', mime: 'audio/mp4; codecs="mp4a.40.2"' },
];

/**
 * Choisit la source à télécharger.
 *
 * Fonction pure — elle reçoit son `canPlayType` — pour rester vérifiable hors
 * navigateur. Le dernier format sert de filet : mieux vaut tenter un
 * téléchargement qui échouera au décodage que ne rien tenter du tout, parce que
 * `canPlayType` est notoirement pessimiste sur certains navigateurs.
 */
export function choisirSource(peutLire: (mime: string) => string): Source {
  for (const s of SOURCES) {
    const verdict = peutLire(s.mime);
    if (verdict === 'probably' || verdict === 'maybe') return s;
  }
  return SOURCES[SOURCES.length - 1]!;
}

/** L'ordre d'essai réel : la source choisie, puis toutes les autres en repli. */
export function ordreDEssai(peutLire: (mime: string) => string): Source[] {
  const premiere = choisirSource(peutLire);
  return [premiere, ...SOURCES.filter((s) => s !== premiere)];
}

// ─── Le chargement ──────────────────────────────────────────────────────────

/**
 * Les octets bruts, gardés à part du tampon décodé.
 *
 * Les deux étapes sont volontairement séparées : le **téléchargement** ne
 * demande pas de contexte audio, le **décodage** si. Les garder distinctes
 * permet de retenter un format sans retélécharger, et de ne jamais ouvrir un
 * contexte avant d'en avoir besoin.
 */
let octets: ArrayBuffer | null = null;
let telechargement: Promise<ArrayBuffer | null> | null = null;
let tampon: AudioBuffer | null = null;

function peutLireParDefaut(mime: string): string {
  if (typeof document === 'undefined') return '';
  try {
    return document.createElement('audio').canPlayType(mime);
  } catch {
    return '';
  }
}

async function telecharger(): Promise<ArrayBuffer | null> {
  for (const s of ordreDEssai(peutLireParDefaut)) {
    try {
      const rep = await fetch(s.url, { cache: 'force-cache' });
      if (!rep.ok) continue;
      const buf = await rep.arrayBuffer();
      if (buf.byteLength > 0) return buf;
    } catch {
      /* réseau coupé, 404 : on tente le format suivant */
    }
  }
  return null;
}

function precharger(): Promise<ArrayBuffer | null> {
  if (octets) return Promise.resolve(octets);
  telechargement ??= telecharger().then((b) => {
    octets = b;
    return b;
  });
  return telechargement;
}

/**
 * `decodeAudioData` **neutralise** le tableau qu'on lui donne : sans la copie,
 * un second essai — repli de format, contexte recréé — trouverait un tampon vide.
 */
async function decoder(c: AudioContext): Promise<AudioBuffer | null> {
  if (tampon) return tampon;
  const brut = await precharger();
  if (!brut) return null;
  try {
    tampon = await c.decodeAudioData(brut.slice(0));
    return tampon;
  } catch {
    return null;
  }
}

// ─── La lecture ─────────────────────────────────────────────────────────────

let source: AudioBufferSourceNode | null = null;
let gainFondu: GainNode | null = null;
let voulu = false;
/** Un seul démarrage en vol : sans ce verrou, deux gestes rapides empilent deux boucles. */
let enRoute = false;

/** Assez long pour ne pas surprendre, assez court pour ne pas traîner. */
const FONDU_ENTREE = 1.2;
const FONDU_SORTIE = 0.35;

export function musiqueEnMarche(): boolean {
  return voulu;
}

/**
 * Démarre la musique. **Appelable depuis un gestionnaire d'événement** : le
 * déverrouillage du contexte est fait avant tout `await`, ce qui est la seule
 * façon de ne pas perdre le jeton du geste sur iOS Safari.
 */
export function demarrer(): void {
  voulu = true;
  const c = deverrouiller();
  if (!c || source || enRoute) return;
  enRoute = true;
  void lancer(c).finally(() => {
    enRoute = false;
  });
}

async function lancer(c: AudioContext): Promise<void> {
  const buf = await decoder(c);
  // Entre le geste et la fin du décodage, le joueur a pu couper le son ou
  // quitter : on ne démarre alors rien du tout.
  if (!buf || !voulu || source) return;

  const bus = busMusique();
  if (!bus) return;

  gainFondu = c.createGain();
  gainFondu.gain.value = 0;
  gainFondu.connect(bus);

  const src = c.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = 0;
  // Garde-fou : si un décodeur rendait un tampon plus court que la boucle
  // mesurée, un `loopEnd` au-delà de la fin ferait boucler sur du silence.
  src.loopEnd = Math.min(LONGUEUR_BOUCLE, buf.duration);
  src.connect(gainFondu);
  src.start();
  source = src;

  const t = c.currentTime;
  gainFondu.gain.setValueAtTime(0, t);
  gainFondu.gain.linearRampToValueAtTime(1, t + FONDU_ENTREE);
}

/**
 * Arrête la musique, en fondu.
 *
 * Le tampon décodé est **conservé** : reprendre est alors instantané, et c'est
 * ce qu'on veut d'un curseur qu'on pousse et qu'on retire. Ce qu'on jette, c'est
 * la source, parce qu'un `AudioBufferSourceNode` ne se rejoue pas.
 */
export function arreter(): void {
  voulu = false;
  const c = contexte();
  const src = source;
  const g = gainFondu;
  source = null;
  gainFondu = null;
  if (!c || !src) return;

  const t = c.currentTime;
  if (g) {
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + FONDU_SORTIE);
  }
  try {
    src.stop(t + FONDU_SORTIE + 0.02);
  } catch {
    /* déjà arrêtée */
  }
  src.onended = () => {
    src.disconnect();
    g?.disconnect();
  };
}
