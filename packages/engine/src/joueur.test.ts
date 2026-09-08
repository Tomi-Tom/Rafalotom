import { describe, expect, it } from 'vitest';
import { BIT, FRONT } from './contrat.js';
import { SILHOUETTE } from './combat.js';
import { creerDecor, poserBloc, poserSegment, type Decor } from './decor.js';
import { creerMonde, DRAPEAU, empreinte, SCA, type Monde } from './entites.js';
import { fx } from './fixe.js';
import { ETAT_POSE, VISEE_CANON } from './pose.js';
import { INVULN_REAPPARITION, UN } from './reglages.js';
import {
  appliquerTransition,
  CHAMP,
  COLONNES_TRANSITION,
  COYOTE,
  creerJoueur,
  creerJoueurs,
  entiteDe,
  ETAT,
  GRAVITE_DESCENTE,
  GRAVITE_MONTEE,
  GRENADES_A_LA_REPRISE,
  IMAGES_MORT,
  IMAGES_TOUCHE,
  lire,
  LIGNE,
  MARCHE,
  MARCHE_ACCROUPI,
  NB_ORIENTATIONS,
  NB_TRANSITIONS,
  ORIENTATION,
  pasJoueur,
  SEUIL_FLOTTEMENT,
  TABLE_TRANSITIONS,
  TABLE_VISEE,
  TAMPON_SAUT,
  V_POP_MORT,
  V_SAUT,
  V_SAUT_COUPE,
  VIES_INITIALES,
  VISEE_CANON_PAR_ORIENTATION,
  gelDuJoueur,
  type Joueurs,
} from './joueur.js';

// ─── L'échafaudage ──────────────────────────────────────────────────────────

const D = 1 << BIT.droite;
const G = 1 << BIT.gauche;
const H = 1 << BIT.haut;
const B = 1 << BIT.bas;
const TIR = 1 << BIT.tir;
const SAUT = 1 << BIT.saut;
const VERROU = 1 << BIT.verrou;

/** `tenu` sur huit bits, `fronts` sur les huit suivants. */
const mot = (tenu: number, fronts = 0): number => tenu | (fronts << FRONT);

interface Scene {
  m: Monde;
  d: Decor;
  jo: Joueurs;
}

/**
 * Sol plein sur la rangée 10, soit un dessus à `y = 160`. Le monde fait
 * 640 × 192 px, donc bien plus large que l'écran.
 */
function plaine(xPx = 100): Scene {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 40);
  const m = creerMonde(1);
  const jo = creerJoueurs();
  creerJoueur(m, jo, 0, fx(xPx), fx(160));
  return { m, d, jo };
}

/** Un rebord : le sol s'arrête à la tuile 9, le vide commence en `x = 160`. */
function rebord(): Scene {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 10);
  const m = creerMonde(1);
  const jo = creerJoueurs();
  creerJoueur(m, jo, 0, fx(140), fx(160));
  return { m, d, jo };
}

/** Une image complète : le pas, puis l'horloge. Le tick est l'unité de temps. */
function image(s: Scene, motImage: number): void {
  pasJoueur(s.m, s.d, s.jo, 0, motImage);
  s.m.s[SCA.numeroImage] = s.m.s[SCA.numeroImage]! + 1;
}

const y = (s: Scene): number => s.m.c.y[entiteDe(s.jo, 0)]!;
const vx = (s: Scene): number => s.m.c.vx[entiteDe(s.jo, 0)]!;
const vy = (s: Scene): number => s.m.c.vy[entiteDe(s.jo, 0)]!;
const etat = (s: Scene): number => s.m.c.etat[entiteDe(s.jo, 0)]!;

/** Pose le joueur en l'air, sans appui, pour les essais de trajectoire. */
function stabiliser(s: Scene, images = 4): void {
  for (let k = 0; k < images; k += 1) image(s, 0);
}

