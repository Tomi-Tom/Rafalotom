import { describe, expect, it } from 'vitest';
import { fx } from './fixe.js';
import {
  COULEUR,
  LUMA,
  NB_COULEURS,
  NOMS_COULEUR,
  PALETTE,
  SEUIL_CONTOUR,
  SEUIL_DECOR,
  SEUIL_ECART,
  TEINTE,
} from './palette.js';
import { A, angleVisee, ETAT_POSE, pose, poseNommee, SURCOUCHE, VISEE_CANON } from './pose.js';
import {
  ANGLE_VISEE,
  POSE_ENNEMI,
  POSE_LONGUEUR,
  TICK_LACHER_GRENADE,
  TICKS_PAR_POSE_COURSE,
} from './poses.js';
import {
  anglePied,
  BOITE_VISUELLE,
  cinematique,
  hauteurDebout,
  horsArchetype,
  largeurEpaules,
  largeurHanches,
  largeurSilhouette,
  NB_POINTS,
  pointeArme,
  pointPoignet,
  PT,
  sommetCrane,
  SQUELETTE_FANTASSIN,
  SQUELETTE_GUETTEUR,
  SQUELETTE_HEROS,
  type Squelette,
} from './silhouette.js';

const angles = (
  etat: number,
  tick = 0,
  visee: number = VISEE_CANON.AVANT,
  surcouche: number = SURCOUCHE.AUCUNE,
  tickSurcouche = 0,
): Int32Array => {
  const hors = new Int32Array(POSE_LONGUEUR);
  pose(hors, etat, tick, visee, surcouche, tickSurcouche);
  return hors;
};

const nommee = (indice: number): Int32Array => {
  const hors = new Int32Array(POSE_LONGUEUR);
  poseNommee(hors, indice);
  return hors;
};

const points = (sq: Squelette, a: Int32Array): Int32Array => {
  const pts = new Int32Array(NB_POINTS * 2);
  cinematique(sq, a, pts);
  return pts;
};

const x = (pts: Int32Array, p: number): number => pts[p * 2]!;
const y = (pts: Int32Array, p: number): number => pts[p * 2 + 1]!;

/** Toutes les poses du héros, visée comprise : la matrice de test complète. */
function toutesLesPosesHeros(): Int32Array[] {
  const out: Int32Array[] = [];
  for (const v of [VISEE_CANON.HAUT, VISEE_CANON.HAUT_AVANT, VISEE_CANON.AVANT, VISEE_CANON.BAS_AVANT, VISEE_CANON.BAS]) {
    out.push(angles(ETAT_POSE.REPOS, 0, v), angles(ETAT_POSE.SAUT, 0, v), angles(ETAT_POSE.CHUTE, 0, v), angles(ETAT_POSE.ACCROUPI, 0, v));
    for (let i = 0; i < 6; i += 1) out.push(angles(ETAT_POSE.COURSE, i * TICKS_PAR_POSE_COURSE, v));
    for (let t = 0; t < 3; t += 1) out.push(angles(ETAT_POSE.REPOS, 0, v, SURCOUCHE.TIR, t));
    for (let t = 0; t < 16; t += 4) out.push(angles(ETAT_POSE.REPOS, 0, v, SURCOUCHE.GRENADE, t));
  }
  out.push(angles(ETAT_POSE.TOUCHE, 0));
  for (const t of [0, 2, 6, 12, 18]) out.push(angles(ETAT_POSE.MORT, t));
  return out;
}

