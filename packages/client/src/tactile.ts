/**
 * Le doigt, vers le mot de seize bits du contrat.
 *
 * Ce fichier est le pendant exact de `clavier.ts` : il observe un matériel — ici
 * un écran tactile — et n'en sort que deux octets, ce qui est tenu et ce qui
 * vient d'être tapoté. **Le moteur n'en sait rien**, et c'est la seule façon de
 * porter le jeu au doigt sans toucher à `packages/engine` : le mot d'entrée est
 * la frontière, elle existe déjà, on s'y branche.
 *
 * ─── Le schéma, et pourquoi celui-là ────────────────────────────────────────
 *
 * Le jeu demande cinq choses : courir, sauter, viser dans huit directions,
 * verrouiller la direction, lancer une grenade. Un téléphone offre deux pouces.
 *
 * — **Pouce gauche : un manche flottant**, qui naît là où le pouce se pose. Il
 *   écrit les quatre bits de croix, donc il pilote à la fois la course et la
 *   visée — exactement comme les flèches du clavier, et pour la même raison :
 *   dans ce jeu, la direction du regard *est* la direction du pavé.
 * — **Pouce droit : TIR, SAUT, GRENADE**, en arc sous le pouce au repos.
 * — **VERROU : un interrupteur, pas un maintien.** C'est la seule décision
 *   vraiment discutable du lot, et elle vient d'une contrainte physique : un
 *   pouce ne tient pas deux boutons. Or le verrou n'a d'intérêt qu'en même temps
 *   que le tir — il fige les pieds et le sens pour que la croix vise librement
 *   les huit secteurs (spécification 03, « le verrouillage de direction »). Le
 *   demander en maintien, c'était le rendre inatteignable en même temps que la
 *   gâchette ; en interrupteur, on l'allume, on tire où l'on veut, on l'éteint.
 *   Il est allumé de façon visible, parce qu'un mode invisible est un piège.
 *
 * ─── Ce qui n'est pas négociable ────────────────────────────────────────────
 *
 * Les huit secteurs font **45 degrés chacun**. Une diagonale plus étroite que
 * les axes ne sort jamais, et le tir en diagonale est ce qui fait le jeu.
 */

import { BIT } from '../../engine/src/contrat';

/**
 * Vrai là où le doigt est le seul pointeur.
 *
 * `(hover: none) and (pointer: coarse)`, et non `maxTouchPoints > 0` : un
 * portable à écran tactile a des points de contact, mais il a aussi un clavier
 * et une souris. Lui poser un manche à l'écran serait une régression.
 */
export function estTactile(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

/**
 * Ce que `clavier.ts` attend d'une source d'appoint : deux octets, comme le
 * clavier lui-même. Rien de plus n'a besoin de traverser la frontière.
 */
export interface SourceAppoint {
  /** Bits tenus à cet instant. */
  maintenu(): number;
  /** Bits tapotés depuis le dernier appel — **consommés** par la lecture. */
  consommerTapotes(): number;
}

export interface Tactile extends SourceAppoint {
  /** Tout relâcher : au voile, à la pause, à la perte de focus. */
  toutRelacher(): void;
  detruire(): void;
}

/** Course utile du pouce, en pixels CSS. Le disque dessiné est plus petit. */
const RAYON = 48;

/** Fraction du rayon sous laquelle on ne demande rien. */
const ZONE_MORTE_MANCHE = 0.26;

/**
 * Sinus de 22,5 degrés. C'est ce nombre qui donne huit secteurs égaux : chaque
 * direction, axe comme diagonale, couvre 45 degrés. Le baisser élargirait les
 * axes au détriment des diagonales, et tuerait la visée à huit directions.
 */
const OCTANT = 0.3826;

/** Une secousse au geste, jamais plus. Le mobile vibre pour signaler. */
function vibrer(ms: number): void {
  if (typeof window === 'undefined') return;
  // Qui coupe l'animation coupe aussi la vibration : c'est la même préférence.
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(ms);
  } catch {
    // Certains navigateurs lèvent si la page n'a pas le focus. Une haptique
    // ratée n'est pas une erreur à remonter.
  }
}

/** Un bouton rond : boîte transparente, disque dessiné en retrait. */
function creerBouton(classe: string, libelle: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `tactile__bouton ${classe}`;
  b.tabIndex = -1;
  b.setAttribute('aria-hidden', 'true');
  const texte = document.createElement('span');
  texte.className = 'tactile__libelle';
  texte.textContent = libelle;
  b.append(texte);
  return b;
}

/**
 * Pose les commandes tactiles dans `hote` et rend la source d'entrée.
 *
 * Rend `null` sur un appareil non tactile : l'appelant n'a alors rien à monter,
 * et le clavier comme la manette continuent exactement comme avant.
 */