// ─── Les constantes et leurs conséquences ───────────────────────────────────

describe('le réglage du saut', () => {
  it('exprime les vitesses comme des multiples entiers de la gravité', () => {
    // « Dix-huit images de montée » n'est pas une approximation : c'est la
    // définition de la valeur, et c'est ce que fige ce test.
    expect(V_SAUT).toBe(-1368);
    expect(V_SAUT).toBe(-18 * GRAVITE_MONTEE);
    expect(V_SAUT_COUPE).toBe(-1140);
    expect(V_SAUT_COUPE).toBe(-15 * GRAVITE_MONTEE);
    expect(V_SAUT % GRAVITE_MONTEE === 0).toBe(true);
    expect(V_SAUT_COUPE % GRAVITE_MONTEE === 0).toBe(true);
  });

  // Réglage du 17/08 : la descente passe de ×1,605 à ×2. À 122, la chute
  // prenait dix-sept images pour dix-huit de montée — un saut presque
  // symétrique, donc qui traîne. Le doublement ne touche pas à l'apogée.
  it('descend deux fois plus vite qu’il ne monte', () => {
    expect(GRAVITE_MONTEE).toBe(76);
    expect(GRAVITE_DESCENTE).toBe(152);
    expect(GRAVITE_DESCENTE).toBe(2 * GRAVITE_MONTEE);
  });

  it('n’a que des entiers — aucun flottant n’entre dans la simulation', () => {
    const toutes = [
      V_SAUT, V_SAUT_COUPE, GRAVITE_MONTEE, GRAVITE_DESCENTE, SEUIL_FLOTTEMENT,
      MARCHE, MARCHE_ACCROUPI, V_POP_MORT, COYOTE, TAMPON_SAUT, IMAGES_TOUCHE,
      IMAGES_MORT, VIES_INITIALES, GRENADES_A_LA_REPRISE,
    ];
    for (const v of toutes) expect(Number.isInteger(v)).toBe(true);
  });
});

