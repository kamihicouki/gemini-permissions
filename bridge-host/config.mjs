// Persistent configuration, Ed25519 device identity (for deterministic persistent random slugs),
// and Bearer authentication token management for Gemini Gravity Bridge Host.

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_BRIDGE_PORT = 9229;
const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export function resolveBridgeHome(customDir) {
  return path.resolve(
    customDir || process.env.GRAVITY_BRIDGE_HOME || path.join(os.homedir(), ".gemini-gravity")
  );
}

function encodeBase32Lower(buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function generateAuthToken() {
  return `ggb_${crypto.randomBytes(32).toString("base64url")}`;
}

export function generateDeviceIdentity() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const spkiDer = publicKey.export({ type: "spki", format: "der" });
  const digest = crypto.createHash("sha256").update(spkiDer).digest();
  const deviceSlug = `g-${encodeBase32Lower(digest).slice(0, 12)}`;
  return {
    deviceSlug,
    publicKeyPem: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKeyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    createdAt: new Date().toISOString()
  };
}

export function deriveDeviceSlugFromPublicKeyPem(publicKeyPem) {
  const pub = crypto.createPublicKey(publicKeyPem);
  const spkiDer = pub.export({ type: "spki", format: "der" });
  const digest = crypto.createHash("sha256").update(spkiDer).digest();
  return `g-${encodeBase32Lower(digest).slice(0, 12)}`;
}

export function loadOrCreateBridgeConfig(customDir) {
  const homeDir = resolveBridgeHome(customDir);
  const configPath = path.join(homeDir, "config.json");
  fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });

  let existing = null;
  if (fs.existsSync(configPath)) {
    try {
      existing = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {
      existing = null;
    }
  }

  const identity =
    existing?.identity?.publicKeyPem && existing?.identity?.privateKeyPem
      ? {
          ...existing.identity,
          deviceSlug:
            existing.identity.deviceSlug ||
            deriveDeviceSlugFromPublicKeyPem(existing.identity.publicKeyPem)
        }
      : generateDeviceIdentity();

  const port = Number(process.env.GRAVITY_BRIDGE_PORT || existing?.port) || DEFAULT_BRIDGE_PORT;
  const authToken =
    typeof existing?.authToken === "string" && existing.authToken.length >= 24
      ? existing.authToken
      : generateAuthToken();

  const tunnel = {
    provider: ["quick", "relay", "named"].includes(existing?.tunnel?.provider)
      ? existing.tunnel.provider
      : "quick",
    customDomain: String(existing?.tunnel?.customDomain || "")
      .trim()
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, ""),
    relayUrl: String(existing?.tunnel?.relayUrl || "").trim().replace(/\/+$/, ""),
    namedTunnelToken: String(existing?.tunnel?.namedTunnelToken || "").trim()
  };

  const config = {
    schemaVersion: 1,
    port,
    authToken,
    identity,
    tunnel,
    updatedAt: existing?.updatedAt || new Date().toISOString()
  };

  if (!existing || existing.authToken !== config.authToken || !existing.identity?.deviceSlug) {
    saveBridgeConfig(config, homeDir);
  }
  return { homeDir, configPath, config };
}

export function saveBridgeConfig(config, customDir) {
  const homeDir = resolveBridgeHome(customDir);
  fs.mkdirSync(homeDir, { recursive: true, mode: 0o700 });
  const configPath = path.join(homeDir, "config.json");
  const next = {
    ...config,
    updatedAt: new Date().toISOString()
  };
  const tmpPath = `${configPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmpPath, configPath);
  return next;
}

export function verifyBearerToken(expectedToken, candidateToken) {
  if (typeof expectedToken !== "string" || typeof candidateToken !== "string" || !expectedToken) {
    return false;
  }
  const a = Buffer.from(expectedToken, "utf8");
  const b = Buffer.from(candidateToken, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
