<div align="center">

<img src="docs/logo.png" width="96" alt="Logo de Multi App">

# Multi App

**YouTube, Netflix, Crunchyroll, Disney+, Prime Video, TikTok et Twitch dans une seule application Windows.**

[**Télécharger la dernière version**](https://github.com/mathisadv-cpu/multi-app/releases/latest)

<img src="docs/accueil-sombre.png" width="900" alt="Accueil de Multi App en thème sombre, avec un panneau coloré par service">

</div>

## Ce que fait l'app

- **Tout au même endroit** : chaque service s'ouvre dans la fenêtre de l'app, sans passer par ton navigateur.
- **Changement rapide** : un clic ou un raccourci suffit, et la vidéo se met en pause quand tu changes de service.
- **Belle qualité** : décodage matériel et meilleure définition demandée automatiquement sur YouTube et Twitch.
- **Bloqueur de publicités intégré** : il se coupe en un clic dans les réglages.
- **Thème clair, sombre ou comme Windows**.
- **Mises à jour depuis l'app** : quand une nouvelle version sort, un bouton l'installe.

| Thème clair | Réglages |
|---|---|
| <img src="docs/accueil-clair.png" alt="Accueil en thème clair"> | <img src="docs/reglages.png" alt="Page de réglages"> |

## Installation

1. Télécharge le fichier `MultiApp_…_x64-setup.exe` depuis la [dernière version](https://github.com/mathisadv-cpu/multi-app/releases/latest).
2. Lance-le. Il ne demande pas de droits administrateur.
3. Ouvre un service et connecte-toi avec ton compte habituel.

L'installateur n'est pas signé par un éditeur reconnu : Windows peut afficher un avertissement. Clique sur **Informations complémentaires**, puis **Exécuter quand même**.

Il faut Windows 10 ou 11 en 64 bits. L'app a été testée sur Windows 11.

## Raccourcis

| Touches | Action |
|---|---|
| `Ctrl` + `1` à `7` | Ouvrir un service |
| `Ctrl` + `H` | Accueil |
| `Ctrl` + `W` | Fermer le service affiché |
| `F11` | Plein écran |

## Bon à savoir

- Les services payants demandent ton propre abonnement.
- Tu te connectes directement sur le site de chaque service. Multi App ne lit pas et n'enregistre pas tes mots de passe.
- Sur Twitch, une publicité retirée peut laisser un court écran d'attente.
- Ce dépôt contient les installateurs, pas le code source de l'app.

## Composants utilisés

- [Tauri](https://tauri.app) (Rust) et Microsoft WebView2
- [uBlock Origin Lite](https://github.com/uBlockOrigin/uBOL-home), licence GPLv3, non modifié
- [TwitchAdSolutions](https://github.com/pixeltris/TwitchAdSolutions), licence MIT

---

Projet personnel non officiel, sans lien avec les services cités. Les noms et logos appartiennent à leurs propriétaires.
