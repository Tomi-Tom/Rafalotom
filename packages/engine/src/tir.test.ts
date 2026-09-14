import { describe, expect, it } from 'vitest';
import { BIT, FRONT, type FileEvenements } from './contrat.js';
import { BOITES, COUCHE_COLLISION, HIT, resoudreCombat, SILHOUETTE } from './combat.js';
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
import {
  ARCHETYPE,
  creerEnnemi,
  DIFFICULTE_PROTOTYPE,
  PARAM,
  parametre,
} from './ennemis.js';
import { fx } from './fixe.js';
import { creerFileEvenements } from './impact.js';
import {
  appliquerTransition,
  CHAMP,
  creerJoueur,
  creerJoueurs,
  entiteDe,
  ETAT,
  GRENADES_A_LA_REPRISE,
  lire,
  LIGNE,
  MARCHE,
  NB_ORIENTATIONS,
  ORIENTATION,
  pasJoueur,
  SIGNAL,
  VISEE_CANON_PAR_ORIENTATION,
  type Joueurs,
} from './joueur.js';
import { pose, SURCOUCHE } from './pose.js';
import { POSE_LONGUEUR } from './poses.js';
import { pointeArme, SQUELETTE_HEROS } from './silhouette.js';
import {
  AMORCE_LANCER,
  DEGAT_BALLE,
  DEGAT_GRENADE,
  emettreGrenade,
  emettreSouffle,
  GRAVITE_GRENADE,
  MAX_GRENADES_VOL,
  MECHE_GRENADE,
  pasProjectiles,
  pasTir,
  PHASE_CROISSANCE_SOUFFLE,
  PHASE_HALO_SOUFFLE,
  RAYON_SOUFFLE,
  VIE_SOUFFLE,
  rebond,
  recompterProjectiles,
  TABLE_BOUCHE,
  TABLE_LANCER,
  TABLE_TIR,
  V_BALLE_DIAG,
  VIE_BALLE,
} from './tir.js';
import { CADENCE_ACCROUPI, CADENCE_DEBOUT, MAX_BALLES_JOUEUR, UN, V_BALLE } from './reglages.js';

// ─── L'échafaudage ──────────────────────────────────────────────────────────

const D = 1 << BIT.droite;
const B = 1 << BIT.bas;
const TIR = 1 << BIT.tir;
const GRENADE = 1 << BIT.grenade;
const VERROU = 1 << BIT.verrou;

const mot = (tenu: number, fronts = 0): number => tenu | (fronts << FRONT);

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

/** Une image complète : personnage, actions, projectiles, horloge. */
function image(s: Scene, motImage: number): number {
  pasJoueur(s.m, s.d, s.jo, 0, motImage);
  pasTir(s.m, s.jo, 0, motImage, s.file);
  const signaux = lire(s.jo, CHAMP.SIGNAUX, 0);
  pasProjectiles(s.m, s.d, s.file);
  s.m.s[SCA.numeroImage] = s.m.s[SCA.numeroImage]! + 1;
  return signaux;
}

function stabiliser(s: Scene): void {
  for (let k = 0; k < 4; k += 1) image(s, 0);
}

const compter = (m: Monde, genre: number): number => {
  let n = 0;
  for (let i = 0; i < 256; i += 1) {
    if (m.c.genre[i] === genre && (m.c.drapeaux[i]! & DRAPEAU.MORT) === 0) n += 1;
  }
  return n;
};

// ─── Les trois tables ───────────────────────────────────────────────────────

