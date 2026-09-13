# Rafalotom

Un run-and-gun en navigateur : on court vers la droite, on saute, on tire dans
huit directions, on lance des grenades. Solo, hors ligne, soixante images par
seconde.

**État : prototype vertical.** Un couloir, un personnage complet, une arme, deux
archétypes d'ennemis. Ni boss, ni véhicule, ni coopération, ni une ligne de
réseau. Le prototype ne cherche pas à être un jeu — il cherche à répondre à une
seule question, **« est-ce agréable ? »**, en sept jours.

*Rafalotom est un nom de travail, inventé. Il n'existe qu'à un seul endroit du
code, et un script le vérifie.*

## Ce que ce jeu a de différent

Les huit autres jeux de la collection sont au tour par tour et pilotés par les
évènements : ils réagissent à ce que fait un joueur. Celui-ci simule un monde
soixante fois par seconde, qu'on touche à la manette ou non. C'est un changement
de nature, pas de degré, et presque toutes les décisions techniques en découlent.

| | |
|---|---|
| Boucle | Pas fixe 1/60, accumulateur borné à 5 pas, `pas(sim, entrees)` **sans `dt`** |
| Arithmétique | Virgule fixe **Q24.8** sur `Int32Array` — `1,0 px = 256` |
| Interdits | `sin cos tan atan2 pow exp log`, vérifié par script. Des tables à la place |
| Rendu | **PixiJS v8 en rendu seul.** Il ne possède ni la boucle, ni l'état, ni le temps |
| Frontière | Une liste de dessin **géométrique** entre la simulation et Pixi |
| Résolution | 320×180, mise à l'échelle par multiples entiers |
| Art | **Engendré par code** : pantin géométrique articulé, tables d'angles. Zéro fichier d'illustration |
| Audio | Six bruitages synthétisés en Web Audio, plus une piste musicale CC0 (chargée seulement après le premier geste — voir CREDITS.md) |
| Déterminisme | Tout l'état simulé dans un seul `Int32Array`, générateur pseudo-aléatoire compris |

Zéro octet d'illustration en réseau : tout le visuel est calculé au montage.
Le son l'est presque tout entier — les six bruitages sont synthétisés — à
l'exception d'une piste musicale sous licence libre, chargée en différé (voir
CREDITS.md).

## Les paquets

| Paquet | Ce qu'il contient |
|---|---|
| `packages/engine` | La simulation. TypeScript pur, testé, **aucune dépendance à un hôte** — ni DOM, ni Node, ni Pixi |
| `packages/client` | Vite, React 19, PixiJS. Il dessine et il écoute la manette. Il ne décide rien |

Pas de `server` : le prototype est hors ligne.

## La conception

Douze rapports d'audit, puis sept spécifications écrites en parallèle. Elles se
contredisaient sur quinze points ; ils sont tranchés.

| Document | |
|---|---|
| [`docs/conception/00-arbitrages.md`](docs/conception/00-arbitrages.md) | **Commencer par là.** Ce qui a été tranché, et pourquoi. Prime sur tout le reste |
| `docs/conception/01` à `07` | Les spécifications par domaine : ossature, simulation, personnage, pantin, ennemis, rendu, plan |
| [`../docs/run-and-gun/`](../docs/run-and-gun/) | L'audit qui les précède : douze angles, les mesures, les points d'abandon |

Les valeurs de réglage vivent dans **un seul fichier**,
`packages/engine/src/reglages.ts`, et `npm run check:reglages` échoue si l'une
d'elles réapparaît ailleurs.

## Commandes

```sh
npm install
npm run dev        # le client, sur le port 5173
npm test           # la simulation, sans navigateur
npm run check      # types, pureté, réglages, tests, build, poids
```

## Le cadre juridique

Les mécaniques, règles et procédures d'un jeu ne sont pas protégeables : on peut
étudier et réimplémenter le fonctionnement d'un run-and-gun aussi fidèlement
qu'on veut. Le nom, les personnages, les sprites, les décors, les musiques et le
texte des écrans le sont, et sont donc hors de question.

**Aucune ressource n'est empruntée.** Tout ce qui s'affiche et tout ce qui
s'entend est calculé par le code de ce dépôt.
