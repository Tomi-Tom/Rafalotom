import { describe, expect, it } from 'vitest';
import {
  BAS_FENETRE,
  cameraXPx,
  cameraYPx,
  centrerCamera,
  cibleCamera,
  creerCamera,
  hauteurMondeQ,
  HAUT_FENETRE,
  largeurMondeQ,
  libererCamera,
  majCamera,
  V_REOUVERTURE,
  verrouillerCamera,
} from './camera.js';
import { creerDecor, poserSegment, type Decor } from './decor.js';
import { creerMonde, SCA, type Monde } from './entites.js';
import { fx } from './fixe.js';
import {
  ANCRE_DROITE,
  ANCRE_GAUCHE,
  FENETRE_VERTICALE,
  HAUTEUR_ECRAN,
  LARGEUR_ECRAN,
  UN,
  ZONE_MORTE,
} from './reglages.js';

// ─── L'échafaudage ──────────────────────────────────────────────────────────

/** Quarante tuiles sur douze : 640 × 192 px, donc deux écrans de large. */
function monde(): { m: Monde; d: Decor } {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 40);
  return { m: creerMonde(1), d };
}

/**
 * Quarante tuiles sur vingt : 640 × 320 px. Le monde plat fait 192 px de haut,
 * soit douze pixels de débattement vertical seulement — de quoi cacher toute
 * erreur de fenêtre derrière le bornage.
 */
function mondeHaut(): { m: Monde; d: Decor } {
  const d = creerDecor(40, 20);
  poserSegment(d, 0, 18, 40);
  return { m: creerMonde(1), d };
}

const X_MAX = (640 - LARGEUR_ECRAN) * UN;

// ─── La géométrie ───────────────────────────────────────────────────────────

describe('la géométrie de la caméra', () => {
  it('fait tomber la zone morte entre les deux ancres', () => {
    // Quatre-vingts pixels entre 112 et 192 : la zone morte n'est pas une
    // troisième valeur à maintenir, c'est la distance des deux autres. Un test
    // le vérifie plutôt que trois commentaires le promettent.
    expect(ANCRE_DROITE - ANCRE_GAUCHE).toBe(ZONE_MORTE);
  });

  it('centre la fenêtre verticale dans l’écran', () => {
    expect(BAS_FENETRE - HAUT_FENETRE).toBe(FENETRE_VERTICALE);
    expect(HAUT_FENETRE).toBe(HAUTEUR_ECRAN - BAS_FENETRE);
    // Un saut plein monte de 46,76 px : il traverse la fenêtre et la caméra le
    // suit. Un saut d'obstacle n'y arrive pas, et elle reste immobile — une
    // caméra qui monte à chaque petit saut donne le mal de mer.
    expect(FENETRE_VERTICALE).toBeGreaterThan(46);
  });

  it('déduit les bornes du monde du décor, jamais d’une constante', () => {
    const { d } = monde();
    expect(largeurMondeQ(d)).toBe(640 * UN);
    expect(hauteurMondeQ(d)).toBe(192 * UN);
  });
});

// ─── Le suivi ───────────────────────────────────────────────────────────────

describe('le suivi', () => {
  it('ne bouge pas tant que le joueur reste dans la zone morte', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    m.s[SCA.cameraX] = fx(200);
    for (let px = 200 + ANCRE_GAUCHE; px <= 200 + ANCRE_DROITE; px += 1) {
      majCamera(cam, m, d, fx(px), fx(160));
      expect(m.s[SCA.cameraX]).toBe(fx(200));
    }
  });

  it('accroche l’ancre droite dès qu’on la dépasse', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    m.s[SCA.cameraX] = fx(200);
    majCamera(cam, m, d, fx(200 + ANCRE_DROITE + 5), fx(160));
    expect(m.s[SCA.cameraX]).toBe(fx(205));
    expect(cameraXPx(m)).toBe(205);
  });

  it('accroche l’ancre gauche en marche arrière', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    m.s[SCA.cameraX] = fx(200);
    majCamera(cam, m, d, fx(200 + ANCRE_GAUCHE - 5), fx(160));
    expect(m.s[SCA.cameraX]).toBe(fx(195));
  });

  it('reste dans les bornes du monde', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    majCamera(cam, m, d, fx(10), fx(160));
    expect(m.s[SCA.cameraX]).toBe(0);
    m.s[SCA.cameraX] = X_MAX;
    majCamera(cam, m, d, fx(630), fx(160));
    expect(m.s[SCA.cameraX]).toBe(X_MAX);
    expect(cameraXPx(m)).toBe(320);
  });

  it('suit la verticale par fenêtre, pas par collage', () => {
    const { m, d } = mondeHaut();
    const cam = creerCamera();
    m.s[SCA.cameraY] = fx(0);
    // Dans la fenêtre : rien ne bouge.
    majCamera(cam, m, d, fx(200), fx(HAUT_FENETRE + 10));
    expect(m.s[SCA.cameraY]).toBe(0);
    // Sous la fenêtre : elle descend juste ce qu'il faut.
    majCamera(cam, m, d, fx(200), fx(BAS_FENETRE + 6));
    expect(m.s[SCA.cameraY]).toBe(fx(6));
    expect(cameraYPx(m)).toBe(6);
  });
});

// ─── Le Q24.8, avant arrondi ────────────────────────────────────────────────

