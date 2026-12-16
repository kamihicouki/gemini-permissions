#!/usr/bin/env node
// Pure HTTPS CLI client for Gemini Gravity Chrome Agent Bridge.
// Designed for Gemini Spark (works cleanly without WebSockets over TLS Inspection Gateways),
// shell automation, and local scripts.
//
// Env vars:
//   GRAVITY_CDP_URL            (e.g. https://gravity-cdp.solutus.jp or http://127.0.0.1:9229)
//   GRAVITY_CDP_TOKEN          (Bearer token ggb_...)
//   CF_ACCESS_CLIENT_ID        (optional Cloudflare Access Service Token ID)
//   CF_ACCESS_CLIENT_SECRET    (optional Cloudflare Access Service Token Secret)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveBridgeHome } from "./config.mjs";

function loadDefaults() {
  let url = (process.env.GRAVITY_CDP_URL || "").trim().replace(/\/+$/, "");
  let token = (process.env.GRAVITY_CDP_TOKEN || "").trim();
  if (!url || !token) {
    const cfgPath = path.join(resolveBridgeHome(), "config.json");
    if (fs.existsSync(cfgPath)) {
      try {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
        if (!url) url = `http://127.0.0.1:${cfg.port || 9229}`;
        if (!token) token = cfg.authToken || "";
      } catch {}
    }
  }
  return {
    url: url || "http://127.0.0.1:9229",
    token,
    cfId: (process.env.CF_ACCESS_CLIENT_ID || "").trim(),
    cfSecret: (process.env.CF_ACCESS_CLIENT_SECRET || "").trim()
  };
}

export async function invokeBridgeHttp(endpointPath, { method = "GET", body, env = loadDefaults() } = {}) {
  const headers = {
    Accept: "application/json, text/markdown"
  };
  if (env.token) {
    headers.Authorization = `Bearer ${env.token}`;
  }
  if (env.cfId && env.cfSecret) {
    headers["CF-Access-Client-Id"] = env.cfId;
    headers["CF-Access-Client-Secret"] = env.cfSecret;
  }
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(`${env.url}${endpointPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const contentType = res.headers.get("content-type") || "";
  const raw = await res.text();
  if (contentType.includes("text/markdown")) {
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${raw}`);
    return raw;
  }
  let parsed;
  try {
    parsed = raw ? JSON.parse(raw) : {};
  } catch {
    parsed = { raw };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${parsed.error || raw}`);
  }
  return parsed;
}

async function main() {
  const [cmd = "status", arg1, arg2] = process.argv.slice(2);
  let out;

  if (cmd === "status") {
    out = await invokeBridgeHttp("/v1/status");
  } else if (cmd === "tabs") {
    out = await invokeBridgeHttp("/v1/tabs");
  } else if (cmd === "help") {
    out = await invokeBridgeHttp("/v1/help");
    process.stdout.write(typeof out === "string" ? out : `${JSON.stringify(out, null, 2)}\n`);
    return;
  } else if (cmd === "observe") {
    const body = arg1 ? JSON.parse(arg1) : {};
    out = await invokeBridgeHttp("/v1/observe", { method: "POST", body });
  } else if (cmd === "act") {
    const body = JSON.parse(arg1 || "{}");
    out = await invokeBridgeHttp("/v1/act", { method: "POST", body });
  } else if (cmd === "batch") {
    const body = JSON.parse(arg1 || "{}");
    out = await invokeBridgeHttp("/v1/batch", { method: "POST", body });
  } else if (cmd === "cdp") {
    const body = arg2 ? { method: arg1, params: JSON.parse(arg2) } : JSON.parse(arg1 || "{}");
    out = await invokeBridgeHttp("/v1/cdp", { method: "POST", body });
  } else if (cmd === "screenshot") {
    const outPath = arg1 || "";
    const shot = await invokeBridgeHttp("/v1/screenshot", { method: "POST", body: { format: "png" } });
    if (outPath && shot.data) {
      fs.writeFileSync(outPath, Buffer.from(shot.data, "base64"));
      out = { ok: true, tabId: shot.tabId, savedTo: outPath };
    } else {
      out = shot;
    }
  } else if (cmd === "events") {
    out = await invokeBridgeHttp("/v1/events");
  } else if (cmd === "detach") {
    out = await invokeBridgeHttp("/v1/detach", { method: "POST", body: {} });
  } else {
    throw new Error(
      `Unknown command "${cmd}". Available: status | tabs | help | observe | act | batch | cdp | screenshot | events | detach`
    );
  }

  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().catch((err) => {
    process.stderr.write(`[gravity-cdp] ${err?.message || err}\n`);
    process.exit(1);
  });
}