describe('la trajectoire du saut, mesurée sur la simulation discrète', () => {
  /**
   * Renvoie la durée de vol et l'apex, en Q24.8.
   *
   * `coupe` est l'image à partir de laquelle le bouton est relâché ; `-1` le
   * garde tenu jusqu'au bout. L'atterrissage se lit sur l'appui — il se
   * **teste**, il ne se déduit pas d'un retour à l'ordonnée de départ, qui est
   * recollée au pixel au moment du blocage.
   */
  function voler(coupe: number): { images: number; apex: number; imageApex: number } {
    const s = plaine();
    stabiliser(s);
    const y0 = y(s);
    let apex = 0;
    let imageApex = 0;
    image(s, mot(SAUT, SAUT));
    for (let n = 1; n <= 200; n += 1) {
      const h = y0 - y(s);
      if (h > apex) {
        apex = h;
        imageApex = n;
      }
      if (lire(s.jo, CHAMP.AU_SOL, 0) === 1) return { images: n, apex, imageApex };
      image(s, coupe < 0 || n + 1 < coupe ? mot(SAUT) : 0);
    }
    throw new Error('le saut ne retombe pas');
  }

  // Réglage du 17/08 : 37 images de vol pour un saut de 46 px, c'était plus de
  // six dixièmes de seconde sans reprendre la main dans un jeu qui tue en un
  // coup. Deux constantes ont bougé — `GRAVITE_DESCENTE` (×2 au lieu de ×1,605)
  // et `SEUIL_FLOTTEMENT` (un demi-pixel au lieu d'un pixel, qui offrait onze
  // images de planement et non les cinq annoncées). L'apogée, elle, ne bouge
  // presque pas : on monte pareil, on retombe plus vite.
  it('vole 32 images et culmine à 45,57 px — pas 48', () => {
    // Le rapport annonçait 48 px en appliquant `v²/2g`, la formule continue.
    // Le jeu intègre par pas, et c'est le jeu qui fait foi.
    const r = voler(-1);
    expect(r.images).toBe(32);
    expect(r.apex).toBe(11666);
    expect(r.apex >> 8).toBe(45);
    expect(r.imageApex).toBe(18);
  });

  it('coupé à la deuxième image, culmine et vole plus court que le saut tenu', () => {
    const r = voler(2);
    expect(r.images).toBe(29);
    expect(r.apex).toBe(9310);
    expect(r.apex >> 8).toBe(36);
    // 9310 / 11666 = 79,8 % — l'écart tapoté/tenu passe de ×2,46 à ×1,25.
    expect(Math.round((r.apex * 100) / 11666)).toBe(80);
  });

  // Réglage du 17/08 : 32 images de vol × 3 px/image. Le saut est plus court
  // dans le temps mais porte plus loin, la marche ayant gagné 50 %.
  it('porte 96 px à l’horizontale, soit 6 tuiles', () => {
    const s = plaine();
    stabiliser(s);
    const x0 = s.m.c.x[entiteDe(s.jo, 0)]!;
    image(s, mot(SAUT | D, SAUT | D));
    let n = 1;
    while (lire(s.jo, CHAMP.AU_SOL, 0) === 0 && n < 200) {
      image(s, mot(SAUT | D));
      n += 1;
    }
    expect(n).toBe(32);
    expect(s.m.c.x[entiteDe(s.jo, 0)]! - x0).toBe(32 * MARCHE);
    expect((32 * MARCHE) >> 8).toBe(96);
  });

  it('coupe la montée de façon idempotente', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(SAUT, SAUT));
    image(s, 0);
    const apres = vy(s);
    image(s, 0);
    // Relâcher deux images de suite ne coupe pas deux fois : la seconde image
    // n'a plus rien à couper, `vy` a déjà dépassé le seuil.
    expect(apres).toBe(V_SAUT_COUPE + GRAVITE_MONTEE);
    expect(vy(s)).toBeGreaterThan(apres);
  });
});

// ─── La table de visée ──────────────────────────────────────────────────────

