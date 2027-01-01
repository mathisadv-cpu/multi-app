# Développement

Il faut [Rust](https://rustup.rs), les outils de compilation C++ de Microsoft, [Node.js](https://nodejs.org) 22 ou plus et Windows 10 ou 11.

## Créer l'installateur

```powershell
npm install
npm run adblock
npm run build
```

`npm run adblock` télécharge uBlock Origin Lite depuis son dépôt officiel et vérifie son empreinte. Sans clé de signature, `npm run build` crée un installateur normal, sans les fichiers de mise à jour automatique.

Résultat : `src-tauri/target/release/bundle/nsis/Rust Multi App_<version>_x64-setup.exe`

## Créer l'APK Android

Il faut un JDK 17 ou plus (`JAVA_HOME`) et le SDK Android avec la plateforme 37.2. Indique son dossier dans `android/local.properties` :

```properties
sdk.dir=C\:/chemin/vers/sdk
```

```powershell
npm run apk
```

Résultat : `android/app/build/outputs/apk/release/app-release.apk`, pour les téléphones ARM 64 bits. Pour l'émulateur d'un PC : `gradlew.bat -Pabi=x86_64 assembleDebug` dans `android`.

L'APK est signé avec `%USERPROFILE%\.tauri\multi-app-android.jks` et le mot de passe de `multi-app-android.properties`, à côté. Sauvegarde les deux et ne les partage jamais : sans eux, les téléphones refuseront les nouvelles versions. Sans ces fichiers, l'APK est signé avec la clé de debug.

## Publier une mise à jour

1. Augmente `version` dans `src-tauri/tauri.conf.json` et `src-tauri/Cargo.toml`.
2. Lance `npm run adblock` pour embarquer les derniers filtres du bloqueur.
3. Lance `npm run build`, puis `npm run apk`.
4. Lance `npm run release -- notes.md` (le fichier contient les nouveautés) : la version est publiée sur GitHub et les apps installées la proposent au démarrage.

## Où modifier quoi

- `src-tauri/src/services.rs`, `ui/app.js` et `android/…/Service.java` : liste des services (même liste dans les trois).
- `android/app/src/main/java/fr/multiapp/android/` : app Android. `MainActivity` (écrans), `Page` (une page web), `Engine` (moteur et bloqueur), `Updater` (mises à jour), `Ui` (thèmes et dessins).
- `android/app/src/main/assets/multiapp/` : extension interne qui ajoute aux pages les scripts de `src-tauri` et celui du mini-lecteur.
- `src-tauri/src/quality.js` : définition demandée sur YouTube et Twitch (1080p, ou la plus haute disponible) et version la moins compressée.
- `src-tauri/src/screen.js` : annonce un écran 8K aux services de films et séries. Ne contourne ni DRM ni HDCP.
- `src-tauri/src/audio.js` : égaliseur et volume équilibré, jamais sur une vidéo protégée.
- `ui/upscaler.js` : tout le travail de la carte graphique (nettoyage, agrandissement, réduction, images intermédiaires). `ui/networks.js` : poids des réseaux de neurones, dont la forme est décrite par `SHAPES` dans `upscaler.js`. `src-tauri/src/upscale.js` : applique le tout à la vidéo d'une page.
- Fenêtre « Nouveautés » : le texte est dans `ui/index.html` (`#news`). Augmenter `NEWS` dans `ui/app.js` la montre à nouveau après une mise à jour.
- `ui/style.css` : un thème de couleur est une teinte (`--h`), tout le reste en découle. Pour en ajouter un : une ligne `data-color` et un bouton dans `ui/index.html`.
- `src-tauri/src/adblock.rs` : installation du bloqueur (uBlock Origin Lite, licence GPLv3, dans `src-tauri/ublock`).
- `src-tauri/vendor/twitch-ad-solutions/` : retire les pubs Twitch du flux (licence MIT, projet archivé en mars 2026 : peut cesser de marcher si Twitch change).
- `src-tauri/src/twitch-mute.js` : coupe le son pendant les pubs Twitch.
- `src-tauri/src/mini.rs` et `mini.js` : mini-lecteur.
- `src-tauri/src/sleep.rs` : veille des services masqués. `sound.rs` : son par service. `timer.rs` : minuteur.
- Mémoire : `think` (`ui/upscaler.js`) fait passer chaque image par bandes dans les réseaux, et `sweep` rend les zones inutilisées. `upscale.js` ferme le moteur quand la page est masquée, `main.rs` ne l'injecte que si une option s'en sert, `sleep.rs` allège les services masqués.
- `start_gpu` dans `src-tauri/src/main.rs` : accélération matérielle, coupée si le fichier `no-gpu` est dans le dossier de l'app. Lu au démarrage seulement.
- Puissance de l'IA : `strongest` dans `upscale.js` prend, pour chaque vidéo, le plus gros réseau qui tient dans le temps mesuré par `testGpu` (`ui/app.js`).
- `src-tauri/hooks.nsh` : l'app s'appelait « Multi App » jusqu'à la 1.9.0. Ces étapes de l'installateur reprennent l'ancien dossier, les raccourcis et le lancement avec Windows. L'identifiant, `multi-app.exe` et le dépôt gardent l'ancien nom : les changer couperait les connexions ou les mises à jour.
- Amis et salon : `src-tauri/src/link.rs` transporte les messages entre les apps (bibliothèque iroh, identité dans le fichier `identity` du dossier de l'app). `ui/room.js` gère les amis, le salon, la discussion, le vocal (WebRTC) et la synchronisation. `src-tauri/src/player.js`, dans chaque page, dit où en est la vidéo et la cale ; `player.rs` fait le lien.
- Économie d'énergie : `close_idle` (`main.rs`) et `IDLE` (`sleep.rs`) ferment les services masqués, `applyUpscale` (`ui/app.js`) allège l'IA, `compact` (`ui/upscaler.js`) réduit les bandes de calcul.
- `src-tauri/src/shortcuts.rs` : raccourcis clavier.
- `ui/` : interface.

## Signature des mises à jour

La clé privée est dans `%USERPROFILE%\.tauri\multi-app.key`. Sauvegarde-la et ne la partage jamais : sans elle, les apps installées refuseront les nouvelles versions.
