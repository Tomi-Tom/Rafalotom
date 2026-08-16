/**
 * La boucle à pas fixe, côté client.
 *
 * Le client possède le temps réel ; la simulation ne le voit jamais. Elle
 * n'accepte pas de `dt` : elle avance d'un pas de 1/60, ou elle n'avance pas.
 * C'est ce qui rend un rejeu identique au bit près sur une machine à 144 Hz et
 * sur une machine qui rame.
 */

export const PAS_HZ = 60;
export const PAS_MS = 1000 / PAS_HZ;

/**
 * Un onglet non focalisé tombe à 30 Hz, un onglet caché suspend `rAF` pendant
 * des minutes. Cinq pas, c'est de quoi rattraper 83 ms — largement au-delà du
 * hoquet normal, largement en deçà de la traversée de niveau au ralenti
 * accéléré.
 */
export const PAS_MAX_PAR_IMAGE = 5;

export interface Plan {
  /** Nombre de pas de simulation à exécuter cette image. 0 à 5. */
  readonly pas: number;
  /** Accumulateur restant, à reporter sur l'image suivante. */
  readonly reste: number;
  /** Vrai si la borne a mordu : du temps a été **jeté**, pas reporté. */
  readonly ecrete: boolean;
}

/**
 * Le cœur de la boucle, isolé et pur : il se teste sans navigateur.
 *
 * **Quand la borne mord, la dette est jetée.** Reporter le retard construirait
 * une dette permanente : au retour d'un onglet caché trente secondes, la boucle
 * exécuterait cinq pas de rattrapage à chaque image pendant plusieurs secondes
 * et le personnage traverserait le niveau tout seul. Le temps perdu est perdu ;
 * c'est le comportement correct pour un jeu solo.
 *
 * Un seul garde-fou, pas deux : pas de plafond sur `dt` **en plus** de la borne
 * sur les pas. Deux garde-fous qui se recouvrent, c'est un garde-fou qu'on
 * oublie de tester.
 *
 * L'objet rendu est le seul de toute la boucle : soixante par seconde pour trois
 * champs, contre les trente-six mille par seconde qu'une liste de dessin
 * allouée coûterait. Ce n'est pas le même ordre de grandeur, et la lisibilité
 * vaut ce prix-là.
 */
export function planifier(accumulateur: number, dtMs: number): Plan {
  const acc = accumulateur + dtMs;
  const pas = Math.floor(acc / PAS_MS);
  if (pas <= PAS_MAX_PAR_IMAGE) return { pas, reste: acc - pas * PAS_MS, ecrete: false };
  return { pas: PAS_MAX_PAR_IMAGE, reste: 0, ecrete: true };
}

/** Le relevé d'images par seconde : la seule porte de sortie du deuxième jour. */
export interface Mesure {
  readonly images: number;
  readonly dureeMs: number;
  readonly ips: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
  /** Les durées d'image brutes, en ms, dans l'ordre. */
  readonly temps: Float64Array;
}

export interface OptionsBoucle {
  /** Un pas de simulation. Le domaine 01 y branchera `step(sim, entrees)`. */
  readonly pas: (noPas: number) => void;
  /**
   * Une image de rendu. Appelée **même si zéro pas** a eu lieu : sur un écran à
   * 144 Hz, on redessine le même état plutôt que de laisser un trou.
   */
  readonly dessiner: (noImage: number) => void;
  /** Notifié à chaque changement d'état de pause (audio, voile, etc.). */
  readonly surPause?: (enPause: boolean) => void;
}

export interface Boucle {
  demarrer(): void;
  /** Idempotent, et sûr même appelé entre l'appel à `rAF` et son exécution. */
  arreter(): void;
  mettreEnPause(v: boolean): void;
  /** Relève les durées des `nbImages` prochaines images de rendu. */
  mesurer(nbImages: number): Promise<Mesure>;
  readonly noImage: number;
}

