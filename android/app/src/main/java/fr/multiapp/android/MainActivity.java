package fr.multiapp.android;

import android.app.Activity;
import android.app.Dialog;
import android.app.PictureInPictureParams;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Outline;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.Rational;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.ViewOutlineProvider;
import android.view.Window;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.mozilla.geckoview.GeckoRuntimeSettings;
import org.mozilla.geckoview.GeckoView;

import java.util.ArrayDeque;
import java.util.Calendar;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** La seule fenêtre : l'accueil, les réglages et les services, l'un par-dessus l'autre. */
public final class MainActivity extends Activity {
    private static final int BAR = 54;

    Prefs prefs;
    Engine engine;
    Ui ui;

    /** Pages ouvertes par service ; la dernière est affichée, les autres attendent dessous. */
    private final Map<String, Deque<Page>> tabs = new LinkedHashMap<>();
    private String active;
    private boolean settings;
    private Updater.Update update;

    private FrameLayout root, content;
    private LinearLayout web, bar, rail;
    private GeckoView view;
    private View progress;
    private ImageView star;
    private Insets insets = Insets.NONE;
    private boolean keyboard;

    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable sleep = this::sleepNow;
    private long sleepAt;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        prefs = new Prefs(this);
        engine = Engine.get(this);
        engine.onBlockerError = () -> toast("Le bloqueur de pubs n'a pas pu s'installer. Vérifie ta connexion, puis relance l'app.");
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        if (Build.VERSION.SDK_INT >= 28) {
            getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        }

