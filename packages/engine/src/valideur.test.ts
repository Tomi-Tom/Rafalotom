/**
 * Les dix-huit règles, chacune avec le cas qui la déclenche.
 *
 * Un validateur qu'on ne prend jamais en défaut ne prouve rien : il pourrait
 * renvoyer `[]` sur tout. Chaque règle a donc ici une partition fautive qui la
 * réveille, et la partition de référence qui doit rester muette.
 */

import { describe, expect, it } from 'vitest';

import type { Decor, Mesure, Partition } from './partition.js';
import { validerDecor, validerPartition } from './valideur.js';

// ─── Le couple de référence ─────────────────────────────────────────────────

const DECOR: Decor = {
  id: 'essai',
  largeurPx: 1000,
  hauteurPx: 180,
  sol: [
    [0, 400, 148],
    [400, 448, -1],
    [448, 1000, 148],
  ],
  blocs: [[500, 100, 48, 48]],
  deco: [['poteau', 200, 148]],
};

const MESURES_OK: readonly Mesure[] = [
  { camX: 100, note: 'le premier, hors cadre', entrees: [{ e: 'fantassin', x: '+40' }] },
  { camX: 600, note: 'fin', fin: true },
];

const REFERENCE: Partition = {
  id: 'essai',
  titre: 'AVANT POSTE',
  ordre: 1,
  largeurPx: 1000,
  decor: DECOR,
  mesures: MESURES_OK,
};

/** Une partition de référence dont on ne change que les mesures. */
const avec = (mesures: readonly Mesure[]): Partition => ({ ...REFERENCE, mesures });

/** Les codes des règles réveillées, dans l'ordre. */
const regles = (p: Partition, d: Decor = DECOR): string[] =>
  validerPartition(p, d).map((e) => e.regle);

const decorAvec = (bribe: Partial<Decor>): Decor => ({ ...DECOR, ...bribe });

// ─── La référence est muette ────────────────────────────────────────────────

describe('la partition de référence', () => {
  it('ne réveille aucune règle', () => {
    expect(validerPartition(REFERENCE, DECOR)).toEqual([]);
  });

  it('renvoie des erreurs situées : règle, index de mesure, message', () => {
    const erreurs = validerPartition(avec([{ camX: -1, fin: true }]), DECOR);
    expect(erreurs.length).toBeGreaterThan(0);
    for (const e of erreurs) {
      expect(e.regle).toMatch(/^V\d{1,2}$/);
      expect(typeof e.mesure).toBe('number');
      expect(e.message.length).toBeGreaterThan(0);
    }
  });

  it('est pure : deux appels donnent le même résultat, et rien n’est muté', () => {
    const a = validerPartition(REFERENCE, DECOR);
    const b = validerPartition(REFERENCE, DECOR);
    expect(a).toEqual(b);
    expect(REFERENCE.mesures).toBe(MESURES_OK);
  });

  it('ne lève jamais, même sur une partition vide', () => {
    expect(() => validerPartition(avec([]), DECOR)).not.toThrow();
    expect(regles(avec([]))).toContain('V14');
  });
});

// ─── V1 à V5 : la forme ─────────────────────────────────────────────────────

describe('V1 — mesures strictement triées par camX', () => {
  it('refuse un camX qui recule', () => {
    expect(regles(avec([{ camX: 300 }, { camX: 100, fin: true }]))).toContain('V1');
  });

  it('refuse deux camX égaux : le curseur ne saurait pas laquelle est première', () => {
    expect(regles(avec([{ camX: 100 }, { camX: 100, fin: true }]))).toContain('V1');
  });
});

describe('V2 — camX dans [0, largeurPx - 320]', () => {
  it('refuse un camX négatif', () => {
    expect(regles(avec([{ camX: -1, fin: true }]))).toContain('V2');
  });

  it('refuse un camX que la caméra ne peut pas atteindre', () => {
    // 1000 - 320 = 680 : au-delà, la mesure ne se déclencherait jamais.
    expect(regles(avec([{ camX: 681, fin: true }]))).toContain('V2');
    expect(regles(avec([{ camX: 680, fin: true }]))).not.toContain('V2');
  });
});

