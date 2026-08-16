import { describe, expect, it } from 'vitest';
import { COUCHE_COLLISION, SILHOUETTE, resoudreCombat } from './combat.js';
import { EVENEMENT, type FileEvenements } from './contrat.js';
import { creerDecor, poserSegment, type Decor } from './decor.js';
import {
  creerEntite,
  creerMonde,
  DRAPEAU,
  GENRE,
  indexDe,
  SCA,
  type Monde,
} from './entites.js';
import { fx } from './fixe.js';
import {
  creerFileEvenements,
  cumulerTrauma,
  DECALAGE_CLIGNOTEMENT,
  decroitreTrauma,
  GEL_MORT,
  GEL_TOUCHE,
  geler,
  joueurVisible,
  pasImpact,
  pousser,
  premierContactNuisible,
  TRAUMA_DECROISSANCE,
  TRAUMA_MAX,
  TRAUMA_MORT_JOUEUR,
  viderFile,
} from './impact.js';
import {
  CHAMP,
  creerJoueur,
  creerJoueurs,
  entiteDe,
  ETAT,
  gelDuJoueur,
  IMAGES_MORT,
  IMAGES_TOUCHE,
  lire,
  pasJoueur,
  V_POP_MORT,
  VIES_INITIALES,
  type Joueurs,
} from './joueur.js';
import { INVULN_REAPPARITION, UN } from './reglages.js';

// ─── L'échafaudage ──────────────────────────────────────────────────────────

interface Scene {
  m: Monde;
  d: Decor;
  jo: Joueurs;
  file: FileEvenements;
}

function plaine(): Scene {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 40);
  const m = creerMonde(1);
  const jo = creerJoueurs();
  creerJoueur(m, jo, 0, fx(100), fx(160));
  return { m, d, jo, file: creerFileEvenements(64) };
}

/** Un fantassin posé où on le demande. Sa `hit` est son corps. */
function fantassin(s: Scene, xPx: number): number {
  const i = indexDe(creerEntite(s.m, GENRE.ENNEMI, fx(xPx), fx(160)));
  s.m.c.anim[i] = SILHOUETTE.FANTASSIN;
  s.m.c.couche[i] = COUCHE_COLLISION.ENNEMI;
  s.m.c.masque[i] = COUCHE_COLLISION.JOUEUR;
  s.m.c.degats[i] = 1;
  s.m.c.pv[i] = 3;
  s.m.c.regard[i] = 1;
  return i;
}

function image(s: Scene, motImage = 0): void {
  pasJoueur(s.m, s.d, s.jo, 0, motImage);
  pasImpact(s.m, s.jo, 0, s.file);
  s.m.s[SCA.numeroImage] = s.m.s[SCA.numeroImage]! + 1;
}

function stabiliser(s: Scene): void {
  for (let k = 0; k < 4; k += 1) image(s);
}

// ─── La file d'événements ───────────────────────────────────────────────────

describe('la file d’événements', () => {
  it('se remplit en place et se vide d’un entier', () => {
    const f = creerFileEvenements(4);
    expect(pousser(f, EVENEMENT.tir, 10, 20, 30)).toBe(true);
    expect(f.nb).toBe(1);
    expect(f.type[0]).toBe(EVENEMENT.tir);
    expect(f.x[0]).toBe(10);
    viderFile(f);
    expect(f.nb).toBe(0);
  });

  it('perd un bruitage plutôt que d’interrompre la simulation', () => {
    const f = creerFileEvenements(2);
    expect(pousser(f, EVENEMENT.tir, 0, 0, 0)).toBe(true);
    expect(pousser(f, EVENEMENT.tir, 0, 0, 0)).toBe(true);
    expect(pousser(f, EVENEMENT.tir, 0, 0, 0)).toBe(false);
    expect(f.nb).toBe(2);
  });

  it('borne la force sur un octet', () => {
    const f = creerFileEvenements(2);
    pousser(f, EVENEMENT.mort, 0, 0, 999);
    pousser(f, EVENEMENT.mort, 0, 0, -5);
    expect(f.force[0]).toBe(255);
    expect(f.force[1]).toBe(0);
  });
});

// ─── Le hitstop ─────────────────────────────────────────────────────────────

