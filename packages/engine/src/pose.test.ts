import { describe, expect, it } from 'vitest';
import {
  A,
  angleVisee,
  ETAT_POSE,
  pose,
  poseNommee,
  SENS_PAR_CODE,
  SURCOUCHE,
  VISEE_CANON,
  VISEE_PAR_CODE,
} from './pose.js';
import {
  AMPLITUDE_RESPIRATION,
  ANGLE_VISEE,
  CYCLE_COURSE,
  DUREE_GRENADE,
  DUREE_TIR,
  FINS_MORT,
  NB_POSES_COURSE,
  NB_POSES_ENNEMI,
  NB_POSES_MORT,
  NOMS_POSE_ENNEMI,
  POSE_ENNEMI,
  POSE_LONGUEUR,
  SIN,
  TABLE_ACCROUPI,
  TABLE_COURSE,
  TABLE_ENNEMI,
  TABLE_GRENADE,
  TABLE_MORT,
  TABLE_REPOS,
  TABLE_TIR,
  TABLE_TOUCHE,
  TICK_LACHER_GRENADE,
  TICKS_PAR_POSE_COURSE,
  TICKS_PAR_POSE_GRENADE,
} from './poses.js';

/** Le tampon appartient à l'appelant : c'est le contrat, on le tient ici aussi. */
const tampon = (): Int32Array => new Int32Array(POSE_LONGUEUR);

const lire = (
  etat: number,
  tick = 0,
  visee: number = VISEE_CANON.AVANT,
  surcouche: number = SURCOUCHE.AUCUNE,
  tickSurcouche = 0,
): Int32Array => {
  const hors = tampon();
  pose(hors, etat, tick, visee, surcouche, tickSurcouche);
  return hors;
};

/** Le miroir d'un angle absolu, employé par les tests seulement. */
const miroir = (a: number): number => (128 - a) & 255;

describe('la table de sinus', () => {
  it('est bien une table de sinus, à un demi près', () => {
    // Ce fichier n'est pas dans le chemin livré : il a le droit d'appeler
    // `Math.sin` pour vérifier que la table engendrée dit la vérité.
    for (let i = 0; i < 256; i += 1) {
      const exact = 256 * Math.sin((2 * Math.PI * i) / 256);
      expect(Math.abs(SIN[i]! - exact)).toBeLessThanOrEqual(0.5);
    }
  });

  it('a les six valeurs remarquables', () => {
    expect(SIN.length).toBe(256);
    expect(SIN[0]).toBe(0);
    expect(SIN[32]).toBe(181);
    expect(SIN[64]).toBe(256);
    expect(SIN[128]).toBe(0);
    expect(SIN[192]).toBe(-256);
    expect(SIN[64]).toBe(256); // cos(0) = SIN[0 + 64] = 1
  });

  it('est symétrique exactement, parce qu’elle est recopiée et non recalculée', () => {
    for (let i = 0; i <= 64; i += 1) {
      expect(SIN[128 - i]).toBe(SIN[i]);
      // Somme nulle plutôt que négation : `Object.is(0, -0)` est faux, et le
      // sinus vaut zéro deux fois par tour.
      expect(SIN[128 + i]! + SIN[i]!).toBe(0);
      expect(SIN[(256 - i) % 256]! + SIN[i]!).toBe(0);
    }
  });

  it('n’a aucun flottant', () => {
    for (let i = 0; i < SIN.length; i += 1) expect(Number.isInteger(SIN[i]!)).toBe(true);
  });
});

