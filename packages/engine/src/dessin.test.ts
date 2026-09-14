/**
 * Les tests de la liste de dessin.
 *
 * Ils ne vérifient pas que le jeu est beau — ils vérifient les cinq promesses
 * que le contrat fait au rendu, et dont chacune, si elle tombe, replace un
 * calcul dans le client : pixels entiers, caméra soustraite, tri par couche,
 * hors-champ écarté, zéro allocation.
 */

import { describe, expect, it } from 'vitest';

import { BIT, COUCHE, FORME, NB_COUCHES } from './contrat.js';
import {
  COULEUR_COULEE,
  HAUTEUR_COULEE,
  NB_BANDES_CIEL,
  NB_BANDES_COULEE,
  NB_PLANS,
  decalPlanX,
  decalageCoulee,
} from './fond.js';
import { camXPartie, creerPartie, pas } from './pas.js';
import { cameraYPx } from './camera.js';
import { COULEUR, NB_COULEURS } from './palette.js';
import { CHAMP, ETAT, ecrire, entiteDe, lire } from './joueur.js';
import { GENRE, SCA, creerEntite, indexDe } from './entites.js';
import { ARCHETYPE, creerEnnemi, ETAT_FANTASSIN } from './ennemis.js';
import { GEL_TOUCHE, SILHOUETTE } from './combat.js';
import {
  PHASE_CROISSANCE_SOUFFLE,
  PHASE_HALO_SOUFFLE,
  RAYON_SOUFFLE,
  VIE_SOUFFLE,
  emettreSouffle,
} from './tir.js';
import { geler, RALLONGE_FLASH } from './impact.js';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN, SUB, UN } from './reglages.js';
import {
  CAPACITE_DESSIN,
  MARGE_CHAMP,
  construireListe,
  creerListeDessin,
} from './dessin.js';
import type { Partition } from './partition.js';

/** Un couloir plat et nu : un sol, aucune mesure. Le décor minimal qui tienne. */
const PLAT: Partition = {
  id: 'plat',
  largeurPx: 1600,
  decor: {
    id: 'plat',
    largeurPx: 1600,
    hauteurPx: 180,
    sol: [[0, 1600, 160]],
    blocs: [],
    deco: [],
  },
  mesures: [],
} as unknown as Partition;

const RIEN = Int32Array.of(0, 0);

/** Les indices `[début, fin)` d'une couche dans la liste. */
function bornes(l: ReturnType<typeof creerListeDessin>, c: number): [number, number] {
  const debut = l.debutCouche[c]!;
  const fin = c + 1 < NB_COUCHES ? l.debutCouche[c + 1]! : l.nb;
  return [debut, fin];
}

describe('la forme de la liste', () => {
  it('remplit les douze bornes, croissantes, et se referme sur `nb`', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    pas(p, RIEN);
    construireListe(p, l);

    expect(l.debutCouche.length).toBe(NB_COUCHES);
    expect(l.debutCouche[0]).toBe(0);
    for (let c = 1; c < NB_COUCHES; c += 1) {
      expect(l.debutCouche[c]!, `borne ${c}`).toBeGreaterThanOrEqual(l.debutCouche[c - 1]!);
    }
    expect(l.debutCouche[NB_COUCHES - 1]!).toBeLessThanOrEqual(l.nb);
  });

  it('n’alloue rien : les huit tampons survivent à cent listes', () => {
    // C'est *la* promesse du contrat. Une liste fraîche par image, c'est
    // trente-six mille allocations par seconde, et le ramasse-miettes qui va
    // avec — c'est-à-dire un hoquet de rendu toutes les quelques secondes.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const avant = [l.forme, l.x, l.y, l.largeur, l.hauteur, l.angle, l.couleur, l.alpha];
    for (let n = 0; n < 100; n += 1) {
      pas(p, RIEN);
      construireListe(p, l);
    }
    const apres = [l.forme, l.x, l.y, l.largeur, l.hauteur, l.angle, l.couleur, l.alpha];
    for (let k = 0; k < avant.length; k += 1) expect(apres[k]).toBe(avant[k]);
  });

  it('remet `nb` à zéro : deux constructions du même état donnent la même liste', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    pas(p, RIEN);
    construireListe(p, l);
    const nb = l.nb;
    const copie = l.x.slice(0, nb);
    construireListe(p, l);
    expect(l.nb).toBe(nb);
    expect(l.x.slice(0, nb)).toEqual(copie);
  });

  it('reste sous sa capacité sur une image chargée', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    // Vingt ennemis au milieu de l'écran : bien au-delà de ce que la partition
    // fait jamais tenir dans un cadre.
    for (let k = 0; k < 20; k += 1) {
      creerEnnemi(p, ARCHETYPE.FANTASSIN, 40 + k * 12, 160, 0, 1, 0, 0, -1, 3);
    }
    pas(p, RIEN);
    construireListe(p, l);
    expect(l.nb).toBeGreaterThan(20);
    expect(l.nb).toBeLessThan(CAPACITE_DESSIN);
  });
});