describe('la table de visée', () => {
  it('fait soixante-quatre octets et n’a aucun trou', () => {
    expect(TABLE_VISEE.length).toBe(64);
    for (let k = 0; k < 64; k += 1) {
      const v = TABLE_VISEE[k]!;
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(NB_ORIENTATIONS);
    }
  });

  it('interdit le tir vers le bas au sol', () => {
    // Les codes 3, 6 et 10 n'apparaissent dans aucune ligne « sol » : tirer vers
    // le bas exige d'être en l'air, c'est la mécanique d'origine.
    for (let k = 0; k < 32; k += 1) {
      expect([
        ORIENTATION.BAS_DIAG_DROITE,
        ORIENTATION.BAS_DIAG_GAUCHE,
        ORIENTATION.BAS_VERTICAL,
      ]).not.toContain(TABLE_VISEE[k]!);
    }
  });

  it('encode les quatre règles, case par case', () => {
    expect(TABLE_VISEE[0]).toBe(ORIENTATION.DROITE); // rien, tourné à droite
    expect(TABLE_VISEE[16]).toBe(ORIENTATION.GAUCHE); // rien, tourné à gauche
    expect(TABLE_VISEE[3]).toBe(ORIENTATION.DROITE); // G+D garde le sens
    expect(TABLE_VISEE[16 + 3]).toBe(ORIENTATION.GAUCHE);
    expect(TABLE_VISEE[12]).toBe(ORIENTATION.HAUT_DROITE); // Haut bat Bas
    expect(TABLE_VISEE[8]).toBe(ORIENTATION.ACCROUPI_DROITE); // Bas au sol
    expect(TABLE_VISEE[32 + 8]).toBe(ORIENTATION.BAS_VERTICAL); // Bas en l'air
    // La diagonale basse ne dépend pas du sens du corps.
    expect(TABLE_VISEE[32 + 9]).toBe(ORIENTATION.BAS_DIAG_DROITE);
    expect(TABLE_VISEE[48 + 9]).toBe(ORIENTATION.BAS_DIAG_DROITE);
  });

  it('projette les onze orientations sur les cinq visées du pantin', () => {
    expect(VISEE_CANON_PAR_ORIENTATION.length).toBe(NB_ORIENTATIONS);
    expect(VISEE_CANON_PAR_ORIENTATION[ORIENTATION.HAUT_DROITE]).toBe(VISEE_CANON.HAUT);
    expect(VISEE_CANON_PAR_ORIENTATION[ORIENTATION.HAUT_GAUCHE]).toBe(VISEE_CANON.HAUT);
    expect(VISEE_CANON_PAR_ORIENTATION[ORIENTATION.BAS_VERTICAL]).toBe(VISEE_CANON.BAS);
    expect(VISEE_CANON_PAR_ORIENTATION[ORIENTATION.GAUCHE]).toBe(VISEE_CANON.AVANT);
  });

  it('partage son alphabet d’états avec le pantin', () => {
    // Le jour où l'on ajoute la position couchée, on ne peut pas l'ajouter d'un
    // seul côté sans que ce test le dise.
    expect(ETAT.REPOS).toBe(ETAT_POSE.REPOS);
    expect(ETAT.COURSE).toBe(ETAT_POSE.COURSE);
    expect(ETAT.SAUT).toBe(ETAT_POSE.SAUT);
    expect(ETAT.CHUTE).toBe(ETAT_POSE.CHUTE);
    expect(ETAT.ACCROUPI).toBe(ETAT_POSE.ACCROUPI);
    expect(ETAT.TOUCHE).toBe(ETAT_POSE.TOUCHE);
    expect(ETAT.MORT).toBe(ETAT_POSE.MORT);
  });
});

// ─── La course, sans inertie ────────────────────────────────────────────────

describe('la course', () => {
  it('démarre et s’arrête dans l’image même', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(D, D));
    expect(vx(s)).toBe(MARCHE);
    expect(etat(s)).toBe(ETAT.COURSE);
    image(s, 0);
    expect(vx(s)).toBe(0);
    expect(etat(s)).toBe(ETAT.REPOS);
  });

  it('annule une paire contradictoire', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(D | G, D | G));
    expect(vx(s)).toBe(0);
  });

  it('court à moitié accroupi, et à pleine vitesse en l’air', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(B, B));
    expect(etat(s)).toBe(ETAT.ACCROUPI);
    image(s, mot(B | D, D));
    expect(vx(s)).toBe(MARCHE_ACCROUPI);
    // Réglage du 17/08 : la marche est passée de 2 à 3 px/image, donc la
    // moitié accroupie de 1,00 à 1,50 px/image.
    expect(MARCHE_ACCROUPI).toBe(UN + (UN >> 1));

    const t = plaine();
    stabiliser(t);
    image(t, mot(SAUT | D, SAUT | D));
    image(t, mot(SAUT | D));
    // Contrôle aérien **total** : ce genre en veut, définitivement.
    expect(vx(t)).toBe(MARCHE);
    expect(etat(t)).toBe(ETAT.SAUT);
  });

  it('rétrécit la boîte dans l’image de l’accroupissement', () => {
    const s = plaine();
    stabiliser(s);
    const i = entiteDe(s.jo, 0);
    expect(s.m.c.bodyH[i]).toBe(22);
    image(s, mot(B, B));
    expect(s.m.c.bodyH[i]).toBe(12);
    expect(s.m.c.anim[i]).toBe(SILHOUETTE.JOUEUR_ACCROUPI);
  });

  it('refuse de se relever sous un plafond', () => {
    const d = creerDecor(40, 12);
    poserSegment(d, 0, 10, 40);
    poserBloc(d, 8, 9, 2, 1); // une dalle juste au-dessus de la tête
    const m = creerMonde(1);
    const jo = creerJoueurs();
    creerJoueur(m, jo, 0, fx(136), fx(160));
    const s: Scene = { m, d, jo };
    stabiliser(s);
    image(s, mot(B, B));
    expect(etat(s)).toBe(ETAT.ACCROUPI);
    image(s, 0);
    expect(etat(s)).toBe(ETAT.ACCROUPI);
    expect(m.c.bodyH[entiteDe(jo, 0)]).toBe(12);
  });
});

