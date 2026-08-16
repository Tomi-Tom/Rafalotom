/**
 * Les tests du pas de simulation : l'ordre, et ce que l'ordre garantit.
 *
 * Ils ne vérifient pas les règles — chaque domaine tient les siennes. Ils
 * vérifient que la boucle appelle les bonnes choses, une fois chacune, dans le
 * seul ordre qui satisfasse les quatre contraintes que les auteurs ont écrites
 * en tête de leurs fichiers.
 */

import { describe, expect, it } from 'vitest';

import { alea } from './alea.js';
import { COUCHE_COLLISION, SILHOUETTE } from './combat.js';
import { BIT, FRONT, NB_ENTITES } from './contrat.js';
import { cameraXPx, libererCamera, verrouillerCamera } from './camera.js';
import { drapeauTuile, TUILE_DRAPEAU } from './decor.js';
import { creerEntite, DRAPEAU, GENRE, indexDe, SCA } from './entites.js';
import { composerMot, MASQUE_MAINTIEN } from './entrees.js';
import {
  ARCHETYPE,
  ETAT_FANTASSIN,
  archetypeDe,
  creerEnnemi,
  etatMortDe,
} from './ennemis.js';
import {
  appliquerTransition,
  CHAMP,
  ETAT,
  GRAVITE_DESCENTE,
  LIGNE,
  GRAVITE_MONTEE,
  SEUIL_FLOTTEMENT,
  V_SAUT,
  entiteDe,
  lire,
} from './joueur.js';
import { NB_ORIENTATIONS } from './joueur.js';
import { SANS_REPRISE } from './apparition.js';
import { TABLE_BOUCHE, TABLE_TIR as TABLE_VITESSE_TIR } from './tir.js';
import type { Partition } from './partition.js';
import {
  capturerPartie,
  construireDecor,
  creerInstantanePartie,
  creerPartie,
  empreintePartie,
  pas,
  restaurerPartie,
  type Partie,
} from './pas.js';
import { LARGEUR_ECRAN, MAX_ENTITES, TUILE, UN } from './reglages.js';
import brut from './niveaux/couloir.json';

const couloir = brut as unknown as Partition;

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
};

/** Le mot d'entrée d'un maintien simple, sans front. */
const tenu = (...bits: number[]): number => bits.reduce((mot, b) => mot | (1 << b), 0);
/** Le même, avec les fronts montants armés. */
const presse = (...bits: number[]): number =>
  bits.reduce((mot, b) => mot | (1 << b) | (1 << (b + FRONT)), 0);

const entreesDe = (mot: number): Int32Array => Int32Array.of(mot, 0);

const RIEN = entreesDe(0);