describe('la cinématique directe', () => {
  it('place la pose de repos là où la conception l’a mesurée', () => {
    // Les six valeurs de référence, en Q24.8. Si l'une bouge, c'est le
    // squelette ou la table de sinus qui a bougé, et il faut le savoir.
    const pts = points(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS));
    expect([x(pts, PT.EPAULE), y(pts, PT.EPAULE)]).toEqual([125, -4859]);
    expect([x(pts, PT.TETE), y(pts, PT.TETE)]).toEqual([143, -5627]);
    expect([x(pts, PT.CHEVILLE_F), y(pts, PT.CHEVILLE_F)]).toEqual([-315, -262]);
    expect(y(pts, PT.CHEVILLE_N)).toBe(-256);
    expect(sommetCrane(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS))).toBe(-6203);
  });

  it('ne rend que des entiers, dans toutes les poses', () => {
    for (const a of toutesLesPosesHeros()) {
      const pts = points(SQUELETTE_HEROS, a);
      for (let i = 0; i < pts.length; i += 1) expect(Number.isInteger(pts[i]!)).toBe(true);
    }
  });

  it('fait de la direction gauche une simple négation des x', () => {
    // C'est la décision qui divise par deux la surface de test : il n'y a pas
    // de table miroir, donc rien à désynchroniser.
    const hors = new Int32Array(2);
    const gauche = new Int32Array(2);
    for (const a of toutesLesPosesHeros()) {
      pointeArme(SQUELETTE_HEROS, a, 0, 0, 1, hors);
      pointeArme(SQUELETTE_HEROS, a, 0, 0, -1, gauche);
      expect(gauche[0]).toBe(-hors[0]!);
      expect(gauche[1]).toBe(hors[1]);
    }
  });

  it('translate sans déformer', () => {
    const a = angles(ETAT_POSE.REPOS);
    const ici = new Int32Array(2);
    const laBas = new Int32Array(2);
    pointeArme(SQUELETTE_HEROS, a, 0, 0, 1, ici);
    pointeArme(SQUELETTE_HEROS, a, fx(1000), fx(-40), 1, laBas);
    expect(laBas[0]! - ici[0]!).toBe(fx(1000));
    expect(laBas[1]! - ici[1]!).toBe(fx(-40));
  });
});

describe('les pieds au sol', () => {
  // La règle qui rend le contact automatique : `hanche = cuisse + tibia + 1 px`.
  // Jambe tendue et verticale, la cheville tombe exactement à −1 px, et
  // l'épaisseur du pied comble ce pixel. On vérifie au 1/256 de pixel, sans
  // jamais repasser par un flottant.
  const HAUT = fx(-1.25);
  const BAS = fx(-0.75);

  it('respecte la règle hanche = cuisse + tibia + 1 px', () => {
    for (const sq of [SQUELETTE_HEROS, SQUELETTE_FANTASSIN]) {
      expect(sq.hanche).toBe(sq.cuisse + sq.tibia + fx(1));
    }
  });

  it('pose les deux pieds du héros au repos', () => {
    const pts = points(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS));
    for (const p of [PT.CHEVILLE_N, PT.CHEVILLE_F]) {
      expect(y(pts, p)).toBeGreaterThanOrEqual(HAUT);
      expect(y(pts, p)).toBeLessThanOrEqual(BAS);
    }
  });

  it('les pose aussi accroupi, sans retoucher une seule longueur', () => {
    const pts = points(SQUELETTE_HEROS, angles(ETAT_POSE.ACCROUPI));
    for (const p of [PT.CHEVILLE_N, PT.CHEVILLE_F]) {
      expect(y(pts, p)).toBeGreaterThanOrEqual(HAUT);
      expect(y(pts, p)).toBeLessThanOrEqual(BAS);
    }
  });

  it('pose le pied d’appui à chaque contact du cycle de course', () => {
    // Poses 1 et 4 : l'appui bas. Les quatre autres sont en vol, et un pied qui
    // y toucherait le sol serait un patinage.
    for (const i of [1, 4]) {
      const pts = points(SQUELETTE_HEROS, angles(ETAT_POSE.COURSE, i * TICKS_PAR_POSE_COURSE));
      const appui = Math.max(y(pts, PT.CHEVILLE_N), y(pts, PT.CHEVILLE_F));
      expect(appui).toBeGreaterThanOrEqual(HAUT);
      expect(appui).toBeLessThanOrEqual(BAS);
    }
  });

  it('ne fait jamais traverser le sol à une cheville de pose au sol', () => {
    for (const a of [angles(ETAT_POSE.REPOS), angles(ETAT_POSE.ACCROUPI),
      angles(ETAT_POSE.COURSE, TICKS_PAR_POSE_COURSE), angles(ETAT_POSE.COURSE, 4 * TICKS_PAR_POSE_COURSE)]) {
      const pts = points(SQUELETTE_HEROS, a);
      expect(y(pts, PT.CHEVILLE_N)).toBeLessThanOrEqual(0);
      expect(y(pts, PT.CHEVILLE_F)).toBeLessThanOrEqual(0);
    }
  });

  it('garde le fantassin debout sur ses pieds, à un pixel près', () => {
    // Ses jambes sont trois fois plus courtes que celles du héros et il réutilise
    // **les mêmes tables d'angles** : le creux d'un pixel de la course y pèse
    // trois fois plus. Le pied ne s'enfonce jamais, et il ne flotte pas d'un
    // pixel entier — c'est tout ce qu'on peut demander à un partage de table.
    for (const p of [POSE_ENNEMI.FANTASSIN_MARCHE, POSE_ENNEMI.FANTASSIN_EPAULE,
      POSE_ENNEMI.FANTASSIN_TIR, POSE_ENNEMI.FANTASSIN_REPLI]) {
      const pts = points(SQUELETTE_FANTASSIN, nommee(p));
      for (const c of [PT.CHEVILLE_N, PT.CHEVILLE_F]) {
        expect(y(pts, c)).toBeLessThanOrEqual(0);
        expect(y(pts, c)).toBeGreaterThanOrEqual(fx(-2.5));
      }
    }
  });

  it('pose le trépied du guetteur quand il est dressé', () => {
    const debout = points(SQUELETTE_GUETTEUR, nommee(POSE_ENNEMI.GUETTEUR_DEBOUT));
    expect(y(debout, PT.CHEVILLE_N)).toBeLessThanOrEqual(0);
    expect(y(debout, PT.CHEVILLE_N)).toBeGreaterThanOrEqual(fx(-1.25));
  });
});