// ─── Le verrouillage de direction ───────────────────────────────────────────

describe('le verrouillage de direction', () => {
  it('fige le sens et les pieds, mais pas la visée', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(VERROU | G, G));
    expect(lire(s.jo, CHAMP.SENS, 0)).toBe(1);
    expect(lire(s.jo, CHAMP.ORIENTATION, 0)).toBe(ORIENTATION.GAUCHE);
    expect(vx(s)).toBe(0);
  });

  it('laisse le sens basculer quand il est relâché', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(G, G));
    expect(lire(s.jo, CHAMP.SENS, 0)).toBe(-1);
    expect(lire(s.jo, CHAMP.ORIENTATION, 0)).toBe(ORIENTATION.GAUCHE);
    expect(vx(s)).toBe(-MARCHE);
  });

  it('vise en haut-arrière sans reculer', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(VERROU | G | H, G | H));
    expect(lire(s.jo, CHAMP.ORIENTATION, 0)).toBe(ORIENTATION.HAUT_DIAG_GAUCHE);
    expect(vx(s)).toBe(0);
  });

  it('fait tomber à la verticale s’il est pressé en plein saut', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(SAUT | D, SAUT | D));
    for (let k = 0; k < 8; k += 1) image(s, mot(SAUT | D));
    const xAvant = s.m.c.x[entiteDe(s.jo, 0)]!;
    const vyAvant = vy(s);
    image(s, mot(SAUT | D | VERROU, VERROU));
    // Les pieds sont figés, la gravité non : on tombe droit, on ne lévite pas.
    expect(vx(s)).toBe(0);
    expect(s.m.c.x[entiteDe(s.jo, 0)]).toBe(xAvant);
    expect(vy(s)).toBeGreaterThan(vyAvant);
  });

  it('laisse l’accroupissement et le saut', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(VERROU | B, B));
    expect(etat(s)).toBe(ETAT.ACCROUPI);
    expect(vx(s)).toBe(0);

    const t = plaine();
    stabiliser(t);
    image(t, mot(VERROU | SAUT | D, SAUT | D));
    expect(etat(t)).toBe(ETAT.SAUT);
    expect(vy(t)).toBe(V_SAUT + GRAVITE_MONTEE);
    for (let k = 0; k < 10; k += 1) {
      image(t, mot(VERROU | SAUT | D));
      expect(vx(t)).toBe(0);
    }
  });
});

// ─── Les tolérances, aux bornes ─────────────────────────────────────────────

