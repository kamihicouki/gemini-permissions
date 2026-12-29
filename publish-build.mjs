import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync
} from "node:fs";
const requireFromImportMeta = { readdirSync, statSync };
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

function atomicWriteFile(destPath, contentBuffer) {
  mkdirSync(dirname(destPath), { recursive: true });
  const tmpPath = `${destPath}.tmp.${process.pid}.${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmpPath, contentBuffer);
  renameSync(tmpPath, destPath);
}

function orderBundleFilesDependencyFirst(fileList) {
  const rank = (name) => {
    if (name.startsWith("vendor/")) return 10;
    if (name.startsWith("storage/")) return 20;
    if (name.startsWith("agy/")) return 30;
    if (name.startsWith("i18n/")) return 35;
    if (name.endsWith(".css") || name === "popup.html" || name.endsWith(".html")) return 40;
    if (name === "page-bridge.js" || name === "content.js" || name === "popup.js") return 50;
    if (name === "background.js") return 80;
    if (name === "manifest.json") return 90;
    return 60;
  };
  return [...fileList].sort((a, b) => rank(a) - rank(b));
}

function pruneStaleBundleFiles(dirPath, allowedRelPaths, rootDir = dirPath) {
  if (!existsSync(dirPath)) return;
  const { readdirSync, statSync } = requireFromImportMeta;
  for (const entry of readdirSync(dirPath)) {
    if (entry.includes(".tmp.")) continue;
    const abs = join(dirPath, entry);
    const rel = abs.slice(rootDir.length + 1).replace(/\\/g, "/");
    if (rel.startsWith("_locales/") || rel === "_locales" || rel.startsWith("icons/") || rel === "icons") continue;
    const st = statSync(abs, { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) {
      pruneStaleBundleFiles(abs, allowedRelPaths, rootDir);
    } else if (!allowedRelPaths.has(rel)) {
      rmSync(abs, { force: true });
    }
  }
}

function writeBuildBundle(targetDir, runtimeFiles, extraFiles, buildInfo) {
  // v4.19.17: Update files atomically in-place in dependency-first order without wiping targetDir,
  // so Chrome unpacked MV3 Service Worker wake never hits ERR_FILE_NOT_FOUND during Google Drive sync.
  mkdirSync(targetDir, { recursive: true });
  for (const dir of ["_locales", "icons"]) {
    const srcDir = join(baseDir, dir);
    if (existsSync(srcDir)) {
      cpSync(srcDir, join(targetDir, dir), { recursive: true });
    }
  }
  const orderedFiles = orderBundleFilesDependencyFirst([...extraFiles, ...runtimeFiles]);
  for (const name of orderedFiles) {
    const dest = join(targetDir, name);
    atomicWriteFile(dest, readFileSync(join(baseDir, name)));
  }
  const allowed = new Set([...orderedFiles, "build-info.json"]);
  pruneStaleBundleFiles(targetDir, allowed, targetDir);
  // Write build-info.json STRICTLY LAST via atomic rename so dev auto-reloader never sees partial bundles
  atomicWriteFile(join(targetDir, "build-info.json"), Buffer.from(buildInfo, "utf8"));
}

const runtimeFiles = [
  "manifest.json",
  "background.js",
  "i18n/patterns.js",
  "i18n/runtime.js",
  "i18n/dicts/en.json",
  "i18n/dicts/zh-CN.json",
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
for (const name of [...runtimeFiles, ...extraVendorFiles]) {
  const path = fileURLToPath(new URL(name, base));
  if (name.endsWith(".js") || name.endsWith(".mjs")) {
    execFileSync(process.execPath, ["--check", path], { stdio: "inherit" });
  }
  files[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
}

const buildInfo = JSON.stringify({ version: manifest.version, bundleComplete: true, files }, null, 2) + "\n";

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
