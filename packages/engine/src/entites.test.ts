import { describe, expect, it } from 'vitest';
import { NB_CANAUX, NB_ENTITES } from './contrat.js';
import {
  capturer,
  creerEntite,
  creerInstantane,
  creerMonde,
  DEPART_LIBRES,
  DEPART_SCALAIRES,
  detruireEntite,
  DRAPEAU,
  empreinte,
  estVivant,
  GENRE,
  generationDe,
  indexDe,
  NB_MOTS,
  purger,
  restaurer,
  SCA,
} from './entites.js';

describe('la disposition du tampon', () => {
  it('tient dans une seule allocation, canaux puis pile de libres puis scalaires', () => {
    const m = creerMonde(1234);
    expect(m.mots.length).toBe(NB_MOTS);
    expect(DEPART_LIBRES).toBe(NB_CANAUX * NB_ENTITES);
    expect(DEPART_SCALAIRES).toBe(DEPART_LIBRES + NB_ENTITES);
  });

  it('expose des vues qui partagent le tampon, jamais des copies', () => {
    const m = creerMonde(1);
    expect(m.c.x.buffer).toBe(m.mots.buffer);
    expect(m.libres.buffer).toBe(m.mots.buffer);
    expect(m.s.buffer).toBe(m.mots.buffer);
    // écrire dans le tampon se voit dans la vue, et réciproquement
    m.mots[2 * NB_ENTITES + 7] = 999;
    expect(m.c.x[7]).toBe(999);
    m.c.y[3] = -5;
    expect(m.mots[3 * NB_ENTITES + 3]).toBe(-5);
  });

  it('range la graine et le numéro d’image dans les scalaires', () => {
    const m = creerMonde(4242);
    expect(m.s[SCA.grainePartie]).toBe(4242);
    expect(m.s[SCA.numeroImage]).toBe(0);
    expect(m.s[SCA.nbLibres]).toBe(NB_ENTITES);
  });
});

describe('l’allocation', () => {
  it('sert les emplacements dans l’ordre croissant', () => {
    const m = creerMonde(1);
    expect(indexDe(creerEntite(m, GENRE.JOUEUR, 0, 0))).toBe(0);
    expect(indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0))).toBe(1);
    expect(indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0))).toBe(2);
  });

  it('ne rend jamais l’identifiant 0, qui est la valeur « aucun propriétaire »', () => {
    const m = creerMonde(1);
    const id = creerEntite(m, GENRE.JOUEUR, 0, 0);
    expect(id).not.toBe(0);
    expect(generationDe(id)).toBeGreaterThanOrEqual(1);
  });

  it('écrit le genre et la position, et rien d’autre', () => {
    const m = creerMonde(1);
    const i = indexDe(creerEntite(m, GENRE.ENNEMI, 1234, -56));
    expect(m.c.genre[i]).toBe(GENRE.ENNEMI);
    expect(m.c.x[i]).toBe(1234);
    expect(m.c.y[i]).toBe(-56);
    expect(m.c.vx[i]).toBe(0);
    expect(m.c.pv[i]).toBe(0);
  });

  it('renvoie -1 quand le bassin est plein, sans rien casser', () => {
    const m = creerMonde(1);
    for (let k = 0; k < NB_ENTITES; k++) expect(creerEntite(m, GENRE.DEBRIS, 0, 0)).not.toBe(-1);
    expect(creerEntite(m, GENRE.DEBRIS, 0, 0)).toBe(-1);
    expect(m.s[SCA.nbLibres]).toBe(0);
  });
});

