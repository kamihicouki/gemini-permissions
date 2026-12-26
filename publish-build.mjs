import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const base = new URL("./", import.meta.url);
const baseDir = fileURLToPath(base);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", base), "utf8"));
if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(manifest.version)) {
  throw new Error("manifest.json に3桁のバージョンを指定してください。");
}

function resolveBranchName() {
  try {
    const raw = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: baseDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    if (raw && raw !== "HEAD") return raw;
    const sha = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
      cwd: baseDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    return sha || "detached";
  } catch {
    return "local";
  }
}

function resolveDriveRepoDir() {
  if (process.env.GEMINI_PERMISSIONS_SKIP_DRIVE === "1") return null;
  const home = homedir();
  const candidates = [
    process.env.GEMINI_PERMISSIONS_DRIVE_DIR,
    join(home, "Library/CloudStorage/GoogleDrive-kamihicouki@gmail.com/My Drive/repo/gemini-permissions"),
    join(home, "Library/CloudStorage/GoogleDrive-kamihicouki@gmail.com/マイドライブ/repo/gemini-permissions")
  ].filter(Boolean);
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  return null;
}

function writeBuildBundle(targetDir, runtimeFiles, extraFiles, buildInfo) {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  for (const name of [...runtimeFiles, ...extraFiles]) {
    const dest = join(targetDir, name);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(baseDir, name), dest);
  }
  for (const dir of ["_locales", "icons"]) {
    const srcDir = join(baseDir, dir);
    if (existsSync(srcDir)) {
      cpSync(srcDir, join(targetDir, dir), { recursive: true });
    }
  }
  // Write build-info.json LAST so dev auto-reloader never sees partial bundles
  writeFileSync(join(targetDir, "build-info.json"), buildInfo);
}

const runtimeFiles = [
  "manifest.json",
  "background.js",
  "page-bridge.js",
  "content.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "storage/text-search-utils.mjs",
  "storage/project-utils.mjs",
  "storage/usage-meter-utils.mjs",
  "storage/patrol-throttle-utils.mjs",
  "storage/smooth-loop-utils.mjs",
  "storage/idb-store.mjs",
  "storage/sqlite-engine.mjs",
  "storage/db-worker.mjs",
  "storage/db-client.mjs",
  "agy/controller.mjs",
  "agy/remote.mjs",
  "agy/pins.mjs",
  "agy/attachment.mjs",
  "agy/context.mjs",
  "agy/markdown.mjs",
  "agy/composer.js",
  "agy/composer-menu.css",
  "agy/surface-bar.js",
  "agy/surface-bar.css",
  "agy/attachment-settings.html",
  "agy/attachment-settings.mjs",
  "agy/panel.css",
  "vendor/readability.js",
  "vendor/turndown.js",
  "vendor/sqlite/sqlite3.mjs",
  "vendor/sqlite/sqlite3.wasm"
];

const extraVendorFiles = [
  "vendor/README.md",
  "vendor/readability.LICENSE.md",
  "vendor/turndown.LICENSE",
  "vendor/sqlite/LICENSE.md"
].filter((name) => existsSync(join(baseDir, name)));

const files = {};
for (const name of runtimeFiles) {
  const path = fileURLToPath(new URL(name, base));
  if (name.endsWith(".js") || name.endsWith(".mjs")) {
    execFileSync(process.execPath, ["--check", path], { stdio: "inherit" });
  }
  files[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
}

const buildInfo = JSON.stringify({ version: manifest.version, files }, null, 2) + "\n";

const temporary = new URL(`build-info.json.${process.pid}.tmp`, base);
const marker = new URL("build-info.json", base);
writeFileSync(temporary, buildInfo, { flag: "wx" });
renameSync(temporary, marker);

const branch = resolveBranchName();
const safeBranch = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "default";
const distBranchDir = join(baseDir, "dist", safeBranch);
writeBuildBundle(distBranchDir, runtimeFiles, extraVendorFiles, buildInfo);

const driveRepoDir = resolveDriveRepoDir();
if (driveRepoDir) {
  const sameDirectory = realpathSync(driveRepoDir) === realpathSync(baseDir);
  const driveDistBranchDir = join(driveRepoDir, "dist", safeBranch);
  if (!sameDirectory) {
    writeBuildBundle(driveDistBranchDir, runtimeFiles, extraVendorFiles, buildInfo);
  }
  console.log(`ビルド ${manifest.version} を登録し、dist/${safeBranch}/ および Google Drive (${driveDistBranchDir}) へ反映しました。`);
} else {
  console.log(`ビルド ${manifest.version} を登録し、dist/${safeBranch}/ へ出力しました。`);
}
