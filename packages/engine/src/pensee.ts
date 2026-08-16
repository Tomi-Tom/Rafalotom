/**
 * La cadence de réflexion : dix décisions par seconde, jamais soixante.
 *
 * Un ennemi de ce jeu n'a rien à décider soixante fois par seconde. Ce qu'il
 * décide — vers qui se tourner, s'il engage, dans quel sens il marche — se
 * décide à **10 Hz**, une image sur six, et le reste du temps il exécute. Le
 * gain n'est pas seulement du calcul : une décision prise à 60 Hz produit un
 * ennemi qui vibre entre deux choix à la frontière d'un seuil, et le joueur lit
 * ce tremblement comme un bug avant de le lire comme une intention.
 *
 * **Le déphasage est dérivé de l'identifiant, et rien d'autre.** `5` est premier
 * avec `6`, donc `id → (5·id + 3) mod 6` est une bijection sur chaque bloc de
 * six identifiants : quatre ennemis nés de la même vague, qui occupent des
 * emplacements consécutifs du bassin, tombent forcément sur quatre images
 * distinctes. Trois conséquences, et les trois comptent :
 *
 * 1. **Aucun pic.** Le coût des pensées est réparti sur six images au lieu de
 *    s'accumuler sur celle où la vague est née.
 * 2. **Aucun troupeau.** Sans déphasage, huit fantassins se retourneraient sur
 *    la même image, du même pied : le joueur verrait une chorégraphie, pas des
 *    adversaires.
 * 3. **Rien à sérialiser.** Le déphasage ne vit dans aucun champ : il se
 *    recalcule. Un instantané puis une restauration ne peuvent donc pas le
 *    perdre — c'est le mode de panne classique d'un compteur par entité, et il
 *    est ici structurellement impossible.
 *
 * **Ce fichier ne connaît ni le monde, ni les ennemis.** Deux fonctions pures
 * sur des entiers : c'est ce qui permet de le tester avant qu'un seul ennemi
 * existe, et de le relire en dix secondes.
 */

/**
 * Six images, soit 10 Hz. C'est la période du `Think()` du clone de référence,
 * et elle tient parce que le télégraphe le plus court fait vingt images : une
 * décision peut arriver avec cinq images de retard sans jamais amputer le signal
 * donné au joueur.
 */
export const PERIODE_PENSEE = 6;

/**
 * Le retard maximal qu'une cadence à 10 Hz peut ajouter à une décision.
 *
 * Il est cité tel quel dans les tests de télégraphe : la pensée ne peut
 * qu'**allonger** l'attente avant qu'un télégraphe commence, jamais le
 * raccourcir, puisque le minuteur du télégraphe, lui, tourne à 60 Hz.
 */
export const LATENCE_PENSEE_MAX = PERIODE_PENSEE - 1;

/**
 * L'image, dans la période, où cet identifiant pense.
 *
 * `id` est l'**indice d'emplacement** dans le bassin, pas l'identifiant complet
 * avec sa génération : c'est l'indice qui est consécutif à l'intérieur d'une
 * vague, donc c'est lui qui doit être étalé. Faire entrer la génération ferait
 * dépendre la phase de l'histoire d'allocation, ce qui est exactement le genre
 * de dépendance qu'on passe le reste du moteur à supprimer.
 */
export function dephasage(id: number): number {
  return (id * 5 + 3) % PERIODE_PENSEE;
}

/** Vrai une image sur six, et jamais sur la même que le voisin d'emplacement. */
export function doitPenser(id: number, numeroImage: number): boolean {
  return (numeroImage + dephasage(id)) % PERIODE_PENSEE === 0;
}
