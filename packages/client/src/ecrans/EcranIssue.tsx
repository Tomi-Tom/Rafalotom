/**
 * La fin d'un couloir, dans le gabarit de la collection.
 *
 * Le jeu montrait un voile : un titre, une phrase, et tout l'écran cliquable
 * pour revenir à la carte. Un écran de fin qui n'offre qu'une seule porte est
 * un cul-de-sac — c'est le défaut que `<EcranFin>` existe pour corriger, et
 * c'est la raison d'être du cadre commun : la fin d'un jeu est l'entrée du
 * suivant. Trois actions, toujours dans le même ordre, REJOUER · ARCADE ·
 * PARTAGER, et on ne les relit pas d'un jeu à l'autre.
 *
 * Le composant est **pur** : quatre nombres et un rappel, aucun canvas, aucune
 * partie. Il se monte donc seul en jsdom, ce que `App` ne sait pas faire.
 */
import type { ReactElement } from 'react';

import { EcranFin } from '@tombp/arcade';

import { ID_ARCADE } from '../identite';
import { messageIssue, pourcentageParcouru } from './mortMessage';

export interface ProprietesEcranIssue {
  readonly issue: 'gagne' | 'perdu';
  /** Le numéro d'ordre du couloir, ou 0 si on ne le connaît pas. */
  readonly couloir: number;
  readonly camXPx: number;
  readonly largeurCouloirPx: number;
  /**
   * REJOUER ramène **à la carte**, et pas au début du couloir : c'est là que le
   * couloir suivant vient de s'ouvrir, et la seule façon de le voir s'ouvrir.
   */
  readonly surRejouer: () => void;
}

export function EcranIssue(props: ProprietesEcranIssue): ReactElement {
  const gagne = props.issue === 'gagne';
  const pct = gagne ? 100 : pourcentageParcouru(props.camXPx, props.largeurCouloirPx);

  /*
   * Trois lignes, comme le gabarit le demande : où l'on en était, dans quel
   * couloir, et ce que fait le premier bouton. La troisième n'est pas du
   * remplissage — « REJOUER » est le libellé du cadre commun, il ne peut pas
   * dire « revenir à la carte », et sans cette ligne on croirait relancer le
   * couloir sur place.
   */
  const lignes = [
    messageIssue(props.issue, props.camXPx, props.largeurCouloirPx),
    props.couloir > 0 ? `Couloir n° ${props.couloir}` : 'Couloir inconnu',
    'REJOUER ramène à la carte — c’est là que la suite s’ouvre.',
  ];

  return (
    <EcranFin
      id={ID_ARCADE}
      className="fin"
      /* Un mot, en capitales : le gabarit en fait un titre, pas une phrase. */
      verdict={gagne ? 'FRANCHI' : 'TOMBÉ'}
      /*
       * La couleur du son est donnée et non déduite : le paquet la devine sur
       * « GAGN… » et « PERDU », deux mots que ce jeu-ci n'emploie pas.
       */
      couleur={props.issue}
      chiffre={`${pct} %`}
      lignes={lignes}
      surRejouer={props.surRejouer}
    />
  );
}
