#!/usr/bin/env node
// Gemini Gravity Bridge Host Daemon
// Terminates Cloudflare Tunnel / Local HTTP requests (pure HTTPS GET/POST + Streamable HTTP MCP /mcp)
// and bridges them over local UNIX socket IPC to native-host.mjs -> Gemini Gravity Chrome Extension.

import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import {
  generateAuthToken,
  loadOrCreateBridgeConfig,
  saveBridgeConfig,
  verifyBearerToken
} from "./config.mjs";
import { createTunnelManager } from "./tunnel-manager.mjs";

const MAX_BODY_BYTES = 16 * 1024 * 1024;
const MAX_RING_EVENTS = 250;

export function resolveIpcSocketPath(homeDir) {
  const candidate = path.join(homeDir, "bridge.sock");
  if (Buffer.byteLength(candidate, "utf8") <= 96) {
    return candidate;
  }
  const hash = crypto.createHash("sha256").update(homeDir).digest("hex").slice(0, 14);
  return path.join(os.tmpdir(), `ggb-${hash}.sock`);
}

export const MCP_TOOLS = [
  {
    name: "gravity_status",
    description:
      "Check Gemini Gravity Chrome Bridge connection state, active permission mode (inspect/confirm/turbo), tab scope, and attached tabs.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "gravity_list_tabs",
    description: "List Chrome tabs currently permitted within Gemini Gravity's active tab scope.",
    inputSchema: { type: "object", properties: {} }
  },
  {
    name: "gravity_observe",
    description:
      "Inspect a Chrome tab and return a compact ~2-4KB semantic interactive element map with @e1, @e2 refs, bounding boxes, and visible text excerpt. Always call this before gravity_act.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer", description: "Optional target tabId (defaults to active allowed tab)" },
        maxElements: { type: "integer", description: "Max interactive elements to return (default 120)" },
        includeText: { type: "boolean", description: "Include visible page text excerpt (default true)" },
        selector: { type: "string", description: "Optional CSS root selector to scope observation" }
      }
    }
  },
  {
    name: "gravity_act",
    description:
      "Perform a trusted hardware-level CDP interaction (click, dblclick, type, press, hover, scroll, select, navigate, wait) using an @eN ref from gravity_observe or a CSS selector.",
    inputSchema: {
      type: "object",
      required: ["action"],
      properties: {
        tabId: { type: "integer" },
        action: {
          type: "string",
          enum: ["click", "dblclick", "type", "press", "hover", "focus", "scroll", "select", "navigate", "wait"]
        },
        ref: { type: "string", description: "Element ref from gravity_observe, e.g. '@e3'" },
        selector: { type: "string", description: "Fallback CSS selector if ref is not used" },
        text: { type: "string", description: "Text to type (works with Quill, Trusted Types, React)" },
        clear: { type: "boolean", description: "Clear existing field content before typing" },
        submit: { type: "boolean", description: "Press Enter after typing" },
        key: { type: "string", description: "Key name for press action, e.g. 'Enter', 'Escape', 'Tab'" },
        url: { type: "string", description: "Target URL for navigate action" },
        deltaY: { type: "number", description: "Vertical scroll pixels (positive = down)" },
        waitMs: { type: "integer", description: "Optional post-action wait in ms" },
        observeAfter: { type: "boolean", description: "Return updated observation in the same call" }
      }
    }
  },
  {
    name: "gravity_batch",
    description:
      "Execute multiple browser steps sequentially in a single HTTP roundtrip and optionally return the resulting page observation.",
    inputSchema: {
      type: "object",
      required: ["steps"],
      properties: {
        tabId: { type: "integer" },
        steps: {
          type: "array",
          description: "Array of action step objects (same fields as gravity_act)",
          items: { type: "object" }
        },
        stopOnError: { type: "boolean" },
        observeAfter: { type: "boolean" }
      }
    }
  },
  {
    name: "gravity_screenshot",
    description: "Capture a viewport screenshot (PNG or JPEG) of the target Chrome tab via CDP.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer" },
        format: { type: "string", enum: ["png", "jpeg"] },
        quality: { type: "integer" }
      }
    }
  },
  {
    name: "gravity_cdp",
    description:
      "Send a raw Chrome DevTools Protocol (CDP 1.3) command (e.g. Runtime.evaluate, Accessibility.getFullAXTree, Page.getNavigationHistory) to the target tab.",
    inputSchema: {
      type: "object",
      required: ["method"],
      properties: {
        tabId: { type: "integer" },
        method: { type: "string" },
        params: { type: "object" }
      }
    }
  },
  {
    name: "gravity_open_tab",
    description: "Open a new Chrome tab inside the isolated 'Gravity CDP' tab group.",
    inputSchema: {
      type: "object",
      required: ["url"],
      properties: {
        url: { type: "string" },
        active: { type: "boolean" }
      }
    }
  },
  {
    name: "gravity_get_events",
    description: "Read buffered Console, Exception, Network, and Page navigation events from attached tabs.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer" },
        since: { type: "integer", description: "Epoch ms filter" }
      }
    }
  },
  {
    name: "gravity_detach",
    description: "Immediately detach chrome.debugger from one or all tabs, dismissing Chrome's debug infobar.",
    inputSchema: {
      type: "object",
      properties: {
        tabId: { type: "integer" }
      }
    }
  }
];

