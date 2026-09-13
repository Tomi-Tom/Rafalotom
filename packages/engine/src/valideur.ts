/**
 * Les dix-huit règles qui gardent un couloir.
 *
 * `validerPartition` est **pure**, ne lève jamais et renvoie une liste
 * d'erreurs. Un tableau non vide fait échouer l'intégration continue ; il ne
 * fait jamais échouer le jeu, parce qu'un niveau douteux qu'on peut essayer vaut
 * mieux qu'un écran noir.
 *
 * La raison d'être de tout ce fichier tient en une phrase : **comme un X relatif
 * se résout à partir du seul `camX` de sa mesure, la position monde d'un ennemi
 * est connue hors exécution.** Le sol, les trous et les perchoirs se vérifient
 * donc à la compilation du niveau — pas au sixième jour, dans le navigateur, en
 * regardant un guetteur tomber dans le vide.
 */

import { CATALOGUE_NIVEAUX, NB_NIVEAUX } from './niveaux/catalogue.js';
import type { Apparition, Decor, Mesure, Partition, Vague } from './partition.js';
import { CATALOGUE, TITRE_MAX, camXMax, resoudreX, ySolSous } from './partition.js';
import { HAUTEUR_ECRAN, HAUTEUR_PERSONNAGE, LARGEUR_ECRAN, TUILE } from './reglages.js';

export interface ErreurPartition {
  /** Le code de la règle, `"V6"`. */
  readonly regle: string;
  /** Index de la mesure fautive, `-1` si l'erreur est globale ou de décor. */
  readonly mesure: number;
  readonly message: string;
}

// ─── Les bornes des règles ──────────────────────────────────────────────────

/**
 * V4. En deçà d'une hauteur d'homme, l'ennemi surgit sur le bord visible ;
 * au-delà de 240, il naît pour être purgé. La borne basse **est** la taille du
 * personnage : elle doit bouger avec elle, pas rester à 24 par accident.
 */
const DECALAGE_MIN = HAUTEUR_PERSONNAGE;
const DECALAGE_MAX = 240;

/** V9. Deux secondes : au-delà, le joueur a déjà quitté l'endroit où l'entrée avait un sens. */
const DELAI_MAX = 120; // check-reglages: deux secondes de partition, pas l'invulnérabilité de réapparition

/** V10. Le poste doit rester à portée du cadre qui a déclenché la mesure. */
const POSTE_AVANT = 40;
const POSTE_APRES = 360;

/** V11. */
const GRACE_MAX = 120; // check-reglages: deux secondes de grâce entre deux vagues, pas l'invulnérabilité de réapparition
const VAGUES_MIN = 1;
const VAGUES_MAX = 4;
const ENTREES_PAR_VAGUE_MIN = 1;
const ENTREES_PAR_VAGUE_MAX = 3;

/**
 * V12. La densité se mesure en fenêtre glissante sur la caméra, pas par mesure :
 * deux mesures rapprochées font un seul assaut du point de vue du joueur.
 */
const FENETRE_DENSITE = 200;
const DENSITE_MAX = 4;
/** Un verrou a droit à un ennemi de plus : le joueur y est immobilisé, pas surpris. */
const DENSITE_MAX_VERROU = 5;

/** V13. Deux archétypes à lire en même temps, c'est déjà le plafond de lisibilité. */
const ARCHETYPES_MAX = 2;

/** V16. Une note qui déborde n'est plus un commentaire, c'est de la documentation mal rangée. */
const NOTE_MAX = 60;
const ASCII_MIN = 0x20;
const ASCII_MAX = 0x7e;

/** V7. Tolérance sur les bords d'un bloc : la moitié de la largeur d'un corps. */
const TOLERANCE_BLOC = 8;

/**
 * V18. En dessous d'une tuile, ce n'est pas un perchoir, c'est une plinthe :
 * rien ne s'y tient et rien ne s'y cache.
 *
 * **Le seuil valait une hauteur d'homme (24 px), et c'était une mesure prise
 * sur le mauvais corps.** Un perchoir n'existe pas pour qu'un joueur s'y tienne
 * debout — il existe pour porter un guetteur et le couvrir ; la silhouette à
 * mesurer est donc le guetteur tapi, douze pixels, et non le personnage
 * dressé. Le seuil de 24 avait de plus une conséquence que personne n'avait
 * lue : la grille du décor est en tuiles de seize et toutes les altitudes sont
 * alignées dessus (`pas.test.ts`), donc un perchoir vaut 16 ou 32 px et jamais
 * autre chose — un seuil à 24 interdisait purement et simplement le perchoir
 * d'une tuile. Or c'est le seul qui laisse passer une balle tirée au sol, à
 * 19 px de hauteur : au verrou 1 du couloir-01, le perchoir de deux tuiles
 * séparait l'arène en deux et rendait le maître de la vague inatteignable
 * (`docs/journal-reglage.md`, 17/08 et 18/08). Le plafond, lui, ne bouge pas :
 * `pas.test.ts` refuse toujours un perchoir plus haut que le saut plein.
 */
