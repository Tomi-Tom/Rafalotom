/**
 * Les tables d'angles — **engendré par `scripts/gen-angles.mjs`, ne pas éditer**.
 *
 * C'est le fichier de direction artistique du pantin : le régler, c'est éditer
 * les nombres du générateur puis relancer `node scripts/gen-angles.mjs`. Rien
 * ici n'est calculé à l'exécution — ni sinus, ni interpolation, ni horloge.
 *
 * Toutes les valeurs sont **face à droite**. La direction gauche n'est pas une
 * table : c'est une négation des x locaux au moment de l'émission, et c'est ce
 * qui divise par deux la surface de test.
 *
 * Les angles sont **absolus**, en 1/256 de tour : `0` vers l'avant, `64` vers
 * le bas, `128` vers l'arrière, `192` vers le haut. Absolus et non relatifs au
 * parent, pour deux raisons : une table se lit alors directement — « cuisse à
 * 64 » veut dire « verticale » — et aucune erreur ne s'accumule le long de la
 * chaîne cinématique.
 */
/** Douze entiers, et c'est tout un personnage : dix angles et deux décalages. */
export const POSE_LONGUEUR = 12; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** sin(a)·256 en Q24.8, 256 entrées. `cos(a) = SIN[(a + 64) & 255]`. Tout le budget trigonométrique du jeu tient dans deux lectures. */
export const SIN: Int32Array = new Int32Array([0, 6, 13, 19, 25, 31, 38, 44, 50, 56, 62, 68, 74, 80, 86, 92, 98, 104, 109, 115, 121, 126, 132, 137, 142, 147, 152, 157, 162, 167, 172, 177, 181, 185, 190, 194, 198, 202, 206, 209, 213, 216, 220, 223, 226, 229, 231, 234, 237, 239, 241, 243, 245, 247, 248, 250, 251, 252, 253, 254, 255, 255, 256, 256, 256, 256, 256, 255, 255, 254, 253, 252, 251, 250, 248, 247, 245, 243, 241, 239, 237, 234, 231, 229, 226, 223, 220, 216, 213, 209, 206, 202, 198, 194, 190, 185, 181, 177, 172, 167, 162, 157, 152, 147, 142, 137, 132, 126, 121, 115, 109, 104, 98, 92, 86, 80, 74, 68, 62, 56, 50, 44, 38, 31, 25, 19, 13, 6, 0, -6, -13, -19, -25, -31, -38, -44, -50, -56, -62, -68, -74, -80, -86, -92, -98, -104, -109, -115, -121, -126, -132, -137, -142, -147, -152, -157, -162, -167, -172, -177, -181, -185, -190, -194, -198, -202, -206, -209, -213, -216, -220, -223, -226, -229, -231, -234, -237, -239, -241, -243, -245, -247, -248, -250, -251, -252, -253, -254, -255, -255, -256, -256, -256, -256, -256, -255, -255, -254, -253, -252, -251, -250, -248, -247, -245, -243, -241, -239, -237, -234, -231, -229, -226, -223, -220, -216, -213, -209, -206, -202, -198, -194, -190, -185, -181, -177, -172, -167, -162, -157, -152, -147, -142, -137, -132, -126, -121, -115, -109, -104, -98, -92, -86, -80, -74, -68, -62, -56, -50, -44, -38, -31, -25, -19, -13, -6]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Haut, haut-avant, avant, bas-avant, bas. Huit directions de tir en cinq nombres : les quatre gauches sortent de la négation des x. */
export const ANGLE_VISEE: Int32Array = new Int32Array([192, 224, 0, 32, 64]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** La pose de repos. La respiration s'ajoute sur DY. */
export const TABLE_REPOS: Int32Array = new Int32Array([196, 193, 62, 66, 68, 62, 0, 0, 70, 76, 0, 0]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** La respiration bascule tous les 32 ticks : `(tickEtat >> 5) & 1`. Un décalage plutôt qu'un modulo, donc aucune division dans le chemin chaud. */
export const DECALAGE_RESPIRATION = 5; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Un pixel vers le haut une image sur deux de la période. Négatif : y croît vers le bas. */
export const AMPLITUDE_RESPIRATION = -256; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Six poses de course, à la suite. */
export const TABLE_COURSE: Int32Array = new Int32Array([200, 195, 44, 44, 86, 86, 0, 0, 44, 20, 0, 0, 200, 195, 48, 80, 34, 124, 0, 0, 62, 36, 0, 256, 200, 195, 84, 86, 6, 64, 0, 0, 84, 60, 0, -256, 200, 195, 86, 86, 44, 44, 0, 0, 88, 64, 0, 0, 200, 195, 34, 124, 48, 80, 0, 0, 70, 44, 0, 256, 200, 195, 6, 64, 84, 86, 0, 0, 50, 24, 0, -256]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Trois ticks par pose : 20 poses par seconde. */
export const TICKS_PAR_POSE_COURSE = 3; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Six poses ; les trois dernières sont les trois premières, jambes échangées. */
export const NB_POSES_COURSE = 6; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Dix-huit ticks, soit 0,30 s de foulée. */
export const CYCLE_COURSE = 18; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Montée : genou avant à l'horizontale, bras libre levé. */
export const TABLE_SAUT: Int32Array = new Int32Array([200, 196, 6, 82, 36, 110, 0, 0, 216, 200, 0, 0]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Descente : jambes dépliées vers le sol, bras libre en arrière. */
export const TABLE_CHUTE: Int32Array = new Int32Array([196, 193, 24, 76, 48, 92, 0, 0, 100, 96, 0, 0]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Bassin descendu de 6 px : la silhouette passe de 24 à 18 px. */
export const TABLE_ACCROUPI: Int32Array = new Int32Array([190, 188, 10, 92, 28, 108, 0, 0, 40, 60, 0, 1536]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Torse cambré, deux bras en l'air. Le bras armé quitte la visée. */
export const TABLE_TOUCHE: Int32Array = new Int32Array([184, 178, 52, 84, 42, 62, 210, 226, 200, 216, -256, 256]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Six ticks, puis l'état précédent revient. C'est la machine à états qui le tient, pas `pose()`. */
export const DUREE_TOUCHE = 6; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Cinq poses de mort, à la suite. La dernière est tenue indéfiniment. */
export const TABLE_MORT: Int32Array = new Int32Array([186, 180, 52, 84, 42, 62, 206, 224, 200, 218, -256, 256, 172, 166, 44, 88, 36, 70, 190, 210, 186, 206, -512, 768, 156, 150, 28, 92, 24, 80, 172, 196, 170, 192, -768, 1536, 144, 140, 12, 60, 16, 52, 152, 176, 150, 172, -1024, 2304, 136, 132, 0, 12, 4, 8, 140, 160, 138, 158, -1280, 2944]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Cinq poses ; la cinquième est le cadavre, tenu sans fin. */
export const NB_POSES_MORT = 5; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Ticks de fin cumulés des quatre premières poses de mort. La cinquième n'a pas de fin. */
export const FINS_MORT: Int32Array = new Int32Array([2, 6, 12, 18]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Surcouche de tir : par tick, l'écart appliqué à EPAULE_N, COUDE_N et DX. Négatif, donc l'arme se relève et le bassin recule. */
export const TABLE_TIR: Int32Array = new Int32Array([-10, -10, -256, -5, -5, -128, -2, -2, 0]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Trois ticks de recul, puis plus rien. */
export const DUREE_TIR = 3; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Deux images d'éclair de bouche, pas une de plus. */
export const DUREE_ECLAIR_BOUCHE = 2; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Surcouche de grenade : par pose, les valeurs qui écrasent TORSE, EPAULE_N et COUDE_N. Les jambes restent à la locomotion. */
export const TABLE_GRENADE: Int32Array = new Int32Array([188, 168, 150, 184, 150, 128, 202, 226, 246, 198, 8, 24]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Quatre ticks par pose. */
export const TICKS_PAR_POSE_GRENADE = 4; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Quatre poses d'armé et de lancer. */
export const NB_POSES_GRENADE = 4; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Seize ticks en tout. */
export const DUREE_GRENADE = 16; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/** Le projectile part ici, à l'entrée exacte de la pose 2, et il naît au poignet dessiné. */
export const TICK_LACHER_GRENADE = 8; // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages

/** Les onze poses nommées, une par état des deux machines à états d'ennemi. */
export const TABLE_ENNEMI: Int32Array = new Int32Array([198, 195, 48, 80, 34, 124, 58, 62, 70, 50, 0, 256, 192, 190, 58, 70, 66, 64, 0, 0, 20, 0, 0, 0, 194, 192, 58, 70, 66, 64, 252, 252, 16, 252, -256, 0, 190, 186, 64, 85, 50, 80, 40, 48, 88, 68, -256, 256, 140, 136, 8, 20, 12, 16, 144, 164, 142, 162, -1280, 2944, 224, 210, 228, 47, 230, 45, 88, 104, 92, 108, -256, 2432, 222, 208, 232, 64, 234, 55, 76, 92, 84, 100, -128, 2176, 200, 196, 62, 66, 68, 62, 32, 32, 60, 76, 128, 0, 202, 198, 62, 66, 68, 62, 28, 28, 58, 74, 0, 0, 196, 193, 62, 66, 68, 62, 64, 66, 70, 78, 0, 0, 150, 144, 30, 90, 20, 78, 176, 196, 170, 190, -768, 1792]); // check-reglages: valeur engendrée — un angle en 1/256 de tour, une longueur en Q24.8 ou un compte de ticks ne sont pas des réglages
/**
 * Les onze poses nommées, indexées. Le domaine des ennemis choisit, le pantin
 * dessine : aucun télégraphe ne passe par un effet ou un flash, c'est la pose
 * qui l'exprime.
 */
export const POSE_ENNEMI = {
  FANTASSIN_MARCHE: 0,
  FANTASSIN_EPAULE: 1,
  FANTASSIN_TIR: 2,
  FANTASSIN_REPLI: 3,
  FANTASSIN_CHUTE: 4,
  GUETTEUR_ENFOUI: 5,
  GUETTEUR_TAPI: 6,
  GUETTEUR_BRAS_TENDU: 7,
  GUETTEUR_TIR: 8,
  GUETTEUR_DEBOUT: 9,
  GUETTEUR_CHUTE: 10,
} as const;

/** Uniquement pour l'inspection. La simulation ne lit jamais un nom. */
export const NOMS_POSE_ENNEMI: readonly string[] = [
  'FANTASSIN_MARCHE',
  'FANTASSIN_EPAULE',
  'FANTASSIN_TIR',
  'FANTASSIN_REPLI',
  'FANTASSIN_CHUTE',
  'GUETTEUR_ENFOUI',
  'GUETTEUR_TAPI',
  'GUETTEUR_BRAS_TENDU',
  'GUETTEUR_TIR',
  'GUETTEUR_DEBOUT',
  'GUETTEUR_CHUTE',
];

/** Onze, et le test le vérifie plutôt que de le croire. */
export const NB_POSES_ENNEMI = 11;
