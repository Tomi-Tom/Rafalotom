/**
 * Les tests des deux archétypes.
 *
 * Deux d'entre eux comptent plus que les autres, et ils sont écrits en premier :
 * **l'exhaustivité de la table de transitions** — aucun état orphelin, aucune
 * transition empruntée absente de la table, aucune transition déclarée qui ne
 * serait que du décor — et **le plancher de télégraphe**, qui doit tenir aux
 * huit difficultés et aux quatre variantes des deux archétypes. Le reste vérifie
 * des durées au tick près : un télégraphe se compte, il ne s'apprécie pas.
 */

import { describe, expect, it } from 'vitest';

import { HIT, HURT, SILHOUETTE, lireBoite } from './combat.js';
import { NB_ENTITES } from './contrat.js';
import { creerDecor, poserSegment, type Decor } from './decor.js';
import {
  DRAPEAU,
  GENRE,
  SCA,
  creerEntite,
  creerMonde,
  empreinte,
  estVivant,
  indexDe,
  purger,
  type Monde,
} from './entites.js';
import {
  ARCHETYPE,
  DIFFICULTE_PROTOTYPE,
  ETAT_FANTASSIN,
  ETAT_GUETTEUR,
  NB_DIFFICULTES,
  NB_ETATS,
  NB_VARIANTES,
  NOMS_ETATS,
  PARAM,
  PLANCHER_TELEGRAPHE,
  TRANSITIONS,
  archetypeDe,
  avancerEnnemis,
  creerEnnemi,
  entrerEtat,
  etatMortDe,
  parametre,
  poseEnnemi,
  transitionLegale,
} from './ennemis.js';
import { fx } from './fixe.js';
import { NB_POSES_ENNEMI, POSE_ENNEMI } from './poses.js';
import { LARGEUR_ECRAN } from './reglages.js';

// ─── Une scène minimale : un sol plat, un joueur, un ennemi ─────────────────

const SOL_TY = 9;
const SOL_PX = SOL_TY * 16;
const D = DIFFICULTE_PROTOTYPE;

function scene(): { m: Monde; d: Decor } {
  const m = creerMonde(0x2e7a);
  const d = creerDecor(64, 12);
  poserSegment(d, 0, SOL_TY, 64);
  return { m, d };
}

function joueur(m: Monde, xPx: number): number {
  const id = creerEntite(m, GENRE.JOUEUR, fx(xPx), fx(SOL_PX));
  const i = indexDe(id);
  m.c.couche[i] = 1;
  m.c.anim[i] = SILHOUETTE.JOUEUR_DEBOUT;
  m.c.pv[i] = 1;
  m.c.regard[i] = 1;
  return i;
}

const poserJoueur = (m: Monde, i: number, xPx: number): void => {
  m.c.x[i] = fx(xPx);
};

const ennemi = (m: Monde, archetype: number, xPx: number, variante = 0, regard = -1): number =>
  indexDe(creerEnnemi(m, archetype, xPx, SOL_PX, variante, regard, xPx, 0, -1, D));

/** Une image complète, dans l'ordre où la boucle du jeu appellera ces passes. */
function image(m: Monde, d: Decor): void {
  avancerEnnemis(m, d, D);
  purger(m);
  m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
}

const tirs = (m: Monde): number[] => {
  const out: number[] = [];
  for (let i = 0; i < NB_ENTITES; i += 1) if (m.c.genre[i] === GENRE.TIR_ENNEMI) out.push(i);
  return out;
};

const compte = (m: Monde, archetype: number): number => {
  let n = 0;
  for (let i = 0; i < NB_ENTITES; i += 1) {
    if (m.c.genre[i] === GENRE.ENNEMI && archetypeDe(m, i) === archetype) n += 1;
  }
  return n;
};

/**
 * Les images de naissance des projectiles, purges comprises.
 *
 * Compter les projectiles vivants ne suffit pas : une balle de guetteur se
 * plante dans le sol en six images et rend son emplacement. On relève donc des
 * identités, jamais un effectif.
 */
class Chronique {
  private readonly vus: number[] = [];
  readonly images: number[] = [];