const HAUTEUR_PERCHOIR_MIN = TUILE;

const TROU = -1;

// ─── Utilitaires ────────────────────────────────────────────────────────────

const entier = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Le poids d'une mesure au sens de la densité : les vagues sont séquentielles. */
function poidsDensite(m: Mesure): number {
  let poids = m.entrees?.length ?? 0;
  if (m.verrou !== undefined && Array.isArray(m.verrou.vagues)) {
    let pire = 0;
    for (const v of m.verrou.vagues) {
      const n = v?.entrees?.length ?? 0;
      if (n > pire) pire = n;
    }
    poids += pire;
  }
  return poids;
}

/** Le sol sous un X, ou `TROU`. Hors couloir vaut aussi `TROU`. */
const solSous = (d: Decor, xPx: number): number => ySolSous(d, xPx);

/** Existe-t-il un bloc dont le dessus vaut `y` et qui porte le X, à ±8 px près ? */
function blocPorteur(d: Decor, xPx: number, y: number): boolean {
  for (const b of d.blocs) {
    if (b[1] === y && xPx >= b[0] - TOLERANCE_BLOC && xPx <= b[0] + b[2] + TOLERANCE_BLOC) {
      return true;
    }
  }
  return false;
}

// ─── Le décor : V17 et V18 ──────────────────────────────────────────────────

/**
 * Le décor se valide seul : il est la référence de `ySolSous`, et une partition
 * mesurée contre un sol incohérent ne prouverait rien.
 */
export function validerDecor(d: Decor): ErreurPartition[] {
  const erreurs: ErreurPartition[] = [];
  const dire = (regle: string, message: string): void => {
    erreurs.push({ regle, mesure: -1, message });
  };

  if (!Array.isArray(d.sol) || d.sol.length === 0) {
    dire('V17', 'le decor n’a aucun segment de sol');
    return erreurs;
  }

  // V17 — trié, contigu, couvrant [0, largeurPx], altitudes dans l'écran.
  let attendu = 0;
  for (let i = 0; i < d.sol.length; i += 1) {
    const s = d.sol[i]!;
    if (!entier(s[0]) || !entier(s[1]) || !entier(s[2])) {
      dire('V17', `segment ${i} : bornes non entieres`);
      continue;
    }
    if (s[1] <= s[0]) dire('V17', `segment ${i} : [${s[0]}, ${s[1]}[ est vide ou renverse`);
    if (s[0] !== attendu) {
      dire('V17', `segment ${i} : commence a ${s[0]}, attendu ${attendu} — sol non contigu`);
    }
    if (s[2] !== TROU && (s[2] < 0 || s[2] > HAUTEUR_ECRAN)) {
      dire('V17', `segment ${i} : altitude ${s[2]} hors de [0, ${HAUTEUR_ECRAN}]`);
    }
    attendu = Math.max(attendu, s[1]);
  }
  if (attendu !== d.largeurPx) {
    dire('V17', `le sol s’arrete a ${attendu}, le couloir fait ${d.largeurPx}`);
  }

  // V18 — un bloc ne flotte pas au-dessus du vide et se grimpe.
  for (let i = 0; i < d.blocs.length; i += 1) {
    const b = d.blocs[i]!;
    if (!entier(b[0]) || !entier(b[1]) || !entier(b[2]) || !entier(b[3])) {
      dire('V18', `bloc ${i} : coordonnees non entieres`);
      continue;
    }
    let solLocal = Number.POSITIVE_INFINITY;
    let surTrou = false;
    for (let x = b[0]; x <= b[0] + b[2]; x += 1) {
      const s = solSous(d, x);
      if (s === TROU) surTrou = true;
      else if (s < solLocal) solLocal = s;
    }
    if (surTrou) {
      dire('V18', `bloc ${i} a x=${b[0]} : il chevauche un trou`);
      continue;
    }
    if (solLocal - b[1] < HAUTEUR_PERCHOIR_MIN) {
      dire(
        'V18',
        `bloc ${i} : dessus ${b[1]} a ${solLocal - b[1]} px du sol, minimum ${HAUTEUR_PERCHOIR_MIN}`,
      );
    }
  }

  return erreurs;
}

