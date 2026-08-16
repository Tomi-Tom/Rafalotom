import { describe, expect, it } from 'vitest';
import { TUILE } from './reglages.js';
import {
  auSol,
  creerDecor,
  DECALAGE_TUILE,
  drapeauTuile,
  IGNORE_TRAVERSABLE,
  poserBloc,
  poserPlateforme,
  poserSegment,
  poserTuile,
  positionLibre,
  TUILE_DRAPEAU,
  ySolSousPx,
  type Decor,
} from './decor.js';

/** Couloir d'essai : 40×12 tuiles, sol sur `ty = 10`, mur plein en `tx = 7`. */
function carteEssai(): Decor {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 40); // pixels 160..175
  poserBloc(d, 7, 0, 1, 10); // pixels 112..127 en x
  poserPlateforme(d, 12, 7, 4); // haut = pixel 112
  return d;
}

describe('la grille', () => {
  it('a un décalage qui est bien celui de la tuile', () => {
    expect(1 << DECALAGE_TUILE).toBe(TUILE);
  });

  it('naît vide, d’un seul tenant', () => {
    const d = creerDecor(40, 12);
    expect(d.tuiles.length).toBe(40 * 12);
    expect(d.tuiles.every((t) => t === 0)).toBe(true);
  });

  it('indexe par décalage arithmétique, jamais par division', () => {
    // Le pixel −1 est dans la tuile −1, pas dans la tuile 0. `(-1 / 16) | 0`
    // vaudrait 0 et décalerait tout le décor d'une tuile à gauche de l'origine.
    expect(-1 >> DECALAGE_TUILE).toBe(-1);
    expect((-1 / TUILE) | 0).toBe(0);
  });
});

describe('les bords de carte', () => {
  const d = carteEssai();

  it('ferme le couloir à gauche et à droite par des murs invisibles', () => {
    expect(drapeauTuile(d, -1, 5) & TUILE_DRAPEAU.SOLIDE).not.toBe(0);
    expect(drapeauTuile(d, 40, 5) & TUILE_DRAPEAU.SOLIDE).not.toBe(0);
  });

  it('laisse le ciel libre : on doit pouvoir sauter au-dessus de l’écran', () => {
    expect(drapeauTuile(d, 3, -1)).toBe(0);
    expect(drapeauTuile(d, 3, -100)).toBe(0);
  });

  it('rend le vide du bas mortel, mais pas solide : on y tombe', () => {
    expect(drapeauTuile(d, 3, 12)).toBe(TUILE_DRAPEAU.MORTEL);
    expect(drapeauTuile(d, 3, 12) & TUILE_DRAPEAU.SOLIDE).toBe(0);
  });
});

describe('la pose du décor', () => {
  it('pose un segment de sol plat sur une seule rangée de tuiles', () => {
    const d = creerDecor(10, 10);
    poserSegment(d, 2, 5, 3);
    expect(drapeauTuile(d, 1, 5)).toBe(0);
    expect(drapeauTuile(d, 2, 5)).toBe(TUILE_DRAPEAU.SOLIDE);
    expect(drapeauTuile(d, 4, 5)).toBe(TUILE_DRAPEAU.SOLIDE);
    expect(drapeauTuile(d, 5, 5)).toBe(0);
    expect(drapeauTuile(d, 2, 6)).toBe(0);
  });

  it('pose un bloc rectangulaire', () => {
    const d = creerDecor(10, 10);
    poserBloc(d, 3, 3, 2, 4);
    expect(drapeauTuile(d, 3, 3)).toBe(TUILE_DRAPEAU.SOLIDE);
    expect(drapeauTuile(d, 4, 6)).toBe(TUILE_DRAPEAU.SOLIDE);
    expect(drapeauTuile(d, 5, 6)).toBe(0);
    expect(drapeauTuile(d, 3, 7)).toBe(0);
  });

  it('pose une plateforme traversable, qui n’est jamais solide', () => {
    const d = creerDecor(10, 10);
    poserPlateforme(d, 1, 4, 2);
    expect(drapeauTuile(d, 1, 4)).toBe(TUILE_DRAPEAU.TRAVERSABLE);
    expect(drapeauTuile(d, 1, 4) & TUILE_DRAPEAU.SOLIDE).toBe(0);
  });

  it('ignore ce qui déborde de la carte au lieu de corrompre la rangée suivante', () => {
    const d = creerDecor(4, 4);
    poserSegment(d, 2, 1, 10);
    expect(drapeauTuile(d, 3, 1)).toBe(TUILE_DRAPEAU.SOLIDE);
    expect(d.tuiles[2 * 4 + 0]).toBe(0); // la rangée ty = 2 est intacte
  });

  it('pose une tuile isolée avec le drapeau demandé', () => {
    const d = creerDecor(4, 4);
    poserTuile(d, 1, 1, TUILE_DRAPEAU.MORTEL);
    expect(drapeauTuile(d, 1, 1)).toBe(TUILE_DRAPEAU.MORTEL);
  });
});

