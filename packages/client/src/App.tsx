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
 * 1. **Il charge le couloir.** Le moteur n'exporte pas `couloir.json` — c'est une
 *    donnée, `tsc` ne la recopie pas dans `dist`, et le jour où il y aura deux
 *    niveaux c'est bien l'hôte qui choisira lequel jouer. Il le passe au
 *    validateur avant de le passer à `creerPartie` : un niveau douteux qu'on peut
 *    essayer vaut mieux qu'un écran noir, donc on écrit les erreurs dans la
 *    console et on joue quand même.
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

import type { ListeDessin, Partie, Partition } from '../../engine/src';
import {
  NB_ENTITES,
  SUB,
  camXPartie,
  construireListe,
  creerListeDessin,
  creerPartie,
  pas,
  validerPartition,
} from '../../engine/src';
import { GENRE, SCA } from '../../engine/src/entites';
import { cumulerTrauma, decroitreTrauma } from '../../engine/src/impact';
import { CHAMP, ETAT, entiteDe, lire } from '../../engine/src/joueur';
import { IDENTIFIANT, NOM_DU_JEU } from '../../engine/src/nom';
import brut from '../../engine/src/niveaux/couloir.json';

import { jouerEvenements, reinitialiserAntiRepetition } from './audio/bruitages';
import { deverrouiller, reprendre, suspendre } from './audio/moteur';
import type { Mesure } from './boucle';
import { creerBoucle } from './boucle';
import { creerClavier } from './clavier';
import { creerTactile, estTactile } from './tactile';
import type { PeintreRendu } from './rendu/peintre';
import { creerPeintre } from './rendu/peintre';

// ─── Le couloir ─────────────────────────────────────────────────────────────

/**
 * L'unique conversion du client.
 *
 * `resolveJsonModule` élargit `"+40"` en `string` et perd les unions littérales :
 * l'assertion est inévitable. Elle est sans danger parce que `validerPartition`
 * relit le même objet champ par champ à l'exécution, avant la première image.
 */
const COULOIR = brut as unknown as Partition;

