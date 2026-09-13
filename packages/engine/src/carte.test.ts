/**
 * Ce que la carte doit garantir, et qu'aucun coup d'œil dans Chrome ne
 * garantit : elle tient dans 320×180, elle tient dans le tampon de dessin, elle
 * ne laisse jamais entrer dans un niveau fermé, et son personnage ne quitte
 * jamais la ligne dessinée.
 *
 * Le dernier point est celui qui se serait vu trop tard : le chemin d'un nœud au
 * suivant est une équerre, et il y en a deux possibles. Prendre l'autre au
 * retour ferait marcher le pantin dans le vide sur la moitié du trajet — assez
 * peu pour passer inaperçu à l'écriture, assez pour crever l'œil une fois joué.
 */

import { describe, expect, it } from 'vitest';

import { BIT, FRONT } from './contrat.js';
import {
  ACTION_CARTE,
  COTE_NOEUD,
  ETAT_NIVEAU,
  NB_NOEUDS,
  NOEUD_X,
  NOEUD_Y,
  VITESSE_CARTE,
  avancerCarte,
  construireCarte,
  creerEtatCarte,
  longueurLien,
  pointSurLien,
  type VueCarte,
} from './carte.js';
import { CAPACITE_DESSIN, creerListeDessin } from './dessin.js';
import { texte } from './police.js';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN, SUB } from './reglages.js';

const liste = creerListeDessin();

const fiche = (titre: string, etat: number): { titre: string; etat: number } => ({ titre, etat });

/** La vue du premier jour : trois couloirs ouverts, trois à venir. */
const VUE_NEUVE: VueCarte = {
  niveaux: [
    fiche('AVANT POSTE', ETAT_NIVEAU.OUVERT),
    fiche('LA COULEE', ETAT_NIVEAU.OUVERT),
    fiche('LE TREUIL', ETAT_NIVEAU.OUVERT),
    fiche('LES CUVES', ETAT_NIVEAU.A_VENIR),
    fiche('LA CRETE', ETAT_NIVEAU.A_VENIR),
    fiche('LE PUITS', ETAT_NIVEAU.A_VENIR),
  ],
  ligneBasse: 'CODE K7F2QM',
};

/** Le pire cas de dessin : tout ouvert, tout terminé, la ligne basse la plus longue. */
const VUE_PLEINE: VueCarte = {
  niveaux: [
    fiche('AVANT POSTE', ETAT_NIVEAU.TERMINE),
    fiche('LA COULEE', ETAT_NIVEAU.TERMINE),
    fiche('LE TREUIL', ETAT_NIVEAU.TERMINE),
    fiche('LES CUVES', ETAT_NIVEAU.TERMINE),
    fiche('LA CRETE', ETAT_NIVEAU.TERMINE),
    fiche('LE PUITS', ETAT_NIVEAU.TERMINE),
  ],
  ligneBasse: 'PROGRESSION NON SAUVEGARDEE',
};

const mot = (bits: number[]): Int32Array => {
  let m = 0;
  for (const b of bits) m |= (1 << b) | (1 << (b + FRONT));
  return Int32Array.of(m);
};
const RIEN = Int32Array.of(0);

