/**
 * Les tests du raccord partition → bassin.
 *
 * Ils tournent sur **le couloir réel**, pas sur une partition d'essai : le
 * curseur, les délais et les vagues sont déjà vérifiés par `partition.test.ts`
 * sur des cas construits ; ce qui reste à prouver ici, c'est que les vingt-deux
 * entrées du niveau livré deviennent bien vingt-deux entités, que la caméra se
 * fige et se rouvre aux bons moments, et qu'aucun cadavre ne retient un verrou.
 */

import { describe, expect, it } from 'vitest';

import {
  SANS_REPRISE,
  avancerApparitions,
  creerApparitions,
  ennemiDebout,
  repositionnerApparitions,
  vivantsDeLaVague,
  type Apparitions,
} from './apparition.js';
import { creerCamera } from './camera.js';
import { NB_ENTITES } from './contrat.js';
import {
  DRAPEAU,
  GENRE,
  SCA,
  creerEntite,
  creerMonde,
  indexDe,
  purger,
  type Monde,
} from './entites.js';
import {
  ARCHETYPE,
  DIFFICULTE_PROTOTYPE,
  ETAT_FANTASSIN,
  archetypeDe,
  entrerEtat,
  etatMortDe,
  mesureDe,
  vagueDe,
} from './ennemis.js';
import { fx } from './fixe.js';
import { CATALOGUE, type Partition } from './partition.js';
import { LONGUEUR_COULOIR, SUB } from './reglages.js';
import brut from './niveaux/couloir.json';

const couloir = brut as unknown as Partition;
const D = DIFFICULTE_PROTOTYPE;

function scene(): { m: Monde; a: Apparitions } {
  const m = creerMonde(0x2e7a);
  return { m, a: creerApparitions(m, creerCamera(), D) };
}

const joueur = (m: Monde, xPx: number): number => {
  const i = indexDe(creerEntite(m, GENRE.JOUEUR, fx(xPx), fx(148)));
  m.c.pv[i] = 1;
  return i;
};

const poserCamera = (m: Monde, xPx: number): void => {
  m.s[SCA.cameraX] = xPx << SUB;
};

/**
 * Amène la caméra à `xPx` **sans jouer le couloir qui précède**.
 *
 * Poser la caméra à 1 700 sans rien d'autre ferait consommer les six mesures
 * d'avant dans la même image : le curseur est monotone, il rattrape tout ce
 * qu'il a sauté. C'est exactement le saut de débogage, et c'est ce qui permet
 * d'isoler une mesure dans un test.
 */
const amener = (a: Apparitions, m: Monde, xPx: number): void => {
  repositionnerApparitions(a, couloir, xPx - 1);
  poserCamera(m, xPx);
};

const ennemis = (m: Monde): number[] => {
  const out: number[] = [];
  for (let i = 0; i < NB_ENTITES; i += 1) if (m.c.genre[i] === GENRE.ENNEMI) out.push(i);
  return out;
};

/** Tue et libère tout de suite : le pilote automatique qui vide les vagues. */
const abattre = (m: Monde, i: number): void => {
  m.c.drapeaux[i] = m.c.drapeaux[i]! | DRAPEAU.MORT;
};

describe('le catalogue', () => {
  it('range ses deux noms dans l’ordre des archétypes', () => {
    // Si les deux listes divergeaient, un `guetteur` de la partition naîtrait
    // fantassin, et le validateur ne verrait rien : il ne connaît que les noms.
    expect(CATALOGUE[ARCHETYPE.FANTASSIN]).toBe('fantassin');
    expect(CATALOGUE[ARCHETYPE.GUETTEUR]).toBe('guetteur');
  });
});

