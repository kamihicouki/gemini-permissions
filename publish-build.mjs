import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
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

const runtimeFiles = ["manifest.json", "background.js", "content.js", "popup.html", "popup.css", "popup.js"];
const files = {};
for (const name of runtimeFiles) {
  const path = fileURLToPath(new URL(name, base));
  if (name.endsWith(".js")) execFileSync(process.execPath, ["--check", path], { stdio: "inherit" });
  files[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
}

const buildInfo = JSON.stringify({ version: manifest.version, files }, null, 2) + "\n";

// ルート直下の build-info.json をアトミック更新
const temporary = new URL(`build-info.json.${process.pid}.tmp`, base);
const marker = new URL("build-info.json", base);
writeFileSync(temporary, buildInfo, { flag: "wx" });
renameSync(temporary, marker);

// ブランチ別の最新拡張ビルドを dist/<branch>/ へ出力
const branch = resolveBranchName();
const safeBranch = branch.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "default";
const distBranchDir = join(baseDir, "dist", safeBranch);
rmSync(distBranchDir, { recursive: true, force: true });
mkdirSync(distBranchDir, { recursive: true });
for (const name of runtimeFiles) {
  copyFileSync(join(baseDir, name), join(distBranchDir, name));
}
writeFileSync(join(distBranchDir, "build-info.json"), buildInfo);

console.log(`ビルド ${manifest.version} を登録し、dist/${safeBranch}/ へ出力しました。`);
