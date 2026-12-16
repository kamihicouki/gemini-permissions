// Multi-Tier Tunnel Manager for Gemini Gravity Bridge Host.
// Supports:
//   1. "quick": Warm Cloudflare Quick Tunnel (*.trycloudflare.com) — zero-account persistent across panel open/close
//   2. "relay": Deterministic persistent random URL (Workers Edge Relay w/ Ed25519 slug or Tailscale Funnel *.ts.net)
//   3. "named": Custom Fixed Domain via Cloudflare Named Tunnel (e.g. gravity-cdp.solutus.jp)

import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";

const QUICK_URL_REGEX = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i;

export function findBinary(name, extraPaths = []) {
  if (name === "cloudflared" && process.env.CLOUDFLARED_BIN && fs.existsSync(process.env.CLOUDFLARED_BIN)) {
    return process.env.CLOUDFLARED_BIN;
  }
  const candidates = [
    ...extraPaths,
    `/opt/homebrew/bin/${name}`,
    `/usr/local/bin/${name}`,
    `/usr/bin/${name}`
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  try {
    const resolved = execFileSync("/usr/bin/which", [name], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
    if (resolved) return resolved;
  } catch {}
  return null;
}

function detectTailscaleHttpsUrl() {
  const bin = findBinary("tailscale", ["/Applications/Tailscale.app/Contents/MacOS/Tailscale"]);
  if (!bin) return "";
  try {
    const raw = execFileSync(bin, ["status", "--json"], {
      encoding: "utf8",
      timeout: 2500,
      stdio: ["ignore", "pipe", "ignore"]
    });
    const parsed = JSON.parse(raw);
    const dnsName = String(parsed?.Self?.DNSName || "").replace(/\.$/, "");
    if (dnsName) return `https://${dnsName}`;
  } catch {}
  return "";
}

export function createTunnelManager({
  localPort,
  deviceSlug,
  initialTunnel = {},
  disableSpawn = false,
  onChange = () => {}
} = {}) {
  let currentCfg = {
    provider: initialTunnel.provider || "quick",
    customDomain: initialTunnel.customDomain || "",
    relayUrl: initialTunnel.relayUrl || "",
    namedTunnelToken: initialTunnel.namedTunnelToken || ""
  };
  let childProc = null;
  let state = {
    provider: currentCfg.provider,
    publicUrl: "",
    tunnelState: "idle",
    tunnelError: ""
  };

  function emit(patch) {
    state = { ...state, ...patch };
    try {
      onChange(getSnapshot());
    } catch {}
  }

  function getSnapshot() {
    return { ...state };
  }

  function stopChild() {
    if (childProc) {
      const p = childProc;
      childProc = null;
      try {
        p.kill("SIGTERM");
      } catch {}
    }
  }

  function start() {
    stopChild();
    const provider = currentCfg.provider || "quick";

    if (provider === "named") {
      const domain = String(currentCfg.customDomain || "")
        .trim()
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "");
      if (!domain) {
        emit({
          provider: "named",
          publicUrl: "",
          tunnelState: "misconfigured",
          tunnelError: "固定ドメイン名（例: gravity-cdp.solutus.jp）を設定してください"
        });
        return;
      }
      const publicUrl = `https://${domain}`;
      if (currentCfg.namedTunnelToken && !disableSpawn) {
        const bin = findBinary("cloudflared");
        if (!bin) {
          emit({
            provider: "named",
            publicUrl,
            tunnelState: "cloudflared-missing",
            tunnelError: "cloudflared が見つかりません（brew install cloudflared）"
          });
          return;
        }
        const proc = spawn(bin, ["tunnel", "--no-autoupdate", "run", "--token", currentCfg.namedTunnelToken], {
          stdio: ["ignore", "pipe", "pipe"]
        });
        childProc = proc;
        emit({
          provider: "named",
          publicUrl,
          tunnelState: "active",
          tunnelError: ""
        });
        proc.on("exit", (code) => {
          if (childProc === proc) {
            childProc = null;
            emit({
              tunnelState: "stopped",
              tunnelError: code ? `cloudflared exited (${code})` : ""
            });
          }
        });
        return;
      }

      // External cloudflared daemon routes customDomain -> http://127.0.0.1:<localPort>
      emit({
        provider: "named",
        publicUrl,
        tunnelState: "external-named-active",
        tunnelError: ""
      });
      return;
    }

    if (provider === "relay") {
      let url = String(currentCfg.relayUrl || "").trim().replace(/\/+$/, "");
      if (url) {
        if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
        if (url.includes("{slug}")) {
          url = url.replace(/\{slug\}/g, deviceSlug);
        }
        emit({
          provider: "relay",
          publicUrl: url,
          tunnelState: "active",
          tunnelError: ""
        });
        return;
      }
      const tsUrl = disableSpawn ? "" : detectTailscaleHttpsUrl();
      if (tsUrl) {
        emit({
          provider: "relay",
          publicUrl: tsUrl,
          tunnelState: "tailscale-funnel",
          tunnelError: ""
        });
        return;
      }
      emit({
        provider: "relay",
        publicUrl: "",
        tunnelState: "relay-unconfigured",
        tunnelError: `Relay URL（推奨スラッグ: ${deviceSlug}）または Tailscale Funnel を設定してください`
      });
      return;
    }

    // Default: "quick" (Warm Cloudflare Quick Tunnel *.trycloudflare.com)
    if (disableSpawn) {
      emit({
        provider: "quick",
        publicUrl: "",
        tunnelState: "local-only",
        tunnelError: ""
      });
      return;
    }

    const bin = findBinary("cloudflared");
    if (!bin) {
      emit({
        provider: "quick",
        publicUrl: "",
        tunnelState: "cloudflared-missing",
        tunnelError: "cloudflared 未導入のためローカル (127.0.0.1) のみ有効です。`brew install cloudflared` で外部ランダムURLが自動発行されます"
      });
      return;
    }

    emit({
      provider: "quick",
      publicUrl: "",
      tunnelState: "starting",
      tunnelError: ""
    });

    const proc = spawn(
      bin,
      ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${localPort}`],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    childProc = proc;

    const inspectChunk = (chunk) => {
      const text = chunk.toString("utf8");
      const match = QUICK_URL_REGEX.exec(text);
      if (match && state.publicUrl !== match[0]) {
        emit({
          provider: "quick",
          publicUrl: match[0],
          tunnelState: "active",
          tunnelError: ""
        });
      }
    };

    proc.stdout?.on("data", inspectChunk);
    proc.stderr?.on("data", inspectChunk);
    proc.on("error", (err) => {
      if (childProc === proc) {
        childProc = null;
        emit({
          tunnelState: "error",
          tunnelError: err?.message || "cloudflared の起動に失敗しました"
        });
      }
    });
    proc.on("exit", (code) => {
      if (childProc === proc) {
        childProc = null;
        emit({
          tunnelState: "stopped",
          tunnelError: code ? `cloudflared exited (${code})` : ""
        });
      }
    });
  }

  function reconfigure(nextTunnel = {}) {
    currentCfg = {
      ...currentCfg,
      ...nextTunnel
    };
    start();
    return getSnapshot();
  }

  function stop() {
    stopChild();
    emit({ tunnelState: "stopped" });
  }

  return {
    start,
    stop,
    reconfigure,
    getSnapshot
  };
}
