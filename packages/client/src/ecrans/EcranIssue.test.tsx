/**
 * L'écran de fin de couloir, monté seul.
 *
 * Il se teste sans `App` parce qu'il ne dépend ni du canvas, ni de PixiJS, ni
 * d'une partie : quatre nombres et une fonction. C'est exactement ce que la
 * partie 2 appelle un module testable, appliqué à un écran.
 */
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { EcranIssue } from './EcranIssue';

describe('EcranIssue', () => {
  it('affiche le verdict, le chiffre et REJOUER · ARCADE · PARTAGER', () => {
    render(
      <EcranIssue
        issue="perdu"
        couloir={2}
        camXPx={1190}
        largeurCouloirPx={5440}
        surRejouer={vi.fn()}
      />,
    );
    expect(screen.getByText('TOMBÉ')).toBeInTheDocument();
    expect(screen.getByText('22 %')).toBeInTheDocument();
    expect(screen.getByText(/22 % du couloir/)).toBeInTheDocument();
    expect(screen.getByText(/couloir n° 2/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /rejouer/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /arcade/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /partager/i })).toBeInTheDocument();
  });

  it('à la victoire, le couloir est franchi et le chiffre vaut cent', () => {
    render(
      <EcranIssue
        issue="gagne"
        couloir={1}
        camXPx={5440}
        largeurCouloirPx={5440}
        surRejouer={vi.fn()}
      />,
    );
    expect(screen.getByText('FRANCHI')).toBeInTheDocument();
    expect(screen.getByText('100 %')).toBeInTheDocument();
  });

  it('REJOUER ramène à la carte', async () => {
    const surRejouer = vi.fn();
    render(
      <EcranIssue
        issue="perdu"
        couloir={3}
        camXPx={0}
        largeurCouloirPx={5440}
        surRejouer={surRejouer}
      />,
    );
    screen.getByRole('button', { name: /rejouer/i }).click();
    expect(surRejouer).toHaveBeenCalledTimes(1);
  });
});
