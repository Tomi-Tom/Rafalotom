/**
 * Où vit la progression : `localStorage`, une clé, et **un garde-fou**.
 *
 * Le garde-fou n'est pas de la prudence de principe. Safari en navigation privée
 * **lève à l'écriture**, pas à la lecture : un `localStorage.setItem` suffit à
 * faire remonter une exception au milieu d'une fin de niveau, et le joueur perd
 * l'écran plutôt que la sauvegarde. Tout ce fichier tient à cette phrase :
 * **la lecture n'explose jamais, l'écriture échoue en silence, et la partie
 * continue.**
 *
 * ─── CE QUE LA SAUVEGARDE NE CONTIENT PAS ───────────────────────────────────
 *
 * Aucun pseudo, aucun identifiant, aucune date, aucun rejeu. Trois raisons : rien
 * de tout cela ne sert hors ligne, la clé reste lisible à l'œil dans les outils
 * de développement, et une sauvegarde sans donnée personnelle n'a besoin
 * d'aucune bannière.
 *
 * ─── QUAND ELLE DISPARAÎT ───────────────────────────────────────────────────
 *
 * Elle disparaîtra. Les trois premiers couloirs sont donc **ouverts d'emblée** :
 * une sauvegarde perdue coûte au pire trois couloirs à refaire, pas quarante
 * minutes. Le reste se rattrape avec le code de six caractères (`code.ts`).
 */

import {
  CATALOGUE_NIVEAUX,
  ETAT_NIVEAU,
  NB_NIVEAUX,
  NIVEAUX_OUVERTS_DEMBLEE,
} from '../../engine/src';
import { IDENTIFIANT } from '../../engine/src/nom';
import { decoderCode, encoderCode } from './code';

/**
 * Préfixe unique, numéro de schéma dans le nom.
 *
 * Le numéro est **dans la clé** et pas seulement dans le contenu : le jour où le
 * format change, l'ancienne sauvegarde reste lisible pour une migration, au lieu
 * d'être écrasée par la première écriture du nouveau format.
 */
export const CLEF = `${IDENTIFIANT}.progression.v1`;

/** `[meilleurScore, meilleurTemps, rang, drapeaux]`. */
export type Entree = [number, number, number, number];

export interface Progression {
  readonly v: number;
  /** L'index de difficulté choisi. Le prototype n'en expose qu'un. */
  d: number;
  /** Clé `"<difficulte>:<ordre>"` → entrée. */
  readonly n: Record<string, Entree>;
}

const VERSION = 1;

/** `1` = terminé (rang D). Le score et les rangs supérieurs ne sont pas de ce domaine. */
export const RANG_TERMINE = 1;

/** Bit 0 : terminé. Les bits 1 et 2 sont réservés à « sans mort » et « sans continuer ». */
export const DRAPEAU_TERMINE = 1;

export const cle = (difficulte: number, ordre: number): string => `${difficulte}:${ordre}`;

const neuve = (difficulte: number): Progression => ({ v: VERSION, d: difficulte, n: {} });

/**
 * Le stockage, ou `null` s'il n'y en a pas.
 *
 * On **écrit une sonde** au lieu de tester l'existence de l'objet : dans un
 * Safari privé, `window.localStorage` existe, répond à `getItem`, et ne lève
 * qu'au premier `setItem`. Tester la présence de l'objet aurait donc donné la
 * bonne réponse dans le seul navigateur où la question se pose.
 */
function stockage(): Storage | null {
  try {
    const s = window.localStorage;
    const sonde = `${CLEF}.sonde`;
    s.setItem(sonde, '1');
    s.removeItem(sonde);
    return s;
  } catch {
    return null;
  }
}

let disponible: boolean | null = null;

/** Vrai si une écriture a des chances d'aboutir. Évalué une fois. */
export function sauvegardeDisponible(): boolean {
  if (disponible === null) disponible = stockage() !== null;
  return disponible;
}

const entiere = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Lit la progression, et **rend toujours un objet valide**.
 *
 * Sauvegarde absente, tronquée à mi-JSON, écrite par une version future, remplie
 * de chaînes là où on attend des nombres : tous ces cas rendent une progression
 * neuve. Aucun ne lève, aucun n'efface la sauvegarde existante — on la laisse en
 * place, parce qu'une version antérieure du jeu pourrait encore la lire.
 */