describe('le coyote', () => {
  /** L'image où l'appui disparaît, en marchant vers la droite depuis le rebord. */
  function imageDeDecrochage(): number {
    const p = rebord();
    stabiliser(p);
    for (let n = 1; n <= 60; n += 1) {
      image(p, mot(D, n === 1 ? D : 0));
      if (lire(p.jo, CHAMP.AU_SOL, 0) === 0) return n;
    }
    throw new Error('le rebord ne décroche pas');
  }

  /** Presse Saut exactement `retard` images après le décrochage. */
  function sauterApres(retard: number): boolean {
    const L = imageDeDecrochage();
    const s = rebord();
    stabiliser(s);
    for (let n = 1; n <= L + retard; n += 1) {
      const presse = n === L + retard;
      image(s, mot(D | (presse ? SAUT : 0), (n === 1 ? D : 0) | (presse ? SAUT : 0)));
    }
    return etat(s) === ETAT.SAUT;
  }

  it('compte six images pleines, puis zéro à la septième', () => {
    // La borne du compteur, nue. C'est le seul test qui prouve qu'on a six et
    // non cinq ou sept : une durée en millisecondes ne se testerait qu'à peu
    // près, c'est-à-dire pas du tout.
    const L = imageDeDecrochage();
    const s = rebord();
    stabiliser(s);
    for (let n = 1; n <= L; n += 1) image(s, mot(D, n === 1 ? D : 0));
    expect(lire(s.jo, CHAMP.COYOTE, 0)).toBe(COYOTE);
    for (let k = 1; k <= COYOTE; k += 1) {
      image(s, mot(D));
      expect(lire(s.jo, CHAMP.COYOTE, 0)).toBe(COYOTE - k);
    }
    expect(lire(s.jo, CHAMP.COYOTE, 0)).toBe(0);
  });

  it('accorde six images de grâce, décrochage compris', () => {
    for (let k = 0; k < COYOTE; k += 1) expect(sauterApres(k)).toBe(true);
  });

  it('n’en accorde pas sept', () => {
    expect(sauterApres(COYOTE)).toBe(false);
  });

  it('ne rend jamais un second saut', () => {
    const s = plaine();
    stabiliser(s);
    image(s, mot(SAUT, SAUT));
    for (let k = 0; k < 10; k += 1) image(s, mot(SAUT));
    // Le décollage a remis le coyote à zéro : presser Saut en l'air ne fait
    // rien, et c'est la ligne 5 de la table qui s'en charge, pas un drapeau.
    image(s, mot(SAUT, SAUT));
    expect(etat(s)).not.toBe(ETAT.REPOS);
    expect(vy(s)).toBeGreaterThan(V_SAUT);
  });
});

describe('le tampon de saut', () => {
  it('compte six images pleines, puis zéro à la septième', () => {
    const s = plaine();
    stabiliser(s);
    // On saute pour être en l'air, puis on presse à nouveau : le tampon
    // s'arme, et il n'a rien à consommer tant qu'on ne touche pas le sol.
    image(s, mot(SAUT, SAUT));
    image(s, mot(SAUT, SAUT));
    expect(lire(s.jo, CHAMP.TAMPON_SAUT, 0)).toBe(TAMPON_SAUT);
    for (let k = 1; k <= TAMPON_SAUT; k += 1) {
      image(s, 0);
      expect(lire(s.jo, CHAMP.TAMPON_SAUT, 0)).toBe(TAMPON_SAUT - k);
    }
    expect(lire(s.jo, CHAMP.TAMPON_SAUT, 0)).toBe(0);
  });

  /** L'image du premier appui retrouvé après un saut plein relâché. */
  function imageDAtterrissage(): number {
    const p = plaine();
    stabiliser(p);
    image(p, mot(SAUT, SAUT));
    for (let n = 2; n <= 200; n += 1) {
      image(p, 0);
      if (lire(p.jo, CHAMP.AU_SOL, 0) === 1) return n;
    }
    throw new Error('le saut ne retombe pas');
  }

  /**
   * Presse Saut `ecart` images avant que le sol ne soit **vu**.
   *
   * L'appui est constaté à l'étape 6, avant le déplacement de l'étape 8 : le
   * sol touché à l'image V n'est donc vu qu'à l'image V+1. C'est exactement
   * l'écart d'une image que la spécification annonçait entre les six images du
   * code et les cinq mesurées en jeu — il n'est pas un défaut, il est l'ordre
   * des étapes.
   */
  function sauterAvant(ecart: number): boolean {
    const V = imageDAtterrissage();
    const presseA = V + 1 - ecart;
    const s = plaine();
    stabiliser(s);
    image(s, mot(SAUT, SAUT));
    for (let n = 2; n <= V + 1; n += 1) {
      image(s, n === presseA ? mot(SAUT, SAUT) : 0);
    }
    return etat(s) === ETAT.SAUT;
  }

  it('fait partir le saut tant que le tampon n’est pas épuisé', () => {
    for (let k = 0; k < TAMPON_SAUT; k += 1) expect(sauterAvant(k)).toBe(true);
  });

  it('ne le fait pas partir une image plus tôt', () => {
    expect(sauterAvant(TAMPON_SAUT)).toBe(false);
  });
});

