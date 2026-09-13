import { describe, expect, it } from 'vitest';

import { messageIssue } from './mortMessage';

describe('messageIssue (P1 : l’écran de mort ne dit rien)', () => {
  it('sur une victoire, ne parle pas de position', () => {
    expect(messageIssue('gagne', 3000, 5440)).toBe('Couloir franchi');
  });

  it('sur une défaite, donne le pourcentage parcouru', () => {
    expect(messageIssue('perdu', 1190, 5440)).toBe('Plus de vies — 22 % du couloir');
  });

  it('arrondit et ne dépasse jamais 99 % avant la victoire', () => {
    expect(messageIssue('perdu', 5439, 5440)).toBe('Plus de vies — 99 % du couloir');
  });

  it('ne divise pas par un couloir sans largeur', () => {
    expect(messageIssue('perdu', 100, 0)).toBe('Plus de vies — 0 % du couloir');
  });
});
