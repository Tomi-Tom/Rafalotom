/**
 * Le catalogue : six fiches, et **rien du contenu des niveaux**.
 *
 * La carte a besoin de six titres et de six états. Les six partitions pèsent
 * quatre kilo-octets chacune. Les faire entrer dans la fermeture d'imports du
 * premier écran pour en afficher le seul titre, ce serait payer quarante-huit
 * kilo-octets pour deux cents. Le catalogue est donc **du code**, minuscule et
 * chargé d'emblée ; les partitions sont **des données**, chargées une par une au
 * moment d'entrer dans un niveau (`import()` dynamique côté client).
 *
 * `jouable` est la seule chose de ce fichier qui demande une décision plutôt
 * qu'une transcription : elle dit si la partition existe. Un niveau non jouable
 * s'affiche « à venir » sur la carte, et il ne s'ouvre jamais — même en
 * terminant le précédent. Promettre l'inverse serait mentir à l'écran.
 */

/** Six, comme Metal Slug et comme Blazing Chrome. La carte est dessinée pour six. */
export const NB_NIVEAUX = 6;

/**
 * Les trois premiers sont ouverts d'emblée.
 *
 * Une sauvegarde perdue — navigation privée, cache nettoyé, autre machine — coûte
 * alors au pire trois couloirs à refaire. Un jeu de navigateur sans compte doit
 * être conçu **pour** cette perte, pas contre elle.
 */
export const NIVEAUX_OUVERTS_DEMBLEE = 3;

export interface FicheNiveau {
  /** 1..6. Sa place sur la carte, et ce qui déverrouille quoi. */
  readonly ordre: number;
  /** Le nom du fichier de partition, sans extension. */
  readonly id: string;
  /** ASCII majuscule et espace, ≤ 11 caractères : 43 px sous un nœud espacé de 48. */
  readonly titre: string;
  /** Faux tant que la partition n'est pas écrite. La carte dit alors « à venir ». */
  readonly jouable: boolean;
}

/**
 * Les six fiches, dans l'ordre de la carte.
 *
 * Les trois premières existent. Les trois dernières sont annoncées et pas
 * écrites : la carte les montre barrées et le dit en toutes lettres, ce qui vaut
 * mieux qu'une carte à trois nœuds qui ne raconte aucune suite.
 */
export const CATALOGUE_NIVEAUX: readonly FicheNiveau[] = [
  { ordre: 1, id: 'couloir', titre: 'AVANT POSTE', jouable: true },
  { ordre: 2, id: 'couloir-02', titre: 'LA COULEE', jouable: true },
  { ordre: 3, id: 'couloir-03', titre: 'LE TREUIL', jouable: true },
  { ordre: 4, id: 'couloir-04', titre: 'LES CUVES', jouable: false },
  { ordre: 5, id: 'couloir-05', titre: 'LA CRETE', jouable: false },
  { ordre: 6, id: 'couloir-06', titre: 'LE PUITS', jouable: false },
];

/** La fiche d'un ordre 1..6, ou `undefined`. */
export const ficheDe = (ordre: number): FicheNiveau | undefined =>
  CATALOGUE_NIVEAUX[ordre - 1];
