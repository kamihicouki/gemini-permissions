#!/usr/bin/env node
// One-command installer / uninstaller for Gemini Gravity Chrome Agent Bridge.
// Registers Chrome Native Messaging Host ("com.kamihicouki.gemini_gravity_bridge"),
// deploys runtime scripts to ~/.gemini-gravity/runtime, generates Ed25519 identity + Bearer token,
// and optionally configures a fixed Cloudflare Tunnel domain (e.g. gravity-cdp.solutus.jp) or macOS LaunchAgent.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadOrCreateBridgeConfig, resolveBridgeHome, saveBridgeConfig } from "./config.mjs";

export const NATIVE_HOST_NAME = "com.kamihicouki.gemini_gravity_bridge";
export const LAUNCH_AGENT_LABEL = "jp.solutus.gemini-gravity-bridge";

const here = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv) {
  const out = {
    extensionId: "",
    domain: "",
    provider: "",
    relayUrl: "",
    tunnelToken: "",
    port: 0,
    homeDir: "",
    launchAgent: false,
    dryRun: false,
    uninstall: false
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if ((a === "--extension-id" || a === "--ext-id") && argv[i + 1]) {
      out.extensionId = argv[++i].trim();
    } else if (a === "--domain" && argv[i + 1]) {
      out.domain = argv[++i].trim();
    } else if (a === "--provider" && argv[i + 1]) {
      out.provider = argv[++i].trim();
    } else if (a === "--relay-url" && argv[i + 1]) {
      out.relayUrl = argv[++i].trim();
    } else if (a === "--tunnel-token" && argv[i + 1]) {
      out.tunnelToken = argv[++i].trim();
    } else if (a === "--port" && argv[i + 1]) {
      out.port = Number(argv[++i]);
    } else if (a === "--home" && argv[i + 1]) {
      out.homeDir = argv[++i].trim();
    } else if (a === "--launch-agent") {
      out.launchAgent = true;
    } else if (a === "--dry-run") {
      out.dryRun = true;
    } else if (a === "--uninstall") {
      out.uninstall = true;
    }
  }
  return out;
}

export function resolveChromeNativeHostsDirs(platform = process.platform, homedir = os.homedir()) {
  if (platform === "darwin") {
    const base = path.join(homedir, "Library", "Application Support");
    const primary = path.join(base, "Google", "Chrome", "NativeMessagingHosts");
    const extras = [
      path.join(base, "Google", "Chrome Canary", "NativeMessagingHosts"),
      path.join(base, "Chromium", "NativeMessagingHosts"),
      path.join(base, "Arc", "User Data", "NativeMessagingHosts"),
      path.join(base, "BraveSoftware", "Brave-Browser", "NativeMessagingHosts")
    ].filter((dir) => fs.existsSync(path.dirname(dir)));
    return [primary, ...extras];
  }
  if (platform === "linux") {
    const cfg = process.env.XDG_CONFIG_HOME || path.join(homedir, ".config");
    const primary = path.join(cfg, "google-chrome", "NativeMessagingHosts");
    const extras = [
      path.join(cfg, "chromium", "NativeMessagingHosts")
    ].filter((dir) => fs.existsSync(path.dirname(dir)));
    return [primary, ...extras];
  }
  throw new Error(`Unsupported platform for Native Messaging installer: ${platform}`);
}

export function buildWrapperShellScript(runtimeDir, homeDir, preferredNode = process.execPath) {
  return `#!/bin/sh
set -eu
export GRAVITY_BRIDGE_HOME=${JSON.stringify(homeDir)}
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/.volta/bin:$HOME/.local/bin:$PATH"

NODE_BIN=${JSON.stringify(preferredNode)}
if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
fi
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  echo "[gravity-bridge] Node.js (>=18) not found" >&2
  exit 1
fi

exec "$NODE_BIN" ${JSON.stringify(path.join(runtimeDir, "native-host.mjs"))}
`;
}