describe('les pixels d’écran', () => {
  it('n’émet que des entiers, et que des indices de palette valides', () => {
    const p = creerPartie(PLAT, 7);
    const l = creerListeDessin();
    creerEnnemi(p, ARCHETYPE.FANTASSIN, 120, 160, 0, -1, 120, 0, -1, 3);
    for (let n = 0; n < 30; n += 1) pas(p, RIEN);
    construireListe(p, l);

    expect(l.nb).toBeGreaterThan(0);
    for (let i = 0; i < l.nb; i += 1) {
      expect(Number.isInteger(l.x[i]!)).toBe(true);
      expect(Number.isInteger(l.y[i]!)).toBe(true);
      expect(l.largeur[i]!).toBeGreaterThan(0);
      expect(l.hauteur[i]!).toBeGreaterThan(0);
      expect(l.angle[i]!).toBeGreaterThanOrEqual(0);
      expect(l.angle[i]!).toBeLessThan(256);
      // `couleur % 12` choisit la teinte, `couleur / 12` le palier d'ombre. Les
      // paliers sont **réservés au décor** : aucune entité n'est jamais émise à
      // un palier différent de zéro, et c'est ce qui rend l'écart entité/décor
      // indestructible par un réglage — assombrir ne peut que l'augmenter.
      expect(l.couleur[i]!).toBeLessThan(256);
      if (i >= l.debutCouche[COUCHE.ramassables]!) {
        expect(l.couleur[i]!, `commande d’entité ${i} à un palier`).toBeLessThan(NB_COULEURS);
      }
      expect(l.forme[i]! === FORME.quad || l.forme[i]! === FORME.disque).toBe(true);
    }
  });

  it('soustrait la caméra : le joueur se dessine là où l’écran le montre', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const i = entiteDe(p.joueurs, 0);
    for (let n = 0; n < 200; n += 1) pas(p, Int32Array.of(1, 0)); // droite tenue
    construireListe(p, l);

    const xEcran = (p.c.x[i]! >> SUB) - camXPartie(p);
    const yEcran = (p.c.y[i]! >> SUB) - cameraYPx(p);
    expect(camXPartie(p)).toBeGreaterThan(0); // la caméra a bien bougé

    const [debut, fin] = bornes(l, COUCHE.joueur);
    expect(fin).toBeGreaterThan(debut);
    for (let k = debut; k < fin; k += 1) {
      // Tout le pantin tient dans sa boîte visuelle autour des pieds.
      expect(Math.abs(l.x[k]! - xEcran)).toBeLessThanOrEqual(MARGE_CHAMP);
      expect(Math.abs(l.y[k]! - yEcran)).toBeLessThanOrEqual(MARGE_CHAMP);
    }
  });

  it('écarte le hors-champ : un ennemi loin derrière ne coûte pas un sprite', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, 1200, 160, 0, -1, 1200, 0, -1, 3);
    expect(id).toBeGreaterThanOrEqual(0);
    p.c.etat[indexDe(id)] = ETAT_FANTASSIN.MARCHE;
    construireListe(p, l);
    const [debut, fin] = bornes(l, COUCHE.ennemis);
    expect(fin - debut).toBe(0);
  });

  it('ne laisse aucune commande entièrement hors du cadre', () => {
    const p = creerPartie(PLAT, 3);
    const l = creerListeDessin();
    creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, -1, 100, 0, -1, 3);
    for (let n = 0; n < 20; n += 1) pas(p, RIEN);
    construireListe(p, l);
    for (let i = 0; i < l.nb; i += 1) {
      expect(l.x[i]! + l.largeur[i]! + MARGE_CHAMP).toBeGreaterThanOrEqual(0);
      expect(l.x[i]! - MARGE_CHAMP).toBeLessThanOrEqual(LARGEUR_ECRAN);
      expect(l.y[i]! + l.hauteur[i]! + MARGE_CHAMP).toBeGreaterThanOrEqual(0);
      expect(l.y[i]! - MARGE_CHAMP).toBeLessThanOrEqual(HAUTEUR_ECRAN);
    }
  });
});

