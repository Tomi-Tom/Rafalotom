/**
 * La somme de contrôle de l'état simulé : FNV-1a sur 32 bits.
 *
 * C'est l'outil qui répond à la seule question qui compte pour un moteur
 * déterministe : « ces deux parties sont-elles exactement la même ? ». Elle ne
 * sert jamais dans la boucle de jeu, seulement dans les tests et dans le rejeu.
 *
 * FNV-1a plutôt qu'un CRC : quarante caractères, aucune table à initialiser,
 * et un pouvoir de détection largement suffisant pour repérer un mot qui a
 * dérivé. On ne cherche pas une résistance cryptographique, on cherche à ce
 * qu'un pas de simulation divergent se voie.
 *
 * Les octets sont pris du moins au plus significatif, **indépendamment de
 * l'ordre de la machine**. Passer par une vue `Uint8Array` serait plus court
 * mais rendrait l'empreinte petit-boutienne sur une machine et grand-boutienne
 * sur l'autre — une somme de contrôle qui change avec le processeur ne contrôle
 * plus rien. C'est aussi ce qui évite l'allocation de la vue.
 */

/**
 * Hache le tampon en une passe, sans rien allouer.
 *
 * @param mots le tampon, ou une sous-vue de celui-ci : seule la fenêtre donnée
 *   est lue, jamais le tampon sous-jacent en entier
 * @returns un entier non signé sur 32 bits
 */
export function empreinte(mots: Int32Array): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < mots.length; i++) {
    const m = mots[i]!;
    h = Math.imul(h ^ (m & 0xff), 0x01000193);
    h = Math.imul(h ^ ((m >>> 8) & 0xff), 0x01000193);
    h = Math.imul(h ^ ((m >>> 16) & 0xff), 0x01000193);
    h = Math.imul(h ^ (m >>> 24), 0x01000193);
  }
  return h >>> 0;
}