  relever(m: Monde, image_: number): void {
    for (let i = 0; i < NB_ENTITES; i += 1) {
      if (m.c.genre[i] !== GENRE.TIR_ENNEMI) continue;
      const id = i | (m.c.generation[i]! << 8);
      if (this.vus.includes(id)) continue;
      this.vus.push(id);
      this.images.push(image_);
    }
  }
}

const hauteurHurt = (m: Monde, i: number): number =>
  lireBoite(m, i, HURT, m.boitesLues, 0) ? m.boitesLues[3]! : 0;

// ─── Le test qui compte : la table de transitions ───────────────────────────

describe('la table de transitions', () => {
  it('couvre exactement les six et cinq nœuds des deux archétypes', () => {
    expect(NB_ETATS).toEqual([6, 5]);
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      expect(TRANSITIONS[a]!.length).toBe(NB_ETATS[a]);
      expect(NOMS_ETATS[a]!.length).toBe(NB_ETATS[a]);
    }
  });

  it('ne déclare aucun successeur hors des états existants, ni sur place', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      const horsBornes = ~((1 << NB_ETATS[a]!) - 1);
      for (let e = 0; e < NB_ETATS[a]!; e += 1) {
        expect(TRANSITIONS[a]![e]! & horsBornes).toBe(0);
        // Une transition sur place rearmerait les minuteurs à chaque image et
        // raccourcirait le télégraphe sans qu'aucun test de durée ne le voie.
        expect(TRANSITIONS[a]![e]! & (1 << e)).toBe(0);
      }
    }
  });

  it('fait de la mort un puits, atteignable depuis tous les autres états', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      const mort = etatMortDe(a);
      expect(TRANSITIONS[a]![mort]).toBe(0);
      for (let e = 0; e < NB_ETATS[a]!; e += 1) {
        if (e === mort) continue;
        expect(transitionLegale(a, e, mort)).toBe(true);
      }
    }
  });

  it('rend tout état atteignable depuis l’état de naissance', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      const vus = [true, false, false, false, false, false].slice(0, NB_ETATS[a]!);
      let change = true;
      while (change) {
        change = false;
        for (let e = 0; e < NB_ETATS[a]!; e += 1) {
          if (!vus[e]) continue;
          for (let s = 0; s < NB_ETATS[a]!; s += 1) {
            if (!transitionLegale(a, e, s) || vus[s]) continue;
            vus[s] = true;
            change = true;
          }
        }
      }
      expect(vus.every((v) => v)).toBe(true);
    }
  });

  it('est exhaustive dans les deux sens : tout ce qui arrive est déclaré, tout ce qui est déclaré arrive', () => {
    const empruntes = [new Int32Array(NB_ETATS[0]!), new Int32Array(NB_ETATS[1]!)];
    // Les états depuis lesquels il reste à mourir, un bit par état.
    const aTuer = [(1 << etatMortDe(0)) - 1, (1 << etatMortDe(1)) - 1];
    const etatPrec = new Int32Array(NB_ENTITES).fill(-1);
    const genPrec = new Int32Array(NB_ENTITES);

    const { m, d } = scene();
    const j = joueur(m, 100);

    for (let n = 0; n < 3000; n += 1) {
      // Le joueur colle l'ennemi, s'éloigne hors de portée, revient : c'est ce
      // va-et-vient qui ouvre `REPLI` et le retour en `TAPI`.
      const phase = n % 400;
      poserJoueur(m, j, phase < 120 ? 280 : phase < 240 ? 40 : 200);
      if (compte(m, ARCHETYPE.FANTASSIN) === 0) ennemi(m, ARCHETYPE.FANTASSIN, 300);
      if (compte(m, ARCHETYPE.GUETTEUR) === 0) ennemi(m, ARCHETYPE.GUETTEUR, 260);

      // Passé le premier tiers, on tue depuis chaque état qui reste à couvrir :
      // c'est la seule façon d'emprunter les cinq arêtes qui mènent à la mort.
      if (n > 900) {
        for (let i = 0; i < NB_ENTITES; i += 1) {
          if (m.c.genre[i] !== GENRE.ENNEMI) continue;
          const a = archetypeDe(m, i);
          const e = m.c.etat[i]!;
          if ((aTuer[a]! & (1 << e)) === 0) continue;
          // On ne tue que ce qu'on a déjà vu vivant à l'image précédente : un
          // ennemi né et tué dans la même image ne montre aucune transition.
          if (etatPrec[i] !== e) continue;
          aTuer[a] = aTuer[a]! & ~(1 << e);
          m.c.pv[i] = 0;
        }
      }

      image(m, d);

      for (let i = 0; i < NB_ENTITES; i += 1) {
        if (m.c.genre[i] !== GENRE.ENNEMI) {
          etatPrec[i] = -1;
          continue;
        }
        const g = m.c.generation[i]!;
        const e = m.c.etat[i]!;
        const a = archetypeDe(m, i);
        const avant = etatPrec[i]!;
        if (avant >= 0 && genPrec[i] === g && avant !== e) {
          expect(`${NOMS_ETATS[a]![avant]!} → ${NOMS_ETATS[a]![e]!}`).toBe(
            transitionLegale(a, avant, e)
              ? `${NOMS_ETATS[a]![avant]!} → ${NOMS_ETATS[a]![e]!}`
              : 'transition non déclarée',
          );
          empruntes[a]![avant] = empruntes[a]![avant]! | (1 << e);
        }
        etatPrec[i] = e;
        genPrec[i] = g;
      }
    }

    expect(aTuer).toEqual([0, 0]);
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      for (let e = 0; e < NB_ETATS[a]!; e += 1) {
        expect(`${NOMS_ETATS[a]![e]!}=${empruntes[a]![e]!}`).toBe(
          `${NOMS_ETATS[a]![e]!}=${TRANSITIONS[a]![e]!}`,
        );
      }
    }
  });
});

