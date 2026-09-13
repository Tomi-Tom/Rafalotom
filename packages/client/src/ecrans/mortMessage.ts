/**
 * Le texte du voile de fin de couloir — pur, testable sans monter React.
 *
 * Portée volontairement étroite : la position, pas la cause. La cause
 * (« tué par un guetteur perché ») demande de faire remonter l'archétype
 * tueur depuis le moteur jusqu'au client, ce que rien ne fait aujourd'hui ;
 * c'est un geste de la partie identité (tâche 28), pas cette correction.
 */
export function messageIssue(
  issue: 'gagne' | 'perdu',
  camXPx: number,
  largeurCouloirPx: number,
): string {
  if (issue === 'gagne') return 'Couloir franchi';
  const pct = largeurCouloirPx > 0 ? Math.min(99, Math.round((100 * camXPx) / largeurCouloirPx)) : 0;
  return `Plus de vies — ${pct} % du couloir`;
}
