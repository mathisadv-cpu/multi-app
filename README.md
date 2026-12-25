<div align="center">

<img src="docs/logo.png" width="96" alt="Logo de Multi App">

# Multi App

**YouTube, Netflix, Crunchyroll, Disney+, Prime Video, TikTok et Twitch dans une seule application Windows, codée en Rust.**

[**Télécharger la dernière version**](https://github.com/mathisadv-cpu/multi-app/releases/latest)

<img src="docs/accueil-sombre.png" width="900" alt="Accueil de Multi App en thème sombre, avec un panneau coloré par service">

</div>

## Nouveautés de la version 1.7

La carte graphique améliore les vidéos de YouTube, Twitch, TikTok, Arte et France TV. Tout se règle dans **Réglages**, partie **Image**, et les nouvelles options sont coupées au départ.

- **Images générées (« frame gen »)** : une vidéo contient souvent 24, 30 ou 60 images par seconde. L'app suit le mouvement entre deux images et crée celles qui manquent, pour des mouvements beaucoup plus fluides. Au choix : 60, 120 ou 240 images/s, ou ×2 à ×8, dans la limite de ton écran. L'image peut se dégrader un peu autour des objets rapides, et elle arrive avec une image de retard sur le son.
- **Upscaler par IA** : un petit réseau de neurones redessine les détails fins des vidéos plus petites que ton écran, jusqu'à ×8.
- **Nettoyage** : efface les petits carrés, le bruit et les bandes des vidéos très compressées. Il peut adoucir les détails d'une vidéo déjà propre.
- **4K et 8K affinées** : garde plus de détails quand la vidéo est plus grande que ton écran.

La carte est testée avant l'activation, et l'app réduit le travail toute seule si elle ne suit plus. Les services payants protègent leurs vidéos : ces options n'y agissent pas.

<img src="docs/image.png" alt="Réglages de l'image : upscaler, méthode, netteté, nettoyage, 4K et 8K affinées, images générées">

**Une vidéo en 360p, sans puis avec l'upscaler par IA**

<img src="docs/upscaler.png" alt="Détail d'une vidéo 360p : à gauche l'image d'origine, à droite l'image redessinée par l'IA">

<sub>Image : Big Buck Bunny, © Blender Foundation, [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/)</sub>

## Ce que fait l'app

- **Tout au même endroit** : chaque service s'ouvre dans la fenêtre de l'app, sans passer par ton navigateur. ADN, Arte, France TV, HBO Max, Canal+ et Spotify s'ajoutent depuis les réglages.
- **Recherche** : `Ctrl` + `K`, un titre, et les résultats s'ouvrent sur le service choisi.
- **Mini-lecteur** : la vidéo continue dans un coin de l'écran, au-dessus des autres fenêtres.
- **Ma liste** : l'étoile garde une page, à retrouver sur l'accueil.
- **Minuteur de veille** : tout se met en pause à l'heure choisie.
- **Changement rapide** : un clic ou un raccourci suffit, et la vidéo se met en pause quand tu changes de service. Les services en arrière-plan passent en veille.
- **À ton goût** : ordre des services, zoom et son de chacun, page de démarrage.
- **Belle qualité** : décodage matériel et au choix, 1080p automatique ou la plus haute définition disponible (jusqu'à la 8K) sur YouTube et Twitch. Les services de films et séries voient un écran 8K, mais choisissent eux-mêmes leur définition.
- **Image améliorée par la carte graphique** : upscaler par IA, nettoyage, 4K affinée et images générées jusqu'à 240 par seconde (voir plus haut).
- **Bloqueur de publicités intégré** : il se coupe en un clic dans les réglages.
- **Des thèmes de couleurs** : Violet, Océan, Lagon, Émeraude, Soleil, Braise, Rose et Minuit, en clair, en sombre ou comme Windows.
- **Un accueil vivant** : aurore ou étoiles en arrière-plan, qui s'arrêtent dès qu'un service s'ouvre.
- **Son à régler** : graves, voix, aigus et volume équilibré, avec des rendus tout prêts (Cinéma, Musique, Voix claires, Basses profondes, Nuit). Sur YouTube, Twitch, Arte et France TV.
- **Mises à jour depuis l'app** : quand une nouvelle version sort, un bouton l'installe.

<img src="docs/themes.png" alt="Huit thèmes de couleurs : Violet, Océan, Lagon, Émeraude, Soleil, Braise, Rose et Minuit">

| Thème clair | Réglages |
|---|---|
| <img src="docs/accueil-clair.png" alt="Accueil en thème clair"> | <img src="docs/reglages.png" alt="Page de réglages"> |

## Codée en Rust

Le cœur de l'app est écrit en **Rust** avec [Tauri 2](https://tauri.app) : fenêtres, services, raccourcis, bloqueur et mises à jour. L'interface est en HTML, CSS et JavaScript, sans framework. L'affichage passe par WebView2, déjà présent dans Windows, ce qui garde l'installateur sous les 10 Mo.

Pour compiler l'app toi-même, suis le [guide de développement](docs/DEVELOPPEMENT.md).

## Installation

1. Télécharge le fichier `MultiApp_…_x64-setup.exe` depuis la [dernière version](https://github.com/mathisadv-cpu/multi-app/releases/latest).
2. Lance-le. Il ne demande pas de droits administrateur.
3. Ouvre un service et connecte-toi avec ton compte habituel.

L'installateur n'est pas signé par un éditeur reconnu : Windows peut afficher un avertissement. Clique sur **Informations complémentaires**, puis **Exécuter quand même**.

Il faut Windows 10 ou 11 en 64 bits. L'app a été testée sur Windows 11.

## Raccourcis

| Touches | Action |
|---|---|
| `Ctrl` + `1` à `9` | Ouvrir un service |
| `Ctrl` + `K` | Chercher |
| `Ctrl` + `M` | Mini-lecteur |
| `Ctrl` + `H` | Accueil |
| `Ctrl` + `W` | Fermer le service affiché |
| `F11` | Plein écran |

## Bon à savoir

- Les services payants demandent ton propre abonnement.
- Tu te connectes directement sur le site de chaque service. Multi App ne lit pas et n'enregistre pas tes mots de passe.
- La HD et la 4K des services payants dépendent de ton abonnement et de la protection HDCP de tes écrans. Les réglages indiquent si elle est active.
- Sur Twitch, une publicité retirée peut laisser un court écran d'attente.

## Composants utilisés

- [Rust](https://www.rust-lang.org), [Tauri 2](https://tauri.app) et Microsoft WebView2
- [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home), licence GPLv3, non modifié
- [FidelityFX Super Resolution 1.0](https://github.com/GPUOpen-Effects/FidelityFX-FSR) d'AMD, licence MIT, adapté en WebGL
- [ArtCNN](https://github.com/Artoriuz/ArtCNN), réseau de neurones de João Chrisóstomo, licence MIT, adapté en WebGL
- [TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions), licence MIT

## Licence

Le code de Multi App est sous [licence MIT](LICENSE). Les composants ci-dessus gardent leur propre licence, et les logos des services n'en font pas partie.

---

Créée par [mathisadv-cpu](https://github.com/mathisadv-cpu) avec [Claude Code](https://claude.com/claude-code).

Projet personnel non officiel, sans lien avec les services cités. Les noms et logos appartiennent à leurs propriétaires.