// ─── Le second test qui compte : le plancher de télégraphe ──────────────────

describe('le plancher de télégraphe', () => {
  it('tient aux huit difficultés, aux quatre variantes, pour les deux archétypes', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      for (let dif = 0; dif < NB_DIFFICULTES; dif += 1) {
        for (let v = 0; v < NB_VARIANTES; v += 1) {
          const t = parametre(a, dif, v, PARAM.TELEGRAPHE);
          expect(`${a}/${dif}/${v} → ${t >= PLANCHER_TELEGRAPHE}`).toBe(`${a}/${dif}/${v} → true`);
        }
      }
    }
  });

  it('clampe le fantassin à vingt images à la difficulté 7, jamais dix-neuf', () => {
    // 24 × 210 >> 8 = 19 : sans le clamp, la difficulté maximale passerait sous
    // le plancher de réaction humaine, qui est de douze à seize images.
    expect(parametre(ARCHETYPE.FANTASSIN, 7, 0, PARAM.TELEGRAPHE)).toBe(PLANCHER_TELEGRAPHE);
    expect(parametre(ARCHETYPE.FANTASSIN, D, 0, PARAM.TELEGRAPHE)).toBe(24);
    expect(parametre(ARCHETYPE.GUETTEUR, D, 0, PARAM.TELEGRAPHE)).toBe(30);
  });

  it('reste décroissant en difficulté, plancher compris', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      for (let dif = 1; dif < NB_DIFFICULTES; dif += 1) {
        expect(parametre(a, dif, 0, PARAM.TELEGRAPHE)).toBeLessThanOrEqual(
          parametre(a, dif - 1, 0, PARAM.TELEGRAPHE),
        );
      }
    }
  });

  it('n’est jamais raccourci par la cadence de pensée : le minuteur tourne à 60 Hz', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    entrerEtat(m, i, ETAT_FANTASSIN.VISEE, D);
    for (let n = 0; n < 23; n += 1) {
      image(m, d);
      expect(tirs(m).length).toBe(0);
      expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.VISEE);
    }
    image(m, d);
    expect(tirs(m).length).toBe(1);
  });
});

// ─── Le fantassin ───────────────────────────────────────────────────────────