describe('les tables de onze', () => {
  it('font vingt-deux entiers chacune, sans trou', () => {
    for (const t of [TABLE_TIR, TABLE_LANCER, TABLE_BOUCHE]) {
      expect(t.length).toBe(NB_ORIENTATIONS * 2);
      for (let k = 0; k < t.length; k += 1) expect(Number.isInteger(t[k]!)).toBe(true);
    }
  });

  it('donne la même norme aux huit directions de tir', () => {
    // Les diagonales sont à 1448 et non à 1448,15 : l'écart de norme est de
    // 0,02 %, écrit une fois pour toutes plutôt que recalculé par une racine à
    // chaque balle.
    expect(V_BALLE_DIAG).toBe(1448);
    for (let o = 0; o < NB_ORIENTATIONS; o += 1) {
      const vx = TABLE_TIR[o * 2]!;
      const vy = TABLE_TIR[o * 2 + 1]!;
      const norme2 = vx * vx + vy * vy;
      const attendu = V_BALLE * V_BALLE;
      expect(Math.abs(norme2 - attendu) / attendu).toBeLessThan(0.001);
    }
  });

  it('est parfaitement symétrique en miroir', () => {
    // 0↔9, 1↔8, 2↔7, 3↔6, 4↔5 : la gauche est la droite, au signe de `vx` près.
    const paires = [[0, 9], [1, 8], [2, 7], [3, 6], [4, 5]];
    for (const [a, b] of paires) {
      for (const t of [TABLE_TIR, TABLE_LANCER, TABLE_BOUCHE]) {
        expect(t[b! * 2]! + t[a! * 2]!).toBe(0);
        expect(t[b! * 2 + 1]).toBe(t[a! * 2 + 1]!);
      }
    }
  });

  it('pose chaque bouche à feu là où le pantin dessine son arme', () => {
    // Le défaut que ce test attrape a survécu à cinq cents autres : la table de
    // la spécification 03 est écrite depuis le **centre du corps**, le moteur
    // l'appliquait à la **ligne des pieds**. Onze à dix-neuf pixels d'écart —
    // invisibles en test unitaire, évidents à la première image affichée, où la
    // balle sortait des chevilles d'un personnage qui tient son arme à l'épaule.
    // `pointeArme` est la seule autorité sur ce pixel ; `ennemis.ts` l'appelle
    // déjà pour ses propres tirs. Ici on vérifie que la table du joueur dit la
    // même chose qu'elle.
    const ANGLES = new Int32Array(POSE_LONGUEUR);
    const hors = new Int32Array(2);
    /** Le sens du corps pour chacune des onze orientations. */
    const SENS = [1, 1, 1, 1, 1, -1, -1, -1, -1, -1, 1];
    for (let o = 0; o < NB_ORIENTATIONS; o += 1) {
      const accroupi =
        o === ORIENTATION.ACCROUPI_DROITE || o === ORIENTATION.ACCROUPI_GAUCHE;
      pose(
        ANGLES,
        accroupi ? ETAT.ACCROUPI : ETAT.REPOS,
        0,
        VISEE_CANON_PAR_ORIENTATION[o]!,
        SURCOUCHE.AUCUNE,
        0,
      );
      pointeArme(SQUELETTE_HEROS, ANGLES, 0, 0, SENS[o]!, hors);
      expect([TABLE_BOUCHE[o * 2], TABLE_BOUCHE[o * 2 + 1]], `orientation ${o}`)
        .toEqual([hors[0], hors[1]]);
    }
  });

  it('ne fait jamais naître une bouche à feu sous les pieds', () => {
    // Y compris le lâcher vertical : une grenade posée douze pixels sous la
    // ligne des pieds naît **dans** la pierre, et le sol la renvoie n'importe où.
    for (let o = 0; o < NB_ORIENTATIONS; o += 1) {
      expect(TABLE_BOUCHE[o * 2 + 1], `orientation ${o}`).toBeLessThan(0);
    }
  });

  it('fige l’arc de la grenade, mesuré sur la simulation discrète', () => {
    /** L'intégration du jeu, à l'identique : `vy += g` puis `y += vy`. */
    function arc(o: number): { images: number; portee: number; apex: number } {
      let vx = TABLE_LANCER[o * 2]!;
      let vy = TABLE_LANCER[o * 2 + 1]!;
      let x = 0;
      let y = 0;
      let apex = 0;
      for (let n = 1; n <= 400; n += 1) {
        vy += GRAVITE_GRENADE;
        y += vy;
        x += vx;
        if (-y > apex) apex = -y;
        if (y >= 0) return { images: n, portee: x, apex };
      }
      throw new Error('la grenade ne retombe pas');
    }

    // Le lancer horizontal porte 108,5 px et non les ~119 px de la formule
    // continue : c'est la simulation qui fait foi, pas la formule.
    const droit = arc(ORIENTATION.DROITE);
    expect(droit.images).toBe(31);
    expect(droit.portee).toBe(27776);
    expect(droit.portee >> 8).toBe(108);
    expect(droit.apex >> 8).toBe(35);

    // Le mortier : 73 px de haut, retombe à 45 px de soi.
    const mortier = arc(ORIENTATION.HAUT_DROITE);
    expect(mortier.images).toBe(45);
    expect(mortier.portee >> 8).toBe(45);
    expect(mortier.apex >> 8).toBe(73);

    // Le jet tendu, disponible en l'air seulement.
    const tendu = arc(ORIENTATION.BAS_DIAG_DROITE);
    expect(tendu.images).toBe(13);
    expect(tendu.portee >> 8).toBe(58);
  });

  it('lâche la grenade sous soi au code 10', () => {
    expect(TABLE_LANCER[ORIENTATION.BAS_VERTICAL * 2]).toBe(0);
    expect(TABLE_LANCER[ORIENTATION.BAS_VERTICAL * 2 + 1]).toBe(UN);
    // Elle est **posée** et non jetée : sa bouche est la plus basse des onze,
    // c'est-à-dire celle qui tombe le plus près des pieds sans passer dessous.
    let laPlusBasse = -1 << 30;
    for (let o = 0; o < NB_ORIENTATIONS; o += 1) {
      const y = TABLE_BOUCHE[o * 2 + 1]!;
      if (y > laPlusBasse) laPlusBasse = y;
    }
    expect(TABLE_BOUCHE[ORIENTATION.BAS_VERTICAL * 2 + 1]).toBe(laPlusBasse);
  });

  it('accorde le rayon de souffle à la boîte du souffle', () => {
    const largeur = BOITES[SILHOUETTE.SOUFFLE * 8 + HIT + 2]!;
    expect(RAYON_SOUFFLE >> 8).toBe(largeur >> 1);
    expect(RAYON_SOUFFLE).toBe(8192);
  });

  it('rebondit sans une seule division', () => {
    expect(rebond(1000)).toBe(375);
    expect(rebond(UN)).toBe(96);
    expect(rebond(0)).toBe(0);
  });
});

