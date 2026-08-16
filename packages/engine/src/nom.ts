/**
 * Le nom de travail, et son unique domicile.
 *
 * Il est provisoire, inventé, et il changera probablement. L'isoler ici est ce
 * qui rend ce changement gratuit : une ligne à toucher au lieu de quarante, et
 * un historique qui ne garde pas l'ancien nom dans chaque fichier. Le coût de la
 * règle est nul aujourd'hui ; son bénéfice est un après-midi épargné le jour où
 * le nom change. `npm run check:nom` échoue si le nom réapparaît ailleurs.
 *
 * Ce fichier n'a **aucun import** et n'en aura jamais : il doit pouvoir être lu
 * par le moteur comme par le client sans traîner de dépendance derrière lui.
 */

export const NOM_DU_JEU = 'Rafalotom';

/**
 * La forme utilisée comme identifiant : clef de global, étiquette de texture,
 * préfixe de stockage. Dérivée du nom plutôt que recopiée, sinon l'isolement ne
 * tiendrait qu'à moitié — c'est toujours la deuxième écriture qu'on oublie.
 */
export const IDENTIFIANT = NOM_DU_JEU.toLowerCase();
