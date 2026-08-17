/**
 * Ce qui est vérifié ici, c'est la partie de la reconfiguration qui **ne se voit
 * pas à l'œil** : qu'aucune touche ne soit silencieusement volée, et qu'un
 * stockage abîmé ramène le joueur sur des touches qu'il reconnaît plutôt que sur
 * un réglage à moitié appliqué que personne n'a choisi.
 */

import { describe, expect, it } from 'vitest';

import { BIT } from '../../engine/src/contrat';
import type { Attribution } from './commandes';
import {
  ACTIONS,
  DEFAUT,
  attribuer,
  chercherConflit,
  nommerTouche,
  refuser,
  tableDeTouches,
  valider,
} from './commandes';

describe('la table par défaut', () => {
  it('couvre les huit actions, deux fois, sans doublon', () => {
    const codes = ACTIONS.flatMap((a) => [...DEFAUT[a]]);
    expect(codes).toHaveLength(16);
    expect(new Set(codes).size).toBe(16);
  });

  it('reproduit exactement les touches d’avant la reconfiguration', () => {
    // La régression qu'on redoute est de changer les commandes en croyant ne
    // toucher qu'à leur mécanisme : le joueur d'hier doit retrouver son jeu.
    expect(tableDeTouches(DEFAUT)).toEqual({
      ArrowRight: BIT.droite,
      ArrowLeft: BIT.gauche,
      ArrowUp: BIT.haut,
      ArrowDown: BIT.bas,
      KeyX: BIT.tir,
      KeyC: BIT.saut,
      KeyV: BIT.grenade,
      ShiftLeft: BIT.verrou,
      KeyD: BIT.droite,
      KeyA: BIT.gauche,
      KeyW: BIT.haut,
      KeyS: BIT.bas,
      KeyJ: BIT.tir,
      KeyK: BIT.saut,
      KeyL: BIT.grenade,
      ShiftRight: BIT.verrou,
    });
  });
});

describe('les conflits', () => {
  it('voit une touche déjà prise par une autre action', () => {
    expect(chercherConflit(DEFAUT, 'KeyX', 'saut', 0)).toEqual({ action: 'tir', emplacement: 0 });
  });

  it('voit l’autre emplacement de la même action', () => {
    // Le laisser passer donnerait une touche morte en double, c'est-à-dire un
    // réglage cassé qu'on n'a pas demandé.
    expect(chercherConflit(DEFAUT, 'KeyJ', 'tir', 0)).toEqual({ action: 'tir', emplacement: 1 });
  });

  it('ne se signale pas à lui-même', () => {
    expect(chercherConflit(DEFAUT, 'KeyX', 'tir', 0)).toBeNull();
  });

  it('laisse passer une touche libre', () => {
    expect(chercherConflit(DEFAUT, 'KeyM', 'saut', 0)).toBeNull();
  });
});

describe('l’attribution', () => {
  it('remplace un emplacement sans toucher au reste', () => {
    const a = attribuer(DEFAUT, 'saut', 1, 'Space');
    expect(a.saut).toEqual(['KeyC', 'Space']);
    expect(a.tir).toEqual(DEFAUT.tir);
    // La table suit, et l'ancienne touche disparaît vraiment.
    const table = tableDeTouches(a);
    expect(table.Space).toBe(BIT.saut);
    expect(table.KeyK).toBeUndefined();
  });
});

describe('les touches refusées', () => {
  it('protège Échap, qui est la porte du menu', () => {
    expect(refuser('Escape')).not.toBeNull();
  });

  it('laisse passer une touche ordinaire', () => {
    expect(refuser('KeyM')).toBeNull();
  });
});

describe('la validation de ce qui vient du stockage', () => {
  const bon: Attribution = DEFAUT;

  it('accepte une attribution complète', () => {
    expect(valider(JSON.parse(JSON.stringify(bon)))).toEqual(bon);
  });

  it('rejette tout si une action manque', () => {
    const partiel = { ...JSON.parse(JSON.stringify(bon)) } as Record<string, unknown>;
    delete partiel.grenade;
    // Tout ou rien : compléter avec les valeurs d'usine donnerait un réglage que
    // personne n'a choisi et qui ne se répare qu'à l'aveugle.
    expect(valider(partiel)).toBeNull();
  });

  it('rejette un doublon', () => {
    const abime = JSON.parse(JSON.stringify(bon)) as Record<string, [string, string]>;
    abime.saut = ['KeyX', 'KeyK'];
    expect(valider(abime)).toBeNull();
  });

  it('rejette Échap glissée à la main dans le stockage', () => {
    const abime = JSON.parse(JSON.stringify(bon)) as Record<string, [string, string]>;
    abime.tir = ['Escape', 'KeyJ'];
    expect(valider(abime)).toBeNull();
  });

  it('rejette ce qui n’est pas un objet', () => {
    expect(valider(null)).toBeNull();
    expect(valider('KeyX')).toBeNull();
    expect(valider([])).toBeNull();
  });
});

describe('le nom affiché d’une touche', () => {
  it('préfère ce qui est gravé sur la touche quand le système le dit', () => {
    // `KeyA` est la lettre A sur un clavier américain et Q sur un français : le
    // code est une position, pas une lettre.
    expect(nommerTouche('KeyA', new Map([['KeyA', 'q']]))).toBe('Q');
  });

  it('se rabat sur un nom lisible sans carte de disposition', () => {
    expect(nommerTouche('ArrowLeft')).toBe('←');
    expect(nommerTouche('ShiftLeft')).toBe('Maj gauche');
    expect(nommerTouche('KeyX')).toBe('X');
    expect(nommerTouche('Digit1')).toBe('1');
  });
});