// ─── La partition : V1 à V16 ────────────────────────────────────────────────

/**
 * Toutes les règles, dans l'ordre des numéros. Les erreurs de décor viennent en
 * tête : si le sol est faux, les verdicts de V6 et V7 ne veulent rien dire.
 */
export function validerPartition(p: Partition, d: Decor): ErreurPartition[] {
  const erreurs: ErreurPartition[] = validerDecor(d);
  const dire = (regle: string, mesure: number, message: string): void => {
    erreurs.push({ regle, mesure, message });
  };

  if (!Array.isArray(p.mesures)) {
    dire('V14', -1, 'la partition n’a pas de liste de mesures');
    return erreurs;
  }

  validerFiche(p, dire);

  const limite = camXMax(p.largeurPx);
  let nbFins = 0;

  for (let i = 0; i < p.mesures.length; i += 1) {
    const m = p.mesures[i]!;

    // V1 — strictement croissante. C'est ce qui rend le curseur monotone sûr.
    if (i > 0 && m.camX <= p.mesures[i - 1]!.camX) {
      dire('V1', i, `camX ${m.camX} ne suit pas strictement ${p.mesures[i - 1]!.camX}`);
    }

    // V2 — une mesure au-delà de la course de la caméra ne se déclenche jamais.
    if (!entier(m.camX) || m.camX < 0 || m.camX > limite) {
      dire('V2', i, `camX ${m.camX} hors de [0, ${limite}]`);
    }

    // V16 — la note est le seul commentaire permis par le JSON strict.
    if (m.note !== undefined) {
      if (typeof m.note !== 'string' || m.note.length > NOTE_MAX) {
        dire('V16', i, `note de ${String(m.note).length} caracteres, maximum ${NOTE_MAX}`);
      } else {
        for (let k = 0; k < m.note.length; k += 1) {
          const c = m.note.charCodeAt(k);
          if (c < ASCII_MIN || c > ASCII_MAX) {
            dire('V16', i, `note : caractere non ASCII imprimable en position ${k}`);
            break;
          }
        }
      }
    }

    // V14 — une fin, une seule, et c'est la dernière.
    if (m.fin === true) {
      nbFins += 1;
      if (i !== p.mesures.length - 1) dire('V14', i, 'fin: true sur une mesure qui n’est pas la derniere');
    }

    // V15 — une reprise dans un verrou renaîtrait dans une arène fermée.
    if (m.reprise === true && m.verrou !== undefined) {
      dire('V15', i, 'une reprise ne peut pas etre portee par une mesure de verrou');
    }

    if (m.verrou !== undefined) {
      validerVerrou(p, d, i, m, dire);
    } else if (m.entrees !== undefined) {
      if (!Array.isArray(m.entrees)) {
        dire('V3', i, 'entrees n’est pas une liste');
      } else {
        for (let k = 0; k < m.entrees.length; k += 1) {
          validerApparition(p, d, i, m.camX, m.entrees[k]!, `entree ${k}`, false, dire);
        }
        validerArchetypes(i, m.entrees, 'la mesure', dire);
      }
    }
  }

  if (nbFins !== 1) dire('V14', -1, `${nbFins} mesure(s) portent fin: true, il en faut exactement une`);

  validerDensite(p, dire);

  return erreurs;
}

type Dire = (regle: string, mesure: number, message: string) => void;

// ─── V19 — la fiche de carte ────────────────────────────────────────────────

/**
 * Le titre et l'ordre, croisés avec le catalogue.
 *
 * Trois choses peuvent mal tourner, et les trois se voient à l'écran plutôt que
 * dans la console : un titre trop long mord sur le nœud voisin, un titre en
 * minuscules ou accentué se dessine en espaces (la police a quarante et un
 * glyphes, pas cent), et un ordre qui ne désigne pas la bonne fiche met le
 * niveau sous le mauvais nœud. Aucune des trois ne fait planter le jeu, et
 * c'est précisément pourquoi il faut un test : elles passeraient inaperçues
 * jusqu'à ce que quelqu'un regarde la carte.
 */