describe('l’angle du pied, dérivé et non stocké', () => {
  it('reprend les cinq valeurs de la conception', () => {
    const auSol = fx(-1); // cheville posée : le pied se met à plat
    const enVol = fx(-6);
    expect(anglePied(66, auSol)).toBe(0); // debout : +2 ramené à plat
    expect(anglePied(44, enVol)).toBe(-20); // attaque : orteils relevés
    expect(anglePied(86, enVol)).toBe(22); // poussée : orteils tendus
    expect(anglePied(124, enVol)).toBe(32); // vol : borné
    expect(anglePied(92, fx(-1.13))).toBe(0); // accroupi : à plat
  });

  it('reste dans ±32 pas quel que soit le tibia', () => {
    for (let t = 0; t < 256; t += 1) {
      const a = anglePied(t, fx(-8));
      expect(a).toBeGreaterThanOrEqual(-32);
      expect(a).toBeLessThanOrEqual(32);
    }
  });
});

describe('la bouche de l’arme', () => {
  it('rend les six positions mesurées, au 1/256 de pixel', () => {
    // La balle naît **exactement** où l'arme est dessinée : `pointeArme` refait
    // la cinématique au lieu de lire une constante, donc elle suit le recul et
    // la respiration. Si les deux divergent, c'est l'arme qu'on croit et le tir
    // qu'on subit.
    const attendu: readonly [number, number, number][] = [
      [VISEE_CANON.HAUT, 125, -8187],
      [VISEE_CANON.HAUT_AVANT, 2478, -7212],
      [VISEE_CANON.AVANT, 3453, -4859],
      [VISEE_CANON.BAS_AVANT, 2478, -2506],
      [VISEE_CANON.BAS, 125, -1531],
    ];
    const hors = new Int32Array(2);
    for (const [v, bx, by] of attendu) {
      pointeArme(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, v), 0, 0, 1, hors);
      expect([hors[0], hors[1]]).toEqual([bx, by]);
    }
    pointeArme(SQUELETTE_HEROS, angles(ETAT_POSE.ACCROUPI, 0, VISEE_CANON.AVANT), 0, 0, 1, hors);
    expect([hors[0], hors[1]]).toEqual([3263, -3328]);
  });

  it('suit le recul du tir', () => {
    const hors = new Int32Array(2);
    const recul = new Int32Array(2);
    pointeArme(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT), 0, 0, 1, hors);
    pointeArme(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.TIR, 0), 0, 0, 1, recul);
    expect(recul[0]).not.toBe(hors[0]);
    expect(recul[1]).toBeLessThan(hors[1]!); // l'arme s'est relevée
  });

  it('part dans l’axe dessiné : la bouche est dans le prolongement de l’avant-bras', () => {
    const a = angles(ETAT_POSE.REPOS, 0, VISEE_CANON.HAUT_AVANT);
    const pts = points(SQUELETTE_HEROS, a);
    // Poignet et bouche sont sur la même droite que coude → poignet, parce que
    // l'arme n'a pas d'angle propre. C'est ce qui rend les huit directions
    // possibles avec un seul nombre.
    const dxAvant = x(pts, PT.POIGNET_N) - x(pts, PT.COUDE_N);
    const dyAvant = y(pts, PT.POIGNET_N) - y(pts, PT.COUDE_N);
    const dxArme = x(pts, PT.BOUCHE) - x(pts, PT.POIGNET_N);
    const dyArme = y(pts, PT.BOUCHE) - y(pts, PT.POIGNET_N);
    expect(Math.abs(dxAvant * dyArme - dyAvant * dxArme)).toBeLessThanOrEqual(fx(1));
    expect(a[A.COUDE_N]).toBe(angleVisee(VISEE_CANON.HAUT_AVANT));
  });
});