export async function startBridgeDaemon({
  homeDir: customHomeDir,
  port: overridePort,
  disableTunnelSpawn = false,
  rpcTimeoutMs = 70_000
} = {}) {
  const loaded = loadOrCreateBridgeConfig(customHomeDir);
  const { homeDir } = loaded;
  let config = loaded.config;
  const requestedPort = overridePort !== undefined ? Number(overridePort) : config.port;

  let activeExtSession = null;
  let rpcSeq = 0;
  const pendingRpcs = new Map();
  const cdpEventsRing = [];
  let actualPort = requestedPort;

  function pushCdpEvent(evt) {
    cdpEventsRing.push(evt);
    if (cdpEventsRing.length > MAX_RING_EVENTS) {
      cdpEventsRing.splice(0, cdpEventsRing.length - MAX_RING_EVENTS);
    }
  }

  const tunnelManager = createTunnelManager({
    localPort: requestedPort || 9229,
    deviceSlug: config.identity.deviceSlug,
    initialTunnel: config.tunnel,
    disableSpawn: disableTunnelSpawn,
    onChange: () => {
      broadcastStatusToExtension();
    }
  });

  function buildHostStatusPayload() {
    const t = tunnelManager.getSnapshot();
    return {
      daemonRunning: true,
      localUrl: `http://127.0.0.1:${actualPort}`,
      publicUrl: t.publicUrl || "",
      provider: t.provider,
      tunnelState: t.tunnelState,
      tunnelError: t.tunnelError,
      authToken: config.authToken,
      deviceSlug: config.identity.deviceSlug,
      updatedAt: Date.now()
    };
  }

  function sendToExtension(payload) {
    const sock = activeExtSession?.socket;
    if (!sock || sock.destroyed || !sock.writable) return false;
    try {
      sock.write(`${JSON.stringify(payload)}\n`, (err) => {
        if (err && activeExtSession?.socket === sock) {
          activeExtSession = null;
        }
      });
      return true;
    } catch {
      return false;
    }
  }

  function broadcastStatusToExtension() {
    sendToExtension({
      type: "host_status",
      status: buildHostStatusPayload()
    });
  }

  function failAllPendingRpcs(reason) {
    for (const item of pendingRpcs.values()) {
      clearTimeout(item.timer);
      item.reject(new Error(reason));
    }
    pendingRpcs.clear();
  }

  function callExtensionRpc(action, params = {}) {
    if (!activeExtSession || activeExtSession.socket.destroyed) {
      const err = new Error(
        "GEMINI_GRAVITY_PANEL_CLOSED: Gemini Gravity のサイドパネルが閉じているため操作できません（Chrome でサイドパネルを開くと即座に有効になります）"
      );
      err.statusCode = 503;
      err.code = "GEMINI_GRAVITY_PANEL_CLOSED";
      throw err;
    }
    rpcSeq += 1;
    const id = `rpc_${Date.now()}_${rpcSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRpcs.delete(id);
        const err = new Error(`EXTENSION_RPC_TIMEOUT: ${action} timed out after ${rpcTimeoutMs}ms`);
        err.statusCode = 504;
        reject(err);
      }, rpcTimeoutMs);

      pendingRpcs.set(id, { resolve, reject, timer });
      const sent = sendToExtension({
        type: "rpc_request",
        id,
        action,
        params
      });
      if (!sent) {
        clearTimeout(timer);
        pendingRpcs.delete(id);
        const err = new Error("GEMINI_GRAVITY_PANEL_CLOSED: Extension IPC write failed");
        err.statusCode = 503;
        reject(err);
      }
    });
  }

  // 1. Setup UNIX Domain Socket for Native Messaging Host IPC
  const sockPath = resolveIpcSocketPath(homeDir);
  try {
    if (fs.existsSync(sockPath)) fs.unlinkSync(sockPath);
  } catch {}

  const ipcServer = net.createServer((socket) => {
    const session = {
      socket,
      extensionId: "",
      version: "",
      extConfig: null,
      connectedAt: Date.now()
    };
    activeExtSession = session;
    broadcastStatusToExtension();

    const rl = readline.createInterface({ input: socket, crlfDelay: Infinity });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }

      if (msg.type === "hello") {
        session.extensionId = msg.extensionId || "";
        session.version = msg.version || "";
        session.extConfig = msg.config || null;
        if (msg.config?.tunnelPref) {
          // Sync non-secret tunnel mode preference if host has not overridden
          const tp = msg.config.tunnelPref;
          if (
            tp.provider &&
            (tp.provider !== config.tunnel.provider ||
              (tp.customDomain && tp.customDomain !== config.tunnel.customDomain) ||
              (tp.relayUrl && tp.relayUrl !== config.tunnel.relayUrl))
          ) {
            config = saveBridgeConfig(
              {
                ...config,
                tunnel: {
                  ...config.tunnel,
                  provider: tp.provider,
                  customDomain: tp.customDomain || config.tunnel.customDomain,
                  relayUrl: tp.relayUrl || config.tunnel.relayUrl
                }
              },
              homeDir
            );
            tunnelManager.reconfigure(config.tunnel);
          }
        }
        broadcastStatusToExtension();
        return;
      }

      if (msg.type === "config_sync") {
        session.extConfig = msg.config || session.extConfig;
        return;
      }

      if (msg.type === "request_status") {
        broadcastStatusToExtension();
        return;
      }

      if (msg.type === "configure_tunnel" && msg.tunnel) {
        const nextTunnel = {
          ...config.tunnel,
          provider: ["quick", "relay", "named"].includes(msg.tunnel.provider)
            ? msg.tunnel.provider
            : config.tunnel.provider,
          customDomain:
            msg.tunnel.customDomain !== undefined
              ? String(msg.tunnel.customDomain).trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
              : config.tunnel.customDomain,
          relayUrl:
            msg.tunnel.relayUrl !== undefined
              ? String(msg.tunnel.relayUrl).trim().replace(/\/+$/, "")
              : config.tunnel.relayUrl,
          namedTunnelToken:
            msg.tunnel.namedTunnelToken !== undefined && msg.tunnel.namedTunnelToken !== ""
              ? String(msg.tunnel.namedTunnelToken).trim()
              : config.tunnel.namedTunnelToken
        };
        config = saveBridgeConfig({ ...config, tunnel: nextTunnel }, homeDir);
        tunnelManager.reconfigure(config.tunnel);
        broadcastStatusToExtension();
        return;
      }

      if (msg.type === "rotate_token") {
        config = saveBridgeConfig({ ...config, authToken: generateAuthToken() }, homeDir);
        broadcastStatusToExtension();
        return;
      }

      if (msg.type === "cdp_event") {
        pushCdpEvent({
          tabId: msg.tabId,
          method: msg.method,
          params: msg.params,
          at: msg.at || Date.now()
        });
        return;
      }

      if (msg.type === "panel_closing") {
        if (activeExtSession === session) {
          activeExtSession = null;
          failAllPendingRpcs("GEMINI_GRAVITY_PANEL_CLOSED: Side Panel closed");
        }
        return;
      }

      if (msg.type === "rpc_response" && msg.id != null) {
        const pending = pendingRpcs.get(msg.id);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingRpcs.delete(msg.id);
        if (msg.ok) {
          pending.resolve(msg.result);
        } else {
          const err = new Error(msg.error || "Extension RPC error");
          err.statusCode = classifyErrorStatus(msg.error);
          pending.reject(err);
        }
      }
    });

    const cleanup = () => {
      if (activeExtSession === session) {
        activeExtSession = null;
        failAllPendingRpcs("GEMINI_GRAVITY_PANEL_CLOSED: Side Panel disconnected");
      }
    };
    socket.on("close", cleanup);
    socket.on("error", cleanup);
  });

  await new Promise((resolve, reject) => {
    ipcServer.once("error", reject);
    ipcServer.listen(sockPath, () => {
      try {
        fs.chmodSync(sockPath, 0o600);
      } catch {}
      resolve();
    });
  });

  // 2. Setup Local + Tunnel HTTP/1.1 & Streamable HTTP MCP Server
  const httpServer = http.createServer(async (req, res) => {
    try {
      const urlObj = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
      const pathname = urlObj.pathname;

      if (req.method === "GET" && pathname === "/healthz") {
        return sendJson(res, 200, {
          ok: true,
          panelOpen: Boolean(activeExtSession),
          provider: tunnelManager.getSnapshot().provider,
          deviceSlug: config.identity.deviceSlug
        });
      }

      // Authenticate all other routes
      const token = extractAuthToken(req);
      if (!verifyBearerToken(config.authToken, token)) {
        return sendJson(res, 401, {
          ok: false,
          code: "UNAUTHORIZED",
          error: "Valid Authorization: Bearer <token> header is required"
        });
      }

      if (req.method === "GET" && (pathname === "/v1/help" || pathname === "/llms.txt")) {
        const baseUrl =
          tunnelManager.getSnapshot().publicUrl || `http://127.0.0.1:${actualPort}`;
        const md = buildSelfDescribingMarkdown({
          baseUrl,
          localUrl: `http://127.0.0.1:${actualPort}`,
          panelOpen: Boolean(activeExtSession),
          extConfig: activeExtSession?.extConfig,
          deviceSlug: config.identity.deviceSlug
        });
        res.writeHead(200, { "Content-Type": "text/markdown; charset=utf-8" });
        res.end(md);
        return;
      }

      if (req.method === "GET" && pathname === "/v1/status") {
        let extState = null;
        if (activeExtSession) {
          extState = await callExtensionRpc("status", {}).catch(() => null);
        }
        return sendJson(res, 200, {
          ok: true,
          panelOpen: Boolean(activeExtSession),
          deviceSlug: config.identity.deviceSlug,
          localUrl: `http://127.0.0.1:${actualPort}`,
          tunnel: tunnelManager.getSnapshot(),
          extension: extState
        });
      }

      if (req.method === "GET" && pathname === "/v1/events") {
        const tabIdFilter = urlObj.searchParams.get("tabId");
        const sinceFilter = Number(urlObj.searchParams.get("since") || 0);
        const events = cdpEventsRing.filter((e) => {
          if (tabIdFilter != null && e.tabId !== Number(tabIdFilter)) return false;
          if (sinceFilter > 0 && e.at < sinceFilter) return false;
          return true;
        });
        return sendJson(res, 200, { ok: true, count: events.length, events });
      }

      if (req.method === "GET" && pathname === "/v1/tabs") {
        const result = await callExtensionRpc("list_tabs", {});
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/tabs/open") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("open_tab", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/observe") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("observe", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/act") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("act", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/batch") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("batch", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/screenshot") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("screenshot", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/cdp") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("cdp", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/v1/detach") {
        const body = await readJsonBody(req);
        const result = await callExtensionRpc("detach", body);
        return sendJson(res, 200, { ok: true, ...result });
      }

      if (req.method === "POST" && pathname === "/mcp") {
        const rpcPayload = await readJsonBody(req);
        const mcpResult = await handleMcpHttpPayload(rpcPayload, {
          callExtensionRpc,
          getEvents: ({ tabId, since } = {}) =>
            cdpEventsRing.filter((e) => {
              if (tabId != null && e.tabId !== Number(tabId)) return false;
              if (since != null && e.at < Number(since)) return false;
              return true;
            }),
          getStatus: async () => {
            const ext = activeExtSession ? await callExtensionRpc("status", {}).catch(() => null) : null;
            return {
              panelOpen: Boolean(activeExtSession),
              deviceSlug: config.identity.deviceSlug,
              localUrl: `http://127.0.0.1:${actualPort}`,
              tunnel: tunnelManager.getSnapshot(),
              extension: ext
            };
          }
        });
        if (mcpResult === null) {
          res.writeHead(202);
          res.end();
          return;
        }
        return sendJson(res, 200, mcpResult);
      }

      return sendJson(res, 404, { ok: false, error: `Route not found: ${req.method} ${pathname}` });
    } catch (error) {
      const status = Number(error?.statusCode) || classifyErrorStatus(error?.message) || 500;
      return sendJson(res, status, {
        ok: false,
        code: error?.code || extractErrorCode(error?.message),
        error: error?.message || "Internal Bridge Error"
      });
    }
  });

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(requestedPort, "127.0.0.1", () => {
      const addr = httpServer.address();
      actualPort = typeof addr === "object" && addr ? addr.port : requestedPort;
      resolve();
    });
  });

  const pidPath = path.join(homeDir, "daemon.json");
  fs.writeFileSync(
    pidPath,
    JSON.stringify({ pid: process.pid, port: actualPort, sockPath, startedAt: Date.now() }, null, 2),
    { mode: 0o600 }
  );

  tunnelManager.start();

  async function close() {
    const prevSock = activeExtSession?.socket;
    activeExtSession = null;
    if (prevSock && !prevSock.destroyed) {
      try { prevSock.destroy(); } catch {}
    }
    tunnelManager.stop();
    failAllPendingRpcs("Daemon shutting down");
    await new Promise((r) => ipcServer.close(() => r()));
    await new Promise((r) => httpServer.close(() => r()));
    try {
      if (fs.existsSync(sockPath)) fs.unlinkSync(sockPath);
    } catch {}
    try {
      if (fs.existsSync(pidPath)) fs.unlinkSync(pidPath);
    } catch {}
  }

  return {
    homeDir,
    port: actualPort,
    sockPath,
    getAuthToken: () => config.authToken,
    getDeviceSlug: () => config.identity.deviceSlug,
    getStatus: buildHostStatusPayload,
    close
  };
}

