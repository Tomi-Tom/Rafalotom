/**
 * Ce que le socle de la collection ne double pas, et dont Rafalotom a besoin.
 *
 * `configVitestRendu()` de `@tombp/arcade` pose une doublure d'`AudioContext`
 * taillée pour les quatre bips du cadre : oscillateur, gain, filtre, tampon,
 * analyseur. La chaîne du jeu en demande deux de plus — un compresseur, qui
 * retient l'écrêtage quand quatre explosions se superposent, et un panoramique
 * stéréo, qui place chaque son dans le couloir. Sans eux, le premier montage
 * d'`App` tombe sur `c.createDynamicsCompressor is not a function`, une erreur
 * qui ne parle pas du défaut qu'on teste.
 *
 * Ce fichier passe **après** celui du paquet (`configVitestRendu` place le sien
 * en tête), donc la classe doublée existe déjà : on ne la remplace pas, on lui
 * ajoute les deux fabriques qui manquent. À supprimer le jour où le paquet les
 * portera lui-même.
 */

/** Un `AudioParam` de façade : il retient sa valeur et avale la planification. */
function parametre(valeur = 0): AudioParam {
  const p = {
    value: valeur,
    setValueAtTime: () => p,
    linearRampToValueAtTime: () => p,
    exponentialRampToValueAtTime: () => p,
    setTargetAtTime: () => p,
    cancelScheduledValues: () => p,
  };
  return p as unknown as AudioParam;
}

type FabriqueGain = () => GainNode;

const proto = (globalThis.AudioContext as unknown as { prototype: Record<string, unknown> })
  ?.prototype;

if (proto !== undefined) {
  if (proto['createDynamicsCompressor'] === undefined) {
    proto['createDynamicsCompressor'] = function (this: { createGain: FabriqueGain }) {
      return this.createGain() as unknown as DynamicsCompressorNode;
    };
  }

  if (proto['createStereoPanner'] === undefined) {
    proto['createStereoPanner'] = function (this: { createGain: FabriqueGain }) {
      const noeud = this.createGain() as unknown as { pan: AudioParam };
      noeud.pan = parametre(0);
      return noeud as unknown as StereoPannerNode;
    };
  }
}