describe('la sortie en Q24.8', () => {
  it('n’arrondit rien — l’arrondi appartient au rendu', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    m.s[SCA.cameraX] = fx(200);
    // Le joueur est à 77/256 de pixel d'un entier : la caméra hérite de la
    // fraction, et personne dans le moteur ne la jette. L'arrondir ici une fois
    // pour toutes ferait scintiller les fonds, parce que le rendu arrondit
    // **par plan de parallaxe séparément** : un plan à demi-vitesse d'une
    // caméra déjà entière avance de zéro ou de un selon la parité.
    const x = fx(200 + ANCRE_DROITE + 5) + 77;
    majCamera(cam, m, d, x, fx(160) + 33);
    expect(m.s[SCA.cameraX]! % UN).toBe(77);
    expect(m.s[SCA.cameraX]).toBe(fx(205) + 77);
    // Et la conversion en pixels est un plancher, pas un `| 0`.
    expect(cameraXPx(m)).toBe(205);
  });

  it('écrit dans les scalaires du monde, donc dans l’instantané', () => {
    // La caméra décide où les ennemis apparaissent : elle est de l'état, pas de
    // l'affichage. Deux machines qui la calculeraient différemment ne feraient
    // pas naître les mêmes ennemis, et aucune somme de contrôle ne le verrait
    // tant que personne ne meurt.
    const { m, d } = monde();
    const cam = creerCamera();
    majCamera(cam, m, d, fx(400), fx(160));
    expect(m.mots[m.mots.length - 16 + SCA.cameraX]).toBe(m.s[SCA.cameraX]);
  });
});

// ─── Le verrou de rencontre ─────────────────────────────────────────────────

describe('le verrou de rencontre', () => {
  it('fige l’horizontale et laisse la verticale suivre', () => {
    const { m, d } = mondeHaut();
    const cam = creerCamera();
    verrouillerCamera(cam, 250);
    for (let k = 0; k < 20; k += 1) majCamera(cam, m, d, fx(600), fx(160));
    expect(m.s[SCA.cameraX]).toBe(fx(250));
    // Sans la verticale libre, un joueur qui saute sur une plateforme haute
    // pendant un verrou sortirait du cadre.
    m.s[SCA.cameraY] = 0;
    majCamera(cam, m, d, fx(600), fx(BAS_FENETRE + 8));
    expect(m.s[SCA.cameraX]).toBe(fx(250));
    expect(m.s[SCA.cameraY]).toBe(fx(8));
  });

  it('est idempotent, comme le contrat de la partition l’exige', () => {
    const cam = creerCamera();
    verrouillerCamera(cam, 250);
    const avant = cam.verrouX;
    verrouillerCamera(cam, 250);
    expect(cam.verrouX).toBe(avant);
    expect(cam.verrouille).toBe(1);
  });

  it('rouvre en glissant, jamais d’un coup', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    verrouillerCamera(cam, 100);
    majCamera(cam, m, d, fx(600), fx(160));
    expect(m.s[SCA.cameraX]).toBe(fx(100));

    libererCamera(cam, 30);
    let precedent = m.s[SCA.cameraX]!;
    for (let k = 0; k < 30; k += 1) {
      majCamera(cam, m, d, fx(600), fx(160));
      const pas = m.s[SCA.cameraX]! - precedent;
      // Un plafond de déplacement, pas une interpolation : pas de division,
      // pas de reste, et l'arrivée est exacte au lieu d'être asymptotique.
      expect(pas).toBeLessThanOrEqual(V_REOUVERTURE);
      precedent = m.s[SCA.cameraX]!;
    }
    expect(cam.reouverture).toBe(0);
    expect(m.s[SCA.cameraX]).toBe(fx(100) + 30 * V_REOUVERTURE);

    // La réouverture épuisée, la caméra rattrape sa cible dans l'image.
    majCamera(cam, m, d, fx(600), fx(160));
    expect(m.s[SCA.cameraX]).toBe(X_MAX);
  });

  it('ne rouvre pas ce qui n’était pas verrouillé', () => {
    const cam = creerCamera();
    libererCamera(cam, 30);
    expect(cam.reouverture).toBe(0);
  });
});

// ─── Le centrage ────────────────────────────────────────────────────────────

describe('le centrage', () => {
  it('pose la caméra au milieu de la zone morte, sans transition', () => {
    const { m, d } = monde();
    const cam = creerCamera();
    m.s[SCA.cameraX] = fx(600);
    centrerCamera(cam, m, d, fx(400), fx(160));
    expect(m.s[SCA.cameraX]).toBe(fx(400 - ANCRE_GAUCHE - (ZONE_MORTE >> 1)));
    expect(cam.reouverture).toBe(0);
  });

  it('respecte les bornes au départ du niveau', () => {
    const { m, d } = mondeHaut();
    const cam = creerCamera();
    centrerCamera(cam, m, d, fx(20), fx(20));
    expect(m.s[SCA.cameraX]).toBe(0);
    expect(m.s[SCA.cameraY]).toBe(0);
  });
});

// ─── La cible, seule ────────────────────────────────────────────────────────

describe('la cible', () => {
  it('se calcule sans faire tourner une image', () => {
    const { d } = mondeHaut();
    const hors = new Int32Array(2);
    cibleCamera(fx(0), fx(0), fx(300), fx(160), d, hors);
    expect(hors[0]).toBe(fx(300 - ANCRE_DROITE));
    expect(hors[1]).toBe(fx(160 - BAS_FENETRE));
  });
});
