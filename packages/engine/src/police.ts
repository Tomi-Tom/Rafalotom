/**
 * La police : quarante et un glyphes de 3×5, et **pas un fichier d'image**.
 *
 * Il n'y a aucun texte dans le dépôt aujourd'hui — la liste de dessin ne connaît
 * que le quadrilatère et le disque, et `check:poids` interdit tout `.woff`,
 * `.ttf` ou `.png`. La police est donc du code, comme le décor et comme le
 * pantin.
 *
 * Trois décisions, et elles se tiennent :
 *
 * 1. **3×5, pas 5×7.** À 320×180 mis à l'échelle ×6, une lettre de 3×5 mesure
 *    18×30 pixels réels : c'est la taille d'un texte d'arcade, et elle se lit de
 *    loin. Un 5×7 coûterait deux fois la surface pour la même information.
 * 2. **On émet des *segments*, pas des pixels.** Une rangée de trois cases
 *    contient au plus deux suites pleines (`#.#`), donc un glyphe coûte au plus
 *    dix commandes au lieu de quinze. Sur une carte qui affiche six titres, la
 *    différence est de trois cents commandes.
 * 3. **Un caractère inconnu devient une espace.** Jamais une exception, jamais un
 *    carré vide : un titre mal saisi doit abîmer l'écran, pas arrêter le jeu.
 *
 * L'avance est de 4 px à l'échelle 1, 8 px à l'échelle 2 — trois de glyphe, un
 * de chasse. Une chaîne de `n` caractères mesure donc `4n − 1` pixels : la
 * chasse du dernier ne compte pas, sinon un texte centré serait décalé d'un
 * demi-pixel vers la gauche à chaque fois.
 */

import type { ListeDessin } from './contrat.js';
import { emettreQuad } from './dessin.js';

/** Le glyphe fait trois cases de large et cinq de haut. */
export const LARGEUR_GLYPHE = 3;
export const HAUTEUR_GLYPHE = 5;

/** Trois de glyphe plus une de chasse. */
export const AVANCE = LARGEUR_GLYPHE + 1;

/**
 * L'ordre des glyphes, et la seule table de correspondance.
 *
 * `indexOf` sur une chaîne plutôt qu'un `Map` : `check:purete` refuse `new Map`
 * dans le moteur, et il a raison — l'ordre d'itération d'une table de hachage
 * n'est pas une chose sur laquelle on veut bâtir un rejeu bit-identique.
 */
export const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ :.-/';

export const NB_GLYPHES = 41;

/**
 * Les quarante et un dessins, une rangée par groupe de trois.
 *
 * Écrits en clair et convertis à l'import : une table de nombres serait
 * illisible et donc jamais corrigée. Le coût est de quarante et une
 * conversions au chargement du module, une fois.
 */
const DESSINS: readonly string[] = [
  '111/101/101/101/111', // 0
  '010/110/010/010/111', // 1
  '110/001/010/100/111', // 2
  '110/001/010/001/110', // 3
  '101/101/111/001/001', // 4
  '111/100/110/001/110', // 5
  '011/100/110/101/010', // 6
  '111/001/010/010/010', // 7
  '010/101/010/101/010', // 8
  '010/101/011/001/110', // 9
  '010/101/111/101/101', // A
  '110/101/110/101/110', // B
  '011/100/100/100/011', // C
  '110/101/101/101/110', // D
  '111/100/110/100/111', // E
  '111/100/110/100/100', // F
  '011/100/101/101/011', // G
  '101/101/111/101/101', // H
  '111/010/010/010/111', // I
  '001/001/001/101/010', // J
  '101/101/110/101/101', // K
  '100/100/100/100/111', // L
  '101/111/111/101/101', // M
  '110/101/101/101/101', // N
  '010/101/101/101/010', // O
  '110/101/110/100/100', // P
  '010/101/101/111/011', // Q
  '110/101/110/101/101', // R
  '011/100/010/001/110', // S
  '111/010/010/010/010', // T
  '101/101/101/101/011', // U
  '101/101/101/101/010', // V
  '101/101/111/111/101', // W
  '101/101/010/101/101', // X
  '101/101/010/010/010', // Y
  '111/001/010/100/111', // Z
  '000/000/000/000/000', // espace
  '000/010/000/010/000', // :
  '000/000/000/000/010', // .
  '000/000/111/000/000', // -
  '001/001/010/100/100', // /
];

/**
 * Quinze bits utiles par glyphe : `bit(rangee × 3 + colonne)`.
 *
 * Quatre-vingt-deux octets pour toute la police. C'est moins qu'une seule ligne
 * de l'en-tête d'un fichier de fonte.
 */
export const GLYPHES: Uint16Array = new Uint16Array(NB_GLYPHES);

for (let g = 0; g < NB_GLYPHES; g += 1) {
  const rangees = DESSINS[g]!.split('/');
  let bits = 0;
  for (let r = 0; r < HAUTEUR_GLYPHE; r += 1) {
    const ligne = rangees[r]!;
    for (let c = 0; c < LARGEUR_GLYPHE; c += 1) {
      if (ligne.charCodeAt(c) === 49) bits |= 1 << (r * LARGEUR_GLYPHE + c);
    }
  }
  GLYPHES[g] = bits;
}

