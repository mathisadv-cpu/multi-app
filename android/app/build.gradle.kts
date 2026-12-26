import groovy.json.JsonSlurper
import java.util.Properties

plugins { id("com.android.application") }

// Même numéro de version que l'app Windows.
val app = (JsonSlurper().parse(rootProject.file("../src-tauri/tauri.conf.json")) as Map<*, *>)["version"] as String
val (major, minor, patch) = app.split(".").map(String::toInt)

// Clé de publication, hors du dépôt. Sans elle, l'APK est signé avec la clé de debug.
val key = File(System.getProperty("user.home"), ".tauri/multi-app-android.properties")
val signature = Properties().apply { if (key.exists()) key.inputStream().use { load(it) } }

// arm64-v8a : tous les téléphones récents. x86_64 : émulateur (-Pabi=x86_64).
val abi = (findProperty("abi") ?: "arm64-v8a") as String

android {
    namespace = "fr.multiapp.android"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "fr.multiapp.android"
        minSdk = 26
        targetSdk = 36
        versionCode = major * 10000 + minor * 100 + patch
        // Une version d'essai ne porte pas le numéro exact : « npm run release » la refuse.
        versionName = if (abi == "arm64-v8a") app else "$app-essai"
        ndk { abiFilters += abi }
    }
    signingConfigs {
        if (key.exists()) create("publication") {
            storeFile = File(key.parentFile, signature.getProperty("storeFile"))
            storePassword = signature.getProperty("password")
            keyAlias = "multi-app"
            keyPassword = signature.getProperty("password")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.getByName(if (key.exists()) "publication" else "debug")
        }
    }
    buildFeatures { buildConfig = true }
    dependenciesInfo { includeInApk = false }
    // Bibliothèques natives compressées : l'APK est bien plus petit à télécharger.
    packaging { jniLibs { useLegacyPackaging = true } }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].assets.srcDir(layout.buildDirectory.dir("pages").get().asFile)
}

// Les scripts des pages sont ceux de l'app Windows.
val pages = tasks.register<Copy>("pages") {
    into(layout.buildDirectory.dir("pages/multiapp"))
    val source = rootProject.file("../src-tauri")
    from("$source/vendor/twitch-ad-solutions/vaft.user.js", "$source/src/twitch-mute.js")
    for ((name, limit) in mapOf("quality-high.js" to "1080", "quality-highest.js" to "Infinity")) {
        from("$source/src/quality.js") {
            rename { name }
            // Sur téléphone, YouTube garde le format que la puce sait lire sans vider la batterie.
            filter { it.replace("= __LIMIT__", "= $limit").replace("= __SOURCE__", "= false") }
        }
    }
}
tasks.named("preBuild") { dependsOn(pages) }

dependencies {
    implementation("org.mozilla.geckoview:geckoview-$abi:162.0.20261218144139")
    implementation("androidx.core:core:1.19.1")
}
