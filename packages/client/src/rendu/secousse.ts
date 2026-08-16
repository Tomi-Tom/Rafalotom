/**
 * Le tremblement d'écran.
 *
 * Trois propriétés, dans l'ordre d'importance :
 *
 * 1. **Il vit hors de la simulation.** Deux machines qui rejouent la même partie
 *    doivent produire le même état, pas forcément le même ressenti. Un compteur
 *    de secousse dans l'empreinte rendrait tout rejeu dépendant de la fenêtre du
 *    navigateur, et la somme de contrôle ne prouverait plus rien.
 * 2. **Il s'applique après l'arrondi.** La liste de dessin arrive en pixels
 *    d'écran entiers ; on ajoute un entier à un entier. Secouer avant
 *    l'arrondi ferait glisser les objets les uns par rapport aux autres.
 * 3. **Il est pur.** `(traumatisme, noImage) → (dx, dy)`, générateur local, rien
 *    d'importé de `engine` — en particulier pas son générateur à graine, dont la
 *    consommation décalerait toute la suite pseudo-aléatoire des règles.
 */

/** 4 px sur 320, soit 1,25 % de la largeur : visible, sous le seuil de nausée. */
export const AMPLITUDE_MAX = 4;

/** 255² — le dénominateur de la loi quadratique, écrit une fois. */
const TRAUMA_CARRE_MAX = 65025;

/**
 * Écrit le décalage entier dans `sortie` : `sortie[0] = dx`, `sortie[1] = dy`.
 *
 * Le tableau est fourni par l'appelant, donc zéro allocation par image — un
 * `{dx, dy}` ici, c'est trois mille six cents objets par minute pour deux
 * entiers.
 *
 * L'amplitude est **quadratique** en le traumatisme : une petite dose ne doit
 * presque rien faire, sinon chaque tir de pistolet donne l'impression d'un
 * séisme et le joueur cesse de distinguer les intensités.
 */
export function secousse(traumatisme: number, noImage: number, sortie: Int32Array): void {
  const amplitude = Math.floor((AMPLITUDE_MAX * traumatisme * traumatisme) / TRAUMA_CARRE_MAX);
  if (amplitude <= 0) {
    sortie[0] = 0;
    sortie[1] = 0;
    return;
  }

  // xorshift32 amorcé par le numéro d'image : la fonction reste pure, donc
  // testable, et un rejeu retrouve le même tremblement sans que la simulation
  // en dépende. Le nombre d'or en 32 bits disperse les graines consécutives —
  // sans lui, deux images voisines donneraient deux secousses voisines, et le
  // tremblement ressemblerait à une dérive.
  let etat = (noImage * 0x9e3779b1) | 0;
  if (etat === 0) etat = 1; // xorshift est absorbé par zéro

  const plage = 2 * amplitude + 1;

  etat ^= etat << 13;
  etat ^= etat >>> 17;
  etat ^= etat << 5;
  // `>>> 0` avant le modulo : `%` sur un entier signé rend un résultat négatif,
  // ce qui donnerait une plage [−2a, a] au lieu de [−a, a] — un tremblement
  // biaisé vers le haut et vers la gauche, et un décentrage visible à l'œil.
  sortie[0] = ((etat >>> 0) % plage) - amplitude;

  etat ^= etat << 13;
  etat ^= etat >>> 17;
  etat ^= etat << 5;
  sortie[1] = ((etat >>> 0) % plage) - amplitude;
}
