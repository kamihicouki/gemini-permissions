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
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const base = new URL("./", import.meta.url);
const baseDir = fileURLToPath(base);

export const SHARED_RUNTIME_FILES = [
  "manifest.json",
  "background.js",
  "page-bridge.js",
  "content.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "storage/text-search-utils.mjs",
  "storage/project-utils.mjs",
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

export const OSS_BRIDGE_FILES = [
  "bridge-ext/controller.mjs",
  "bridge-ext/semantic-dom.mjs"
];

export const BRIDGE_HOST_FILES = [
  "bridge-host/config.mjs",
  "bridge-host/daemon.mjs",
  "bridge-host/native-framing.mjs",
  "bridge-host/native-host.mjs",
  "bridge-host/tunnel-manager.mjs",
  "bridge-host/install.mjs",
  "bridge-host/cli.mjs"
];

const CWS_FORBIDDEN_PATTERNS = [
  /chrome\.debugger\b/,
  /"debugger"/,
  /\bconnectNative\b/,
  /"nativeMessaging"/
];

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

export function buildManifestForEdition(rootManifest, edition) {
  const clone = structuredClone(rootManifest);
  if (edition === "oss") {
    const perms = new Set(clone.permissions || []);
    perms.add("debugger");
    perms.add("nativeMessaging");
    clone.permissions = Array.from(perms);
  }
  return clone;
}

export function verifyCleanCwsDirectory(dirPath) {
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (/\.(js|mjs|json)$/i.test(entry)) {
        const text = readFileSync(full, "utf8");
        for (const pat of CWS_FORBIDDEN_PATTERNS) {
          if (pat.test(text)) {
            throw new Error(`CWS static guard failed: forbidden pattern ${pat} found in ${full}`);
          }
        }
      }
    }
  };
  walk(dirPath);
}

export function writeEditionBundle({
  targetDir,
  edition = "oss",
  rootManifest,
  extraVendorFiles = [],
  includeBuildInfo = true
}) {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });

  const runtimeList =
    edition === "oss"
      ? [...SHARED_RUNTIME_FILES, ...OSS_BRIDGE_FILES]
      : [...SHARED_RUNTIME_FILES, "bridge-ext/controller.mjs"];

  for (const name of SHARED_RUNTIME_FILES) {
    if (name === "manifest.json") continue;
    const dest = join(targetDir, name);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(baseDir, name), dest);
  }

  if (edition === "oss") {
    for (const name of OSS_BRIDGE_FILES) {
      const dest = join(targetDir, name);
      mkdirSync(dirname(dest), { recursive: true });
      copyFileSync(join(baseDir, name), dest);
    }
  } else {
    // CWS edition swaps bridge-ext/controller.mjs with the zero-privilege stub
    const dest = join(targetDir, "bridge-ext/controller.mjs");
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(baseDir, "bridge-ext/cws-stub.mjs"), dest);
  }

  for (const name of extraVendorFiles) {
    const dest = join(targetDir, name);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(baseDir, name), dest);
  }

  const emittedManifest = buildManifestForEdition(rootManifest, edition);
  writeFileSync(join(targetDir, "manifest.json"), JSON.stringify(emittedManifest, null, 2) + "\n");

  for (const dir of ["_locales", "icons"]) {
    const srcDir = join(baseDir, dir);
    if (existsSync(srcDir)) {
      cpSync(srcDir, join(targetDir, dir), { recursive: true });
    }
  }

  if (edition === "cws") {
    verifyCleanCwsDirectory(targetDir);
  }

  const files = {};
  for (const name of runtimeList) {
    const p = join(targetDir, name);
    files[name] = createHash("sha256").update(readFileSync(p)).digest("hex");
  }
  const buildInfo = JSON.stringify({ version: emittedManifest.version, edition, files }, null, 2) + "\n";

  if (includeBuildInfo) {
    // Write build-info.json LAST so dev auto-reloader never sees partial bundles
    writeFileSync(join(targetDir, "build-info.json"), buildInfo);
  }

  return { buildInfo, files };
}

