/**
 * La machine à écrans : **carte → jeu → carte**, et rien d'autre.
 *
 * Elle vit dans le client et pas dans le moteur, pour une raison unique et
 * suffisante : elle touche au chargement de fichiers et à `localStorage`, deux
 * choses que `check:purete` interdit au moteur — à juste titre, puisqu'elles le
 * rendraient intestable sans navigateur. Les deux écrans, eux, sont dessinés par
 * le moteur, en fonctions pures qui remplissent la même `ListeDessin`.
 *
 * **Pas d'écran-titre propre au jeu.** Le hub en est un, et il est déjà écrit.
 * La carte est l'entrée : un clic de moins avant de jouer.
 *
 * ─── LE CHARGEMENT EST DIFFÉRÉ, ET C'EST LE POINT ───────────────────────────
 *
 * `check:poids` ne compte que la fermeture des imports **statiques**. Le
 * catalogue (six fiches, quelques centaines d'octets) y entre ; les partitions,
 * quatre kilo-octets chacune, n'y entrent pas. Un joueur qui regarde la carte
 * n'a téléchargé aucun niveau ; celui qui en joue trois n'en a téléchargé que
 * trois.
 *
 * La table est **écrite en clair** plutôt que construite par un gabarit
 * `import(\`./niveaux/\${id}.json\`)` : Vite ne sait pas suivre un chemin
 * calculé, il embarquerait alors *tout* le dossier dans un seul morceau, et le
 * bénéfice du chargement différé disparaîtrait sans que rien ne casse.
 */

import type { FicheCarte, Partition, VueCarte } from '../../engine/src';
import { CATALOGUE_NIVEAUX, ETAT_NIVEAU, validerPartition } from '../../engine/src';
import { codeDe, etatsDesNiveaux, sauvegardeDisponible, type Progression } from './progression';

/** Une entrée par partition existante. Le catalogue dit lesquelles. */
const CHARGEURS: Record<string, () => Promise<{ default: unknown }>> = {
  couloir: () => import('../../engine/src/niveaux/couloir.json'),
  'couloir-02': () => import('../../engine/src/niveaux/couloir-02.json'),
  'couloir-03': () => import('../../engine/src/niveaux/couloir-03.json'),
};

/**
 * Charge la partition d'un ordre, ou rend `null`.
 *
 * `null` couvre les trois cas où l'on ne doit surtout pas démarrer : l'ordre
 * n'existe pas, le niveau est annoncé mais pas écrit, et le fichier n'a pas pu
 * être récupéré (un déploiement à moitié propagé, un réseau qui tombe). Dans les
 * trois, on reste sur la carte — un écran noir serait pire que de ne pas partir.
 */
export async function chargerNiveau(ordre: number): Promise<Partition | null> {
  const fiche = CATALOGUE_NIVEAUX[ordre - 1];
  if (fiche === undefined || !fiche.jouable) return null;
  const chargeur = CHARGEURS[fiche.id];
  if (chargeur === undefined) return null;
  try {
    const module = await chargeur();
    // `resolveJsonModule` élargit `"+40"` en `string` et perd les unions
    // littérales : l'assertion est inévitable. Elle est sans danger parce que
    // `validerPartition` relit le même objet champ par champ, juste après.
    const p = module.default as unknown as Partition;
    for (const e of validerPartition(p, p.decor)) {
      console.error(`${fiche.id} — ${e.regle} (mesure ${e.mesure}) : ${e.message}`);
    }
    return p;
  } catch (erreur) {
    console.error(`${fiche.id} — chargement impossible`, erreur);
    return null;
  }
}

/**
 * La `VueCarte` que le moteur attend, fabriquée à partir de la sauvegarde.
 *
 * C'est **le seul endroit** où la progression et le moteur se rencontrent, et
 * c'est une frontière en un sens : un objet nu descend, rien ne remonte.
 */
export function construireVue(p: Progression): VueCarte {
  const etats = etatsDesNiveaux(p);
  const niveaux: FicheCarte[] = CATALOGUE_NIVEAUX.map((f, i) => ({
    titre: f.titre,
    etat: etats[i] ?? ETAT_NIVEAU.A_VENIR,
  }));
  return { niveaux, ligneBasse: ligneBasse(p) };
}

/**
 * La ligne du bas : le code de reprise, ou l'aveu que rien n'est sauvegardé.
 *
 * Elle ne bloque jamais l'écran. En navigation privée, on affiche l'avertissement
 * et le jeu se joue quand même — le code reste calculable en mémoire, et une
 * carte qui refuserait de s'ouvrir sur un avertissement serait un jeu qui refuse
 * de démarrer.
 */
function ligneBasse(p: Progression): string {
  if (!sauvegardeDisponible()) return 'PROGRESSION NON SAUVEGARDEE';
  return `CODE DE REPRISE ${codeDe(p)}`;
}