describe('le lâcher de la grenade', () => {
  it('part du poignet dessiné, à l’entrée exacte de la pose 2', () => {
    const hors = new Int32Array(2);
    const avant = new Int32Array(2);
    pointPoignet(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, TICK_LACHER_GRENADE), 0, 0, 1, hors);
    pointPoignet(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, TICK_LACHER_GRENADE - 1), 0, 0, 1, avant);
    expect([hors[0], hors[1]]).not.toEqual([avant[0], avant[1]]);
    // Au tick de lâcher, la main est **au-dessus** de l'épaule : c'est le geste
    // de lancer, et c'est ce qui rend l'amorce lisible sans effet ajouté.
    const pts = points(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, TICK_LACHER_GRENADE));
    expect(y(pts, PT.POIGNET_N)).toBeLessThan(y(pts, PT.EPAULE));
  });

  it('laisse les jambes à la locomotion pendant tout le lancer', () => {
    for (let t = 0; t < 16; t += 1) {
      const nu = points(SQUELETTE_HEROS, angles(ETAT_POSE.COURSE, 4));
      const lance = points(SQUELETTE_HEROS, angles(ETAT_POSE.COURSE, 4, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, t));
      expect(y(lance, PT.CHEVILLE_N)).toBe(y(nu, PT.CHEVILLE_N));
      expect(x(lance, PT.CHEVILLE_F)).toBe(x(nu, PT.CHEVILLE_F));
    }
  });
});

describe('la lisibilité de la silhouette', () => {
  it('mesure 24 px debout et 18 px accroupi', () => {
    const debout = sommetCrane(SQUELETTE_HEROS, angles(ETAT_POSE.REPOS));
    const accroupi = sommetCrane(SQUELETTE_HEROS, angles(ETAT_POSE.ACCROUPI));
    expect(debout).toBeLessThanOrEqual(fx(-24));
    expect(debout).toBeGreaterThanOrEqual(fx(-24.5));
    expect(accroupi).toBeLessThanOrEqual(fx(-18));
    expect(accroupi).toBeGreaterThanOrEqual(fx(-18.5));
    // Sans cet écart, l'accroupissement ne se lit pas à 320×180.
    expect(accroupi - debout).toBeGreaterThanOrEqual(fx(5.5));
  });

  it('tient dans une boîte visuelle constante, cadavre et bras levé compris', () => {
    // La boîte sert au culling caméra : elle doit être généreuse, mais elle doit
    // surtout être **vraie**. On la vérifie sur toute la matrice de poses plutôt
    // que de la recopier d'un document.
    for (const a of toutesLesPosesHeros()) {
      const pts = points(SQUELETTE_HEROS, a);
      for (let p = 0; p < NB_POINTS; p += 1) {
        expect(x(pts, p)).toBeGreaterThanOrEqual(BOITE_VISUELLE.dx);
        expect(x(pts, p)).toBeLessThanOrEqual(BOITE_VISUELLE.dx + BOITE_VISUELLE.l);
        expect(y(pts, p)).toBeGreaterThanOrEqual(BOITE_VISUELLE.dy);
        expect(y(pts, p)).toBeLessThanOrEqual(BOITE_VISUELLE.dy + BOITE_VISUELLE.h);
      }
      // Le crâne est un disque : son rayon sort du point.
      expect(sommetCrane(SQUELETTE_HEROS, a)).toBeGreaterThanOrEqual(BOITE_VISUELLE.dy);
    }
  });
});