describe('le fantassin', () => {
  it('marche vers un joueur hors de portée sans jamais engager', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 400);
    const xDepart = m.c.x[i]!;
    for (let n = 0; n < 30; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.MARCHE);
    expect(m.c.vx[i]).toBe(-parametre(ARCHETYPE.FANTASSIN, D, 0, PARAM.V_AVANT));
    expect(m.c.x[i]!).toBeLessThan(xDepart);
    expect(tirs(m).length).toBe(0);
  });

  it('ne tire jamais depuis l’extérieur du cadre — il entre d’abord', () => {
    // Le défaut que ce test attrape est le premier qu'on rencontre en jouant, et
    // il touche la toute première mesure du couloir : le fantassin naît quarante
    // pixels après le bord droit, sa portée d'engagement fait 168 px, et la
    // caméra tient le joueur à 192 px du bord gauche — il ne reste donc que
    // 128 px de cadre devant lui. Le fantassin s'arrêtait à sa portée, c'est-à-
    // dire **hors champ**, et le joueur mourait d'une balle sortie du néant. Le
    // réglage dit pourtant l'intention noir sur blanc : « il tire depuis le bord
    // visible, jamais hors champ ».
    const { m, d } = scene();
    joueur(m, 250);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 330); // 10 px après le bord droit
    m.s[SCA.cameraX] = 0;

    let premierTir = -1;
    let xAuTir = -1;
    for (let n = 0; n < 400 && premierTir < 0; n += 1) {
      image(m, d);
      if (tirs(m).length > 0) {
        premierTir = n;
        xAuTir = m.c.x[i]! >> 8;
      }
    }
    expect(premierTir).toBeGreaterThan(0);
    expect(xAuTir).toBeLessThanOrEqual(LARGEUR_ECRAN);
    expect(xAuTir).toBeGreaterThanOrEqual(0);
  });

  it('engage à la première pensée une fois dans la bande de tir, soit six images au plus', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    entrerEtat(m, i, ETAT_FANTASSIN.MARCHE, D);
    for (let n = 0; n < 6; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.VISEE);
  });

  it('émet trois coups aux images 24, 34 et 44, et pas un avant', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    entrerEtat(m, i, ETAT_FANTASSIN.VISEE, D);
    const chronique = new Chronique();
    for (let n = 1; n <= 60; n += 1) {
      image(m, d);
      chronique.relever(m, n);
      if (n === 53) expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.RAFALE);
      if (n === 54) expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.REPLI);
    }
    expect(chronique.images).toEqual([24, 34, 44]);
  });

  it('ne tire qu’à l’horizontale : direction 0 ou 4, jamais une diagonale', () => {
    for (const cote of [40, 300]) {
      const { m, d } = scene();
      joueur(m, cote);
      const i = ennemi(m, ARCHETYPE.FANTASSIN, 170);
      let vus = 0;
      for (let n = 0; n < 60; n += 1) {
        image(m, d);
        for (const b of tirs(m)) {
          expect(m.c.visee[b] === 0 || m.c.visee[b] === 4).toBe(true);
          vus += 1;
        }
      }
      expect(vus).toBeGreaterThan(0);
      expect(m.c.visee[i]).toBe(cote > 170 ? 0 : 4);
    }
  });

  it('ne révise jamais sa visée pendant le télégraphe — la règle de loyauté', () => {
    const { m, d } = scene();
    const j = joueur(m, 300);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 170);
    for (let n = 0; n < 12; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.VISEE);
    const figee = m.c.visee[i]!;
    expect(figee).toBe(0);
    // Le joueur passe derrière, franchement, et bien avant la fin du télégraphe.
    poserJoueur(m, j, 40);
    for (let n = 0; n < 24; n += 1) {
      image(m, d);
      expect(m.c.visee[i]).toBe(figee);
    }
    // Le tir part du mauvais côté : c'est voulu, et c'est ce qui rend le signal
    // digne d'être lu.
    expect(m.c.vx[tirs(m)[0]!]!).toBeGreaterThan(0);
  });

  it('recule douze images puis tient sa position pendant sa récupération', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    m.c.regard[i] = -1;
    entrerEtat(m, i, ETAT_FANTASSIN.REPLI, D);
    const arriere = parametre(ARCHETYPE.FANTASSIN, D, 0, PARAM.V_ARRIERE);
    for (let n = 1; n <= 12; n += 1) {
      image(m, d);
      expect(m.c.vx[i]).toBe(arriere);
    }
    for (let n = 13; n <= 16; n += 1) {
      image(m, d);
      expect(m.c.vx[i]).toBe(0);
    }
  });

  it('boucle en 127 à 137 images entre deux débuts de rafale', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    const debuts: number[] = [];
    let avant = m.c.etat[i]!;
    for (let n = 0; n < 500; n += 1) {
      image(m, d);
      const e = m.c.etat[i]!;
      if (e !== avant && e === ETAT_FANTASSIN.RAFALE) debuts.push(n);
      avant = e;
    }
    expect(debuts.length).toBeGreaterThanOrEqual(2);
    const periode = debuts[1]! - debuts[0]!;
    // 24 + 30 + 28 + 45 = 127 images, plus au plus deux latences de pensée : la
    // cadence à 10 Hz ne peut qu'allonger le cycle, jamais le raccourcir.
    expect(periode).toBeGreaterThanOrEqual(127);
    expect(periode).toBeLessThanOrEqual(137);
  });

  it('en variante sentinelle, ne quitte jamais son poste et tire quand même', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200, 3);
    const xDepart = m.c.x[i]!;
    const chronique = new Chronique();
    for (let n = 0; n < 120; n += 1) {
      image(m, d);
      chronique.relever(m, n);
    }
    expect(parametre(ARCHETYPE.FANTASSIN, D, 3, PARAM.V_AVANT)).toBe(0);
    expect(m.c.x[i]).toBe(xDepart);
    expect(chronique.images.length).toBeGreaterThan(0);
  });

  it('meurt en dix-huit images, hurtbox et hitbox nulles dès la première', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    expect(m.c.pv[i]).toBe(10);
    expect(hauteurHurt(m, i)).toBe(26);
    m.c.pv[i] = 0;
    m.c.drapeaux[i] = m.c.drapeaux[i]! | DRAPEAU.MORT;
    image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_FANTASSIN.MORT);
    expect(hauteurHurt(m, i)).toBe(0);
    expect(lireBoite(m, i, HIT, m.boitesLues, 0)).toBe(false);
    for (let n = 2; n <= 17; n += 1) {
      image(m, d);
      expect(m.c.genre[i]).toBe(GENRE.ENNEMI);
    }
    image(m, d);
    expect(m.c.genre[i]).toBe(GENRE.LIBRE);
  });

  it('libère son emplacement dès qu’il sort du cadre par la gauche', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const purge = parametre(ARCHETYPE.FANTASSIN, D, 0, PARAM.PURGE);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    m.c.x[i] = fx(-purge - 1);
    image(m, d);
    expect(m.c.genre[i]).toBe(GENRE.LIBRE);
  });

  it('libère son emplacement quand il tombe dans le vide (P0 : un verrou qui ne se rouvre jamais)', () => {
    // Le bas de la carte est mortel pour le joueur depuis `dansLeVide` ; il ne
    // l'était pas pour un ennemi, qui tombait indéfiniment tout en tenant le
    // verrou de sa vague. On le pose sous la dernière rangée de tuiles, en
    // chute : à l'image suivante l'emplacement est rendu.
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    m.c.drapeaux[i] = m.c.drapeaux[i]! & ~DRAPEAU.AU_SOL;
    m.c.y[i] = fx(d.hauteurTuiles * 16);
    image(m, d);
    expect(m.c.genre[i]).toBe(GENRE.LIBRE);
  });

  it('ne meurt pas d’être en l’air au-dessus de la carte : seul le vide du bas tue', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.FANTASSIN, 200);
    m.c.drapeaux[i] = m.c.drapeaux[i]! & ~DRAPEAU.AU_SOL;
    m.c.y[i] = fx(SOL_PX - 40);
    image(m, d);
    expect(m.c.genre[i]).toBe(GENRE.ENNEMI);
    expect(m.c.etat[i]).not.toBe(etatMortDe(ARCHETYPE.FANTASSIN));
  });
});

