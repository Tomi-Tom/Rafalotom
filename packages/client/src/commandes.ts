/**
 * Les touches, et leur mémoire.
 *
 * Ce fichier ne lit aucun événement et ne compose aucun mot : il ne fait que
 * décrire **quelle touche vaut quelle action**, valider ce qu'on lui propose et
 * le retenir d'une visite à l'autre. `clavier.ts` lui demande une table et
 * continue exactement comme avant — le mot de seize bits, les fronts montants et
 * les bits collants ne le voient pas passer. C'est délibéré : la composition du
 * mot est la pièce la plus fragile du client, et une reconfiguration de touches
 * n'est pas une raison de la rouvrir.
 *
 * `event.code`, toujours : c'est la **position physique** de la touche, donc un
 * réglage fait sur un clavier français vaut sur un clavier américain. En
 * contrepartie, le code ne dit pas ce qui est imprimé sur la touche — d'où
 * `nommerTouche`, et la carte de disposition qu'on lui donne quand le navigateur
 * sait la fournir.
 */

import { BIT } from '../../engine/src/contrat';
import { IDENTIFIANT } from '../../engine/src/nom';

/** Les huit actions, dans l'ordre où l'écran des touches les présente. */
export const ACTIONS = [
  'gauche',
  'droite',
  'haut',
  'bas',
  'tir',
  'saut',
  'grenade',
  'verrou',
] as const;

export type Action = (typeof ACTIONS)[number];

/** L'action vers son bit du contrat. Une seule traduction, ici et nulle part ailleurs. */
export const BIT_DE: Readonly<Record<Action, number>> = {
  gauche: BIT.gauche,
  droite: BIT.droite,
  haut: BIT.haut,
  bas: BIT.bas,
  tir: BIT.tir,
  saut: BIT.saut,
  grenade: BIT.grenade,
  verrou: BIT.verrou,
};

export const LIBELLE: Readonly<Record<Action, string>> = {
  gauche: 'Gauche',
  droite: 'Droite',
  haut: 'Haut',
  bas: 'Bas',
  tir: 'Tirer',
  saut: 'Sauter',
  grenade: 'Grenade',
  verrou: 'Verrou de direction',
};

/**
 * Deux touches par action, et aucune en commun.
 *
 * C'est le schéma d'origine — les flèches avec X/C/V à gauche, le losange WASD
 * avec J/K/L à droite — et il est conservé parce qu'il est ce qui permet à un
 * droitier et à un gaucher de jouer sans rien régler. Les deux emplacements sont
 * de rang égal : ni « principal » ni « secondaire », juste deux façons d'écrire
 * le même bit.
 */
export type Attribution = Readonly<Record<Action, readonly [string, string]>>;

/** Le rang d'une touche dans l'action : 0 pour la première, 1 pour la seconde. */
export type Emplacement = 0 | 1;

export const DEFAUT: Attribution = {
  gauche: ['ArrowLeft', 'KeyA'],
  droite: ['ArrowRight', 'KeyD'],
  haut: ['ArrowUp', 'KeyW'],
  bas: ['ArrowDown', 'KeyS'],
  tir: ['KeyX', 'KeyJ'],
  saut: ['KeyC', 'KeyK'],
  grenade: ['KeyV', 'KeyL'],
  verrou: ['ShiftLeft', 'ShiftRight'],
};

// ─── La table que `clavier.ts` consomme ─────────────────────────────────────

/**
 * `event.code` → numéro de bit. C'est tout ce que le clavier a besoin de savoir.
 *
 * Une table dressée d'avance plutôt qu'une recherche par action à chaque appui :
 * un `keydown` arrive au rythme du joueur, pas de la boucle, mais le coût d'une
 * table de seize entrées est nul et la lecture reste un accès direct.
 */
export function tableDeTouches(a: Attribution): Record<string, number> {
  const table: Record<string, number> = {};
  for (const action of ACTIONS) {
    for (const code of a[action]) {
      // Une attribution valide n'a pas de doublon ; si l'on en recevait un
      // malgré tout, la première écriture gagne — jamais un bit silencieusement
      // volé à une autre action.
      if (code !== '' && !(code in table)) table[code] = BIT_DE[action];
    }
  }
  return table;
}

