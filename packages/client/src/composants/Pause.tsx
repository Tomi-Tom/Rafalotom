/**
 * Le menu de pause : reprendre, régler les touches, régler le son, quitter.
 *
 * ─── Pourquoi il est en DOM et non dans le canvas ────────────────────────────
 *
 * Le HUD, lui, est dessiné dans le canvas — c'est la règle du domaine 06, et
 * elle tient : il change soixante fois par seconde et il n'a rien à dire à un
 * lecteur d'écran. Un menu est l'exact contraire. Il change quand on le touche,
 * il contient un lien de sortie, des boutons et deux curseurs, et chacune de ces
 * trois choses perdrait au canvas ce qui la définit : le curseur n'aurait plus
 * de prise clavier, le lien n'aurait ni curseur de souris ni menu contextuel, et
 * le focus n'existerait plus du tout. On reste donc sur le même terrain que les
 * voiles existants — du DOM au-dessus du canvas, en CSS pur.
 *
 * ─── Ce que ce composant ne fait pas ─────────────────────────────────────────
 *
 * Il ne met **rien** en pause. La pause appartient à la boucle, qui la compose
 * déjà à partir de deux causes (l'hôte et la fenêtre) ; `App.tsx` lui déclare
 * simplement une raison de plus. Ce fichier affiche et rapporte, c'est tout.
 */

import type { ReactElement } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import { LienArcade } from '@tombp/arcade';

import { ID_ARCADE } from '../identite';
import type { Action, Attribution, Emplacement } from '../commandes';
import {
  ACTIONS,
  DEFAUT,
  LIBELLE,
  attribuer,
  chargerDisposition,
  chercherConflit,
  nommerTouche,
  refuser,
} from '../commandes';

type Panneau = 'racine' | 'touches' | 'son';

interface Capture {
  readonly action: Action;
  readonly emplacement: Emplacement;
}

export interface ProprietesPause {
  readonly auDoigt: boolean;
  readonly attribution: Attribution;
  readonly surAttribution: (a: Attribution) => void;
  readonly surReprendre: () => void;
  /**
   * Le retour à la carte, ou `undefined` **quand on y est déjà**.
   *
   * C'est la seule entrée de ce composant qui dépend de l'écran, et elle est
   * optionnelle plutôt que doublée d'un booléen : un menu ouvert depuis la carte
   * n'a rien à proposer pour y revenir, et une option qui ne fait rien est pire
   * qu'une option absente.
   */
  readonly surCarte?: (() => void) | undefined;
  /** Appelé au clic sur la sortie vers le hub, pour jouer le rideau de départ. */
  readonly surDepart: () => void;
  /** Le volume partagé de la collection, entre 0 et 1. Zéro veut dire coupé. */
  readonly volume: number;
  readonly surVolume: (v: number) => void;
}

/** Le curseur bouge par pas de 5 % : plus fin ne s'entend pas, plus gros saute. */
const PAS_VOLUME = 0.05;

