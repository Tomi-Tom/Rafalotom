/**
 * Les tests du curseur monotone et de la résolution statique.
 *
 * Ils tournent sans monde : le lecteur ne connaît du reste du moteur qu'un port
 * de cinq méthodes (`MondeLecteur`), et c'est précisément ce qui permet de
 * vérifier la partition avant que le bassin d'entités existe.
 */

import { describe, expect, it } from 'vitest';

import type { Decor, Mesure, Naissance, Partition } from './partition.js';
import {
  REGARD,
  avancerPartition,
  creerLecteur,
  resoudreX,
  resoudreY,
  ySolSous,
} from './partition.js';

// ─── Un monde d'essai ───────────────────────────────────────────────────────

/**
 * Le lecteur passe une `Naissance` **réutilisée** : le monde d'essai doit donc
 * en copier le contenu. C'est exactement ce que fait le vrai consommateur, qui
 * écrit les champs dans ses colonnes au lieu de garder la référence.
 */
interface Trace {
  readonly e: string;
  readonly xPx: number;
  readonly yPx: number;
  readonly face: number;
  readonly variante: number;
  readonly postePx: number;
  readonly maitre: boolean;
  readonly mesure: number;
  readonly vague: number;
  readonly image: number;
}

class MondeEssai {
  readonly nes: Trace[] = [];
  readonly vivants = new Set<number>(); // check-purete: suivi d'entités dans un test, hors simulation
  readonly verrouillages: number[] = [];
  readonly liberations: number[] = [];
  readonly reprises: number[] = [];
  image = 0;
  private prochainId = 0;

  naitre(n: Naissance): number {
    const id = this.prochainId++;
    this.nes.push({
      e: n.e,
      xPx: n.xPx,
      yPx: n.yPx,
      face: n.face,
      variante: n.variante,
      postePx: n.postePx,
      maitre: n.maitre,
      mesure: n.mesure,
      vague: n.vague,
      image: this.image,
    });
    this.vivants.add(id);
    return id;
  }

  vivantsDeLaVague(mesure: number, vague: number): number {
    let n = 0;
    for (const id of this.vivants) {
      const t = this.nes[id]!;
      if (t.mesure === mesure && t.vague === vague) n += 1;
    }
    return n;
  }

  estVivant(id: number): boolean {
    return this.vivants.has(id);
  }

  verrouillerCamera(camXPx: number): void {
    this.verrouillages.push(camXPx);
  }

  libererCamera(dureeImages: number): void {
    this.liberations.push(dureeImages);
  }

  poserReprise(camXPx: number): void {
    this.reprises.push(camXPx);
  }

  /** Tue le n-ième ennemi né. Sert à vider une vague. */
  tuer(id: number): void {
    this.vivants.delete(id);
  }
}

// ─── Un décor d'essai : deux marches et un trou ─────────────────────────────

const DECOR: Decor = {
  id: 'essai',
  largeurPx: 2000,
  hauteurPx: 180,
  sol: [
    [0, 500, 148],
    [500, 548, -1],
    [548, 1200, 148],
    [1200, 2000, 124],
  ],
  blocs: [[900, 100, 48, 48]],
  deco: [],
};

const partitionDe = (mesures: readonly Mesure[]): Partition => ({
  id: 'essai',
  // `titre` et `ordre` sont ce que la carte-menu affiche ; ils n'ont aucun effet
  // sur le lecteur, mais le schéma les exige — un niveau sans place sur la carte
  // est un niveau auquel on ne peut pas jouer.
  titre: 'ESSAI',
  ordre: 1,
  largeurPx: 2000,
  decor: DECOR,
  mesures,
});

/** Fait avancer la caméra d'un pixel par image, comme le vrai jeu. */
function jouer(p: Partition, camDebut: number, camFin: number): MondeEssai {
  const monde = new MondeEssai();
  const l = creerLecteur();
  for (let cam = camDebut; cam <= camFin; cam += 1) {
    monde.image = cam - camDebut;
    avancerPartition(l, p, cam, monde.image, monde);
  }
  return monde;
}

// ─── La résolution statique ─────────────────────────────────────────────────

describe('résolution des positions relatives', () => {
  it('résout "+n" par rapport au bord DROIT de la caméra', () => {
    // 700 + 320 (largeur de vue) + 40
    expect(resoudreX('+40', 700)).toBe(1060);
    expect(resoudreX('+96', 700)).toBe(1116);
  });

  it('résout "-n" par rapport au bord GAUCHE de la caméra', () => {
    expect(resoudreX('-40', 1260)).toBe(1220);
  });

  it('laisse un entier nu intact — c’est un X monde absolu', () => {
    expect(resoudreX(1356, 996)).toBe(1356);
    expect(resoudreX(0, 4000)).toBe(0);
  });

  it('ne dépend que de camX : la résolution est donc statique', () => {
    // Le validateur en dépend : il vérifie le sol hors exécution.
    expect(resoudreX('+30', 1700)).toBe(resoudreX('+30', 1700));
    expect(resoudreX('+30', 4000)).toBe(4350);
  });
});