function extractAuthToken(req) {
  const auth = String(req.headers.authorization || "").trim();
  if (/^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, "").trim();
  }
  const headerToken = req.headers["x-gravity-token"];
  return typeof headerToken === "string" ? headerToken.trim() : "";
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error("Request body too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  if (chunks.length === 0) return {};
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    const err = new Error("Invalid JSON body");
    err.statusCode = 400;
    throw err;
  }
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function extractErrorCode(msg = "") {
  const match = /^([A-Z0-9_]{4,}):/.exec(String(msg));
  return match ? match[1] : "BRIDGE_ERROR";
}

function classifyErrorStatus(msg = "") {
  const text = String(msg || "");
  if (text.includes("GEMINI_GRAVITY_PANEL_CLOSED") || text.includes("BRIDGE_MODE_OFF")) return 503;
  if (text.includes("BRIDGE_READ_ONLY_MODE") || text.includes("BRIDGE_CONFIRM_DENIED") || text.includes("PROTECTED_URL") || text.includes("TAB_OUT_OF_SCOPE")) return 403;
  if (text.includes("TARGET_NOT_FOUND") || text.includes("NO_LEASED_TAB") || text.includes("NO_ACTIVE_ALLOWED_TAB")) return 404;
  if (text.includes("INVALID_") || text.includes("UNSUPPORTED_") || text.includes("MISSING_")) return 400;
  return 500;
}