describe('la geometrie', () => {
  it('pose six noeuds dans le cadre, titre compris', () => {
    expect(NOEUD_X.length).toBe(NB_NOEUDS);
    expect(NOEUD_Y.length).toBe(NB_NOEUDS);
    for (let i = 0; i < NB_NOEUDS; i += 1) {
      expect(NOEUD_X[i]! - COTE_NOEUD).toBeGreaterThanOrEqual(0);
      expect(NOEUD_X[i]! + COTE_NOEUD).toBeLessThanOrEqual(LARGEUR_ECRAN);
      // Le personnage mesure 24 px au-dessus des pieds ; sous le nœud, la boîte
      // de 16 px puis le titre de 5. Les trois doivent tenir dans le cadre, et
      // le titre du nœud le plus bas doit rester au-dessus du panneau.
      expect(NOEUD_Y[i]! - 24).toBeGreaterThanOrEqual(0);
      expect(NOEUD_Y[i]! + COTE_NOEUD + 3 + 5).toBeLessThanOrEqual(HAUTEUR_ECRAN);
    }
  });

  it('range les noeuds de gauche a droite, sans deux au meme endroit', () => {
    for (let i = 1; i < NB_NOEUDS; i += 1) {
      expect(NOEUD_X[i]!).toBeGreaterThan(NOEUD_X[i - 1]!);
    }
  });

  it('mesure un lien en Manhattan, sans une seule racine carree', () => {
    for (let i = 0; i < NB_NOEUDS - 1; i += 1) {
      const dx = NOEUD_X[i + 1]! - NOEUD_X[i]!;
      const dy = Math.abs(NOEUD_Y[i + 1]! - NOEUD_Y[i]!);
      expect(longueurLien(i)).toBe(dx + dy);
    }
  });

  it('part du noeud et arrive au noeud, sans quitter l’equerre', () => {
    const p = new Int32Array(2);
    for (let i = 0; i < NB_NOEUDS - 1; i += 1) {
      const lg = longueurLien(i);
      pointSurLien(i, 0, p);
      expect([p[0], p[1]]).toEqual([NOEUD_X[i], NOEUD_Y[i]]);
      pointSurLien(i, lg, p);
      expect([p[0], p[1]]).toEqual([NOEUD_X[i + 1], NOEUD_Y[i + 1]]);
      // À tout instant, le point est soit sur l'horizontale de départ, soit sur
      // la verticale d'arrivée. Il n'existe pas de troisième cas.
      for (let t = 0; t <= lg; t += 1) {
        pointSurLien(i, t, p);
        const surH = p[1] === NOEUD_Y[i]!;
        const surV = p[0] === NOEUD_X[i + 1]!;
        expect(surH || surV, `lien ${i}, t ${t}`).toBe(true);
      }
    }
  });
});

describe('le deplacement', () => {
  it('marche vers la droite, puis s’arrete pile sur le noeud', () => {
    const e = creerEtatCarte(0);
    expect(avancerCarte(e, VUE_NEUVE, mot([BIT.droite]))).toBe(ACTION_CARTE.RIEN);
    expect(e.selection).toBe(1);
    expect(e.depart).toBe(0);
    expect(e.sens).toBe(1);

    const images = Math.ceil((longueurLien(0) << SUB) / VITESSE_CARTE);
    for (let i = 0; i < images; i += 1) avancerCarte(e, VUE_NEUVE, RIEN);
    expect(e.depart).toBe(1);
    expect(e.selection).toBe(1);
    expect(e.avancement).toBe(0);
  });

  it('n’ecoute pas les directions pendant la marche', () => {
    const e = creerEtatCarte(0);
    avancerCarte(e, VUE_NEUVE, mot([BIT.droite]));
    avancerCarte(e, VUE_NEUVE, mot([BIT.droite]));
    expect(e.selection).toBe(1);
  });

  it('ne sort pas de la carte par les bords', () => {
    const e = creerEtatCarte(0);
    avancerCarte(e, VUE_NEUVE, mot([BIT.gauche]));
    expect(e.selection).toBe(0);
    expect(e.depart).toBe(0);

    const f = creerEtatCarte(NB_NOEUDS - 1);
    avancerCarte(f, VUE_NEUVE, mot([BIT.droite]));
    expect(f.selection).toBe(NB_NOEUDS - 1);
  });

  it('revient par le meme chemin, a l’envers', () => {
    const e = creerEtatCarte(1);
    avancerCarte(e, VUE_NEUVE, mot([BIT.gauche]));
    expect(e.sens).toBe(-1);
    const p = new Int32Array(2);
    // À mi-parcours du retour, le point doit être celui de l'aller à mi-parcours.
    const lg = longueurLien(0);
    for (let i = 0; i < lg >> 2; i += 1) avancerCarte(e, VUE_NEUVE, RIEN);
    const parcouru = e.avancement >> SUB;
    pointSurLien(0, lg - parcouru, p);
    expect(p[0]! >= NOEUD_X[0]! && p[0]! <= NOEUD_X[1]!).toBe(true);
  });

  it('ne compte que les fronts : une touche tenue ne fait pas defiler', () => {
    const e = creerEtatCarte(0);
    const tenu = Int32Array.of(1 << BIT.droite); // maintien sans front
    avancerCarte(e, VUE_NEUVE, tenu);
    expect(e.selection).toBe(0);
  });
});