describe('V3 — archétype du catalogue, variante 0..3', () => {
  it('refuse un archétype inconnu', () => {
    const faux = avec([
      { camX: 100, entrees: [{ e: 'aerien' as unknown as 'fantassin', x: '+40' }] },
      { camX: 600, fin: true },
    ]);
    expect(regles(faux)).toContain('V3');
  });

  it('refuse une variante hors bornes', () => {
    const faux = avec([
      { camX: 100, entrees: [{ e: 'fantassin', x: '+40', variante: 4 as unknown as 0 }] },
      { camX: 600, fin: true },
    ]);
    expect(regles(faux)).toContain('V3');
  });
});

describe('V4 — forme de x', () => {
  it('refuse un décalage trop court : l’ennemi surgirait au bord visible', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+10' }] }, { camX: 600, fin: true }])),
    ).toContain('V4');
  });

  it('refuse un décalage trop long : il naîtrait puis serait purgé', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+241' }] }, { camX: 600, fin: true }])),
    ).toContain('V4');
  });

  it('refuse un X non entier', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: 120.5 }] }, { camX: 600, fin: true }])),
    ).toContain('V4');
  });
});

describe('V5 — X résolu dans le couloir', () => {
  it('refuse une naissance à gauche de l’origine', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '-200' }] }, { camX: 600, fin: true }])),
    ).toContain('V5');
  });

  it('refuse une naissance au-delà du bout du couloir', () => {
    expect(
      regles(avec([{ camX: 680, entrees: [{ e: 'fantassin', x: '+240' }], fin: true }])),
    ).toContain('V5');
  });
});

// ─── V6 à V8 : les pieds ────────────────────────────────────────────────────

describe('V6 — pas de "sol" au-dessus du vide', () => {
  it('refuse un fantassin plaqué au sol au-dessus d’un trou', () => {
    // Le trou est en [400, 448[ ; 420 est absolu et hors cadre à camX 0.
    expect(regles(avec([{ camX: 0, entrees: [{ e: 'fantassin', x: 420 }] }, { camX: 600, fin: true }]))).toContain(
      'V6',
    );
  });
});

describe('V7 — un y numérique exige un bloc sous les pieds', () => {
  it('refuse un perchoir qui n’existe pas', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'guetteur', x: '+40', y: 100 }] }, { camX: 600, fin: true }])),
    ).toContain('V7');
  });

  it('refuse un y qui ne tombe pas sur le dessus du bloc', () => {
    expect(
      regles(avec([{ camX: 0, entrees: [{ e: 'guetteur', x: 520, y: 96 }] }, { camX: 600, fin: true }])),
    ).toContain('V7');
  });

  it('accepte une tolérance de 8 px sur les bords du bloc', () => {
    // Le bloc couvre [500, 548[ ; 548 déborde de 0 px, 556 de 8, 557 de 9.
    expect(regles(avec([{ camX: 0, entrees: [{ e: 'guetteur', x: 556, y: 100 }] }, { camX: 600, fin: true }]))).not.toContain(
      'V7',
    );
    expect(regles(avec([{ camX: 0, entrees: [{ e: 'guetteur', x: 557, y: 100 }] }, { camX: 600, fin: true }]))).toContain(
      'V7',
    );
  });
});

describe('V8 — aucune apparition visible hors d’un bloc', () => {
  it('refuse une naissance dans le cadre sans perchoir', () => {
    // 200 est absolu et tombe dans [100, 420] : le joueur le verrait surgir.
    expect(regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: 200 }] }, { camX: 600, fin: true }]))).toContain(
      'V8',
    );
  });

  it('accepte une naissance dans le cadre SUR un bloc — c’est la seule exception', () => {
    expect(
      regles(avec([{ camX: 300, entrees: [{ e: 'guetteur', x: 520, y: 100 }] }, { camX: 600, fin: true }])),
    ).not.toContain('V8');
  });

  it('accepte une naissance hors cadre au sol', () => {
    expect(regles(REFERENCE)).not.toContain('V8');
  });
});

