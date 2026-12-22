// Publie l'installateur déjà construit et signé (npm run build) sur GitHub.
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tauri = join(import.meta.dirname, "..", "src-tauri");
const { version, plugins } = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8"));
const repo = new URL(plugins.updater.endpoints[0]).pathname.split("/").slice(1, 3).join("/");
const built = join(tauri, "target", "release", "bundle", "nsis", `Multi App_${version}_x64-setup.exe`);
const notes = process.argv[2] ?? `Version ${version}`;

const out = mkdtempSync(join(tmpdir(), "multi-app-"));
const name = `MultiApp_${version}_x64-setup.exe`;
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

const gh = join(process.env.ProgramFiles, "GitHub CLI", "gh.exe");
execFileSync(gh, ["release", "create", `v${version}`, join(out, name), join(out, "latest.json"),
  "--repo", repo, "--title", `Multi App ${version}`, "--notes", notes, "--latest"], { stdio: "inherit" });
