<div align="center">

<img src="docs/logo.png" width="96" alt="Logo de Rust Multi App">

# Rust Multi App

**YouTube, Netflix, Crunchyroll, Disney+, Prime Video, TikTok et Twitch dans une seule application, pour Windows (codée en Rust) et pour téléphone Android.**

[**Télécharger pour Windows ou Android**](https://github.com/mathisadv-cpu/multi-app/releases/latest)

<img src="docs/accueil-sombre.png" width="900" alt="Accueil de Rust Multi App en thème sombre, avec un panneau coloré par service">

</div>

## Nouveautés de la version 2.1

- **Regarder avec ses amis** : un salon où tout le monde voit la même chose au même moment, avec discussion et vocal (voir plus bas).
- **Économie d'énergie** : une option qui ferme les services inutilisés, allège l'IA et réduit la mémoire graphique.

## Regarder avec ses amis

<img src="docs/salon.png" width="900" alt="Volet des amis à droite de l'accueil : deux personnes dans le salon, et leur discussion">

1. Clique sur le bouton des amis, en haut de la fenêtre, et choisis un pseudo.
2. Échangez un code, une seule fois, pour vous ajouter en amis.
3. Invite un ami d'un clic, quand vos deux apps sont ouvertes.

- **Tout se lance pour tout le monde** : quelqu'un ouvre un service ou une vidéo, et la même page s'ouvre chez les autres. Lecture, pause et avances sont synchronisées, et n'importe qui peut prendre la main. Sur les directs, seule la page est partagée.
- **Discussion** : messages, emojis, et GIF ou images depuis ton PC.
- **Vocal** : pour tout le salon, jusqu'à 8 personnes.
- **Chacun son compte** : l'app synchronise la lecture, elle ne partage ni l'image ni les abonnements. Chaque personne a besoin d'un accès au service.
- **Sans serveur à nous** : les apps se parlent en direct, de façon chiffrée, avec [iroh](https://www.iroh.computer). Ses relais publics servent à se trouver et prennent le relais si la liaison directe échoue. Tes amis peuvent techniquement voir ton adresse internet.

La synchronisation a été testée sur YouTube. Les services payants n'ont pas pu être essayés : elle peut y être moins précise, surtout si une publicité passe chez une seule personne. Sur la version téléphone, le salon n'existe pas encore.

## La version téléphone

Les mêmes services dans une app Android, avec le vrai uBlock Origin.

<img src="docs/telephone.png" width="820" alt="Rust Multi App sur téléphone : accueil, Ma liste et réglages en thème clair">

- **Tous les services** de la version Windows, avec la recherche, Ma liste et le minuteur de veille.
- **Bloqueur de publicités** : uBlock Origin, installé depuis le site de Mozilla au premier démarrage, plus le script pour Twitch.
- **Qualité au choix** sur YouTube et Twitch, jusqu'à la plus haute disponible. Si le téléphone n'arrive pas à suivre sur YouTube, l'app descend d'un cran.
- **Mini-lecteur** : quitte l'app pendant une vidéo en plein écran, elle continue dans un coin.
- **Films et séries** : si l'app officielle de Netflix, Disney+ ou d'un autre service payant est installée, elle s'ouvre directement, car elle a une meilleure image. Sinon le site s'ouvre dans Rust Multi App. Ce choix se change dans les réglages.
- **Thèmes** sombre, clair ou comme le téléphone, avec les huit couleurs.

Le salon entre amis, l'upscaler, les images générées et l'égaliseur restent réservés à Windows.

## L'image, améliorée par la carte graphique

Sur Windows, l'app améliore les vidéos de YouTube, Twitch, TikTok, Arte et France TV. Tout se règle dans **Réglages**, partie **Image**.

- **Images générées (« frame gen »)** : une vidéo contient souvent 24, 30 ou 60 images par seconde. L'app suit le mouvement entre deux images et crée celles qui manquent, pour des mouvements beaucoup plus fluides. Au choix : 60, 120 ou 240 images/s, ou ×2 à ×8, dans la limite de ton écran. L'image peut se dégrader un peu autour des objets rapides, et elle arrive avec une image de retard sur le son.
- **Upscaler par IA** : un petit réseau de neurones redessine les détails fins des vidéos plus petites que ton écran, jusqu'à ×8.
- **Puissance de l'IA** : trois tailles de réseau selon ta carte graphique. En automatique, l'app prend pour chaque vidéo la plus grosse qui tient, en gardant de la marge.
- **IA selon la vidéo** : un réseau pour les dessins animés, un autre pour les vidéos filmées et compressées. L'app peut choisir toute seule, d'après le titre et les mots-clés de la vidéo.
- **Détails sur plusieurs images** : l'upscaler réutilise les détails des images précédentes, remis en place selon le mouvement. L'image est plus stable et scintille moins, l'effet reste discret. Une légère traînée peut apparaître derrière les objets très rapides.
- **Images générées par IA** : un petit réseau choisit le bon mouvement pour chaque point de l'image. Il y a moins de défauts autour des objets rapides, mais la carte graphique travaille plus.
- **Nettoyage** : efface les petits carrés, le bruit et les bandes des vidéos très compressées. Il peut adoucir les détails d'une vidéo déjà propre.
- **Meilleure source** : à définition égale, YouTube envoie la version la moins compressée, ou le « 1080p Premium » avec l'abonnement.
- **4K et 8K affinées** : garde plus de détails quand la vidéo est plus grande que ton écran.

La carte est testée avant l'activation, et l'app réduit le travail toute seule si elle ne suit plus. Les services payants protègent leurs vidéos : ces options n'y agissent pas.

<img src="docs/image.png" alt="Réglages de l'image : upscaler, méthode, puissance de l'IA, IA selon la vidéo, détails sur plusieurs images, netteté, nettoyage, 4K et 8K affinées, images générées">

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
- **Mémoire ménagée** : les améliorations d'image travaillent par petites bandes, et un service masqué rend la mémoire dont il n'a plus besoin.
- **Économie d'énergie** : ferme les services masqués depuis 10 minutes et les rouvre à la même page, passe l'IA en légère, coupe les images générées et calcule avec moins de mémoire.
- **Accélération matérielle au choix** : coupée, le processeur et la RAM remplacent la carte graphique dans toute l'app. Utile si sa mémoire est déjà prise.
- **Son à régler** : graves, voix, aigus et volume équilibré, avec des rendus tout prêts (Cinéma, Musique, Voix claires, Basses profondes, Nuit). Sur YouTube, Twitch, Arte et France TV.
- **Mises à jour depuis l'app** : quand une nouvelle version sort, un bouton l'installe.

<img src="docs/themes.png" alt="Huit thèmes de couleurs : Violet, Océan, Lagon, Émeraude, Soleil, Braise, Rose et Minuit">

| Thème clair | Réglages |
|---|---|
| <img src="docs/accueil-clair.png" alt="Accueil en thème clair"> | <img src="docs/reglages.png" alt="Page de réglages"> |

## Codée en Rust

Le cœur de l'app est écrit en **Rust** avec [Tauri 2](https://tauri.app) : fenêtres, services, raccourcis, bloqueur et mises à jour. L'interface est en HTML, CSS et JavaScript, sans framework. L'affichage passe par WebView2, déjà présent dans Windows, ce qui garde l'installateur autour de 12 Mo.

La version Android, dans le dossier `android`, est en Java. Elle utilise GeckoView, le moteur de Firefox, car il accepte uBlock Origin.

Pour compiler l'app toi-même, suis le [guide de développement](docs/DEVELOPPEMENT.md).

## Installation

### Windows

1. Télécharge le fichier `RustMultiApp_…_x64-setup.exe` depuis la [dernière version](https://github.com/mathisadv-cpu/multi-app/releases/latest).
2. Lance-le. Il ne demande pas de droits administrateur.
3. Ouvre un service et connecte-toi avec ton compte habituel.

L'installateur n'est pas signé par un éditeur reconnu : Windows peut afficher un avertissement. Clique sur **Informations complémentaires**, puis **Exécuter quand même**.

Il faut Windows 10 ou 11 en 64 bits. L'app a été testée sur Windows 11.

### Android

1. Sur ton téléphone, ouvre la [dernière version](https://github.com/mathisadv-cpu/multi-app/releases/latest) et télécharge `RustMultiApp_…_android.apk` (environ 95 Mo).
2. Ouvre le fichier. Android demande d'autoriser l'installation depuis ton navigateur : accepte pour cette fois.
3. Lance Rust Multi App en étant connecté à Internet : le bloqueur s'installe à ce moment-là.

Il faut Android 8 ou plus et un processeur 64 bits (ARM). L'app a été testée sur un téléphone simulé sous Android 16.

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
- Tu te connectes directement sur le site de chaque service. Rust Multi App ne lit pas et n'enregistre pas tes mots de passe.
- La HD et la 4K des services payants dépendent de ton abonnement et de la protection HDCP de tes écrans. Les réglages indiquent si elle est active.
- Sur Twitch, une publicité retirée peut laisser un court écran d'attente.

## Composants utilisés

- [Rust](https://www.rust-lang.org), [Tauri 2](https://tauri.app) et Microsoft WebView2
- [iroh](https://github.com/n0-computer/iroh), licence MIT ou Apache 2.0, pour la liaison entre amis
- [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home), licence GPLv3, non modifié
- [FidelityFX Super Resolution 1.0](https://github.com/GPUOpen-Effects/FidelityFX-FSR) d'AMD, licence MIT, adapté en WebGL
- [ArtCNN](https://github.com/Artoriuz/ArtCNN), réseau de neurones de João Chrisóstomo, licence MIT, adapté en WebGL. Les réseaux pour vidéos filmées et pour les images générées sont entraînés pour Rust Multi App
- Films d'entraînement : *Tears of Steel* et *Spring*, © Blender Foundation, [CC BY](https://creativecommons.org/licenses/by/4.0/) ; *Sita Sings the Blues* de Nina Paley, CC0 ; séquences de test de Taurus Media Technik, sans restriction
- [GeckoView](https://mozilla.github.io/geckoview/) de Mozilla, licence MPL 2.0, et [uBlock Origin](https://github.com/gorhill/uBlock), licence GPLv3, sur Android
- [TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions), licence MIT

## Licence

Le code de Rust Multi App est sous [licence MIT](LICENSE). Les composants ci-dessus gardent leur propre licence, et les logos des services n'en font pas partie.

---

Créée par [mathisadv-cpu](https://github.com/mathisadv-cpu) avec [Claude Code](https://claude.com/claude-code).

Projet personnel non officiel, sans lien avec les services cités. Les noms et logos appartiennent à leurs propriétaires.
