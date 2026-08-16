import { describe, expect, it } from 'vitest';
import {
  creerDecor,
  IGNORE_TRAVERSABLE,
  poserBloc,
  poserPlateforme,
  poserSegment,
  positionLibre,
  type Decor,
} from './decor.js';
import { creerEntite, creerMonde, DRAPEAU, GENRE, indexDe, SCA, type Monde } from './entites.js';
import { fx } from './fixe.js';
import {
  deplacerActeur,
  deplacerProjectile,
  deplacerTout,
  ETAT_IMPACT_DECOR,
  V_X_MAX,
} from './physique.js';
import { V_CHUTE_MAX, V_MAX_PROJECTILE_ALLIE, V_MAX_PROJECTILE_ENNEMI } from './reglages.js';

const L = 12;
const H = 22;

/**
 * Le couloir d'essai. Sol plein sur `ty = 10` (pixels 160..175), mur plein en
 * `tx = 7` (pixels 112..127), plafond sur `ty = 4` en `tx = 25..28`.
 * Zone A (pixels 192..255) : une seule traversable, haut = 112.
 * Zone B (pixels 320..383) : deux traversables empilées, hauts = 112 et 128.
 */
function couloir(): Decor {
  const d = creerDecor(40, 12);
  poserSegment(d, 0, 10, 40);
  poserBloc(d, 7, 0, 1, 10);
  poserSegment(d, 25, 4, 4);
  poserPlateforme(d, 12, 7, 4);
  poserPlateforme(d, 20, 7, 4);
  poserPlateforme(d, 20, 8, 4);
  return d;
}

/** Un acteur de corps 12×22, posé où on le demande. */
function acteur(m: Monde, xQ: number, yQ: number): number {
  const i = indexDe(creerEntite(m, GENRE.JOUEUR, xQ, yQ));
  m.c.bodyL[i] = L;
  m.c.bodyH[i] = H;
  m.c.drapeaux[i] = DRAPEAU.ACTEUR;
  return i;
}

describe('l’axe X', () => {
  it('s’arrête net contre le mur et jette la fraction', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(100), fx(160));

    m.c.vx[i] = fx(4);
    deplacerActeur(m, d, i);
    expect(m.c.x[i]).toBe(fx(104));

    m.c.vx[i] = fx(4);
    deplacerActeur(m, d, i);
    // Arête droite du corps en 111, le mur commence en 112.
    expect(m.c.x[i]).toBe(106 << 8);
    expect(m.c.vx[i]).toBe(0);
    expect(m.c.drapeaux[i]! & DRAPEAU.MUR_DROITE).not.toBe(0);
  });

  it('jette aussi la fraction de départ quand il bloque', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(100) + 128, fx(160));
    m.c.vx[i] = fx(4);
    deplacerActeur(m, d, i);
    m.c.vx[i] = fx(4);
    deplacerActeur(m, d, i);
    expect(m.c.x[i]).toBe(106 << 8);
    expect(m.c.x[i]).not.toBe((106 << 8) + 128);
  });

  it('conserve la fraction quand il ne bloque pas : aucun champ dédié au reste', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(10) + 100, fx(160));
    m.c.vx[i] = 200;
    deplacerActeur(m, d, i);
    expect(m.c.x[i]).toBe(fx(10) + 300);
  });

  it('glisse le long du mur : X bloqué n’empêche pas Y', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(106), fx(120));
    m.c.vx[i] = fx(4);
    m.c.vy[i] = fx(2);
    deplacerActeur(m, d, i);
    expect(m.c.vx[i]).toBe(0);
    expect(m.c.drapeaux[i]! & DRAPEAU.MUR_DROITE).not.toBe(0);
    expect(m.c.y[i]).toBe(fx(122)); // Y appliqué en entier
  });

  it('ne s’accroche jamais aux joints d’un sol de tuiles jointives', () => {
    // Le blocage d'angle est le mode d'échec qu'on élimine en séparant les axes :
    // 600 images de course avec la gravité, et pas une interruption.
    const d = creerDecor(100, 12);
    poserSegment(d, 0, 10, 100);
    const m = creerMonde(1);
    const i = acteur(m, fx(20), fx(160));
    for (let k = 0; k < 600; k++) {
      m.c.vx[i] = fx(2);
      m.c.vy[i] = fx(1);
      deplacerActeur(m, d, i);
      expect(m.c.x[i]).toBe(fx(20 + 2 * (k + 1)));
      expect(m.c.y[i]).toBe(fx(160));
      expect(m.c.drapeaux[i]! & DRAPEAU.AU_SOL).not.toBe(0);
      expect(m.c.drapeaux[i]! & (DRAPEAU.MUR_GAUCHE | DRAPEAU.MUR_DROITE)).toBe(0);
    }
    expect(m.c.x[i]).toBe(fx(1220));
  });
});