describe('le vecteur de pose', () => {
  it('fait douze entiers, et les douze colonnes sont distinctes', () => {
    expect(POSE_LONGUEUR).toBe(12);
    const indices = [
      A.TORSE, A.TETE, A.CUISSE_N, A.TIBIA_N, A.CUISSE_F, A.TIBIA_F,
      A.EPAULE_N, A.COUDE_N, A.EPAULE_F, A.COUDE_F, A.DX, A.DY,
    ];
    expect(indices.length).toBe(POSE_LONGUEUR);
    expect([...indices].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });

  it('n’a aucun flottant dans aucune table', () => {
    for (const table of [TABLE_REPOS, TABLE_COURSE, TABLE_ACCROUPI, TABLE_MORT, TABLE_ENNEMI]) {
      for (let i = 0; i < table.length; i += 1) expect(Number.isInteger(table[i]!)).toBe(true);
    }
  });
});

describe('la pureté de `pose`', () => {
  it('rend les mêmes octets pour les mêmes arguments', () => {
    const a = tampon();
    const b = tampon();
    pose(a, ETAT_POSE.COURSE, 7, VISEE_CANON.HAUT_AVANT, SURCOUCHE.TIR, 1);
    pose(b, ETAT_POSE.COURSE, 7, VISEE_CANON.HAUT_AVANT, SURCOUCHE.TIR, 1);
    expect([...a]).toEqual([...b]);
  });

  it('ne dérive pas sur mille appels : elle n’a pas d’horloge à elle', () => {
    const temoin = lire(ETAT_POSE.REPOS, 3);
    const hors = tampon();
    for (let i = 0; i < 1000; i += 1) {
      pose(hors, ETAT_POSE.MORT, i, VISEE_CANON.BAS, SURCOUCHE.GRENADE, i & 15);
      pose(hors, ETAT_POSE.REPOS, 3, VISEE_CANON.AVANT, SURCOUCHE.AUCUNE, 0);
      expect([...hors]).toEqual([...temoin]);
    }
  });

  it('n’écrit que dans le tampon qu’on lui donne', () => {
    const grand = new Int32Array(POSE_LONGUEUR * 2).fill(-1);
    const vue = grand.subarray(0, POSE_LONGUEUR);
    pose(vue, ETAT_POSE.SAUT, 0, VISEE_CANON.AVANT, SURCOUCHE.AUCUNE, 0);
    for (let i = POSE_LONGUEUR; i < grand.length; i += 1) expect(grand[i]).toBe(-1);
    // Signature sans valeur de retour : rien n'est alloué pour être rendu.
    expect(pose(vue, ETAT_POSE.SAUT, 0, VISEE_CANON.AVANT, SURCOUCHE.AUCUNE, 0)).toBeUndefined();
  });
});

describe('le repos', () => {
  it('recopie la table', () => {
    const p = lire(ETAT_POSE.REPOS, 0);
    expect(p[A.TORSE]).toBe(196);
    expect(p[A.TETE]).toBe(193);
    expect(p[A.CUISSE_N]).toBe(62);
  });

  it('respire d’un pixel toutes les trente-deux images, et pas plus', () => {
    expect(lire(ETAT_POSE.REPOS, 0)[A.DY]).toBe(0);
    expect(lire(ETAT_POSE.REPOS, 31)[A.DY]).toBe(0);
    expect(lire(ETAT_POSE.REPOS, 32)[A.DY]).toBe(AMPLITUDE_RESPIRATION);
    expect(lire(ETAT_POSE.REPOS, 63)[A.DY]).toBe(AMPLITUDE_RESPIRATION);
    expect(lire(ETAT_POSE.REPOS, 64)[A.DY]).toBe(0);
    // Elle ne touche à rien d'autre : le reste du vecteur est identique.
    const a = lire(ETAT_POSE.REPOS, 0);
    const b = lire(ETAT_POSE.REPOS, 32);
    for (let i = 0; i < POSE_LONGUEUR; i += 1) {
      if (i !== A.DY) expect(b[i]).toBe(a[i]);
    }
  });
});

describe('le cycle de course', () => {
  it('tient trois ticks par pose et boucle sur dix-huit', () => {
    expect(CYCLE_COURSE).toBe(NB_POSES_COURSE * TICKS_PAR_POSE_COURSE);
    expect([...lire(ETAT_POSE.COURSE, 0)]).toEqual([...lire(ETAT_POSE.COURSE, CYCLE_COURSE)]);
    expect([...lire(ETAT_POSE.COURSE, 0)]).toEqual([...lire(ETAT_POSE.COURSE, 2)]);
    expect([...lire(ETAT_POSE.COURSE, 3)]).not.toEqual([...lire(ETAT_POSE.COURSE, 0)]);
    expect([...lire(ETAT_POSE.COURSE, 1000)]).toEqual([...lire(ETAT_POSE.COURSE, 1000 % CYCLE_COURSE)]);
  });

  it('a une seconde moitié qui est la première, jambes échangées', () => {
    // La moitié de la table se vérifie ainsi au lieu d'être relue.
    for (let i = 0; i < 3; i += 1) {
      const a = lire(ETAT_POSE.COURSE, i * TICKS_PAR_POSE_COURSE);
      const b = lire(ETAT_POSE.COURSE, (i + 3) * TICKS_PAR_POSE_COURSE);
      expect(b[A.CUISSE_N]).toBe(a[A.CUISSE_F]);
      expect(b[A.TIBIA_N]).toBe(a[A.TIBIA_F]);
      expect(b[A.CUISSE_F]).toBe(a[A.CUISSE_N]);
      expect(b[A.TIBIA_F]).toBe(a[A.TIBIA_N]);
      expect(b[A.DY]).toBe(a[A.DY]);
    }
  });

  it('fait monter et descendre le bassin d’un pixel', () => {
    const dys = [];
    for (let i = 0; i < NB_POSES_COURSE; i += 1) dys.push(lire(ETAT_POSE.COURSE, i * TICKS_PAR_POSE_COURSE)[A.DY]!);
    expect(Math.max(...dys)).toBe(256);
    expect(Math.min(...dys)).toBe(-256);
  });
});

describe('la visée', () => {
  it('est cinq nombres pour huit directions', () => {
    expect([...ANGLE_VISEE]).toEqual([192, 224, 0, 32, 64]);
    expect(angleVisee(VISEE_CANON.HAUT)).toBe(192);
    expect(angleVisee(VISEE_CANON.AVANT)).toBe(0);
    expect(angleVisee(VISEE_CANON.BAS)).toBe(64);
  });

  it('écrit un seul nombre dans les deux cases du bras armé', () => {
    for (const etat of [ETAT_POSE.REPOS, ETAT_POSE.COURSE, ETAT_POSE.SAUT, ETAT_POSE.CHUTE, ETAT_POSE.ACCROUPI]) {
      for (const v of [VISEE_CANON.HAUT, VISEE_CANON.HAUT_AVANT, VISEE_CANON.AVANT, VISEE_CANON.BAS_AVANT, VISEE_CANON.BAS]) {
        const p = lire(etat, 0, v);
        expect(p[A.EPAULE_N]).toBe(ANGLE_VISEE[v]);
        expect(p[A.COUDE_N]).toBe(ANGLE_VISEE[v]);
      }
    }
  });

  it('lâche le bras armé quand le personnage est touché ou mort', () => {
    // Deux bras en l'air, puis un cadavre : ni l'un ni l'autre ne vise.
    const t = lire(ETAT_POSE.TOUCHE, 0, VISEE_CANON.HAUT);
    expect(t[A.EPAULE_N]).toBe(TABLE_TOUCHE[A.EPAULE_N]);
    expect(t[A.COUDE_N]).toBe(TABLE_TOUCHE[A.COUDE_N]);
    const m = lire(ETAT_POSE.MORT, 0, VISEE_CANON.HAUT);
    expect(m[A.EPAULE_N]).toBe(TABLE_MORT[A.EPAULE_N]);
  });

  it('projette les huit codes du pavé sur cinq visées et un sens', () => {
    // Le code du domaine 01 : droite 0, haut-droite 1, haut 2, … bas-droite 7.
    expect(VISEE_PAR_CODE.length).toBe(8);
    expect(VISEE_PAR_CODE[0]).toBe(VISEE_CANON.AVANT);
    expect(VISEE_PAR_CODE[2]).toBe(VISEE_CANON.HAUT);
    expect(VISEE_PAR_CODE[6]).toBe(VISEE_CANON.BAS);
    expect(SENS_PAR_CODE[0]).toBe(1);
    expect(SENS_PAR_CODE[4]).toBe(-1);
    // Le haut et le bas purs ne retournent pas le personnage.
    expect(SENS_PAR_CODE[2]).toBe(0);
    expect(SENS_PAR_CODE[6]).toBe(0);
    // Miroir : le code et son symétrique par rapport à l'axe vertical donnent
    // la même visée canonique et deux sens opposés. C'est ce qui rend les quatre
    // directions gauches gratuites.
    for (let c = 0; c < 8; c += 1) {
      const oppose = (4 - c + 8) % 8;
      expect(VISEE_PAR_CODE[c]).toBe(VISEE_PAR_CODE[oppose]);
      // Somme et non négation : `-0` et `0` ne sont pas le même octet pour
      // `Object.is`, et le haut pur vaut zéro.
      expect(SENS_PAR_CODE[c]! + SENS_PAR_CODE[oppose]!).toBe(0);
    }
  });

  it('a des angles dont le miroir est celui de la direction opposée', () => {
    expect(miroir(0)).toBe(128);
    expect(miroir(32)).toBe(96);
    expect(miroir(224)).toBe(160);
    expect(miroir(192)).toBe(192);
    expect(miroir(64)).toBe(64);
  });
});

describe('la surcouche de tir', () => {
  it('ne touche qu’au bras armé et au bassin : les jambes restent à la locomotion', () => {
    const nu = lire(ETAT_POSE.COURSE, 4);
    const arme = lire(ETAT_POSE.COURSE, 4, VISEE_CANON.AVANT, SURCOUCHE.TIR, 0);
    for (const i of [A.TORSE, A.TETE, A.CUISSE_N, A.TIBIA_N, A.CUISSE_F, A.TIBIA_F, A.EPAULE_F, A.COUDE_F, A.DY]) {
      expect(arme[i]).toBe(nu[i]);
    }
  });

  it('applique le recul tick par tick, puis plus rien', () => {
    for (let t = 0; t < DUREE_TIR; t += 1) {
      const p = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.TIR, t);
      const base = ANGLE_VISEE[VISEE_CANON.AVANT]!;
      expect(p[A.EPAULE_N]).toBe((base + TABLE_TIR[t * 3]!) & 255);
      expect(p[A.COUDE_N]).toBe((base + TABLE_TIR[t * 3 + 1]!) & 255);
      expect(p[A.DX]).toBe(TABLE_REPOS[A.DX]! + TABLE_TIR[t * 3 + 2]!);
    }
    const apres = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.TIR, DUREE_TIR);
    expect([...apres]).toEqual([...lire(ETAT_POSE.REPOS, 0)]);
  });

  it('relève l’arme et recule le bassin, dans cet ordre de grandeur', () => {
    const p = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.TIR, 0);
    expect(p[A.EPAULE_N]).toBe(246); // 0 − 10, en 1/256 de tour
    expect(p[A.DX]).toBe(-256); // un pixel vers l'arrière
  });

  it('ne survit pas à la mort', () => {
    const p = lire(ETAT_POSE.MORT, 0, VISEE_CANON.AVANT, SURCOUCHE.TIR, 0);
    expect([...p]).toEqual([...lire(ETAT_POSE.MORT, 0)]);
  });
});

