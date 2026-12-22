// Construit l'installateur signé. La clé privée reste hors du projet : la perdre
// empêcherait les apps déjà installées d'accepter de nouvelles mises à jour.
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const key = join(homedir(), ".tauri", "multi-app.key");
const args = ["build"];
const env = { ...process.env };
if (existsSync(key)) {
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(key, "utf8");
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "";
} else {
  console.warn("Clé de signature absente : installateur créé sans mise à jour automatique.");
  args.push("--config", JSON.stringify({ bundle: { createUpdaterArtifacts: false } }));
}
const cli = join(import.meta.dirname, "..", "node_modules", "@tauri-apps", "cli", "tauri.js");
process.exit(spawnSync(process.execPath, [cli, ...args], { stdio: "inherit", env }).status ?? 1);