// ─── Le guetteur ────────────────────────────────────────────────────────────

describe('le guetteur', () => {
  it('reste tapi hors de portée d’éveil, hurtbox basse', () => {
    const { m, d } = scene();
    joueur(m, 20);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 220);
    for (let n = 0; n < 30; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_GUETTEUR.TAPI);
    expect(hauteurHurt(m, i)).toBe(12);
    expect(m.c.pv[i]).toBe(30);
  });

  it('reste tapi tant qu’il est hors du cadre, même à portée d’éveil', () => {
    // Sa portée d'éveil fait 176 px, soit plus que ce que le joueur voit devant
    // lui quand la caméra le tient à son ancre droite. Un guetteur qui se dresse
    // hors champ est une balle qui arrive sans tireur.
    const { m, d } = scene();
    const j = joueur(m, 250);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 400); // 80 px après le bord droit
    m.s[SCA.cameraX] = 0;
    for (let n = 0; n < 30; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_GUETTEUR.TAPI);
    expect(tirs(m).length).toBe(0);

    // La caméra avance : il entre dans le cadre, et alors seulement il s'éveille.
    m.s[SCA.cameraX] = fx(150);
    poserJoueur(m, j, 400);
    for (let n = 0; n < 30; n += 1) image(m, d);
    expect(m.c.etat[i]).not.toBe(ETAT_GUETTEUR.TAPI);
  });

  it('offre une cible deux fois plus haute à l’image même où il annonce son tir', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 220);
    const basse = hauteurHurt(m, i);
    let hauteAuChangement = -1;
    for (let n = 0; n < 6; n += 1) {
      image(m, d);
      if (m.c.etat[i] === ETAT_GUETTEUR.VISEE && hauteAuChangement < 0) {
        hauteAuChangement = hauteurHurt(m, i);
      }
    }
    expect(m.c.etat[i]).toBe(ETAT_GUETTEUR.VISEE);
    expect(basse).toBe(12);
    expect(hauteAuChangement).toBe(20);
    // Lire le télégraphe est **récompensé** : la cible offerte n'est pas la même.
    expect(hauteAuChangement).toBeGreaterThan(basse);
  });

  it('tient trente images de télégraphe, puis tire en diagonale descendante', () => {
    for (const cote of [40, 300]) {
      const { m, d } = scene();
      joueur(m, cote);
      const i = ennemi(m, ARCHETYPE.GUETTEUR, 170);
      entrerEtat(m, i, ETAT_GUETTEUR.VISEE, D);
      for (let n = 0; n < 29; n += 1) {
        image(m, d);
        expect(tirs(m).length).toBe(0);
      }
      image(m, d);
      const t = tirs(m);
      expect(t.length).toBe(1);
      expect(m.c.visee[t[0]!]).toBe(cote > 170 ? 7 : 5);
      // La diagonale **descend** : c'est elle qui rend le perchoir dangereux au
      // sol et son pied parfaitement sûr.
      expect(m.c.vy[t[0]!]!).toBeGreaterThan(0);
      void i;
    }
  });

  it('en variante tourelle, encaisse soixante et tire deux coups espacés de douze', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 200, 3);
    expect(m.c.pv[i]).toBe(60);
    entrerEtat(m, i, ETAT_GUETTEUR.VISEE, D);
    const chronique = new Chronique();
    for (let n = 1; n <= 60; n += 1) {
      image(m, d);
      chronique.relever(m, n);
    }
    expect(chronique.images).toEqual([30, 42]);
  });

  it('se rendort quand le joueur s’éloigne pendant sa récupération', () => {
    const { m, d } = scene();
    const j = joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 200);
    entrerEtat(m, i, ETAT_GUETTEUR.RECUPERATION, D);
    poserJoueur(m, j, 10);
    for (let n = 0; n < 120; n += 1) image(m, d);
    expect(m.c.etat[i]).toBe(ETAT_GUETTEUR.TAPI);
  });

  it('reprend un télégraphe si le joueur est encore là après la récupération', () => {
    const { m, d } = scene();
    joueur(m, 100);
    const i = ennemi(m, ARCHETYPE.GUETTEUR, 200);
    entrerEtat(m, i, ETAT_GUETTEUR.RECUPERATION, D);
    for (let n = 0; n < 120; n += 1) image(m, d);
    expect(m.c.etat[i]).not.toBe(ETAT_GUETTEUR.TAPI);
  });

  it('ne tire jamais au hasard : deux exécutions identiques sont bit-identiques', () => {
    const trace = (): number => {
      const { m, d } = scene();
      joueur(m, 100);
      ennemi(m, ARCHETYPE.GUETTEUR, 220);
      for (let n = 0; n < 200; n += 1) image(m, d);
      return empreinte(m);
    };
    expect(trace()).toBe(trace());
  });
});

