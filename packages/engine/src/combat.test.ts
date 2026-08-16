import { describe, expect, it } from 'vitest';
import {
  BOITES,
  chevauchent,
  COUCHE_COLLISION,
  croiser,
  EFFET,
  HIT,
  HURT,
  lireBoite,
  resoudreCombat,
  SILHOUETTE,
} from './combat.js';
import { creerDecor } from './decor.js';
import {
  creerEntite,
  creerMonde,
  detruireEntite,
  DRAPEAU,
  GENRE,
  indexDe,
  SCA,
  type Monde,
} from './entites.js';
import { fx } from './fixe.js';
import { deplacerProjectile, V_X_MAX } from './physique.js';
import {
  UN,
  V_CHUTE_MAX,
  V_MAX_PROJECTILE_ALLIE,
  V_MAX_PROJECTILE_ENNEMI,
} from './reglages.js';

/** Pose une entité complète, et renvoie son identifiant. */
function poser(
  m: Monde,
  genre: number,
  couche: number,
  masque: number,
  silhouette: number,
  xPx: number,
  yPx: number,
): number {
  const id = creerEntite(m, genre, fx(xPx), fx(yPx));
  const i = indexDe(id);
  m.c.couche[i] = couche;
  m.c.masque[i] = masque;
  m.c.anim[i] = silhouette;
  m.c.pv[i] = 1;
  m.c.degats[i] = 1;
  return id;
}

const ennemi = (m: Monde, x: number, y: number): number =>
  poser(m, GENRE.ENNEMI, COUCHE_COLLISION.ENNEMI, COUCHE_COLLISION.JOUEUR, SILHOUETTE.FANTASSIN, x, y);

const balleJoueur = (m: Monde, x: number, y: number): number =>
  poser(
    m,
    GENRE.TIR_JOUEUR,
    COUCHE_COLLISION.TIR_JOUEUR,
    COUCHE_COLLISION.ENNEMI,
    SILHOUETTE.BALLE_JOUEUR,
    x,
    y,
  );

/** Largeur de la boîte demandée, en pixels. */
const largeur = (silhouette: number, quelle: number): number =>
  BOITES[silhouette * 8 + quelle + 2]!;
const hauteur = (silhouette: number, quelle: number): number =>
  BOITES[silhouette * 8 + quelle + 3]!;

/** La plus étroite / la plus basse des silhouettes d'un camp : le cas qui décide. */
const plusEtroite = (silhouettes: readonly number[], quelle: number): number =>
  silhouettes.reduce((min, s) => Math.min(min, largeur(s, quelle)), 0x7fff);
const plusBasse = (silhouettes: readonly number[], quelle: number): number =>
  silhouettes.reduce((min, s) => Math.min(min, hauteur(s, quelle)), 0x7fff);

const SILHOUETTES_JOUEUR = [
  SILHOUETTE.JOUEUR_DEBOUT,
  SILHOUETTE.JOUEUR_ACCROUPI,
  SILHOUETTE.JOUEUR_COUCHE,
] as const;
const SILHOUETTES_ENNEMI = [
  SILHOUETTE.FANTASSIN,
  SILHOUETTE.TOURELLE,
  SILHOUETTE.GUETTEUR_TAPI,
  SILHOUETTE.GUETTEUR_DEBOUT,
] as const;

