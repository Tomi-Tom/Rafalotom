/**
 * Le montage de `App` en jsdom.
 *
 * Le peintre est doublé : `creerPeintre` ouvre un contexte WebGL que jsdom n'a
 * pas, et ce qu'on vérifie ici n'est pas le canvas — c'est le cadre DOM posé
 * autour : le lien de retour à l'arcade, le volume partagé, la transition.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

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