// ─── V9 à V11 : le temps et les verrous ─────────────────────────────────────

describe('V9 — délai dans [0, 120]', () => {
  it('refuse un délai de plus de deux secondes', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+40', delai: 121 }] }, { camX: 600, fin: true }])),
    ).toContain('V9');
  });

  it('refuse un délai négatif', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+40', delai: -1 }] }, { camX: 600, fin: true }])),
    ).toContain('V9');
  });
});

describe('V10 — poste atteignable depuis le cadre', () => {
  it('refuse un poste hors de portée de la mesure', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+40', poste: 600 }] }, { camX: 600, fin: true }])),
    ).toContain('V10');
  });

  it('accepte un poste juste devant la caméra', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+40', poste: 400 }] }, { camX: 600, fin: true }])),
    ).not.toContain('V10');
  });
});

describe('V11 — la cohérence d’un verrou', () => {
  const verrou = (bribe: Record<string, unknown>): Partition =>
    avec([
      {
        camX: 100,
        verrou: {
          camera: 100,
          vagues: [{ entrees: [{ e: 'fantassin', x: '+40', maitre: true }] }],
          ...bribe,
        } as Mesure['verrou'],
      },
      { camX: 600, fin: true },
    ]);

  it('accepte le verrou minimal', () => {
    expect(regles(verrou({}))).toEqual([]);
  });

  it('refuse une caméra qui ne colle pas au camX porteur', () => {
    expect(regles(verrou({ camera: 120 }))).toContain('V11');
  });

  it('refuse zéro vague et plus de quatre vagues', () => {
    expect(regles(verrou({ vagues: [] }))).toContain('V11');
    const une = { entrees: [{ e: 'fantassin' as const, x: '+40' as const }] };
    expect(
      regles(
        verrou({
          vagues: [une, une, une, une, { entrees: [{ e: 'fantassin', x: '+40', maitre: true }] }],
        }),
      ),
    ).toContain('V11');
  });

  it('refuse une vague vide ou de plus de trois entrées', () => {
    expect(regles(verrou({ vagues: [{ entrees: [] }] }))).toContain('V11');
    expect(
      regles(
        verrou({
          vagues: [
            {
              entrees: [
                { e: 'fantassin', x: '+40', maitre: true },
                { e: 'fantassin', x: '+70' },
                { e: 'fantassin', x: '+100' },
                { e: 'fantassin', x: '+130' },
              ],
            },
          ],
        }),
      ),
    ).toContain('V11');
  });

  it('refuse une grâce hors bornes', () => {
    expect(
      regles(
        verrou({
          vagues: [{ grace: 200, entrees: [{ e: 'fantassin', x: '+40', maitre: true }] }],
        }),
      ),
    ).toContain('V11');
  });

  it('exige exactement un maître — ni zéro, ni deux', () => {
    expect(regles(verrou({ vagues: [{ entrees: [{ e: 'fantassin', x: '+40' }] }] }))).toContain('V11');
    expect(
      regles(
        verrou({
          vagues: [
            {
              entrees: [
                { e: 'fantassin', x: '+40', maitre: true },
                { e: 'fantassin', x: '+70', maitre: true },
              ],
            },
          ],
        }),
      ),
    ).toContain('V11');
  });

  it('refuse un maître hors verrou : rien ne le libérerait', () => {
    expect(
      regles(avec([{ camX: 100, entrees: [{ e: 'fantassin', x: '+40', maitre: true }] }, { camX: 600, fin: true }])),
    ).toContain('V11');
  });

  it('refuse des entrées sur la mesure porteuse : le lecteur les ignorerait', () => {
    expect(
      regles(
        avec([
          {
            camX: 100,
            entrees: [{ e: 'fantassin', x: '+40' }],
            verrou: { camera: 100, vagues: [{ entrees: [{ e: 'fantassin', x: '+70', maitre: true }] }] },
          },
          { camX: 600, fin: true },
        ]),
      ),
    ).toContain('V11');
  });
});

