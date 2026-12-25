package fr.multiapp.android;

import android.net.Uri;

import java.util.List;

/** Même liste que SERVICES dans src-tauri/src/services.rs et ui/app.js. */
record Service(String id, String name, String url, List<String> domains, String search,
               int panel, int ink, int logo, String text, String app, boolean paid, boolean extra) {

    static final List<Service> ALL = List.of(
        new Service("youtube", "YouTube", "https://m.youtube.com/", List.of("youtube.com", "youtu.be"),
            "https://m.youtube.com/results?search_query=%s", 0xfff50031, 0xffffffff, 0xffffffff, null, "com.google.android.youtube", false, false),
        new Service("netflix", "Netflix", "https://www.netflix.com/browse", List.of("netflix.com"),
            "https://www.netflix.com/search?q=%s", 0xff050505, 0xffffffff, 0xffe50914, null, "com.netflix.mediaclient", true, false),
        new Service("crunchyroll", "Crunchyroll", "https://www.crunchyroll.com/fr/", List.of("crunchyroll.com"),
            "https://www.crunchyroll.com/fr/search?q=%s", 0xffff6a13, 0xff1c0a00, 0xff1c0a00, null, "com.crunchyroll.crunchyroid", true, false),
        new Service("disney", "Disney+", "https://www.disneyplus.com/fr-fr/home", List.of("disneyplus.com"),
            null, 0xff0e2f7d, 0xffffffff, 0xffffffff, null, "com.disney.disneyplus", true, false),
        new Service("prime", "Prime Video", "https://www.primevideo.com/", List.of("primevideo.com", "amazon.fr", "amazon.com"),
            "https://www.primevideo.com/search?phrase=%s", 0xff36a9ff, 0xff00182b, 0xff00182b, null, "com.amazon.avod.thirdpartyclient", true, false),
        new Service("tiktok", "TikTok", "https://www.tiktok.com/", List.of("tiktok.com"),
            "https://www.tiktok.com/search?q=%s", 0xff0a0a0c, 0xffffffff, 0xffffffff, null, "com.zhiliaoapp.musically", false, false),
        new Service("twitch", "Twitch", "https://m.twitch.tv/", List.of("twitch.tv"),
            "https://m.twitch.tv/search?term=%s", 0xff8237f5, 0xffffffff, 0xffffffff, null, "tv.twitch.android.app", false, false),
        new Service("adn", "ADN", "https://animationdigitalnetwork.com/", List.of("animationdigitalnetwork.com", "animationdigitalnetwork.fr"),
            null, 0xff1257d6, 0xffffffff, 0xffffffff, "ADN", null, true, true),
        new Service("arte", "Arte", "https://www.arte.tv/fr/", List.of("arte.tv"),
            "https://www.arte.tv/fr/search/?q=%s", 0xfff4481e, 0xff1f0700, 0xff1f0700, "arte", "tv.arte.plus7", false, true),
        new Service("francetv", "France TV", "https://www.france.tv/", List.of("france.tv", "francetelevisions.fr"),
            "https://www.france.tv/recherche/?q=%s", 0xff0f5c63, 0xffffffff, 0xffffffff, "f.tv", null, false, true),
        new Service("hbomax", "HBO Max", "https://www.hbomax.com/fr/fr", List.of("hbomax.com", "max.com"),
            null, 0xff24124d, 0xffffffff, 0xffffffff, null, "com.wbd.stream", true, true),
        new Service("canal", "Canal+", "https://www.canalplus.com/", List.of("canalplus.com", "canal-plus.com"),
            null, 0xff0b0b0c, 0xffffffff, 0xffffffff, "C+", "com.canal.android.canal", true, true),
        new Service("spotify", "Spotify", "https://open.spotify.com/", List.of("spotify.com"),
            "https://open.spotify.com/search/%s", 0xff1ed760, 0xff00210c, 0xff00210c, null, "com.spotify.music", true, true));

    /** Pages de connexion tierces : elles s'ouvrent par-dessus et renvoient la session au service. */
    private static final List<String> LOGIN = List.of("accounts.google.com", "appleid.apple.com", "facebook.com",
        "x.com", "twitter.com", "discord.com", "login.live.com");

    static Service find(String id) {
        for (Service s : ALL) if (s.id.equals(id)) return s;
        return null;
    }

    /** Le texte est encodé, jamais collé tel quel. */
    String searchUrl(String query) {
        return search.replace("%s", Uri.encode(query.trim()));
    }

    boolean owns(String url) {
        Uri uri = Uri.parse(url);
        return "https".equals(uri.getScheme()) && uri.getUserInfo() == null && in(uri, domains);
    }

    enum Route { POPUP, SAME, BROWSER, BLOCK }

    /** Où ouvrir une nouvelle fenêtre demandée par une page. */
    Route route(String url) {
        Uri uri = Uri.parse(url);
        boolean web = isWeb(url);
        if (url.isEmpty() || url.equals("about:blank") || (web && in(uri, LOGIN))) return Route.POPUP;
        if (!web) return Route.BLOCK;
        return in(uri, domains) ? Route.SAME : Route.BROWSER;
    }

    static boolean isWeb(String url) {
        return url.startsWith("https://") || url.startsWith("http://");
    }

    private static boolean in(Uri uri, List<String> domains) {
        String host = uri.getHost();
        if (host == null) return false;
        for (String d : domains) if (host.equals(d) || host.endsWith("." + d)) return true;
        return false;
    }
}