describe('le hitstop', () => {
  it('est un compteur dans la simulation, en numéro d’image absolu', () => {
    const s = plaine();
    const i = fantassin(s, 400);
    s.m.s[SCA.numeroImage] = 100;
    geler(s.m, i, GEL_TOUCHE);
    expect(s.m.c.gelJusqua[i]).toBe(100 + GEL_TOUCHE);
    // Il ne raccourcit jamais un gel en cours : deux coups dans la même image
    // ne doivent pas réveiller la victime plus tôt que le premier.
    geler(s.m, i, 1);
    expect(s.m.c.gelJusqua[i]).toBe(100 + GEL_TOUCHE);
  });

  it('fige l’agresseur et jamais le joueur', () => {
    const s = plaine();
    stabiliser(s);
    const a = fantassin(s, 100);
    const agresseur = pasImpact(s.m, s.jo, 0, s.file);
    expect(agresseur).toBe(a);
    expect(s.m.c.gelJusqua[a]! - s.m.s[SCA.numeroImage]!).toBe(GEL_MORT);
    // L'invariant du domaine : le joueur ne se fige jamais.
    expect(gelDuJoueur(s.m, s.jo, 0)).toBe(0);
    expect(s.m.c.gelJusqua[entiteDe(s.jo, 0)]).toBe(0);
  });
});

// ─── La détection ───────────────────────────────────────────────────────────

describe('la détection de contact', () => {
  it('rend le premier agresseur par index croissant, jamais un autre ordre', () => {
    const s = plaine();
    stabiliser(s);
    const tard = fantassin(s, 100);
    const tot = fantassin(s, 100);
    // Les deux chevauchent ; c'est le plus petit index qui gagne, et il ne
    // dépend ni de l'ordre d'allocation ni d'une table de hachage.
    expect(Math.min(tard, tot)).toBe(premierContactNuisible(s.m, entiteDe(s.jo, 0)));
  });

  it('ne voit rien quand rien ne chevauche', () => {
    const s = plaine();
    stabiliser(s);
    fantassin(s, 300);
    expect(premierContactNuisible(s.m, entiteDe(s.jo, 0))).toBe(-1);
  });

  it('ne voit plus rien dès que le joueur est touché', () => {
    const s = plaine();
    stabiliser(s);
    fantassin(s, 100);
    pasImpact(s.m, s.jo, 0, s.file);
    // Plus de silhouette, donc plus de boîte à recevoir : un cadavre en vol ne
    // se fait pas tuer une seconde fois.
    expect(s.m.c.anim[entiteDe(s.jo, 0)]).toBe(SILHOUETTE.AUCUNE);
    expect(premierContactNuisible(s.m, entiteDe(s.jo, 0))).toBe(-1);
  });

  it('sort le joueur des cibles de `resoudreCombat` pour toute la séquence', () => {
    const s = plaine();
    stabiliser(s);
    const a = fantassin(s, 100);
    pasImpact(s.m, s.jo, 0, s.file);
    const i = entiteDe(s.jo, 0);
    expect(s.m.c.invulnJusqua[i]! - s.m.s[SCA.numeroImage]!).toBe(
      IMAGES_TOUCHE + IMAGES_MORT + INVULN_REAPPARITION,
    );
    // La boucle de combat ne doit pas le tuer une seconde fois pendant qu'il
    // meurt : deux autorités sur les dégâts du joueur, ce serait une de trop.
    const pvAvant = s.m.c.pv[i]!;
    resoudreCombat(s.m);
    expect(s.m.c.pv[i]).toBe(pvAvant);
    expect(s.m.c.drapeaux[i]! & DRAPEAU.MORT).toBe(0);
    expect(a).toBeGreaterThanOrEqual(0);
  });
});

// ─── L'invulnérabilité, aux bornes ──────────────────────────────────────────

