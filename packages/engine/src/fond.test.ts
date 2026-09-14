/**
 * Les tests du fond.
 *
 * Ils ne vérifient pas que le décor est beau. Ils vérifient les trois choses
 * qui, fausses, se voient à l'écran sans qu'on sache les nommer : le fond
 * scintille (l'arrondi), le fond se répète (le hachage), le fond avale les
 * entités (la luma).
 */

import { describe, expect, it } from 'vitest';

import {
  BASE_Y,
  CIEL,
  COULEUR_COULEE,
  COULEUR_PLAN,
  HAUTEUR_COULEE,
  NB_BANDES_COULEE,
  PERIODE_COULEE,
  decalageCoulee,
  FACTEUR_X,
  FACTEUR_Y,
  FOND_DEFAUT,
  HAUTEUR_BANDE,
  LARGEUR,
  NB_BANDES_CIEL,
  NB_PLANS,
  PERIODE,
  decalPlanX,
  hauteurColonne,
  plancherDiv,
} from './fond.js';
import { COULEUR, LUMA, NB_COULEURS, SEUIL_ECART } from './palette.js';
import { HAUTEUR_ECRAN, LONGUEUR_COULOIR, LARGEUR_ECRAN, SUB } from './reglages.js';

/**
 * La luma d'un indice de palette, palier compris : `assombrir` est une échelle.
 *
 * Le pas d'ombre est **déduit** de `NB_COULEURS`, exactement comme le client le
 * déduit : la rampe descend de la pleine lumière au presque-noir en autant de
 * crans qu'il en faut pour couvrir l'octet. Le recopier en dur — il valait 11
 * tant que la palette en comptait douze — c'est la ligne qui reste juste jusqu'au
 * jour où l'on ajoute une couleur, et ce jour est arrivé avec le blanc du flash.
 */
const PAS_OMBRE = (256 / Math.ceil(256 / NB_COULEURS)) | 0;
const lumaPalier = (indice: number): number =>
  (LUMA[indice % NB_COULEURS]! * (256 - ((indice / NB_COULEURS) | 0) * PAS_OMBRE)) >> 8;

describe('l’arrondi, plan par plan', () => {
  it('n’avance jamais de plus d’un pixel, et jamais en arrière', () => {
    // C'est *le* test du scintillement. Un décalage qui saute deux pixels ou qui
    // recule d'un est un fond qui vibre sur place, et personne ne saura dire
    // pourquoi le jeu « fait mal aux yeux ».
    const camMax = (LONGUEUR_COULOIR - LARGEUR_ECRAN) << SUB;
    for (let p = 0; p < NB_PLANS; p += 1) {
      let avant = decalPlanX(0, p);
      // Un pas de 64 unités Q24.8 : un quart de pixel de caméra, soit quatre
      // fois plus fin que le plus rapide des plans ne peut bouger.
      for (let q = 64; q <= camMax; q += 64) {
        const maintenant = decalPlanX(q, p);
        expect(maintenant - avant, `plan ${p} à camXQ ${q}`).toBeGreaterThanOrEqual(0);
        expect(maintenant - avant, `plan ${p} à camXQ ${q}`).toBeLessThanOrEqual(1);
        avant = maintenant;
      }
    }
    // Quatre-vingt mille pas de caméra par plan, deux assertions chacun : un
    // calcul long, dont le délai ne doit pas mesurer la charge de la machine.
  }, 60_000);

  it('plancher, pas troncature : à gauche de l’origine, −1 donne −1', () => {
    // `Math.trunc` arrondit vers zéro et fait sauter tout le fond d'un pixel au
    // passage de x = 0. Le défaut n'apparaît qu'à gauche du départ, c'est-à-dire
    // nulle part pendant les tests — d'où celui-ci.
    for (let p = 0; p < NB_PLANS; p += 1) {
      expect(decalPlanX(-1, p), `plan ${p}`).toBe(-1);
    }
    expect(plancherDiv(-1, 64)).toBe(-1);
    expect(plancherDiv(-64, 64)).toBe(-1);
    expect(plancherDiv(-65, 64)).toBe(-2);
  });

  it('ne déborde pas de l’entier 32 bits sur toute la longueur du couloir', () => {
    // 1 310 720 × 192 = 251 658 240, soit une marge de 8,5. Elle se consomme à
    // 32 768 px de niveau : ce n'est pas une limite qu'on atteindra, c'est une
    // bombe qu'on désamorce en une assertion.
    const camMax = (LONGUEUR_COULOIR - LARGEUR_ECRAN) << SUB;
    const facteurMax = FACTEUR_X[NB_PLANS - 1]!;
    expect(camMax * facteurMax).toBeLessThan(2 ** 31);
  });

  it('donne un facteur vertical qui vaut la moitié de l’horizontal', () => {
    for (let p = 0; p < NB_PLANS; p += 1) {
      expect(FACTEUR_Y[p]).toBe(FACTEUR_X[p]! >> 1);
    }
  });

  it('accélère strictement avec la proximité', () => {
    for (let p = 1; p < NB_PLANS; p += 1) {
      expect(FACTEUR_X[p]!).toBeGreaterThan(FACTEUR_X[p - 1]!);
      expect(BASE_Y[p]!).toBeGreaterThan(BASE_Y[p - 1]!);
    }
    // Aucun plan ne va aussi vite que le sol : au-delà, ce ne serait plus un
    // fond mais un avant-plan, et un avant-plan cache la balle qui arrive.
    expect(FACTEUR_X[NB_PLANS - 1]!).toBeLessThan(1 << SUB);
  });
});