export function runInstall(rawOpts = {}) {
  const extensionId = String(rawOpts.extensionId || "").trim();
  if (!/^[a-p]{32}$/.test(extensionId)) {
    throw new Error(
      "使い方: node bridge-host/install.mjs --extension-id <32文字のChrome拡張ID> [--domain gravity-cdp.solutus.jp] [--provider quick|relay|named] [--launch-agent] [--dry-run] [--uninstall]"
    );
  }

  const homeDir = resolveBridgeHome(rawOpts.homeDir);
  const runtimeDir = path.join(homeDir, "runtime");
  const wrapperPath = path.join(runtimeDir, "native-host.sh");
  const hostDirs = resolveChromeNativeHostsDirs();
  const manifest = {
    name: NATIVE_HOST_NAME,
    description: "Gemini Gravity Chrome Agent CDP Bridge Host",
    path: wrapperPath,
    type: "stdio",
    allowed_origins: [`chrome-extension://${extensionId}/`]
  };

  if (rawOpts.dryRun) {
    return {
      action: rawOpts.uninstall ? "uninstall" : "install",
      homeDir,
      runtimeDir,
      hostDirs,
      manifest
    };
  }

  if (rawOpts.uninstall) {
    const removed = [];
    for (const dir of hostDirs) {
      const p = path.join(dir, `${NATIVE_HOST_NAME}.json`);
      if (fs.existsSync(p)) {
        fs.rmSync(p, { force: true });
        removed.push(p);
      }
    }
    return { action: "uninstall", removed };
  }

  // 1. Copy runtime files
  fs.mkdirSync(runtimeDir, { recursive: true, mode: 0o700 });
  const runtimeFiles = [
    "config.mjs",
    "daemon.mjs",
    "native-framing.mjs",
    "native-host.mjs",
    "tunnel-manager.mjs",
    "cli.mjs"
  ];
  for (const file of runtimeFiles) {
    const src = path.join(here, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(runtimeDir, file));
    }
  }
  fs.writeFileSync(wrapperPath, buildWrapperShellScript(runtimeDir, homeDir), { mode: 0o755 });

  // 2. Initialize / update persistent config
  const loaded = loadOrCreateBridgeConfig(homeDir);
  let cfg = loaded.config;
  const nextTunnel = { ...cfg.tunnel };
  if (rawOpts.domain) {
    nextTunnel.provider = "named";
    nextTunnel.customDomain = rawOpts.domain.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  }
  if (rawOpts.provider && ["quick", "relay", "named"].includes(rawOpts.provider)) {
    nextTunnel.provider = rawOpts.provider;
  }
  if (rawOpts.relayUrl) {
    nextTunnel.relayUrl = rawOpts.relayUrl.replace(/\/+$/, "");
    if (!rawOpts.provider) nextTunnel.provider = "relay";
  }
  if (rawOpts.tunnelToken) {
    nextTunnel.namedTunnelToken = rawOpts.tunnelToken;
  }
  cfg = saveBridgeConfig(
    {
      ...cfg,
      port: rawOpts.port > 0 ? rawOpts.port : cfg.port,
      tunnel: nextTunnel
    },
    homeDir
  );

  // 3. Write Native Messaging manifest atomically
  const registeredPaths = [];
  for (const dir of hostDirs) {
    fs.mkdirSync(dir, { recursive: true });
    const target = path.join(dir, `${NATIVE_HOST_NAME}.json`);
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
    fs.renameSync(tmp, target);
    registeredPaths.push(target);
  }

  // 4. Optional macOS LaunchAgent to keep tunnel warm from login
  let launchAgentPath = "";
  if (rawOpts.launchAgent && process.platform === "darwin") {
    const laDir = path.join(os.homedir(), "Library", "LaunchAgents");
    fs.mkdirSync(laDir, { recursive: true });
    launchAgentPath = path.join(laDir, `${LAUNCH_AGENT_LABEL}.plist`);
    const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LAUNCH_AGENT_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${path.join(runtimeDir, "daemon.mjs")}</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>GRAVITY_BRIDGE_HOME</key>
    <string>${homeDir}</string>
    <key>PATH</key>
    <string>/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${path.join(homeDir, "daemon.log")}</string>
  <key>StandardErrorPath</key>
  <string>${path.join(homeDir, "daemon.log")}</string>
</dict>
</plist>
`;
    fs.writeFileSync(launchAgentPath, plist, { mode: 0o644 });
  }

  return {
    action: "install",
    homeDir,
    port: cfg.port,
    deviceSlug: cfg.identity.deviceSlug,
    provider: cfg.tunnel.provider,
    customDomain: cfg.tunnel.customDomain,
    registeredPaths,
    launchAgentPath
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  try {
    const opts = parseArgs(process.argv.slice(2));
    const result = runInstall(opts);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } catch (err) {
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(2);
  }
}
