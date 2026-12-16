#!/usr/bin/env node
/**
 * Chrome Web Store API v2 publisher with keyless Workload Identity Federation
 * (CWS_ACCESS_TOKEN) support, --verify-access mode, and automatic pending-review
 * cancellation for re-submission.
 * Zero external dependencies (Node.js 22+ built-in fetch).
 */

import fs from "node:fs";

const VERIFY_ACCESS =
  process.argv.includes("--verify-access") ||
  (process.env.VERIFY_ACCESS || "false").toLowerCase() === "true";

const PUBLISHER_ID = (process.env.CWS_PUBLISHER_ID || process.env.CHROME_PUBLISHER_ID || "").trim();
const EXTENSION_ID = (process.env.CWS_EXTENSION_ID || process.env.CHROME_EXTENSION_ID || "").trim();
const DIRECT_ACCESS_TOKEN = (process.env.CWS_ACCESS_TOKEN || "").trim();
const CLIENT_ID = (process.env.CHROME_CLIENT_ID || "").trim();
const CLIENT_SECRET = (process.env.CHROME_CLIENT_SECRET || "").trim();
const REFRESH_TOKEN = (process.env.CHROME_REFRESH_TOKEN || "").trim();
const ZIP_FILE = (process.env.ZIP_FILE || "").trim();
const MANIFEST_VERSION = (process.env.MANIFEST_VERSION || "").trim();
const CANCEL_PENDING = (process.env.CANCEL_PENDING_REVIEW || "true").toLowerCase() !== "false";
const SKIP_PUBLISH = (process.env.SKIP_PUBLISH || "false").toLowerCase() === "true";

const hasOAuthFallback = Boolean(CLIENT_ID && CLIENT_SECRET && REFRESH_TOKEN);
const missing = [
  ["CWS_PUBLISHER_ID / CHROME_PUBLISHER_ID", PUBLISHER_ID],
  ["CWS_EXTENSION_ID / CHROME_EXTENSION_ID", EXTENSION_ID],
  ...(DIRECT_ACCESS_TOKEN || hasOAuthFallback
    ? []
    : [["CWS_ACCESS_TOKEN (or CHROME_CLIENT_ID/SECRET/REFRESH_TOKEN)", ""]]),
]
  .filter(([, v]) => !v)
  .map(([k]) => k);

if (missing.length > 0) {
  const msg = `Chrome Web Store credentials not fully configured (missing: ${missing.join(", ")}).`;
  if (VERIFY_ACCESS) {
    console.error(msg);
    process.exit(1);
  }
  console.log(`${msg} Skipping store submission (GitHub Release & ZIP artifact were still created).`);
  process.exit(0);
}

if (!VERIFY_ACCESS && (!ZIP_FILE || !fs.existsSync(ZIP_FILE))) {
  console.error(`ZIP_FILE not found: ${ZIP_FILE}`);
  process.exit(1);
}

const ITEM_PATH = `publishers/${PUBLISHER_ID}/items/${EXTENSION_ID}`;
const API_BASE = `https://chromewebstore.googleapis.com/v2/${ITEM_PATH}`;
const UPLOAD_URL = `https://chromewebstore.googleapis.com/upload/v2/${ITEM_PATH}:upload`;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function getAccessToken() {
  if (DIRECT_ACCESS_TOKEN) {
    return DIRECT_ACCESS_TOKEN;
  }
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    refresh_token: REFRESH_TOKEN,
    grant_type: "refresh_token",
  });
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    throw new Error(`OAuth token exchange failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data.access_token;
}

async function apiJson(url, { method = "GET", token, body } = {}) {
  const headers = { Authorization: `Bearer ${token}` };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(url, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${method} ${url} failed (${res.status}): ${JSON.stringify(json)}`);
  }
  return json;
}

async function fetchStatus(token) {
  return apiJson(`${API_BASE}:fetchStatus`, { method: "GET", token });
}

function getRevisionInfo(status) {
  const pubState = status?.publishedItemRevisionStatus?.state || "NONE";
  const pubVersion = status?.publishedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion || "";
  const subState = status?.submittedItemRevisionStatus?.state || "NONE";
  const subVersion = status?.submittedItemRevisionStatus?.distributionChannels?.[0]?.crxVersion || "";
  const uploadState = status?.lastAsyncUploadState || "";
  return { pubState, pubVersion, subState, subVersion, uploadState };
}

