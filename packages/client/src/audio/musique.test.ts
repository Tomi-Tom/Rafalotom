/**
 * Le choix de format est la seule partie de la musique qui se teste hors
 * navigateur — et c'est aussi celle qui casse en silence : un Safari qui ne sait
 * pas lire l'Ogg ne lève rien, il joue simplement du néant.
 */

import { describe, expect, it } from 'vitest';

import { LONGUEUR_BOUCLE, SOURCES, choisirSource, ordreDEssai } from './musique';

describe('le choix de source', () => {
  it('prend l’Opus quand le navigateur le sait', () => {
    expect(choisirSource((m) => (m.includes('opus') ? 'probably' : '')).url).toBe(SOURCES[0]!.url);
  });

  it('se rabat sur l’AAC pour les vieux Safari', () => {
    expect(choisirSource((m) => (m.includes('mp4') ? 'maybe' : '')).url).toBe(SOURCES[1]!.url);
  });

  it('tente quand même le dernier format quand le navigateur ne promet rien', () => {
    // `canPlayType` est notoirement pessimiste : mieux vaut un téléchargement
    // qui échouera au décodage que pas de musique du tout.
    expect(choisirSource(() => '').url).toBe(SOURCES[SOURCES.length - 1]!.url);
  });

  it('garde tous les formats en repli, sans doublon', () => {
    const ordre = ordreDEssai((m) => (m.includes('mp4') ? 'probably' : ''));
    expect(ordre).toHaveLength(SOURCES.length);
    expect(new Set(ordre.map((s) => s.url)).size).toBe(SOURCES.length);
    expect(ordre[0]!.url).toBe(SOURCES[1]!.url);
  });
});

describe('la boucle', () => {
  it('vaut les trente-deux mesures mesurées sur le PCM d’origine', () => {
    // 128 temps à 164 bpm. On ne se fie pas à `buffer.duration` : Opus comme AAC
    // ajoutent un bourrage de fin, et boucler dessus ferait un trou audible.
    expect(LONGUEUR_BOUCLE).toBeCloseTo(46.83, 5);
    expect(LONGUEUR_BOUCLE).toBeCloseTo((128 * 60) / 164, 2);
  });
});
