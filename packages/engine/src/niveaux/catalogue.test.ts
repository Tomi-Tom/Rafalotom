/**
 * Ce qui garde les trois couloirs **ensemble**.
 *
 * `couloir.test.ts` garde le premier niveau contre ses propres retouches. Ce
 * fichier-ci garde autre chose, et c'est la seule chose qui empêche une carte à
 * six nœuds de n'être qu'un couloir répété : **deux niveaux quelconques
 * diffèrent sur au moins trois axes mesurables**.
 *
 * C'est la protection contre le défaut classique du contenu écrit par une seule
 * personne pressée — le troisième niveau qui est le premier, en plus long. Les
 * six axes sont tous mesurables sur les fichiers, donc tous testables sans
 * lancer le jeu ; cinq d'entre eux ne coûtent rien d'autre que de l'attention.
 */

import { describe, expect, it } from 'vitest';

import type { Apparition, Partition } from '../partition.js';
import { LARGEUR_ECRAN } from '../reglages.js';
import { validerPartition } from '../valideur.js';
import { CATALOGUE_NIVEAUX, NB_NIVEAUX, NIVEAUX_OUVERTS_DEMBLEE } from './catalogue.js';
import brut1 from './couloir.json';
import brut2 from './couloir-02.json';
import brut3 from './couloir-03.json';

/** `resolveJsonModule` élargit `"+40"` en `string` : l'assertion est inévitable. */
const NIVEAUX: readonly Partition[] = [
  brut1 as unknown as Partition,
  brut2 as unknown as Partition,
  brut3 as unknown as Partition,
];

/**
 * Le modèle de durée, calibré sur le couloir mesuré : 5 440 px, 9 ennemis de
 * verrou, 101 s. `181/256 = 0,707` contre `60/85 = 0,706` — 0,15 % d'écart.
 */
const PAR_PX_Q8 = 181;
const PAR_ENNEMI_VERROU = 270;

function entrees(p: Partition): readonly Apparition[] {
  const out: Apparition[] = [];
  for (const m of p.mesures) {
    for (const a of m.entrees ?? []) out.push(a);
    for (const v of m.verrou?.vagues ?? []) for (const a of v.entrees) out.push(a);
  }
  return out;
}

function enVerrou(p: Partition): number {
  let n = 0;
  for (const m of p.mesures) {
    for (const v of m.verrou?.vagues ?? []) n += v.entrees.length;
  }
  return n;
}

/** A1 — l'amplitude du sol, trous exclus. */
function relief(p: Partition): number {
  let bas = Number.POSITIVE_INFINITY;
  let haut = Number.NEGATIVE_INFINITY;
  for (const s of p.decor.sol) {
    if (s[2] === -1) continue;
    if (s[2] < bas) bas = s[2];
    if (s[2] > haut) haut = s[2];
  }
  return haut - bas;
}

/** A2 — le nombre de trous. */
const trous = (p: Partition): number => p.decor.sol.filter((s) => s[2] === -1).length;

/** A3 — la part de guetteurs, en millièmes : le test reste entier. */
function melange(p: Partition): number {
  const tous = entrees(p);
  return Math.round((tous.filter((a) => a.e === 'guetteur').length * 1000) / tous.length);
}

/** A4 — l'ensemble des variantes employées, en masque de quatre bits. */
function variantes(p: Partition): number {
  let masque = 0;
  for (const a of entrees(p)) masque |= 1 << (a.variante ?? 0);
  return masque;
}

/** A5 — la part du temps passée en verrou, en millièmes. */
function tempo(p: Partition): number {
  const marche = ((p.largeurPx - LARGEUR_ECRAN) * PAR_PX_Q8) >> 8;
  const verrou = PAR_ENNEMI_VERROU * enVerrou(p);
  return Math.round((verrou * 1000) / (marche + verrou));
}

/** La durée de référence du niveau, en images. */
const parImages = (p: Partition): number =>
  (((p.largeurPx - LARGEUR_ECRAN) * PAR_PX_Q8) >> 8) + PAR_ENNEMI_VERROU * enVerrou(p);