// ─── V12 à V16 : la densité, la structure, les commentaires ─────────────────

describe('V12 — densité en fenêtre glissante de 200 px', () => {
  it('refuse cinq ennemis rapprochés', () => {
    expect(
      regles(
        avec([
          {
            camX: 100,
            entrees: [
              { e: 'fantassin', x: '+40' },
              { e: 'fantassin', x: '+80' },
              { e: 'fantassin', x: '+120' },
            ],
          },
          {
            camX: 250,
            entrees: [
              { e: 'fantassin', x: '+40' },
              { e: 'fantassin', x: '+80' },
            ],
          },
          { camX: 600, fin: true },
        ]),
      ),
    ).toContain('V12');
  });

  it('accepte les mêmes ennemis espacés de 200 px', () => {
    expect(
      regles(
        avec([
          {
            camX: 100,
            entrees: [
              { e: 'fantassin', x: '+40' },
              { e: 'fantassin', x: '+80' },
              { e: 'fantassin', x: '+120' },
            ],
          },
          {
            camX: 300,
            entrees: [
              { e: 'fantassin', x: '+40' },
              { e: 'fantassin', x: '+80' },
            ],
          },
          { camX: 600, fin: true },
        ]),
      ),
    ).not.toContain('V12');
  });

  it('ne compte qu’une vague à la fois dans un verrou — elles sont séquentielles', () => {
    const vague = { entrees: [{ e: 'fantassin' as const, x: '+40' as const }, { e: 'fantassin' as const, x: '+80' as const }] };
    expect(
      regles(
        avec([
          {
            camX: 100,
            verrou: {
              camera: 100,
              vagues: [vague, vague, { entrees: [{ e: 'guetteur', x: 520, y: 100, maitre: true }] }],
            },
          },
          { camX: 600, fin: true },
        ]),
      ),
    ).not.toContain('V12');
  });
});

describe('V13 — jamais plus de deux archétypes à la fois', () => {
  it('refuse un troisième archétype dans une mesure', () => {
    // Le prototype n'en a que deux ; la règle garde la porte pour le jour où
    // un troisième arrive, et elle se teste en forçant le type.
    const faux = avec([
      {
        camX: 100,
        entrees: [
          { e: 'fantassin', x: '+40' },
          { e: 'guetteur', x: 520, y: 100 },
          { e: 'aerien' as unknown as 'fantassin', x: '+80' },
        ],
      },
      { camX: 600, fin: true },
    ]);
    expect(regles(faux)).toContain('V13');
  });
});

describe('V14 — une fin, et c’est la dernière', () => {
  it('refuse une partition sans fin', () => {
    expect(regles(avec([{ camX: 100 }]))).toContain('V14');
  });

  it('refuse deux fins', () => {
    expect(regles(avec([{ camX: 100, fin: true }, { camX: 600, fin: true }]))).toContain('V14');
  });

  it('refuse une fin qui n’est pas la dernière mesure', () => {
    expect(regles(avec([{ camX: 100, fin: true }, { camX: 600 }]))).toContain('V14');
  });
});

describe('V15 — une reprise n’est jamais dans un verrou', () => {
  it('refuse une reprise portée par une mesure de verrou', () => {
    expect(
      regles(
        avec([
          {
            camX: 100,
            reprise: true,
            verrou: { camera: 100, vagues: [{ entrees: [{ e: 'fantassin', x: '+40', maitre: true }] }] },
          },
          { camX: 600, fin: true },
        ]),
      ),
    ).toContain('V15');
  });
});