describe('les boîtes', () => {
  it('donne au guetteur ses deux lignes, sans en emprunter à personne', () => {
    // La dette : ses deux postures lisaient les lignes `RAMASSABLE` et
    // `TOURELLE`. L'emprunt tenait tant que les nombres coïncidaient, et il
    // aurait cédé au premier réglage de l'une des trois — un ramassable élargi
    // aurait élargi le guetteur tapi sans que personne ne l'ait demandé.
    expect(SILHOUETTE.GUETTEUR_TAPI).not.toBe(SILHOUETTE.RAMASSABLE);
    expect(SILHOUETTE.GUETTEUR_DEBOUT).not.toBe(SILHOUETTE.TOURELLE);

    // Tapi il est deux fois plus bas que dressé : c'est la règle de jeu que
    // l'emprunt portait par accident, et qu'il faut désormais porter exprès.
    expect(hauteur(SILHOUETTE.GUETTEUR_TAPI, HURT)).toBe(12);
    expect(hauteur(SILHOUETTE.GUETTEUR_DEBOUT, HURT)).toBe(20);

    // Perché, il ne blesse pas au contact : aucune des deux postures n'a de hit.
    expect(largeur(SILHOUETTE.GUETTEUR_TAPI, HIT)).toBe(0);
    expect(largeur(SILHOUETTE.GUETTEUR_DEBOUT, HIT)).toBe(0);
  });

  it('lit la hurt en pixels monde, pivot au milieu des pieds', () => {
    const m = creerMonde(1);
    const i = indexDe(ennemi(m, 100, 100));
    const b = m.boitesLues;
    expect(lireBoite(m, i, HURT, b, 0)).toBe(true);
    // (−9, −26, 18, 26) autour de (100, 100) : colonnes 91..108, lignes 74..99.
    expect([b[0], b[1], b[2], b[3]]).toEqual([91, 74, 18, 26]);
  });

  it('met la boîte au miroir autour du pivot, jamais autour de zéro', () => {
    const m = creerMonde(1);
    const i = indexDe(ennemi(m, 100, 100));
    m.c.regard[i] = -1;
    const b = m.boitesLues;
    lireBoite(m, i, HIT, b, 0);
    // hit (−7, −22, 14, 22) est symétrique : le miroir la laisse invariante.
    expect([b[0], b[2]]).toEqual([93, 14]);
  });

  it('répond faux quand la silhouette n’a pas cette boîte', () => {
    const m = creerMonde(1);
    const i = indexDe(balleJoueur(m, 10, 10));
    expect(lireBoite(m, i, HURT, m.boitesLues, 0)).toBe(false);
    expect(lireBoite(m, i, HIT, m.boitesLues, 0)).toBe(true);
  });

  it('ne fusionne jamais les trois boîtes : la hurt de l’ennemi déborde son corps', () => {
    // 18 px de hurt pour 12 px de corps : la générosité va dans le sens du
    // joueur des deux côtés à la fois, et c'est le réglage de justice du jeu.
    expect(largeur(SILHOUETTE.FANTASSIN, HURT)).toBe(18);
    expect(largeur(SILHOUETTE.JOUEUR_DEBOUT, HURT)).toBe(8);
    expect(largeur(SILHOUETTE.FANTASSIN, HURT)).not.toBe(largeur(SILHOUETTE.FANTASSIN, HIT));
  });

  it('chevauche à un pixel, jamais à zéro', () => {
    expect(chevauchent(0, 0, 4, 4, 3, 0, 4, 4)).toBe(true);
    expect(chevauchent(0, 0, 4, 4, 4, 0, 4, 4)).toBe(false);
    expect(chevauchent(0, 0, 4, 4, 0, 4, 4, 4)).toBe(false);
  });
});

