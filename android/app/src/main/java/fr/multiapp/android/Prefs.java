package fr.multiapp.android;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Réglages, gardés sur le téléphone. */
final class Prefs {
    record Favorite(String service, String url, String title) { }

    private final SharedPreferences store;

    Prefs(Context context) {
        store = context.getSharedPreferences("prefs", Context.MODE_PRIVATE);
    }

    boolean on(String key, boolean normal) { return store.getBoolean(key, normal); }
    String text(String key, String normal) { return store.getString(key, normal); }
    long number(String key) { return store.getLong(key, 0); }
    void put(String key, boolean value) { store.edit().putBoolean(key, value).apply(); }
    void put(String key, String value) { store.edit().putString(key, value).apply(); }
    void put(String key, long value) { store.edit().putLong(key, value).apply(); }

    boolean shown(Service s) { return on("show." + s.id(), !s.extra()); }

    List<Service> services() {
        List<Service> list = new ArrayList<>();
        for (Service s : Service.ALL) if (shown(s)) list.add(s);
        return list;
    }

    List<Favorite> favorites() {
        List<Favorite> list = new ArrayList<>();
        try {
            JSONArray saved = new JSONArray(text("favorites", "[]"));
            for (int i = 0; i < saved.length(); i++) {
                JSONObject o = saved.getJSONObject(i);
                Service s = Service.find(o.getString("service"));
                if (s != null && s.owns(o.getString("url"))) list.add(new Favorite(s.id(), o.getString("url"), o.getString("title")));
            }
        } catch (JSONException ignored) {
            // Liste illisible : on repart de zéro plutôt que de bloquer l'accueil.
        }
        return list;
    }

    /** Ajoute la page, ou la retire si elle y est déjà. Renvoie vrai si elle vient d'être ajoutée. */
    boolean toggleFavorite(Favorite page) {
        List<Favorite> list = favorites();
        boolean removed = list.removeIf(f -> f.url().equals(page.url()));
        if (!removed) list.add(0, page);
        JSONArray saved = new JSONArray();
        try {
            for (Favorite f : list) saved.put(new JSONObject().put("service", f.service()).put("url", f.url()).put("title", f.title()));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        put("favorites", saved.toString());
        return !removed;
    }

    boolean isFavorite(String url) {
        Set<String> urls = new HashSet<>();
        for (Favorite f : favorites()) urls.add(f.url());
        return urls.contains(url);
    }
}