describe('l’axe Y', () => {
  it('atterrit sur le sol, pas dedans', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(60), fx(100));
    for (let k = 0; k < 20; k++) {
      m.c.vy[i] = fx(8);
      deplacerActeur(m, d, i);
    }
    expect(m.c.y[i]).toBe(fx(160));
    expect(m.c.vy[i]).toBe(0);
    expect(m.c.drapeaux[i]! & DRAPEAU.AU_SOL).not.toBe(0);
    // Corps aux lignes 138..159 : la ligne 160 est le sol, pas le personnage.
    expect(positionLibre(d, 60, 160, L, H, IGNORE_TRAVERSABLE)).toBe(true);
  });

  it('garde l’appui image après image : il se teste, il ne se déduit pas', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(60), fx(160));
    for (let k = 0; k < 60; k++) {
      m.c.vy[i] = fx(1);
      deplacerActeur(m, d, i);
      expect(m.c.drapeaux[i]! & DRAPEAU.AU_SOL).not.toBe(0);
      expect(m.c.y[i]).toBe(fx(160));
    }
  });

  it('se cogne au plafond', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(420), fx(150));
    for (let k = 0; k < 20; k++) {
      m.c.vy[i] = -fx(6);
      deplacerActeur(m, d, i);
    }
    expect(m.c.y[i]).toBe(fx(102)); // tête en 80, la tuile pleine s'arrête en 79
    expect(m.c.vy[i]).toBe(0);
    expect(m.c.drapeaux[i]! & DRAPEAU.PLAFOND).not.toBe(0);
    expect(m.c.drapeaux[i]! & DRAPEAU.AU_SOL).toBe(0);
  });

  it('plafonne la chute de toute entité, sans exception', () => {
    const d = creerDecor(40, 200);
    const m = creerMonde(1);
    const i = acteur(m, fx(60), fx(100));
    m.c.vy[i] = fx(40);
    deplacerActeur(m, d, i);
    expect(m.c.vy[i]).toBe(V_CHUTE_MAX);
    expect(m.c.y[i]).toBe(fx(112)); // exactement 12 px
  });

  it('borne le nombre de sous-pas : 10 px en X, 12 px en Y par appel', () => {
    const d = creerDecor(400, 400);
    const m = creerMonde(1);
    const i = acteur(m, fx(1000), fx(1000));
    for (const [vxPx, vyPx] of [
      [999, 999],
      [-999, -999],
    ] as const) {
      const x0 = m.c.x[i]!;
      const y0 = m.c.y[i]!;
      m.c.vx[i] = fx(vxPx);
      m.c.vy[i] = fx(vyPx);
      deplacerActeur(m, d, i);
      expect(Math.abs((m.c.x[i]! >> 8) - (x0 >> 8))).toBeLessThanOrEqual(V_X_MAX >> 8);
      expect(Math.abs((m.c.y[i]! >> 8) - (y0 >> 8))).toBeLessThanOrEqual(V_CHUTE_MAX >> 8);
    }
  });

  it('ne traverse jamais un sol de 16 px, quel que soit le départ sous-pixel', () => {
    for (let frac = 0; frac < 256; frac += 17) {
      const d = couloir();
      const m = creerMonde(1);
      const i = acteur(m, fx(60), fx(60) + frac);
      for (let k = 0; k < 40; k++) {
        m.c.vy[i] = fx(12);
        deplacerActeur(m, d, i);
        expect(m.c.y[i]! >> 8).toBeLessThanOrEqual(160);
      }
      expect(m.c.y[i]).toBe(fx(160));
    }
  });
});