export function lireProgression(difficulteParDefaut: number): Progression {
  const vide = neuve(difficulteParDefaut);
  let texte: string | null = null;
  try {
    texte = window.localStorage.getItem(CLEF);
  } catch {
    return vide;
  }
  if (texte === null) return vide;

  let objet: unknown;
  try {
    objet = JSON.parse(texte);
  } catch {
    return vide;
  }
  if (typeof objet !== 'object' || objet === null) return vide;

  const o = objet as Record<string, unknown>;
  if (o['v'] !== VERSION) return vide;

  const p = neuve(entiere(o['d']) ? o['d'] : difficulteParDefaut);
  const n = o['n'];
  if (typeof n !== 'object' || n === null) return p;
  for (const [k, v] of Object.entries(n as Record<string, unknown>)) {
    if (!Array.isArray(v) || v.length !== 4) continue;
    if (!v.every(entiere)) continue;
    p.n[k] = [v[0] as number, v[1] as number, v[2] as number, v[3] as number];
  }
  return p;
}

/**
 * Écrit, ou ne fait rien.
 *
 * **Jamais pendant une image de jeu** : `localStorage` est synchrone, et une
 * écriture par image coûterait des saccades qu'on chercherait dans le moteur
 * pendant une demi-journée. Les deux seuls appelants légitimes sont la fin d'un
 * niveau et le changement de difficulté.
 */
export function ecrireProgression(p: Progression): boolean {
  const s = stockage();
  if (s === null) {
    disponible = false;
    return false;
  }
  try {
    s.setItem(CLEF, JSON.stringify(p));
    return true;
  } catch {
    disponible = false;
    return false;
  }
}

/** Marque un niveau terminé, sans jamais faire redescendre un rang déjà acquis. */
export function marquerTermine(p: Progression, ordre: number, rang: number): Progression {
  const k = cle(p.d, ordre);
  const avant = p.n[k] ?? [0, 0, 0, 0];
  p.n[k] = [
    avant[0],
    avant[1],
    Math.max(avant[2], rang),
    avant[3] | DRAPEAU_TERMINE,
  ];
  return p;
}

/** Le rang d'un niveau à la difficulté courante, `0` s'il n'a jamais été fini. */
export const rangDe = (p: Progression, ordre: number): number => p.n[cle(p.d, ordre)]?.[2] ?? 0;

/**
 * Le déverrouillage se **déduit** des rangs, il ne se stocke pas.
 *
 * Un champ « déverrouillé » séparé, c'est un champ qui peut contredire les
 * rangs — et c'est aussi ce qu'il aurait fallu encoder dans le code de reprise.
 * Ici il n'y a rien de plus à encoder : le niveau `N+1` est ouvert si le rang de
 * `N` vaut au moins 1.
 */
export function estDeverrouille(p: Progression, ordre: number): boolean {
  if (ordre <= NIVEAUX_OUVERTS_DEMBLEE) return true;
  return rangDe(p, ordre - 1) >= RANG_TERMINE;
}

/** Le code de reprise correspondant à la progression courante. */
export function codeDe(p: Progression): string {
  const rangs: number[] = [];
  for (let ordre = 1; ordre <= NB_NIVEAUX; ordre += 1) rangs.push(rangDe(p, ordre));
  return encoderCode({ rangs, difficulte: p.d & 3 });
}

/**
 * Applique un code saisi. Rend `false` si le code est refusé, sans rien toucher.
 *
 * Le code ne **descend jamais** un rang : appliquer un vieux code par-dessus une
 * progression plus avancée ne doit pas la détruire. C'est la seule règle de
 * fusion, et elle est celle qu'on attend.
 */
export function appliquerCode(p: Progression, saisi: string): boolean {
  const etat = decoderCode(saisi);
  if (etat === null) return false;
  for (let i = 0; i < NB_NIVEAUX; i += 1) {
    const rang = etat.rangs[i] ?? 0;
    if (rang >= RANG_TERMINE) marquerTermine(p, i + 1, rang);
  }
  return true;
}

/** L'état de chaque nœud, tel que la carte l'attend. Ordre du catalogue. */
export function etatsDesNiveaux(p: Progression): number[] {
  const out: number[] = [];
  for (const f of CATALOGUE_NIVEAUX) {
    if (!f.jouable) out.push(ETAT_NIVEAU.A_VENIR);
    else if (rangDe(p, f.ordre) >= RANG_TERMINE) out.push(ETAT_NIVEAU.TERMINE);
    else if (estDeverrouille(p, f.ordre)) out.push(ETAT_NIVEAU.OUVERT);
    else out.push(ETAT_NIVEAU.VERROUILLE);
  }
  return out;
}