/**
 * L'indice d'un caractère, ou celui de l'espace s'il est inconnu.
 *
 * Les minuscules sont **repliées sur les majuscules** plutôt que refusées : la
 * seule chose que la police doit garantir, c'est qu'aucune chaîne ne casse le
 * dessin.
 */
export function indiceGlyphe(code: number): number {
  // 'a'..'z' → 'A'..'Z'. Un décalage plutôt qu'un appel à `toUpperCase`, qui
  // dépend de la locale du navigateur et n'a donc rien à faire dans le moteur.
  const c = code >= 97 && code <= 122 ? code - 32 : code;
  const i = ALPHABET.indexOf(String.fromCharCode(c));
  return i < 0 ? ALPHABET.indexOf(' ') : i;
}

/** La largeur qu'occupera une chaîne de `n` caractères. */
export const largeurTexte = (n: number, echelle: number): number =>
  n <= 0 ? 0 : (n * AVANCE - 1) * echelle;

/**
 * Écrit `s` à partir du coin haut-gauche `(x, y)` et renvoie la largeur écrite.
 *
 * Pure au sens qui compte : elle ne lit que ses arguments et la table de
 * glyphes, elle n'alloue rien, et deux appels de mêmes arguments produisent les
 * mêmes commandes. Elle se teste donc sans navigateur, et le test qui compte est
 * « aucun glyphe n'émet plus de dix commandes ».
 */
export function texte(
  l: ListeDessin,
  x: number,
  y: number,
  s: string,
  couleur: number,
  echelle: 1 | 2,
): number {
  for (let k = 0; k < s.length; k += 1) {
    const bits = GLYPHES[indiceGlyphe(s.charCodeAt(k))]!;
    if (bits === 0) continue; // l'espace ne coûte pas une commande
    const gx = x + k * AVANCE * echelle;
    for (let r = 0; r < HAUTEUR_GLYPHE; r += 1) {
      const base = r * LARGEUR_GLYPHE;
      let debut = -1;
      // On va jusqu'à `LARGEUR_GLYPHE` inclus : la case fictive de droite ferme
      // la suite en cours sans qu'il faille répéter l'émission après la boucle.
      for (let c = 0; c <= LARGEUR_GLYPHE; c += 1) {
        const plein = c < LARGEUR_GLYPHE && ((bits >> (base + c)) & 1) !== 0;
        if (plein && debut < 0) debut = c;
        else if (!plein && debut >= 0) {
          emettreQuad(
            l,
            gx + debut * echelle,
            y + r * echelle,
            (c - debut) * echelle,
            echelle,
            couleur,
          );
          debut = -1;
        }
      }
    }
  }
  return largeurTexte(s.length, echelle);
}

/** Le même texte, centré sur `xCentre`. Rend son abscisse de départ. */
export function texteCentre(
  l: ListeDessin,
  xCentre: number,
  y: number,
  s: string,
  couleur: number,
  echelle: 1 | 2,
): number {
  const x = xCentre - (largeurTexte(s.length, echelle) >> 1);
  texte(l, x, y, s, couleur, echelle);
  return x;
}

/**
 * Un entier en `n` chiffres, zéros de tête compris — l'affichage d'arcade.
 *
 * Écrit à l'envers dans un tampon de module plutôt que par concaténation : la
 * carte redessine soixante fois par seconde, et une chaîne fraîche par image est
 * exactement le genre d'allocation que le reste du moteur s'interdit.
 */
const CHIFFRES = new Uint8Array(10);

export function nombre(
  l: ListeDessin,
  x: number,
  y: number,
  valeur: number,
  chiffres: number,
  couleur: number,
  echelle: 1 | 2,
): number {
  let v = valeur < 0 ? 0 : valeur;
  const n = chiffres < 1 ? 1 : chiffres > CHIFFRES.length ? CHIFFRES.length : chiffres;
  for (let i = n - 1; i >= 0; i -= 1) {
    CHIFFRES[i] = v % 10;
    v = (v / 10) | 0;
  }
  for (let i = 0; i < n; i += 1) {
    const bits = GLYPHES[CHIFFRES[i]!]!;
    const gx = x + i * AVANCE * echelle;
    for (let r = 0; r < HAUTEUR_GLYPHE; r += 1) {
      const base = r * LARGEUR_GLYPHE;
      let debut = -1;
      for (let c = 0; c <= LARGEUR_GLYPHE; c += 1) {
        const plein = c < LARGEUR_GLYPHE && ((bits >> (base + c)) & 1) !== 0;
        if (plein && debut < 0) debut = c;
        else if (!plein && debut >= 0) {
          emettreQuad(
            l,
            gx + debut * echelle, y + r * echelle,
            (c - debut) * echelle, echelle, couleur,
          );
          debut = -1;
        }
      }
    }
  }
  return largeurTexte(n, echelle);
}