function parseCliArgs(argv) {
  let edition = "all";
  let outDir = "";
  let includeBuildInfo = true;
  for (const arg of argv) {
    if (arg.startsWith("--edition=")) {
      edition = arg.slice("--edition=".length).trim();
    } else if (arg.startsWith("--out-dir=")) {
      outDir = arg.slice("--out-dir=".length).trim();
    } else if (arg === "--no-build-info") {
      includeBuildInfo = false;
    }
  }
  return { edition, outDir, includeBuildInfo };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const manifest = JSON.parse(readFileSync(new URL("manifest.json", base), "utf8"));
  if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(manifest.version)) {
    throw new Error("manifest.json に3桁のバージョンを指定してください。");
  }

  const scriptsToCheck = [
    ...SHARED_RUNTIME_FILES.filter((f) => f.endsWith(".js") || f.endsWith(".mjs")),
    ...OSS_BRIDGE_FILES,
    "bridge-ext/cws-stub.mjs",
    ...BRIDGE_HOST_FILES
  ];
  for (const name of scriptsToCheck) {
    const p = join(baseDir, name);
    if (existsSync(p)) {
      execFileSync(process.execPath, ["--check", p], { stdio: "inherit" });
    }
  }

  const extraVendorFiles = [
    "vendor/README.md",
    "vendor/readability.LICENSE.md",
    "vendor/turndown.LICENSE",
    "vendor/sqlite/LICENSE.md"
  ].filter((name) => existsSync(join(baseDir, name)));

  const cli = parseCliArgs(process.argv.slice(2));

  if (cli.outDir) {
    const targetEdition = cli.edition === "cws" ? "cws" : "oss";
    const resolvedOut = resolve(baseDir, cli.outDir);
    writeEditionBundle({
      targetDir: resolvedOut,
      edition: targetEdition,
      rootManifest: manifest,
      extraVendorFiles,
      includeBuildInfo: cli.includeBuildInfo
    });
    console.log(`ビルド ${manifest.version} (${targetEdition}) を ${resolvedOut} へ出力しました。`);
    process.exit(0);
  }

  // Root build-info.json reflects root source tree digests
  const rootFiles = {};
  for (const name of [...SHARED_RUNTIME_FILES, ...OSS_BRIDGE_FILES]) {
    const p = join(baseDir, name);
    rootFiles[name] = createHash("sha256").update(readFileSync(p)).digest("hex");
  }
  const rootBuildInfo = JSON.stringify({ version: manifest.version, edition: "source", files: rootFiles }, null, 2) + "\n";
  const temporary = new URL(`build-info.json.${process.pid}.tmp`, base);
  const marker = new URL("build-info.json", base);
  writeFileSync(temporary, rootBuildInfo, { flag: "wx" });
  renameSync(temporary, marker);

  const branch = resolveBranchName();
  const safeBranch = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "default";
  const builtTargets = [];

  if (cli.edition === "all" || cli.edition === "oss") {
    const distBranchDir = join(baseDir, "dist", safeBranch);
    writeEditionBundle({
      targetDir: distBranchDir,
      edition: "oss",
      rootManifest: manifest,
      extraVendorFiles,
      includeBuildInfo: true
    });
    builtTargets.push(`dist/${safeBranch}/ (oss)`);

    if (safeBranch !== "oss") {
      const distOssDir = join(baseDir, "dist", "oss");
      writeEditionBundle({
        targetDir: distOssDir,
        edition: "oss",
        rootManifest: manifest,
        extraVendorFiles,
        includeBuildInfo: true
      });
      builtTargets.push("dist/oss/ (oss)");
    }

    const driveRepoDir = resolveDriveRepoDir();
    if (driveRepoDir && realpathSync(driveRepoDir) !== realpathSync(baseDir)) {
      const driveDistBranchDir = join(driveRepoDir, "dist", safeBranch);
      writeEditionBundle({
        targetDir: driveDistBranchDir,
        edition: "oss",
        rootManifest: manifest,
        extraVendorFiles,
        includeBuildInfo: true
      });
      builtTargets.push(`Google Drive (${driveDistBranchDir})`);
    }
  }

  if (cli.edition === "all" || cli.edition === "cws") {
    const distCwsDir = join(baseDir, "dist", "cws");
    writeEditionBundle({
      targetDir: distCwsDir,
      edition: "cws",
      rootManifest: manifest,
      extraVendorFiles,
      includeBuildInfo: true
    });
    builtTargets.push("dist/cws/ (cws)");
  }

  console.log(`ビルド ${manifest.version} を出力しました: ${builtTargets.join(", ")}`);
}