describe('l’ordre de dessin', () => {
  it('émet le décor avant les ennemis, les ennemis avant le joueur, ses tueurs après lui', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, -1, 100, 0, -1, 3);
    const b = indexDe(creerEntite(p, GENRE.TIR_ENNEMI, 60 * UN, 150 * UN));
    p.c.anim[b] = SILHOUETTE.BALLE_ENNEMIE;
    p.c.regard[b] = 1;
    construireListe(p, l);

    expect(l.debutCouche[COUCHE.decor]!).toBeLessThan(l.debutCouche[COUCHE.ennemis]!);
    expect(l.debutCouche[COUCHE.ennemis]!).toBeLessThan(l.debutCouche[COUCHE.joueur]!);
    // La règle de lisibilité du contrat : ce qui tue passe au-dessus de ce qui
    // vit. Dans un jeu où l'on meurt en un coup, ne pas voir la balle est le
    // seul défaut impardonnable.
    expect(l.debutCouche[COUCHE.joueur]!).toBeLessThan(l.debutCouche[COUCHE.projectilesEnnemis]!);
  });

  it('remplit les trois couches de fond avec cinq plans, et le ciel avec six bandes', () => {
    // Elles sortaient **vides**, au motif que l'arrondi appartenait au rendu.
    // `camera.ts` publie la caméra en Q24.8 avant arrondi : le moteur a tout ce
    // qu'il faut pour plancher-arrondir plan par plan lui-même, et il le fait.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    construireListe(p, l);

    // À l'image 0, la coulée du geste 1 est encore tout entière au-dessus de la
    // première ligne : le ciel ne compte que ses six bandes. Le test suivant
    // prend le relais pour les images où elle est dans le cadre.
    const [dc, fc] = bornes(l, COUCHE.ciel);
    expect(p.s[SCA.numeroImage]!).toBe(0);
    expect(fc - dc).toBe(NB_BANDES_CIEL);

    let plans = 0;
    for (const c of [COUCHE.fond3, COUCHE.fond2, COUCHE.fond1]) {
      const [debut, fin] = bornes(l, c);
      expect(fin - debut, `couche ${c}`).toBeGreaterThan(0);
      plans += fin - debut;
    }
    // Six quads de crête, neuf mâts, quatorze dalles, sept haubans, sept
    // balises : le fond entier tient sous cinquante commandes.
    expect(plans).toBeGreaterThan(30);
    expect(plans).toBeLessThanOrEqual(50);
  });

  it('la coulée du geste 1 entre dans le ciel, et descend d’une image à l’autre', () => {
    // `fond.test.ts` tient la fonction ; celui-ci tient le **branchement**.
    // Sans lui, retirer `ciel(l, image)` de `construireListe` laisserait les
    // trois tests de la coulée verts et le cadre parfaitement immobile.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();

    // Deux cents images : la nappe est alors tout entière dans le cadre — haut
    // à la ligne 66, bas à la 102 sur 180 — donc aucune de ses trois bandes
    // n'est découpée au cadre et le compte est franc.
    for (let n = 0; n < 200; n += 1) pas(p, RIEN);
    construireListe(p, l);
    const [dc, fc] = bornes(l, COUCHE.ciel);
    expect(fc - dc).toBe(NB_BANDES_CIEL + NB_BANDES_COULEE);

    // Les trois bandes viennent après les six du gradient : le dégradé du ciel
    // reste dessous, la nappe passe par-dessus, et les plans par-dessus elle.
    for (let b = 0; b < NB_BANDES_COULEE; b += 1) {
      const k = dc + NB_BANDES_CIEL + b;
      expect(l.couleur[k]!, `bande ${b}`).toBe(COULEUR_COULEE[b]!);
      expect(l.hauteur[k]!, `bande ${b}`).toBe(HAUTEUR_COULEE);
      expect(l.largeur[k]!, `bande ${b}`).toBe(LARGEUR_ECRAN);
      expect(l.y[k]!, `bande ${b}`).toBe(decalageCoulee(200) + b * HAUTEUR_COULEE);
    }

    // Soixante images plus tard, la même nappe est plus bas. C'est la seule
    // chose qui bouge ici : la manette est restée à zéro tout du long.
    const hautAvant = l.y[dc + NB_BANDES_CIEL]!;
    for (let n = 0; n < 60; n += 1) pas(p, RIEN);
    construireListe(p, l);
    const [dc2] = bornes(l, COUCHE.ciel);
    expect(l.y[dc2 + NB_BANDES_CIEL]!).toBeGreaterThan(hautAvant);
  });

  it('fait glisser chaque plan à sa propre vitesse, et aucun aussi vite que le sol', () => {
    // C'est *la* définition de la parallaxe, et elle se lit sur la caméra
    // réelle : deux plans qui glisseraient du même nombre de pixels seraient un
    // seul plan dessiné deux fois.
    const p = creerPartie(PLAT, 1);
    const depart = p.s[SCA.cameraX]!;
    for (let n = 0; n < 200; n += 1) pas(p, Int32Array.of(1, 0)); // droite tenue
    const arrivee = p.s[SCA.cameraX]!;
    const course = (arrivee >> SUB) - (depart >> SUB);
    expect(course).toBeGreaterThan(0);

    let precedent = 0;
    for (let q = 0; q < NB_PLANS; q += 1) {
      const glisse = decalPlanX(arrivee, q) - decalPlanX(depart, q);
      expect(glisse, `plan ${q}`).toBeGreaterThan(precedent);
      // Aucun plan ne suit le sol : un plan au facteur 1 serait un avant-plan,
      // et un avant-plan cache la balle qui arrive.
      expect(glisse, `plan ${q}`).toBeLessThan(course);
      precedent = glisse;
    }
  });

  it('peint le décor en une commande par segment continu, pas une par tuile', () => {
    // Un sol plein de vingt colonnes visibles fait vingt sprites par ligne si
    // l'on émet tuile à tuile. La fusion des suites est le seul endroit où elle
    // peut se faire sans que le rendu ait à décider quoi que ce soit.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    construireListe(p, l);
    const [debut, fin] = bornes(l, COUCHE.decor);
    expect(fin - debut).toBeGreaterThan(0);
    // 320 px de large font vingt colonnes ; les lignes de sol visibles sont peu
    // nombreuses, et chacune ne coûte qu'une commande.
    expect(fin - debut).toBeLessThan(LARGEUR_ECRAN / 16);
    for (let k = debut; k < fin; k += 1) expect(l.largeur[k]!).toBeGreaterThanOrEqual(16);
  });
});

