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
  return `Plus de vies — ${pourcentageParcouru(camXPx, largeurCouloirPx)} % du couloir`;
}

/**
 * La part du couloir parcourue, en pour cent entiers.
 *
 * Plafonnée à 99 : on ne l'appelle que sur une mort, et « 100 % du couloir »
 * suivi de « plus de vies » ferait croire à un bug plutôt qu'à un arrondi. Le
 * plafond vit **ici** et non chez l'appelant, pour que le gros chiffre de
 * l'écran de fin et la ligne qui l'explique ne puissent pas diverger d'une
 * unité.
 */
export function pourcentageParcouru(camXPx: number, largeurCouloirPx: number): number {
  if (largeurCouloirPx <= 0) return 0;
  return Math.min(99, Math.max(0, Math.round((100 * camXPx) / largeurCouloirPx)));
}
