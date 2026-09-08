/**
 * Le code de reprise : six caractères, et **rien d'autre à retenir**.
 *
 * La sauvegarde disparaîtra. Navigation privée, cache nettoyé, autre machine,
 * autre navigateur : un jeu sans compte doit être conçu **pour** cette perte,
 * pas contre elle. Le code est ce qu'on recopie sur un bout de papier, et c'est
 * la seule chose qu'on ait à recopier.
 *
 * ```
 * 6 niveaux × 3 bits de rang (0..5)  = 18 bits
 * difficulte (0..3)                  =  2 bits
 * version du code                    =  2 bits
 * somme de controle (FNV-1a tronque) =  8 bits
 *                                      30 bits = 6 caracteres en base 32
 * ```
 *
 * **Les scores n'y sont pas, et il faut le dire à l'écran.** Six scores de dix-
 * sept bits feraient vingt et un caractères, illisibles et inrecopiables. Le code
 * restaure **l'accès**, pas la vanité. Ce qui est perdu est perdu, et ça
 * n'empêche personne de jouer.
 *
 * L'alphabet est celui de Crockford — ni `I`, ni `L`, ni `O`, ni `U`. Les trois
 * premiers sont les caractères qu'on recopie de travers ; le quatrième est écarté
 * pour qu'aucun code ne forme un mot désagréable par accident. Au décodage, `I`
 * et `L` se replient sur `1`, `O` sur `0` : celui qui a mal lu son papier
 * n'obtient pas un refus, il obtient le bon code.
 *
 * Un code faux est **rejeté**, jamais accepté à moitié. Une somme de contrôle de
 * huit bits laisse passer une erreur sur deux cent cinquante-six ; c'est le prix
 * du sixième caractère, et il est juste.
 */

import { NB_NIVEAUX } from '@rafalotom/engine';

/** Trente-deux symboles, sans `I`, `L`, `O` ni `U`. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const LONGUEUR_CODE = 6;

/** Cinq bits par caractère : `6 × 5 = 30`. */
const BITS_PAR_CARACTERE = 5;

/** Trois bits par rang : 0 (jamais fini) à 5 (rang S). */
const BITS_PAR_RANG = 3;
const RANG_MAX = 7;

const BITS_RANGS = NB_NIVEAUX * BITS_PAR_RANG;
const BITS_DIFFICULTE = 2;
const BITS_VERSION = 2;

/** La charge utile, avant somme de contrôle : 22 bits. */
const BITS_CHARGE = BITS_RANGS + BITS_DIFFICULTE + BITS_VERSION;

/** Le numéro de format. Il change le jour où la disposition des bits change. */
export const VERSION_CODE = 0;

export interface EtatCode {
  /** Un rang par niveau, dans l'ordre de la carte. 0 = jamais terminé. */
  readonly rangs: readonly number[];
  /** L'index de difficulté ramené sur deux bits. */
  readonly difficulte: number;
}

/**
 * FNV-1a sur les trois octets de la charge, tronqué à huit bits.
 *
 * Le choix de FNV-1a plutôt qu'une somme simple tient à une seule propriété :
 * **deux caractères permutés changent la somme**. Une addition ne le ferait pas,
 * et intervertir deux caractères est exactement l'erreur qu'on commet en
 * recopiant.
 */
function somme(charge: number): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < 3; i += 1) {
    h ^= (charge >>> (i * 8)) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ((h >>> 24) ^ (h >>> 16) ^ (h >>> 8) ^ h) & 0xff;
}

/** L'état → six caractères. Toujours six, quelle que soit l'entrée. */
export function encoderCode(etat: EtatCode): string {
  let charge = 0;
  for (let i = 0; i < NB_NIVEAUX; i += 1) {
    const r = etat.rangs[i] ?? 0;
    const borne = r < 0 ? 0 : r > RANG_MAX ? RANG_MAX : r;
    charge |= borne << (i * BITS_PAR_RANG);
  }
  charge |= (etat.difficulte & 3) << BITS_RANGS;
  charge |= (VERSION_CODE & 3) << (BITS_RANGS + BITS_DIFFICULTE);

  // `charge` tient sur 22 bits, la somme sur 8 : le total reste sous 2³⁰, donc
  // les décalages restent dans le domaine sûr des entiers signés de JavaScript.
  const valeur = charge + somme(charge) * 2 ** BITS_CHARGE;

  let out = '';
  for (let i = LONGUEUR_CODE - 1; i >= 0; i -= 1) {
    const cinq = Math.floor(valeur / 2 ** (i * BITS_PAR_CARACTERE)) % 32;
    out += ALPHABET[cinq];
  }
  return out;
}

/**
 * Six caractères → l'état, ou `null` si le code ne tient pas debout.
 *
 * `null` et pas une exception : un code mal recopié est une chose normale, pas
 * une erreur de programme, et l'écran doit pouvoir dire « code refuse » sans que
 * personne n'ait posé de `try`.
 */
export function decoderCode(saisi: string): EtatCode | null {
  const propre = saisi.trim().toUpperCase().replace(/[\s-]/g, '');
  if (propre.length !== LONGUEUR_CODE) return null;

  let valeur = 0;
  for (let i = 0; i < LONGUEUR_CODE; i += 1) {
    const c = propre[i]!;
    // La tolérance de Crockford : on rend au lecteur ce qu'il a voulu écrire.
    const normalise = c === 'I' || c === 'L' ? '1' : c === 'O' ? '0' : c;
    const k = ALPHABET.indexOf(normalise);
    if (k < 0) return null;
    valeur = valeur * 32 + k;
  }

  const charge = valeur % 2 ** BITS_CHARGE;
  const attendue = Math.floor(valeur / 2 ** BITS_CHARGE);
  if (attendue !== somme(charge)) return null;

  const version = (charge >>> (BITS_RANGS + BITS_DIFFICULTE)) & 3;
  if (version !== VERSION_CODE) return null;

  const rangs: number[] = [];
  for (let i = 0; i < NB_NIVEAUX; i += 1) {
    rangs.push((charge >>> (i * BITS_PAR_RANG)) & RANG_MAX);
  }
  return { rangs, difficulte: (charge >>> BITS_RANGS) & 3 };
}