describe('le miroir', () => {
  it('nie les x locaux, et ne touche ni aux y ni aux largeurs', () => {
    // `pose()` ne prend pas la direction : aller à gauche, c'est nier les x
    // locaux à l'émission. Le test compare les deux émissions autour du pivot
    // plutôt que de relire une table miroir — il n'en existe pas.
    const droite = pantin(1);
    const gauche = pantin(-1);
    expect(gauche.length).toBe(droite.length);
    for (let k = 0; k < droite.length; k += 1) {
      const d = droite[k]!;
      const g = gauche[k]!;
      expect(g.y).toBe(d.y);
      expect(g.largeur).toBe(d.largeur);
      expect(g.hauteur).toBe(d.hauteur);
      expect(g.couleur).toBe(d.couleur);
      // Le pivot est le centre de l'arête haute : c'est *lui* qui se reflète —
      // **à un pixel près, et pas mieux**. La conversion en pixels est un
      // plancher, et `⌊−a⌋ = −⌈a⌉` : un miroir exact au pixel est impossible
      // dès que le point d'attache tombe entre deux pixels. Exiger l'égalité
      // stricte ici, c'est réclamer un arrondi symétrique — donc `| 0`, donc le
      // décalage d'un pixel à gauche de l'origine que tout le moteur interdit.
      expect(Math.abs(g.pivot + d.pivot), `pièce ${k}`).toBeLessThanOrEqual(1);
    }
  });

  /** Le pantin du joueur, tourné, ramené en coordonnées relatives à ses pieds. */
  function pantin(sens: number): {
    pivot: number;
    y: number;
    largeur: number;
    hauteur: number;
    couleur: number;
  }[] {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const i = entiteDe(p.joueurs, 0);
    pas(p, RIEN);
    ecrire(p.joueurs, CHAMP.SENS, 0, sens);
    construireListe(p, l);
    const x0 = (p.c.x[i]! >> SUB) - camXPartie(p);
    const y0 = (p.c.y[i]! >> SUB) - cameraYPx(p);
    const [debut, fin] = bornes(l, COUCHE.joueur);
    const sortie = [];
    for (let k = debut; k < fin; k += 1) {
      sortie.push({
        pivot: l.x[k]! + (l.largeur[k]! >> 1) - x0,
        y: l.y[k]! - y0,
        largeur: l.largeur[k]!,
        hauteur: l.hauteur[k]!,
        couleur: l.couleur[k]!,
      });
    }
    return sortie;
  }
});