// ─── Le télégraphe passe par le pantin, jamais par un effet ─────────────────

describe('la pose du télégraphe', () => {
  it('donne à chaque état sa pose nommée', () => {
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.MARCHE, 0)).toBe(
      POSE_ENNEMI.FANTASSIN_MARCHE,
    );
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.VISEE, 0)).toBe(
      POSE_ENNEMI.FANTASSIN_EPAULE,
    );
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.RAFALE, 0)).toBe(
      POSE_ENNEMI.FANTASSIN_TIR,
    );
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.REPLI, 20)).toBe(
      POSE_ENNEMI.FANTASSIN_REPLI,
    );
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.MORT, 0)).toBe(
      POSE_ENNEMI.FANTASSIN_CHUTE,
    );
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.TAPI, 0)).toBe(
      POSE_ENNEMI.GUETTEUR_ENFOUI,
    );
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.TAPI, 20)).toBe(POSE_ENNEMI.GUETTEUR_TAPI);
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.VISEE, 0)).toBe(
      POSE_ENNEMI.GUETTEUR_BRAS_TENDU,
    );
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.TIR, 0)).toBe(POSE_ENNEMI.GUETTEUR_TIR);
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.MORT, 0)).toBe(POSE_ENNEMI.GUETTEUR_CHUTE);
  });

  it('donne une pose valide à chaque couple (archétype, état)', () => {
    for (let a = 0; a < NB_ETATS.length; a += 1) {
      for (let e = 0; e < NB_ETATS[a]!; e += 1) {
        const p = poseEnnemi(a, e, 0);
        expect(p).toBeGreaterThanOrEqual(0);
        expect(p).toBeLessThan(NB_POSES_ENNEMI);
      }
    }
  });

  it('sépare la silhouette du télégraphe de celle du repos', () => {
    expect(poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.VISEE, 0)).not.toBe(
      poseEnnemi(ARCHETYPE.FANTASSIN, ETAT_FANTASSIN.MARCHE, 0),
    );
    expect(poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.VISEE, 0)).not.toBe(
      poseEnnemi(ARCHETYPE.GUETTEUR, ETAT_GUETTEUR.TAPI, 20),
    );
  });
});

// ─── Le bassin ──────────────────────────────────────────────────────────────

describe('la boucle', () => {
  it('n’écrit rien dans les emplacements qui ne sont pas des ennemis', () => {
    const { m, d } = scene();
    const j = joueur(m, 100);
    const avant = m.c.x[j]!;
    ennemi(m, ARCHETYPE.FANTASSIN, 200);
    for (let n = 0; n < 40; n += 1) avancerEnnemis(m, d, D);
    expect(m.c.x[j]).toBe(avant);
    expect(m.c.etat[j]).toBe(0);
  });

  it('rend un identifiant vivant, porteur de son archétype et de sa variante', () => {
    const { m } = scene();
    const id = creerEnnemi(m, ARCHETYPE.GUETTEUR, 200, SOL_PX, 1, -1, 200, 3, 1, D);
    expect(estVivant(m, id)).toBe(true);
    const i = indexDe(id);
    expect(archetypeDe(m, i)).toBe(ARCHETYPE.GUETTEUR);
    expect(m.c.variante[i]).toBe(1);
    expect(m.c.etat[i]).toBe(ETAT_GUETTEUR.TAPI);
  });
});