describe('croiser', () => {
  it('touche à un pixel de chevauchement, et pas à zéro', () => {
    // hurt de l'ennemi : colonnes 91..108. hit de la balle : x−3 .. x+2.
    for (const [x, attendu] of [
      [88, 0],
      [89, 1],
    ] as const) {
      const m = creerMonde(1);
      const e = indexDe(ennemi(m, 100, 100));
      balleJoueur(m, x, 90);
      expect(croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS)).toBe(
        attendu,
      );
      expect(m.c.pv[e]).toBe(1 - attendu);
    }
  });

  it('tue la cible et la balle, sans jamais libérer en cours de parcours', () => {
    const m = creerMonde(1);
    const e = indexDe(ennemi(m, 100, 100));
    const b = indexDe(balleJoueur(m, 100, 90));
    croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS);
    expect(m.c.drapeaux[e]! & DRAPEAU.MORT).not.toBe(0);
    expect(m.c.drapeaux[b]! & DRAPEAU.MORT).not.toBe(0);
    // Marqué, pas détruit : la purge est en fin d'image.
    expect(m.c.genre[e]).toBe(GENRE.ENNEMI);
  });

  it('ignore la cible invulnérable jusqu’à l’image exacte d’expiration', () => {
    const m = creerMonde(1);
    const e = indexDe(ennemi(m, 100, 100));
    balleJoueur(m, 100, 90);
    m.c.invulnJusqua[e] = 11;

    m.s[SCA.numeroImage] = 10;
    expect(croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS)).toBe(0);

    m.s[SCA.numeroImage] = 11;
    expect(croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS)).toBe(1);
  });

  it('n’atteint jamais son propre propriétaire', () => {
    const m = creerMonde(1);
    const idJoueur = poser(
      m,
      GENRE.JOUEUR,
      COUCHE_COLLISION.JOUEUR,
      COUCHE_COLLISION.RAMASSABLE,
      SILHOUETTE.JOUEUR_DEBOUT,
      100,
      100,
    );
    const s = indexDe(
      poser(
        m,
        GENRE.SOUFFLE,
        COUCHE_COLLISION.SOUFFLE,
        COUCHE_COLLISION.JOUEUR | COUCHE_COLLISION.ENNEMI,
        SILHOUETTE.SOUFFLE,
        100,
        100,
      ),
    );
    const cible = COUCHE_COLLISION.JOUEUR | COUCHE_COLLISION.ENNEMI;

    m.c.proprietaire[s] = idJoueur;
    expect(croiser(m, COUCHE_COLLISION.SOUFFLE, cible, EFFET.DEGATS)).toBe(0);

    m.c.proprietaire[s] = 0;
    expect(croiser(m, COUCHE_COLLISION.SOUFFLE, cible, EFFET.DEGATS)).toBe(1);
    expect(m.c.pv[indexDe(idJoueur)]).toBe(0);
  });

  it('ne teste rien quand le masque de l’attaquant exclut la couche de la cible', () => {
    const m = creerMonde(1);
    const e = indexDe(ennemi(m, 100, 100));
    const b = indexDe(balleJoueur(m, 100, 90));
    m.c.masque[b] = 0;
    expect(croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS)).toBe(0);
    expect(m.c.pv[e]).toBe(1);
  });

  it('empile les paires par indice croissant, quel que soit l’ordre de création', () => {
    const m = creerMonde(1);
    ennemi(m, 100, 100); // emplacement 0
    ennemi(m, 100, 100); // emplacement 1
    ennemi(m, 100, 100); // emplacement 2
    detruireEntite(m, 1);
    ennemi(m, 100, 100); // recrée l'emplacement 1, mais en dernier
    const b = indexDe(balleJoueur(m, 100, 90)); // emplacement 3

    expect(croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS)).toBe(3);
    expect([...m.paires.subarray(0, 6)]).toEqual([b, 0, b, 1, b, 2]);
  });

  it('applique l’effet en seconde passe : une balle touche deux ennemis à la fois', () => {
    const m = creerMonde(1);
    const a = indexDe(ennemi(m, 96, 100));
    const c = indexDe(ennemi(m, 104, 100));
    balleJoueur(m, 100, 90);
    croiser(m, COUCHE_COLLISION.TIR_JOUEUR, COUCHE_COLLISION.ENNEMI, EFFET.DEGATS);
    expect(m.c.pv[a]).toBe(0);
    expect(m.c.pv[c]).toBe(0);
  });

  it('ramasse sans faire de dégâts', () => {
    const m = creerMonde(1);
    const j = indexDe(
      poser(
        m,
        GENRE.JOUEUR,
        COUCHE_COLLISION.JOUEUR,
        COUCHE_COLLISION.RAMASSABLE,
        SILHOUETTE.JOUEUR_DEBOUT,
        100,
        100,
      ),
    );
    const r = indexDe(
      poser(
        m,
        GENRE.RAMASSABLE,
        COUCHE_COLLISION.RAMASSABLE,
        0,
        SILHOUETTE.RAMASSABLE,
        100,
        100,
      ),
    );
    expect(croiser(m, COUCHE_COLLISION.JOUEUR, COUCHE_COLLISION.RAMASSABLE, EFFET.RAMASSAGE)).toBe(
      1,
    );
    expect(m.c.drapeaux[r]! & DRAPEAU.MORT).not.toBe(0);
    expect(m.c.pv[j]).toBe(1);
  });
});

describe('resoudreCombat', () => {
  it('enchaîne les cinq croisements nommés', () => {
    const m = creerMonde(1);
    const e = indexDe(ennemi(m, 100, 100));
    balleJoueur(m, 100, 90);
    const j = indexDe(
      poser(
        m,
        GENRE.JOUEUR,
        COUCHE_COLLISION.JOUEUR,
        COUCHE_COLLISION.RAMASSABLE,
        SILHOUETTE.JOUEUR_DEBOUT,
        200,
        100,
      ),
    );
    poser(
      m,
      GENRE.TIR_ENNEMI,
      COUCHE_COLLISION.TIR_ENNEMI,
      COUCHE_COLLISION.JOUEUR,
      SILHOUETTE.BALLE_ENNEMIE,
      200,
      90,
    );
    resoudreCombat(m);
    expect(m.c.pv[e]).toBe(0);
    expect(m.c.pv[j]).toBe(0);
  });

  it('ne touche pas un camp avec les boîtes d’un autre', () => {
    // Une balle de joueur ne blesse pas un joueur, même superposée.
    const m = creerMonde(1);
    const j = indexDe(
      poser(
        m,
        GENRE.JOUEUR,
        COUCHE_COLLISION.JOUEUR,
        COUCHE_COLLISION.RAMASSABLE,
        SILHOUETTE.JOUEUR_DEBOUT,
        100,
        100,
      ),
    );
    balleJoueur(m, 100, 95);
    resoudreCombat(m);
    expect(m.c.pv[j]).toBe(1);
  });
});

