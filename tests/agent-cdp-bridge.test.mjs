import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { test } from "node:test";

import {
  BRIDGE_TAB_GROUP_TITLE,
  createBridgeController,
  isBlockedBridgeUrl,
  NATIVE_HOST_NAME
} from "../bridge-ext/controller.mjs";
import { createBridgeController as createCwsStubController } from "../bridge-ext/cws-stub.mjs";
import {
  deriveDeviceSlugFromPublicKeyPem,
  loadOrCreateBridgeConfig
} from "../bridge-host/config.mjs";
import { MCP_TOOLS, startBridgeDaemon } from "../bridge-host/daemon.mjs";
import { runInstall } from "../bridge-host/install.mjs";
import { encodeNativeFrame, FrameDecoder } from "../bridge-host/native-framing.mjs";
import {
  verifyCleanCwsDirectory,
  writeEditionBundle
} from "../publish-build.mjs";

function createMockChrome({ tabs = [] } = {}) {
  const localStore = {};
  const attached = new Set();
  const cdpCalls = [];
  const nativeMessages = [];
  let nativePortListeners = null;
  let nativeDisconnected = false;

  const chrome = {
    runtime: {
      id: "emkbjmpcbfgkejmbhimnaegdndfdecij",
      lastError: null,
      getManifest: () => ({ version: "4.19.0" }),
      connectNative: (hostName) => {
        assert.equal(hostName, NATIVE_HOST_NAME);
        nativeDisconnected = false;
        const onMessageListeners = [];
        const onDisconnectListeners = [];
        nativePortListeners = {
          emitFromHost(msg) {
            for (const fn of onMessageListeners) fn(msg);
          },
          emitDisconnect() {
            for (const fn of onDisconnectListeners) fn();
          }
        };
        return {
          postMessage(msg) {
            nativeMessages.push(msg);
          },
          disconnect() {
            nativeDisconnected = true;
          },
          onMessage: {
            addListener(fn) {
              onMessageListeners.push(fn);
            }
          },
          onDisconnect: {
            addListener(fn) {
              onDisconnectListeners.push(fn);
            }
          }
        };
      }
    },
    storage: {
      local: {
        get: async (key) => ({ [key]: localStore[key] }),
        set: async (obj) => Object.assign(localStore, obj)
      }
    },
    tabs: {
      query: async (q = {}) => {
        return tabs.filter((t) => {
          if (q.active !== undefined && Boolean(t.active) !== q.active) return false;
          if (q.windowId !== undefined && t.windowId !== q.windowId) return false;
          return true;
        });
      },
      create: async (opts) => {
        const created = {
          id: 901,
          windowId: opts.windowId ?? 1,
          url: opts.url,
          title: "New CDP Tab",
          active: Boolean(opts.active),
          groupId: 77
        };
        tabs.push(created);
        return created;
      },
      group: async () => 77,
      onRemoved: { addListener() {} }
    },
    tabGroups: {
      query: async ({ title }) => (title === BRIDGE_TAB_GROUP_TITLE ? [{ id: 77, title }] : []),
      update: async () => ({})
    },
    debugger: {
      attach: async ({ tabId }, version) => {
        assert.equal(version, "1.3");
        attached.add(tabId);
      },
      detach: async ({ tabId }) => {
        attached.delete(tabId);
      },
      sendCommand: async ({ tabId }, method, params) => {
        cdpCalls.push({ tabId, method, params });
        if (method === "Runtime.evaluate") {
          if (String(params?.expression || "").includes("INTERACTIVE_SELECTOR")) {
            return {
              result: {
                value: {
                  url: "https://gemini.google.com/app",
                  title: "Google Gemini",
                  elementCount: 2,
                  elements: [
                    { ref: "@e1", tag: "div", role: "textbox", name: "プロンプトを入力", inViewport: true, rect: { x: 100, y: 600, w: 500, h: 48 } },
                    { ref: "@e2", tag: "button", role: "button", name: "送信", inViewport: true, rect: { x: 620, y: 600, w: 40, h: 40 } }
                  ],
                  textExcerpt: "こんにちは Gemini"
                }
              }
            };
          }
          return {
            result: {
              value: {
                found: true,
                tag: "div",
                isContentEditable: true,
                disabled: false,
                x: 350,
                y: 624,
                rect: { x: 100, y: 600, w: 500, h: 48 }
              }
            }
          };
        }
        if (method === "Page.captureScreenshot") {
          return { data: Buffer.from("fake-png").toString("base64") };
        }
        return {};
      },
      onEvent: { addListener() {} },
      onDetach: { addListener() {} }
    }
  };

  return {
    chrome,
    attached,
    cdpCalls,
    nativeMessages,
    getNativeHostHandle: () => nativePortListeners,
    isNativeDisconnected: () => nativeDisconnected
  };
}

