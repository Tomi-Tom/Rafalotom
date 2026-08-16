/**
 * Le bassin d'entités : un seul tampon, des vues, et rien d'autre.
 *
 * Le choix de la structure de tableaux ne se joue pas sur la vitesse brute —
 * l'écart propre avec un tableau d'objets est d'un facteur 4, dérisoire. Il se
 * joue sur **qui garantit la discipline**. En tableau d'objets, l'instantané
 * rapide dépend d'un développeur qui n'écrira jamais `structuredClone` ni une
 * boucle sur `Object.keys` ; le jour où il le fait, le coût est multiplié par
 * soixante-dix et rien ne casse — ça devient juste lentement injouable. Ici
 * l'instantané est `dest.mots.set(m.mots)` : il n'existe pas de version lente à
 * écrire.
 *
 * Trois bénéfices viennent avec : l'empreinte lit des mots de 32 bits plutôt que
 * des octets, la disposition en mémoire est déjà celle du fil pour un futur
 * netcode, et `Object.keys` sur des identifiants numériques — qui réordonne —
 * ne peut pas exister.
 */

import {
  CANAL,
  NB_CANAUX,
  NB_ENTITES,
  type Canaux,
  type Simulation,
} from './contrat.js';

// ─── La disposition du tampon ───────────────────────────────────────────────

/**
 * Les scalaires de la partie, dans le même tampon que les canaux.
 *
 * Tout ce qui influe sur la suite doit être là, générateur pseudo-aléatoire et
 * caméra compris : un seul champ oublié dans une clôture, et l'empreinte sur dix
 * mille pas continuerait de passer en cachant précisément la divergence qu'elle
 * est censée attraper.
 */
export const SCA = {
  numeroImage: 0,
  prngEtat: 1,
  nbLibres: 2,
  /** La caméra décide des apparitions : elle est de l'état, pas de l'affichage. */
  cameraX: 3,
  cameraY: 4,
  grainePartie: 5,
  // 6..15 réservés, maintenus à zéro, hachés quand même
} as const;

export const DEPART_CANAUX = 0;
export const DEPART_LIBRES = NB_CANAUX * NB_ENTITES;
export const DEPART_SCALAIRES = DEPART_LIBRES + NB_ENTITES;
export const NB_SCALAIRES = 16; // check-reglages: la taille de la zone scalaire, pas le pas de la grille de décor
export const NB_MOTS = DEPART_SCALAIRES + NB_SCALAIRES;

/** `0` n'est pas un genre : c'est un emplacement libre. */
export const GENRE = {
  LIBRE: 0,
  JOUEUR: 1,
  ENNEMI: 2,
  TIR_JOUEUR: 3,
  TIR_ENNEMI: 4,
  GRENADE: 5,
  SOUFFLE: 6,
  RAMASSABLE: 7,
  DEBRIS: 8,
} as const;

export const DRAPEAU = {
  AU_SOL: 1,
  MUR_GAUCHE: 2,
  MUR_DROITE: 4,
  PLAFOND: 8,
  /** Subit la gravité et la résolution X puis Y ; sinon marche de projectile. */
  ACTEUR: 16,
  /** Souffle d'explosion, ramassables flottants : le décor ne les voit pas. */
  IGNORE_DECOR: 32,
  /** Marqué pendant l'image, purgé à la fin : on ne libère jamais en cours de parcours. */
  MORT: 64,
} as const;

/**
 * L'état complet d'une partie.
 *
 * `Simulation` du contrat est ce que les autres domaines voient ; `libres` et
 * `s` sont dans le même tampon et donc dans l'instantané. Les deux brouillons
 * sont dehors : ils sont reconstruits à chaque image, les hacher rendrait
 * l'empreinte dépendante d'un ordre de parcours.
 */
export interface Monde extends Simulation {
  /** Pile des emplacements libres. Dans l'instantané : une restauration doit rejouer l'ordre d'allocation. */
  readonly libres: Int32Array;
  /** Les scalaires, indexés par `SCA`. */
  readonly s: Int32Array;
  /** Brouillon de combat : 256 paires (attaquant, cible). Hors instantané. */
  readonly paires: Int32Array;
  /** Brouillon de lecture de boîtes : 16 boîtes de 4 entiers. Hors instantané. */
  readonly boitesLues: Int16Array;
}

function vues(mots: Int32Array): Canaux {
  const v = (canal: number): Int32Array =>
    mots.subarray(canal * NB_ENTITES, (canal + 1) * NB_ENTITES);
  return {
    genre: v(CANAL.genre),
    generation: v(CANAL.generation),
    x: v(CANAL.x),
    y: v(CANAL.y),
    vx: v(CANAL.vx),
    vy: v(CANAL.vy),
    etat: v(CANAL.etat),
    etatDepuis: v(CANAL.etatDepuis),
    anim: v(CANAL.anim),
    animImage: v(CANAL.animImage),
    animHorloge: v(CANAL.animHorloge),
    regard: v(CANAL.regard),
    visee: v(CANAL.visee),
    pv: v(CANAL.pv),
    invulnJusqua: v(CANAL.invulnJusqua),
    gelJusqua: v(CANAL.gelJusqua),
    couche: v(CANAL.couche),
    masque: v(CANAL.masque),
    drapeaux: v(CANAL.drapeaux),
    bodyL: v(CANAL.bodyL),
    bodyH: v(CANAL.bodyH),
    degats: v(CANAL.degats),
    variante: v(CANAL.variante),
    proprietaire: v(CANAL.proprietaire),
    minuterie: v(CANAL.minuterie),
    traverseeJusqua: v(CANAL.traverseeJusqua),
  };
}