// ─── La cadence ─────────────────────────────────────────────────────────────

describe('la cadence', () => {
  function compterTirs(tenu: number, images: number): number {
    const s = plaine();
    stabiliser(s);
    let n = 0;
    for (let k = 0; k < images; k += 1) {
      const signaux = image(s, mot(tenu, k === 0 ? tenu : 0));
      if ((signaux & SIGNAL.TIR) !== 0) n += 1;
    }
    return n;
  }

  it('donne huit balles en soixante images debout', () => {
    expect(CADENCE_DEBOUT).toBe(8);
    expect(compterTirs(TIR, 60)).toBe(8);
  });

  it('en donne dix accroupi — l’accroupissement est une décision', () => {
    expect(CADENCE_ACCROUPI).toBe(6);
    expect(compterTirs(TIR | B, 60)).toBe(10);
  });

  it('ne récompense jamais le martèlement', () => {
    // Tir tapoté à chaque image : le maintien suffit, marteler ne donne pas une
    // balle de plus. C'est un compteur d'images, pas un compteur d'appuis.
    const s = plaine();
    stabiliser(s);
    let n = 0;
    for (let k = 0; k < 60; k += 1) {
      const tenu = k % 2 === 0 ? TIR : 0;
      const signaux = image(s, mot(tenu, tenu));
      if ((signaux & SIGNAL.TIR) !== 0) n += 1;
    }
    expect(n).toBe(8);
  });

  it('ne change pas d’un cheveu sous verrouillage', () => {
    // Le verrou est un mode de déplacement, pas un mode de tir.
    expect(compterTirs(TIR | VERROU, 60)).toBe(compterTirs(TIR, 60));
  });

  it('ne dépasse jamais le plafond de six balles vives', () => {
    const s = plaine();
    stabiliser(s);
    for (let k = 0; k < 200; k += 1) {
      image(s, mot(TIR, k === 0 ? TIR : 0));
      expect(lire(s.jo, CHAMP.BALLES_VIVES, 0)).toBeLessThanOrEqual(MAX_BALLES_JOUEUR);
    }
  });
});