describe('V16 — la note est un commentaire, pas une prose', () => {
  it('refuse plus de 60 caractères', () => {
    expect(regles(avec([{ camX: 100, note: 'x'.repeat(61) }, { camX: 600, fin: true }]))).toContain('V16');
    expect(regles(avec([{ camX: 100, note: 'x'.repeat(60) }, { camX: 600, fin: true }]))).not.toContain('V16');
  });

  it('refuse tout ce qui n’est pas de l’ASCII imprimable', () => {
    // Les accents sortent : le JSON reste lisible dans n'importe quel outil.
    expect(regles(avec([{ camX: 100, note: 'respiration' }, { camX: 600, fin: true }]))).not.toContain('V16');
    expect(regles(avec([{ camX: 100, note: 'respiração' }, { camX: 600, fin: true }]))).toContain('V16');
    expect(regles(avec([{ camX: 100, note: 'deux\nlignes' }, { camX: 600, fin: true }]))).toContain('V16');
  });
});

// ─── V17 et V18 : le décor ──────────────────────────────────────────────────

describe('V17 — le sol couvre le couloir, en continu', () => {
  it('accepte le décor de référence', () => {
    expect(validerDecor(DECOR)).toEqual([]);
  });

  it('refuse un sol troué dans sa suite de segments', () => {
    const d = decorAvec({
      sol: [
        [0, 400, 148],
        [500, 1000, 148],
      ],
    });
    expect(validerDecor(d).map((e) => e.regle)).toContain('V17');
  });

  it('refuse un sol qui ne part pas de 0 ou ne va pas au bout', () => {
    expect(validerDecor(decorAvec({ sol: [[10, 1000, 148]] })).map((e) => e.regle)).toContain('V17');
    expect(validerDecor(decorAvec({ sol: [[0, 900, 148]] })).map((e) => e.regle)).toContain('V17');
  });

  it('refuse une altitude hors de l’écran', () => {
    expect(validerDecor(decorAvec({ sol: [[0, 1000, 200]] })).map((e) => e.regle)).toContain('V17');
    expect(validerDecor(decorAvec({ sol: [[0, 1000, -1]] })).map((e) => e.regle)).not.toContain('V17');
  });

  it('refuse un segment vide ou renversé', () => {
    const d = decorAvec({
      sol: [
        [0, 400, 148],
        [400, 400, 148],
        [400, 1000, 148],
      ],
    });
    expect(validerDecor(d).map((e) => e.regle)).toContain('V17');
  });
});

describe('V18 — un bloc est un perchoir, pas une plinthe', () => {
  it('refuse un bloc qui chevauche un trou', () => {
    const d = decorAvec({ blocs: [[380, 100, 48, 48]] });
    expect(validerDecor(d).map((e) => e.regle)).toContain('V18');
  });

  it('refuse un bloc trop bas pour qu’on y grimpe', () => {
    // 148 - 136 = 12 px : c'est du décor, pas un perchoir.
    const d = decorAvec({ blocs: [[500, 136, 48, 12]] });
    expect(validerDecor(d).map((e) => e.regle)).toContain('V18');
  });

  it('accepte un bloc de 16 px, la limite exacte', () => {
    // Une tuile : le plus bas perchoir que la grille sache écrire, et le seul
    // qui laisse passer une balle tirée au sol.
    const d = decorAvec({ blocs: [[500, 132, 48, 16]] });
    expect(validerDecor(d).map((e) => e.regle)).not.toContain('V18');
  });

  it('accepte encore un bloc de 24 px', () => {
    const d = decorAvec({ blocs: [[500, 124, 48, 24]] });
    expect(validerDecor(d).map((e) => e.regle)).not.toContain('V18');
  });
});

describe('l’enchaînement des deux validateurs', () => {
  it('validerPartition rapporte aussi les fautes de décor', () => {
    const d = decorAvec({ sol: [[0, 900, 148]] });
    expect(regles(REFERENCE, d)).toContain('V17');
  });
});