test("v4.19.0: Dual-Edition build separates CWS clean package (zero debugger/nativeMessaging) from OSS Full Edition", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "gravity-dual-build-"));
  try {
    const rootManifest = JSON.parse(
      fs.readFileSync(new URL("../manifest.json", import.meta.url), "utf8")
    );
    assert.ok(!rootManifest.permissions.includes("debugger"), "root manifest must stay CWS-clean");
    assert.ok(!rootManifest.permissions.includes("nativeMessaging"), "root manifest must stay CWS-clean");

    const cwsDir = path.join(tmpRoot, "cws");
    const ossDir = path.join(tmpRoot, "oss");

    writeEditionBundle({ targetDir: cwsDir, edition: "cws", rootManifest });
    writeEditionBundle({ targetDir: ossDir, edition: "oss", rootManifest });

    // 1. Verify CWS package passes strict static scanner guard & excludes semantic-dom.mjs
    verifyCleanCwsDirectory(cwsDir);
    assert.equal(fs.existsSync(path.join(cwsDir, "bridge-ext/semantic-dom.mjs")), false);
    const cwsManifest = JSON.parse(fs.readFileSync(path.join(cwsDir, "manifest.json"), "utf8"));
    assert.equal(cwsManifest.permissions.includes("debugger"), false);
    assert.equal(cwsManifest.permissions.includes("nativeMessaging"), false);

    // 2. Verify OSS package injects debugger + nativeMessaging and build-info.json digest matches emitted manifest
    const ossManifestRaw = fs.readFileSync(path.join(ossDir, "manifest.json"));
    const ossManifest = JSON.parse(ossManifestRaw.toString("utf8"));
    assert.equal(ossManifest.permissions.includes("debugger"), true);
    assert.equal(ossManifest.permissions.includes("nativeMessaging"), true);

    const ossBuildInfo = JSON.parse(fs.readFileSync(path.join(ossDir, "build-info.json"), "utf8"));
    const expectedDigest = createHash("sha256").update(ossManifestRaw).digest("hex");
    assert.equal(ossBuildInfo.files["manifest.json"], expectedDigest);

    // 3. CWS stub controller gracefully reports unsupported CWS showcase state
    const stub = createCwsStubController({ chrome: { runtime: { id: "emkbjmpcbfgkejmbhimnaegdndfdecij" } } });
    assert.equal(stub.getState().edition, "cws");
    assert.equal(stub.getState().supported, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("v4.19.0: Side Panel Kill Switch, lazy debugger attach, URL protection (incl. canban extension tab), and 4-tier permissions", async () => {
  assert.equal(isBlockedBridgeUrl("chrome://extensions"), true);
  assert.equal(isBlockedBridgeUrl("chrome-extension://kmnkdbmckholannmfhjfmceofmjdbndh/board.html"), true);
  assert.equal(isBlockedBridgeUrl("https://chromewebstore.google.com/detail/foo"), true);
  assert.equal(isBlockedBridgeUrl("https://gemini.google.com/app"), false);

  const mock = createMockChrome({
    tabs: [
      { id: 10, windowId: 1, active: true, title: "Canban Board", url: "chrome-extension://kmnkdbmckholannmfhjfmceofmjdbndh/board.html" },
      { id: 20, windowId: 2, active: true, title: "Google Gemini", url: "https://gemini.google.com/app" },
      { id: 30, windowId: 2, active: false, title: "Other Tab", url: "https://example.com" }
    ]
  });

  const bridge = createBridgeController({ chrome: mock.chrome, confirmTimeoutMs: 5000 });

  // Closed panel blocks all RPCs
  await assert.rejects(() => bridge.handleRpc("observe", {}), /GEMINI_GRAVITY_PANEL_CLOSED/);
  assert.equal(mock.attached.size, 0);

  // Opening panel connects Native Messaging WITHOUT eagerly attaching chrome.debugger
  bridge.onPanelLifecycleChange({ open: true, windowIds: [2] });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(bridge.getState().nativeConnected, true);
  assert.equal(mock.attached.size, 0, "must lazy-attach only when first CDP command runs");

  // Default mode is "inspect": observe succeeds on window 2's active tab (#20), write act is blocked
  const obs = await bridge.handleRpc("observe", {});
  assert.equal(obs.tabId, 20);
  assert.equal(obs.elements.length, 2);
  assert.equal(mock.attached.has(20), true);

  await assert.rejects(
    () => bridge.handleRpc("act", { action: "click", ref: "@e2" }),
    /BRIDGE_READ_ONLY_MODE/
  );
  // Out-of-scope background tab #30 is blocked in active-tab scope
  await assert.rejects(
    () => bridge.handleRpc("observe", { tabId: 30 }),
    /TAB_OUT_OF_SCOPE/
  );

  // Switch to "confirm" mode: write action waits for human approval in Side Panel
  await bridge.handlePanelAction("set-mode", { mode: "confirm" });
  const actPromise = bridge.handleRpc("act", { action: "click", ref: "@e2" });
  await new Promise((r) => setTimeout(r, 15));
  const pending = bridge.getState().pendingApprovals;
  assert.equal(pending.length, 1);
  assert.match(pending[0].summary, /click @e2/);

  await bridge.handlePanelAction("resolve-approval", { approvalId: pending[0].id, approved: true });
  const actResult = await actPromise;
  assert.equal(actResult.action, "click");
  assert.equal(actResult.x, 350);

  // Switch to "turbo" mode: batch executes type + click + post-observe immediately
  await bridge.handlePanelAction("set-mode", { mode: "turbo" });
  const batchRes = await bridge.handleRpc("batch", {
    steps: [
      { action: "type", ref: "@e1", text: "Sparkからのテスト", clear: true },
      { action: "click", ref: "@e2" }
    ],
    observeAfter: true
  });
  assert.equal(batchRes.results.length, 2);
  assert.equal(batchRes.results.every((r) => r.ok), true);
  assert.equal(batchRes.observation.elementCount, 2);

  // Closing Side Panel immediately detaches chrome.debugger and disconnects Native Messaging
  bridge.onPanelLifecycleChange({ open: false, windowIds: [] });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(mock.attached.size, 0, "closing Side Panel must detach all debugger tabs immediately");
  assert.equal(mock.isNativeDisconnected(), true);
});

test("v4.19.0: Bridge Host Daemon serves authenticated HTTPS REST (/v1/*), Streamable HTTP MCP (/mcp), Ed25519 slug, and 503 panel kill-switch", async () => {
  // 1. Native framing split-chunk test
  const decoder = new FrameDecoder();
  const frame1 = encodeNativeFrame({ hello: "world", jp: "日本語テスト" });
  const frame2 = encodeNativeFrame({ seq: 2 });
  const combined = Buffer.concat([frame1, frame2]);
  const partA = decoder.push(combined.subarray(0, 7));
  assert.equal(partA.length, 0);
  const partB = decoder.push(combined.subarray(7));
  assert.deepEqual(partB, [{ hello: "world", jp: "日本語テスト" }, { seq: 2 }]);

  // 2. Deterministic Ed25519 device slug & installer dry-run
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "ggb-host-test-"));
  let daemon = null;
  let ipcClient = null;
  let bridge = null;

  try {
    const cfg1 = loadOrCreateBridgeConfig(tmpHome).config;
    const cfg2 = loadOrCreateBridgeConfig(tmpHome).config;
    assert.equal(cfg1.identity.deviceSlug, cfg2.identity.deviceSlug);
    assert.match(cfg1.identity.deviceSlug, /^g-[a-z2-7]{12}$/);
    assert.equal(
      deriveDeviceSlugFromPublicKeyPem(cfg1.identity.publicKeyPem),
      cfg1.identity.deviceSlug
    );

    const dryInstall = runInstall({
      extensionId: "emkbjmpcbfgkejmbhimnaegdndfdecij",
      homeDir: tmpHome,
      dryRun: true
    });
    assert.equal(dryInstall.manifest.name, "com.kamihicouki.gemini_gravity_bridge");
    assert.notEqual(dryInstall.manifest.name, "com.kamihicouki.canban");

    // Verify zero MCP tool name overlap with canban_*
    assert.ok(MCP_TOOLS.length >= 10);
    assert.ok(MCP_TOOLS.every((t) => t.name.startsWith("gravity_")));

    // 3. Start live HTTP + IPC daemon
    daemon = await startBridgeDaemon({
      homeDir: tmpHome,
      port: 0,
      disableTunnelSpawn: true
    });
    const baseUrl = `http://127.0.0.1:${daemon.port}`;
    const token = daemon.getAuthToken();
    const authHeaders = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json"
    };

    // Unauthenticated request -> 401
    const unauthRes = await fetch(`${baseUrl}/v1/status`);
    assert.equal(unauthRes.status, 401);

    // Panel closed -> /v1/observe returns 503 GEMINI_GRAVITY_PANEL_CLOSED
    const closedObsRes = await fetch(`${baseUrl}/v1/observe`, {
      method: "POST",
      headers: authHeaders,
      body: "{}"
    });
    assert.equal(closedObsRes.status, 503);
    const closedJson = await closedObsRes.json();
    assert.equal(closedJson.code, "GEMINI_GRAVITY_PANEL_CLOSED");

    // Connect simulated Side Panel extension over UNIX domain socket IPC
    const mock = createMockChrome({
      tabs: [{ id: 55, windowId: 1, active: true, title: "Google Gemini", url: "https://gemini.google.com/app" }]
    });
    bridge = createBridgeController({ chrome: mock.chrome });
    bridge.onPanelLifecycleChange({ open: true, windowIds: [1] });
    await bridge.handlePanelAction("set-mode", { mode: "turbo" });

    ipcClient = net.createConnection(daemon.sockPath);
    await new Promise((resolve, reject) => {
      ipcClient.once("connect", resolve);
      ipcClient.once("error", reject);
    });
    ipcClient.write(
      `${JSON.stringify({
        type: "hello",
        extensionId: "emkbjmpcbfgkejmbhimnaegdndfdecij",
        version: "4.19.0",
        config: bridge.getState().config
      })}\n`
    );

    const rl = readline.createInterface({ input: ipcClient, crlfDelay: Infinity });
    rl.on("line", async (line) => {
      if (!line.trim()) return;
      const msg = JSON.parse(line);
      if (msg.type === "rpc_request") {
        try {
          const result = await bridge.handleRpc(msg.action, msg.params || {});
          ipcClient.write(`${JSON.stringify({ type: "rpc_response", id: msg.id, ok: true, result })}\n`);
        } catch (err) {
          ipcClient.write(`${JSON.stringify({ type: "rpc_response", id: msg.id, ok: false, error: err.message })}\n`);
        }
      }
    });

    await new Promise((r) => setTimeout(r, 30));

    // Pure HTTPS-compatible REST calls (/v1/observe, /v1/batch, /v1/help)
    const liveObsRes = await fetch(`${baseUrl}/v1/observe`, {
      method: "POST",
      headers: authHeaders,
      body: "{}"
    });
    assert.equal(liveObsRes.status, 200);
    const liveObs = await liveObsRes.json();
    assert.equal(liveObs.tabId, 55);
    assert.equal(liveObs.elements[0].ref, "@e1");

    const helpRes = await fetch(`${baseUrl}/v1/help`, { headers: authHeaders });
    assert.equal(helpRes.status, 200);
    const helpMd = await helpRes.text();
    assert.match(helpMd, /Gemini Gravity Chrome Agent Bridge/);
    assert.match(helpMd, /conflict-free with `canban`/);

    // Streamable HTTP MCP calls (POST /mcp: initialize -> tools/list -> tools/call gravity_act)
    const mcpInit = await (
      await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2025-03-26" }
        })
      })
    ).json();
    assert.equal(mcpInit.result.protocolVersion, "2025-03-26");

    const mcpCall = await (
      await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "gravity_act",
            arguments: { action: "type", ref: "@e1", text: "MCP経由入力", observeAfter: true }
          }
        })
      })
    ).json();
    const toolOut = JSON.parse(mcpCall.result.content[0].text);
    assert.equal(toolOut.action, "type");
    assert.equal(toolOut.observation.elementCount, 2);
  } finally {
    bridge?.onPanelLifecycleChange({ open: false, windowIds: [] });
    ipcClient?.destroy();
    if (daemon) await daemon.close();
    fs.rmSync(tmpHome, { recursive: true, force: true });
  }
});