describe('la balle', () => {
  it('part de la bouche à feu, avec la vitesse de sa direction', () => {
    const s = plaine();
    stabiliser(s);
    // On vise en haut-diagonale droite : orientation 1.
    pasJoueur(s.m, s.d, s.jo, 0, mot(D | (1 << BIT.haut) | TIR, TIR));
    expect(lire(s.jo, CHAMP.ORIENTATION, 0)).toBe(ORIENTATION.HAUT_DIAG_DROITE);
    const i = entiteDe(s.jo, 0);
    const x0 = s.m.c.x[i]!;
    const y0 = s.m.c.y[i]!;
    pasTir(s.m, s.jo, 0, mot(D | (1 << BIT.haut) | TIR, TIR), s.file);

    let balle = -1;
    for (let k = 0; k < 256; k += 1) if (s.m.c.genre[k] === GENRE.TIR_JOUEUR) balle = k;
    expect(balle).toBeGreaterThanOrEqual(0);
    expect(s.m.c.vx[balle]).toBe(V_BALLE_DIAG);
    expect(s.m.c.vy[balle]).toBe(-V_BALLE_DIAG);
    // La bouche de la diagonale haute : 9,68 px devant, 28,17 px au-dessus des
    // pieds — c'est-à-dire le bout du canon que le pantin dessine, et non un
    // décalage écrit à la main.
    expect(s.m.c.x[balle]).toBe(x0 + TABLE_BOUCHE[ORIENTATION.HAUT_DIAG_DROITE * 2]!);
    expect(s.m.c.y[balle]).toBe(y0 + TABLE_BOUCHE[ORIENTATION.HAUT_DIAG_DROITE * 2 + 1]!);
    expect(s.m.c.y[balle]).toBeLessThan(y0 - 20 * UN);
    expect(s.m.c.anim[balle]).toBe(SILHOUETTE.BALLE_JOUEUR);
  });

  it('vit quarante images, soit la largeur de l’écran', () => {
    expect(VIE_BALLE).toBe(40);
    expect((VIE_BALLE * V_BALLE) >> 8).toBe(320);
    const s = plaine();
    stabiliser(s);
    // Vers le haut : rien à heurter, la balle ne meurt que de sa minuterie.
    image(s, mot(TIR | (1 << BIT.haut), TIR));
    expect(compter(s.m, GENRE.TIR_JOUEUR)).toBe(1);
    for (let k = 0; k < VIE_BALLE - 1; k += 1) image(s, 0);
    expect(compter(s.m, GENRE.TIR_JOUEUR)).toBe(0);
  });

  it('ne se compte jamais elle-même comme cible', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(TIR, TIR));
    let balle = -1;
    for (let k = 0; k < 256; k += 1) if (s.m.c.genre[k] === GENRE.TIR_JOUEUR) balle = k;
    // Le propriétaire est l'identifiant complet, génération comprise : c'est ce
    // qui empêche une balle de tuer son tireur après réutilisation de son
    // emplacement.
    expect(s.m.c.proprietaire[balle]).toBe(lire(s.jo, CHAMP.ID, 0));
  });

  it('vaut ce que le barème d’en face dit qu’elle vaut : un fantassin, trois guetteurs', () => {
    // Les deux domaines ont chiffré la même chose dans deux unités différentes,
    // et personne ne les a mises côte à côte. `05-ennemis` écrit ses points de
    // vie **en balles** — « 10 : une balle de pistolet », « 30 : trois balles ;
    // sa difficulté est de le toucher, pas de l'user » — pendant que
    // `03-personnage` posait `DEGAT_BALLE = 1`, « l'arme unique du prototype est
    // l'étiage ». Avec un point de dégât, le fantassin encaisse dix coups et le
    // guetteur trente : quatre secondes de tir soutenu à découvert par
    // guetteur, c'est-à-dire exactement l'usure que le barème d'en face
    // refuse par écrit. C'est la barème qui a raison — il porte une décision de
    // jeu, l'autre ne portait qu'un ordre de grandeur.
    //
    // Le test est écrit sur le rapport, pas sur la constante : il reste vrai si
    // l'on retouche les deux ensemble, et il tombe si l'on n'en touche qu'une.
    const D3 = DIFFICULTE_PROTOTYPE;
    expect(parametre(ARCHETYPE.FANTASSIN, D3, 0, PARAM.PV)).toBe(DEGAT_BALLE);
    expect(parametre(ARCHETYPE.GUETTEUR, D3, 0, PARAM.PV)).toBe(3 * DEGAT_BALLE);
    // La tourelle, elle, est bien l'ennemi qu'on use : six balles, et c'est la
    // seule variante du prototype dont ce soit vrai.
    expect(parametre(ARCHETYPE.GUETTEUR, D3, 3, PARAM.PV)).toBe(6 * DEGAT_BALLE);
  });

  it('abat un fantassin d’un seul coup, à la portée où il vous voit', () => {
    // La preuve en simulation plutôt qu'en arithmétique : c'est le croisement
    // réel qui décide, pas la table.
    const m = creerMonde(1);
    const id = creerEnnemi(m, ARCHETYPE.FANTASSIN, 100, 100, 0, -1, 100, 0, -1, DIFFICULTE_PROTOTYPE);
    const e = indexDe(id);
    const b = indexDe(creerEntite(m, GENRE.TIR_JOUEUR, fx(100), fx(88)));
    m.c.anim[b] = SILHOUETTE.BALLE_JOUEUR;
    m.c.couche[b] = COUCHE_COLLISION.TIR_JOUEUR;
    m.c.masque[b] = COUCHE_COLLISION.ENNEMI;
    m.c.degats[b] = DEGAT_BALLE;
    m.c.regard[b] = 1;

    resoudreCombat(m);
    expect(m.c.pv[e]!).toBeLessThanOrEqual(0);
  });
});