describe('les plateformes traversables', () => {
  it('atterrit dessus quand on vient d’au-dessus', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(200), fx(100));
    for (let k = 0; k < 10; k++) {
      m.c.vy[i] = fx(8);
      deplacerActeur(m, d, i);
    }
    expect(m.c.y[i]).toBe(fx(112));
    expect(m.c.drapeaux[i]! & DRAPEAU.AU_SOL).not.toBe(0);
  });

  it('la traverse en montant par le bas', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(200), fx(145));
    for (let k = 0; k < 4; k++) {
      m.c.vy[i] = -fx(8);
      deplacerActeur(m, d, i);
    }
    expect(m.c.y[i]).toBe(fx(113));
    expect(m.c.drapeaux[i]! & DRAPEAU.PLAFOND).toBe(0);
  });

  it('la retraverse vers le bas quand le corps la chevauchait déjà', () => {
    // Le piège : pieds en 120, donc corps à cheval sur la plateforme dont le
    // haut est en 112. La règle étant positionnelle, il retombe au sol.
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(200), fx(120));
    for (let k = 0; k < 20; k++) {
      m.c.vy[i] = fx(8);
      deplacerActeur(m, d, i);
    }
    expect(m.c.y[i]).toBe(fx(160));
    expect(m.c.y[i]).not.toBe(fx(112));
  });

  it('descend d’un seul étage sur une descente volontaire', () => {
    // Une minuterie de dix images ferait traverser les deux plateformes : c'est
    // le défaut rageant à ne pas écrire. La fenêtre vaut une image.
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(350), fx(112));
    m.c.traverseeJusqua[i] = m.s[SCA.numeroImage]! + 1;
    for (let k = 0; k < 10; k++) {
      m.c.vy[i] = fx(8);
      deplacerActeur(m, d, i);
      m.s[SCA.numeroImage]!;
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
    }
    expect(m.c.y[i]).toBe(fx(128));
  });

  it('n’est jamais un obstacle sur l’axe X', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(200), fx(128)); // corps à cheval sur la traversable
    for (let k = 0; k < 10; k++) {
      m.c.vx[i] = fx(4);
      m.c.vy[i] = 0;
      deplacerActeur(m, d, i);
      expect(m.c.drapeaux[i]! & (DRAPEAU.MUR_GAUCHE | DRAPEAU.MUR_DROITE)).toBe(0);
    }
    expect(m.c.x[i]).toBe(fx(240));
  });

  it('ne coince jamais un acteur dedans, sur 3 600 images de saut au hasard', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = acteur(m, fx(200), fx(160));
    let graine = 0x1234567;
    const suivant = (): number => {
      graine ^= graine << 13;
      graine ^= graine >>> 17;
      graine ^= graine << 5;
      return graine >>> 0;
    };
    for (let k = 0; k < 3600; k++) {
      const r = suivant();
      m.c.vx[i] = fx(((r & 7) - 3) | 0);
      if ((r & 0x30) === 0 && (m.c.drapeaux[i]! & DRAPEAU.AU_SOL) !== 0) m.c.vy[i] = -fx(9);
      else m.c.vy[i] = Math.min(m.c.vy[i]! + 96, fx(8));
      if ((r & 0xc0) === 0) m.c.traverseeJusqua[i] = m.s[SCA.numeroImage]! + 1;
      deplacerActeur(m, d, i);
      m.s[SCA.numeroImage] = m.s[SCA.numeroImage]! + 1;
      expect(positionLibre(d, m.c.x[i]! >> 8, m.c.y[i]! >> 8, L, H, IGNORE_TRAVERSABLE)).toBe(
        true,
      );
    }
  });
});