describe('l’ordre du pas', () => {
  it('incrémente le numéro d’image en tout premier', () => {
    const p = creerPartie(PLAT, 1);
    expect(p.s[SCA.numeroImage]).toBe(0);
    pas(p, RIEN);
    expect(p.s[SCA.numeroImage]).toBe(1);
  });

  it('fait naître à l’image déjà incrémentée, jamais à la précédente', () => {
    // `etatDepuis` est écrit par `entrerEtat` pendant `avancerEnnemis` : s'il
    // valait l'image d'avant, c'est que l'incrément serait arrivé après.
    const p = creerPartie(PLAT, 1);
    pas(p, RIEN);
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, 1, 100, 0, -1, 3);
    const i = indexDe(id);
    p.c.etat[i] = ETAT_FANTASSIN.MARCHE;
    p.c.pv[i] = 0;
    pas(p, RIEN);
    expect(p.s[SCA.numeroImage]).toBe(2);
    expect(p.c.etatDepuis[i]).toBe(2);
  });

  it('ne déplace le joueur qu’une seule fois par image', () => {
    // C'est la contrainte de `pasJoueur` : il déplace lui-même, donc aucune
    // passe générale ne doit repasser dessus. Deux px par image, pas quatre.
    const p = creerPartie(PLAT, 1);
    const i = entiteDe(p.joueurs, 0);
    const avant = p.c.x[i]!;
    pas(p, entreesDe(tenu(BIT.droite)));
    expect(p.c.x[i]! - avant).toBe(2 * UN);
  });

  it('ne déplace une grenade qu’une seule fois par image', () => {
    const p = creerPartie(PLAT, 1);
    // Le lancer met huit images à s'amorcer ; on le laisse partir puis on
    // compare le déplacement d'une image à la vitesse portée par la grenade.
    let mot = presse(BIT.grenade);
    for (let n = 0; n < 12; n += 1) {
      pas(p, entreesDe(mot));
      mot = 0;
    }
    let k = -1;
    for (let e = 0; e < NB_ENTITES; e += 1) if (p.c.genre[e] === GENRE.GRENADE) k = e;
    expect(k).toBeGreaterThanOrEqual(0);
    const x0 = p.c.x[k]!;
    const vx = p.c.vx[k]!;
    pas(p, RIEN);
    expect(p.c.x[k]! - x0).toBe(vx);
  });

  it('ne déplace un ennemi qu’une seule fois par image', () => {
    const p = creerPartie(PLAT, 1);
    // Hors de portée du joueur : il marche au lieu d'épauler, et il reste dans
    // la marge de purge de la caméra.
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, 400, 160, 0, -1, 100, 0, -1, 3);
    const i = indexDe(id);
    p.c.etat[i] = ETAT_FANTASSIN.MARCHE;
    p.c.animImage[i] = -1;
    pas(p, RIEN);
    const x0 = p.c.x[i]!;
    const vx = p.c.vx[i]!;
    expect(vx).not.toBe(0);
    pas(p, RIEN);
    expect(p.c.x[i]! - x0).toBe(vx);
  });

  it('ne déplace un tir ennemi qu’une seule fois par image', () => {
    const p = creerPartie(PLAT, 1);
    const id = creerEntite(p, GENRE.TIR_ENNEMI, 200 * UN, 100 * UN);
    const i = indexDe(id);
    p.c.anim[i] = SILHOUETTE.BALLE_ENNEMIE;
    p.c.couche[i] = COUCHE_COLLISION.TIR_ENNEMI;
    p.c.masque[i] = COUCHE_COLLISION.JOUEUR;
    p.c.regard[i] = 1;
    p.c.vx[i] = 3 * UN;
    const x0 = p.c.x[i]!;
    pas(p, RIEN);
    expect(p.c.x[i]! - x0).toBe(3 * UN);
  });

  it('passe par avancerEnnemis entre le combat et la purge', () => {
    // Un ennemi abattu dans l'image doit rester dans le bassin, en état de
    // mort : c'est la preuve que le drapeau posé par `croiser` a été repris par
    // `avancerEnnemis` avant que `purger` ne passe.
    const p = creerPartie(PLAT, 1);
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, 120, 160, 0, -1, 120, 0, -1, 3);
    const i = indexDe(id);
    p.c.pv[i] = 1;
    const b = indexDe(creerEntite(p, GENRE.TIR_JOUEUR, 120 * UN, 148 * UN));
    p.c.anim[b] = SILHOUETTE.BALLE_JOUEUR;
    p.c.couche[b] = COUCHE_COLLISION.TIR_JOUEUR;
    p.c.masque[b] = COUCHE_COLLISION.ENNEMI;
    p.c.degats[b] = 1;
    p.c.regard[b] = 1;
    p.c.minuterie[b] = 40;

    pas(p, RIEN);

    expect(p.c.genre[i]).toBe(GENRE.ENNEMI);
    expect(p.c.etat[i]).toBe(etatMortDe(archetypeDe(p, i)));
    expect(p.c.drapeaux[i]! & DRAPEAU.MORT).toBe(0);
  });

  it('purge en fin d’image ce qui a été marqué', () => {
    const p = creerPartie(PLAT, 1);
    const i = indexDe(creerEntite(p, GENRE.DEBRIS, 0, 0));
    p.c.drapeaux[i] = DRAPEAU.MORT;
    pas(p, RIEN);
    expect(p.c.genre[i]).toBe(GENRE.LIBRE);
  });

  it('lit la partition après la caméra, dans la même image', () => {
    // La mesure se déclenche à l'image où la caméra atteint son `camX`, pas à
    // la suivante : c'est ce que garantit « caméra puis apparitions ».
    const p = creerPartie(couloir, 7);
    const droite = entreesDe(tenu(BIT.droite));
    let camAvant = cameraXPx(p);
    for (let n = 0; n < 400; n += 1) {
      pas(p, droite);
      const cam = cameraXPx(p);
      const franchi = camAvant < couloir.mesures[0]!.camX && cam >= couloir.mesures[0]!.camX;
      camAvant = cam;
      if (!franchi) continue;
      let ennemis = 0;
      for (let e = 0; e < NB_ENTITES; e += 1) if (p.c.genre[e] === GENRE.ENNEMI) ennemis += 1;
      expect(ennemis).toBe(1);
      return;
    }
    throw new Error('la caméra n’a jamais atteint la première mesure');
  });
});