describe('ce que la liste dit du jeu', () => {
  it('fait clignoter le joueur invulnérable, quatre images allumé, quatre éteint', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const i = entiteDe(p.joueurs, 0);
    pas(p, RIEN);
    p.c.invulnJusqua[i] = p.s[SCA.numeroImage]! + 120;

    let allumees = 0;
    let eteintes = 0;
    for (let n = 0; n < 8; n += 1) {
      pas(p, RIEN);
      p.c.invulnJusqua[i] = p.s[SCA.numeroImage]! + 120;
      construireListe(p, l);
      const [debut, fin] = bornes(l, COUCHE.joueur);
      if (fin > debut) allumees += 1;
      else eteintes += 1;
    }
    expect(allumees).toBe(4);
    expect(eteintes).toBe(4);
  });

  it('ne dessine pas un emplacement libre', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const avant = (construireListe(p, l), l.nb);
    const id = creerEntite(p, GENRE.DEBRIS, 40 * UN, 150 * UN);
    construireListe(p, l);
    expect(l.nb).toBeGreaterThan(avant);
    p.c.genre[indexDe(id)] = GENRE.LIBRE;
    construireListe(p, l);
    expect(l.nb).toBe(avant);
  });

  it('donne au joueur les couleurs du joueur, et à l’ennemi celles de l’adversaire', () => {
    // La convention de camp : le jade est au héros, le rose et le grenat à tout
    // ce qui peut tuer. Un ennemi en jade est une injustice qu'on ne voit pas.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, -1, 100, 0, -1, 3);
    pas(p, RIEN);
    construireListe(p, l);

    const [dj, fj] = bornes(l, COUCHE.joueur);
    let jade = 0;
    for (let k = dj; k < fj; k += 1) {
      if (l.couleur[k] === COULEUR.JADE || l.couleur[k] === COULEUR.JADE_SOMBRE) jade += 1;
      expect(l.couleur[k]).not.toBe(COULEUR.ROSE);
      expect(l.couleur[k]).not.toBe(COULEUR.GRENAT);
    }
    expect(jade).toBeGreaterThan(0);

    const [de, fe] = bornes(l, COUCHE.ennemis);
    expect(fe).toBeGreaterThan(de);
    for (let k = de; k < fe; k += 1) {
      expect(l.couleur[k]).not.toBe(COULEUR.JADE);
      expect(l.couleur[k]).not.toBe(COULEUR.JADE_SOMBRE);
    }
  });

  it('blanchit l’ennemi touché tant que dure son flash, puis lui rend sa couleur', () => {
    // Le troisième pied du retour de coup. La secousse dit « quelque chose s'est
    // passé » et le hitstop dit « maintenant » ; seul le flash dit **sur qui**.
    // Sans lui, deux des trois balles qu'il faut pour abattre un guetteur ne
    // désignent personne, et le joueur ne sait pas s'il vise juste.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, -1, 100, 0, -1, 3);
    const e = indexDe(id);
    pas(p, RIEN);
    geler(p, e, GEL_TOUCHE);
    construireListe(p, l);

    const [de, fe] = bornes(l, COUCHE.ennemis);
    expect(fe).toBeGreaterThan(de);
    for (let k = de; k < fe; k += 1) expect(l.couleur[k], `pièce ${k}`).toBe(COULEUR.BLANC);

    // Le flash est un état de l'image, pas une propriété de l'ennemi : passé sa
    // durée, la même entité ressort en rose sans qu'on ait rien à effacer.
    p.s[SCA.numeroImage] = p.c.gelJusqua[e]! + RALLONGE_FLASH;
    construireListe(p, l);
    const [de2, fe2] = bornes(l, COUCHE.ennemis);
    expect(fe2).toBeGreaterThan(de2);
    let blanches = 0;
    for (let k = de2; k < fe2; k += 1) if (l.couleur[k] === COULEUR.BLANC) blanches += 1;
    expect(blanches).toBe(0);
  });

  it('fait passer le flash du joueur devant son clignotement', () => {
    // Le clignotement dit « intouchable », le flash dit « je viens d'être
    // touché ». Ils durent exactement quatre images tous les deux : laisser le
    // premier gagner, c'est une mort sur deux sans aucun signal — celles qui
    // tombent dans la demi-période éteinte.
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const i = entiteDe(p.joueurs, 0);
    // Une image de la demi-période **éteinte**, celle où le pantin est omis.
    do pas(p, RIEN);
    while (((p.s[SCA.numeroImage]! >> 2) & 1) === 0);
    p.c.invulnJusqua[i] = p.s[SCA.numeroImage]! + 120;

    construireListe(p, l);
    const [avant, finAvant] = bornes(l, COUCHE.joueur);
    expect(finAvant - avant).toBe(0);

    p.c.etat[i] = ETAT.TOUCHE;
    p.c.etatDepuis[i] = p.s[SCA.numeroImage]!;
    construireListe(p, l);
    const [debut, fin] = bornes(l, COUCHE.joueur);
    expect(fin).toBeGreaterThan(debut);
    for (let k = debut; k < fin; k += 1) expect(l.couleur[k], `pièce ${k}`).toBe(COULEUR.BLANC);
  });

  it('ne dessine plus un joueur mort qu’une fois : il n’a plus de pantin en réserve', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    const i = entiteDe(p.joueurs, 0);
    pas(p, RIEN);
    ecrire(p.joueurs, CHAMP.VIES, 0, 0);
    p.c.etat[i] = ETAT.MORT;
    construireListe(p, l);
    const [debut, fin] = bornes(l, COUCHE.joueur);
    // Il tombe, mais il se dessine encore : un cadavre reste, c'est une règle
    // de jeu écrite dans `pose.ts` et non un oubli d'émission.
    expect(fin - debut).toBeGreaterThan(0);
    expect(lire(p.joueurs, CHAMP.VIES, 0)).toBe(0);
  });
});