function validerFiche(p: Partition, dire: Dire): void {
  if (!entier(p.ordre) || p.ordre < 1 || p.ordre > NB_NIVEAUX) {
    dire('V19', -1, `ordre ${String(p.ordre)} hors de [1, ${NB_NIVEAUX}]`);
    return;
  }
  if (typeof p.titre !== 'string' || p.titre.length === 0 || p.titre.length > TITRE_MAX) {
    dire('V19', -1, `titre "${String(p.titre)}" : 1 a ${TITRE_MAX} caracteres attendus`);
    return;
  }
  for (let k = 0; k < p.titre.length; k += 1) {
    const c = p.titre.charCodeAt(k);
    const majuscule = c >= 65 && c <= 90;
    if (!majuscule && c !== 32) {
      dire('V19', -1, `titre : caractere non majuscule ASCII en position ${k}`);
      return;
    }
  }
  const fiche = CATALOGUE_NIVEAUX[p.ordre - 1];
  if (fiche === undefined) return;
  if (fiche.titre !== p.titre) {
    dire('V19', -1, `titre "${p.titre}" ne vaut pas "${fiche.titre}" au catalogue`);
  }
}

// ─── V11 — le verrou ────────────────────────────────────────────────────────

function validerVerrou(p: Partition, d: Decor, i: number, m: Mesure, dire: Dire): void {
  const v = m.verrou!;

  // Le lecteur ignore `entrees` sur une mesure porteuse de verrou : autant
  // refuser la donnée morte plutôt que de la laisser mentir au concepteur.
  if (m.entrees !== undefined) {
    dire('V11', i, 'une mesure de verrou ne porte pas d’entrees : elles seraient ignorees');
  }

  if (v.camera !== m.camX) {
    dire('V11', i, `verrou.camera ${v.camera} ne vaut pas le camX ${m.camX} de la mesure`);
  }

  if (!Array.isArray(v.vagues) || v.vagues.length < VAGUES_MIN || v.vagues.length > VAGUES_MAX) {
    dire('V11', i, `${v.vagues?.length ?? 0} vagues, attendu ${VAGUES_MIN} a ${VAGUES_MAX}`);
    if (!Array.isArray(v.vagues)) return;
  }

  let maitres = 0;
  for (let j = 0; j < v.vagues.length; j += 1) {
    const vague: Vague = v.vagues[j]!;
    const entrees = Array.isArray(vague.entrees) ? vague.entrees : [];
    if (entrees.length < ENTREES_PAR_VAGUE_MIN || entrees.length > ENTREES_PAR_VAGUE_MAX) {
      dire(
        'V11',
        i,
        `vague ${j} : ${entrees.length} entrees, attendu ${ENTREES_PAR_VAGUE_MIN} a ${ENTREES_PAR_VAGUE_MAX}`,
      );
    }
    if (vague.grace !== undefined && (!entier(vague.grace) || vague.grace < 0 || vague.grace > GRACE_MAX)) {
      dire('V11', i, `vague ${j} : grace ${vague.grace} hors de [0, ${GRACE_MAX}]`);
    }
    for (let k = 0; k < entrees.length; k += 1) {
      const a = entrees[k]!;
      if (a.maitre === true) maitres += 1;
      validerApparition(p, d, i, m.camX, a, `vague ${j} entree ${k}`, true, dire);
    }
    validerArchetypes(i, entrees, `la vague ${j}`, dire);
  }

  if (maitres !== 1) {
    dire('V11', i, `${maitres} entree(s) maitre dans le verrou, il en faut exactement une`);
  }
}

// ─── V3 à V10 — une apparition ──────────────────────────────────────────────