describe('la libération et les générations', () => {
  it('remet tous les canaux à zéro sauf la génération', () => {
    const m = creerMonde(1);
    const i = indexDe(creerEntite(m, GENRE.ENNEMI, 900, 900));
    m.c.pv[i] = 3;
    m.c.vx[i] = -77;
    m.c.drapeaux[i] = DRAPEAU.AU_SOL;
    const g = m.c.generation[i]!;
    detruireEntite(m, i);
    for (let canal = 0; canal < NB_CANAUX; canal++) {
      if (canal === 1) continue; // le canal génération est justement celui qui doit survivre
      expect(m.mots[canal * NB_ENTITES + i]).toBe(0);
    }
    expect(m.c.generation[i]).toBe(g + 1);
  });

  it('tue les identifiants anciens dès que l’emplacement est réutilisé', () => {
    const m = creerMonde(1);
    const ancien = creerEntite(m, GENRE.ENNEMI, 0, 0);
    expect(estVivant(m, ancien)).toBe(true);
    detruireEntite(m, indexDe(ancien));
    expect(estVivant(m, ancien)).toBe(false);
    const neuf = creerEntite(m, GENRE.ENNEMI, 0, 0);
    expect(indexDe(neuf)).toBe(indexDe(ancien)); // même emplacement
    expect(estVivant(m, neuf)).toBe(true);
    expect(estVivant(m, ancien)).toBe(false); // et l’ancien reste mort
  });

  it('purge en fin d’image les seules entités marquées MORT', () => {
    const m = creerMonde(1);
    const a = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0));
    const b = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0));
    const c = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0));
    m.c.drapeaux[b] = DRAPEAU.MORT;
    purger(m);
    expect(m.c.genre[a]).toBe(GENRE.ENNEMI);
    expect(m.c.genre[b]).toBe(GENRE.LIBRE);
    expect(m.c.genre[c]).toBe(GENRE.ENNEMI);
  });
});

describe('l’itération', () => {
  it('parcourt les 256 emplacements par indice, donc dans un ordre indépendant de l’allocation', () => {
    const m = creerMonde(1);
    const a = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0)); // 0
    const b = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0)); // 1
    detruireEntite(m, a);
    const c = indexDe(creerEntite(m, GENRE.ENNEMI, 0, 0)); // reprend 0, alloué en dernier
    expect(a).toBe(0);
    expect(b).toBe(1);
    expect(c).toBe(0);

    const vus: number[] = [];
    for (let i = 0; i < NB_ENTITES; i++) if (m.c.genre[i] !== GENRE.LIBRE) vus.push(i);
    expect(vus).toEqual([0, 1]); // et non [1, 0], l’ordre d’allocation
  });
});

describe('l’instantané', () => {
  it('capture et restaure tout l’état, pile de libres comprise', () => {
    const m = creerMonde(7);
    creerEntite(m, GENRE.JOUEUR, 100, 200);
    creerEntite(m, GENRE.ENNEMI, 300, 400);
    m.s[SCA.numeroImage] = 42;
    const inst = creerInstantane();
    capturer(m, inst);
    const avant = empreinte(m);

    // on diverge : on détruit, on crée, on avance l’horloge
    detruireEntite(m, 0);
    creerEntite(m, GENRE.DEBRIS, 1, 1);
    m.s[SCA.numeroImage] = 99;
    expect(empreinte(m)).not.toBe(avant);

    restaurer(m, inst);
    expect(empreinte(m)).toBe(avant);
    expect(m.s[SCA.numeroImage]).toBe(42);
    expect(m.s[SCA.nbLibres]).toBe(NB_ENTITES - 2);
    expect(indexDe(creerEntite(m, GENRE.DEBRIS, 0, 0))).toBe(2); // la pile est bien celle d’avant
  });

  it('laisse les vues valides après restauration : c’est le même tampon', () => {
    const m = creerMonde(7);
    const vueX = m.c.x;
    creerEntite(m, GENRE.JOUEUR, 555, 0);
    const inst = creerInstantane();
    capturer(m, inst);
    m.c.x[0] = 0;
    restaurer(m, inst);
    expect(vueX).toBe(m.c.x);
    expect(vueX[0]).toBe(555);
  });

  it('donne la même empreinte à deux mondes qui ont vécu la même histoire', () => {
    const a = creerMonde(3);
    const b = creerMonde(3);
    for (const m of [a, b]) {
      creerEntite(m, GENRE.JOUEUR, 10, 20);
      const i = indexDe(creerEntite(m, GENRE.ENNEMI, 30, 40));
      detruireEntite(m, i);
      creerEntite(m, GENRE.TIR_JOUEUR, 50, 60);
    }
    expect(empreinte(a)).toBe(empreinte(b));
  });

  it('change d’empreinte dès qu’un seul mot change', () => {
    const m = creerMonde(3);
    const avant = empreinte(m);
    m.c.vy[255] = 1;
    expect(empreinte(m)).not.toBe(avant);
  });
});