async function main() {
  const authMode = DIRECT_ACCESS_TOKEN ? "service-account (WIF access_token)" : "oauth2 (refresh_token)";
  console.log(`Authenticating to Chrome Web Store API v2 via ${authMode}...`);
  const token = await getAccessToken();

  console.log(`Fetching current Chrome Web Store status for ${EXTENSION_ID}...`);
  let status = await fetchStatus(token);
  let info = getRevisionInfo(status);
  console.log("Current status:", JSON.stringify(info));

  if (VERIFY_ACCESS) {
    console.log("verify_access=true: Service account authentication and CWS API v2 read access verified.");
    return;
  }

  // Cancel active pending review when re-submitting a new version
  if (["PENDING_REVIEW", "IN_REVIEW"].includes(info.subState)) {
    if (!CANCEL_PENDING) {
      throw new Error(
        `Item is currently ${info.subState} (version ${info.subVersion}). ` +
          "Set cancel_pending_review=true to cancel and re-submit automatically."
      );
    }
    console.log(
      `Existing submission is ${info.subState} (v${info.subVersion}). Canceling pending submission for re-submission...`
    );
    const cancelRes = await apiJson(`${API_BASE}:cancelSubmission`, {
      method: "POST",
      token,
      body: {},
    });
    console.log("Cancel response:", JSON.stringify(cancelRes));

    for (let i = 0; i < 6; i++) {
      await sleep(5000);
      status = await fetchStatus(token);
      info = getRevisionInfo(status);
      if (!["PENDING_REVIEW", "IN_REVIEW"].includes(info.subState)) {
        break;
      }
      console.log(`Waiting for cancellation to settle (${i + 1}/6): subState=${info.subState}`);
    }
  }

  if (MANIFEST_VERSION && info.pubVersion === MANIFEST_VERSION && info.pubState === "PUBLISHED") {
    console.log(`Version ${MANIFEST_VERSION} is already published on Chrome Web Store. Skipping upload.`);
    return;
  }

  console.log(`Uploading ${ZIP_FILE} (v${MANIFEST_VERSION}) to Chrome Web Store API v2...`);
  const zipBytes = fs.readFileSync(ZIP_FILE);
  const uploadRes = await fetch(UPLOAD_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/zip",
    },
    body: zipBytes,
  });
  const uploadText = await uploadRes.text();
  let uploadData = {};
  try {
    uploadData = uploadText ? JSON.parse(uploadText) : {};
  } catch {
    uploadData = { raw: textOrEmpty(uploadText) };
  }
  if (!uploadRes.ok) {
    throw new Error(`Upload failed (${uploadRes.status}): ${JSON.stringify(uploadData)}`);
  }
  console.log("Upload response:", JSON.stringify(uploadData));

  let uploadState = uploadData.uploadState || "";
  if (uploadState === "IN_PROGRESS") {
    for (let i = 0; i < 24; i++) {
      await sleep(5000);
      status = await fetchStatus(token);
      uploadState = status?.lastAsyncUploadState || "";
      console.log(`Polling async upload (${i + 1}/24): ${uploadState}`);
      if (uploadState === "SUCCEEDED" || uploadState === "FAILED") {
        break;
      }
    }
  }

  if (uploadState !== "SUCCEEDED") {
    throw new Error(`Upload did not succeed (state=${uploadState}): ${JSON.stringify(uploadData)}`);
  }

  if (SKIP_PUBLISH) {
    console.log("skip_publish=true: ZIP uploaded as draft without submitting for review.");
    return;
  }

  console.log(`Submitting ${EXTENSION_ID} (v${MANIFEST_VERSION}) for review...`);
  const pubData = await apiJson(`${API_BASE}:publish`, {
    method: "POST",
    token,
    body: { publishType: "DEFAULT_PUBLISH" },
  });
  console.log("Publish response:", JSON.stringify(pubData));

  const okStates = new Set(["PENDING_REVIEW", "PUBLISHED", "PUBLISHED_TO_TESTERS", "STAGED"]);
  if (!okStates.has(pubData.state)) {
    throw new Error(`Unexpected publish state: ${JSON.stringify(pubData)}`);
  }

  console.log(`Successfully submitted Gemini Gravity in Chrome v${MANIFEST_VERSION} (state=${pubData.state}).`);
}

function textOrEmpty(v) {
  return typeof v === "string" ? v : "";
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