describe('les projectiles', () => {
  /** Mur en `tx = 2`, soit les pixels 32 à 47. */
  function mur(): Decor {
    const d = creerDecor(10, 10);
    poserBloc(d, 2, 0, 1, 10);
    return d;
  }

  function tir(m: Monde, genre: number, xQ: number, yQ: number): number {
    return indexDe(creerEntite(m, genre, xQ, yQ));
  }

  it('progresse librement puis s’arrête sur le dernier pixel libre', () => {
    const d = mur();
    const m = creerMonde(1);
    const i = tir(m, GENRE.TIR_JOUEUR, 0, fx(8));
    m.c.vx[i] = fx(8);
    for (const attendu of [8, 16, 24]) {
      deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
      expect(m.c.x[i]! >> 8).toBe(attendu);
      expect(m.c.etat[i]).toBe(0);
    }
    deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
    expect(m.c.x[i]).toBe(31 << 8); // et non 32 : l'explosion se dessine devant le mur
    expect(m.c.etat[i]).toBe(ETAT_IMPACT_DECOR);
    expect(m.c.vx[i]).toBe(0);
  });

  it('suit la diagonale, jamais un chemin en L', () => {
    // Le chemin en L passerait par la tuile (1, 0) ; la diagonale ne la voit pas.
    const d = creerDecor(10, 10);
    poserBloc(d, 1, 0, 1, 1);
    const m = creerMonde(1);
    const i = tir(m, GENRE.TIR_JOUEUR, 0, 0);
    m.c.vx[i] = fx(16);
    m.c.vy[i] = fx(16);
    deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
    expect(m.c.x[i]).toBe(fx(16));
    expect(m.c.y[i]).toBe(fx(16));
    expect(m.c.etat[i]).toBe(0);
  });

  it('s’arrête bien sur la tuile que la diagonale traverse', () => {
    const d = creerDecor(10, 10);
    poserBloc(d, 1, 1, 1, 1);
    const m = creerMonde(1);
    const i = tir(m, GENRE.TIR_JOUEUR, 0, 0);
    m.c.vx[i] = fx(16);
    m.c.vy[i] = fx(16);
    deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
    expect(m.c.x[i]).toBe(fx(15));
    expect(m.c.y[i]).toBe(fx(15));
    expect(m.c.etat[i]).toBe(ETAT_IMPACT_DECOR);
  });

  it('coupe le coin entre deux tuiles diagonalement adjacentes — comportement figé', () => {
    // Un DDA strict (Amanatides–Woo) refuserait ce passage. Le décor du
    // prototype ne contient aucune configuration de ce type ; le jour où il en
    // contiendra une, c'est ce test qui devra changer, délibérément.
    const d = creerDecor(10, 10);
    poserBloc(d, 1, 0, 1, 1);
    poserBloc(d, 0, 1, 1, 1);
    const m = creerMonde(1);
    const i = tir(m, GENRE.TIR_JOUEUR, fx(15), fx(15));
    m.c.vx[i] = fx(1);
    m.c.vy[i] = fx(1);
    deplacerProjectile(m, d, i, V_MAX_PROJECTILE_ALLIE);
    expect(m.c.etat[i]).toBe(0);
    expect(m.c.x[i]).toBe(fx(16));
  });

  it('réécrit la vitesse plafonnée : la valeur stockée ne ment pas', () => {
    const d = creerDecor(40, 40);
    const m = creerMonde(1);
    const allie = tir(m, GENRE.TIR_JOUEUR, 0, fx(200));
    m.c.vx[allie] = fx(40);
    deplacerProjectile(m, d, allie, V_MAX_PROJECTILE_ALLIE);
    expect(m.c.vx[allie]).toBe(V_MAX_PROJECTILE_ALLIE);
    expect(m.c.x[allie]! >> 8).toBe(16);

    const ennemi = tir(m, GENRE.TIR_ENNEMI, 0, fx(300));
    m.c.vx[ennemi] = fx(40);
    deplacerProjectile(m, d, ennemi, V_MAX_PROJECTILE_ENNEMI);
    expect(m.c.vx[ennemi]).toBe(V_MAX_PROJECTILE_ENNEMI);
    expect(m.c.x[ennemi]! >> 8).toBe(10);
  });
});

describe('deplacerTout', () => {
  it('parcourt les emplacements par indice et aiguille selon le genre', () => {
    const d = couloir();
    const m = creerMonde(1);
    const a = acteur(m, fx(60), fx(100));
    m.c.vy[a] = fx(4);
    const b = indexDe(creerEntite(m, GENRE.TIR_ENNEMI, fx(200), fx(50)));
    m.c.vx[b] = fx(40); // sera plafonné à la vitesse ennemie, pas à l'alliée
    deplacerTout(m, d);
    expect(m.c.y[a]).toBe(fx(104));
    expect(m.c.vx[b]).toBe(V_MAX_PROJECTILE_ENNEMI);
    expect(m.c.x[b]).toBe(fx(210));
  });

  it('laisse immobile ce qui est gelé, sans le sortir du monde', () => {
    const d = couloir();
    const m = creerMonde(1);
    const a = acteur(m, fx(60), fx(100));
    m.c.vy[a] = fx(4);
    m.c.gelJusqua[a] = 5;
    deplacerTout(m, d);
    expect(m.c.y[a]).toBe(fx(100));
    expect(m.c.genre[a]).toBe(GENRE.JOUEUR); // le hitstop est un compteur, pas un tick sauté
    m.s[SCA.numeroImage] = 5;
    deplacerTout(m, d);
    expect(m.c.y[a]).toBe(fx(104));
  });

  it('laisse voler ce qui ignore le décor', () => {
    const d = couloir();
    const m = creerMonde(1);
    const i = indexDe(creerEntite(m, GENRE.SOUFFLE, fx(60), fx(170)));
    m.c.drapeaux[i] = DRAPEAU.IGNORE_DECOR;
    m.c.vx[i] = fx(3);
    m.c.vy[i] = fx(3);
    deplacerTout(m, d);
    expect(m.c.x[i]).toBe(fx(63));
    expect(m.c.y[i]).toBe(fx(173)); // en plein dans le sol, et c'est voulu
  });
});