describe('l’invulnérabilité', () => {
  it('protège encore à une, plus du tout à zéro', () => {
    // La borne, nue : le compteur est décrémenté à l'étape 2, testé à l'étape
    // 11. À deux, il descend à un et protège ; à un, il descend à zéro et ne
    // protège plus. Une durée en millisecondes ne se testerait pas ainsi.
    const deux = plaine();
    stabiliser(deux);
    fantassin(deux, 100);
    deux.jo.mots[CHAMP.INVULN * 2] = 2;
    image(deux);
    expect(lire(deux.jo, CHAMP.INVULN, 0)).toBe(1);
    expect(deux.m.c.etat[entiteDe(deux.jo, 0)]).not.toBe(ETAT.TOUCHE);

    const un = plaine();
    stabiliser(un);
    fantassin(un, 100);
    un.jo.mots[CHAMP.INVULN * 2] = 1;
    image(un);
    expect(lire(un.jo, CHAMP.INVULN, 0)).toBe(0);
    expect(un.m.c.etat[entiteDe(un.jo, 0)]).toBe(ETAT.TOUCHE);
  });

  it('dure cent vingt images à la réapparition', () => {
    const s = plaine();
    stabiliser(s);
    fantassin(s, 100);
    image(s);
    expect(s.m.c.etat[entiteDe(s.jo, 0)]).toBe(ETAT.TOUCHE);
    expect(s.m.c.vy[entiteDe(s.jo, 0)]).not.toBe(0);
    for (let k = 0; k < IMAGES_TOUCHE + IMAGES_MORT; k += 1) image(s);
    expect(s.m.c.etat[entiteDe(s.jo, 0)]).toBe(ETAT.REPOS);
    expect(lire(s.jo, CHAMP.INVULN, 0)).toBe(INVULN_REAPPARITION);
    expect(lire(s.jo, CHAMP.VIES, 0)).toBe(VIES_INITIALES - 1);
  });

  it('clignote par blocs de quatre, quinze fois de chaque', () => {
    const s = plaine();
    let visibles = 0;
    let invisibles = 0;
    for (let n = INVULN_REAPPARITION; n > 0; n -= 1) {
      s.jo.mots[CHAMP.INVULN * 2] = n;
      if (joueurVisible(s.jo, 0)) visibles += 1;
      else invisibles += 1;
    }
    expect(visibles).toBe(60);
    expect(invisibles).toBe(60);
    expect(DECALAGE_CLIGNOTEMENT).toBe(2);
    // Un décalage de deux bits, pas un modulo : la règle est exacte partout, y
    // compris là où le modulo d'un entier signé ne l'est pas.
    s.jo.mots[CHAMP.INVULN * 2] = 0;
    expect(joueurVisible(s.jo, 0)).toBe(true);
  });
});

// ─── La mort ────────────────────────────────────────────────────────────────

describe('le coup encaissé', () => {
  it('lance le soubresaut, coupe la course et pousse l’événement', () => {
    const s = plaine();
    stabiliser(s);
    fantassin(s, 100);
    viderFile(s.file);
    pasImpact(s.m, s.jo, 0, s.file);
    const i = entiteDe(s.jo, 0);
    expect(s.m.c.vy[i]).toBe(V_POP_MORT);
    expect(s.m.c.vx[i]).toBe(0);
    expect(s.file.nb).toBe(2);
    expect(s.file.type[0]).toBe(EVENEMENT.mort);
    expect(s.file.force[0]).toBe(TRAUMA_MORT_JOUEUR);
  });

  it('tue le projectile qui l’a porté, mais pas l’ennemi au contact', () => {
    const balle = plaine();
    stabiliser(balle);
    const b = indexDe(creerEntite(balle.m, GENRE.TIR_ENNEMI, fx(100), fx(150)));
    balle.m.c.anim[b] = SILHOUETTE.BALLE_ENNEMIE;
    balle.m.c.couche[b] = COUCHE_COLLISION.TIR_ENNEMI;
    balle.m.c.masque[b] = COUCHE_COLLISION.JOUEUR;
    balle.m.c.regard[b] = 1;
    expect(pasImpact(balle.m, balle.jo, 0, balle.file)).toBe(b);
    expect(balle.m.c.drapeaux[b]! & DRAPEAU.MORT).not.toBe(0);

    const corps = plaine();
    stabiliser(corps);
    const a = fantassin(corps, 100);
    pasImpact(corps.m, corps.jo, 0, corps.file);
    // Un ennemi traverse sa victime ; seul un projectile meurt sur elle.
    expect(corps.m.c.drapeaux[a]! & DRAPEAU.MORT).toBe(0);
  });

  it('ne se déclenche pas deux fois pendant la même mort', () => {
    const s = plaine();
    stabiliser(s);
    fantassin(s, 100);
    expect(pasImpact(s.m, s.jo, 0, s.file)).toBeGreaterThanOrEqual(0);
    expect(pasImpact(s.m, s.jo, 0, s.file)).toBe(-1);
  });
});

// ─── Le traumatisme ─────────────────────────────────────────────────────────

describe('le traumatisme', () => {
  it('s’éteint en vingt-six images depuis une demi-secousse', () => {
    expect(TRAUMA_DECROISSANCE).toBe(5);
    let t = TRAUMA_MORT_JOUEUR;
    let n = 0;
    while (t > 0 && n < 200) {
      t = decroitreTrauma(t);
      n += 1;
    }
    expect(n).toBe(26);
  });

  it('se cumule et se borne à un', () => {
    expect(TRAUMA_MAX).toBe(UN);
    let t = 0;
    for (let k = 0; k < 10; k += 1) t = cumulerTrauma(t, TRAUMA_MORT_JOUEUR);
    expect(t).toBe(TRAUMA_MAX);
  });
});
