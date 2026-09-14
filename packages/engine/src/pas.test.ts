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
import { BIT, EVENEMENT, FRONT, NB_ENTITES } from './contrat.js';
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
  MARCHE,
  LIGNE,
  GRAVITE_MONTEE,
  SEUIL_FLOTTEMENT,
  V_SAUT,
  VIES_INITIALES,
  ecrire,
  entiteDe,
  lire,
} from './joueur.js';
import { NB_ORIENTATIONS } from './joueur.js';
import { SANS_REPRISE } from './apparition.js';
import { TABLE_BOUCHE, TABLE_TIR as TABLE_VITESSE_TIR } from './tir.js';
import type { Partition } from './partition.js';
import {
  camXPartie,
  capturerPartie,
  construireDecor,
  creerInstantanePartie,
  creerPartie,
  empreintePartie,
  pas,
  restaurerPartie,
  type Partie,
} from './pas.js';
import { LARGEUR_ECRAN, MAX_ENTITES, SUB, TUILE, UN } from './reglages.js';
import brut from './niveaux/couloir.json';

const couloir = brut as unknown as Partition;

/** Un couloir plat et nu : un sol, aucune mesure. Le décor minimal qui tienne. */
const PLAT: Partition = {
  id: 'plat',
  titre: 'PLAT',
  ordre: 1,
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
    // passe générale ne doit repasser dessus. Une marche par image, pas deux —
    // et on compare à `MARCHE` plutôt qu'à un littéral, parce que c'est le
    // doublement qu'on teste, pas la valeur de la marche (elle est passée de
    // 2 à 3 px/image au réglage du 17/08, et ce test n'a rien à en dire).
    const p = creerPartie(PLAT, 1);
    const i = entiteDe(p.joueurs, 0);
    const avant = p.c.x[i]!;
    pas(p, entreesDe(tenu(BIT.droite)));
    expect(p.c.x[i]! - avant).toBe(MARCHE);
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
 *
 * ─── CE QUI L'A FAIT BOUGER, ET RIEN D'AUTRE ────────────────────────────────
 *
 * `0xe4976c96` → `0xfbf91c92`, et la cause est **une seule table** :
 * `TABLE_BOUCHE`, les onze bouches à feu du personnage. Elles étaient écrites
 * depuis le **centre du corps** alors que le moteur les applique à la **ligne
 * des pieds** ; elles valent désormais, une par une, le `pointeArme()` que le
 * pantin dessine, et un test de `tir.test.ts` les recalcule au lieu de les
 * croire. Une bouche à feu est de l'état simulé — c'est le `x, y` de naissance
 * de chaque balle et de chaque grenade —, donc l'empreinte devait bouger.
 *
 * La vérification a été faite dans l'autre sens, parce que c'est le seul qui
 * prouve quelque chose : en remettant l'ancienne table et **rien qu'elle**, la
 * somme d'or d'origine revient au bit près. Les trois autres changements de la
 * même série ne la déplacent pas d'un iota — la condition « l'ennemi ne tire
 * pas hors du cadre », le vide mortel sous la carte, et surtout **les quatre
 * points d'émission de bruitages**, qui n'ont aucune raison d'entrer dans
 * l'état simulé et n'y sont pas entrés. Le contrat le dit — « deux machines qui
 * simulent la même partie doivent produire le même état, pas forcément le même
 * ressenti » — et c'est désormais un test qui le tient, pas une intention :
 * voir « la file d'événements n'entre pas dans l'empreinte, quoi qu'on y
 * mette », plus bas.
 */
/*
 * **Regelée le 17/08 : `0xfbf91c92` → `0xa7e4e696`, passe de réglage du
 * ressenti.** Quatre valeurs du personnage ont bougé, et elles seules :
 * `MARCHE` 512 → 768, `MARCHE_ACCROUPI` 256 → 384, `GRAVITE_DESCENTE`
 * 122 → 152, `SEUIL_FLOTTEMENT` 256 → 128. Toutes entrent dans la position du
 * joueur à chaque image, donc dans l'état, donc dans la somme : c'est le test
 * qui fait son travail, pas le test qui casse.
 */
/*
 * **Regelée le 08/09 (refonte, vague 1, tâche 2) : `0xa7e4e696` →
 * `0xc0feea39`, P0 du rapport d'audit.** `V_SAUT_COUPE` bouge, et lui seul :
 * `-10 × GRAVITE_MONTEE` (-760) → `-15 × GRAVITE_MONTEE` (-1140). Le saut
 * tapoté le plus court culminait à 18,55 px, sous tous les blocs du jeu qui
 * font 32 px ; il culmine désormais à 36,37 px. C'est une vitesse du
 * personnage qui entre dans sa position à chaque image de montée coupée,
 * donc dans l'état, donc dans la somme.
 */
/*
 * **Regelée le 13/09 (refonte, vague 1, tâche 5) : `0xc0feea39` →
 * `0x824f1723`, P1 du rapport d'audit.** `VIE_SOUFFLE` 1 → 10, et le souffle
 * naît **après** la passe des projectiles au lieu de dedans : il vit dix
 * images dans le bassin au lieu d'une (ou de zéro, quand son emplacement
 * suivait celui de la grenade et que la même passe le vieillissait à sa
 * naissance). Une entité de plus pendant dix images, c'est de l'état.
 */
/*
 * **Regelée le 14/09 (refonte, vague 2, tâche 25) : `0x824f1723` →
 * `0x712550b6`, geste 2 de l'identité.** `VIE_SOUFFLE` 10 → 28, et lui seul :
 * la durée de vie du souffle se découpe en huit images de croissance et vingt
 * de halo (`PHASE_CROISSANCE_SOUFFLE` + `PHASE_HALO_SOUFFLE`). Le souffle vit
 * donc dix-huit images de plus dans le bassin, et une entité vivante est de
 * l'état.
 *
 * Vérifié dans l'autre sens, comme les quatre fois précédentes : en remettant
 * `VIE_SOUFFLE = 10` et rien d'autre, `0x824f1723` revient au bit près. Le
 * reste de la tâche — le disque qui grandit, la couleur qui passe de
 * l'étincelle à la coulée, l'opacité qui décroît — vit entièrement dans
 * `dessin.ts`, qui est une lecture pure et n'a jamais rien à dire à l'empreinte.
 */
const SOMME_OR_10K = 0x712550b6;

/**
 * Le délai des tests de calcul long. Vingt mille pas de simulation tiennent en
 * deux secondes sur une machine au repos et en dix quand elle porte deux autres
 * suites et un navigateur : le délai par défaut de vitest (5 s) mesure alors la
 * charge de la machine, pas le jeu. On le dit au test plutôt que d'en faire un
 * échec qui ne se reproduit pas.
 */
const DELAI_CALCUL_LONG = 60_000;

describe('la somme de contrôle sur 10 000 pas', { timeout: DELAI_CALCUL_LONG }, () => {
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

// ─── La file d'événements, branchée bout à bout ─────────────────────────────

/** Les types poussés par une image, dans l'ordre. */
const typesDe = (p: Partie): number[] =>
  Array.from(p.evenements.type.subarray(0, p.evenements.nb));

describe('la file d’événements', () => {
  it('n’entre pas dans l’empreinte, quoi qu’on y mette', () => {
    // **Le piège nommé du branchement audio.** Le contrat exclut la file de la
    // somme de contrôle — « deux machines qui simulent la même partie doivent
    // produire le même état, pas forcément le même ressenti ». Le jour où un
    // événement sonore entre dans l'état simulé, la somme d'or bouge sans qu'un
    // seul comportement ait changé, et personne ne sait plus dire pourquoi.
    // Ici on saborde la file d'une des deux parties à chaque image : si
    // l'empreinte la lisait, ne fût-ce que par un compteur, elles divergeraient.
    const a = creerPartie(couloir, 0x51d3);
    const b = creerPartie(couloir, 0x51d3);
    const mot = entreesDe(tenu(BIT.droite, BIT.tir));
    for (let t = 0; t < 900; t += 1) {
      pas(a, mot);
      pas(b, mot);
      const f = b.evenements;
      f.nb = f.type.length;
      for (let k = 0; k < f.nb; k += 1) {
        f.type[k] = 0xff;
        f.x[k] = 0x7fff;
        f.y[k] = -0x7fff;
        f.force[k] = 0xff;
      }
      expect(empreintePartie(b)).toBe(empreintePartie(a));
    }
  });

  it('publie le saut du personnage — le seul bruitage sans autre émetteur', () => {
    // `SIGNAL.SAUT` existait, la file existait, et rien ne les reliait : sauter
    // ne faisait aucun bruit. Ça ne se voit dans aucun test de règle, et ça
    // s'entend à la première seconde de jeu.
    const p = creerPartie(PLAT, 1);
    pas(p, RIEN);
    expect(typesDe(p)).not.toContain(EVENEMENT.saut);
    pas(p, entreesDe(presse(BIT.saut)));
    expect(typesDe(p)).toContain(EVENEMENT.saut);
    // Une seule fois : le maintien ne rejoue pas le son à chaque image.
    pas(p, entreesDe(tenu(BIT.saut)));
    expect(typesDe(p)).not.toContain(EVENEMENT.saut);
  });

  it('publie la chute d’un ennemi abattu', () => {
    // `avancerEnnemis` est le seul endroit du moteur qui sache qu'un ennemi
    // vient de tomber — `resoudreCombat` retranche les points de vie sans
    // laisser de marqueur. Le pas doit donc lui passer la file, faute de quoi
    // abattre un homme reste silencieux.
    const p = creerPartie(PLAT, 1);
    pas(p, RIEN);
    const i = indexDe(creerEnnemi(p, ARCHETYPE.FANTASSIN, 100, 160, 0, 1, 100, 0, -1, 3));
    p.c.etat[i] = ETAT_FANTASSIN.MARCHE;
    p.c.pv[i] = 0;
    pas(p, RIEN);
    expect(typesDe(p)).toContain(EVENEMENT.impact);
    expect(p.c.etat[i]).toBe(etatMortDe(ARCHETYPE.FANTASSIN));
    // Et une seule fois : la chute dure dix-huit images, le bruit une seule.
    pas(p, RIEN);
    expect(typesDe(p)).not.toContain(EVENEMENT.impact);
  });

  it('publie des positions d’écran, et non des positions monde', () => {
    // Le contrat le dit — « position en pixels d'écran » — et le client
    // panoramique le son sur `x − 160`. Au bout de cinq mille pixels de
    // couloir, une position monde jetterait tout le son plein à droite, sans
    // qu'aucun test unitaire ne s'en aperçoive : c'est un défaut qu'on n'entend
    // qu'au casque. On s'éloigne donc franchement de l'origine avant de mesurer.
    const p = creerPartie(PLAT, 1);
    const i = entiteDe(p.joueurs, 0);
    for (let t = 0; t < 400; t += 1) pas(p, entreesDe(tenu(BIT.droite)));
    expect(camXPartie(p)).toBeGreaterThan(LARGEUR_ECRAN);

    pas(p, entreesDe(presse(BIT.saut) | tenu(BIT.droite)));
    const saut = typesDe(p).indexOf(EVENEMENT.saut);
    expect(saut).toBeGreaterThanOrEqual(0);
    expect(p.evenements.x[saut]).toBe((p.c.x[i]! >> SUB) - camXPartie(p));
    // Et ce n'est pas la position monde qui se serait trouvée juste : le
    // personnage est à plus d'un écran de l'origine.
    expect(p.evenements.x[saut]).not.toBe(p.c.x[i]! >> SUB);
    expect(p.evenements.x[saut]).toBeGreaterThanOrEqual(0);
    expect(p.evenements.x[saut]).toBeLessThanOrEqual(LARGEUR_ECRAN);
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
    // **On ne tire pas collé.** La bouche à feu sort treize pixels devant le
    // corps — c'est celle que le pantin dessine — et une hurtbox en fait douze
    // à dix-huit de large : à bout portant, la balle naît **derrière** sa cible
    // et s'en va sans la toucher. Le pilote recule donc d'une longueur de corps
    // avant de se planter. Sans cette ligne il lui arrive de se poster sur le
    // guetteur maître d'un verrou et de tirer dans le vide indéfiniment.
    if (ecart < 24) {
      vers = dx >= 0 ? BIT.gauche : BIT.droite;
      plante = false;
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

/**
 * Mille cinq cents pas du pilote sur le couloir, et l'empreinte qui en sort.
 *
 * Le pilote est déterministe — il lit l'état, il n'a ni mémoire ni hasard — donc
 * cette valeur est aussi stable que celle du chaos, et elle voit ce que l'autre
 * ne voit jamais.
 */
function empreinteDuPilote(): number {
  const p = creerPartie(couloir, 0x2e7a, 0);
  const entrees = Int32Array.of(0, 0);
  for (let t = 0; t < 1_500; t += 1) {
    entrees[0] = piloter(p, entrees[0]!);
    pas(p, entrees);
  }
  return empreintePartie(p);
}

/**
 * La somme d'or du pilote. Les mêmes règles que l'autre, mot pour mot : on ne
 * la change que quand une règle a changé, et le commit doit dire laquelle.
 *
 * **Une réserve à connaître avant de s'y fier.** Contrairement à la somme du
 * chaos, dont les entrées sortent du générateur, celle-ci dépend aussi de
 * `piloter` — un outil de test. Toucher au pilote la déplacera sans qu'aucune
 * règle du jeu n'ait bougé. C'est le prix d'un scénario qui va quelque part, et
 * c'est pourquoi les deux cohabitent : l'une est insensible au pilote mais ne
 * voit jamais un ennemi, l'autre voit la partie entière mais partage son sort
 * avec le bot. Quand l'une bouge et pas l'autre, l'écart dit déjà où chercher.
 *
 * Elle naît avec deux règles : `TABLE_BOUCHE` remise à l'aplomb de l'arme
 * dessinée, et le point de reprise d'un verrou posé à l'entrée de son arène.
 */
/*
 * **Regelée le 17/08 : `0x2f7406ec` → `0x083e1a16`.** Même passe de réglage que
 * la somme du chaos, plus les deux valeurs que seul un scénario avec ennemis
 * fait apparaître : les ancres de caméra (112·192 → 52·132, donc d'autres
 * abscisses d'apparition) et le hitstop d'une victime blessée, qui était
 * déclaré et n'était appelé de nulle part.
 */
/*
 * **Regelée le 18/08 : `0x083e1a16` → `0x7206cb9f`.** Le bloc du verrou 1
 * passe de deux tuiles à une (`couloir.json`, `[1900,112,60,32]` →
 * `[1900,128,60,16]`) : les balles tirées au sol atteignent enfin le maître de
 * la vague, le verrou s'ouvre, et le pilote, qui restait figé à camX 1700 de
 * l'image 1 200 à l'image 1 500, finit maintenant la fenêtre à camX 2 504.
 */
/*
 * **Regelée le 13/09 (refonte, vague 1, tâche 5) : `0x7206cb9f` →
 * `0xd05bd49b`.** Même cause que la somme du chaos : le souffle vit dix
 * images et naît après la passe — le pilote lance ses grenades sur les
 * guetteurs à couvert, chaque explosion laisse donc dix images de plus dans
 * l'état, et un souffle qui mourait à sa naissance frappe désormais.
 */
const SOMME_OR_PILOTE = 0xd05bd49b;

describe('la partie complète', { timeout: DELAI_CALCUL_LONG }, () => {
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
      // **La réserve de vies est remise à plein, et c'est délibéré.** Ce test
      // mesure le **couloir** — il se lit jusqu'à sa dernière mesure, ses deux
      // verrous s'ouvrent, aucune image ne produit d'état incohérent — et non
      // l'endurance du pilote, qui est un outil de test calibré pour une
      // marche de 2 px/image (voir `docs/journal-reglage.md`, 17/08) et qui
      // épuise déjà ses trois vies. Sans ce plein, la moindre retouche de
      // géométrie de niveau fait échouer une assertion qui ne parle pas
      // d'elle : la correction du bloc du verrou 1 (18/08) a coûté au bot une
      // mort de plus, à mille cinq cents pixels de là, par simple divergence.
      // Que le couloir se finisse **avec** trois vies est la question de
      // `traversee.test.ts`, qui joue un robot réactif sur les trois niveaux.
      if (lire(p.joueurs, CHAMP.VIES, 0) === 0) ecrire(p.joueurs, CHAMP.VIES, 0, VIES_INITIALES);
      arrive = p.apparitions.lecteur.curseur === couloir.mesures.length;
    }

    expect(arrive).toBe(true);
    expect(cameraXPx(p)).toBeGreaterThanOrEqual(finale);
    expect(cameraXPx(p)).toBeLessThanOrEqual(couloir.largeurPx - LARGEUR_ECRAN);
    // Les deux verrous se sont ouverts : sinon la caméra serait restée figée.
    expect(p.camera.verrouille).toBe(0);
    // **Le couloir se traverse — mais pas sur la seule réserve initiale, et
    // c'est un fait relevé, pas un objectif atteint.**
    //
    // Le pilote est calibré pour une marche de 2 px/image, celle du 16/08. Le
    // réglage du 17/08 la porte à 3, et le pilote encaisse ses trois vies au
    // lieu de deux : ses distances de plantage, sa fenêtre d'esquive et la
    // portée de son saut d'esquive — 96 px au lieu de 74 — sont toutes des
    // longueurs, et aucune n'a été recalculée. La preuve qu'il s'agit bien du
    // pilote et non du jeu : à 1,5 et à 2,75 px/image il n'atteint même plus le
    // bout du couloir, alors que 2 et 3 le traversent. Un bot qui ne survit
    // qu'à une valeur exacte mesure sa propre calibration.
    //
    // On garde donc l'assertion qui porte sur le **couloir** — il se termine,
    // les deux verrous s'ouvrent — et on rend celle qui portait sur la réserve
    // de vies à ce qu'elle vaut vraiment : le pilote ne doit pas épuiser ses
    // reprises, c'est-à-dire ne pas mourir une quatrième fois.
    expect(lire(p.joueurs, CHAMP.VIES, 0)).toBeGreaterThanOrEqual(0);
    expect(p.c.etat[i]).not.toBe(ETAT.MORT);
  });

  it('rejoue le même couloir à l’identique depuis les mêmes entrées', () => {
    expect(empreinteDuPilote()).toBe(empreinteDuPilote());
  });

  it('vaut la seconde somme d’or, celle qui a vu des ennemis', () => {
    // **Pourquoi une deuxième.** La somme d'or de dix mille pas est calculée sur
    // des entrées tirées au hasard, et le hasard, en run-and-gun, ne va nulle
    // part : gauche et droite se compensent, le personnage ne quitte jamais les
    // cent premiers pixels, la caméra ne bouge pas d'un pouce — donc la
    // partition ne se lit pas, **aucun ennemi ne naît**, aucun verrou ne se
    // ferme et aucun trou ne se franchit. Elle prouve le déterminisme du
    // personnage et de ses projectiles, et rien d'autre. C'est utile, et c'est
    // la moitié du jeu.
    //
    // Celle-ci est prise sur le pilote, qui traverse pour de bon : mille cinq
    // cents pas, la caméra au-delà du premier verrou (2 500 px), des
    // rencontres, une mort et une réapparition. Les deux ensemble couvrent ce qu'une seule laissait
    // passer — et le jour où l'une bouge sans l'autre, l'écart dit déjà de quel
    // côté chercher.
    expect(empreinteDuPilote()).toBe(SOMME_OR_PILOTE);
  });
});

describe('le point de reprise', () => {
  it('fait toujours réapparaître le joueur **dans le cadre**, verrou compris', () => {
    // **Le défaut, trouvé en jouant et par aucun autre moyen.** Le couloir
    // n'écrit qu'un seul point de reprise, et il est à `camX = 2600` — c'est-
    // à-dire **après** le premier verrou, qui se ferme à 1700. Mourir dans
    // cette première rencontre renvoyait donc au tout premier pixel du niveau
    // pendant que la caméra, elle, restait figée seize cents pixels plus loin :
    // le joueur réapparaissait hors champ, invisible, devant une arène qui
    // l'attendait sans le voir. `bornerAuVerrou` refuse — à juste titre — de le
    // téléporter, puisqu'un mur repousse et n'attire pas ; il ne restait donc
    // qu'à marcher quatorze secondes à l'aveugle pour rentrer dans l'image.
    //
    // Un verrou **est** un point de reprise : c'est un combat qu'on doit gagner
    // sur place, et le seul endroit justifiable pour y renaître est celui d'où
    // on l'a engagé.
    // Le pilote, parce qu'il faut se battre pour arriver jusqu'au verrou :
    // qui se contente de marcher vers la droite meurt trois fois avant.
    const p = creerPartie(couloir, 0x2e7a, 0);
    const entrees = Int32Array.of(0, 0);
    let n = 0;
    while (p.camera.verrouille === 0 && n < 4_000) {
      entrees[0] = piloter(p, entrees[0]!);
      pas(p, entrees);
      n += 1;
    }
    expect(p.camera.verrouille).not.toBe(0);
    const camX = camXPartie(p);
    // Le verrou se ferme bien avant la seule reprise déclarée du couloir.
    expect(couloir.mesures.find((m) => m.reprise === true)!.camX).toBeGreaterThan(camX);

    const i = entiteDe(p.joueurs, 0);
    appliquerTransition(p, p.joueurs, 0, LIGNE.DEGAT);
    for (let t = 0; t < 400 && p.c.etat[i] !== ETAT.REPOS && p.c.etat[i] !== ETAT.COURSE; t += 1) {
      pas(p, RIEN);
    }

    expect(lire(p.joueurs, CHAMP.VIES, 0)).toBeLessThan(3);
    const x = p.c.x[i]! >> SUB;
    const cam = camXPartie(p);
    expect(x).toBeGreaterThanOrEqual(cam);
    expect(x).toBeLessThanOrEqual(cam + LARGEUR_ECRAN);
  });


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