describe('le relief engendré', () => {
  it('rend les quarante-huit nombres d’ancrage', () => {
    // Changer une constante du hachage change ces nombres, et le test le dit.
    // Ils ne sont pas « la bonne réponse » : ils sont la preuve que le décor
    // qu'on a regardé à l'écran est celui que le code produit encore.
    const attendu = [
      [25, 17, 18, 23, 26, 31, 31, 27, 28, 34, 37, 36, 33, 24, 17, 17],
      [39, 29, 27, 34, 31, 30, 42, 51, 50, 48, 43, 35, 32, 39, 39, 35],
      [18, 17, 19, 23, 24, 21, 18, 16, 14, 13, 10, 12, 19, 23, 21, 19],
      [13, 14, 14, 11, 12, 11, 9, 9, 8, 10, 10, 13, 16, 13, 9, 13],
    ];
    for (let p = 0; p < attendu.length; p += 1) {
      for (let c = 0; c < 16; c += 1) {
        expect(hauteurColonne(FOND_DEFAUT, p, c), `plan ${p + 1} colonne ${c}`)
          .toBe(attendu[p]![c]!);
      }
    }
  });

  it('lisse le bruit en une crête : la marche moyenne tombe de 11 px à 3,8', () => {
    // Sans lissage, le fond se lit comme un code-barres ; corrélé, il se lit
    // comme un relief. C'est le seul endroit du décor où trois hachages par
    // colonne au lieu d'un changent quelque chose que l'œil voit.
    let cumul = 0;
    for (let c = 1; c < 400; c += 1) {
      cumul += Math.abs(hauteurColonne(FOND_DEFAUT, 0, c) - hauteurColonne(FOND_DEFAUT, 0, c - 1));
    }
    const marche = cumul / 399;
    expect(marche).toBeGreaterThan(3);
    expect(marche).toBeLessThan(4.5);
  });

  it('ne se répète pas : la colonne est absolue, pas une table de seize', () => {
    // Une table de seize colonnes se répéterait vingt et une fois sur le
    // couloir — et c'est le plan le plus rapide, donc le plus lisible, qui se
    // répéterait le plus. On mesure sur le plan 4 : le plan 5 a une hauteur
    // fixe par construction (`balises`), il n'a rien à répéter.
    let differentes = 0;
    for (let c = 0; c < 320; c += 1) {
      if (hauteurColonne(FOND_DEFAUT, 3, c) !== hauteurColonne(FOND_DEFAUT, 3, c + 16)) {
        differentes += 1;
      }
    }
    expect(differentes).toBeGreaterThanOrEqual(280);
  });

  it('reste dans les bornes déclarées par le niveau', () => {
    for (let p = 0; p < NB_PLANS; p += 1) {
      for (let c = -50; c < 500; c += 1) {
        const h = hauteurColonne(FOND_DEFAUT, p, c);
        expect(h, `plan ${p} colonne ${c}`).toBeGreaterThanOrEqual(FOND_DEFAUT.hMin[p]!);
        expect(h, `plan ${p} colonne ${c}`).toBeLessThanOrEqual(FOND_DEFAUT.hMax[p]!);
      }
    }
  });

  it('est une fonction, pas un flux : l’ordre de visite ne change rien', () => {
    // Un générateur à état donnerait une hauteur dépendant du sens dans lequel
    // on parcourt les colonnes : le fond changerait selon qu'on arrive par la
    // gauche ou par la droite.
    const montant: number[] = [];
    for (let c = 0; c < 40; c += 1) montant.push(hauteurColonne(FOND_DEFAUT, 2, c));
    const descendant: number[] = [];
    for (let c = 39; c >= 0; c -= 1) descendant.push(hauteurColonne(FOND_DEFAUT, 2, c));
    expect(descendant.reverse()).toEqual(montant);
  });
});

