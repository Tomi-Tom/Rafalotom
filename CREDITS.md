# Crédits

Rafalotom engendre tout son visuel par code : aucune image, aucun sprite,
aucune police de fichier. Le son suit la même règle pour ses six bruitages,
synthétisés en Web Audio (`packages/client/src/audio/bruitages.ts`).

Une exception, documentée ici comme partout ailleurs dans le dépôt :

## Musique

**« Mars »**, extraite de *NES Shooter Music (5 tracks, 3 jingles)*, par
**SketchyLogic** (OpenGameArt).
Licence : **CC0 1.0 — domaine public**. Aucun crédit n'est requis ; il est
donné ici par traçabilité.
Page : <https://opengameart.org/content/nes-shooter-music-5-tracks-3-jingles>
Texte de la licence : <http://creativecommons.org/publicdomain/zero/1.0/>

Fichiers livrés : `packages/client/public/musique/mars.opus` (Opus 56 kbit/s
mono) et `mars.m4a` (AAC 80 kbit/s mono, repli pour les Safari antérieurs à
17.5). Détails du format et du chargement différé : voir l'en-tête de
`packages/client/src/audio/musique.ts`.