test("v4.19.0: Phase 3 Side Panel UI contains Agent CDP Bridge cockpit, confirm banner, tunnel provider switcher, and multi-agent help tabs", () => {
  const html = fs.readFileSync(new URL("../popup.html", import.meta.url), "utf8");
  const js = fs.readFileSync(new URL("../popup.js", import.meta.url), "utf8");
  const css = fs.readFileSync(new URL("../popup.css", import.meta.url), "utf8");

  for (const requiredId of [
    'id="bridge-header-btn"',
    'id="bridge-header-dot"',
    'id="bridge-confirm-banner"',
    'id="bridge-cockpit-card"',
    'id="bridge-cws-showcase"',
    'id="bridge-oss-controls"',
    'data-bridge-mode="inspect"',
    'data-bridge-mode="confirm"',
    'data-bridge-mode="turbo"',
    'data-bridge-provider="quick"',
    'data-bridge-provider="relay"',
    'data-bridge-provider="named"',
    'data-bridge-help-tab="spark"',
    'data-bridge-help-tab="mcp"',
    'data-bridge-help-tab="skill"',
    'data-bridge-help-tab="setup"'
  ]) {
    assert.ok(html.includes(requiredId), `popup.html missing ${requiredId}`);
  }

  assert.ok(js.includes("buildBridgeHelpContent"), "popup.js missing buildBridgeHelpContent");
  assert.ok(js.includes("renderBridgeCockpitState"), "popup.js missing renderBridgeCockpitState");
  assert.ok(js.includes("panel-hello"), "popup.js missing window-scoped panel-hello lifecycle message");
  assert.ok(css.includes(".g-bridge-confirm-banner"), "popup.css missing bridge styles");
});
