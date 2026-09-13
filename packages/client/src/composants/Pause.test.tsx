import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { DEFAUT } from '../commandes';
import { Pause } from './Pause';

function proprietes() {
  return {
    auDoigt: false,
    attribution: DEFAUT,
    surAttribution: vi.fn(),
    surReprendre: vi.fn(),
    surCarte: vi.fn(),
    volumeMusique: 0.6,
    volumeBruitages: 0.6,
    surVolumeMusique: vi.fn(),
    surVolumeBruitages: vi.fn(),
  };
}

describe('Pause (premier test de rendu du client)', () => {
  it('est un dialogue modal nommé', () => {
    render(<Pause {...proprietes()} />);
    expect(screen.getByRole('dialog', { name: 'Menu de pause' })).toBeInTheDocument();
  });

  it('montre les quatre choix racine, chacun cliquable', () => {
    render(<Pause {...proprietes()} />);
    expect(screen.getByRole('button', { name: 'Reprendre' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Touches' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Son' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Revenir à la carte' })).toBeInTheDocument();
  });

  it('« Reprendre » appelle surReprendre', () => {
    const props = proprietes();
    render(<Pause {...props} />);
    screen.getByRole('button', { name: 'Reprendre' }).click();
    expect(props.surReprendre).toHaveBeenCalledOnce();
  });

  it('sans surCarte, n’offre pas de retour à la carte', () => {
    const props = proprietes();
    render(<Pause {...props} surCarte={undefined} />);
    expect(screen.queryByRole('button', { name: 'Revenir à la carte' })).toBeNull();
  });
});