describe('positionLibre — le pivot est le milieu des pieds', () => {
  const d = carteEssai();
  const L = 12;
  const H = 22;

  it('pose le corps sur les lignes [pxY − h, pxY − 1] : la ligne pxY est le sol', () => {
    // Sol sur ty = 10, donc pixels 160..175. Pieds à 160 : le corps occupe
    // 138..159, il ne touche pas le sol.
    expect(positionLibre(d, 60, 160, L, H, IGNORE_TRAVERSABLE)).toBe(true);
    // Un pixel plus bas, la ligne 160 est dans le corps : bloqué.
    expect(positionLibre(d, 60, 161, L, H, IGNORE_TRAVERSABLE)).toBe(false);
  });

  it('occupe les colonnes [pxX − l/2, pxX + l/2 − 1], à un pixel près contre le mur', () => {
    // Mur en pixels 112..127. Pivot 106 : colonnes 100..111, libre d'un pixel.
    expect(positionLibre(d, 106, 160, L, H, IGNORE_TRAVERSABLE)).toBe(true);
    // Pivot 107 : colonnes 101..112, la colonne 112 est le mur.
    expect(positionLibre(d, 107, 160, L, H, IGNORE_TRAVERSABLE)).toBe(false);
    // De l'autre côté : pivot 134 → colonnes 128..139, libre.
    expect(positionLibre(d, 134, 160, L, H, IGNORE_TRAVERSABLE)).toBe(true);
    expect(positionLibre(d, 133, 160, L, H, IGNORE_TRAVERSABLE)).toBe(false);
  });

  it('bute sur les murs invisibles hors carte', () => {
    expect(positionLibre(d, 6, 160, L, H, IGNORE_TRAVERSABLE)).toBe(true);
    expect(positionLibre(d, 5, 160, L, H, IGNORE_TRAVERSABLE)).toBe(false);
  });
});

describe('positionLibre — les plateformes traversables', () => {
  const d = carteEssai(); // plateforme tx 12..15, ty = 7, haut = pixel 112
  const L = 12;
  const H = 22;

  it('bloque quand les pieds venaient d’au-dessus', () => {
    // basAvant = 112 : le corps entier était aux lignes ≤ 111, donc au-dessus.
    expect(positionLibre(d, 200, 113, L, H, 112)).toBe(false);
    expect(positionLibre(d, 200, 113, L, H, 100)).toBe(false);
  });

  it('laisse passer quand les pieds venaient d’en dessous', () => {
    expect(positionLibre(d, 200, 113, L, H, 145)).toBe(true);
  });

  it('laisse toujours passer avec la sentinelle, qui est ce que fait l’axe X', () => {
    expect(positionLibre(d, 200, 113, L, H, IGNORE_TRAVERSABLE)).toBe(true);
  });

  it('ne peut jamais coincer un acteur dedans', () => {
    // Si basAvant ≤ hautPlateforme, le corps est aux lignes ≤ basAvant − 1 <
    // hautPlateforme : aucun chevauchement possible. Et s'il y a chevauchement,
    // c'est que basAvant > hautPlateforme, donc la tuile ne bloque pas.
    for (let y = 90; y < 150; y++) {
      const libre = positionLibre(d, 200, y, L, H, y);
      const chevauche = y - H <= 112 + TUILE - 1 && y - 1 >= 112;
      if (chevauche) expect(libre).toBe(true);
    }
  });
});

describe('auSol', () => {
  const d = carteEssai();

  it('teste l’appui, il ne le déduit pas d’un blocage', () => {
    expect(auSol(d, 60, 160, 12, 22)).toBe(true);
    expect(auSol(d, 60, 159, 12, 22)).toBe(false);
  });

  it('trouve l’appui sur une plateforme traversable', () => {
    expect(auSol(d, 200, 112, 12, 22)).toBe(true);
    expect(auSol(d, 200, 111, 12, 22)).toBe(false);
  });
});

describe('ySolSousPx', () => {
  const d = carteEssai();

  it('renvoie la ligne où les pieds se poseraient', () => {
    expect(ySolSousPx(d, 60, 100)).toBe(160);
    expect(ySolSousPx(d, 60, 0)).toBe(160);
  });

  it('renvoie la ligne courante quand on y est déjà posé', () => {
    expect(ySolSousPx(d, 60, 160)).toBe(160);
  });

  it('compte les plateformes traversables : par le dessus, ce sont des sols', () => {
    expect(ySolSousPx(d, 200, 50)).toBe(112);
    expect(ySolSousPx(d, 200, 113)).toBe(160);
  });

  it('renvoie −1 sur un trou : c’est la détection de vide des patrouilleurs', () => {
    const troue = creerDecor(40, 12);
    poserSegment(troue, 0, 10, 5);
    poserSegment(troue, 8, 10, 32);
    expect(ySolSousPx(troue, 4 * TUILE, 100)).toBe(160); // dernière tuile pleine
    expect(ySolSousPx(troue, 5 * TUILE, 100)).toBe(-1); // le trou
    expect(ySolSousPx(troue, 7 * TUILE + 15, 100)).toBe(-1);
    expect(ySolSousPx(troue, 8 * TUILE, 100)).toBe(160);
  });

  it('ne cherche jamais au-dessus du point demandé', () => {
    const d2 = creerDecor(4, 12);
    poserSegment(d2, 0, 2, 4);
    expect(ySolSousPx(d2, 8, 100)).toBe(-1);
  });
});