describe('le souffle — geste 2, l’anneau de chaleur', () => {
  /** Les commandes de la couche des effets, dans l'ordre d'émission. */
  function effets(p: ReturnType<typeof creerPartie>, l: ReturnType<typeof creerListeDessin>) {
    construireListe(p, l);
    const [debut, fin] = bornes(l, COUCHE.effets);
    const sortie = [];
    for (let k = debut; k < fin; k += 1) {
      sortie.push({
        forme: l.forme[k]!, largeur: l.largeur[k]!, couleur: l.couleur[k]!, alpha: l.alpha[k]!,
        x: l.x[k]!, y: l.y[k]!,
      });
    }
    return sortie;
  }

  /** Un souffle né à l'image même, posé au milieu du cadre. */
  function souffle() {
    const p = creerPartie(PLAT, 1);
    const k = emettreSouffle(p, 160 * UN, 120 * UN);
    expect(k).toBeGreaterThanOrEqual(0);
    return { p, l: creerListeDessin(), k };
  }

  it('grandit d’image en image pendant la croissance, à partir d’un disque visible', () => {
    // Le rendu d'avant émettait la **boîte de collision**, à taille fixe : une
    // pastille de 64 px qui apparaît et disparaît d'un bloc. Un souffle qui ne
    // grandit pas ne dit pas qu'il pousse.
    const { p, l, k } = souffle();
    let precedent = 0;
    for (let age = 0; age < PHASE_CROISSANCE_SOUFFLE; age += 1) {
      p.c.minuterie[k] = VIE_SOUFFLE - age;
      const e = effets(p, l);
      expect(e.length, `âge ${age}`).toBe(1);
      expect(e[0]!.forme, `âge ${age}`).toBe(FORME.disque);
      expect(e[0]!.largeur, `âge ${age}`).toBeGreaterThan(precedent);
      expect(e[0]!.alpha, `âge ${age}`).toBe(255);
      precedent = e[0]!.largeur;
    }
    // À la dernière image de croissance, le souffle a la taille de sa boîte.
    expect(precedent).toBe(2 * (RAYON_SOUFFLE >> SUB));
  });

  it('reste au maximum pendant le halo, et s’y éteint sans jamais disparaître d’un bloc', () => {
    const { p, l, k } = souffle();
    const plein = 2 * (RAYON_SOUFFLE >> SUB);
    let precedent = 256;
    for (let age = PHASE_CROISSANCE_SOUFFLE; age < VIE_SOUFFLE; age += 1) {
      p.c.minuterie[k] = VIE_SOUFFLE - age;
      const e = effets(p, l);
      expect(e.length, `âge ${age}`).toBe(1);
      expect(e[0]!.largeur, `âge ${age}`).toBe(plein);
      expect(e[0]!.alpha, `âge ${age}`).toBeLessThan(precedent);
      expect(e[0]!.alpha, `âge ${age}`).toBeGreaterThan(0);
      precedent = e[0]!.alpha;
    }
    // Vingt images plus tard, il ne reste presque rien : l'extinction se voit.
    expect(precedent).toBeLessThan(255 / PHASE_HALO_SOUFFLE + 1);
  });

  it('passe de l’étincelle à la coulée quand la croissance s’arrête', () => {
    // Deux couleurs, et c'est tout l'anneau : le cœur jaune de la première
    // demi-seconde, la nappe orange qui lui survit. Le rapport ne voyait que de
    // l'orange, sur une seule image.
    const { p, l, k } = souffle();
    p.c.minuterie[k] = VIE_SOUFFLE - (PHASE_CROISSANCE_SOUFFLE - 1);
    expect(effets(p, l)[0]!.couleur).toBe(COULEUR.JAUNE);
    p.c.minuterie[k] = VIE_SOUFFLE - PHASE_CROISSANCE_SOUFFLE;
    expect(effets(p, l)[0]!.couleur).toBe(COULEUR.ORANGE);
  });

  it('reste centré sur l’explosion pendant qu’il grandit', () => {
    // Un disque qui grandit par son coin haut-gauche part en diagonale ; le
    // souffle sort du point d'impact, et y reste.
    const { p, l, k } = souffle();
    const centres = new Set<string>(); // check-purete: un ensemble de chaînes dans un test, hors de toute simulation
    for (let age = 0; age < VIE_SOUFFLE; age += 1) {
      p.c.minuterie[k] = VIE_SOUFFLE - age;
      const e = effets(p, l)[0]!;
      centres.add(`${e.x + (e.largeur >> 1)},${e.y + (e.largeur >> 1)}`);
    }
    expect(centres.size).toBe(1);
  });
});

