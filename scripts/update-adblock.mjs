// Récupère la dernière version officielle d'uBlock Origin Lite dans src-tauri/ublock.
// Ses listes de filtres sont livrées avec lui : à relancer avant chaque nouvelle version de l'app.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const target = join(import.meta.dirname, "..", "src-tauri", "ublock");
const api = "https://api.github.com/repos/uBlockOrigin/uBOL-home/releases/latest";

const get = async (url) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return response;
};

const release = await (await get(api)).json();
const asset = release.assets.find((a) => a.name.endsWith(".edge.zip"));
if (!asset?.digest) throw new Error("archive Edge ou empreinte introuvable");

const zip = Buffer.from(await (await get(asset.browser_download_url)).arrayBuffer());
const digest = `sha256:${createHash("sha256").update(zip).digest("hex")}`;
if (digest !== asset.digest) throw new Error("empreinte incorrecte, archive refusée");

const work = mkdtempSync(join(tmpdir(), "ublock-"));
const unpacked = join(work, "ublock");
mkdirSync(unpacked);
writeFileSync(join(work, "ublock.zip"), zip);
// tar de Windows (bsdtar) : lit les zip, contrairement à celui de Git Bash.
execFileSync(join(process.env.SystemRoot, "System32", "tar.exe"), ["-xf", join(work, "ublock.zip"), "-C", unpacked]);
const { version } = JSON.parse(readFileSync(join(unpacked, "manifest.json"), "utf8"));

const previous = join(work, "previous");
try { renameSync(target, previous); } catch (e) { if (e.code !== "ENOENT") throw e; }
renameSync(unpacked, target);
rmSync(work, { recursive: true });
console.log(`uBlock Origin Lite ${version} prêt dans src-tauri/ublock`);