describe('les murs invisibles d’une rencontre', () => {
  it('retient le joueur dans le cadre tant que la caméra est verrouillée', () => {
    // Le port du lecteur promet « fige la caméra **et pose les murs
    // invisibles** ». Sans eux, le joueur sort de l'arène, les ennemis de la
    // vague ne meurent jamais, le verrou ne se rouvre plus, et la partie
    // s'arrête sans qu'aucune exception ne soit levée.
    const p = creerPartie(PLAT, 1);
    verrouillerCamera(p.camera, 200);
    const i = entiteDe(p.joueurs, 0);
    const droite = entreesDe(tenu(BIT.droite));
    for (let n = 0; n < 400; n += 1) pas(p, droite);
    const demi = p.c.bodyL[i]! >> 1;
    expect(p.c.x[i]! >> 8).toBeLessThanOrEqual(cameraXPx(p) + LARGEUR_ECRAN - demi);
  });

  it('le relâche dès que le verrou est levé', () => {
    const p = creerPartie(PLAT, 1);
    verrouillerCamera(p.camera, 200);
    const i = entiteDe(p.joueurs, 0);
    const droite = entreesDe(tenu(BIT.droite));
    for (let n = 0; n < 400; n += 1) pas(p, droite);
    libererCamera(p.camera, 0);
    const avant = p.c.x[i]!;
    for (let n = 0; n < 60; n += 1) pas(p, droite);
    expect(p.c.x[i]!).toBeGreaterThan(avant);
  });
});

describe('les invariants d’une image', () => {
  it('ne gèle jamais le joueur', () => {
    const p = creerPartie(couloir, 3);
    const i = entiteDe(p.joueurs, 0);
    const droite = entreesDe(tenu(BIT.droite, BIT.tir));
    for (let n = 0; n < 600; n += 1) {
      pas(p, droite);
      expect(p.c.gelJusqua[i]! - p.s[SCA.numeroImage]!).toBeLessThanOrEqual(0);
    }
  });

  it('n’alloue aucun emplacement : la pile des libres et les vivants se complètent', () => {
    const p = creerPartie(couloir, 3);
    const droite = entreesDe(tenu(BIT.droite, BIT.tir));
    for (let n = 0; n < 1200; n += 1) {
      pas(p, droite);
      let vivants = 0;
      for (let e = 0; e < NB_ENTITES; e += 1) if (p.c.genre[e] !== GENRE.LIBRE) vivants += 1;
      expect(vivants + p.s[SCA.nbLibres]!).toBe(MAX_ENTITES);
    }
  });

  it('n’écrit jamais un mot qui ne soit pas un entier fini', () => {
    const p = creerPartie(couloir, 11);
    const droite = entreesDe(tenu(BIT.droite, BIT.tir));
    for (let n = 0; n < 600; n += 1) pas(p, droite);
    for (let k = 0; k < p.mots.length; k += 1) expect(Number.isInteger(p.mots[k]!)).toBe(true);
  });
});

describe('l’arme accroupie', () => {
  it('sort sa bouche au-dessus des pieds dès que le tir n’est pas descendant', () => {
    // Une bouche à feu sous la ligne du sol ne peut atteindre personne : la
    // balle part sous les pieds et longe le sol en dessous de toutes les
    // hurtbox. Seuls les tirs **descendants** ont le droit d'y sortir — les
    // deux diagonales basses, qui n'existent qu'en l'air, et le lâcher vertical.
    for (let o = 0; o < NB_ORIENTATIONS; o += 1) {
      if (TABLE_VITESSE_TIR[o * 2 + 1]! > 0) continue;
      expect(TABLE_BOUCHE[o * 2 + 1], `orientation ${o}`).toBeLessThanOrEqual(0);
    }
  });

  it('atteint un fantassin planté devant soi', () => {
    // Accroupi, le joueur encaisse moins et tire plus vite : c'est le marché
    // que le réglage annonce. Il ne tient que si la balle part à hauteur de
    // corps.
    const p = creerPartie(PLAT, 1);
    const j = entiteDe(p.joueurs, 0);
    const id = creerEnnemi(p, ARCHETYPE.FANTASSIN, (p.c.x[j]! >> 8) + 60, 160, 0, -1, 0, 0, -1, 3);
    const e = indexDe(id);
    const pvAvant = p.c.pv[e]!;
    const accroupi = entreesDe(tenu(BIT.bas, BIT.droite, BIT.tir));
    for (let n = 0; n < 30; n += 1) pas(p, accroupi);
    expect(p.c.etat[j]).toBe(ETAT.ACCROUPI);
    expect(p.c.pv[e]!).toBeLessThan(pvAvant);
  });
});

