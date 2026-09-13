/**
 * Le montage du client, et le branchement du moteur.
 *
 * Il n'y a plus de fausse simulation. La maquette du premier soir occupait
 * exactement deux places — `avancer()` dans la boucle de pas, `composer()` dans
 * la boucle de rendu — et elle les a rendues telles quelles : `pas(partie,
 * entrees)` et `construireListe(partie, liste)`. Rien d'autre n'a bougé : la
 * boucle à pas fixe, le peintre, le clavier, le tactile et les six bruitages
 * sont ceux qui tournaient hier.
 *
 * ─── LES QUATRE CHOSES QUE CE FICHIER DÉCIDE ────────────────────────────────
 *
 * 1. **Il tient la machine à écrans, carte → jeu → carte.** Le moteur n'exporte
 *    aucun `.json` — les niveaux sont des données, `tsc` ne les recopie pas dans
 *    `dist`, et c'est bien l'hôte qui choisit lequel jouer. Il les charge un par
 *    un, par `import()` dynamique (`ecrans.ts`), et les passe au validateur avant
 *    `creerPartie` : un niveau douteux qu'on peut essayer vaut mieux qu'un écran
 *    noir, donc on écrit les erreurs dans la console et on joue quand même.
 *    **La carte est l'écran de départ**, et la partie n'existe pas avant qu'on y
 *    soit entré : `partie` vaut `null` tant qu'on regarde la carte, ce qui est la
 *    seule façon de rendre le chargement différé honnête.
 * 2. **Il vide la file d'événements à chaque pas, jamais au rendu.** `pas()`
 *    commence par `viderFile` : à 144 Hz la boucle consomme deux à trois pas par
 *    image d'affichage, et attendre le rendu pour lire la file jetterait
 *    silencieusement tous les tirs sauf le dernier. C'est le seul piège de tout
 *    le branchement, et il ne se voit pas — le jeu marche, il sonne juste à
 *    moitié.
 * 3. **Il accumule le traumatisme.** Le moteur publie des doses dans la file et
 *    la décroissance dans `impact.ts` ; le décalage qu'elles produisent
 *    appartient au client et ne remonte jamais dans la simulation.
 * 4. **Il tient les deux issues.** Le moteur laisse un mort sans vie dans son
 *    état de mort, et il ignore la mesure `fin` : les deux écrans sont donc au
 *    client, comme le voile de son et celui de rotation.
 * 5. **Il tient le registre des raisons de pause.** La boucle en connaît deux —
 *    l'hôte et la fenêtre — et compose déjà leur disjonction. L'hôte, lui, en a
 *    trois : l'écran de fin, l'appareil tourné en portrait, et maintenant le
 *    menu. Les envoyer une à une à `mettreEnPause` ferait que la dernière
 *    annulerait les autres — sortir du menu relancerait la partie derrière
 *    l'écran « Plus de vies ». D'où l'ensemble de raisons, et un seul booléen
 *    qui en sort. Aucun troisième mécanisme de pause n'est ajouté : la remise à
 *    zéro de l'accumulateur, qui est ce qui empêche le jeu de rattraper d'un
 *    coup tout le temps passé en pause, reste celle de la boucle.
 *
 * ─── LES TROIS PIÈGES TENUS DEPUIS LE PREMIER JOUR ──────────────────────────
 *
 * 1. **`renderer.init()` est asynchrone.** Sous `<StrictMode>`, React monte,
 *    démonte et remonte avant que la première initialisation n'ait résolu. Sans
 *    drapeau de vivacité, on obtient deux contextes WebGL vivants dont un
 *    orphelin qui garde sa mémoire GPU. C'est plus grave que la double boucle
 *    `requestAnimationFrame`, parce que ça ne se voit pas.
 * 2. **Aucun singleton de module.** Peintre, liste, clavier et partie naissent
 *    dans l'effet et meurent avec lui. Une variable de module survivrait au
 *    démontage et fuirait à chaque remontage.
 * 3. **`WebGLRenderer`, jamais `Application`.** `Application` démarre son propre
 *    `Ticker`, c'est-à-dire une seconde boucle qu'on ne contrôle pas.
 */

import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { LienArcade, Rideau, lireVolume, useVolume } from '@tombp/arcade';

