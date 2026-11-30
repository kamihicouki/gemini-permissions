import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const base = new URL("./", import.meta.url);
const manifest = JSON.parse(readFileSync(new URL("manifest.json", base), "utf8"));
if (!/^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/.test(manifest.version)) {
  throw new Error("manifest.json に3桁のバージョンを指定してください。");
}

const files = {};
for (const name of ["manifest.json", "background.js", "content.js", "popup.html", "popup.css", "popup.js"]) {
  const path = fileURLToPath(new URL(name, base));
  if (name.endsWith(".js")) execFileSync(process.execPath, ["--check", path], { stdio: "inherit" });
  files[name] = createHash("sha256").update(readFileSync(path)).digest("hex");
}

const temporary = new URL(`build-info.json.${process.pid}.tmp`, base);
const marker = new URL("build-info.json", base);
writeFileSync(temporary, JSON.stringify({ version: manifest.version, files }, null, 2) + "\n", { flag: "wx" });
renameSync(temporary, marker);
console.log(`ビルド ${manifest.version} を登録しました。`);