/** Le `camX` de la mesure de fin, ou `-1` si le couloir n'en déclare pas. */
const CAM_FIN = COULOIR.mesures.find((m) => m.fin === true)?.camX ?? -1;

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
  const portraitRef = useRef(false);
  /**
   * Évalué une fois, au montage : la nature du pointeur ne change pas en cours
   * de partie, et les deux voiles doivent dire à ce joueur-là ce qu'il a sous
   * les doigts — annoncer les flèches du clavier à quelqu'un qui tient un
   * téléphone, c'est l'envoyer chercher un clavier qui n'existe pas.
   */
  const [auDoigt] = useState(estTactile);

  /** Le déverrouillage audio doit être **synchrone** dans le geste : sur iOS, une
   * continuation asynchrone perd le jeton et le son reste muet, sans erreur. */
  const activerSon = useCallback(() => {
    deverrouiller();
    setSon(true);
  }, []);

  useEffect(() => {
    const hote = conteneur.current;
    if (!hote) return;

    // Le validateur avant la première image : il ne fait jamais échouer le jeu,
    // il dit seulement *pourquoi* un niveau est douteux — plutôt que de laisser
    // la simulation le découvrir cinq mille images plus tard.
    for (const e of validerPartition(COULOIR, COULOIR.decor)) {
      console.error(`couloir — ${e.regle} (mesure ${e.mesure}) : ${e.message}`);
    }

    // Le drapeau de vivacité, et la raison d'être de tout ce bloc : `creerPeintre`
    // contient un `await renderer.init()`. Le démontage de `<StrictMode>` survient
    // pendant cette attente, et sans ce drapeau on garde deux contextes WebGL.
    let vivant = true;
    let peintre: PeintreRendu | null = null;

    /** Dernière image d'affichage où la manette a été sondée. */
    let sondee = -1;

    const liste: ListeDessin = creerListeDessin();
    const entrees = new Int32Array(1);
    let partie: Partie = creerPartie(COULOIR, GRAINE);
    let traumatisme = 0;
    let finie: Issue = 'aucune';

    // Le tactile est une troisième source de bits, au même titre que la manette :
    // il entre dans le clavier, qui reste le seul à composer le mot. Sur un
    // appareil non tactile il vaut `null`, et rien ne change.
    const tactile = hoteTactile.current ? creerTactile(hoteTactile.current) : null;
    const clavier = creerClavier(tactile ?? undefined);

    const joueurMort = (): boolean => {
      const i = entiteDe(partie.joueurs, 0);
      return partie.c.etat[i]! === ETAT.MORT && lire(partie.joueurs, CHAMP.VIES, 0) === 0;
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
        if (joueurMort()) finie = 'perdu';
        else if (CAM_FIN >= 0 && camXPartie(partie) >= CAM_FIN) finie = 'gagne';
        if (finie !== 'aucune') {
          boucle.mettreEnPause(true);
          setIssue(finie);
        }
      },
      dessiner: (noImage) => {
        if (!peintre) return;
        construireListe(partie, liste);
        peintre.poserSecousse(traumatisme, noImage);
        peintre.peindre(liste);
      },
      surPause: (enPause) => {
        // On ne joue pas derrière un voile, et l'anti-répétition repart de zéro :
        // au retour, l'horloge d'images a sauté.
        if (enPause) {
          suspendre();
          clavier.toutRelacher();
          tactile?.toutRelacher();
        } else {
          reprendre();
          reinitialiserAntiRepetition();
        }
      },
    });
    pause.current = (v) => boucle.mettreEnPause(v);
    relancer.current = () => {
      // Une partie neuve, au même endroit en mémoire qu'ailleurs : rien n'est
      // recyclé, parce que rien de ce que la partie porte n'a de raison de
      // survivre à sa fin.
      partie = creerPartie(COULOIR, GRAINE);
      traumatisme = 0;
      finie = 'aucune';
      clavier.toutRelacher();
      tactile?.toutRelacher();
      reinitialiserAntiRepetition();
      setIssue('aucune');
      boucle.mettreEnPause(false);
    };

    const pont: Pont = {
      mesurer: (nbImages = IMAGES_MESUREES) => boucle.mesurer(nbImages),
      motEntree: () => entrees[0]!,
      apercu: () => {
        const i = entiteDe(partie.joueurs, 0);
        let ennemis = 0;
        for (let k = 0; k < NB_ENTITES; k += 1) {
          if (partie.c.genre[k] === GENRE.ENNEMI) ennemis += 1;
        }
        return {
          image: partie.s[SCA.numeroImage]!,
          camX: camXPartie(partie),
          xJoueur: partie.c.x[i]! >> SUB,
          yJoueur: partie.c.y[i]! >> SUB,
          etat: partie.c.etat[i]!,
          vies: lire(partie.joueurs, CHAMP.VIES, 0),
          grenades: lire(partie.joueurs, CHAMP.GRENADES, 0),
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
      if (portraitRef.current) boucle.mettreEnPause(true);
    })();

    return () => {
      vivant = false;
      boucle.arreter();
      clavier.detruire();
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
    };
    window.addEventListener('keydown', surGeste, { once: true });
    window.addEventListener('pointerdown', surGeste, { once: true });
    return () => {
      window.removeEventListener('keydown', surGeste);
      window.removeEventListener('pointerdown', surGeste);
    };
  }, [son]);

  useEffect(() => {
    const requete = window.matchMedia('(orientation: portrait)');
    const appliquer = (): void => {
      portraitRef.current = requete.matches;
      setPortrait(requete.matches);
      pause.current?.(requete.matches);
    };
    appliquer();
    requete.addEventListener('change', appliquer);
    return () => requete.removeEventListener('change', appliquer);
  }, []);

  return (
    <div className="cadre">
      <div className="scene" ref={conteneur} />
      {/*
        L'hôte des commandes tactiles. Il est **après** la scène et avant les
        voiles : au-dessus du canvas, en dessous de tout ce qui bloque le jeu.
        Sur un appareil non tactile il reste vide, et `pointer-events: none` le
        rend rigoureusement inexistant pour la souris.
      */}
      <div className="tactile-hote" ref={hoteTactile} />
      {!son && !portrait && issue === 'aucune' && (
        <button type="button" className="voile" onClick={activerSon}>
          <span className="voile__titre">{NOM_DU_JEU}</span>
          <span className="voile__ligne">
            {auDoigt ? 'Touchez l’écran pour activer le son' : 'Cliquez pour activer le son'}
          </span>
          <span className="voile__ligne voile__ligne--pale">
            {auDoigt
              ? 'Pouce gauche : courir et viser · TIR · SAUT · GREN · VERR fige les pieds'
              : 'Flèches ou ZQSD · X ou J : tirer · C ou K : sauter · V ou L : grenade · Maj : verrouiller'}
          </span>
        </button>
      )}
      {issue !== 'aucune' && !portrait && (
        <button type="button" className="voile" onClick={() => relancer.current?.()}>
          <span className="voile__titre">
            {issue === 'gagne' ? 'Couloir franchi' : 'Plus de vies'}
          </span>
          <span className="voile__ligne">
            {auDoigt ? 'Touchez pour rejouer' : 'Cliquez pour rejouer'}
          </span>
        </button>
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
        <a
          className="pied__lien"
          href="https://arcade.tombp.fr"
          title="Retour au hub des mini-jeux"
        >
          Arcade
        </a>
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