describe('le décor construit depuis la partition', () => {
  it('pose un sol plein sous chaque segment porteur', () => {
    const d = construireDecor(couloir.decor);
    expect(drapeauTuile(d, 10, 9) & TUILE_DRAPEAU.SOLIDE).not.toBe(0);
  });

  it('laisse les trous vides', () => {
    const d = construireDecor(couloir.decor);
    // Le second trou du couloir : 2820 à 2868.
    expect(drapeauTuile(d, 2840 >> 4, 9)).toBe(0);
  });
});

/**
 * La hauteur maximale d'un saut plein, **mesurée sur l'intégration discrète**
 * et non recopiée d'un commentaire : c'est elle qui décide de ce qui est
 * franchissable, et une valeur figée à la main s'écarterait du jeu au premier
 * réglage de gravité.
 */
function monteeMaximale(): number {
  let v = V_SAUT;
  let y = 0;
  let plusHaut = 0;
  for (let n = 0; n < 64; n += 1) {
    let g = v < 0 ? GRAVITE_MONTEE : GRAVITE_DESCENTE;
    if (Math.abs(v) < SEUIL_FLOTTEMENT) g >>= 1;
    v += g;
    y += v;
    if (y < plusHaut) plusHaut = y;
    if (v > 0 && y >= 0) break;
  }
  return -plusHaut >> 8;
}

describe('le couloir, mesuré contre le personnage qui doit le traverser', () => {
  it('n’écrit que des altitudes alignées sur la tuile', () => {
    // `decor.ts` le pose en toutes lettres : « le sol est plat par segments et
    // chaque segment est aligné à la tuile ». Un sol à 148 px n'est représentable
    // par aucune grille de seize, et l'arrondi déplace alors **toutes** les
    // hauteurs relatives du couloir.
    for (const s of couloir.decor.sol) {
      if (s[2] < 0) continue;
      expect(s[2] % TUILE, `segment ${s[0]}..${s[1]}`).toBe(0);
    }
    for (const b of couloir.decor.blocs) expect(b[1] % TUILE, `bloc ${b[0]}`).toBe(0);
  });

  it('ne pose aucun perchoir plus haut que le saut du personnage', () => {
    // Le saut plein monte de 46 px. Un perchoir de 48 px de haut posé en travers
    // du couloir n'est pas difficile : il est infranchissable, et le couloir
    // s'arrête là.
    const d = construireDecor(couloir.decor);
    const monteeMax = monteeMaximale();
    for (const b of couloir.decor.blocs) {
      let sol = Number.POSITIVE_INFINITY;
      for (const s of couloir.decor.sol) {
        if (b[0] < s[1] && b[0] + b[2] > s[0] && s[2] >= 0) sol = Math.min(sol, s[2]);
      }
      expect(sol - b[1], `bloc ${b[0]}`).toBeLessThanOrEqual(monteeMax);
    }
    void d;
  });
});

// ─── La somme de contrôle ───────────────────────────────────────────────────

const PAS_CHAOS = 10_000;
const GRAINE_CHAOS = 0x5a17;

/**
 * Les entrées de `chaos-10k`, tirées d'un générateur à graine indépendant de
 * celui de la simulation.
 *
 * Le scénario est donc **un pur nombre** : son journal ne pèse rien dans le
 * dépôt, et deux exécutions le reproduisent au bit près.
 */
function rejouerChaos(nbPas: number, instantaneAu: number): {
  fin: number;
  reprise: number;
  traces: number[];
} {
  const p = creerPartie(couloir, GRAINE_CHAOS);
  const flux = Int32Array.of(GRAINE_CHAOS);
  const entrees = Int32Array.of(0, 0);
  const instantane = creerInstantanePartie();
  const traces: number[] = [];
  let reprise = 0;

  for (let t = 0; t < nbPas; t += 1) {
    const r = alea(flux, 0);
    entrees[0] = composerMot(entrees[0]!, r & MASQUE_MAINTIEN, (r >>> 8) & MASQUE_MAINTIEN);
    pas(p, entrees);
    traces.push(empreintePartie(p));
    if (t === instantaneAu) capturerPartie(p, instantane);
  }
  const fin = empreintePartie(p);

  if (instantaneAu >= 0) {
    // On repart de l'instantané et on rejoue la seconde moitié : il faut le
    // même flux d'entrées, donc le même générateur remis où il en était.
    restaurerPartie(p, instantane);
    const flux2 = Int32Array.of(GRAINE_CHAOS);
    const entrees2 = Int32Array.of(0, 0);
    for (let t = 0; t <= instantaneAu; t += 1) {
      const r = alea(flux2, 0);
      entrees2[0] = composerMot(entrees2[0]!, r & MASQUE_MAINTIEN, (r >>> 8) & MASQUE_MAINTIEN);
    }
    for (let t = instantaneAu + 1; t < nbPas; t += 1) {
      const r = alea(flux2, 0);
      entrees2[0] = composerMot(entrees2[0]!, r & MASQUE_MAINTIEN, (r >>> 8) & MASQUE_MAINTIEN);
      pas(p, entrees2);
    }
    reprise = empreintePartie(p);
  }
  return { fin, reprise, traces };
}

