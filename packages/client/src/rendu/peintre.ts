/**
 * L'implémentation de `Peintre` sur PixiJS.
 *
 * Le pari de l'arbitrage A1 est ici, en une ligne : **un quadrilatère coloré et
 * tourné, en Pixi, *est* un sprite** — texture blanche unitaire, `width`,
 * `height`, `rotation`, `tint`. Le disque aussi, avec une texture de disque
 * blanc engendrée une fois. Les deux vivent dans la **même** `TextureSource`,
 * donc le lot de dessin ne se vide jamais sur un changement de texture : il ne
 * se vide que sur le changement de mode de fusion, posé une fois par couche.
 *
 * Ce que ce fichier ne fait pas, et ne fera jamais : trier, calculer une
 * position monde, décider d'une couleur, allouer quoi que ce soit par image.
 * La liste arrive déjà en pixels d'écran entiers, caméra soustraite, dans
 * l'ordre de dessin. Le rendu obéit.
 */

import { Container, Rectangle, Sprite, Texture, TextureSource, WebGLRenderer } from 'pixi.js';

import type { ListeDessin, Peintre } from '../../../engine/src/contrat';
import { COUCHE, FORME, NB_COUCHES } from '../../../engine/src/contrat';
import { IDENTIFIANT } from '../../../engine/src/nom';
import { HAUTEUR_ECRAN, LARGEUR_ECRAN } from '../../../engine/src/reglages';

import { calculerCadrage } from './echelle';
import { PALETTE } from './palette';
import { secousse } from './secousse';

// ─── Les angles ─────────────────────────────────────────────────────────────

/**
 * L'angle du contrat est en 1/256 de tour. La table est calculée une fois : un
 * `Math.sin` par sprite et par image, c'est quinze mille appels par seconde pour
 * une valeur qui ne prend que 256 formes.
 */
const NB_ANGLES = 256; // check-reglages: le contrat compte les angles en 1/256 de tour, ce n'est pas l'unité Q24.8

const ANGLES = new Float32Array(NB_ANGLES);
for (let a = 0; a < NB_ANGLES; a++) ANGLES[a] = (a * Math.PI * 2) / NB_ANGLES;

// ─── L'atlas minuscule ──────────────────────────────────────────────────────

const TAILLE_DISQUE = 64;
const TAILLE_CARRE = 8;
const ATLAS_L = 80; // check-reglages: 64 px de disque + la marge du carré, sans rapport avec la zone morte de caméra
const ATLAS_H = 64;

/**
 * Deux formes, un seul canevas, donc une seule `TextureSource`.
 *
 * Le disque est peint gros (64 px) puis réduit par le sprite : un disque de
 * 6 px à l'écran reste rond, là où un disque peint à 6 px serait une croix.
 * L'écart de padding entre les deux régions évite que le filtrage de bord du
 * carré n'aille mordre dans le disque.
 */