export function creerBoucle(o: OptionsBoucle): Boucle {
  let vivant = false;
  let enPause = false;
  let raf = 0;
  let accumulateur = 0;
  let dernierT = -1;
  let noImage = 0;
  let noPas = 0;

  let releve: Float64Array | null = null;
  let releveN = 0;
  let releveFin: ((m: Mesure) => void) | null = null;

  function image(t: number): void {
    raf = requestAnimationFrame(image);
    // Le drapeau couvre le démontage survenu entre l'appel à `rAF` et son
    // exécution : `<StrictMode>` monte deux fois, et sans ce test la première
    // boucle continue de tourner à côté de la seconde.
    if (!vivant) return;

    if (dernierT < 0) {
      // Première image, ou reprise : on n'accumule pas un `dt` de plusieurs
      // secondes, on repart de zéro. On dessine quand même, sinon la reprise
      // montre une image gelée pendant 16 ms.
      dernierT = t;
      o.dessiner(noImage++);
      return;
    }
    if (enPause) {
      dernierT = t;
      return;
    }

    const dt = t - dernierT;
    dernierT = t;

    const plan = planifier(accumulateur, dt);
    accumulateur = plan.reste;

    for (let i = 0; i < plan.pas; i++) o.pas(noPas++);

    o.dessiner(noImage++);

    if (releve !== null) {
      releve[releveN++] = dt;
      if (releveN >= releve.length) terminerReleve();
    }
  }

  function terminerReleve(): void {
    if (releve === null || releveFin === null) return;
    const temps = releve.slice(0, releveN);
    const fin = releveFin;
    releve = null;
    releveFin = null;

    const trie = temps.slice();
    trie.sort();
    let somme = 0;
    for (let i = 0; i < temps.length; i++) somme += temps[i]!;
    const n = trie.length;
    fin({
      images: n,
      dureeMs: somme,
      ips: somme > 0 ? (n * 1000) / somme : 0,
      p50: trie[Math.floor(n * 0.5)] ?? 0,
      p95: trie[Math.min(n - 1, Math.floor(n * 0.95))] ?? 0,
      max: trie[n - 1] ?? 0,
      temps,
    });
  }

  function surVisibilite(): void {
    // Onglet caché : `rAF` est suspendu de toute façon, mais la pause explicite
    // est ce qui garantit la remise à zéro de l'horloge au retour.
    boucle.mettreEnPause(document.hidden);
  }
  function surPerteDeFocus(): void {
    // Sans pause au `blur`, le `keyup` n'arrive jamais et le joueur repart en
    // courant tout seul au retour.
    boucle.mettreEnPause(true);
  }

  const boucle: Boucle = {
    demarrer(): void {
      if (vivant) return;
      vivant = true;
      dernierT = -1;
      accumulateur = 0;
      raf = requestAnimationFrame(image);
      document.addEventListener('visibilitychange', surVisibilite);
      window.addEventListener('blur', surPerteDeFocus);
    },
    arreter(): void {
      vivant = false;
      cancelAnimationFrame(raf);
      raf = 0;
      document.removeEventListener('visibilitychange', surVisibilite);
      window.removeEventListener('blur', surPerteDeFocus);
      terminerReleve();
    },
    mettreEnPause(v: boolean): void {
      if (enPause === v) return;
      enPause = v;
      if (!v) {
        // Remise à zéro de l'horloge **et** de l'accumulateur. La borne à cinq
        // pas seule ne suffit pas : sans cette remise à zéro, le retour d'un
        // onglet caché produit cinq pas de rattrapage à chaque image pendant
        // plusieurs secondes. Il faut les deux, pas l'une des deux.
        dernierT = -1;
        accumulateur = 0;
      }
      o.surPause?.(v);
    },
    mesurer(nbImages: number): Promise<Mesure> {
      if (releve !== null) return Promise.reject(new Error('mesure déjà en cours'));
      releve = new Float64Array(Math.max(1, nbImages | 0));
      releveN = 0;
      return new Promise<Mesure>((resoudre) => {
        releveFin = resoudre;
      });
    },
    get noImage(): number {
      return noImage;
    },
  };

  return boucle;
}