export function creerTactile(hote: HTMLElement): Tactile | null {
  if (!estTactile()) return null;

  let maintenu = 0;
  let tapotes = 0;
  let verrou = false;

  const calque = document.createElement('div');
  calque.className = 'tactile';

  const zone = document.createElement('div');
  zone.className = 'tactile__zone';
  const socle = document.createElement('div');
  socle.className = 'tactile__socle';
  const pommeau = document.createElement('div');
  pommeau.className = 'tactile__pommeau';
  socle.append(pommeau);
  zone.append(socle);

  const grappe = document.createElement('div');
  grappe.className = 'tactile__grappe';
  const bTir = creerBouton('tactile__bouton--tir', 'TIR');
  const bSaut = creerBouton('tactile__bouton--saut', 'SAUT');
  const bGrenade = creerBouton('tactile__bouton--grenade', 'GREN');
  const bVerrou = creerBouton('tactile__bouton--verrou', 'VERR');
  grappe.append(bVerrou, bGrenade, bSaut, bTir);

  calque.append(zone, grappe);
  hote.append(calque);

  /* ── Le manche ── */

  let doigtManche = -1;
  let baseX = 0;
  let baseY = 0;

  const MASQUE_CROIX = (1 << BIT.droite) | (1 << BIT.gauche) | (1 << BIT.haut) | (1 << BIT.bas);

  function lacherCroix(): void {
    maintenu &= ~MASQUE_CROIX;
  }

  function poserCroix(dx: number, dy: number): void {
    const distance = Math.sqrt(dx * dx + dy * dy);
    const bride = Math.min(distance, RAYON);
    const nx = distance > 0 ? dx / distance : 0;
    const ny = distance > 0 ? dy / distance : 0;
    pommeau.style.transform = `translate(${nx * bride}px, ${ny * bride}px)`;

    lacherCroix();
    if (distance < RAYON * ZONE_MORTE_MANCHE) return;
    // Jamais deux directions opposées : le mot n'en verrait de toute façon que
    // `VISEE_CONSERVEE`, et le joueur croirait que sa visée s'est bloquée.
    if (nx > OCTANT) maintenu |= 1 << BIT.droite;
    else if (nx < -OCTANT) maintenu |= 1 << BIT.gauche;
    if (ny < -OCTANT) maintenu |= 1 << BIT.haut;
    else if (ny > OCTANT) maintenu |= 1 << BIT.bas;
  }

  zone.addEventListener('touchstart', (e) => {
    e.preventDefault();
    if (doigtManche !== -1) return;
    const d = e.changedTouches[0]!;
    doigtManche = d.identifier;
    // Le manche naît sous le pouce. Un manche fixe oblige à viser une cible
    // qu'on ne regarde pas — or on regarde le jeu, pas ses commandes.
    baseX = d.clientX;
    baseY = d.clientY;
    socle.style.left = `${baseX}px`;
    socle.style.top = `${baseY}px`;
    socle.classList.add('est-vif');
    vibrer(8);
  }, { passive: false });

  /* ── Les boutons ── */

  const tenus = new Map<number, HTMLElement>();

  /**
   * Un bouton tactile répond à l'appui, jamais au relâchement, et il ne laisse
   * pas le navigateur synthétiser un clic — celui-ci arriverait après coup et
   * tirerait une seconde fois.
   */
  function brancher(bouton: HTMLElement, bit: number, interrupteur = false): void {
    bouton.addEventListener('touchstart', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const d = e.changedTouches[0]!;
      tenus.set(d.identifier, bouton);
      bouton.classList.add('est-enfonce');
      vibrer(interrupteur ? 14 : 10);
      if (interrupteur) {
        verrou = !verrou;
        if (verrou) maintenu |= 1 << bit;
        else maintenu &= ~(1 << bit);
        bouton.classList.toggle('est-allume', verrou);
        return;
      }
      maintenu |= 1 << bit;
      // Le bit tapoté couvre l'appui plus court qu'un pas de simulation : à
      // 144 Hz la boucle consomme deux à trois pas par image, et un saut posé
      // puis retiré entre deux pas disparaîtrait purement et simplement.
      tapotes |= 1 << bit;
    }, { passive: false });

    const fin = (e: TouchEvent): void => {
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const d = e.changedTouches[i]!;
        if (tenus.get(d.identifier) !== bouton) continue;
        tenus.delete(d.identifier);
        bouton.classList.remove('est-enfonce');
        // L'interrupteur garde son état : c'est tout ce qui le distingue.
        if (!interrupteur) maintenu &= ~(1 << bit);
      }
    };
    bouton.addEventListener('touchend', fin);
    bouton.addEventListener('touchcancel', fin);
  }

  brancher(bTir, BIT.tir);
  brancher(bSaut, BIT.saut);
  brancher(bGrenade, BIT.grenade);
  brancher(bVerrou, BIT.verrou, true);

  /* ── Le suivi, au niveau de la fenêtre ── */
  //
  // Un pouce qui glisse hors de sa zone, ou par-dessus un bouton, doit garder la
  // main sur ce qu'il a commencé. Suivre le geste sur l'élément d'origine le
  // perdrait en route, et le personnage resterait à courir.

  function surDeplacement(e: TouchEvent): void {
    if (doigtManche === -1) return;
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const d = e.changedTouches[i]!;
      if (d.identifier !== doigtManche) continue;
      poserCroix(d.clientX - baseX, d.clientY - baseY);
    }
  }

  function surFin(e: TouchEvent): void {
    for (let i = 0; i < e.changedTouches.length; i += 1) {
      const d = e.changedTouches[i]!;
      if (d.identifier !== doigtManche) continue;
      doigtManche = -1;
      lacherCroix();
      socle.classList.remove('est-vif');
      pommeau.style.transform = '';
    }
  }

  window.addEventListener('touchmove', surDeplacement, { passive: false });
  window.addEventListener('touchend', surFin);
  window.addEventListener('touchcancel', surFin);

  const tactile: Tactile = {
    maintenu(): number {
      return maintenu;
    },
    consommerTapotes(): number {
      const t = tapotes;
      tapotes = 0;
      return t;
    },
    toutRelacher(): void {
      maintenu = 0;
      tapotes = 0;
      verrou = false;
      doigtManche = -1;
      socle.classList.remove('est-vif');
      pommeau.style.transform = '';
      bVerrou.classList.remove('est-allume');
      for (const b of tenus.values()) b.classList.remove('est-enfonce');
      tenus.clear();
    },
    detruire(): void {
      window.removeEventListener('touchmove', surDeplacement);
      window.removeEventListener('touchend', surFin);
      window.removeEventListener('touchcancel', surFin);
      calque.remove();
    },
  };
  return tactile;
}