export function Pause(props: ProprietesPause): ReactElement {
  const [panneau, setPanneau] = useState<Panneau>('racine');
  const [capture, setCapture] = useState<Capture | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [dispo, setDispo] = useState<ReadonlyMap<string, string> | null>(null);
  const premier = useRef<HTMLButtonElement>(null);

  /**
   * Le focus entre dans le menu à l'ouverture.
   *
   * Sans cela il resterait sur le canvas : les flèches ne navigueraient nulle
   * part, et surtout `Entrée` ne validerait rien — un menu qu'on ne peut pas
   * traverser au clavier dans un jeu qui se joue au clavier.
   */
  useEffect(() => {
    premier.current?.focus();
  }, [panneau]);

  // La carte de disposition n'est demandée qu'à l'ouverture de l'écran des
  // touches : c'est une promesse, et rien ne justifie de la payer au démarrage.
  useEffect(() => {
    if (panneau !== 'touches' || dispo !== null) return;
    let vivant = true;
    void chargerDisposition().then((m) => {
      if (vivant && m) setDispo(m);
    });
    return () => {
      vivant = false;
    };
  }, [panneau, dispo]);

  const { attribution, surAttribution } = props;

  /**
   * La capture d'une touche, en phase **capture** sur `window`.
   *
   * C'est le point délicat du fichier. L'écouteur d'Échap de `App.tsx` est posé
   * en phase de bulle sur la même fenêtre : la phase de capture passe avant, et
   * `stopPropagation` y coupe donc tout ce qui suivrait. C'est ce qui permet à
   * Échap d'annuler l'attribution au lieu de refermer le menu — deux sens pour
   * la même touche, sans que l'un mange l'autre.
   */
  useEffect(() => {
    if (capture === null) return;
    const surTouche = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setCapture(null);
        setMessage(null);
        return;
      }
      // Un refus laisse la capture ouverte : le joueur voulait régler cette
      // action-là, on lui laisse sa chance sur une autre touche plutôt que de le
      // renvoyer cliquer sur la même case. D'où le rappel de la sortie.
      const RELANCE = ' Une autre, ou Échap.';
      const refus = refuser(e.code);
      if (refus !== null) {
        setMessage(refus + RELANCE);
        return;
      }
      const conflit = chercherConflit(attribution, e.code, capture.action, capture.emplacement);
      if (conflit !== null) {
        // On signale, on ne vole pas : le joueur obtiendrait ce qu'il demande et
        // perdrait autre chose sans le voir.
        setMessage(
          `« ${nommerTouche(e.code, dispo)} » est déjà prise par « ${LIBELLE[conflit.action]} ».`
          + RELANCE,
        );
        return;
      }
      surAttribution(attribuer(attribution, capture.action, capture.emplacement, e.code));
      setCapture(null);
      setMessage(null);
    };
    window.addEventListener('keydown', surTouche, { capture: true });
    return () => window.removeEventListener('keydown', surTouche, { capture: true });
  }, [capture, attribution, surAttribution, dispo]);

  const remettreParDefaut = useCallback(() => {
    surAttribution(DEFAUT);
    setCapture(null);
    setMessage('Touches d’usine rétablies.');
  }, [surAttribution]);

  const retour = useCallback(() => {
    setPanneau('racine');
    setCapture(null);
    setMessage(null);
  }, []);

  return (
    <div className="pause" role="dialog" aria-modal="true" aria-label="Menu de pause">
      <div className="pause__boite">
        {panneau === 'racine' && (
          <>
            <h2 className="pause__titre">Pause</h2>
            <button ref={premier} type="button" className="pause__choix" onClick={props.surReprendre}>
              Reprendre
            </button>
            <button type="button" className="pause__choix" onClick={() => setPanneau('touches')}>
              Touches
            </button>
            <button type="button" className="pause__choix" onClick={() => setPanneau('son')}>
              Son
            </button>
            {/*
              Revenir à la carte abandonne le couloir en cours — mais pas la
              progression, qui est écrite à la victoire et non à la sortie. C'est
              la sortie *du jeu vers le jeu*, et elle passe donc avant celle qui
              quitte la page.
            */}
            {props.surCarte && (
              <button type="button" className="pause__choix" onClick={props.surCarte}>
                Revenir à la carte
              </button>
            )}
            {/* Quitter est un vrai lien, pas un bouton : on veut le clic milieu,
                le menu contextuel et l'adresse en bas de l'écran au survol. C'est
                celui du cadre commun — même losange, même mot, même cartouche
                à l'arrivée — et le paquet ne lui donne pas d'autre libellé. */}
            <LienArcade
              id={ID_ARCADE}
              className="pause__choix pause__choix--sortie"
              surDepart={props.surDepart}
            />
            <p className="pause__pied">
              {props.auDoigt ? 'Le bouton ⏸ referme ce menu' : 'Échap referme ce menu'}
            </p>
          </>
        )}

        {panneau === 'touches' && (
          <>
            <h2 className="pause__titre">Touches</h2>
            <p className="pause__pied">
              Deux touches par action. Cliquez-en une, puis enfoncez la nouvelle.
            </p>
            <ul className="touches">
              {ACTIONS.map((action) => (
                <li key={action} className="touches__ligne">
                  <span className="touches__nom">{LIBELLE[action]}</span>
                  {([0, 1] as const).map((emplacement) => {
                    const enCours =
                      capture?.action === action && capture.emplacement === emplacement;
                    return (
                      <button
                        key={emplacement}
                        ref={action === ACTIONS[0] && emplacement === 0 ? premier : undefined}
                        type="button"
                        className={`touches__touche${enCours ? ' est-en-attente' : ''}`}
                        aria-label={`${LIBELLE[action]}, touche ${emplacement + 1}`}
                        onClick={() => {
                          setMessage(null);
                          setCapture(enCours ? null : { action, emplacement });
                        }}
                      >
                        {enCours ? '…' : nommerTouche(attribution[action][emplacement], dispo)}
                      </button>
                    );
                  })}
                </li>
              ))}
            </ul>
            {/*
              La sortie de secours de quelqu'un qui s'est bloqué : il a attribué
              le tir à une touche qui n'existe pas sur son clavier, et il n'a
              plus aucun moyen de revenir en arrière autrement.
            */}
            <div className="pause__rangee">
              <button type="button" className="pause__choix" onClick={remettreParDefaut}>
                Tout remettre par défaut
              </button>
              <button type="button" className="pause__choix" onClick={retour}>
                Retour
              </button>
            </div>
            {/*
              Le message passe **avant** la consigne, et non l'inverse : sur un
              conflit la capture reste ouverte, et afficher la consigne en
              priorité mangeait purement et simplement le seul retour qui dit au
              joueur pourquoi rien ne s'est passé.
            */}
            <p className="pause__avis" role="status">
              {message ?? (capture !== null ? 'Enfoncez une touche — Échap pour annuler.' : '')}
            </p>
          </>
        )}

        {panneau === 'son' && (
          <>
            <h2 className="pause__titre">Son</h2>
            {/*
              Un curseur, pas deux. Le jeu en portait deux — musique et bruitages
              — sous ses propres clés ; le cadre commun n'en connaît qu'un, le
              même pour les onze jeux et pour le hub. L'équilibre entre la piste
              et les tirs reste, mais en dur dans `audio/moteur.ts` : c'est un
              mixage, pas une question qu'on repose onze fois.
            */}
            <label className="reglage">
              <span className="reglage__nom">Volume</span>
              <input
                className="reglage__curseur"
                type="range"
                min={0}
                max={1}
                step={PAS_VOLUME}
                value={props.volume}
                onChange={(e) => props.surVolume(Number(e.target.value))}
              />
              <span className="reglage__valeur">
                {props.volume <= 0 ? 'Coupé' : `${Math.round(props.volume * 100)} %`}
              </span>
            </label>
            <p className="pause__pied">
              Ce réglage vaut pour toute l’arcade. Le son continue de jouer
              derrière ce menu : sans quoi on pousserait un curseur sans rien
              entendre bouger.
            </p>
            <button ref={premier} type="button" className="pause__choix" onClick={retour}>
              Retour
            </button>
          </>
        )}
      </div>
    </div>
  );
}