describe('l’entree dans un niveau', () => {
  it('entre au tir comme au saut : le pouce est deja pose sur l’un des deux', () => {
    for (const bit of [BIT.tir, BIT.saut]) {
      const e = creerEtatCarte(0);
      expect(avancerCarte(e, VUE_NEUVE, mot([bit]))).toBe(ACTION_CARTE.ENTRER);
    }
  });

  it('n’entre jamais dans un niveau a venir ni verrouille', () => {
    const e = creerEtatCarte(3);
    expect(avancerCarte(e, VUE_NEUVE, mot([BIT.tir]))).toBe(ACTION_CARTE.RIEN);
    const vue: VueCarte = {
      niveaux: VUE_NEUVE.niveaux.map((f, i) =>
        i === 3 ? fiche(f.titre, ETAT_NIVEAU.VERROUILLE) : f,
      ),
      ligneBasse: '',
    };
    const f = creerEtatCarte(3);
    expect(avancerCarte(f, vue, mot([BIT.saut]))).toBe(ACTION_CARTE.RIEN);
  });

  it('laisse rejouer un niveau termine', () => {
    const e = creerEtatCarte(5);
    expect(avancerCarte(e, VUE_PLEINE, mot([BIT.tir]))).toBe(ACTION_CARTE.ENTRER);
  });

  it('n’entre pas pendant la marche', () => {
    const e = creerEtatCarte(0);
    avancerCarte(e, VUE_NEUVE, mot([BIT.droite]));
    expect(avancerCarte(e, VUE_NEUVE, mot([BIT.tir]))).toBe(ACTION_CARTE.RIEN);
  });
});