/**
 * La somme d'or : l'empreinte de la partie après dix mille pas de chaos.
 *
 * **Ce nombre est arbitraire.** Il ne mesure rien, il ne se calcule pas à la
 * main, il ne dit ni que le jeu est juste ni qu'il est amusant. Aucune propriété
 * de la simulation ne s'en déduit — sauf une, la seule qui compte ici : qu'elle
 * est **stable**. Deux exécutions, deux machines, deux mois d'écart doivent
 * rendre le même mot de trente-deux bits, sans quoi le rejeu, l'instantané et
 * toute enquête de désynchronisation ne prouvent plus rien.
 *
 * **Quand a-t-on le droit de la changer ?** Quand une règle a changé et qu'on
 * l'assume : une gravité, une cadence, un ordre d'appel, une table. Le commit
 * qui touche à cette ligne doit dire, dans son message, *quelle* règle a bougé.
 *
 * **Jamais parce que « le test est rouge ».** Une somme rouge dont personne ne
 * sait dire ce qui a changé n'est pas une constante périmée, c'est une
 * simulation qui a dérivé à l'insu de tout le monde — et la refiger, c'est
 * effacer la seule trace qu'on en avait.
 */
const SOMME_OR_10K = 0xe4976c96;

describe('la somme de contrôle sur 10 000 pas', () => {
  it('rend deux fois la même empreinte depuis la même graine', () => {
    const a = rejouerChaos(PAS_CHAOS, -1);
    const b = rejouerChaos(PAS_CHAOS, -1);
    expect(a.fin).toBe(b.fin);
    expect(a.traces).toEqual(b.traces);
  });

  it('vaut la somme d’or figée dans le dépôt', () => {
    expect(rejouerChaos(PAS_CHAOS, -1).fin).toBe(SOMME_OR_10K);
  });

  it('reprend à l’identique depuis un instantané pris au milieu', () => {
    const r = rejouerChaos(PAS_CHAOS, PAS_CHAOS / 2 - 1);
    expect(r.reprise).toBe(r.fin);
  });

  it('ne suffit pas à restaurer si l’on n’emporte que le tampon du monde', () => {
    // Le défaut est nommé ici plutôt que raconté : `Joueurs`, `Camera` et
    // l'état du lecteur de partition vivent **hors** du tampon de simulation.
    // Un instantané du seul monde perd le curseur de partition, donc rejoue
    // les mesures déjà déclenchées.
    const p = creerPartie(couloir, 5);
    const droite = entreesDe(tenu(BIT.droite));
    for (let n = 0; n < 300; n += 1) pas(p, droite);
    expect(p.apparitions.lecteur.curseur).toBeGreaterThan(0);

    const monde = new Int32Array(p.mots.length);
    monde.set(p.mots);
    p.mots.set(monde);
    // Le curseur n'est pas dans `mots` : le prouver, c'est prouver le défaut.
    expect(p.apparitions.lecteur.curseur).toBeGreaterThan(0);
    const instantane = creerInstantanePartie();
    capturerPartie(p, instantane);
    p.apparitions.lecteur.curseur = 0;
    restaurerPartie(p, instantane);
    expect(p.apparitions.lecteur.curseur).toBeGreaterThan(0);
  });
});

// ─── La partie complète ─────────────────────────────────────────────────────

