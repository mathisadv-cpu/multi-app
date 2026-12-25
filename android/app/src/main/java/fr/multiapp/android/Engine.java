package fr.multiapp.android;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;
import org.mozilla.geckoview.AllowOrDeny;
import org.mozilla.geckoview.GeckoResult;
import org.mozilla.geckoview.GeckoRuntime;
import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.WebExtension;
import org.mozilla.geckoview.WebExtensionController;

/** Moteur de Firefox (GeckoView), bloqueur de publicités et scripts des pages. Un seul par processus. */
final class Engine {
    private static final String TAG = "MultiApp";
    private static final String UBLOCK = "uBlock0@raymondhill.net";
    /** Version signée par Mozilla, vérifiée par le moteur à l'installation. */
    private static final String UBLOCK_URL = "https://addons.mozilla.org/firefox/downloads/latest/ublock-origin/latest.xpi";
    private static final long WEEK = 7 * 24 * 3600 * 1000L;

    private static Engine instance;

    final GeckoRuntime runtime;
    private final Prefs prefs;
    private final Handler main = new Handler(Looper.getMainLooper());
    private WebExtension ublock;
    private WebExtension.Port port;
    private boolean pagesReady, blockerReady;
    private Runnable waiting;
    /** Dernière erreur du bloqueur, à montrer une fois. */
    Runnable onBlockerError;

    static Engine get(Context context) {
        if (instance == null) instance = new Engine(context.getApplicationContext());
        return instance;
    }

    private Engine(Context context) {
        prefs = new Prefs(context);
        runtime = GeckoRuntime.create(context, new GeckoRuntimeSettings.Builder()
            .extensionsProcessEnabled(true)
            .consoleOutput(BuildConfig.DEBUG)
            .remoteDebuggingEnabled(BuildConfig.DEBUG)
            .build());
        WebExtensionController extensions = runtime.getWebExtensionController();
        extensions.setPromptDelegate(new WebExtensionController.PromptDelegate() {
            // Seul uBlock Origin peut s'installer.
            @Override
            public GeckoResult<WebExtension.PermissionPromptResponse> onInstallPromptRequest(WebExtension e, String[] p, String[] o, String[] d) {
                boolean ok = e.id.equals(UBLOCK);
                return GeckoResult.fromValue(new WebExtension.PermissionPromptResponse(ok, false, false));
            }

            @Override
            public GeckoResult<AllowOrDeny> onUpdatePrompt(WebExtension e, String[] p, String[] o, String[] d) {
                return e.id.equals(UBLOCK) ? GeckoResult.allow() : GeckoResult.deny();
            }
        });
        extensions.ensureBuiltIn("resource://android/assets/multiapp/", "pages@multiapp.fr").accept(
            extension -> main.post(() -> extension.setMessageDelegate(new WebExtension.MessageDelegate() {
                @Override
                public void onConnect(WebExtension.Port connected) {
                    port = connected;
                    port.setDelegate(new WebExtension.PortDelegate() {
                        @Override
                        public void onPortMessage(Object message, WebExtension.Port from) {
                            pagesReady = true;
                            flush();
                        }

                        @Override
                        public void onDisconnect(WebExtension.Port from) {
                            if (port == from) port = null;
                        }
                    });
                    applyPages();
                }
            }, "multiapp")),
            error -> Log.e(TAG, "scripts des pages", error));
        setupBlocker(extensions);
    }

    private void setupBlocker(WebExtensionController extensions) {
        extensions.list().accept(list -> main.post(() -> {
            for (WebExtension e : list) if (e.id.equals(UBLOCK)) ublock = e;
            if (ublock != null) {
                applyBlocker();
                if (System.currentTimeMillis() - prefs.number("blockerCheck") > WEEK) {
                    prefs.put("blockerCheck", System.currentTimeMillis());
                    extensions.update(ublock).accept(e -> { if (e != null) ublock = e; }, error -> Log.w(TAG, "mise à jour du bloqueur", error));
                }
            } else if (prefs.on("adblock", true)) {
                installBlocker();
            } else {
                blockerDone();
            }
        }), error -> main.post(this::blockerDone));
    }

    private void installBlocker() {
        runtime.getWebExtensionController().install(UBLOCK_URL).accept(e -> main.post(() -> {
            ublock = e;
            prefs.put("blockerCheck", System.currentTimeMillis());
            // Le temps de charger ses filtres avant la première page.
            main.postDelayed(this::blockerDone, 1500);
        }), error -> main.post(() -> {
            Log.e(TAG, "installation du bloqueur", error);
            blockerDone();
            if (onBlockerError != null) onBlockerError.run();
        }));
    }

    void applyBlocker() {
        boolean on = prefs.on("adblock", true);
        if (ublock == null) {
            if (on) installBlocker();
            return;
        }
        WebExtensionController extensions = runtime.getWebExtensionController();
        int source = WebExtensionController.EnableSource.USER;
        GeckoResult<WebExtension> result = ublock.metaData.enabled == on ? GeckoResult.fromValue(ublock)
            : on ? extensions.enable(ublock, source) : extensions.disable(ublock, source);
        result.accept(e -> main.post(() -> { if (e != null) ublock = e; blockerDone(); }), error -> main.post(this::blockerDone));
    }

    String blockerVersion() {
        return ublock == null ? null : ublock.metaData.version;
    }

    void applyPages() {
        if (port == null) return;
        try {
            port.postMessage(new JSONObject().put("quality", prefs.text("quality", "highest")).put("adblock", prefs.on("adblock", true)));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void blockerDone() {
        blockerReady = true;
        flush();
    }

    private void flush() {
        if (!pagesReady || !blockerReady || waiting == null) return;
        Runnable action = waiting;
        waiting = null;
        action.run();
    }

    /** Ouvre la première page quand le bloqueur est prêt, ou au bout de 12 s. Seule la dernière demande compte. */
    void whenReady(Runnable action) {
        waiting = action;
        flush();
        main.postDelayed(() -> {
            if (waiting != action) return;
            pagesReady = blockerReady = true;
            flush();
        }, 12000);
    }
}