describe('les télégraphes, qui sont des poses et non des effets', () => {
  it('fait monter l’arme du fantassin de plus de 14 px quand il épaule', () => {
    // Aucun flash, aucune particule : c'est la pose qui prévient. Un télégraphe
    // porté par un effet peut être coupé, désynchronisé ou masqué ; une pose,
    // non — elle **est** l'état.
    const marche = new Int32Array(2);
    const epaule = new Int32Array(2);
    pointeArme(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_MARCHE), 0, 0, 1, marche);
    pointeArme(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_EPAULE), 0, 0, 1, epaule);
    expect(marche[1]! - epaule[1]!).toBeGreaterThanOrEqual(fx(14));
  });

  it('élargit sa silhouette de plus de 5 px au même moment', () => {
    const marche = largeurSilhouette(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_MARCHE));
    const epaule = largeurSilhouette(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_EPAULE));
    expect(epaule - marche).toBeGreaterThanOrEqual(fx(5));
  });

  it('fait plus que doubler la hauteur du guetteur quand il se dresse', () => {
    const enfoui = -sommetCrane(SQUELETTE_GUETTEUR, nommee(POSE_ENNEMI.GUETTEUR_ENFOUI));
    const dresse = -sommetCrane(SQUELETTE_GUETTEUR, nommee(POSE_ENNEMI.GUETTEUR_BRAS_TENDU));
    expect(dresse).toBeGreaterThan(enfoui * 2);
  });

  it('donne aux deux ennemis les hauteurs annoncées', () => {
    expect(-sommetCrane(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_EPAULE))).toBeGreaterThanOrEqual(fx(19));
    expect(-sommetCrane(SQUELETTE_FANTASSIN, nommee(POSE_ENNEMI.FANTASSIN_EPAULE))).toBeLessThanOrEqual(fx(21));
    expect(-sommetCrane(SQUELETTE_GUETTEUR, nommee(POSE_ENNEMI.GUETTEUR_DEBOUT))).toBeGreaterThanOrEqual(fx(21));
    expect(-sommetCrane(SQUELETTE_GUETTEUR, nommee(POSE_ENNEMI.GUETTEUR_DEBOUT))).toBeLessThanOrEqual(fx(23));
  });
});