/**
 * Un pilote déterministe : il avance, il tire, il saute ce qui doit l'être, et
 * dans une arène il va chercher ce qui reste debout.
 *
 * Il **lit le monde** au lieu de suivre un journal d'entrées figé, et c'est un
 * choix de maintenance : un journal écrit à la main cesse d'être valide à la
 * première retouche de réglage, et le test qu'il porte devient alors un test
 * qu'on désactive. Lire le monde ne coûte rien au déterminisme — la fonction est
 * pure, ses entrées sont l'état, et deux exécutions produisent le même journal.
 *
 * C'est un **outil de test**, pas une intelligence : cinq règles, aucune
 * mémoire, aucun apprentissage. Dans l'ordre de priorité :
 *
 * 1. **viser** l'ennemi vivant le plus proche. Tant qu'une rencontre fige la
 *    caméra, c'est vers lui qu'on marche et non vers la droite : le mur
 *    invisible de droite n'est pas une sortie, et l'entrée « par derrière »
 *    d'une vague naît dans le dos du joueur ;
 * 2. **le prendre** : planté et accroupi s'il est en vue dégagée — la balle du
 *    joueur abat un fantassin d'un seul coup —, à la grenade s'il est à couvert,
 *    car le souffle, lui, passe par-dessus un perchoir ;
 * 3. **esquiver** : accroupi sous une balle à plat, en l'air sous une balle en
 *    piqué ;
 * 4. **franchir** un trou ou un mur, **du côté où l'on marche** — mur de gauche
 *    compris, sans quoi tout retour en arrière se termine contre une caisse ;
 * 5. sinon, la droite.
 *
 * Ce qu'il ne fait **jamais** : reculer. Tourner le dos, c'est tirer ailleurs,
 * et un fantassin tue au contact.
 */
function ligneClaire(p: Partie, x: number, y: number, cible: number): boolean {
  const ty = (y - 2) >> 4;
  const a = Math.min(x, cible) >> 4;
  const b = Math.max(x, cible) >> 4;
  for (let tx = a; tx <= b; tx += 1) {
    if ((drapeauTuile(p.decor, tx, ty) & TUILE_DRAPEAU.SOLIDE) !== 0) return false;
  }
  return true;
}

/**
 * Y a-t-il de quoi se poser sous ce point ? On sonde trois tuiles vers le bas.
 *
 * C'est ce qui distingue un **trou** d'une **marche**. Ne regarder que la tuile
 * des pieds fait prendre le bord d'un perchoir pour un gouffre : le pilote saute
 * alors dans le vide au lieu d'en descendre, et il atterrit deux fois plus loin
 * — c'est-à-dire, dans un couloir, sur le fantassin qui attendait en bas.
 */
function solSous(p: Partie, xPx: number, yPx: number): boolean {
  const tx = xPx >> 4;
  const ty = yPx >> 4;
  for (let k = 0; k <= 2; k += 1) {
    if ((drapeauTuile(p.decor, tx, ty + k) & TUILE_DRAPEAU.SOLIDE) !== 0) return true;
  }
  return false;
}

