package fr.multiapp.android;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Scanner;
import java.util.function.Consumer;

/** Cherche une version plus récente sur GitHub. Android refuse un APK signé avec une autre clé. */
final class Updater {
    private static final String REPO = "https://github.com/mathisadv-cpu/multi-app/releases/download/";
    private static final String LATEST = "https://api.github.com/repos/mathisadv-cpu/multi-app/releases/latest";

    record Update(String version, String url) { }

    /** Appelle found avec la mise à jour, ou null s'il n'y en a pas ; failed si GitHub ne répond pas. */
    static void check(Consumer<Update> found, Runnable failed) {
        Handler main = new Handler(Looper.getMainLooper());
        new Thread(() -> {
            try {
                HttpURLConnection connection = (HttpURLConnection) new URL(LATEST).openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                String body;
                try (InputStream in = connection.getInputStream(); Scanner scanner = new Scanner(in, StandardCharsets.UTF_8.name())) {
                    body = scanner.useDelimiter("\\A").next();
                } finally {
                    connection.disconnect();
                }
                JSONObject release = new JSONObject(body);
                String version = release.getString("tag_name").replaceFirst("^v", "");
                JSONArray assets = release.getJSONArray("assets");
                Update update = null;
                for (int i = 0; i < assets.length(); i++) {
                    String url = assets.getJSONObject(i).getString("browser_download_url");
                    if (url.startsWith(REPO) && url.endsWith("_android.apk") && newer(version, BuildConfig.VERSION_NAME)) update = new Update(version, url);
                }
                Update result = update;
                main.post(() -> found.accept(result));
            } catch (Exception e) {
                main.post(failed);
            }
        }).start();
    }

    static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.min(x.length, y.length); i++) {
            int gap = Integer.parseInt(x[i]) - Integer.parseInt(y[i]);
            if (gap != 0) return gap > 0;
        }
        return x.length > y.length;
    }

    /** Télécharge l'APK (Android affiche l'avancement), puis ouvre l'installateur du téléphone. */
    static void install(Context context, Update update, Runnable failed) {
        DownloadManager downloads = context.getSystemService(DownloadManager.class);
        String type = "application/vnd.android.package-archive";
        long id = downloads.enqueue(new DownloadManager.Request(Uri.parse(update.url))
            .setTitle("Rust Multi App " + update.version)
            .setMimeType(type)
            .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
            .setDestinationInExternalFilesDir(context, null, "multi-app-" + update.version + ".apk"));
        Context app = context.getApplicationContext();
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) {
                if (intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1) != id) return;
                app.unregisterReceiver(this);
                Uri file = downloads.getUriForDownloadedFile(id);
                if (file == null) {
                    failed.run();
                    return;
                }
                context.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(file, type)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
            }
        };
        IntentFilter done = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        // Cette annonce vient du système, donc d'une autre app.
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(receiver, done, Context.RECEIVER_EXPORTED);
        else app.registerReceiver(receiver, done);
    }

    private Updater() { }
}