describe('les canaux ne mentent pas', () => {
  it('lit la simulation sans jamais l’écrire', () => {
    // La liste est une **lecture**. Si elle écrivait un seul mot, deux clients
    // au même état divergeraient selon qu'ils ont dessiné ou non — et le rejeu
    // d'une partie enregistrée cesserait de valoir quoi que ce soit.
    const p = creerPartie(PLAT, 5);
    const l = creerListeDessin();
    creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, -1, 100, 0, -1, 3);
    for (let n = 0; n < 40; n += 1) pas(p, RIEN);

    const monde = p.mots.slice();
    const joueurs = p.joueurs.mots.slice();
    construireListe(p, l);
    construireListe(p, l);
    expect(p.mots).toEqual(monde);
    expect(p.joueurs.mots).toEqual(joueurs);
  });
});

// ─── Le HUD ─────────────────────────────────────────────────────────────────

describe('interfaceJoueur — le HUD (P1 : indigent)', () => {
  const DROITE = Int32Array.of(1 << BIT.droite, 0);

  /** Les quads de la couche interface, tels quels. */
  function quadsInterface(l: ReturnType<typeof creerListeDessin>): number[] {
    const [debut, fin] = bornes(l, COUCHE.interface);
    const out: number[] = [];
    for (let i = debut; i < fin; i += 1) if (l.forme[i] === FORME.quad) out.push(i);
    return out;
  }

  /** Les témoins de grenade : petits (moins de 4 px) et jaunes. */
  function temoinsGrenade(l: ReturnType<typeof creerListeDessin>): number {
    return quadsInterface(l).filter(
      (i) => l.couleur[i] === COULEUR.JAUNE && l.largeur[i]! < 4 && l.largeur[i] === l.hauteur[i],
    ).length;
  }

  /** La barre pleine : le dernier quad de l'interface, large et bas. */
  function largeurBarreProgression(l: ReturnType<typeof creerListeDessin>): number {
    const quads = quadsInterface(l);
    const i = quads[quads.length - 1]!;
    expect(l.hauteur[i]!).toBeLessThan(4);
    expect(l.y[i]!).toBeGreaterThan(HAUTEUR_ECRAN / 2);
    return l.largeur[i]!;
  }

  it('dessine les grenades restantes, pas seulement les vies', () => {
    const p = creerPartie(PLAT, 1);
    const l = creerListeDessin();
    pas(p, RIEN);
    construireListe(p, l);
    // Dix à la reprise (`joueur.ts`) : dix témoins, en plus des trois vies.
    expect(lire(p.joueurs, CHAMP.GRENADES, 0)).toBe(10);
    expect(temoinsGrenade(l)).toBe(10);
    expect(quadsInterface(l).length).toBeGreaterThanOrEqual(13);

    ecrire(p.joueurs, CHAMP.GRENADES, 0, 4);
    construireListe(p, l);
    expect(temoinsGrenade(l)).toBe(4);
  });

  it('affiche une barre de progression qui avance avec la caméra', () => {
    const p = creerPartie(PLAT, 1);
    const l1 = creerListeDessin();
    pas(p, RIEN);
    construireListe(p, l1);
    const largeur1 = largeurBarreProgression(l1);
    expect(largeur1).toBeGreaterThanOrEqual(1);

    for (let k = 0; k < 600; k += 1) pas(p, DROITE);
    expect(camXPartie(p)).toBeGreaterThan(0);
    const l2 = creerListeDessin();
    construireListe(p, l2);
    const largeur2 = largeurBarreProgression(l2);

    expect(largeur2).toBeGreaterThan(largeur1);
    expect(largeur2).toBeLessThanOrEqual(LARGEUR_ECRAN);
  });
});