function validerApparition(
  p: Partition,
  d: Decor,
  i: number,
  camX: number,
  a: Apparition,
  ou: string,
  dansVerrou: boolean,
  dire: Dire,
): void {
  // V3 — archétype du catalogue, variante dans les quatre.
  if (!(CATALOGUE as readonly string[]).includes(a.e)) {
    dire('V3', i, `${ou} : archetype "${a.e}" absent du catalogue`);
  }
  if (a.variante !== undefined && (!entier(a.variante) || a.variante < 0 || a.variante > 3)) {
    dire('V3', i, `${ou} : variante ${a.variante} hors de 0..3`);
  }

  // V11 — un maître hors verrou n'a rien à libérer.
  if (a.maitre === true && !dansVerrou) {
    dire('V11', i, `${ou} : maitre hors d’un verrou`);
  }

  // V9 — le délai est en images, jamais en millisecondes.
  if (a.delai !== undefined && (!entier(a.delai) || a.delai < 0 || a.delai > DELAI_MAX)) {
    dire('V9', i, `${ou} : delai ${a.delai} hors de [0, ${DELAI_MAX}] images`);
  }

  // V10 — un poste hors du cadre déclencheur ferait marcher l'ennemi hors champ.
  if (a.poste !== undefined && (!entier(a.poste) || a.poste < camX - POSTE_AVANT || a.poste > camX + POSTE_APRES)) {
    dire('V10', i, `${ou} : poste ${a.poste} hors de [${camX - POSTE_AVANT}, ${camX + POSTE_APRES}]`);
  }

  // V4 — la forme de x.
  let xValide = true;
  if (typeof a.x === 'number') {
    if (!entier(a.x)) {
      dire('V4', i, `${ou} : x ${a.x} n’est pas un entier`);
      xValide = false;
    }
  } else if (typeof a.x === 'string' && /^[+-]\d+$/.test(a.x)) {
    const n = Number(a.x.slice(1));
    if (n < DECALAGE_MIN || n > DECALAGE_MAX) {
      dire('V4', i, `${ou} : decalage ${n} hors de [${DECALAGE_MIN}, ${DECALAGE_MAX}]`);
    }
  } else {
    dire('V4', i, `${ou} : x "${String(a.x)}" n’est ni un entier ni "+n"/"-n"`);
    xValide = false;
  }
  if (!xValide) return;

  // La résolution statique : c'est tout l'intérêt du format relatif.
  const xPx = resoudreX(a.x, camX);

  // V5 — dans le couloir.
  if (xPx < 0 || xPx > p.largeurPx) {
    dire('V5', i, `${ou} : X resolu ${xPx} hors de [0, ${p.largeurPx}]`);
    return;
  }

  const visible = xPx >= camX && xPx <= camX + LARGEUR_ECRAN;
  const surBloc = typeof a.y === 'number';

  // V6 — « sol » ne s'écrit pas au-dessus du vide.
  if (!surBloc && solSous(d, xPx) === TROU) {
    dire('V6', i, `${ou} : X resolu ${xPx} tombe dans un trou, y "sol" impossible`);
  }

  // V7 — un y numérique désigne le dessus d'un bloc, et il doit exister.
  if (surBloc && !blocPorteur(d, xPx, a.y as number)) {
    dire('V7', i, `${ou} : aucun bloc de dessus ${String(a.y)} sous X ${xPx}`);
  }

  // V8 — aucune apparition visible hors d'un bloc. C'est la règle qui empêche
  // un ennemi de se matérialiser sous les yeux du joueur, au milieu de nulle part.
  if (visible && !surBloc) {
    dire(
      'V8',
      i,
      `${ou} : X resolu ${xPx} est dans le cadre [${camX}, ${camX + LARGEUR_ECRAN}] sans bloc porteur`,
    );
  }
}

// ─── V13 — les archétypes simultanés ────────────────────────────────────────

function validerArchetypes(i: number, entrees: readonly Apparition[], ou: string, dire: Dire): void {
  const vus = new Set<string>(); // check-purete: comptage d'archétypes distincts, hors simulation et sans itération ordonnée
  for (const a of entrees) vus.add(a.e);
  if (vus.size > ARCHETYPES_MAX) {
    dire('V13', i, `${ou} melange ${vus.size} archetypes, maximum ${ARCHETYPES_MAX}`);
  }
}

// ─── V12 — la densité en fenêtre glissante ──────────────────────────────────

function validerDensite(p: Partition, dire: Dire): void {
  for (let i = 0; i < p.mesures.length; i += 1) {
    const debut = p.mesures[i]!;
    let cumul = 0;
    let verrouDansLaFenetre = false;
    for (let j = i; j < p.mesures.length && p.mesures[j]!.camX - debut.camX < FENETRE_DENSITE; j += 1) {
      const m = p.mesures[j]!;
      cumul += poidsDensite(m);
      if (m.verrou !== undefined) verrouDansLaFenetre = true;
    }
    const plafond = verrouDansLaFenetre ? DENSITE_MAX_VERROU : DENSITE_MAX;
    if (cumul > plafond) {
      dire(
        'V12',
        i,
        `${cumul} ennemis dans la fenetre de ${FENETRE_DENSITE} px ouverte a camX ${debut.camX}, maximum ${plafond}`,
      );
    }
  }
}
