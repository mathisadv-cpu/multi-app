// Publie sur GitHub l'installateur Windows (npm run build) et l'APK Android (npm run apk) déjà construits et signés.
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tauri = join(import.meta.dirname, "..", "src-tauri");
const { version, plugins } = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8"));
const repo = new URL(plugins.updater.endpoints[0]).pathname.split("/").slice(1, 3).join("/");
const built = join(tauri, "target", "release", "bundle", "nsis", `Rust Multi App_${version}_x64-setup.exe`);
// npm coupe un texte de plusieurs lignes : dans ce cas, donner un fichier .md.
const given = process.argv[2] ?? `Version ${version}`;
const notes = given.endsWith(".md") ? readFileSync(given, "utf8") : given;

const out = mkdtempSync(join(tmpdir(), "multi-app-"));
const name = `RustMultiApp_${version}_x64-setup.exe`;
copyFileSync(built, join(out, name));
writeFileSync(join(out, "latest.json"), JSON.stringify({
  version,
  notes,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": {
      signature: readFileSync(`${built}.sig`, "utf8"),
      url: `https://github.com/${repo}/releases/download/v${version}/${name}`,
    },
  },
}, null, 2));

// L'app Android cherche un fichier qui finit par « _android.apk » dans la dernière version.
const files = [join(out, name), join(out, "latest.json")];
const apk = join(tauri, "..", "android", "app", "build", "outputs", "apk", "release");
const apkInfo = existsSync(join(apk, "output-metadata.json")) && JSON.parse(readFileSync(join(apk, "output-metadata.json"), "utf8")).elements[0];
if (apkInfo?.versionName === version) {
  files.push(join(out, `RustMultiApp_${version}_android.apk`));
  copyFileSync(join(apk, apkInfo.outputFile), files.at(-1));
} else {
  console.warn(`Pas d'APK en version ${version} : lance « npm run apk » pour mettre aussi les téléphones à jour.`);
}

const gh = join(process.env.ProgramFiles, "GitHub CLI", "gh.exe");
execFileSync(gh, ["release", "create", `v${version}`, ...files,
  "--repo", repo, "--title", `Rust Multi App ${version}`, "--notes", notes, "--latest"], { stdio: "inherit" });