describe('le catalogue', () => {
  it('annonce six niveaux, et ouvre les trois premiers d’emblee', () => {
    expect(CATALOGUE_NIVEAUX.length).toBe(NB_NIVEAUX);
    expect(NB_NIVEAUX).toBe(6);
    expect(NIVEAUX_OUVERTS_DEMBLEE).toBe(3);
    expect(CATALOGUE_NIVEAUX.filter((f) => f.jouable).length).toBe(NIVEAUX_OUVERTS_DEMBLEE);
  });

  it('numerote de 1 a 6, sans trou ni doublon', () => {
    expect(CATALOGUE_NIVEAUX.map((f) => f.ordre)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('garde des titres que la police sait dessiner et que le noeud peut porter', () => {
    for (const f of CATALOGUE_NIVEAUX) {
      expect(f.titre.length, f.titre).toBeLessThanOrEqual(11);
      expect(f.titre, f.titre).toMatch(/^[A-Z ]+$/);
    }
  });

  it('ne declare jouable que ce dont la partition existe', () => {
    // Trois partitions importées, trois fiches jouables : si l'une des deux
    // listes bouge sans l'autre, la carte promet un niveau qui n'arrivera pas.
    expect(NIVEAUX.length).toBe(NIVEAUX_OUVERTS_DEMBLEE);
    for (let i = 0; i < NIVEAUX.length; i += 1) {
      expect(NIVEAUX[i]!.ordre).toBe(CATALOGUE_NIVEAUX[i]!.ordre);
      expect(NIVEAUX[i]!.titre).toBe(CATALOGUE_NIVEAUX[i]!.titre);
    }
  });
});

describe('les trois couloirs, un par un', () => {
  for (const p of NIVEAUX) {
    it(`${p.id} passe le validateur sans une seule erreur`, () => {
      expect(validerPartition(p, p.decor)).toEqual([]);
    });

    it(`${p.id} a une respiration, une fin, et au moins un verrou`, () => {
      expect(p.mesures.filter((m) => m.reprise === true).length).toBeGreaterThanOrEqual(1);
      expect(p.mesures.filter((m) => m.fin === true).length).toBe(1);
      expect(p.mesures.filter((m) => m.verrou !== undefined).length).toBeGreaterThanOrEqual(1);
    });

    it(`${p.id} pose sa respiration au milieu, pas au bout`, () => {
      const reprise = p.mesures.find((m) => m.reprise === true)!;
      expect(reprise.camX).toBeGreaterThan(p.largeurPx * 0.3);
      expect(reprise.camX).toBeLessThan(p.largeurPx * 0.7);
    });

    it(`${p.id} tient sous 8 Ko`, () => {
      expect(JSON.stringify(p).length).toBeLessThan(8 * 1024);
    });
  }

  it('garde les trois durees dans un mouchoir de poche', () => {
    // Des scores comparables d'un niveau à l'autre supposent des durées
    // comparables : la difficulté vient de la densité, jamais de la longueur.
    const durees = NIVEAUX.map(parImages);
    const ecart = Math.max(...durees) - Math.min(...durees);
    expect(ecart, `durees ${durees.join(', ')}`).toBeLessThan(1200);
  });
});

describe('les six axes — deux niveaux quelconques different sur au moins trois', () => {
  /** Les écarts minimaux pour qu'un axe « diffère », tels que spécifiés. */
  const ECART_RELIEF = 24;
  const ECART_TROUS = 2;
  const ECART_MELANGE = 100; // millièmes
  const ECART_TEMPO = 50; // millièmes

  function axesDifferents(a: Partition, b: Partition): string[] {
    const out: string[] = [];
    if (Math.abs(relief(a) - relief(b)) >= ECART_RELIEF) out.push('A1 relief');
    if (Math.abs(trous(a) - trous(b)) >= ECART_TROUS) out.push('A2 trous');
    if (Math.abs(melange(a) - melange(b)) >= ECART_MELANGE) out.push('A3 melange');
    if (variantes(a) !== variantes(b)) out.push('A4 variantes');
    if (Math.abs(tempo(a) - tempo(b)) >= ECART_TEMPO) out.push('A5 tempo');
    return out;
  }

  it('sur les trois paires', () => {
    for (let i = 0; i < NIVEAUX.length; i += 1) {
      for (let j = i + 1; j < NIVEAUX.length; j += 1) {
        const a = NIVEAUX[i]!;
        const b = NIVEAUX[j]!;
        const axes = axesDifferents(a, b);
        expect(axes.length, `${a.id} / ${b.id} : ${axes.join(', ') || 'aucun axe'}`)
          .toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('donne a chaque couloir un fond qui lui est propre (axe A6)', () => {
    const graines = NIVEAUX.map((p) => p.fond?.graine ?? -1);
    expect(new Set(graines).size).toBe(NIVEAUX.length); // check-purete: controle d'unicite dans un test, hors simulation
  });
});