import type { ListeDessin, Partie, Partition, VueCarte } from '@rafalotom/engine';
import {
  ACTION_CARTE,
  CHAMP,
  cumulerTrauma,
  DIFFICULTE_DEFAUT,
  decroitreTrauma,
  entiteDe,
  ETAT,
  GENRE,
  IDENTIFIANT,
  lire,
  NB_ENTITES,
  NOM_DU_JEU,
  SAT_NEUTRE,
  SCA,
  SUB,
  avancerCarte,
  camXPartie,
  construireCarte,
  construireListe,
  creerEtatCarte,
  creerListeDessin,
  creerPartie,
  pas,
} from '@rafalotom/engine';
import { chargerNiveau, construireVue } from './ecrans';
import { appliquerAmbiance } from './rendu/palette';
import {
  RANG_TERMINE,
  ecrireProgression,
  lireProgression,
  marquerTermine,
} from './progression';

import { jouerEvenements, reinitialiserAntiRepetition } from './audio/bruitages';
import { deverrouiller, suspendre } from './audio/moteur';
import type { Mesure } from './boucle';
import { creerBoucle } from './boucle';
import type { Clavier } from './clavier';
import { creerClavier, surveillerBoutonMenu } from './clavier';
import type { Attribution } from './commandes';
import {
  DEFAUT as DEFAUT_TOUCHES,
  ecrireAttribution,
  lireAttribution,
  nommerTouche,
  oublierAttribution,
} from './commandes';
import { Pause } from './composants/Pause';
import { EcranIssue } from './ecrans/EcranIssue';
import { ID_ARCADE } from './identite';
import { creerTactile, estTactile } from './tactile';
import type { PeintreRendu } from './rendu/peintre';
import { creerPeintre } from './rendu/peintre';

// ─── Le couloir ─────────────────────────────────────────────────────────────

/** Le `camX` de la mesure de fin, ou `-1` si le couloir n'en déclare pas. */
const camFinDe = (p: Partition): number => p.mesures.find((m) => m.fin === true)?.camX ?? -1;

/**
 * La graine, figée.
 *
 * Une graine tirée de l'horloge rendrait chaque partie unique et chaque rapport
 * de défaut irreproductible. Le jeu est déterministe : autant que la partie que
 * Tom décrit soit la partie qu'on peut rejouer.
 */
const GRAINE = 1;

// ─── L'issue d'une partie ───────────────────────────────────────────────────

type Issue = 'aucune' | 'perdu' | 'gagne';

/** Ce que l'écran de fin a besoin de savoir du couloir qu'on vient de quitter. */
interface Bilan {
  /** Le numéro d'ordre du couloir, ou 0 si la partie n'a pas démarré par la carte. */
  readonly couloir: number;
  readonly camXPx: number;
  readonly largeurCouloirPx: number;
}

/**
 * Deux écrans, et une seule transition dans chaque sens.
 *
 * Le bilan de la spécification n'est pas là : il appartient au domaine du score,
 * qui n'existe pas encore. En attendant, la sortie d'un niveau passe par le voile
 * qui existait déjà — on a seulement changé ce qu'il propose.
 */
type Ecran = 'carte' | 'jeu';

// ─── Le pont de mesure ──────────────────────────────────────────────────────

/**
 * `window.__<nom>` : la seule porte de sortie du deuxième jour.
 *
 * La clef se **dérive** du nom de travail au lieu d'être recopiée — sinon
 * l'isolement du nom ne tiendrait qu'à moitié, et c'est toujours la deuxième
 * écriture qu'on oublie de changer.
 */
const CLEF_GLOBALE = `__${IDENTIFIANT}`;

interface Apercu {
  readonly image: number;
  readonly camX: number;
  readonly xJoueur: number;
  readonly yJoueur: number;
  readonly etat: number;
  readonly vies: number;
  readonly grenades: number;
  readonly ennemis: number;
  readonly sprites: number;
}

interface Pont {
  mesurer(nbImages?: number): Promise<Mesure>;
  /** Le mot de seize bits du dernier pas — la seule façon d'auditer une entrée. */
  motEntree(): number;
  /** Ce que la partie vaut à cet instant, pour l'inspecter sans déboguer à l'œil. */
  apercu(): Apercu;
  readonly nom: string;
}

const IMAGES_MESUREES = 300;

// ─── Le composant ───────────────────────────────────────────────────────────