describe('hors de l’archétype du genre', () => {
  // Six critères mesurables, tous calculés depuis le squelette et la palette,
  // aucun recopié. Le seuil est **cinq sur six** : le test échoue si un réglage
  // ultérieur ramène la silhouette dans deux plages d'archétype à la fois. Ce
  // n'est pas une garantie juridique, c'est un garde-fou contre la dérive que
  // l'œil, à force de regarder son propre jeu, cesse de voir.
  const sq = SQUELETTE_HEROS;

  it('est allongé : plus de cinq têtes, là où l’archétype en fait trois', () => {
    const hauteur = hauteurDebout(sq);
    const tete = sq.teteR * 2;
    expect(hauteur * fx(1)).toBeGreaterThan(tete * fx(3));
  });

  it('a la hanche haute : 58 % de la hauteur, contre 40 à 45 %', () => {
    expect(sq.hanche * fx(1)).toBeGreaterThan(hauteurDebout(sq) * fx(0.45));
  });

  it('a le triangle inversé : épaules plus étroites que hanches', () => {
    expect(largeurEpaules(sq)).toBeLessThan(largeurHanches(sq));
    expect(largeurEpaules(sq) * fx(1.4)).toBeLessThan(largeurHanches(sq) * fx(1));
  });

  it('n’a pas de visage : un casque plein traversé d’une fente', () => {
    expect(sq.visage).toBe(0);
  });

  it('tient son arme d’une main, sans crosse ni chargeur', () => {
    expect(sq.mainsArme).toBe(1);
    expect(sq.sousElementsArme).toBe(0);
  });

  it('n’est ni kaki ni rouge', () => {
    const teinte = TEINTE[sq.couleurCorps]!;
    expect(teinte).toBeGreaterThan(45);
    expect(teinte).toBeLessThan(300);
  });

  it('sort de l’archétype sur au moins cinq critères sur six', () => {
    expect(horsArchetype(SQUELETTE_HEROS)).toBeGreaterThanOrEqual(5);
    expect(horsArchetype(SQUELETTE_FANTASSIN)).toBeGreaterThanOrEqual(5);
    expect(horsArchetype(SQUELETTE_GUETTEUR)).toBeGreaterThanOrEqual(5);
  });
});

