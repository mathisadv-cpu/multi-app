# Développement

Il faut [Rust](https://rustup.rs), les outils de compilation C++ de Microsoft, [Node.js](https://nodejs.org) 22 ou plus et Windows 10 ou 11.

## Créer l'installateur

```powershell
npm install
npm run adblock
npm run build
```

`npm run adblock` télécharge uBlock Origin Lite depuis son dépôt officiel et vérifie son empreinte. Sans clé de signature, `npm run build` crée un installateur normal, sans les fichiers de mise à jour automatique.

Résultat : `src-tauri/target/release/bundle/nsis/Multi App_<version>_x64-setup.exe`

## Publier une mise à jour

1. Augmente `version` dans `src-tauri/tauri.conf.json` et `src-tauri/Cargo.toml`.
2. Lance `npm run adblock` pour embarquer les derniers filtres du bloqueur.
3. Lance `npm run build`.
4. Lance `npm run release -- notes.md` (le fichier contient les nouveautés) : la version est publiée sur GitHub et les apps installées la proposent au démarrage.

## Où modifier quoi

- `src-tauri/src/services.rs` et `ui/app.js` : liste des services (même liste dans les deux).
- `src-tauri/src/quality.js` : définition demandée sur YouTube et Twitch (1080p, ou la plus haute disponible).
- `src-tauri/src/screen.js` : annonce un écran 8K aux services de films et séries. Ne contourne ni DRM ni HDCP.
- `src-tauri/src/audio.js` : égaliseur et volume équilibré, jamais sur une vidéo protégée.
- `ui/upscaler.js` : tout le travail de la carte graphique (nettoyage, agrandissement, réduction, images intermédiaires). `ui/networks.js` : poids du réseau de neurones. `src-tauri/src/upscale.js` : applique le tout à la vidéo d'une page.
- Fenêtre « Nouveautés » : le texte est dans `ui/index.html` (`#news`). Augmenter `NEWS` dans `ui/app.js` la montre à nouveau après une mise à jour.
- `ui/style.css` : un thème de couleur est une teinte (`--h`), tout le reste en découle. Pour en ajouter un : une ligne `data-color` et un bouton dans `ui/index.html`.
- `src-tauri/src/adblock.rs` : installation du bloqueur (uBlock Origin Lite, licence GPLv3, dans `src-tauri/ublock`).
- `src-tauri/vendor/twitch-ad-solutions/` : retire les pubs Twitch du flux (licence MIT, projet archivé en mars 2026 : peut cesser de marcher si Twitch change).
- `src-tauri/src/twitch-mute.js` : coupe le son pendant les pubs Twitch.
- `src-tauri/src/mini.rs` et `mini.js` : mini-lecteur.
- `src-tauri/src/sleep.rs` : veille des services masqués. `sound.rs` : son par service. `timer.rs` : minuteur.
- `src-tauri/src/shortcuts.rs` : raccourcis clavier.
- `ui/` : interface.

## Signature des mises à jour

La clé privée est dans `%USERPROFILE%\.tauri\multi-app.key`. Sauvegarde-la et ne la partage jamais : sans elle, les apps installées refuseront les nouvelles versions.