describe('le couloir joué en entier', () => {
  it('fait naître les vingt-deux ennemis, seize fantassins et six guetteurs', () => {
    const { m, a } = scene();
    const j = joueur(m, 0);
    let fantassins = 0;
    let guetteurs = 0;
    const nes: number[] = [];

    for (let n = 0; n < 20000; n += 1) {
      // Le pilote : la caméra avance d'un pixel par image tant qu'elle n'est pas
      // verrouillée, et le joueur reste derrière son bord gauche.
      const cam = m.s[SCA.cameraX]! >> SUB;
      if (a.xVerrou === SANS_REPRISE && cam < LONGUEUR_COULOIR - 320) poserCamera(m, cam + 1);
      m.c.x[j] = fx((m.s[SCA.cameraX]! >> SUB) + 160);

      avancerApparitions(a, couloir);

      for (const i of ennemis(m)) {
        const id = i | (m.c.generation[i]! << 8);
        if (!nes.includes(id)) {
          nes.push(id);
          if (archetypeDe(m, i) === ARCHETYPE.FANTASSIN) fantassins += 1;
          else guetteurs += 1;
        }
        // Il tombe à l'image suivante : c'est un joueur parfait, pas un joueur.
        abattre(m, i);
      }
      purger(m);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
      if (a.lecteur.curseur >= couloir.mesures.length && a.xVerrou === SANS_REPRISE) {
        // Encore quelques images pour vider la file des délais.
        if (nes.length === 22) break;
      }
    }

    expect(nes.length).toBe(22);
    expect(fantassins).toBe(16);
    expect(guetteurs).toBe(6);
  });

  it('franchit le point de reprise de la respiration', () => {
    const { m, a } = scene();
    joueur(m, 0);
    expect(a.xReprise).toBe(SANS_REPRISE);
    for (let n = 0; n < 40; n += 1) {
      poserCamera(m, 2600);
      avancerApparitions(a, couloir);
      for (const i of ennemis(m)) abattre(m, i);
      purger(m);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    expect(a.xReprise).toBe(2600);
  });
});

describe('les verrous de caméra', () => {
  it('fige la caméra sur le camX de la mesure porteuse', () => {
    const { m, a } = scene();
    joueur(m, 1700);
    poserCamera(m, 1700);
    avancerApparitions(a, couloir);
    expect(a.camera.verrouille).toBe(1);
    expect(a.camera.verrouX).toBe(1700 << SUB);
    expect(a.xVerrou).toBe(1700);
  });

  it('ne rouvre pas tant que la vague est debout, et rouvre quand elle tombe', () => {
    const { m, a } = scene();
    joueur(m, 1700);
    poserCamera(m, 1700);
    for (let n = 0; n < 4; n += 1) {
      avancerApparitions(a, couloir);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    // Vague 1 : deux fantassins, l'un devant, l'autre par derrière.
    expect(vivantsDeLaVague(m, a.lecteur.verrouActif, 0)).toBe(2);
    expect(a.camera.verrouille).toBe(1);

    for (let n = 0; n < 400 && a.camera.verrouille === 1; n += 1) {
      for (const i of ennemis(m)) abattre(m, i);
      purger(m);
      avancerApparitions(a, couloir);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    expect(a.camera.verrouille).toBe(0);
    expect(a.lecteur.verrouActif).toBe(-1);
    expect(a.xVerrou).toBe(SANS_REPRISE);
  });

  it('libère la rencontre dès que le maître tombe, même s’il reste du monde debout', () => {
    const { m, a } = scene();
    joueur(m, 1700);
    poserCamera(m, 1700);
    // On laisse tourner jusqu'à ce que le maître de la vague 2 soit né.
    for (let n = 0; n < 600 && a.lecteur.idMaitre < 0; n += 1) {
      if (a.lecteur.vagueCourante === 0) for (const i of ennemis(m)) abattre(m, i);
      purger(m);
      avancerApparitions(a, couloir);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    expect(a.lecteur.idMaitre).toBeGreaterThanOrEqual(0);

    // Un compagnon qui reste debout : la mort du maître doit primer sur lui.
    const compagnon = indexDe(
      creerEntite(m, GENRE.ENNEMI, fx(1750), fx(148)),
    );
    m.c.animHorloge[compagnon] = m.c.animHorloge[indexDe(a.lecteur.idMaitre)]!;

    abattre(m, indexDe(a.lecteur.idMaitre));
    purger(m);
    avancerApparitions(a, couloir);
    expect(a.camera.verrouille).toBe(0);
    expect(m.c.genre[compagnon]).toBe(GENRE.ENNEMI);
  });

  it('ne laisse pas un cadavre retenir une vague', () => {
    const { m, a } = scene();
    joueur(m, 1700);
    amener(a, m, 1700);
    avancerApparitions(a, couloir);
    const vivants = ennemis(m);
    expect(vivants.length).toBe(2);

    const id = vivants[0]! | (m.c.generation[vivants[0]!]! << 8);
    expect(ennemiDebout(m, id)).toBe(true);
    // Dix-huit images de chute : elles appartiennent au spectacle, pas au verrou.
    entrerEtat(m, vivants[0]!, etatMortDe(archetypeDe(m, vivants[0]!)), D);
    expect(ennemiDebout(m, id)).toBe(false);
    expect(vivantsDeLaVague(m, a.lecteur.verrouActif, 0)).toBe(1);
  });

  it('rouvre la caméra quand on saute ailleurs dans le couloir', () => {
    const { m, a } = scene();
    joueur(m, 1700);
    poserCamera(m, 1700);
    avancerApparitions(a, couloir);
    expect(a.camera.verrouille).toBe(1);

    repositionnerApparitions(a, couloir, 3000);
    expect(a.camera.verrouille).toBe(0);
    expect(a.xVerrou).toBe(SANS_REPRISE);
    expect(a.lecteur.verrouActif).toBe(-1);
    // Le curseur est passé derrière la mesure 2900, sans avoir rien fait naître.
    expect(couloir.mesures[a.lecteur.curseur - 1]!.camX).toBe(2900);
  });
});

describe('la naissance', () => {
  it('oriente vers le joueur le plus proche quand la partition ne dit rien', () => {
    const { m, a } = scene();
    joueur(m, 0);
    poserCamera(m, 120);
    avancerApparitions(a, couloir);
    // Mesure 120 : un fantassin à `+40`, donc à 480, et le joueur est à sa gauche.
    const i = ennemis(m)[0]!;
    expect(m.c.x[i]! >> SUB).toBe(480);
    expect(m.c.regard[i]).toBe(-1);
  });

  it('respecte un `face` explicite, même contre le joueur', () => {
    const { m, a } = scene();
    joueur(m, 1500);
    amener(a, m, 1260);
    avancerApparitions(a, couloir);
    // Mesure 1260 : « par derrière », `face: droite`, alors que le joueur est
    // devant. C'est ce qui oblige à se retourner, donc c'est non négociable.
    const i = ennemis(m)[0]!;
    expect(m.c.x[i]! >> SUB).toBe(1220);
    expect(m.c.regard[i]).toBe(1);
  });

  it('marque chaque ennemi de sa mesure et de sa vague d’origine', () => {
    const { m, a } = scene();
    joueur(m, 0);
    poserCamera(m, 120);
    avancerApparitions(a, couloir);
    const i = ennemis(m)[0]!;
    expect(mesureDe(m, i)).toBe(0);
    expect(vagueDe(m, i)).toBe(-1);
    expect(vivantsDeLaVague(m, 0, -1)).toBe(1);
  });

  it('perche le guetteur sur le dessus de son bloc, pieds compris', () => {
    const { m, a } = scene();
    joueur(m, 900);
    amener(a, m, 996);
    avancerApparitions(a, couloir);
    const i = ennemis(m)[0]!;
    expect(archetypeDe(m, i)).toBe(ARCHETYPE.GUETTEUR);
    expect(m.c.x[i]! >> SUB).toBe(1356);
    // Le dessus du bloc, aligné sur la tuile depuis que le couloir l'est.
    expect(m.c.y[i]! >> SUB).toBe(112);
  });

  it('ne fabrique rien quand le bassin est plein, et ne lève pas', () => {
    const { m, a } = scene();
    joueur(m, 0);
    for (let k = 0; k < NB_ENTITES; k += 1) creerEntite(m, GENRE.DEBRIS, 0, 0);
    poserCamera(m, 120);
    expect(() => avancerApparitions(a, couloir)).not.toThrow();
    expect(ennemis(m).length).toBe(0);
  });
});

describe('le poste', () => {
  it('survit à l’empaquetage, et suffit au fantassin pour rejoindre sa place', () => {
    const { m, a } = scene();
    joueur(m, 0);
    poserCamera(m, 120);
    avancerApparitions(a, couloir);
    const i = ennemis(m)[0]!;
    expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.ENTREE);
    // Sans `poste` explicite, le poste est le X de naissance : il est déjà
    // arrivé, et sa première pensée l'enverra donc en marche.
    expect(m.c.x[i]! >> SUB).toBe(480);
  });
});