// ─── Les conflits ───────────────────────────────────────────────────────────

export interface Conflit {
  readonly action: Action;
  readonly emplacement: Emplacement;
}

/**
 * Cherche qui détient déjà `code`, en ignorant l'emplacement qu'on est en train
 * de régler.
 *
 * **Une touche déjà prise est signalée, pas volée.** Voler serait le pire des
 * deux comportements : le joueur obtient ce qu'il demande, perd autre chose sans
 * le voir, et découvre trois minutes plus tard qu'il ne peut plus sauter.
 * L'autre emplacement de la *même* action compte comme un conflit : le laisser
 * passer produirait une touche morte en double, ce qui est un réglage cassé
 * qu'on n'a pas demandé.
 */
export function chercherConflit(
  a: Attribution,
  code: string,
  cible: Action,
  emplacement: Emplacement,
): Conflit | null {
  for (const action of ACTIONS) {
    for (let i = 0; i < 2; i += 1) {
      if (action === cible && i === emplacement) continue;
      if (a[action][i] === code) return { action, emplacement: i as Emplacement };
    }
  }
  return null;
}

/** Pose `code` sur un emplacement, sans rien vérifier. Le contrôle est à l'appelant. */
export function attribuer(
  a: Attribution,
  cible: Action,
  emplacement: Emplacement,
  code: string,
): Attribution {
  const paire: [string, string] = [a[cible][0], a[cible][1]];
  paire[emplacement] = code;
  return { ...a, [cible]: paire };
}

/**
 * Les touches qu'on refuse d'attribuer, et la raison à afficher.
 *
 * `Escape` est la seule qui compte vraiment : c'est la porte du menu, et
 * l'attribuer au tir enfermerait le joueur dehors. Les autres sont des touches
 * que le système intercepte avant nous — les proposer serait promettre quelque
 * chose qu'on ne peut pas tenir.
 */
export function refuser(code: string): string | null {
  if (code === 'Escape') return 'Échap ouvre et ferme le menu : elle ne s’attribue pas.';
  if (/^F\d+$/.test(code)) return 'Les touches de fonction sont au navigateur.';
  if (code === 'MetaLeft' || code === 'MetaRight' || code === 'OSLeft' || code === 'OSRight') {
    return 'Cette touche appartient au système.';
  }
  if (code === '') return 'Touche non reconnue.';
  return null;
}

// ─── La validation ──────────────────────────────────────────────────────────

/**
 * Relit une attribution venue de l'extérieur — c'est-à-dire du stockage, donc
 * d'un format qu'on a pu changer entre deux versions, ou qu'un curieux a pu
 * éditer à la main.
 *
 * Tout ou rien : une attribution à moitié valide, complétée par les valeurs par
 * défaut, donnerait un réglage que personne n'a choisi et qui ne se répare qu'en
 * vidant le stockage à l'aveugle. Mieux vaut repartir des touches d'usine, que
 * le joueur reconnaîtra.
 */
export function valider(inconnu: unknown): Attribution | null {
  if (typeof inconnu !== 'object' || inconnu === null) return null;
  const brut = inconnu as Record<string, unknown>;
  const vus = new Set<string>();
  const sortie: Record<string, [string, string]> = {};

  for (const action of ACTIONS) {
    const paire = brut[action];
    if (!Array.isArray(paire) || paire.length !== 2) return null;
    const [a, b] = paire as unknown[];
    if (typeof a !== 'string' || typeof b !== 'string') return null;
    if (a === '' || b === '') return null;
    if (vus.has(a) || vus.has(b) || a === b) return null;
    if (refuser(a) !== null || refuser(b) !== null) return null;
    vus.add(a);
    vus.add(b);
    sortie[action] = [a, b];
  }
  return sortie as unknown as Attribution;
}

// ─── Le stockage ────────────────────────────────────────────────────────────

/**
 * La clef se **dérive** du nom de travail plutôt que d'être recopiée : c'est la
 * même règle que le pont de mesure, et pour la même raison — c'est toujours la
 * deuxième écriture qu'on oublie de changer le jour où le nom change.
 */
export const CLEF_TOUCHES = `${IDENTIFIANT}.touches`;