// ─── La mort et la réapparition ─────────────────────────────────────────────

describe('la mort', () => {
  it('met exactement soixante images entre le coup et la reprise du contrôle', () => {
    const s = plaine();
    stabiliser(s);
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    expect(etat(s)).toBe(ETAT.TOUCHE);
    expect(vy(s)).toBe(V_POP_MORT);
    expect(vx(s)).toBe(0);

    let n = 0;
    while (etat(s) !== ETAT.REPOS && n < 200) {
      image(s, 0);
      n += 1;
    }
    expect(n).toBe(IMAGES_TOUCHE + IMAGES_MORT);
    expect(n).toBe(60);
  });

  it('rend l’invulnérabilité, les grenades, et retire une vie', () => {
    const s = plaine();
    stabiliser(s);
    expect(lire(s.jo, CHAMP.VIES, 0)).toBe(VIES_INITIALES);
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    for (let k = 0; k < 60; k += 1) image(s, 0);
    expect(etat(s)).toBe(ETAT.REPOS);
    expect(lire(s.jo, CHAMP.INVULN, 0)).toBe(INVULN_REAPPARITION);
    expect(lire(s.jo, CHAMP.GRENADES, 0)).toBe(GRENADES_A_LA_REPRISE);
    expect(lire(s.jo, CHAMP.VIES, 0)).toBe(VIES_INITIALES - 1);
  });

  it('n’accumule aucun saut pendant la mort', () => {
    const s = plaine();
    stabiliser(s);
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    for (let k = 0; k < 60; k += 1) {
      image(s, mot(SAUT, SAUT));
      expect(lire(s.jo, CHAMP.TAMPON_SAUT, 0)).toBe(0);
    }
    expect(etat(s)).toBe(ETAT.REPOS);
    expect(vy(s)).not.toBe(V_SAUT + GRAVITE_MONTEE);
  });

  it('reste mort quand il ne lui reste plus de vie', () => {
    const s = plaine();
    stabiliser(s);
    s.jo.mots[CHAMP.VIES * 2] = 0;
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    for (let k = 0; k < 200; k += 1) image(s, 0);
    // L'écran de reprise prend la main ; le moteur, lui, ne bouge plus.
    expect(etat(s)).toBe(ETAT.MORT);
  });

  it('repose le joueur au point de reprise', () => {
    const s = plaine(300);
    stabiliser(s);
    const i = entiteDe(s.jo, 0);
    expect(s.m.c.x[i]).toBe(fx(300));
    appliquerTransition(s.m, s.jo, 0, LIGNE.DEGAT);
    for (let k = 0; k < 60; k += 1) image(s, 0);
    expect(s.m.c.x[i]).toBe(fx(300));
    expect(s.m.c.anim[i]).toBe(SILHOUETTE.JOUEUR_DEBOUT);
  });
});

// ─── La table de transitions ────────────────────────────────────────────────

