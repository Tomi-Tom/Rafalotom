/**
 * Le montage de `App` en jsdom.
 *
 * Le peintre est doublé : `creerPeintre` ouvre un contexte WebGL que jsdom n'a
 * pas, et ce qu'on vérifie ici n'est pas le canvas — c'est le cadre DOM posé
 * autour : le lien de retour à l'arcade, le volume partagé, la transition.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { IDENTIFIANT } from '@rafalotom/engine';

import { App } from './App';

vi.mock('./rendu/peintre', () => ({
  creerPeintre: async () => ({
    stats: { sprites: 0 },
    peindre: () => {},
    poserSecousse: () => {},
    detruire: () => {},
  }),
}));

describe('App — le lien vers l’arcade (P1 : neuf implémentations différentes ailleurs)', () => {
  it('pointe sur la bonne cartouche', () => {
    render(<App />);
    const lien = screen.getByRole('link', { name: /arcade/i });
    expect(lien).toHaveAttribute('href', expect.stringContaining('TBP-009'));
  });
});

describe('App — le volume partagé (T16)', () => {
  it('le curseur du menu pause écrit `tombp.volume`, et aucune clé propre au jeu', async () => {
    const utilisateur = userEvent.setup();
    render(<App />);
    // Échap ouvre le menu : c'est la seule porte au clavier, et jsdom n'a pas
    // de pointeur grossier, donc le bouton ⏸ n'existe pas ici.
    fireEvent.keyDown(window, { code: 'Escape' });
    await utilisateur.click(screen.getByRole('button', { name: 'Son' }));

    // Un seul curseur : le cadre commun ne connaît qu'un volume.
    const curseur = screen.getByRole('slider');
    fireEvent.change(curseur, { target: { value: '0.5' } });

    expect(localStorage.getItem('tombp.volume')).toBe('0.500');
    expect(localStorage.getItem(`${IDENTIFIANT}.volume.musique`)).toBeNull();
    expect(localStorage.getItem(`${IDENTIFIANT}.volume.bruitages`)).toBeNull();
  });
});

describe('App — le rideau, moitié d’un geste commencé par le hub (T18)', () => {
  it('monte derrière un rideau en ouverture', () => {
    render(<App />);
    // Le crochet du paquet est `data-testid`, pas l'attribut `data-transition`
    // que le plan supposait : l'API réelle fait autorité.
    const rideau = screen.getByTestId('arcade-rideau');
    expect(rideau).toHaveClass('arcade-rideau--ouverture');
  });

  it('ferme le rideau quand on part vers l’arcade', async () => {
    const utilisateur = userEvent.setup();
    render(<App />);
    // Le rideau d'arrivée s'efface au bout de ses 320 ms ; on n'attend pas, on
    // regarde les classes — deux rideaux de sens contraire ne se confondent pas.
    const lien = screen.getByRole('link', { name: /arcade/i });
    await utilisateur.click(lien);
    const rideaux = screen.getAllByTestId('arcade-rideau');
    expect(rideaux.some((r) => r.classList.contains('arcade-rideau--fermeture'))).toBe(true);
  });
});