describe('la surcouche de grenade', () => {
  it('n’écrase que le torse et le bras armé', () => {
    const nu = lire(ETAT_POSE.COURSE, 4);
    const lance = lire(ETAT_POSE.COURSE, 4, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, 5);
    for (const i of [A.TETE, A.CUISSE_N, A.TIBIA_N, A.CUISSE_F, A.TIBIA_F, A.EPAULE_F, A.COUDE_F, A.DX, A.DY]) {
      expect(lance[i]).toBe(nu[i]);
    }
    expect(lance[A.TORSE]).not.toBe(nu[A.TORSE]);
  });

  it('tient quatre ticks par pose, quatre poses, seize ticks', () => {
    expect(DUREE_GRENADE).toBe(TICKS_PAR_POSE_GRENADE * 4);
    for (let t = 0; t < DUREE_GRENADE; t += 1) {
      const i = (t / TICKS_PAR_POSE_GRENADE) | 0;
      const p = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, t);
      expect(p[A.TORSE]).toBe(TABLE_GRENADE[i * 3]);
      expect(p[A.EPAULE_N]).toBe(TABLE_GRENADE[i * 3 + 1]);
      expect(p[A.COUDE_N]).toBe(TABLE_GRENADE[i * 3 + 2]);
    }
  });

  it('est à la pose 2 au tick de lâcher, et à la pose 1 juste avant', () => {
    expect(TICK_LACHER_GRENADE).toBe(8);
    const lache = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, TICK_LACHER_GRENADE);
    expect(lache[A.EPAULE_N]).toBe(TABLE_GRENADE[2 * 3 + 1]);
    const avant = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.AVANT, SURCOUCHE.GRENADE, TICK_LACHER_GRENADE - 1);
    expect(avant[A.EPAULE_N]).toBe(TABLE_GRENADE[1 * 3 + 1]);
  });

  it('rend le bras à la visée une fois le lancer fini', () => {
    const p = lire(ETAT_POSE.REPOS, 0, VISEE_CANON.HAUT, SURCOUCHE.GRENADE, DUREE_GRENADE);
    expect(p[A.EPAULE_N]).toBe(ANGLE_VISEE[VISEE_CANON.HAUT]);
  });
});