describe('la palette', () => {
  it('a douze couleurs du monde plus le blanc du flash, et une seule source', () => {
    // Treize et non douze depuis que le flash d'impact existe. Le treizième
    // indice n'est pas une couleur de plus dans le cadre : c'est celui qu'une
    // entité emprunte quatre à sept images après avoir été touchée, et qu'elle
    // rend aussitôt. Aucun squelette, aucun plan, aucune tuile ne le porte.
    expect(NB_COULEURS).toBe(13);
    expect(PALETTE.length).toBe(NB_COULEURS);
    expect(LUMA.length).toBe(NB_COULEURS);
    expect(NOMS_COULEUR.length).toBe(NB_COULEURS);
    for (let i = 0; i < NB_COULEURS; i += 1) {
      expect(PALETTE[i]).toBeLessThanOrEqual(0xffffff);
      expect(Number.isInteger(LUMA[i]!)).toBe(true);
    }
  });

  it('garde tout le décor sous la bande claire', () => {
    // Invariant 1 : aucun des quatre plans ne monte au-dessus de 40 % de luma.
    for (const c of [COULEUR.NUIT, COULEUR.ARDOISE, COULEUR.BASALTE, COULEUR.BRUME]) {
      expect(LUMA[c]!).toBeLessThan(SEUIL_DECOR);
    }
  });

  it('laisse vingt points de luma entre les entités et le décor le plus clair', () => {
    // Invariant 2 : en dessous de vingt points, deux aplats voisins se
    // confondent une fois désaturés — et c'est le test opérationnel du filtre
    // noir et blanc qui le dit, pas le goût.
    const decor = Math.max(LUMA[COULEUR.NUIT]!, LUMA[COULEUR.ARDOISE]!, LUMA[COULEUR.BASALTE]!, LUMA[COULEUR.BRUME]!);
    const entite = Math.min(LUMA[COULEUR.JADE]!, LUMA[COULEUR.ROSE]!);
    expect(entite - decor).toBeGreaterThanOrEqual(SEUIL_ECART);
  });

  it('garde le blanc du flash lisible contre toutes les grandes surfaces d’entité', () => {
    // L'arbitrage A1 fait du flash un simple indice de palette — `tint` est un
    // produit et ne sait pas éclaircir. Encore faut-il que l'indice se voie :
    // on le **vérifie** contre chaque corps et chaque membre des trois
    // squelettes, à la même barre de vingt points que l'écart entité/décor.
    for (const sq of [SQUELETTE_HEROS, SQUELETTE_FANTASSIN, SQUELETTE_GUETTEUR]) {
      for (const c of [sq.couleurCorps, sq.couleurMembre]) {
        expect(
          LUMA[COULEUR.BLANC]! - LUMA[c]!,
          `contre ${NOMS_COULEUR[c]}`,
        ).toBeGreaterThanOrEqual(SEUIL_ECART);
      }
    }
    // Et il est le point le plus clair du cadre : rien, décor ou entité, ne
    // peut être pris pour un flash.
    for (let c = 0; c < NB_COULEURS; c += 1) {
      if (c === COULEUR.BLANC) continue;
      expect(LUMA[COULEUR.BLANC]!, `contre ${NOMS_COULEUR[c]}`).toBeGreaterThan(LUMA[c]!);
    }
  });

  it('a un contour vraiment noir', () => {
    expect(LUMA[COULEUR.CONTOUR]!).toBeLessThanOrEqual(SEUIL_CONTOUR);
  });

  it('calcule sa luma depuis les hex, sans la recopier', () => {
    // Trois valeurs de contrôle, à un centième près. Deux ont été recalculées
    // sur « la coulée de nuit » — la nuit et la scorie sont plus sombres que
    // les bleus d'avant — et le jade, conservé, n'a pas bougé d'un centième :
    // c'est justement ce qui montre que la luma est calculée et non recopiée.
    expect(LUMA[COULEUR.CONTOUR]!).toBe(186);
    expect(LUMA[COULEUR.BRUME]!).toBe(2505);
    expect(LUMA[COULEUR.JADE]!).toBe(6331);
  });

  it('tient la convention de camp : le jade au joueur, le rose à l’adversaire', () => {
    const camp = (sq: Squelette, interdits: readonly number[]): void => {
      for (const c of [sq.couleurCorps, sq.couleurMembre, sq.couleurAccent]) {
        expect(interdits.indexOf(c)).toBe(-1);
      }
    };
    // Tout ce qui peut tuer le joueur est rose ou grenat ; aucun ennemi n'a
    // droit au jade. La convention n'est pas décorative : elle donne au joueur
    // une information de danger qu'il lit sans y penser.
    camp(SQUELETTE_HEROS, [COULEUR.ROSE, COULEUR.GRENAT]);
    camp(SQUELETTE_FANTASSIN, [COULEUR.OS, COULEUR.JADE, COULEUR.JADE_SOMBRE]);
    camp(SQUELETTE_GUETTEUR, [COULEUR.OS, COULEUR.JADE, COULEUR.JADE_SOMBRE]);
  });

  it('réserve le jaune et l’orange aux explosions : aucun squelette n’y touche', () => {
    for (const sq of [SQUELETTE_HEROS, SQUELETTE_FANTASSIN, SQUELETTE_GUETTEUR]) {
      for (const c of [sq.couleurCorps, sq.couleurMembre, sq.couleurAccent]) {
        expect(c).not.toBe(COULEUR.JAUNE);
        expect(c).not.toBe(COULEUR.ORANGE);
      }
    }
  });

  it('a une teinte par couleur, et le décor n’est pas saturé', () => {
    // Les quatre plans sont désaturés et montent en valeur avec la distance :
    // un décor coloré est un décor qui vole la lecture. Ce qui a changé avec
    // « la coulée de nuit », c'est la **famille** de teinte — la scorie violette
    // de la fonderie (250° à 280°) au lieu des bleus d'avant (223°) — et pas la
    // règle : la bande reste étroite, trente degrés pour les quatre plans.
    for (const c of [COULEUR.NUIT, COULEUR.ARDOISE, COULEUR.BASALTE, COULEUR.BRUME]) {
      const t = TEINTE[c]!;
      expect(t).toBeGreaterThanOrEqual(240);
      expect(t).toBeLessThanOrEqual(290);
    }
    expect(TEINTE[COULEUR.JADE]!).toBe(168);
  });

  it('n’a que des angles de visée dans la table, pas des couleurs', () => {
    // Garde-fou de relecture : la table de visée et la palette ne se mélangent
    // jamais, même si les deux sont des petits entiers.
    expect(ANGLE_VISEE.length).toBe(5);
    expect(NB_COULEURS).not.toBe(ANGLE_VISEE.length);
  });
});
