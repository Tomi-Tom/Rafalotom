/**
 * Les tests de la cadence de réflexion.
 *
 * Ils ne vérifient pas qu'un ennemi décide bien — ils vérifient que les ennemis
 * ne décident **pas tous en même temps**. C'est la seule propriété qui compte
 * ici : soixante ennemis qui pensent sur la même image font un pic de calcul et,
 * pire, un troupeau qui se retourne d'un seul homme.
 */

import { describe, expect, it } from 'vitest';

import { NB_ENTITES } from './contrat.js';
import { LATENCE_PENSEE_MAX, PERIODE_PENSEE, dephasage, doitPenser } from './pensee.js';

describe('le déphasage', () => {
  it('vaut 3,2,1,0,5,4 et se répète tous les six identifiants', () => {
    const attendu = [3, 2, 1, 0, 5, 4, 3, 2, 1, 0, 5, 4];
    for (let id = 0; id < attendu.length; id += 1) {
      expect(dephasage(id)).toBe(attendu[id]);
    }
  });

  it('est une bijection sur chaque bloc de six : 5 est premier avec 6', () => {
    for (let bloc = 0; bloc < 40; bloc += 1) {
      const vus = [false, false, false, false, false, false];
      for (let k = 0; k < PERIODE_PENSEE; k += 1) {
        const p = dephasage(bloc * PERIODE_PENSEE + k);
        expect(vus[p]).toBe(false);
        vus[p] = true;
      }
      expect(vus.every((v) => v)).toBe(true);
    }
  });

  it('reste dans [0, PERIODE_PENSEE[ sur tout le bassin', () => {
    for (let id = 0; id < NB_ENTITES; id += 1) {
      const p = dephasage(id);
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(PERIODE_PENSEE);
    }
  });
});

describe('la cadence', () => {
  it('fait penser quatre ennemis consécutifs dix fois en soixante images, jamais ensemble', () => {
    const ids = [12, 13, 14, 15];
    const comptes = [0, 0, 0, 0];
    for (let image = 0; image < 60; image += 1) {
      let simultanes = 0;
      for (let k = 0; k < ids.length; k += 1) {
        if (doitPenser(ids[k]!, image)) {
          comptes[k] = comptes[k]! + 1;
          simultanes += 1;
        }
      }
      expect(simultanes).toBeLessThanOrEqual(1);
    }
    expect(comptes).toEqual([10, 10, 10, 10]);
  });

  it('étale le bassin entier : une pensée par identifiant et par période, pas une de plus', () => {
    const IMAGES = 600;
    let total = 0;
    const parPhase = [0, 0, 0, 0, 0, 0];
    for (let image = 0; image < IMAGES; image += 1) {
      for (let id = 0; id < NB_ENTITES; id += 1) {
        if (!doitPenser(id, image)) continue;
        total += 1;
        const phase = dephasage(id);
        parPhase[phase] = parPhase[phase]! + 1;
      }
    }
    expect(total).toBe((NB_ENTITES * IMAGES) / PERIODE_PENSEE);
    // 256 n'est pas un multiple de 6 : les six phases se partagent 42 ou 43
    // identifiants, jamais plus d'un écart d'unité entre elles.
    const min = Math.min(...parPhase);
    const max = Math.max(...parPhase);
    expect(max - min).toBeLessThanOrEqual(IMAGES / PERIODE_PENSEE);
  });

  it('ne saute jamais plus de LATENCE_PENSEE_MAX images entre deux pensées', () => {
    for (let id = 0; id < 64; id += 1) {
      let derniere = -1;
      for (let image = 0; image < 200; image += 1) {
        if (!doitPenser(id, image)) continue;
        if (derniere >= 0) expect(image - derniere).toBe(PERIODE_PENSEE);
        derniere = image;
      }
      expect(derniere).toBeGreaterThanOrEqual(0);
    }
    expect(LATENCE_PENSEE_MAX).toBe(PERIODE_PENSEE - 1);
  });

  it('ne lit aucun état mutable : deux appels identiques répondent pareil', () => {
    // Rien à sérialiser, rien à restaurer — le déphasage se recalcule depuis
    // l'identifiant. C'est ce qui rend un instantané/restauration transparent.
    for (let id = 0; id < 32; id += 1) {
      for (let image = 0; image < 32; image += 1) {
        const a = doitPenser(id, image);
        const b = doitPenser(id, image);
        expect(b).toBe(a);
      }
    }
  });
});