export function creerMonde(graine: number): Monde {
  const mots = new Int32Array(NB_MOTS);
  const c = vues(mots);
  const libres = mots.subarray(DEPART_LIBRES, DEPART_SCALAIRES);
  const s = mots.subarray(DEPART_SCALAIRES, NB_MOTS);

  // La pile se dépile par le haut : on la remplit à l'envers pour que les
  // premières entités de la partie occupent les premiers emplacements. Un monde
  // neuf est alors lisible dans un débogueur au lieu de commencer à l'indice 255.
  for (let k = 0; k < NB_ENTITES; k++) libres[k] = NB_ENTITES - 1 - k;
  s[SCA.nbLibres] = NB_ENTITES;

  // La génération part à 1 et non à 0 : sinon l'identifiant de l'emplacement 0
  // vaudrait 0, qui est déjà la valeur « aucun propriétaire » du canal
  // `proprietaire`. Une balle tirée par le joueur de l'emplacement 0 se croirait
  // orpheline et pourrait le toucher.
  for (let i = 0; i < NB_ENTITES; i++) c.generation[i] = 1;

  s[SCA.grainePartie] = graine;
  s[SCA.prngEtat] = graine;

  return {
    mots,
    c,
    libres,
    s,
    paires: new Int32Array(512),
    boitesLues: new Int16Array(64),
  };
}

// ─── L'identité ─────────────────────────────────────────────────────────────

/**
 * `id = indice | (generation << 8)`.
 *
 * L'indice tient dans un octet parce que le bassin fait 256 : indice et
 * génération partagent un seul mot de 32 bits, et un identifiant se compare par
 * `===` sans jamais allouer.
 */
export const indexDe = (id: number): number => id & 0xff;
export const generationDe = (id: number): number => id >>> 8;

export function estVivant(m: Monde, id: number): boolean {
  const i = id & 0xff;
  return m.c.genre[i] !== GENRE.LIBRE && m.c.generation[i] === id >>> 8;
}

/** Renvoie l'identifiant, ou `-1` si le bassin est plein. */
export function creerEntite(m: Monde, genre: number, xQ: number, yQ: number): number {
  const nb = m.s[SCA.nbLibres]!;
  if (nb === 0) return -1;
  const i = m.libres[nb - 1]!;
  m.s[SCA.nbLibres] = nb - 1;
  // Les autres canaux sont déjà à zéro : `detruireEntite` s'en charge, et un
  // tampon neuf l'est nativement. On ne les réécrit donc pas.
  m.c.genre[i] = genre;
  m.c.x[i] = xQ;
  m.c.y[i] = yQ;
  return i | (m.c.generation[i]! << 8);
}

/**
 * Rend l'emplacement et invalide les identifiants qui le désignaient.
 *
 * Tous les canaux repartent à zéro sauf la génération — deux mondes dont
 * l'histoire d'allocation diffère ne doivent pas hacher différemment sur des
 * emplacements morts. La génération, elle, est précisément le champ dont le
 * travail est de se souvenir : la remettre à zéro ressusciterait les
 * identifiants qu'on cherche à tuer.
 */
export function detruireEntite(m: Monde, i: number): void {
  for (let canal = 0; canal < NB_CANAUX; canal++) {
    if (canal === CANAL.generation) continue;
    m.mots[canal * NB_ENTITES + i] = 0;
  }
  // 23 bits de génération : l'identifiant reste un entier positif de 32 bits.
  m.c.generation[i] = ((m.c.generation[i]! + 1) & 0x7fffff) || 1;
  const nb = m.s[SCA.nbLibres]!;
  m.libres[nb] = i;
  m.s[SCA.nbLibres] = nb + 1;
}

/**
 * Fin d'image : on libère ce qui est marqué.
 *
 * Marquer puis purger, plutôt que libérer sur place, parce qu'une entité
 * détruite au milieu du parcours de combat verrait ses canaux remis à zéro sous
 * les pieds de la passe en cours.
 */
export function purger(m: Monde): void {
  const c = m.c;
  for (let i = 0; i < NB_ENTITES; i++) {
    if (c.genre[i] === GENRE.LIBRE) continue;
    if ((c.drapeaux[i]! & DRAPEAU.MORT) !== 0) detruireEntite(m, i);
  }
}

// ─── L'instantané ───────────────────────────────────────────────────────────

export interface Instantane {
  readonly mots: Int32Array;
}

export const creerInstantane = (): Instantane => ({ mots: new Int32Array(NB_MOTS) });

/** Une ligne, et il n'existe pas de version lente à écrire. */
export function capturer(m: Monde, dest: Instantane): void {
  dest.mots.set(m.mots);
}

/** Les vues `subarray` survivent : c'est le même tampon qu'on réécrit. */
export function restaurer(m: Monde, src: Instantane): void {
  m.mots.set(src.mots);
}

/**
 * FNV-1a 32 bits, un mot à la fois.
 *
 * Le FNV-1a canonique avance octet par octet ; mot par mot va deux fois plus
 * vite et suffit à détecter une divergence, ce qui est le seul travail demandé.
 * Ajouter un canal change la valeur de référence du test de rejouabilité — c'est
 * voulu, elle doit se mettre à jour dans le même commit.
 */
export function empreinte(m: Monde): number {
  let h = 0x811c9dc5 | 0;
  const d = m.mots;
  for (let k = 0; k < d.length; k++) h = Math.imul(h ^ d[k]!, 0x01000193);
  return h >>> 0;
}