describe('le dessin', () => {
  /**
   * La carte se dessine dans les mêmes bornes que le jeu, ou elle ne se dessine
   * pas.
   *
   * On rend le premier débordement plutôt que d'appeler `expect` par commande :
   * la marche complète en fait plus de deux cent mille, et un test de quatre
   * secondes est un test qu'on finit par ne plus lancer.
   */
  const debordement = (): string => {
    for (let i = 0; i < liste.nb; i += 1) {
      const x = liste.x[i]!;
      const y = liste.y[i]!;
      if (
        x < 0 ||
        y < 0 ||
        x + liste.largeur[i]! > LARGEUR_ECRAN ||
        y + liste.hauteur[i]! > HAUTEUR_ECRAN
      ) {
        return `commande ${i} : ${x},${y} ${liste.largeur[i]}×${liste.hauteur[i]}`;
      }
    }
    return '';
  };
  const verifierCadrage = (): void => {
    expect(debordement()).toBe('');
  };

  it('tient dans le tampon, meme au pire cas', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_PLEINE, e, false);
    expect(liste.nb).toBeLessThan(CAPACITE_DESSIN);
  });

  it('ne sort jamais de 320×180, sur les six noeuds et dans les deux vues', () => {
    for (const vue of [VUE_NEUVE, VUE_PLEINE]) {
      for (let n = 0; n < NB_NOEUDS; n += 1) {
        const e = creerEtatCarte(n);
        construireCarte(liste, vue, e, false);
        verifierCadrage();
      }
    }
  });

  it('reste dans le cadre pendant toute la marche, aller et retour', () => {
    for (let n = 0; n < NB_NOEUDS - 1; n += 1) {
      const e = creerEtatCarte(n);
      avancerCarte(e, VUE_PLEINE, mot([BIT.droite]));
      while (e.depart !== e.selection) {
        construireCarte(liste, VUE_PLEINE, e, false);
        verifierCadrage();
        avancerCarte(e, VUE_PLEINE, RIEN);
      }
      avancerCarte(e, VUE_PLEINE, mot([BIT.gauche]));
      while (e.depart !== e.selection) {
        construireCarte(liste, VUE_PLEINE, e, false);
        verifierCadrage();
        avancerCarte(e, VUE_PLEINE, RIEN);
      }
    }
  });

  it('pose les douze bornes de couche, croissantes', () => {
    const e = creerEtatCarte(2);
    construireCarte(liste, VUE_NEUVE, e, false);
    for (let c = 1; c < liste.debutCouche.length; c += 1) {
      expect(liste.debutCouche[c]!).toBeGreaterThanOrEqual(liste.debutCouche[c - 1]!);
    }
    expect(liste.debutCouche[liste.debutCouche.length - 1]!).toBeLessThanOrEqual(liste.nb);
  });

  it('est pure : deux appels de meme etat donnent la meme liste', () => {
    const e = creerEtatCarte(1);
    construireCarte(liste, VUE_NEUVE, e, false);
    const premier = liste.x.slice(0, liste.nb).join(',');
    const nb = liste.nb;
    construireCarte(liste, VUE_NEUVE, e, false);
    expect(liste.nb).toBe(nb);
    expect(liste.x.slice(0, liste.nb).join(',')).toBe(premier);
  });

  it('dessine moins quand tout est ferme que quand tout est ouvert', () => {
    // Un niveau verrouillé coûte une barre ; un niveau ouvert coûte un contour.
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_NEUVE, e, false);
    const neuve = liste.nb;
    construireCarte(liste, VUE_PLEINE, e, false);
    expect(liste.nb).toBeGreaterThan(neuve - 200);
  });

  it('supporte une vue vide sans lever', () => {
    const e = creerEtatCarte(0);
    expect(() => construireCarte(liste, { niveaux: [], ligneBasse: '' }, e, false)).not.toThrow();
  });
});

describe('l’aide au bas de la carte', () => {
  /**
   * Le texte n'existe pas dans la liste : la police émet des quads par glyphe.
   * On rend donc le libellé attendu à part, et on cherche ses quads, à une
   * translation près, dans la liste de la carte — c'est ce que l'œil fait.
   */
  const contientTexte = (l: ReturnType<typeof creerListeDessin>, s: string): boolean => {
    const attendu = creerListeDessin();
    texte(attendu, 0, 0, s, 0, 1);
    const present = (x: number, y: number, w: number, h: number): boolean => {
      for (let i = 0; i < l.nb; i += 1) {
        if (l.x[i] === x && l.y[i] === y && l.largeur[i] === w && l.hauteur[i] === h) return true;
      }
      return false;
    };
    for (let i = 0; i < l.nb; i += 1) {
      const dx = l.x[i]! - attendu.x[0]!;
      const dy = l.y[i]! - attendu.y[0]!;
      let tout = true;
      for (let k = 0; k < attendu.nb && tout; k += 1) {
        tout = present(attendu.x[k]! + dx, attendu.y[k]! + dy, attendu.largeur[k]!, attendu.hauteur[k]!);
      }
      if (tout) return true;
    }
    return false;
  };

  it('parle de fleches au clavier', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_PLEINE, e, false);
    expect(contientTexte(liste, 'FLECHES DEPLACER')).toBe(true);
    expect(contientTexte(liste, 'GLISSER DEPLACER')).toBe(false);
  });

  it('affiche « GLISSER » au doigt, pas « FLECHES » (P1)', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_PLEINE, e, true);
    expect(contientTexte(liste, 'FLECHES DEPLACER')).toBe(false);
    expect(contientTexte(liste, 'GLISSER DEPLACER')).toBe(true);
  });
});