describe('la perspective aérienne', () => {
  it('fait décroître strictement la luma avec la proximité', () => {
    // 37,3 / 26,2 / 17,2 / 10,2 / 9,1, puis le corps de tuile à 7,8. C'est la
    // perspective aérienne, et elle est vérifiée plutôt que jugée à l'œil.
    for (let p = 1; p < NB_PLANS; p += 1) {
      expect(lumaPalier(COULEUR_PLAN[p]!), `plan ${p}`)
        .toBeLessThan(lumaPalier(COULEUR_PLAN[p - 1]!));
    }
  });

  it('garde tout le fond sous le plafond du décor', () => {
    // Le plafond est **dérivé**, pas décrété : c'est la plus claire des quatre
    // couleurs de décor, telle que `palette.ts` la calcule depuis son hex. Le
    // recopier en dur ici, c'est la ligne qui reste juste jusqu'au jour où l'on
    // retouche `BRUME` d'un point.
    let plafond = 0;
    for (let i = COULEUR.NUIT; i <= COULEUR.BRUME; i += 1) {
      if (LUMA[i]! > plafond) plafond = LUMA[i]!;
    }
    for (let p = 0; p < NB_PLANS; p += 1) {
      expect(lumaPalier(COULEUR_PLAN[p]!), `plan ${p}`).toBeLessThanOrEqual(plafond);
    }
    for (let b = 0; b < NB_BANDES_CIEL; b += 1) {
      expect(lumaPalier(CIEL[b]!), `bande ${b}`).toBeLessThanOrEqual(plafond);
    }
  });

  it('laisse vingt points de luma entre le décor le plus clair et le membre le plus sombre', () => {
    // C'est le défaut que la parallaxe rendait mortel, et il est corrigé dans
    // `palette.ts` : `GRENAT` valait 18,4 pour une plateforme à 17,2 — un tibia
    // d'ennemi de 1,5 px différait du fond de **1,2 point**. Dans un jeu où
    // l'on meurt en un coup, c'est une mort qu'on ne voit pas venir.
    let plafond = 0;
    for (let i = COULEUR.NUIT; i <= COULEUR.BRUME; i += 1) {
      if (LUMA[i]! > plafond) plafond = LUMA[i]!;
    }
    let plancher = 1 << 20;
    for (let i = COULEUR.OS; i <= COULEUR.JAUNE; i += 1) {
      if (LUMA[i]! < plancher) plancher = LUMA[i]!;
    }
    expect(plancher - plafond).toBeGreaterThanOrEqual(SEUIL_ECART);
  });

  it('n’emploie jamais une couleur d’entité, ni au ciel ni aux plans', () => {
    // Les indices 0 et 5 à 11 sont le contour, le joueur, l'adversaire et les
    // explosions. Un pixel jaune de décor annulerait la seule information que
    // le joueur obtient gratuitement dans un écran saturé de projectiles.
    const decorSeul = (indice: number): void => {
      const teinte = indice % NB_COULEURS;
      expect(teinte).toBeGreaterThanOrEqual(1);
      expect(teinte).toBeLessThanOrEqual(4);
    };
    for (let p = 0; p < NB_PLANS; p += 1) decorSeul(COULEUR_PLAN[p]!);
    for (let b = 0; b < NB_BANDES_CIEL; b += 1) decorSeul(CIEL[b]!);
  });

  it('monte vers l’horizon : le ciel s’éclaircit du haut vers le bas', () => {
    for (let b = 1; b < NB_BANDES_CIEL; b += 1) {
      expect(lumaPalier(CIEL[b]!), `bande ${b}`).toBeGreaterThan(lumaPalier(CIEL[b - 1]!));
    }
    expect(NB_BANDES_CIEL * HAUTEUR_BANDE).toBe(HAUTEUR_ECRAN);
  });
});