describe('ySolSous — la recherche dichotomique', () => {
  it('trouve le segment porteur', () => {
    expect(ySolSous(DECOR, 0)).toBe(148);
    expect(ySolSous(DECOR, 499)).toBe(148);
    expect(ySolSous(DECOR, 1200)).toBe(124);
    expect(ySolSous(DECOR, 1999)).toBe(124);
  });

  it('renvoie -1 sur un trou — il ne devine pas', () => {
    expect(ySolSous(DECOR, 500)).toBe(-1);
    expect(ySolSous(DECOR, 547)).toBe(-1);
    expect(ySolSous(DECOR, 548)).toBe(148);
  });

  it('renvoie -1 hors du couloir', () => {
    expect(ySolSous(DECOR, -1)).toBe(-1);
    expect(ySolSous(DECOR, 2000)).toBe(-1);
  });

  it('résout y="sol" par le segment, et un y numérique tel quel', () => {
    expect(resoudreY('sol', 100, DECOR)).toBe(148);
    expect(resoudreY(undefined, 100, DECOR)).toBe(148);
    expect(resoudreY(100, 924, DECOR)).toBe(100);
  });
});

// ─── Le curseur ─────────────────────────────────────────────────────────────

describe('curseur monotone', () => {
  const p = partitionDe([
    { camX: 100, entrees: [{ e: 'fantassin', x: '+40' }] },
    { camX: 200, entrees: [{ e: 'fantassin', x: '+40' }] },
    { camX: 300, entrees: [{ e: 'fantassin', x: '-40' }] },
  ]);

  it('déclenche chaque mesure exactement une fois', () => {
    const monde = jouer(p, 0, 600);
    expect(monde.nes.length).toBe(3);
    expect(monde.nes.map((t) => t.xPx)).toEqual([460, 560, 260]);
  });

  it('consomme toutes les mesures en retard sur la même image', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, p, 400, 0, monde);
    expect(monde.nes.length).toBe(3);
    expect(monde.nes.every((t) => t.image === 0)).toBe(true);
    // …et dans l'ordre du tableau, jamais dans un autre.
    expect(monde.nes.map((t) => t.mesure)).toEqual([0, 1, 2]);
    expect(l.curseur).toBe(3);
  });

  it('ne recule jamais, même si la caméra recule', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, p, 400, 0, monde);
    avancerPartition(l, p, 0, 1, monde);
    avancerPartition(l, p, 400, 2, monde);
    expect(monde.nes.length).toBe(3);
    expect(l.curseur).toBe(3);
  });

  it('résout la position au camX de la mesure, pas à celui de la caméra', () => {
    // La caméra est déjà à 400 quand la mesure de camX 100 se déclenche :
    // l'ennemi naît quand même à 100 + 320 + 40, comme le validateur l'a calculé.
    const monde = new MondeEssai();
    avancerPartition(creerLecteur(), p, 400, 0, monde);
    expect(monde.nes[0]!.xPx).toBe(460);
  });

  it('pose les reprises et ne crée rien pour elles', () => {
    const monde = jouer(partitionDe([{ camX: 100, reprise: true }]), 0, 200);
    expect(monde.reprises).toEqual([100]);
    expect(monde.nes.length).toBe(0);
  });
});

describe('les valeurs par défaut d’une apparition', () => {
  it('plaque au sol, regarde vers le joueur, variante 0, poste = X de naissance', () => {
    const monde = jouer(partitionDe([{ camX: 0, entrees: [{ e: 'fantassin', x: 100 }] }]), 0, 1);
    const t = monde.nes[0]!;
    expect(t.yPx).toBe(148);
    expect(t.face).toBe(REGARD.versJoueur);
    expect(t.variante).toBe(0);
    expect(t.postePx).toBe(100);
    expect(t.maitre).toBe(false);
    expect(t.vague).toBe(-1);
  });

  it('honore face, variante et poste quand ils sont écrits', () => {
    const monde = jouer(
      partitionDe([
        { camX: 0, entrees: [{ e: 'guetteur', x: 924, y: 100, face: 'gauche', variante: 3, poste: 120 }] },
      ]),
      0,
      1,
    );
    const t = monde.nes[0]!;
    expect(t.face).toBe(REGARD.gauche);
    expect(t.variante).toBe(3);
    expect(t.postePx).toBe(120);
    expect(t.yPx).toBe(100);
  });
});

describe('la file des délais', () => {
  const p = partitionDe([
    {
      camX: 100,
      entrees: [
        { e: 'fantassin', x: '+40' },
        { e: 'fantassin', x: '+96', delai: 40 },
      ],
    },
  ]);

  it('fait naître l’entrée différée exactement N images plus tard', () => {
    const monde = jouer(p, 0, 300);
    expect(monde.nes.length).toBe(2);
    expect(monde.nes[0]!.image).toBe(100); // camX 100 atteint à l'image 100
    expect(monde.nes[1]!.image).toBe(140);
  });

  it('empile dans l’ordre du tableau et dépile dans le même ordre', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    const q = partitionDe([
      {
        camX: 0,
        entrees: [
          { e: 'fantassin', x: 100, delai: 10 },
          { e: 'fantassin', x: 200, delai: 10 },
        ],
      },
    ]);
    for (let i = 0; i <= 20; i += 1) {
      monde.image = i;
      avancerPartition(l, q, 0, i, monde);
    }
    expect(monde.nes.map((t) => t.xPx)).toEqual([100, 200]);
    expect(monde.nes.map((t) => t.image)).toEqual([10, 10]);
  });
});