/**
 * Tout accès au stockage passe par un `try`.
 *
 * Ce n'est pas de la superstition : Safari en navigation privée **lève** sur
 * `setItem`, et certains navigateurs lèvent même à la simple lecture de
 * `localStorage` dans une iframe cloisonnée. Un jeu qui refuse de démarrer parce
 * qu'un réglage de confort n'a pas pu s'écrire serait un très mauvais échange.
 */
export function lireAttribution(): Attribution {
  try {
    const brut = globalThis.localStorage?.getItem(CLEF_TOUCHES);
    if (brut === null || brut === undefined) return DEFAUT;
    return valider(JSON.parse(brut)) ?? DEFAUT;
  } catch {
    return DEFAUT;
  }
}

export function ecrireAttribution(a: Attribution): void {
  try {
    globalThis.localStorage?.setItem(CLEF_TOUCHES, JSON.stringify(a));
  } catch {
    /* tant pis : le réglage vaudra pour la session */
  }
}

export function oublierAttribution(): void {
  try {
    globalThis.localStorage?.removeItem(CLEF_TOUCHES);
  } catch {
    /* rien à faire, et rien à dire au joueur */
  }
}

// ─── Le nom imprimé sur la touche ───────────────────────────────────────────

/**
 * Les codes dont le nom ne se devine pas — et ceux dont il se devine **mal**.
 *
 * `KeyA` s'affiche « A » sur un clavier américain et « Q » sur un français : le
 * code est une position, pas une lettre. La carte de disposition ci-dessous
 * corrige ça quand le navigateur la fournit ; cette table-ci est le repli, et
 * elle ne contient donc que ce qui est vrai partout.
 */
const NOMS: Readonly<Record<string, string>> = {
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ShiftLeft: 'Maj gauche',
  ShiftRight: 'Maj droite',
  ControlLeft: 'Ctrl gauche',
  ControlRight: 'Ctrl droite',
  AltLeft: 'Alt gauche',
  AltRight: 'Alt droite',
  Space: 'Espace',
  Enter: 'Entrée',
  Backspace: 'Retour',
  Tab: 'Tab',
  CapsLock: 'Verr. maj',
  ContextMenu: 'Menu',
  Insert: 'Inser',
  Delete: 'Suppr',
  Home: 'Origine',
  End: 'Fin',
  PageUp: 'Page ↑',
  PageDown: 'Page ↓',
};

/**
 * Le nom lisible d'un `event.code`.
 *
 * @param dispo la carte rendue par `chargerDisposition`, ou `null`. Elle a
 *   priorité sur tout le reste : elle vient du système, elle sait ce qui est
 *   gravé sur la touche.
 */
export function nommerTouche(code: string, dispo?: ReadonlyMap<string, string> | null): string {
  const grave = dispo?.get(code);
  if (grave !== undefined && grave !== '') return grave.toUpperCase();
  const connu = NOMS[code];
  if (connu !== undefined) return connu;
  const lettre = /^Key([A-Z])$/.exec(code);
  if (lettre) return lettre[1]!;
  const chiffre = /^Digit(\d)$/.exec(code);
  if (chiffre) return chiffre[1]!;
  const pave = /^Numpad(.+)$/.exec(code);
  if (pave) return `Pavé ${pave[1]}`;
  return code;
}

interface ClavierNavigateur {
  keyboard?: { getLayoutMap?: () => Promise<ReadonlyMap<string, string>> };
}

/**
 * La carte « position physique → caractère imprimé », quand le navigateur
 * l'expose (`navigator.keyboard`, Chrome et Edge à ce jour).
 *
 * Elle n'est pas indispensable : sans elle, on affiche le nom de repli et le
 * joueur reconnaît quand même sa touche parce qu'il vient de l'enfoncer.
 * Ailleurs — Firefox, Safari — la promesse rend `null` et rien ne casse.
 */
export async function chargerDisposition(): Promise<ReadonlyMap<string, string> | null> {
  try {
    const nav = navigator as unknown as ClavierNavigateur;
    const map = await nav.keyboard?.getLayoutMap?.();
    return map ?? null;
  } catch {
    return null;
  }
}