// ─── La grenade ─────────────────────────────────────────────────────────────

describe('la grenade', () => {
  it('part huit images après l’appui, et consomme une unité', () => {
    expect(AMORCE_LANCER).toBe(8);
    const s = plaine();
    stabiliser(s);
    expect(lire(s.jo, CHAMP.GRENADES, 0)).toBe(GRENADES_A_LA_REPRISE);
    image(s, mot(GRENADE, GRENADE));
    expect(lire(s.jo, CHAMP.AMORCE_GRENADE, 0)).toBe(AMORCE_LANCER);
    for (let k = 1; k < AMORCE_LANCER; k += 1) {
      image(s, 0);
      expect(compter(s.m, GENRE.GRENADE)).toBe(0);
    }
    const signaux = image(s, 0);
    expect(signaux & SIGNAL.GRENADE).not.toBe(0);
    expect(compter(s.m, GENRE.GRENADE)).toBe(1);
    expect(lire(s.jo, CHAMP.GRENADES, 0)).toBe(GRENADES_A_LA_REPRISE - 1);
  });

  it('ne cloue jamais le joueur pendant l’amorce', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(GRENADE | D, GRENADE | D));
    for (let k = 1; k <= AMORCE_LANCER; k += 1) {
      image(s, mot(D));
      // Le déplacement est conservé : l'amorce est une pose, pas un ancrage.
      expect(s.m.c.vx[entiteDe(s.jo, 0)]).toBe(MARCHE);
    }
  });

  it('refuse la troisième en vol, et rend le tampon sans le consommer', () => {
    const s = plaine();
    stabiliser(s);
    // Deux lancers menés à terme.
    for (let g = 0; g < MAX_GRENADES_VOL; g += 1) {
      image(s, mot(GRENADE, GRENADE));
      for (let k = 0; k < AMORCE_LANCER; k += 1) image(s, 0);
    }
    expect(lire(s.jo, CHAMP.GRENADES_VIVES, 0)).toBe(MAX_GRENADES_VOL);
    const restantes = lire(s.jo, CHAMP.GRENADES, 0);

    image(s, mot(GRENADE, GRENADE));
    for (let k = 0; k < 8; k += 1) image(s, 0);
    expect(lire(s.jo, CHAMP.GRENADES, 0)).toBe(restantes);
    expect(lire(s.jo, CHAMP.TAMPON_GRENADE, 0)).toBe(0);
    expect(lire(s.jo, CHAMP.AMORCE_GRENADE, 0)).toBe(0);
  });

  it('explose au bout de quatre-vingt-dix images et laisse un souffle', () => {
    expect(MECHE_GRENADE).toBe(90);
    const s = plaine();
    stabiliser(s);
    image(s, mot(GRENADE, GRENADE));
    for (let k = 0; k < AMORCE_LANCER; k += 1) image(s, 0);
    expect(compter(s.m, GENRE.GRENADE)).toBe(1);
    // La grenade vieillit déjà dans l'image de son lancer — `pasTir` la crée
    // avant `pasProjectiles` — : quatre-vingt-dix passes, dont la première
    // est celle de sa naissance, donc quatre-vingt-neuf images de plus.
    for (let k = 1; k < MECHE_GRENADE - 1; k += 1) {
      image(s, 0);
      expect(compter(s.m, GENRE.SOUFFLE)).toBe(0);
    }
    image(s, 0);
    expect(compter(s.m, GENRE.GRENADE)).toBe(0);
    const souffles: number[] = [];
    for (let k = 0; k < 256; k += 1) {
      if (s.m.c.genre[k] === GENRE.SOUFFLE && (s.m.c.drapeaux[k]! & DRAPEAU.MORT) === 0) souffles.push(k);
    }
    expect(souffles.length).toBe(1);
    expect(s.m.c.degats[souffles[0]!]).toBe(DEGAT_GRENADE);
    expect(s.m.c.anim[souffles[0]!]).toBe(SILHOUETTE.SOUFFLE);
  });

  it('le souffle reste visible plusieurs images, pas une seule (P1 : explosion invisible)', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(GRENADE, GRENADE));
    for (let k = 0; k < AMORCE_LANCER; k += 1) image(s, 0);
    for (let k = 1; k < MECHE_GRENADE; k += 1) image(s, 0);
    image(s, 0); // l'explosion est apparue une image plus tôt, cf. juste au-dessus
    expect(compter(s.m, GENRE.SOUFFLE)).toBe(1);
    image(s, 0);
    expect(compter(s.m, GENRE.SOUFFLE)).toBe(1);
  });

  it('grandit sur huit images puis laisse un halo qui décroît sur vingt (geste 2)', () => {
    // La tâche 5 avait porté la mèche visible de 1 à 10 images pour que l'arme
    // se voie ; elle ne la mettait pas en scène. Les deux phases du geste 2 sont
    // ici, en images, et le rendu les lit — il ne les redécoupe pas.
    expect(PHASE_CROISSANCE_SOUFFLE).toBe(8);
    expect(PHASE_HALO_SOUFFLE).toBe(20);
    expect(VIE_SOUFFLE).toBe(PHASE_CROISSANCE_SOUFFLE + PHASE_HALO_SOUFFLE);
  });

  it('le souffle vit exactement VIE_SOUFFLE images, quel que soit son emplacement', () => {
    // Le souffle naît après la passe des projectiles : son index dans le
    // bassin — avant ou après celui de la grenade — ne change plus sa durée.
    expect(VIE_SOUFFLE).toBe(28);
    const s = plaine();
    stabiliser(s);
    image(s, mot(GRENADE, GRENADE));
    for (let k = 0; k < AMORCE_LANCER; k += 1) image(s, 0);
    let attente = 0;
    while (compter(s.m, GENRE.SOUFFLE) === 0 && attente < MECHE_GRENADE) {
      image(s, 0);
      attente += 1;
    }
    expect(attente).toBe(MECHE_GRENADE - 1);
    let visibles = 0;
    while (compter(s.m, GENRE.SOUFFLE) === 1 && visibles <= VIE_SOUFFLE) {
      image(s, 0);
      visibles += 1;
    }
    expect(visibles).toBe(VIE_SOUFFLE);
  });

  it('le souffle ne blesse qu’une fois, quelle que soit sa durée à l’écran', () => {
    // Un guetteur à trois balles, posé au cœur du souffle : il en ressort avec
    // exactement une grenade de dégâts, pas une par image visible.
    const m = creerMonde(1);
    const e = indexDe(creerEnnemi(m, ARCHETYPE.GUETTEUR, 100, 100, 0, -1, 100, 0, -1, DIFFICULTE_PROTOTYPE));
    const pvAvant = m.c.pv[e]!;
    expect(pvAvant).toBeGreaterThan(DEGAT_GRENADE);
    const d = creerDecor(40, 12);
    const file = creerFileEvenements(64);
    emettreSouffle(m, fx(100), fx(100));
    for (let k = 0; k <= VIE_SOUFFLE; k += 1) {
      resoudreCombat(m);
      pasProjectiles(m, d, file);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    expect(compter(m, GENRE.SOUFFLE)).toBe(0);
    expect(m.c.pv[e]).toBe(pvAvant - DEGAT_GRENADE);
  });

  it('rebondit à trois huitièmes, par décalage', () => {
    const s = plaine();
    // Lâchée en l'air, sans passer par le joueur : on veut la seule mécanique.
    const k = emettreGrenade(s.m, s.jo, 0, ORIENTATION.BAS_VERTICAL);
    s.m.c.y[k] = fx(120);
    let avant = 0;
    for (let n = 0; n < 60; n += 1) {
      const vyEntrant = s.m.c.vy[k]!;
      pasProjectiles(s.m, s.d, s.file);
      s.m.s[SCA.numeroImage] = s.m.s[SCA.numeroImage]! + 1;
      if (s.m.c.vy[k]! < 0) {
        avant = vyEntrant + GRAVITE_GRENADE;
        expect(s.m.c.vy[k]).toBe(-rebond(avant));
        return;
      }
    }
    throw new Error('la grenade ne rebondit pas');
  });

  it('revient à dix à la réapparition, quel qu’en soit le reste', () => {
    const s = plaine();
    stabiliser(s);
    s.jo.mots[CHAMP.GRENADES * 2] = 3;
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    expect(s.m.c.etat[entiteDe(s.jo, 0)]).toBe(ETAT.TOUCHE);
    for (let k = 0; k < 60; k += 1) image(s, 0);
    expect(lire(s.jo, CHAMP.GRENADES, 0)).toBe(GRENADES_A_LA_REPRISE);
  });

  it('lâche son amorce si le joueur est touché', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(GRENADE, GRENADE));
    expect(lire(s.jo, CHAMP.AMORCE_GRENADE, 0)).toBe(AMORCE_LANCER);
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    image(s, 0);
    expect(lire(s.jo, CHAMP.AMORCE_GRENADE, 0)).toBe(0);
    expect(compter(s.m, GENRE.GRENADE)).toBe(0);
  });
});

// ─── Le comptage ────────────────────────────────────────────────────────────

describe('le comptage des projectiles', () => {
  it('se recompte par balayage plutôt que de se faire confiance', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(TIR | (1 << BIT.haut), TIR));
    expect(lire(s.jo, CHAMP.BALLES_VIVES, 0)).toBe(1);
    // On tue la balle par la bande, sans prévenir personne : un compteur
    // incrémental resterait à un, et le joueur perdrait un tir pour toujours.
    for (let k = 0; k < 256; k += 1) {
      if (s.m.c.genre[k] === GENRE.TIR_JOUEUR) s.m.c.drapeaux[k] = DRAPEAU.MORT;
    }
    recompterProjectiles(s.m, s.jo, 0);
    expect(lire(s.jo, CHAMP.BALLES_VIVES, 0)).toBe(0);
  });
});