describe('l’invariant anti-tunnelage, par couple et sur les deux axes', () => {
  // La boucle de combat teste les boîtes à leur position d'arrivée : un
  // projectile qui saute par-dessus sa cible en une image ne la touche jamais.
  // La condition est `vitesse ≤ largeur(hurt cible) + largeur(hit attaquant)`,
  // par couple, et sur chaque axe. Elle n'est pas globale, et c'est tout
  // l'intérêt : la hurtbox avare du joueur divise le seuil par deux.
  const seuil = (
    silhouettesCible: readonly number[],
    silhouetteAttaquant: number,
  ): readonly [number, number] => [
    plusEtroite(silhouettesCible, HURT) + largeur(silhouetteAttaquant, HIT),
    plusBasse(silhouettesCible, HURT) + hauteur(silhouetteAttaquant, HIT),
  ];

  it('tient pour le tir du joueur contre les ennemis', () => {
    const [x, y] = seuil(SILHOUETTES_ENNEMI, SILHOUETTE.BALLE_JOUEUR);
    expect(V_MAX_PROJECTILE_ALLIE).toBeLessThanOrEqual(x * UN);
    expect(V_MAX_PROJECTILE_ALLIE).toBeLessThanOrEqual(y * UN);
  });

  it('tient pour le tir ennemi contre le joueur', () => {
    const [x, y] = seuil(SILHOUETTES_JOUEUR, SILHOUETTE.BALLE_ENNEMIE);
    expect(V_MAX_PROJECTILE_ENNEMI).toBeLessThanOrEqual(x * UN);
    expect(V_MAX_PROJECTILE_ENNEMI).toBeLessThanOrEqual(y * UN);
  });

  it('tient pour le contact d’un ennemi contre le joueur', () => {
    const [x, y] = seuil(SILHOUETTES_JOUEUR, SILHOUETTE.FANTASSIN);
    expect(V_X_MAX).toBeLessThanOrEqual(x * UN);
    expect(V_CHUTE_MAX).toBeLessThanOrEqual(y * UN);
  });

  it('casse si l’on repose un plafond global : c’est la raison d’être des deux', () => {
    // Le défaut trouvé en exécutant le code, pas en le relisant. Un plafond
    // unique à la vitesse alliée laisserait les balles ennemies traverser le
    // joueur — cette assertion échoue le jour où quelqu'un les réunifie.
    const [x] = seuil(SILHOUETTES_JOUEUR, SILHOUETTE.BALLE_ENNEMIE);
    expect(V_MAX_PROJECTILE_ALLIE).toBeGreaterThan(x * UN);
    expect(V_MAX_PROJECTILE_ENNEMI).toBeLessThan(V_MAX_PROJECTILE_ALLIE);
  });

  it('se vérifie en marchant : à la vitesse ennemie aucune balle ne saute le joueur', () => {
    // La version exécutée de l'invariant. On balaie les dix positions de départ
    // possibles modulo le pas : à 10 px/image, toutes touchent ; à 16, il en
    // existe qui traversent le joueur accroupi sans jamais le voir.
    const compter = (pas: number): number => {
      let touchees = 0;
      for (let depart = 0; depart < 16; depart += 1) {
        const m = creerMonde(1);
        const d = creerDecor(40, 20);
        const j = indexDe(
          poser(
            m,
            GENRE.JOUEUR,
            COUCHE_COLLISION.JOUEUR,
            0,
            SILHOUETTE.JOUEUR_ACCROUPI,
            100,
            100,
          ),
        );
        const b = indexDe(
          poser(
            m,
            GENRE.TIR_ENNEMI,
            COUCHE_COLLISION.TIR_ENNEMI,
            COUCHE_COLLISION.JOUEUR,
            SILHOUETTE.BALLE_ENNEMIE,
            60 + depart,
            96,
          ),
        );
        for (let k = 0; k < 8; k += 1) {
          m.c.vx[b] = pas;
          deplacerProjectile(m, d, b, pas);
          croiser(m, COUCHE_COLLISION.TIR_ENNEMI, COUCHE_COLLISION.JOUEUR, EFFET.DEGATS);
        }
        if (m.c.pv[j] === 0) touchees += 1;
      }
      return touchees;
    };

    expect(compter(V_MAX_PROJECTILE_ENNEMI)).toBe(16);
    expect(compter(V_MAX_PROJECTILE_ALLIE)).toBeLessThan(16);
  });
});
