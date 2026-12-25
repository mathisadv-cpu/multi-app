// Construit l'installateur signé. La clé privée reste hors du projet : la perdre
// empêcherait les apps déjà installées d'accepter de nouvelles mises à jour.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";

const key = join(homedir(), ".tauri", "multi-app.key");
const args = ["build"];
const env = { ...process.env };
// Rust inscrit dans l'app le chemin des sources compilées, donc le nom du compte Windows : on le masque.
env.CARGO_ENCODED_RUSTFLAGS = `--remap-path-prefix=${homedir()}=~`;
if (existsSync(key)) {
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(key, "utf8");
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "";
} else {
  console.warn("Clé de signature absente : installateur créé sans mise à jour automatique.");
  args.push("--config", JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
}
const cli = join(import.meta.dirname, "..", "node_modules", "@tauri-apps", "cli", "tauri.js");
const status = spawnSync(process.execPath, [cli, ...args], { stdio: "inherit", env }).status ?? 1;
if (status) process.exit(status);

const target = env.CARGO_TARGET_DIR ?? join(import.meta.dirname, "..", "src-tauri", "target");
const app = readFileSync(join(target, "release", "multi-app.exe"));
const home = homedir().split(sep).slice(-2); // « Users » et le nom du compte
const traces = ["\\", "/"].flatMap((slash) => ["latin1", "utf16le"].map((code) => Buffer.from(home.join(slash), code)));
if (traces.some((trace) => app.includes(trace))) {
  console.error("Le nom du compte Windows est encore dans l'app : ne pas publier cette version.");
  process.exit(1);
}