        view = new GeckoView(this);
        root = new FrameLayout(this);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, all) -> {
            insets = all.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets typing = all.getInsets(WindowInsetsCompat.Type.ime());
            keyboard = typing.bottom > insets.bottom;
            insets = Insets.max(insets, typing);
            applyInsets();
            return WindowInsetsCompat.CONSUMED;
        });
        build();

        String start = prefs.text("start", "home");
        Service first = Service.find(start.equals("last") ? prefs.text("last", "") : start);
        if (first != null && prefs.shown(first)) open(first, null);
        Updater.check(found -> { update = found; if (found != null && active == null && !settings) showHome(); }, () -> { });
    }

    /** (Re)construit tout l'affichage avec le thème choisi. Les pages ouvertes sont conservées. */
    private void build() {
        String theme = prefs.text("theme", "dark");
        boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        ui = new Ui(this, prefs.text("color", "violet"), theme.equals("dark") || (theme.equals("system") && night));
        engine.runtime.getSettings().setPreferredColorScheme(ui.dark ? GeckoRuntimeSettings.COLOR_SCHEME_DARK : GeckoRuntimeSettings.COLOR_SCHEME_LIGHT);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setAppearanceLightStatusBars(!ui.dark);
        bars.setAppearanceLightNavigationBars(!ui.dark);

        if (view.getParent() != null) ((ViewGroup) view.getParent()).removeView(view);
        root.removeAllViews();
        root.setBackgroundColor(ui.bg);

        content = new FrameLayout(this);
        root.addView(content);

        web = new LinearLayout(this);
        web.setOrientation(LinearLayout.VERTICAL);
        web.setBackgroundColor(ui.bg);
        FrameLayout frame = new FrameLayout(this);
        view.coverUntilFirstPaint(ui.bg);
        frame.addView(view);
        progress = new View(this);
        progress.setPivotX(0);
        frame.addView(progress, new FrameLayout.LayoutParams(-1, ui.dp(2.5)));
        web.addView(frame, new LinearLayout.LayoutParams(-1, 0, 1));
        bar = buildBar();
        web.addView(bar, new LinearLayout.LayoutParams(-1, ui.dp(BAR)));
        root.addView(web);

        if (settings) showSettings();
        else if (active != null) showTab();
        else showHome();
        applyInsets();
    }

    private LinearLayout buildBar() {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(ui.dp(6), 0, ui.dp(6), 0);
        row.addView(ui.icon("home", ui.text, "Accueil", this::goHome), ui.dp(48), ui.dp(48));
        HorizontalScrollView scroll = new HorizontalScrollView(this);
        scroll.setHorizontalScrollBarEnabled(false);
        rail = new LinearLayout(this);
        rail.setGravity(Gravity.CENTER_VERTICAL);
        scroll.addView(rail);
        row.addView(scroll, new LinearLayout.LayoutParams(0, -1, 1));
        star = ui.icon("star", ui.text, "Ma liste", this::toggleStar);
        row.addView(star, ui.dp(48), ui.dp(48));
        row.addView(ui.icon("settings", ui.text, "Options de la page", this::showMenu), ui.dp(48), ui.dp(48));
        return row;
    }

    private void applyInsets() {
        Page page = current();
        boolean full = isFull(page) || isInPictureInPictureMode();
        web.setPadding(full ? 0 : insets.left, full ? 0 : insets.top, full ? 0 : insets.right, full ? (keyboard ? insets.bottom : 0) : insets.bottom);
        bar.setVisibility(full || keyboard ? View.GONE : View.VISIBLE);
        View inner = content.getChildCount() > 1 ? content.getChildAt(1) : null;
        if (inner != null) inner.setPadding(insets.left, insets.top, insets.right, insets.bottom);
    }

    // Accueil

    private LinearLayout screen() {
        content.removeAllViews();
        content.addView(new Ui.Aurora(ui));
        ScrollView scroll = new ScrollView(this);
        scroll.setVerticalFadingEdgeEnabled(true);
        scroll.setFadingEdgeLength(ui.dp(18));
        scroll.setVerticalScrollBarEnabled(false);
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(ui.dp(18), ui.dp(20), ui.dp(18), ui.dp(28));
        scroll.addView(column);
        content.addView(scroll);
        content.setVisibility(View.VISIBLE);
        web.setVisibility(View.GONE);
        applyInsets();
        return column;
    }

    private void showHome() {
        settings = false;
        LinearLayout column = screen();

        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        int hour = Calendar.getInstance().get(Calendar.HOUR_OF_DAY);
        TextView hello = ui.label(hour >= 18 || hour < 5 ? "Bonsoir" : "Bonjour", 32, ui.text, true);
        head.addView(hello, new LinearLayout.LayoutParams(0, -2, 1));
        head.addView(ui.icon("settings", ui.text, "Réglages", this::showSettings), ui.dp(48), ui.dp(48));
        column.addView(head);

        if (update != null) {
            LinearLayout card = card(column, 14);
            card.addView(ui.label("La version " + update.version() + " est disponible", 16, ui.text, true));
            add(card, ui.button("Mettre à jour", true, this::installUpdate), 12);
        }
        add(column, searchBox(), 14);
        add(column, wall(), 14);

        List<Prefs.Favorite> favorites = prefs.favorites();
        if (!favorites.isEmpty()) {
            add(column, ui.label("Ma liste", 20, ui.text, true), 26);
            for (Prefs.Favorite f : favorites) add(column, favorite(f), 8);
        }
    }

    private View searchBox() {
        LinearLayout box = new LinearLayout(this);
        box.setGravity(Gravity.CENTER_VERTICAL);
        box.setBackground(ui.shape(ui.raised, 16));
        box.setPadding(ui.dp(4), ui.dp(3), ui.dp(4), ui.dp(3));
        EditText field = new EditText(this);
        field.setHint("Chercher un titre");
        field.setHintTextColor(ui.muted);
        field.setTextColor(ui.text);
        field.setTextSize(16);
        field.setSingleLine();
        field.setBackground(null);
        field.setInputType(InputType.TYPE_CLASS_TEXT);
        field.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
        field.setPadding(ui.dp(14), 0, 0, 0);
        Runnable go = () -> chooseSearch(field.getText().toString().trim());
        field.setOnEditorActionListener((v, action, event) -> {
            // Un clavier physique prévient à l'appui et au relâchement.
            if (event == null || event.getAction() == KeyEvent.ACTION_DOWN) go.run();
            return true;
        });
        box.addView(field, new LinearLayout.LayoutParams(0, ui.dp(48), 1));
        box.addView(ui.icon("search", ui.text, "Chercher", go), ui.dp(48), ui.dp(48));
        return box;
    }

    private void chooseSearch(String query) {
        if (query.isEmpty()) return;
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(root.getWindowToken(), 0);
        sheet("Chercher « " + query + " » sur", (list, close) -> {
            for (Service s : prefs.services()) {
                if (s.search() == null) continue;
                row(list, ui.logo(s, readable(s)), s.name(), null, () -> { close.run(); openInside(s, s.searchUrl(query)); });
            }
        });
    }

    /** Couleur du logo lisible sur le fond des listes. */
    private int readable(Service s) {
        return s.logo() == 0xffe50914 ? s.logo() : ui.text;
    }

    private View wall() {
        List<Service> services = prefs.services();
        int columns = getResources().getConfiguration().screenWidthDp >= 600 ? 4 : 2;
        LinearLayout grid = new LinearLayout(this);
        grid.setOrientation(LinearLayout.VERTICAL);
        LinearLayout line = null;
        for (int i = 0; i < services.size(); i++) {
            if (i % columns == 0) {
                line = new LinearLayout(this);
                add(grid, line, i == 0 ? 0 : 10);
            }
            // Un dernier service seul prend toute la largeur.
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(0, ui.dp(118), 1);
            size.leftMargin = i % columns == 0 ? 0 : ui.dp(10);
            line.addView(tile(services.get(i), i), size);
        }
        return grid;
    }

    private View tile(Service s, int index) {
        FrameLayout tile = new FrameLayout(this);
        tile.setBackground(ui.press(s.panel(), 20));
        tile.setClipToOutline(true);
        tile.setOutlineProvider(new ViewOutlineProvider() {
            @Override public void getOutline(View v, Outline outline) { outline.setRoundRect(0, 0, v.getWidth(), v.getHeight(), ui.dp(20)); }
        });
        ImageView ghost = ui.logo(s, s.logo());
        ghost.setAlpha(.13f);
        FrameLayout.LayoutParams big = new FrameLayout.LayoutParams(ui.dp(128), ui.dp(128), Gravity.END | Gravity.CENTER_VERTICAL);
        big.rightMargin = -ui.dp(34);
        tile.addView(ghost, big);
        FrameLayout.LayoutParams mark = new FrameLayout.LayoutParams(ui.dp(38), ui.dp(38), Gravity.TOP | Gravity.START);
        mark.setMargins(ui.dp(16), ui.dp(16), 0, 0);
        tile.addView(ui.logo(s, s.logo()), mark);
        FrameLayout.LayoutParams name = new FrameLayout.LayoutParams(-2, -2, Gravity.BOTTOM | Gravity.START);
        name.setMargins(ui.dp(16), 0, 0, ui.dp(13));
        tile.addView(ui.label(s.name(), 16, s.ink(), true), name);
        if (tabs.containsKey(s.id())) {
            View dot = new View(this);
            dot.setBackground(ui.shape(s.ink(), 5));
            FrameLayout.LayoutParams corner = new FrameLayout.LayoutParams(ui.dp(9), ui.dp(9), Gravity.TOP | Gravity.END);
            corner.setMargins(0, ui.dp(16), ui.dp(16), 0);
            tile.addView(dot, corner);
        }
        GradientDrawable border = new GradientDrawable();
        border.setCornerRadius(ui.dp(20));
        border.setStroke(ui.dp(1), 0x24ffffff);
        tile.setForeground(border);
        tile.setContentDescription("Ouvrir " + s.name() + (tabs.containsKey(s.id()) ? ", déjà ouvert" : ""));
        tile.setOnClickListener(v -> open(s, null));
        tile.setAlpha(0);
        tile.setTranslationY(ui.dp(18));
        tile.animate().alpha(1).translationY(0).setStartDelay(index * 28L).setDuration(320)
            .setInterpolator(new android.view.animation.DecelerateInterpolator(2)).start();
        return tile;
    }

    private View favorite(Prefs.Favorite f) {
        Service s = Service.find(f.service());
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setBackground(ui.press(ui.raised, 16));
        row.setPadding(ui.dp(10), ui.dp(6), ui.dp(4), ui.dp(6));
        ImageView logo = ui.logo(s, s.logo());
        logo.setBackground(ui.shape(s.panel(), 11));
        logo.setPadding(ui.dp(9), ui.dp(9), ui.dp(9), ui.dp(9));
        row.addView(logo, ui.dp(42), ui.dp(42));
        TextView title = ui.label(f.title().isEmpty() ? s.name() : f.title(), 15, ui.text, false);
        title.setMaxLines(2);
        title.setPadding(ui.dp(12), 0, ui.dp(4), 0);
        row.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        row.addView(ui.icon("close", ui.muted, "Retirer de Ma liste", () -> { prefs.toggleFavorite(f); showHome(); }), ui.dp(46), ui.dp(46));
        row.setOnClickListener(v -> openInside(s, f.url()));
        return row;
    }

    // Services

    private Page current() {
        Deque<Page> pages = active == null ? null : tabs.get(active);
        return pages == null ? null : pages.peekLast();
    }

    /** Films et séries : l'app officielle a la meilleure image, si elle est installée et que l'option est active. */
    private void open(Service s, String url) {
        Intent official = s.paid() && url == null && prefs.on("official", true) ? officialApp(s) : null;
        if (official != null) launch(official);
        else openInside(s, url);
    }

    private Intent officialApp(Service s) {
        return s.app() == null ? null : getPackageManager().getLaunchIntentForPackage(s.app());
    }

    private void openInside(Service s, String url) {
        settings = false;
        leave();
        active = s.id();
        prefs.put("last", s.id());
        Page page = current();
        boolean fresh = page == null;
        if (fresh) {
            page = new Page(this, s, url == null ? s.url() : url);
            page.progress = 5;
            Deque<Page> pages = new ArrayDeque<>();
            pages.add(page);
            tabs.put(s.id(), pages);
        } else if (url != null) {
            page.url = url;
        }
        if (fresh) {
            Page opened = page;
            page.session.open(engine.runtime);
            engine.whenReady(() -> { if (opened.session.isOpen()) opened.load(); });
        } else if (url != null || page.dead) {
            page.load();
        }
        showTab();
    }

    /** Met en pause et endort le service affiché avant d'en montrer un autre. */
    private void leave() {
        Page page = current();
        if (page == null) return;
        if (page.fullscreen) page.session.exitFullScreen();
        if (prefs.on("pause", true)) page.pause();
        view.releaseSession();
        page.session.setActive(false);
        active = null;
    }

    private void showTab() {
        Page page = current();
        content.setVisibility(View.GONE);
        content.removeAllViews();
        web.setVisibility(View.VISIBLE);
        if (view.getSession() != page.session) {
            view.releaseSession();
            view.setSession(page.session);
        }
        page.session.setActive(true);
        progress.setBackgroundColor(page.service.panel() == 0xff050505 ? page.service.logo() : ui.tint);
        rail.removeAllViews();
        for (Service s : Service.ALL) {
            if (!tabs.containsKey(s.id())) continue;
            boolean on = s.id().equals(active);
            ImageView item = ui.logo(s, on ? s.logo() : ui.muted);
            item.setPadding(ui.dp(9), ui.dp(9), ui.dp(9), ui.dp(9));
            item.setBackground(ui.press(on ? s.panel() : 0, 13));
            item.setContentDescription(s.name());
            item.setOnClickListener(v -> { if (!s.id().equals(active)) openInside(s, null); });
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(ui.dp(42), ui.dp(42));
            size.setMargins(ui.dp(3), 0, ui.dp(3), 0);
            rail.addView(item, size);
        }
        refresh(page);
        applyFullscreen(page);
    }

    void openPopup(Page popup) {
        Deque<Page> pages = tabs.get(popup.service.id());
        if (pages == null) return;
        pages.add(popup);
        // Le moteur ouvre lui-même cette page juste après l'avoir reçue.
        if (popup.service.id().equals(active)) main.post(() -> { if (current() == popup) showTab(); });
    }

    void closePopup(Page page) {
        Deque<Page> pages = tabs.get(page.service.id());
        if (pages == null || pages.size() < 2 || !pages.remove(page)) return;
        if (view.getSession() == page.session) view.releaseSession();
        page.session.close();
        if (page.service.id().equals(active)) showTab();
    }

    private void closeService(String id) {
        if (id.equals(active)) leave();
        Deque<Page> pages = tabs.remove(id);
        if (pages != null) for (Page p : pages) p.session.close();
    }

    void pageDied(Page page) {
        if (page != current() || web.getVisibility() != View.VISIBLE) return;
        view.releaseSession();
        page.load();
        showTab();
    }

    private void goHome() {
        leave();
        showHome();
    }

    /** Met à jour la barre : avancement et étoile. */
    void refresh(Page page) {
        if (page != current()) return;
        boolean loading = page.progress < 100;
        progress.setVisibility(loading ? View.VISIBLE : View.GONE);
        progress.animate().scaleX(page.progress / 100f).setDuration(loading ? 180 : 0).start();
        boolean kept = prefs.isFavorite(page.url);
        Ui.Art art = new Ui.Art("i-star", kept ? 0xffffc83d : ui.text);
        art.filled = kept;
        star.setImageDrawable(art);
    }

    private void toggleStar() {
        Page page = current();
        if (page == null) return;
        if (!page.service.owns(page.url)) {
            toast("Cette page ne peut pas être gardée.");
            return;
        }
        toast(prefs.toggleFavorite(new Prefs.Favorite(page.service.id(), page.url, page.title)) ? "Ajouté à Ma liste" : "Retiré de Ma liste");
        refresh(page);
    }

    // Plein écran, mini-lecteur et lecture

    private boolean isFull(Page page) {
        return page != null && page.fullscreen;
    }

    void applyFullscreen(Page page) {
        if (page != current()) return;
        boolean full = isFull(page);
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), root);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (full) bars.hide(WindowInsetsCompat.Type.systemBars());
        else bars.show(WindowInsetsCompat.Type.systemBars());
        setRequestedOrientation(!full ? ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            : page.portrait ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        applyInsets();
    }

    void playingChanged(Page page) {
        if (page == current()) root.setKeepScreenOn(page.playing);
    }

    /** Quitter l'app pendant une vidéo en plein écran la réduit dans un coin. */
    @Override
    protected void onUserLeaveHint() {
        Page page = current();
        if (page != null && page.playing && page.fullscreen && prefs.on("pip", true)) startPip(page);
    }

    private void startPip(Page page) {
        double ratio = Math.max(.42, Math.min(2.38, (double) page.width / page.height)); // limites d'Android
        try {
            enterPictureInPictureMode(new PictureInPictureParams.Builder().setAspectRatio(new Rational((int) (ratio * 1000), 1000)).build());
        } catch (IllegalStateException e) {
            // Ce téléphone ne propose pas le mini-lecteur.
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean on, Configuration config) {
        super.onPictureInPictureModeChanged(on, config);
        applyInsets();
    }

    @Override
    protected void onStop() {
        super.onStop();
        Page page = current();
        if (page != null && prefs.on("pause", true)) page.pause();
    }

    // Menu d'une page

    private void showMenu() {
        Page page = current();
        if (page == null) return;
        Service s = page.service;
        sheet(s.name(), (list, close) -> {
            action(list, close, "reload", "Actualiser", null, page::load);
            if (page.canGoForward) action(list, close, "forward", "Page suivante", null, page.session::goForward);
            boolean desktop = prefs.on("desktop." + s.id(), false);
            action(list, close, "mini", desktop ? "Version téléphone du site" : "Version ordinateur du site", null, () -> {
                prefs.put("desktop." + s.id(), !desktop);
                closeService(s.id());
                openInside(s, null);
            });
            Intent official = officialApp(s);
            if (official != null) action(list, close, "forward", "Ouvrir l'app " + s.name(), null, () -> { page.pause(); launch(official); });
            action(list, close, "moon", "Minuteur de veille", sleepLabel(), this::showTimer);
            action(list, close, "settings", "Réglages", null, () -> { leave(); showSettings(); });
            action(list, close, "close", "Fermer " + s.name(), null, () -> { closeService(s.id()); showHome(); });
        });
    }

    private String sleepLabel() {
        return sleepAt == 0 ? null : "Pause dans " + Math.max(1, Math.round((sleepAt - System.currentTimeMillis()) / 60000.0)) + " min";
    }

    private void showTimer() {
        sheet("Tout mettre en pause dans", (list, close) -> {
            for (int minutes : new int[] {15, 30, 45, 60, 120}) {
                action(list, close, "moon", minutes < 60 ? minutes + " minutes" : minutes / 60 + (minutes == 60 ? " heure" : " heures"), null, () -> {
                    main.removeCallbacks(sleep);
                    main.postDelayed(sleep, minutes * 60000L);
                    sleepAt = System.currentTimeMillis() + minutes * 60000L;
                    toast("Pause dans " + minutes + " min");
                });
            }
            if (sleepAt != 0) action(list, close, "close", "Annuler le minuteur", null, () -> { main.removeCallbacks(sleep); sleepAt = 0; });
        });
    }

    private void sleepNow() {
        sleepAt = 0;
        for (Deque<Page> pages : tabs.values()) for (Page p : pages) p.pause();
        root.setKeepScreenOn(false);
    }

    // Réglages

    private void showSettings() {
        leaveIfNeeded();
        settings = true;
        LinearLayout column = screen();
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        ImageView back = ui.icon("back", ui.text, "Retour", this::showHome);
        head.addView(back, ui.dp(48), ui.dp(48));
        head.addView(ui.label("Réglages", 26, ui.text, true));
        column.addView(head);

        LinearLayout look = section(column, "Apparence");
        choice(look, "Thème", null, new String[][] {{"dark", "Sombre"}, {"light", "Clair"}, {"system", "Comme le téléphone"}}, "theme", "dark", this::build);
        look.addView(swatches());

        LinearLayout watch = section(column, "Lecture");
        toggle(watch, "Bloquer les publicités", "uBlock Origin, plus un script pour Twitch. Rouvre la page pour voir l'effet.", "adblock", true, () -> { engine.applyBlocker(); engine.applyPages(); });
        choice(watch, "Qualité sur YouTube et Twitch", "La plus haute consomme beaucoup de données hors Wi-Fi.",
            new String[][] {{"auto", "Le site décide"}, {"high", "Jusqu'à 1080p"}, {"highest", "La plus haute"}}, "quality", "highest", engine::applyPages);
        toggle(watch, "Films et séries dans leur app officielle", "Netflix, Disney+, Prime Video… : meilleure image si leur app est installée. Sinon, ils s'ouvrent ici.", "official", true, null);
        toggle(watch, "Mini-lecteur", "Quitter l'app pendant une vidéo en plein écran la garde dans un coin.", "pip", true, null);
        toggle(watch, "Pause automatique", "La vidéo s'arrête quand tu changes de service ou quittes l'app.", "pause", true, null);

        LinearLayout shown = section(column, "Services affichés");
        for (Service s : Service.ALL) {
            toggle(shown, s.name(), null, "show." + s.id(), !s.extra(), () -> {
                if (prefs.services().isEmpty()) {
                    prefs.put("show." + s.id(), true);
                    toast("Garde au moins un service affiché.");
                    showSettings();
                }
            });
        }

        LinearLayout start = section(column, "Au démarrage");
        String[][] options = new String[prefs.services().size() + 2][];
        options[0] = new String[] {"home", "L'accueil"};
        options[1] = new String[] {"last", "Le dernier service"};
        for (int i = 2; i < options.length; i++) options[i] = new String[] {prefs.services().get(i - 2).id(), prefs.services().get(i - 2).name()};
        choice(start, "Ouvrir", null, options, "start", "home", null);

        LinearLayout about = section(column, "Rust Multi App " + BuildConfig.VERSION_NAME);
        String blocker = engine.blockerVersion();
        about.addView(ui.label("Bloqueur : " + (blocker == null ? "pas installé" : "uBlock Origin " + blocker), 14, ui.muted, false));
        add(about, ui.button("Rechercher une mise à jour", false, () -> Updater.check(found -> {
            update = found;
            if (found == null) toast("Tu as la dernière version.");
            else showHome();
        }, () -> toast("GitHub ne répond pas. Vérifie ta connexion."))), 12);
    }

    private void leaveIfNeeded() {
        if (active != null) leave();
    }

    private View swatches() {
        LinearLayout row = new LinearLayout(this);
        row.setPadding(0, ui.dp(12), 0, ui.dp(4));
        String selected = prefs.text("color", "violet");
        for (String[] color : Ui.COLORS) {
            FrameLayout cell = new FrameLayout(this);
            GradientDrawable ring = ui.shape(0, 18);
            if (color[0].equals(selected)) ring.setStroke(ui.dp(2), ui.text);
            cell.setBackground(ring);
            View dot = new View(this);
            dot.setBackground(ui.shape(Ui.swatch(color[0]), 13));
            cell.addView(dot, new FrameLayout.LayoutParams(ui.dp(26), ui.dp(26), Gravity.CENTER));
            cell.setContentDescription("Couleur " + color[1] + (color[0].equals(selected) ? ", choisie" : ""));
            cell.setOnClickListener(v -> { prefs.put("color", color[0]); rebuildKeepingScroll(); });
            FrameLayout slot = new FrameLayout(this);
            slot.addView(cell, new FrameLayout.LayoutParams(ui.dp(36), ui.dp(36), Gravity.CENTER));
            row.addView(slot, new LinearLayout.LayoutParams(0, ui.dp(44), 1));
        }
        return row;
    }

    private void rebuildKeepingScroll() {
        int y = content.getChildAt(1).getScrollY();
        build();
        View scroll = content.getChildAt(1);
        scroll.post(() -> scroll.setScrollY(y));
    }

    private LinearLayout section(LinearLayout column, String title) {
        add(column, ui.label(title, 17, ui.text, true), 24);
        return card(column, 10);
    }

    private LinearLayout card(LinearLayout column, int top) {
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(ui.shape(ui.raised, 20));
        card.setPadding(ui.dp(16), ui.dp(12), ui.dp(16), ui.dp(12));
        add(column, card, top);
        return card;
    }

    private void toggle(LinearLayout card, String title, String help, String key, boolean normal, Runnable changed) {
        android.widget.Switch box = new android.widget.Switch(this);
        box.setChecked(prefs.on(key, normal));
        int[][] states = {{android.R.attr.state_checked}, {}};
        box.setThumbTintList(new android.content.res.ColorStateList(states, new int[] {ui.tint, ui.muted}));
        box.setTrackTintList(new android.content.res.ColorStateList(states, new int[] {ui.tint, ui.muted}));
        box.setContentDescription(title);
        box.setOnCheckedChangeListener((v, on) -> { prefs.put(key, on); if (changed != null) changed.run(); });
        LinearLayout row = texts(title, help);
        row.addView(box);
        row.setOnClickListener(v -> box.toggle());
        card.addView(row);
    }

    private void choice(LinearLayout card, String title, String help, String[][] options, String key, String normal, Runnable changed) {
        String value = prefs.text(key, normal), name = options[0][1];
        for (String[] o : options) if (o[0].equals(value)) name = o[1];
        LinearLayout row = texts(title, help);
        TextView shown = ui.label(name, 14, ui.muted, true);
        shown.setGravity(Gravity.END);
        shown.setMaxWidth(ui.dp(130));
        row.addView(shown);
        row.setOnClickListener(v -> sheet(title, (list, close) -> {
            for (String[] o : options) {
                row(list, null, o[1], o[0].equals(prefs.text(key, normal)) ? "Choisi" : null, () -> {
                    close.run();
                    prefs.put(key, o[0]);
                    shown.setText(o[1]);
                    if (changed != null) changed.run();
                });
            }
        }));
        card.addView(row);
    }

    private LinearLayout texts(String title, String help) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setMinimumHeight(ui.dp(50));
        LinearLayout text = new LinearLayout(this);
        text.setOrientation(LinearLayout.VERTICAL);
        text.setPadding(0, ui.dp(7), ui.dp(12), ui.dp(7));
        text.addView(ui.label(title, 16, ui.text, false));
        if (help != null) text.addView(ui.label(help, 13, ui.muted, false));
        row.addView(text, new LinearLayout.LayoutParams(0, -2, 1));
        return row;
    }

    private void installUpdate() {
        toast("Téléchargement en cours. Android te demandera ensuite de confirmer.");
        Updater.install(this, update, () -> toast("Le téléchargement a échoué. Réessaie plus tard."));
    }

    // Panneau du bas

    private interface Fill { void into(LinearLayout list, Runnable close); }

    private void sheet(String title, Fill fill) {
        Dialog dialog = new Dialog(this);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        LinearLayout list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        list.setPadding(ui.dp(10), ui.dp(18), ui.dp(10), ui.dp(14));
        TextView head = ui.label(title, 18, ui.text, true);
        head.setPadding(ui.dp(12), 0, ui.dp(12), ui.dp(8));
        list.addView(head);
        fill.into(list, dialog::dismiss);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackground(ui.shape(ui.solid, 24));
        scroll.addView(list);
        dialog.setContentView(scroll);
        Window window = dialog.getWindow();
        window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
        window.setGravity(Gravity.BOTTOM);
        window.setLayout(Math.min(getResources().getDisplayMetrics().widthPixels - ui.dp(16), ui.dp(480)), -2);
        window.setWindowAnimations(android.R.style.Animation_InputMethod);
        dialog.show();
    }

    private void action(LinearLayout list, Runnable close, String icon, String title, String note, Runnable run) {
        ImageView image = new ImageView(this);
        image.setImageDrawable(new Ui.Art("i-" + icon, ui.text));
        row(list, image, title, note, () -> { close.run(); run.run(); });
    }

    private void row(LinearLayout list, ImageView image, String title, String note, Runnable run) {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(ui.dp(12), 0, ui.dp(12), 0);
        row.setBackground(ui.press(0, 14));
        if (image != null) {
            LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(ui.dp(24), ui.dp(24));
            size.rightMargin = ui.dp(16);
            row.addView(image, size);
        }
        row.addView(ui.label(title, 16, ui.text, false), new LinearLayout.LayoutParams(0, -2, 1));
        if (note != null) row.addView(ui.label(note, 14, ui.muted, false));
        row.setOnClickListener(v -> run.run());
        list.addView(row, new LinearLayout.LayoutParams(-1, ui.dp(50)));
    }

    // Divers

    private void add(LinearLayout parent, View child, int top) {
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(-1, -2);
        size.topMargin = ui.dp(top);
        parent.addView(child, size);
    }

    void launch(Intent intent) {
        try {
            startActivity(intent);
        } catch (ActivityNotFoundException e) {
            toast("Aucune app ne peut ouvrir ce lien.");
        }
    }

    private void toast(String message) {
        Toast.makeText(this, message, Toast.LENGTH_LONG).show();
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        boolean was = ui.dark;
        boolean night = (config.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        if (prefs.text("theme", "dark").equals("system") && was != night) build();
        else if (active == null && !settings) showHome();
        else applyInsets();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        Page page = current();
        if (settings) showHome();
        else if (page == null) moveTaskToBack(true);
        else if (page.fullscreen) page.session.exitFullScreen();
        else if (page.canGoBack) page.session.goBack();
        else if (tabs.get(active).size() > 1) closePopup(page);
        else goHome();
    }

    @Override
    protected void onDestroy() {
        main.removeCallbacksAndMessages(null);
        view.releaseSession();
        for (Deque<Page> pages : tabs.values()) for (Page p : pages) p.session.close();
        super.onDestroy();
    }
}
