package fr.multiapp.android;

import android.content.Intent;
import android.net.Uri;

import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoSession;
import org.mozilla.geckoview.GeckoSessionSettings;
import org.mozilla.geckoview.MediaSession;
import org.mozilla.geckoview.WebRequestError;

import java.util.List;

/** Une page web : celle d'un service, ou une page de connexion ouverte par-dessus. */
final class Page implements GeckoSession.NavigationDelegate, GeckoSession.ContentDelegate, GeckoSession.ProgressDelegate,
    GeckoSession.PermissionDelegate, MediaSession.Delegate {

    final Service service;
    GeckoSession session;
    String url, title = "";
    boolean canGoBack, canGoForward, playing, fullscreen, portrait, dead;
    int progress = 100;
    long width = 16, height = 9;
    private MediaSession media;
    private final MainActivity activity;

    Page(MainActivity activity, Service service, String url) {
        this.activity = activity;
        this.service = service;
        this.url = url;
        create();
    }

    private void create() {
        boolean desktop = activity.prefs.on("desktop." + service.id(), false);
        session = new GeckoSession(new GeckoSessionSettings.Builder()
            .userAgentMode(desktop ? GeckoSessionSettings.USER_AGENT_MODE_DESKTOP : GeckoSessionSettings.USER_AGENT_MODE_MOBILE)
            .viewportMode(desktop ? GeckoSessionSettings.VIEWPORT_MODE_DESKTOP : GeckoSessionSettings.VIEWPORT_MODE_MOBILE)
            .suspendMediaWhenInactive(true)
            .build());
        session.setNavigationDelegate(this);
        session.setContentDelegate(this);
        session.setProgressDelegate(this);
        session.setPermissionDelegate(this);
        session.setMediaSessionDelegate(this);
        session.setPromptDelegate(new Prompts(activity));
    }

    /** Ouvre la page, ou la rouvre au même endroit si Android l'a arrêtée pour libérer de la mémoire. */
    void load() {
        if (dead) create();
        dead = false;
        if (!session.isOpen()) session.open(activity.engine.runtime);
        session.loadUri(url);
    }

    void pause() {
        if (media != null && playing) media.pause();
    }

    // Navigation

    @Override
    public void onLocationChange(GeckoSession s, String location, List<ContentPermission> permissions, Boolean gesture) {
        if (location != null && Service.isWeb(location)) url = location;
        activity.refresh(this);
    }

    @Override public void onCanGoBack(GeckoSession s, boolean can) { canGoBack = can; activity.refresh(this); }
    @Override public void onCanGoForward(GeckoSession s, boolean can) { canGoForward = can; }

    /** Les pages essaient souvent d'ouvrir l'app officielle (intent://…) : on reste ici. */
    @Override
    public GeckoResult<AllowOrDeny> onLoadRequest(GeckoSession s, LoadRequest request) {
        if (request.target == TARGET_WINDOW_NEW) return GeckoResult.allow();
        String uri = request.uri;
        return Service.isWeb(uri) || uri.startsWith("about:") || uri.startsWith("blob:") || uri.startsWith("data:")
            ? GeckoResult.allow() : GeckoResult.deny();
    }

    @Override
    public GeckoResult<GeckoSession> onNewSession(GeckoSession s, String uri) {
        switch (service.route(uri)) {
            case POPUP -> {
                Page popup = new Page(activity, service, uri);
                activity.openPopup(popup);
                return GeckoResult.fromValue(popup.session);
            }
            case SAME -> s.loadUri(uri);
            case BROWSER -> activity.launch(new Intent(Intent.ACTION_VIEW, Uri.parse(uri)));
            case BLOCK -> { }
        }
        return null;
    }

    @Override
    public GeckoResult<String> onLoadError(GeckoSession s, String uri, WebRequestError error) {
        String color = String.format("#%06x", activity.ui.bg & 0xffffff), text = String.format("#%06x", activity.ui.text & 0xffffff);
        String message = error.category == WebRequestError.ERROR_CATEGORY_NETWORK || error.code == WebRequestError.ERROR_UNKNOWN_HOST
            ? "Vérifie ta connexion, puis appuie sur Actualiser." : "Le site n'a pas répondu correctement.";
        String html = "<meta name=viewport content=width=device-width><body style='margin:0;height:100vh;display:grid;place-content:center;text-align:center;"
            + "font:17px sans-serif;background:" + color + ";color:" + text + "'><h2>Page indisponible</h2><p>" + message;
        return GeckoResult.fromValue("data:text/html;charset=utf-8;base64,"
            + android.util.Base64.encodeToString(html.getBytes(java.nio.charset.StandardCharsets.UTF_8), android.util.Base64.NO_WRAP));
    }

    // Contenu

    @Override public void onTitleChange(GeckoSession s, String value) { title = value == null ? "" : value; }
    @Override public void onCloseRequest(GeckoSession s) { activity.closePopup(this); }
    @Override public void onFullScreen(GeckoSession s, boolean on) { fullscreen = on; activity.applyFullscreen(this); }
    @Override public void onCrash(GeckoSession s) { died(); }
    @Override public void onKill(GeckoSession s) { died(); }

    private void died() {
        dead = true;
        playing = fullscreen = false;
        media = null;
        activity.pageDied(this);
    }

    // Avancement

    @Override public void onPageStart(GeckoSession s, String uri) { progress = 5; activity.refresh(this); }
    @Override public void onPageStop(GeckoSession s, boolean ok) { progress = 100; activity.refresh(this); }
    @Override public void onProgressChange(GeckoSession s, int value) { progress = value; activity.refresh(this); }

    // Autorisations : la lecture des vidéos, et rien d'autre (ni position, ni micro, ni notifications).

    @Override
    public GeckoResult<Integer> onContentPermissionRequest(GeckoSession s, ContentPermission request) {
        boolean ok = switch (request.permission) {
            case PERMISSION_AUTOPLAY_AUDIBLE, PERMISSION_AUTOPLAY_INAUDIBLE, PERMISSION_MEDIA_KEY_SYSTEM_ACCESS,
                 PERMISSION_PERSISTENT_STORAGE, PERMISSION_STORAGE_ACCESS -> true;
            default -> false;
        };
        return GeckoResult.fromValue(ok ? ContentPermission.VALUE_ALLOW : ContentPermission.VALUE_DENY);
    }

    @Override public void onAndroidPermissionsRequest(GeckoSession s, String[] permissions, Callback callback) { callback.reject(); }
    @Override public void onMediaPermissionRequest(GeckoSession s, String uri, MediaSource[] video, MediaSource[] audio, MediaCallback callback) { callback.reject(); }

    // Lecture

    @Override public void onActivated(GeckoSession s, MediaSession m) { media = m; }
    @Override public void onDeactivated(GeckoSession s, MediaSession m) { media = null; setPlaying(false); }
    @Override public void onPlay(GeckoSession s, MediaSession m) { media = m; setPlaying(true); }
    @Override public void onPause(GeckoSession s, MediaSession m) { setPlaying(false); }
    @Override public void onStop(GeckoSession s, MediaSession m) { setPlaying(false); }

    @Override
    public void onFullscreen(GeckoSession s, MediaSession m, boolean on, MediaSession.ElementMetadata video) {
        portrait = on && video != null && video.height > video.width;
        if (video != null && video.width > 0 && video.height > 0) {
            width = video.width;
            height = video.height;
        }
        activity.applyFullscreen(this);
    }

    private void setPlaying(boolean on) {
        playing = on;
        activity.playingChanged(this);
    }
}