function construireSource(): TextureSource {
  const canevas = document.createElement('canvas');
  canevas.width = ATLAS_L;
  canevas.height = ATLAS_H;
  const ctx = canevas.getContext('2d');
  if (!ctx) throw new Error('rendu : contexte 2D indisponible pour l’atlas');

  // Blanc, et ce n'est pas une couleur : `tint` est un produit, et le blanc en
  // est l'élément neutre. La couleur, elle, vient toujours de la palette.
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(TAILLE_DISQUE / 2, TAILLE_DISQUE / 2, TAILLE_DISQUE / 2 - 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(ATLAS_L - TAILLE_CARRE - 4, 4, TAILLE_CARRE, TAILLE_CARRE);

  const source = Texture.from(canevas).source;
  // Nearest : c'est ce qui fait la différence entre du pixel art et une photo
  // floue de pixel art. Le CSS `image-rendering: pixelated` fait la moitié du
  // travail, celle-ci fait l'autre.
  source.scaleMode = 'nearest';
  // L'étiquette se dérive du nom de travail : il vit dans `engine/src/nom.ts` et
  // nulle part ailleurs, pour que le jour où il change coûte une ligne.
  source.label = `${IDENTIFIANT}-formes`;
  return source;
}

// ─── Le peintre ─────────────────────────────────────────────────────────────

/**
 * Ce que le client expose en plus du contrat.
 *
 * `poserSecousse` existe parce que le contrat ne transporte ni caméra ni
 * traumatisme jusqu'au peintre : le tremblement est une affaire de client, il
 * entre donc par une porte de client.
 */
export interface PeintreRendu extends Peintre {
  poserSecousse(traumatisme: number, noImage: number): void;
  redimensionner(): void;
  detruire(): void;
  readonly stats: { sprites: number; couches: number };
}

/** Croissance des bassins par blocs : ni un sprite à la fois, ni tout d'un coup. */
const BLOC = 32;

class PeintrePixi implements PeintreRendu {
  readonly stats = { sprites: 0, couches: NB_COUCHES };

  private readonly hote: HTMLElement;
  private readonly rendu: WebGLRenderer;
  private readonly racine = new Container();
  private readonly conteneurs: Container[] = [];
  private readonly bassins: Sprite[][] = [];
  /** Nombre de sprites visibles à l'image précédente, par couche. */
  private readonly visiblesAvant = new Int32Array(NB_COUCHES);
  private readonly texQuad: Texture;
  private readonly texDisque: Texture;
  private readonly decalageSecousse = new Int32Array(2);
  private traumatisme = 0;
  private noImage = 0;
  private observateur: ResizeObserver | null = null;
  private detruit = false;

  constructor(hote: HTMLElement, rendu: WebGLRenderer, source: TextureSource) {
    this.hote = hote;
    this.rendu = rendu;

    this.texDisque = new Texture({ source, frame: new Rectangle(0, 0, TAILLE_DISQUE, TAILLE_DISQUE) });
    this.texQuad = new Texture({
      source,
      frame: new Rectangle(ATLAS_L - TAILLE_CARRE - 4, 4, TAILLE_CARRE, TAILLE_CARRE),
    });

    // Douze conteneurs, dans l'ordre de dessin, et cet ordre ne change jamais.
    // On ne trie pas : l'ordre d'émission des commandes *est* l'ordre de dessin,
    // et trier six cents éléments par image serait un coût offert.
    for (let c = 0; c < NB_COUCHES; c++) {
      const conteneur = new Container();
      conteneur.sortableChildren = false;
      // Le mode de fusion se pose **une fois**, ici, sur le conteneur : les
      // sprites héritent (`localBlendMode === 'inherit'` par défaut en Pixi 8).
      // Écrire `sprite.blendMode` dans le chemin chaud viderait le lot à chaque
      // sprite — le pire cas de rendu, et il devient structurellement
      // impossible s'il n'existe aucun endroit où l'écrire.
      if (c === COUCHE.effets) conteneur.blendMode = 'add';
      this.racine.addChild(conteneur);
      this.conteneurs.push(conteneur);
      this.bassins.push([]);
    }

    this.rendu.canvas.style.position = 'absolute';
    this.rendu.canvas.style.imageRendering = 'pixelated';
    this.rendu.canvas.style.display = 'block';
    hote.appendChild(this.rendu.canvas);

    this.redimensionner();
    this.observateur = new ResizeObserver(() => this.redimensionner());
    this.observateur.observe(hote);
  }

  /**
   * Le traumatisme est publié par la simulation, le décalage qu'il produit
   * appartient au client et ne remonte jamais.
   */
  poserSecousse(traumatisme: number, noImage: number): void {
    this.traumatisme = traumatisme;
    this.noImage = noImage;
  }

  /* CHEMIN CHAUD — aucune allocation en dessous de cette ligne. */
  peindre(liste: ListeDessin): void {
    if (this.detruit) return;

    secousse(this.traumatisme, this.noImage, this.decalageSecousse);
    const secX = this.decalageSecousse[0]!;
    const secY = this.decalageSecousse[1]!;

    const nb = liste.nb;
    let total = 0;

    for (let c = 0; c < NB_COUCHES; c++) {
      let debut = liste.debutCouche[c]!;
      let fin = c + 1 < NB_COUCHES ? liste.debutCouche[c + 1]! : nb;
      if (debut > nb) debut = nb;
      if (fin > nb) fin = nb;

      // L'interface est en coordonnées écran : ni caméra, ni tremblement. Un HUD
      // qui tremble avec l'explosion est illisible au moment précis où le joueur
      // a besoin de lire ses points de vie.
      const dx = c === COUCHE.interface ? 0 : secX;
      const dy = c === COUCHE.interface ? 0 : secY;

      const bassin = this.bassins[c]!;
      const conteneur = this.conteneurs[c]!;
      let j = 0;

      for (let i = debut; i < fin; i++, j++) {
        if (j >= bassin.length) this.agrandir(bassin, conteneur);
        const s = bassin[j]!;

        s.texture = liste.forme[i] === FORME.disque ? this.texDisque : this.texQuad;

        const l = liste.largeur[i]!;
        const h = liste.hauteur[i]!;
        // Le pivot est le centre de l'arête haute (contrat) : l'ancre vaut donc
        // (0,5 ; 0) et la position se décale d'une demi-largeur.
        //
        // **La demi-largeur est exacte, pas tronquée.** Elle l'a été (`l >> 1`),
        // au motif qu'« une position à virgule se voit toujours » — et c'était
        // l'inverse : avec la troncature, le sprite d'une commande de largeur
        // impaire s'étend sur `[x − 0,5 ; x + l − 0,5]`, donc son **bord** tombe
        // à virgule et se retrouve étalé sur deux colonnes à l'échelle ×6. Le
        // défaut ne se voyait pas sur un pantin, dont les membres sont larges et
        // tournés ; il crève l'œil sur du texte de 3×5, où les colonnes d'un
        // pixel constituent l'essentiel du dessin. Avec la demi-largeur exacte,
        // c'est le **centre** qui tombe à virgule et les deux bords qui tombent
        // juste — ce qui est le seul des deux qui compte à l'écran.
        s.x = liste.x[i]! + l / 2 + dx;
        s.y = liste.y[i]! + dy;
        s.width = l;
        s.height = h;
        s.rotation = ANGLES[liste.angle[i]! & 255]!;
        s.tint = PALETTE[liste.couleur[i]!]!;
        s.alpha = liste.alpha[i]! * (1 / 255);
        s.visible = true;
      }

      // On ne parcourt jamais tout le bassin : seulement le delta avec l'image
      // précédente. Sur une couche qui garde trois cents sprites au chaud, la
      // différence est de trois cents écritures par image contre zéro.
      for (let k = j; k < this.visiblesAvant[c]!; k++) bassin[k]!.visible = false;
      this.visiblesAvant[c] = j;
      total += j;
    }

    this.stats.sprites = total;
    this.rendu.render(this.racine);
  }
  /* FIN DU CHEMIN CHAUD */

  /**
   * Croissance par blocs de 32, jamais de rétrécissement : un bassin qui rend
   * ses sprites les redemande à l'image suivante, et on aurait payé deux fois.
   */
  private agrandir(bassin: Sprite[], conteneur: Container): void {
    for (let k = 0; k < BLOC; k++) {
      const s = new Sprite(this.texQuad);
      s.anchor.set(0.5, 0);
      s.visible = false;
      conteneur.addChild(s);
      bassin.push(s);
    }
  }

  redimensionner(): void {
    if (this.detruit) return;
    const cadrage = calculerCadrage(this.hote.clientWidth, this.hote.clientHeight);
    const style = this.rendu.canvas.style;
    style.width = `${cadrage.largeurCss}px`;
    style.height = `${cadrage.hauteurCss}px`;
    style.left = `${cadrage.gauche}px`;
    style.top = `${cadrage.haut}px`;
    // `renderer.resize()` n'est **jamais** appelé : le tampon interne reste
    // 320×180 quoi qu'il arrive. Agrandir le tampon donnerait à certains joueurs
    // un champ de vision plus large, c'est-à-dire d'autres règles.
  }

  detruire(): void {
    if (this.detruit) return;
    this.detruit = true;
    this.observateur?.disconnect();
    this.observateur = null;
    const canevas = this.rendu.canvas;
    canevas.parentNode?.removeChild(canevas);
    this.texQuad.source.destroy();
    this.texQuad.destroy();
    this.texDisque.destroy();
    this.rendu.destroy();
  }
}

/**
 * Construit le rendu. **Asynchrone**, et c'est tout le problème.
 *
 * `renderer.init()` l'est en Pixi 8, ce qui fait du `<StrictMode>` de React 19 un
 * piège autrement plus grave que la double boucle `requestAnimationFrame` : le
 * démontage survient *pendant* l'initialisation, et on se retrouve avec deux
 * contextes WebGL vivants dont un orphelin qui garde sa mémoire GPU. L'appelant
 * doit donc tenir un drapeau de vivacité et jeter ce qu'il vient de recevoir si
 * le démontage a eu lieu entre-temps.
 *
 * Aucun singleton de module, pour la même raison : un atlas en variable de
 * module survivrait au démontage et fuirait à chaque remontage.
 */
export async function creerPeintre(hote: HTMLElement): Promise<PeintreRendu> {
  const rendu = new WebGLRenderer();
  await rendu.init({
    width: LARGEUR_ECRAN,
    height: HAUTEUR_ECRAN,
    // Jamais `devicePixelRatio` : la résolution interne est une règle du jeu,
    // pas une propriété de l'écran.
    resolution: 1,
    antialias: false,
    background: 0x000000,
    powerPreference: 'high-performance',
    hello: false,
  });
  return new PeintrePixi(hote, rendu, construireSource());
}