export function App(): ReactElement {
  const conteneur = useRef<HTMLDivElement>(null);
  const hoteTactile = useRef<HTMLDivElement>(null);
  const pause = useRef<((v: boolean) => void) | null>(null);
  const relancer = useRef<(() => void) | null>(null);
  const [son, setSon] = useState(false);
  const [portrait, setPortrait] = useState(false);
  const [issue, setIssue] = useState<Issue>('aucune');
  /**
   * Le bilan du couloir, figé à l'instant où l'issue l'est.
   *
   * Trois nombres et non une phrase toute faite : l'écran de fin en tire son
   * verdict, son chiffre et ses trois lignes, et il le fait seul — ce qui le
   * rend montable en jsdom, ce que `App` n'est pas.
   */
  const [bilan, setBilan] = useState<Bilan | null>(null);
  const [menu, setMenu] = useState(false);
  /**
   * Vrai dès qu'on a cliqué une sortie vers le hub.
   *
   * Le rideau de fermeture **reste** ensuite, et ce n'est pas un oubli : le
   * démonter rallumerait le jeu pendant que le navigateur charge le hub. Le
   * lien reste un vrai lien, la navigation suit son cours derrière.
   */
  const [depart, setDepart] = useState(false);
  const partir = useCallback(() => setDepart(true), []);
  /**
   * Le DOM n'a besoin que de savoir **si l'on est sur la carte**, pas de la
   * piloter : le curseur, la marche et le dessin vivent dans le moteur. Ce seul
   * booléen suffit à changer la phrase du voile et à retirer du menu le retour
   * à la carte quand on y est déjà.
   *
   * Le bouton de pause, lui, **reste** sur la carte, et c'est délibéré : sur un
   * téléphone il est la seule porte vers les réglages de son et de touches, et
   * la retirer là obligerait à entrer dans un couloir pour baisser la musique.
   */
  const [surLaCarte, setSurLaCarte] = useState(true);
  const portraitRef = useRef(false);
  const issueRef = useRef<Issue>('aucune');
  const clavierRef = useRef<Clavier | null>(null);
  /**
   * Évalué une fois, au montage : la nature du pointeur ne change pas en cours
   * de partie, et les deux voiles doivent dire à ce joueur-là ce qu'il a sous
   * les doigts — annoncer les flèches du clavier à quelqu'un qui tient un
   * téléphone, c'est l'envoyer chercher un clavier qui n'existe pas.
   */
  const [auDoigt] = useState(estTactile);

  /** Lu une fois au montage : rien ne change les touches derrière notre dos. */
  const [attribution, setAttribution] = useState<Attribution>(lireAttribution);

  /**
   * Le volume, lui, **change** derrière notre dos : c'est celui de la
   * collection, sous `localStorage:tombp.volume`, et un autre onglet du hub
   * peut le bouger. `useVolume()` écoute pour nous.
   */
  const { volume, regler: reglerVolume } = useVolume();

  // ─── Les raisons de pause ─────────────────────────────────────────────────

  const raisons = useRef<Set<string>>(new Set());
  const appliquerPause = useCallback(() => {
    pause.current?.(raisons.current.size > 0);
  }, []);
  const poserPause = useCallback(
    (raison: string, actif: boolean) => {
      if (actif) raisons.current.add(raison);
      else raisons.current.delete(raison);
      appliquerPause();
    },
    [appliquerPause],
  );

  // ─── La musique, chargée à la demande et jamais avant ─────────────────────

  /**
   * Le module de musique une fois chargé — **jamais importé statiquement**.
   *
   * C'est ce qui garde les trois cents kilo-octets de la piste hors du premier
   * écran : `check:poids` ne suit que la fermeture des imports statiques, et le
   * navigateur non plus ne va chercher un morceau dynamique avant qu'on l'ait
   * appelé. Le jeu démarre donc exactement aussi vite qu'avant, et un joueur qui
   * a mis la musique à zéro ne télécharge jamais le fichier.
   */
  const musique = useRef<typeof import('./audio/musique') | null>(null);
  const lancerMusique = useCallback(() => {
    // `lireVolume()` et non la valeur d'état : ce rappel est mémorisé, et l'état
    // qu'il aurait capturé serait celui du rendu où il a été créé.
    if (lireVolume() <= 0) return;
    void import('./audio/musique').then((m) => {
      musique.current = m;
      // Le volume a pu retomber à zéro pendant le chargement : on ne démarre
      // alors rien, et surtout on ne se met pas à jouer par surprise.
      if (lireVolume() > 0) m.demarrer();
    });
  }, []);

  /** Le déverrouillage audio doit être **synchrone** dans le geste : sur iOS, une
   * continuation asynchrone perd le jeton et le son reste muet, sans erreur. */
  const activerSon = useCallback(() => {
    deverrouiller();
    setSon(true);
    lancerMusique();
  }, [lancerMusique]);

  // ─── Le menu ──────────────────────────────────────────────────────────────

  /**
   * Ouvrir ou fermer, d'où que vienne la demande — Échap, Start, le bouton du
   * pouce.
   *
   * Deux refus : pas de menu par-dessus l'écran de fin, qui a son propre geste
   * (« Cliquez pour rejouer ») et où la pause est déjà posée pour une autre
   * raison ; pas de menu par-dessus le voile de rotation, qui n'est pas un
   * écran mais l'absence d'écran jouable.
   */
  const basculerMenu = useCallback(() => {
    if (portraitRef.current || issueRef.current !== 'aucune') return;
    setMenu((v) => !v);
  }, []);

  /**
   * Quitter le couloir par le menu, et rejoindre la carte.
   *
   * Le menu se referme **avant** que la partie ne soit jetée : c'est lui qui
   * relâche la raison de pause « menu », et l'ordre inverse laisserait la boucle
   * arrêtée sur une carte qu'on ne pourrait plus parcourir. Le retour lui-même
   * n'est pas réécrit ici — c'est celui de l'écran de fin, au mot près, parce
   * qu'abandonner et perdre laissent le jeu dans le même état.
   */
  const retournerALaCarte = useCallback(() => {
    setMenu(false);
    relancer.current?.();
  }, []);

  const changerAttribution = useCallback((a: Attribution) => {
    setAttribution(a);
    // Le tout-par-défaut *oublie* au lieu d'écrire les touches d'usine : au
    // prochain changement d'usine, ce joueur-là suivra au lieu d'être figé sur
    // une copie de l'ancienne table.
    if (a === DEFAUT_TOUCHES) oublierAttribution();
    else ecrireAttribution(a);
    clavierRef.current?.reconfigurer(a);
  }, []);

  /**
   * Un seul curseur, celui de la collection.
   *
   * `regler()` écrit `localStorage` et prévient les autres montages, mais ne
   * touche pas au graphe audio : `deverrouiller()` s'en charge — c'est lui qui
   * reporte la valeur sur le bus partagé, et le faire ici est ce qui rend le
   * curseur audible pendant qu'on le pousse.
   */
  const changerVolume = useCallback(
    (v: number) => {
      reglerVolume(v);
      deverrouiller();
      if (v > 0) lancerMusique();
      else musique.current?.arreter();
    },
    [lancerMusique, reglerVolume],
  );

  useEffect(() => {
    const hote = conteneur.current;
    if (!hote) return;

    // Le drapeau de vivacité, et la raison d'être de tout ce bloc : `creerPeintre`
    // contient un `await renderer.init()`. Le démontage de `<StrictMode>` survient
    // pendant cette attente, et sans ce drapeau on garde deux contextes WebGL.
    let vivant = true;
    let peintre: PeintreRendu | null = null;

    /** Dernière image d'affichage où la manette a été sondée. */
    let sondee = -1;

    const liste: ListeDessin = creerListeDessin();
    const entrees = new Int32Array(1);
    let traumatisme = 0;
    let finie: Issue = 'aucune';

    // ─── La machine à écrans ────────────────────────────────────────────────
    //
    // `partie` est nulle tant qu'on n'est pas entré dans un couloir, et c'est
    // ce qui rend le chargement différé honnête : aucune partition n'est
    // importée avant que le joueur n'ait choisi son nœud.
    let ecran: Ecran = 'carte';
    let partie: Partie | null = null;
    let camFin = -1;
    let ordreCourant = 0;
    /** Vrai pendant l'`import()` : deux appuis rapides ne chargent pas deux fois. */
    let enChargement = false;

    const etatCarte = creerEtatCarte(0);
    let progression = lireProgression(DIFFICULTE_DEFAUT);
    let vue: VueCarte = construireVue(progression);

    const revenirALaCarte = (): void => {
      ecran = 'carte';
      partie = null;
      traumatisme = 0;
      finie = 'aucune';
      clavier.toutRelacher();
      tactile?.toutRelacher();
      reinitialiserAntiRepetition();
      // La vue est refaite au retour et pas seulement à la fin d'un niveau : le
      // code de reprise en fait partie, et il change dès qu'un rang change.
      vue = construireVue(progression);
      issueRef.current = 'aucune';
      setIssue('aucune');
      setSurLaCarte(true);
      poserPause('issue', false);
    };

    const entrerDansNiveau = (ordre: number): void => {
      if (enChargement) return;
      enChargement = true;
      void chargerNiveau(ordre).then((p) => {
        enChargement = false;
        // Le démontage a pu survenir pendant l'attente ; et un niveau qui ne se
        // charge pas laisse le joueur sur la carte plutôt que sur un écran noir.
        if (!vivant || p === null) return;
        ordreCourant = ordre;
        camFin = camFinDe(p);
        // L'ambiance du niveau, appliquée **avant** la première image : deux
        // entiers du fond, une rotation de teinte à luma constante, et les
        // treize couleurs changent de monde. Un niveau qui n'en déclare pas
        // reçoit l'identité, c'est-à-dire la palette telle qu'elle est écrite.
        appliquerAmbiance(p.fond?.rot ?? 0, p.fond?.sat ?? SAT_NEUTRE);
        partie = creerPartie(p, GRAINE);
        traumatisme = 0;
        finie = 'aucune';
        ecran = 'jeu';
        clavier.toutRelacher();
        tactile?.toutRelacher();
        reinitialiserAntiRepetition();
        setSurLaCarte(false);
      });
    };

    /**
     * La fin d'un niveau, et **le seul moment où l'on écrit dans le stockage**.
     *
     * `localStorage` est synchrone : une écriture par image coûterait des
     * saccades qu'on chercherait dans le moteur pendant une demi-journée.
     */
    const marquerVictoire = (): void => {
      if (ordreCourant <= 0) return;
      progression = marquerTermine(progression, ordreCourant, RANG_TERMINE);
      ecrireProgression(progression);
      vue = construireVue(progression);
    };

    // Le tactile est une troisième source de bits, au même titre que la manette :
    // il entre dans le clavier, qui reste le seul à composer le mot. Sur un
    // appareil non tactile il vaut `null`, et rien ne change.
    const tactile = hoteTactile.current ? creerTactile(hoteTactile.current) : null;
    // La table des touches est lue au montage et non capturée par l'état React :
    // l'effet ne tourne qu'une fois, et c'est `reconfigurer` qui la fera bouger.
    const clavier = creerClavier(tactile ?? undefined, lireAttribution());
    clavierRef.current = clavier;

    const joueurMort = (p: Partie): boolean => {
      const i = entiteDe(p.joueurs, 0);
      return p.c.etat[i]! === ETAT.MORT && lire(p.joueurs, CHAMP.VIES, 0) === 0;
    };

    const boucle = creerBoucle({
      pas: () => {
        if (sondee !== boucle.noImage) {
          // La manette ne s'échantillonne qu'une fois par image d'affichage :
          // il n'existe aucun moyen de la lire plus vite.
          clavier.sonder();
          sondee = boucle.noImage;
        }
        clavier.remplir(entrees);

        // La carte avance au même pas fixe que le jeu et lit les mêmes seize
        // bits : celui qui vient de jouer ne change pas de main.
        if (ecran === 'carte' || partie === null) {
          if (avancerCarte(etatCarte, vue, entrees) === ACTION_CARTE.ENTRER) {
            entrerDansNiveau(etatCarte.selection + 1);
          }
          return;
        }

        pas(partie, entrees);

        // La file est vidée en tête du **pas suivant**, pas au rendu : on la lit
        // ici, sans quoi deux pas dans la même image d'affichage n'en laisseraient
        // qu'un seul audible.
        const file = partie.evenements;
        traumatisme = decroitreTrauma(traumatisme);
        for (let k = 0; k < file.nb; k += 1) {
          traumatisme = cumulerTrauma(traumatisme, file.force[k]!);
        }
        // L'horloge réelle, et non le numéro d'image : l'anti-répétition des
        // bruitages se compte en millisecondes, sans quoi elle se resserrerait
        // sur un écran à 144 Hz — là précisément où elle sert le plus.
        jouerEvenements(file, performance.now());

        if (finie !== 'aucune') return;
        if (joueurMort(partie)) finie = 'perdu';
        else if (camFin >= 0 && camXPartie(partie) >= camFin) finie = 'gagne';
        if (finie !== 'aucune') {
          if (finie === 'gagne') marquerVictoire();
          issueRef.current = finie;
          poserPause('issue', true);
          setBilan({
            couloir: ordreCourant,
            camXPx: camXPartie(partie),
            largeurCouloirPx: partie.partition.decor.largeurPx,
          });
          setIssue(finie);
        }
      },
      dessiner: (noImage) => {
        if (!peintre) return;
        if (ecran === 'carte' || partie === null) {
          construireCarte(liste, vue, etatCarte, auDoigt);
          // Pas de secousse sur la carte : rien n'y explose, et un menu qui
          // tremble est un menu cassé.
          peintre.poserSecousse(0, noImage);
          peintre.peindre(liste);
          return;
        }
        construireListe(partie, liste);
        peintre.poserSecousse(traumatisme, noImage);
        peintre.peindre(liste);
      },
      surPause: (enPause) => {
        // Les entrées sont relâchées : sans cela le `keyup` n'arrive jamais et
        // le joueur repart en courant tout seul au retour. L'anti-répétition
        // repart de zéro, parce qu'au retour l'horloge d'images a sauté.
        //
        // Ce qui **ne se fait plus ici**, c'est de suspendre le son. Le contexte
        // audio surveille désormais la fenêtre lui-même, dans `audio/moteur.ts`,
        // et pour deux raisons. La première est un défaut réel : couper le son
        // sur `surPause` et le rendre sur la sortie de pause laissait la musique
        // morte dès qu'on quittait la fenêtre pendant que le menu était ouvert —
        // au retour, la pause ne *changeait* pas d'état, donc rien ne rallumait
        // le son. La seconde est un choix : on doit entendre ce qu'on règle, et
        // l'écran de son vit précisément derrière une pause.
        if (enPause) {
          clavier.toutRelacher();
          tactile?.toutRelacher();
        } else {
          reinitialiserAntiRepetition();
        }
      },
    });
    pause.current = (v) => boucle.mettreEnPause(v);
    // On sort d'un couloir **par la carte**, gagné ou perdu, et jamais en le
    // relançant sur place : le nœud est déjà sous les pieds du personnage, un
    // appui sur tir suffit à repartir. Une partie n'est jamais recyclée — rien
    // de ce qu'elle porte n'a de raison de survivre à sa fin.
    relancer.current = revenirALaCarte;

    const pont: Pont = {
      mesurer: (nbImages = IMAGES_MESUREES) => boucle.mesurer(nbImages),
      motEntree: () => entrees[0]!,
      apercu: () => {
        const p = partie;
        // Sur la carte il n'y a pas de partie : on rend des zéros plutôt que de
        // lever, pour qu'un `apercu()` tapé au mauvais moment dans la console ne
        // ressemble pas à un défaut du jeu.
        if (p === null) {
          return {
            image: 0, camX: 0, xJoueur: 0, yJoueur: 0, etat: -1,
            vies: 0, grenades: 0, ennemis: 0,
            sprites: peintre?.stats.sprites ?? 0,
          };
        }
        const i = entiteDe(p.joueurs, 0);
        let ennemis = 0;
        for (let k = 0; k < NB_ENTITES; k += 1) {
          if (p.c.genre[k] === GENRE.ENNEMI) ennemis += 1;
        }
        return {
          image: p.s[SCA.numeroImage]!,
          camX: camXPartie(p),
          xJoueur: p.c.x[i]! >> SUB,
          yJoueur: p.c.y[i]! >> SUB,
          etat: p.c.etat[i]!,
          vies: lire(p.joueurs, CHAMP.VIES, 0),
          grenades: lire(p.joueurs, CHAMP.GRENADES, 0),
          ennemis,
          sprites: peintre?.stats.sprites ?? 0,
        };
      },
      nom: NOM_DU_JEU,
    };
    (window as unknown as Record<string, unknown>)[CLEF_GLOBALE] = pont;

    void (async () => {
      const p = await creerPeintre(hote);
      if (!vivant) {
        // Le démontage a eu lieu pendant l'initialisation : on jette ce qu'on
        // vient de recevoir, contexte WebGL compris.
        p.detruire();
        return;
      }
      peintre = p;
      boucle.demarrer();
      // Les raisons de pause peuvent avoir été posées avant que la boucle
      // n'existe — le portrait est évalué au tout premier rendu. On les applique
      // ici, une fois, plutôt que d'en tenir une copie de plus.
      appliquerPause();
    })();

    return () => {
      vivant = false;
      boucle.arreter();
      clavier.detruire();
      clavierRef.current = null;
      tactile?.detruire();
      peintre?.detruire();
      peintre = null;
      pause.current = null;
      relancer.current = null;
      suspendre();
      delete (window as unknown as Record<string, unknown>)[CLEF_GLOBALE];
    };
  }, []);

  // Le voile invite à cliquer, mais un joueur qui saisit tout de suite les
  // flèches ne cliquera jamais : il jouerait alors muet, derrière un voile,
  // sans comprendre pourquoi. N'importe quel geste vaut donc déverrouillage.
  useEffect(() => {
    if (son) return;
    const surGeste = (): void => {
      deverrouiller();
      setSon(true);
      lancerMusique();
    };
    window.addEventListener('keydown', surGeste, { once: true });
    window.addEventListener('pointerdown', surGeste, { once: true });
    return () => {
      window.removeEventListener('keydown', surGeste);
      window.removeEventListener('pointerdown', surGeste);
    };
  }, [son, lancerMusique]);

  useEffect(() => {
    const requete = window.matchMedia('(orientation: portrait)');
    const appliquer = (): void => {
      portraitRef.current = requete.matches;
      setPortrait(requete.matches);
      poserPause('portrait', requete.matches);
    };
    appliquer();
    requete.addEventListener('change', appliquer);
    return () => requete.removeEventListener('change', appliquer);
  }, [poserPause]);

  // ─── Les trois portes du menu ─────────────────────────────────────────────

  /**
   * Échap, en phase de **bulle** : l'écran des touches pose le sien en phase de
   * capture pour lui prendre la main pendant qu'il attend une touche.
   */
  useEffect(() => {
    const surTouche = (e: KeyboardEvent): void => {
      if (e.code !== 'Escape' || e.repeat) return;
      e.preventDefault();
      basculerMenu();
    };
    window.addEventListener('keydown', surTouche);
    return () => window.removeEventListener('keydown', surTouche);
  }, [basculerMenu]);

  useEffect(() => surveillerBoutonMenu(basculerMenu), [basculerMenu]);

  /**
   * L'ouverture du menu déclare une raison de pause de plus, et coupe l'écoute
   * du clavier de jeu — sans quoi la touche enfoncée pour attribuer le saut
   * partirait aussi dans le mot d'entrée, et le personnage sauterait à la
   * reprise.
   */
  useEffect(() => {
    poserPause('menu', menu);
    clavierRef.current?.figer(menu);
  }, [menu, poserPause]);

  return (
    <div className="cadre">
      {/*
        La seconde moitié d'un geste commencé ailleurs : le hub finit par
        écraser le tube, le jeu rouvre le point en ligne puis en plein écran.
        Même durée, même courbe — 320 ms des deux côtés, sinon les deux moitiés
        ne se rejoignent pas. Le rideau se retire tout seul à la fin.
      */}
      <Rideau sens="ouverture" />
      {depart && <Rideau sens="fermeture" />}
      <div className="scene" ref={conteneur} />
      {/*
        L'hôte des commandes tactiles. Il est **après** la scène et avant les
        voiles : au-dessus du canvas, en dessous de tout ce qui bloque le jeu.
        Sur un appareil non tactile il reste vide, et `pointer-events: none` le
        rend rigoureusement inexistant pour la souris.
      */}
      <div className="tactile-hote" ref={hoteTactile} />
      {!son && !portrait && issue === 'aucune' && (
        <button type="button" className="voile voile--accueil" onClick={activerSon}>
          {/*
            Pas de titre ici : le moteur peint déjà le nom du jeu en en-tête de
            la carte, juste au-dessus. Écrit aux deux endroits, il apparaissait
            deux fois à quarante pixels — le même défaut que celui que la carte
            vient de perdre sur les titres de niveau.
          */}
          <span className="voile__ligne voile__ligne--appel">
            {auDoigt ? 'Touchez l’écran pour activer le son' : 'Cliquez pour activer le son'}
          </span>
          <span className="voile__ligne voile__ligne--pale">
            {/*
              La ligne d'aide se **lit dans l'attribution** au lieu d'être
              écrite : depuis que les touches se règlent, une phrase figée
              deviendrait un mensonge à la première reconfiguration — et un
              mensonge sur l'écran d'accueil, c'est-à-dire au seul moment où on
              le lit.
            */}
            {auDoigt
              ? surLaCarte
                ? 'Carte : le manche déplace · TIR ou SAUT entre dans le couloir'
                : 'Pouce gauche : courir et viser · TIR · SAUT · GREN · VERR fige les pieds'
              : `${nommerTouche(attribution.gauche[0])}${nommerTouche(attribution.bas[0])}`
                + `${nommerTouche(attribution.haut[0])}${nommerTouche(attribution.droite[0])}`
                + ` courir et viser · ${nommerTouche(attribution.tir[0])} tirer`
                + ` · ${nommerTouche(attribution.saut[0])} sauter`
                + ` · ${nommerTouche(attribution.grenade[0])} grenade`
                + ` · ${nommerTouche(attribution.verrou[0])} verrou · Échap menu`}
          </span>
        </button>
      )}
      {/*
        Le bouton de pause du pouce, en haut à droite.
        Le manche flottant occupe les 82 % bas de la moitié gauche et la grappe
        le coin bas droit : le haut de l'écran est la seule bande qu'aucun pouce
        ne traverse en jouant. À droite plutôt qu'à gauche, parce que c'est la
        main qui n'est pas en train de diriger.
      */}
      {auDoigt && !portrait && !menu && issue === 'aucune' && (
        <button
          type="button"
          className="bouton-pause"
          aria-label="Mettre en pause"
          onClick={basculerMenu}
        >
          <span aria-hidden="true">❙❙</span>
        </button>
      )}
      {menu && (
        <Pause
          auDoigt={auDoigt}
          attribution={attribution}
          surAttribution={changerAttribution}
          surReprendre={basculerMenu}
          surCarte={surLaCarte ? undefined : retournerALaCarte}
          surDepart={partir}
          volume={volume}
          surVolume={changerVolume}
        />
      )}
      {/*
        L'écran de fin du cadre commun, et non plus un voile entièrement
        cliquable : REJOUER ramène à la carte, ARCADE rouvre le rack sur la
        cartouche, PARTAGER copie le résultat. Trois portes au lieu d'une, et
        les mêmes que dans les dix autres jeux.
      */}
      {issue !== 'aucune' && !portrait && bilan !== null && (
        <EcranIssue
          issue={issue}
          couloir={bilan.couloir}
          camXPx={bilan.camXPx}
          largeurCouloirPx={bilan.largeurCouloirPx}
          surRejouer={() => relancer.current?.()}
        />
      )}
      {portrait && (
        <div className="voile voile--portrait">
          <span className="voile__titre">Tournez l’appareil</span>
          <span className="voile__ligne voile__ligne--pale">
            {/*
              Le voile tient toujours, et pour une raison qui n'a pas changé :
              l'image fait 320×180. En portrait, elle occuperait le quart haut
              de l'écran et les deux pouces se poseraient dessus. En paysage,
              elle prend presque tout, et les commandes ne mordent que sur les
              coins bas. Seule la phrase change : on ne recommande plus un
              clavier à quelqu'un qui tient un téléphone.
            */}
            {auDoigt
              ? 'Les commandes tactiles apparaissent en paysage'
              : 'Clavier ou manette recommandés'}
          </span>
        </div>
      )}

      {/*
        Le pied de page, en DOM et au-dessus des voiles.
        Il vit dans la bande noire du letterboxing, hors de l'image, et jamais
        dans la scène : un lien peint dans le canvas n'aurait ni curseur, ni
        focus clavier, ni menu contextuel — il ne serait plus un lien.
        Il est **après** les voiles dans l'ordre du DOM pour rester cliquable
        derrière celui qui déverrouille le son, sans quoi la seule sortie du jeu
        serait inaccessible tant qu'on n'a pas cliqué ailleurs.
      */}
      <footer className="pied">
        {/* Le lien de retour du cadre commun : il rouvre le rack sur la cartouche
            du jeu, et c'est le même dans les onze jeux. */}
        <LienArcade id={ID_ARCADE} surDepart={partir} />
        <span className="pied__signature">
          fait par{' '}
          {/* Nouvel onglet : la partie n'a ni sauvegarde ni reprise, quitter la
              page en pleine course la perdrait entière. */}
          <a
            className="pied__lien"
            href="https://www.tombp.fr"
            target="_blank"
            rel="noreferrer"
            title="Le site de Tomi-Tom (nouvel onglet)"
          >
            Tomi-Tom
          </a>
        </span>
      </footer>
    </div>
  );
}
