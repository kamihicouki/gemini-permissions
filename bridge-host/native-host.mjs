#!/usr/bin/env node
// Chrome Native Messaging Host stdio entrypoint ("com.kamihicouki.gemini_gravity_bridge").
// Auto-starts daemon.mjs in the background if not running so tunnel URLs stay warm across
// Side Panel toggles, while binding browser access strictly to this stdio pipe's lifetime.

import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { resolveBridgeHome } from "./config.mjs";
import { resolveIpcSocketPath } from "./daemon.mjs";
import { encodeNativeFrame, FrameDecoder } from "./native-framing.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const homeDir = resolveBridgeHome();
const sockPath = resolveIpcSocketPath(homeDir);
const daemonScript = path.join(here, "daemon.mjs");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function connectSocketOnce(targetPath) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection(targetPath);
    const onError = (err) => {
      sock.destroy();
      reject(err);
    };
    sock.once("error", onError);
    sock.once("connect", () => {
      sock.removeListener("error", onError);
      resolve(sock);
    });
  });
}

async function connectOrSpawnDaemon() {
  try {
    return await connectSocketOnce(sockPath);
  } catch {
    fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });
    const logFd = fs.openSync(path.join(homeDir, "daemon.log"), "a");
    const child = spawn(process.execPath, [daemonScript], {
      cwd: homeDir,
      detached: true,
      env: { ...process.env, GRAVITY_BRIDGE_HOME: homeDir },
      stdio: ["ignore", logFd, logFd]
    });
    child.unref();
    try {
      fs.closeSync(logFd);
    } catch {}

    let lastErr = null;
    for (let attempt = 0; attempt < 25; attempt += 1) {
      await sleep(120);
      try {
        return await connectSocketOnce(sockPath);
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error("Failed to connect to Gemini Gravity Bridge Daemon");
  }
}

async function main() {
  const decoder = new FrameDecoder();
  const bufferedMessages = [];
  let ipcSocket = null;
  let closed = false;

  const shutdown = () => {
    if (closed) return;
    closed = true;
    if (ipcSocket && !ipcSocket.destroyed) {
      try {
        ipcSocket.write(`${JSON.stringify({ type: "panel_closing" })}\n`);
      } catch {}
      ipcSocket.end();
    }
    process.exit(0);
  };

  process.stdin.on("data", (chunk) => {
    try {
      const frames = decoder.push(chunk);
      for (const msg of frames) {
        if (ipcSocket && !ipcSocket.destroyed) {
          ipcSocket.write(`${JSON.stringify(msg)}\n`);
        } else {
          bufferedMessages.push(msg);
        }
      }
    } catch (err) {
      process.stderr.write(`[gravity-native-host] decode error: ${err?.message}\n`);
      shutdown();
    }
  });

  process.stdin.on("end", shutdown);
  process.stdin.on("close", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);

  ipcSocket = await connectOrSpawnDaemon();
  for (const msg of bufferedMessages.splice(0)) {
    ipcSocket.write(`${JSON.stringify(msg)}\n`);
  }

  const rl = readline.createInterface({ input: ipcSocket, crlfDelay: Infinity });
  rl.on("line", (line) => {
    if (closed || !line.trim()) return;
    try {
      const parsed = JSON.parse(line);
      process.stdout.write(encodeNativeFrame(parsed));
    } catch (err) {
      process.stderr.write(`[gravity-native-host] encode error: ${err?.message}\n`);
    }
  });

  ipcSocket.on("close", shutdown);
  ipcSocket.on("error", shutdown);
}

main().catch((err) => {
  process.stderr.write(`[gravity-native-host] fatal: ${err?.message || err}\n`);
  process.exit(1);
});