async function handleMcpHttpPayload(payload, ctx) {
  if (Array.isArray(payload)) {
    const responses = (await Promise.all(payload.map((item) => handleSingleMcpRpc(item, ctx)))).filter(Boolean);
    return responses.length > 0 ? responses : null;
  }
  return await handleSingleMcpRpc(payload, ctx);
}

async function handleSingleMcpRpc(rpc, ctx) {
  if (!rpc || rpc.jsonrpc !== "2.0" || typeof rpc.method !== "string") {
    return {
      jsonrpc: "2.0",
      id: rpc?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" }
    };
  }

  // Notifications have no id
  if (rpc.id === undefined) {
    return null;
  }

  if (rpc.method === "initialize") {
    const clientVersion = rpc.params?.protocolVersion;
    const negotiated =
      clientVersion === "2025-03-26" ? "2025-03-26" : "2024-11-05";
    return {
      jsonrpc: "2.0",
      id: rpc.id,
      result: {
        protocolVersion: negotiated,
        capabilities: { tools: {} },
        serverInfo: {
          name: "gemini-gravity-chrome-bridge",
          version: "4.19.0"
        }
      }
    };
  }

  if (rpc.method === "ping") {
    return { jsonrpc: "2.0", id: rpc.id, result: {} };
  }

  if (rpc.method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id: rpc.id,
      result: { tools: MCP_TOOLS }
    };
  }

  if (rpc.method === "tools/call") {
    const name = rpc.params?.name;
    const args = rpc.params?.arguments || {};
    try {
      if (name === "gravity_status") {
        const status = await ctx.getStatus();
        return mcpTextResult(rpc.id, status);
      }
      if (name === "gravity_list_tabs") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("list_tabs", args));
      }
      if (name === "gravity_observe") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("observe", args));
      }
      if (name === "gravity_act") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("act", args));
      }
      if (name === "gravity_batch") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("batch", args));
      }
      if (name === "gravity_screenshot") {
        const shot = await ctx.callExtensionRpc("screenshot", args);
        return {
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({ tabId: shot.tabId, format: shot.format })
              },
              ...(shot.data
                ? [
                    {
                      type: "image",
                      data: shot.data,
                      mimeType: shot.mimeType || "image/png"
                    }
                  ]
                : [])
            ]
          }
        };
      }
      if (name === "gravity_cdp") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("cdp", args));
      }
      if (name === "gravity_open_tab") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("open_tab", args));
      }
      if (name === "gravity_get_events") {
        const events = ctx.getEvents(args);
        return mcpTextResult(rpc.id, { count: events.length, events });
      }
      if (name === "gravity_detach") {
        return mcpTextResult(rpc.id, await ctx.callExtensionRpc("detach", args));
      }
      return {
        jsonrpc: "2.0",
        id: rpc.id,
        error: { code: -32601, message: `Unknown tool: ${name}` }
      };
    } catch (error) {
      return {
        jsonrpc: "2.0",
        id: rpc.id,
        result: {
          isError: true,
          content: [{ type: "text", text: error?.message || String(error) }]
        }
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id: rpc.id,
    error: { code: -32601, message: `Method not found: ${rpc.method}` }
  };
}