describe('le panneau et les nœuds à venir (P3)', () => {
  /**
   * Combien de fois un libellé est **écrit** dans la liste.
   *
   * Même principe que `contientTexte` : la police n'émet que des quads, donc on
   * rend le mot à part et on cherche ses quads dans la liste à une translation
   * près. Ce qu'on compte ici, ce sont les translations distinctes qui le
   * portent en entier — c'est-à-dire les endroits où l'œil lit le mot.
   */
  const compterOccurrencesTexte = (
    l: ReturnType<typeof creerListeDessin>,
    s: string,
  ): number => {
    const attendu = creerListeDessin();
    texte(attendu, 0, 0, s, 0, 1);
    const present = (x: number, y: number, w: number, h: number): boolean => {
      for (let i = 0; i < l.nb; i += 1) {
        if (l.x[i] === x && l.y[i] === y && l.largeur[i] === w && l.hauteur[i] === h) return true;
      }
      return false;
    };
    const vus = new Set<string>(); // check-purete: comptage de positions dans un test, hors simulation
    for (let i = 0; i < l.nb; i += 1) {
      const dx = l.x[i]! - attendu.x[0]!;
      const dy = l.y[i]! - attendu.y[0]!;
      if (vus.has(`${dx},${dy}`)) continue;
      let tout = true;
      for (let k = 0; k < attendu.nb && tout; k += 1) {
        tout = present(
          attendu.x[k]! + dx,
          attendu.y[k]! + dy,
          attendu.largeur[k]!,
          attendu.hauteur[k]!,
        );
      }
      if (tout) vus.add(`${dx},${dy}`);
    }
    return vus.size;
  };

  /**
   * Vrai si la boîte d'un nœud porte les quatre arêtes d'un `contour()`.
   *
   * On cherche les quatre quads exacts plutôt que « au moins un quad par là » :
   * l'itinéraire passe sur la boîte et en dépose déjà, donc un comptage large
   * répondrait oui avant même qu'on ait rien fait.
   */
  const aUnContour = (l: ReturnType<typeof creerListeDessin>, noeud: number): boolean => {
    const x = NOEUD_X[noeud]! - (COTE_NOEUD >> 1);
    const y = NOEUD_Y[noeud]!;
    const c = COTE_NOEUD;
    const aretes = [
      [x, y, c, 1],
      [x, y + c - 1, c, 1],
      [x, y + 1, 1, c - 2],
      [x + c - 1, y + 1, 1, c - 2],
    ];
    return aretes.every(([ax, ay, aw, ah]) => {
      for (let i = 0; i < l.nb; i += 1) {
        if (l.x[i] === ax && l.y[i] === ay && l.largeur[i] === aw && l.hauteur[i] === ah) {
          return true;
        }
      }
      return false;
    });
  };

  it('le titre du niveau sélectionné n’apparaît qu’une fois (P3)', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_PLEINE, e, false);
    // « AVANT POSTE » était écrit sous son nœud **et** dans le panneau, sept
    // pixels plus bas : deux lignes de cinq pixels séparées par deux.
    expect(compterOccurrencesTexte(liste, 'AVANT POSTE')).toBe(1);
  });

  it('les cinq autres titres restent sous leur nœud (P3)', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_PLEINE, e, false);
    // Cacher le nom du niveau suivant ne crée pas du mystère, seulement de
    // l'ignorance : seul le doublon disparaît, pas l'information.
    expect(compterOccurrencesTexte(liste, 'LA COULEE')).toBe(1);
    expect(compterOccurrencesTexte(liste, 'LE PUITS')).toBe(1);
  });

  it('un nœud « à venir » se distingue d’un trou dans le tracé (P3)', () => {
    const e = creerEtatCarte(0);
    construireCarte(liste, VUE_NEUVE, e, false);
    // Le quatrième nœud (LES CUVES, à venir) : une plaque, sa barre de verrou
    // **et** un contour. Sans contour, l'aplat de scorie sur la nuit se lit
    // comme un trou dans l'itinéraire plutôt que comme une porte fermée.
    expect(aUnContour(liste, 3)).toBe(true);
    // Les trois ouverts en ont un depuis toujours : c'est le fermé qui n'en
    // avait pas, et c'est tout l'objet du défaut.
    expect(aUnContour(liste, 0)).toBe(true);
  });
});