describe('la mort', () => {
  it('enchaîne cinq poses aux durées 2 / 4 / 6 / 6 / ∞', () => {
    expect([...FINS_MORT]).toEqual([2, 6, 12, 18]);
    expect(NB_POSES_MORT).toBe(5);
    const posesAttendues = [0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4];
    for (let t = 0; t < posesAttendues.length; t += 1) {
      const i = posesAttendues[t]!;
      expect(lire(ETAT_POSE.MORT, t)[A.TORSE]).toBe(TABLE_MORT[i * POSE_LONGUEUR]);
    }
  });

  it('tient le cadavre indéfiniment', () => {
    expect([...lire(ETAT_POSE.MORT, 18)]).toEqual([...lire(ETAT_POSE.MORT, 100000)]);
  });
});

describe('les onze poses nommées d’ennemi', () => {
  it('sont onze, nommées, sans doublon', () => {
    expect(NB_POSES_ENNEMI).toBe(11);
    expect(NOMS_POSE_ENNEMI.length).toBe(NB_POSES_ENNEMI);
    for (let i = 0; i < NOMS_POSE_ENNEMI.length; i += 1) {
      expect(NOMS_POSE_ENNEMI.indexOf(NOMS_POSE_ENNEMI[i]!)).toBe(i);
    }
    expect(TABLE_ENNEMI.length).toBe(NB_POSES_ENNEMI * POSE_LONGUEUR);
  });

  it('se pilotent de l’extérieur : aucune horloge, aucune transition implicite', () => {
    const hors = tampon();
    poseNommee(hors, POSE_ENNEMI.GUETTEUR_BRAS_TENDU);
    const attendu = TABLE_ENNEMI.subarray(
      POSE_ENNEMI.GUETTEUR_BRAS_TENDU * POSE_LONGUEUR,
      (POSE_ENNEMI.GUETTEUR_BRAS_TENDU + 1) * POSE_LONGUEUR,
    );
    expect([...hors]).toEqual([...attendu]);
  });

  it('bornent l’indice au lieu de sortir de la table', () => {
    const hors = tampon();
    poseNommee(hors, NB_POSES_ENNEMI + 5);
    for (let i = 0; i < POSE_LONGUEUR; i += 1) expect(Number.isInteger(hors[i]!)).toBe(true);
  });
});