// ─── Les verrous ────────────────────────────────────────────────────────────

const VERROU = partitionDe([
  {
    camX: 100,
    verrou: {
      camera: 100,
      vagues: [
        {
          entrees: [
            { e: 'fantassin', x: '+30' },
            { e: 'fantassin', x: '-30', face: 'droite' },
          ],
        },
        { grace: 45, entrees: [{ e: 'guetteur', x: 924, y: 100, maitre: true }] },
      ],
    },
  },
]);

describe('le verrou et ses vagues', () => {
  it('fige la caméra et lance la première vague dans la même image', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, VERROU, 100, 0, monde);
    expect(monde.verrouillages).toEqual([100]);
    expect(monde.nes.length).toBe(2);
    expect(l.verrouActif).toBe(0);
    expect(l.vagueCourante).toBe(0);
  });

  it('respecte la grâce : 45 images sans aucune création', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, VERROU, 100, 0, monde);
    monde.tuer(0);
    monde.tuer(1);
    for (let i = 1; i <= 50; i += 1) {
      monde.image = i;
      avancerPartition(l, VERROU, 100, i, monde);
      if (i <= 45) expect(monde.nes.length).toBe(2);
    }
    expect(monde.nes.length).toBe(3);
    expect(monde.nes[2]!.e).toBe('guetteur');
    expect(monde.nes[2]!.vague).toBe(1);
  });

  it('libère la caméra à la mort du maître, sans attendre le reste', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, VERROU, 100, 0, monde);
    monde.tuer(0);
    monde.tuer(1);
    for (let i = 1; i <= 60; i += 1) avancerPartition(l, VERROU, 100, i, monde);
    expect(l.idMaitre).toBeGreaterThanOrEqual(0);
    // Un fantassin ressuscité pour l'occasion : il ne doit pas retenir le verrou.
    monde.vivants.add(0);
    monde.tuer(2); // le maître
    avancerPartition(l, VERROU, 100, 61, monde);
    expect(monde.liberations).toEqual([30]);
    expect(l.verrouActif).toBe(-1);
    expect(monde.estVivant(0)).toBe(true);
  });

  it('libère aussi quand la dernière vague est vidée', () => {
    const monde = new MondeEssai();
    const l = creerLecteur();
    for (let i = 0; i <= 60; i += 1) {
      monde.image = i;
      avancerPartition(l, VERROU, 100, i, monde);
      if (i === 0) {
        monde.tuer(0);
        monde.tuer(1);
      }
    }
    expect(monde.nes.length).toBe(3);
    monde.tuer(2);
    avancerPartition(l, VERROU, 100, 61, monde);
    expect(l.verrouActif).toBe(-1);
    expect(monde.liberations.length).toBe(1);
  });

  it('un ennemi purgé par la gauche décompte de la vague', () => {
    // La purge appartient au monde ; le lecteur ne compte que ce qu'on lui dit.
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, VERROU, 100, 0, monde);
    monde.tuer(1); // sorti par le bord gauche, donc détruit
    avancerPartition(l, VERROU, 100, 1, monde);
    expect(monde.nes.length).toBe(2); // il en reste un : pas de vague 2
    monde.tuer(0);
    for (let i = 2; i <= 50; i += 1) avancerPartition(l, VERROU, 100, i, monde);
    expect(monde.nes.length).toBe(3);
  });

  it('honore la durée de réouverture écrite', () => {
    const p = partitionDe([
      {
        camX: 100,
        verrou: {
          camera: 100,
          reouverture: 12,
          vagues: [{ entrees: [{ e: 'fantassin', x: '+30', maitre: true }] }],
        },
      },
    ]);
    const monde = new MondeEssai();
    const l = creerLecteur();
    avancerPartition(l, p, 100, 0, monde);
    monde.tuer(0);
    avancerPartition(l, p, 100, 1, monde);
    expect(monde.liberations).toEqual([12]);
  });
});

describe('déterminisme', () => {
  it('deux exécutions identiques donnent les mêmes naissances, dans le même ordre', () => {
    const a = jouer(VERROU, 0, 200);
    const b = jouer(VERROU, 0, 200);
    expect(a.nes).toEqual(b.nes);
  });

  it('le curseur ne dépend que de camX, pas du nombre d’images écoulées', () => {
    const lent = jouer(partitionDe([{ camX: 300, entrees: [{ e: 'fantassin', x: 10 }] }]), 0, 400);
    expect(lent.nes.length).toBe(1);
    expect(lent.nes[0]!.xPx).toBe(10);
  });
});