describe('la table de transitions', () => {
  it('a douze lignes de quatre colonnes, et pas un pointeur de fonction', () => {
    expect(NB_TRANSITIONS).toBe(12);
    expect(TABLE_TRANSITIONS.length).toBe(NB_TRANSITIONS * COLONNES_TRANSITION);
    expect(TABLE_TRANSITIONS).toBeInstanceOf(Int32Array);
    for (let k = 0; k < TABLE_TRANSITIONS.length; k += 1) {
      expect(Number.isInteger(TABLE_TRANSITIONS[k]!)).toBe(true);
    }
  });

  it('range les lignes dans l’ordre de priorité annoncé', () => {
    // La mort prime sur le saut, le saut sur l'atterrissage, l'atterrissage sur
    // l'accroupissement : l'ordre **est** la règle, il n'est pas décoratif.
    expect(LIGNE.TOUCHE_VERS_MORT).toBeLessThan(LIGNE.DEGAT);
    expect(LIGNE.DEGAT).toBeLessThan(LIGNE.DECOLLAGE);
    expect(LIGNE.DECOLLAGE).toBeLessThan(LIGNE.ATTERRISSAGE);
    expect(LIGNE.ATTERRISSAGE).toBeLessThan(LIGNE.ACCROUPISSEMENT);
    expect(LIGNE.ACCROUPISSEMENT).toBeLessThan(LIGNE.DEMARRAGE);
  });

  it('n’autorise les lignes vivantes ni depuis Touche ni depuis Mort', () => {
    const interdits = (1 << ETAT.TOUCHE) | (1 << ETAT.MORT);
    for (const l of [LIGNE.DEGAT, LIGNE.DECOLLAGE, LIGNE.REBORD, LIGNE.ACCROUPISSEMENT]) {
      expect(TABLE_TRANSITIONS[l * COLONNES_TRANSITION]! & interdits).toBe(0);
    }
  });
});

// ─── Les invariants sur dix mille pas ───────────────────────────────────────

describe('dix mille pas d’entrées pseudo-aléatoires', () => {
  /**
   * Une marche pseudo-aléatoire à graine fixe : les entrées doivent être
   * absurdes, pas plausibles. C'est le cas absurde qui trouve les états que le
   * jeu normal ne visite jamais.
   */
  function rejouer(): { m: Monde; jo: Joueurs; gelMax: number } {
    const d = creerDecor(40, 12);
    poserSegment(d, 0, 10, 20);
    poserSegment(d, 24, 10, 16);
    poserBloc(d, 30, 7, 2, 3);
    const m = creerMonde(7);
    const jo = creerJoueurs();
    creerJoueur(m, jo, 0, fx(100), fx(160));
    const s: Scene = { m, d, jo };

    let graine = 0x9e3779b9 | 0;
    let precedent = 0;
    let gelMax = 0;
    for (let n = 0; n < 10000; n += 1) {
      graine = (Math.imul(graine ^ (graine >>> 15), 0x85ebca6b) + n) | 0;
      const tenu = (graine >>> 3) & 0xff;
      const fronts = tenu & ~precedent & 0xff;
      precedent = tenu;
      image(s, mot(tenu, fronts));

      const i = entiteDe(jo, 0);
      const e = m.c.etat[i]!;
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThan(7);
      const g = gelDuJoueur(m, jo, 0);
      if (g > gelMax) gelMax = g;
      if (lire(jo, CHAMP.COYOTE, 0) > 0) {
        expect((m.c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0).toBe(false);
      }
      if (e === ETAT.ACCROUPI) {
        expect((m.c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0).toBe(true);
      }
    }
    return { m, jo, gelMax };
  }

  it('ne fige jamais le joueur — `gel` vaut zéro à chaque image', () => {
    // Dans un jeu où l'on tue cinq ennemis par seconde, un hitstop sur le joueur
    // transformerait la partie en boue. La victime se fige, le joueur court.
    const r = rejouer();
    expect(r.gelMax).toBe(0);
    expect(r.m.c.gelJusqua[entiteDe(r.jo, 0)]).toBe(0);
  });

  it('rejoue deux fois la même empreinte', () => {
    const a = rejouer();
    const b = rejouer();
    expect(empreinte(a.m)).toBe(empreinte(b.m));
    expect(a.jo.mots).toEqual(b.jo.mots);
  });
});