describe('la forme de chaque plan', () => {
  it('donne à chaque plan un triplet distinct', () => {
    // Cinq plans qui partageraient période, plage et densité liraient comme un
    // seul plan flou. C'est le triplet qui porte la forme, et rien d'autre : il
    // n'y a aucun code de dessin par plan.
    const vus = new Set<string>(); // check-purete: un ensemble de chaînes construit dans un test, hors de toute boucle chaude
    for (let p = 0; p < NB_PLANS; p += 1) {
      vus.add(`${PERIODE[p]!}/${LARGEUR[p]!}/${FOND_DEFAUT.hMax[p]! - FOND_DEFAUT.hMin[p]!}`);
    }
    expect(vus.size).toBe(NB_PLANS);
  });

  it('rend le plan lointain contigu, et lui seul', () => {
    // Une ligne d'horizon percée de trous ne se lit pas comme un relief.
    expect(LARGEUR[0]).toBe(PERIODE[0]);
    for (let p = 1; p < NB_PLANS; p += 1) expect(LARGEUR[p]!).toBeLessThan(PERIODE[p]!);
  });

  it('pose toutes les lignes d’horizon au-dessus du sol du couloir', () => {
    // Le sol déclaré à 144 se peint à **132** : le couloir dit 180 px de haut,
    // `construireDecor` arrondit à douze rangées de tuiles — 192 — et la caméra
    // descend donc de douze. La roche remplit tout ce qui est sous cette ligne.
    // Une base au-delà, c'est un plan qu'on paie sans jamais le voir.
    const solEcran = 144 - (192 - HAUTEUR_ECRAN);
    for (let p = 0; p < NB_PLANS; p += 1) {
      expect(BASE_Y[p]!, `plan ${p}`).toBeLessThan(solEcran);
    }
  });
});

describe('la coulée (geste 1, identité D)', () => {
  it('descend en continu : deux images différentes ne la posent pas au même endroit', () => {
    // Le seul mouvement permanent du cadre. Sans lui, un joueur immobile voit
    // une image parfaitement fixe — ce qui est précisément le reproche du
    // rapport : « une nuit géométrique qui ne raconte ni matière, ni lieu ».
    expect(decalageCoulee(60)).not.toBe(decalageCoulee(0));
    expect(decalageCoulee(120)).toBeGreaterThan(decalageCoulee(60));
  });

  it('ne dépend que du numéro d’image, et boucle sans saut visible', () => {
    // La période entière ramène la nappe où elle était : le cycle est fermé.
    expect(decalageCoulee(PERIODE_COULEE)).toBe(decalageCoulee(0));
    // Et aux deux extrémités du cycle, elle est **hors** du cadre : le retour
    // en haut ne se voit pas, parce qu'il se fait au-dessus de la première ligne.
    const epaisseur = NB_BANDES_COULEE * HAUTEUR_COULEE;
    expect(decalageCoulee(0) + epaisseur).toBeLessThanOrEqual(0);
    expect(decalageCoulee(PERIODE_COULEE - 1)).toBeGreaterThanOrEqual(HAUTEUR_ECRAN - 1);
  });

  it('reste du décor : sous le plafond, et vingt points sous l’explosion', () => {
    // La nappe emprunte la teinte de la coulée, qui est une teinte d'entité.
    // C'est le **palier** qui l'en sépare, et la séparation se mesure : elle
    // reste sous le plafond du décor, et l'explosion à palier zéro la dépasse
    // des vingt points qui séparent partout une entité de son fond.
    let plafond = 0;
    for (let i = COULEUR.NUIT; i <= COULEUR.BRUME; i += 1) {
      if (LUMA[i]! > plafond) plafond = LUMA[i]!;
    }
    for (let b = 0; b < NB_BANDES_COULEE; b += 1) {
      expect(lumaPalier(COULEUR_COULEE[b]!), `bande ${b}`).toBeLessThanOrEqual(plafond);
      expect(
        LUMA[COULEUR.ORANGE]! - lumaPalier(COULEUR_COULEE[b]!),
        `bande ${b} contre l’explosion`,
      ).toBeGreaterThanOrEqual(SEUIL_ECART);
    }
  });
});