function mcpTextResult(id, data) {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
    }
  };
}

function buildSelfDescribingMarkdown({ baseUrl, localUrl, panelOpen, extConfig, deviceSlug }) {
  const mode = extConfig?.mode || "unknown";
  const scope = extConfig?.scope || "active-tab";
  return `# Gemini Gravity Chrome Agent Bridge (${deviceSlug})

- **Public / Active Endpoint**: \`${baseUrl}\`
- **Local Endpoint**: \`${localUrl}\`
- **Side Panel Open (Kill-Switch)**: \`${panelOpen}\`
- **Permission Mode**: \`${mode}\` (\`inspect\` = read-only, \`confirm\` = prompt user on writes, \`turbo\` = auto-execute)
- **Allowed Tab Scope**: \`${scope}\`
- **Coexistence Note**: Namespaced as \`gravity_*\` — 100% conflict-free with \`canban\` (\`canban_*\` session manager).

## Recommended Fast Token-Saving Workflow (Pure HTTPS — Works from Gemini Spark without WebSockets)

1. **Observe (~2KB interactive ref map)**:
   \`POST ${baseUrl}/v1/observe\` with \`Authorization: Bearer <TOKEN>\`
   Returns \`elements: [{ "ref": "@e1", "role": "textbox", "name": "..." }, { "ref": "@e2", "role": "button", "name": "送信" }]\`.
2. **Act or Batch in 1 roundtrip**:
   \`POST ${baseUrl}/v1/batch\`
   \`\`\`json
   {
     "steps": [
       { "action": "type", "ref": "@e1", "text": "Hello from Gemini Spark", "clear": true },
       { "action": "click", "ref": "@e2", "waitMs": 500 }
     ],
     "observeAfter": true
   }
   \`\`\`
3. **Detach when finished (hides Chrome debug bar immediately)**:
   \`POST ${baseUrl}/v1/detach\`

## Endpoints
- \`GET /v1/status\` — Bridge & extension status
- \`GET /v1/tabs\` — Allowed tabs in current scope
- \`POST /v1/tabs/open\` — \`{ "url": "https://...", "active": false }\` (opens in \`Gravity CDP\` tab group)
- \`POST /v1/observe\` — Compact semantic DOM & \`@eN\` refs
- \`POST /v1/act\` — Single trusted CDP hardware input action
- \`POST /v1/batch\` — Multi-step batch execution + post-observation
- \`POST /v1/screenshot\` — \`{ "format": "jpeg", "quality": 80 }\` -> base64 screenshot
- \`POST /v1/cdp\` — Raw CDP 1.3 pass-through \`{ "method": "Runtime.evaluate", "params": { ... } }\`
- \`GET /v1/events\` — Recent Console / Exception / Network ring-buffer events
- \`POST /v1/detach\` — Detach \`chrome.debugger\`
- \`POST /mcp\` — Streamable HTTP MCP Server (\`gravity_*\` tools for Claude, Codex, Hermes, Cursor)
`;
}

// Standalone daemon entrypoint
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  startBridgeDaemon()
    .then((daemon) => {
      process.stderr.write(
        `[gravity-bridge-daemon] listening on 127.0.0.1:${daemon.port} (slug=${daemon.getDeviceSlug()}, sock=${daemon.sockPath})\n`
      );
      const shutdown = () => {
        void daemon.close().finally(() => process.exit(0));
      };
      process.on("SIGINT", shutdown);
      process.on("SIGTERM", shutdown);
    })
    .catch((err) => {
      process.stderr.write(`[gravity-bridge-daemon] fatal: ${err?.stack || err}\n`);
      process.exit(1);
    });
}