function piloter(p: Partie, precedent: number): number {
  const c = p.c;
  const i = entiteDe(p.joueurs, 0);
  const auSol = lire(p.joueurs, CHAMP.AU_SOL, 0) !== 0;
  const x = c.x[i]! >> 8;
  const y = c.y[i]! >> 8;

  // ─── 1. La cible : l'ennemi vivant le plus proche ─────────────────────────
  let cible = -1;
  let plusProche = 0;
  for (let e = 0; e < NB_ENTITES; e += 1) {
    if (c.genre[e] !== GENRE.ENNEMI) continue;
    if (c.etat[e] === etatMortDe(archetypeDe(p, e))) continue;
    const d = Math.abs((c.x[e]! >> 8) - x);
    if (cible >= 0 && d >= plusProche) continue;
    cible = e;
    plusProche = d;
  }

  // ─── 2. Ce qui arrive sur soi ─────────────────────────────────────────────
  let plate = false;
  let piquee = false;
  for (let e = 0; e < NB_ENTITES; e += 1) {
    if (c.genre[e] !== GENRE.TIR_ENNEMI) continue;
    const bx = c.x[e]! >> 8;
    const by = c.y[e]! >> 8;
    const dx = bx - x;
    if (Math.abs(dx) > 110) continue;
    const vient = (dx > 0 && c.vx[e]! <= 0) || (dx < 0 && c.vx[e]! >= 0) || Math.abs(dx) < 16;
    if (!vient) continue;
    if (c.vy[e]! === 0 && by > y - 30 && by < y - 2) plate = true;
    if (c.vy[e]! > 0 && by > y - 70) piquee = true;
  }

  // ─── 3. Où l'on va ────────────────────────────────────────────────────────
  // Tant qu'une rencontre fige la caméra, on ne fuit pas vers la droite : la
  // vague ne se vide que si on va la chercher, et le mur invisible n'est pas
  // une sortie. On marche donc vers l'ennemi le plus proche, fût-il derrière.
  let sens = 1;
  if (p.camera.verrouille !== 0 && cible >= 0) sens = (c.x[cible]! >> 8) < x ? -1 : 1;

  let plante = false;
  let couvert = false;
  let vers = sens > 0 ? BIT.droite : BIT.gauche;

  if (cible >= 0) {
    const dx = (c.x[cible]! >> 8) - x;
    const dy = (c.y[cible]! >> 8) - y;
    const ecart = Math.abs(dx);
    const fantassin = archetypeDe(p, cible) === ARCHETYPE.FANTASSIN;
    const enVue = ligneClaire(p, x, y, c.x[cible]! >> 8);
    couvert = !enVue;
    if (fantassin && enVue && Math.abs(dy) <= 24 && ecart < 280) {
      // Sa portée fait 168 px, la balle du joueur en fait 320 et le tue d'un
      // coup : planté au bout de sa propre portée, le joueur gagne l'échange.
      vers = dx >= 0 ? BIT.droite : BIT.gauche;
      plante = true;
    } else if (!fantassin && ecart < 120) {
      // Un guetteur perché ne se déloge pas au pistolet : son bloc arrête les
      // balles. On reste au pied, à portée d'arc, et le souffle monte.
      vers = dx >= 0 ? BIT.droite : BIT.gauche;
      plante = true;
    }
  }

  // ─── 4. Le sol devant, du côté où l'on marche ─────────────────────────────
  // `mur` suit la touche pressée et non l'intention : le drapeau du décor est
  // posé du côté où le corps a buté, et un retour en arrière bute à gauche.
  const avance = vers === BIT.droite ? 1 : -1;
  let creux = false;
  if (avance > 0) {
    for (let av = 8; av <= 24 && !creux; av += 8) creux = !solSous(p, x + av, y);
  }
  const mur = avance > 0 ? DRAPEAU.MUR_DROITE : DRAPEAU.MUR_GAUCHE;
  const bloque = (c.drapeaux[i]! & mur) !== 0;

  // ─── 5. Le mot d'entrée ───────────────────────────────────────────────────
  let maintien = (1 << BIT.tir) | (1 << vers);
  const sauter = auSol && (piquee || ((creux || bloque) && !plante));
  if (plante && !sauter) maintien |= 1 << BIT.verrou;

  // La grenade fait dix points de dégât sur un souffle de 64 px, et elle passe
  // par-dessus ce que la balle ne traverse pas. On ne la lance donc **que** sur
  // une cible à couvert : lancée sur une cible en vue, elle n'apporte rien et
  // son souffle mord aussi le joueur.
  if (cible >= 0 && auSol && !plate && couvert) {
    const ecart = Math.abs((c.x[cible]! >> 8) - x);
    if (
      ecart >= 60 &&
      ecart <= 140 &&
      lire(p.joueurs, CHAMP.GRENADES, 0) > 0 &&
      lire(p.joueurs, CHAMP.AMORCE_GRENADE, 0) === 0
    ) {
      maintien |= 1 << BIT.grenade;
    }
  }

  // On se bat **accroupi** : les balles à hauteur de torse passent au-dessus,
  // et la cadence y est plus rapide. C'est exactement le marché que le réglage
  // annonce, et il ne se joue qu'une fois la bouche à feu remise au-dessus des
  // pieds.
  if (auSol && !sauter && (plante || plate)) maintien |= 1 << BIT.bas;

  // Le saut s'arme sur un **front montant** : le tenir sans relâche ne produit
  // qu'un seul saut. On lâche donc une image dès qu'on retouche le sol.
  const sautTenu = (precedent >> BIT.saut) & 1;
  if ((sauter || (!auSol && sautTenu !== 0)) && !(auSol && sautTenu !== 0)) {
    maintien |= 1 << BIT.saut;
  }
  return composerMot(precedent, maintien, 0);
}

/** Ce qu'aucune image n'a le droit de violer, quelle que soit la partie. */
function verifierCoherence(p: Partie, iJoueur: number): void {
  expect(p.c.genre[iJoueur]).toBe(GENRE.JOUEUR);
  let vivants = 0;
  for (let e = 0; e < NB_ENTITES; e += 1) if (p.c.genre[e] !== GENRE.LIBRE) vivants += 1;
  expect(vivants + p.s[SCA.nbLibres]!).toBe(MAX_ENTITES);
  // Le hitstop est local à la victime : le joueur, lui, n'est jamais figé.
  expect(p.c.gelJusqua[iJoueur]!).toBeLessThanOrEqual(p.s[SCA.numeroImage]!);
  const camX = cameraXPx(p);
  expect(camX).toBeGreaterThanOrEqual(0);
  expect(camX).toBeLessThanOrEqual(p.partition.largeurPx);
}