describe('les genoux', () => {
  it('se plient dans le bon sens, et pas plus qu’un genou, dans toutes les poses', () => {
    // De 8 pas d'hyperextension (jambe d'appui relâchée) à 100 pas de flexion,
    // soit 140°. Au-delà le genou se plie plus qu'un genou ; en dessous il se
    // plie à l'envers. Les deux se voient immédiatement et ne se rattrapent pas
    // au réglage.
    const ecart = (cuisse: number, tibia: number): number => (((tibia - cuisse + 128) & 255) - 128);
    const tables: readonly [string, Int32Array][] = [
      ['repos', TABLE_REPOS], ['course', TABLE_COURSE], ['accroupi', TABLE_ACCROUPI],
      ['touché', TABLE_TOUCHE], ['mort', TABLE_MORT], ['ennemi', TABLE_ENNEMI],
    ];
    for (const [nom, table] of tables) {
      for (let d = 0; d < table.length; d += POSE_LONGUEUR) {
        const n = ecart(table[d + A.CUISSE_N]!, table[d + A.TIBIA_N]!);
        const f = ecart(table[d + A.CUISSE_F]!, table[d + A.TIBIA_F]!);
        expect(n, `${nom} @${d}`).toBeGreaterThanOrEqual(-8);
        expect(n, `${nom} @${d}`).toBeLessThanOrEqual(100);
        expect(f, `${nom} @${d}`).toBeGreaterThanOrEqual(-8);
        expect(f, `${nom} @${d}`).toBeLessThanOrEqual(100);
      }
    }
  });
});