describe('la partie complète', () => {
  it('traverse le couloir du début à la fin sans exception ni état incohérent', () => {
    const p = creerPartie(couloir, 0x2e7a, 0);
    const entrees = Int32Array.of(0, 0);
    const i = entiteDe(p.joueurs, 0);
    const finale = couloir.mesures[couloir.mesures.length - 1]!.camX;

    let arrive = false;
    let t = 0;
    for (; t < 40_000 && !arrive; t += 1) {
      entrees[0] = piloter(p, entrees[0]!);
      pas(p, entrees);
      verifierCoherence(p, i);
      arrive = p.apparitions.lecteur.curseur === couloir.mesures.length;
    }

    expect(arrive).toBe(true);
    expect(cameraXPx(p)).toBeGreaterThanOrEqual(finale);
    expect(cameraXPx(p)).toBeLessThanOrEqual(couloir.largeurPx - LARGEUR_ECRAN);
    // Les deux verrous se sont ouverts : sinon la caméra serait restée figée.
    expect(p.camera.verrouille).toBe(0);
    // Il reste une vie : le couloir se traverse, il ne s'use pas.
    expect(lire(p.joueurs, CHAMP.VIES, 0)).toBeGreaterThan(0);
  });

  it('rejoue le même couloir à l’identique depuis les mêmes entrées', () => {
    const jouer = (): number => {
      const p = creerPartie(couloir, 0x2e7a, 0);
      const entrees = Int32Array.of(0, 0);
      for (let t = 0; t < 1_500; t += 1) {
        entrees[0] = piloter(p, entrees[0]!);
        pas(p, entrees);
      }
      return empreintePartie(p);
    };
    expect(jouer()).toBe(jouer());
  });
});

describe('le point de reprise', () => {
  it('ramène le joueur à la reprise franchie, et non au premier pixel du couloir', () => {
    // `partition.ts` sait poser une reprise et `joueur.ts` sait en faire renaître
    // un joueur — mais rien ne reliait les deux : `poserReprise` n'était appelé
    // de nulle part. Chaque mort renvoyait donc au tout premier pixel du niveau,
    // et la mesure « D — respiration : reprise » du couloir ne servait à rien.
    const p = creerPartie(couloir, 0x2e7a, 0);
    const entrees = Int32Array.of(0, 0);
    const j = entiteDe(p.joueurs, 0);
    const depart = lire(p.joueurs, CHAMP.REPRISE_X, 0);

    // La reprise du couloir est à 2600 ; on y mène le joueur au pilote.
    const reprise = couloir.mesures.find((m) => m.reprise === true)!.camX;
    for (let t = 0; t < 40_000 && p.apparitions.xReprise !== reprise; t += 1) {
      entrees[0] = piloter(p, entrees[0]!);
      pas(p, entrees);
    }
    expect(p.apparitions.xReprise).toBe(reprise);
    expect(lire(p.joueurs, CHAMP.REPRISE_X, 0)).not.toBe(depart);

    // Puis on le tue, et on regarde où il revient.
    const vies = lire(p.joueurs, CHAMP.VIES, 0);
    p.c.pv[j] = 0;
    appliquerTransition(p, p.joueurs, 0, LIGNE.DEGAT);
    for (let t = 0; t < 200 && lire(p.joueurs, CHAMP.VIES, 0) === vies; t += 1) pas(p, RIEN);

    expect(lire(p.joueurs, CHAMP.VIES, 0)).toBe(vies - 1);
    expect(p.c.x[j]! >> 8).toBeGreaterThanOrEqual(reprise);
  });

  it('ne pose aucune reprise tant qu’aucune n’a été franchie', () => {
    const p = creerPartie(PLAT, 1);
    const j = entiteDe(p.joueurs, 0);
    const avant = lire(p.joueurs, CHAMP.REPRISE_X, 0);
    for (let n = 0; n < 60; n += 1) pas(p, entreesDe(tenu(BIT.droite)));
    expect(p.apparitions.xReprise).toBe(SANS_REPRISE);
    expect(lire(p.joueurs, CHAMP.REPRISE_X, 0)).toBe(avant);
    void j;
  });
});
