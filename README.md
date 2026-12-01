[English](README.md) | [日本語](README.ja.md)

# Gemini Permissions

A Manifest V3 Chrome Side Panel extension for **Google Gemini Web** (`gemini.google.com/app/*` and `gemini.google.com/u/*/app/*`) that brings Antigravity-style **4-tier permission control**, **true background auto-approval**, **Chrome Tab Group & Memory Saver protection**, and an **inline approval timeline** to Gemini command confirmation cards.

## Permission Modes (Antigravity Permissions Model)

Click the mode pill (`Review ▾` / `⚡ Turbo ▾`) on any conversation card to switch its permission tier from a Material 3 menu:

| Mode | Description | Status |
| :--- | :--- | :--- |
| **Request Review** | Require manual confirmation for every command card (Default / Off) | **Available** |
| **Default** | Prompt only before sensitive or destructive operations | **Coming Soon** |
| **Auto** | Evaluate commands via rules & on-device Gemini Nano | **Coming Soon** |
| **Turbo** | Automatically click valid **Allow** buttons for watched conversations | **Available** |

## Key Features

- **True Background & Idempotent Auto-Approval (`Turbo`)**
  - `page-bridge.js` (`document_start` in `MAIN` world) emulates active visibility (`visibilityState: "visible"`, `hasFocus: true`) and bridges `requestAnimationFrame`, `IntersectionObserver`, and `ResizeObserver` for watched tabs. Background tasks sync, render command cards, and get approved without ever bringing the tab to the foreground.
  - Shared Web Lock + Service Worker heartbeat prevent Chromium's Intensive Wake Up Throttling so background approvals fire immediately.
  - Label-aware button resolution and time-windowed leases handle reversed button layouts (e.g., network/sensitive cards where Deny appears above Allow), late-opened tabs, and repeated commands idempotently.
- **Chrome Tab Groups & Memory Saver Protection**
  - Conversations in `Turbo` mode are organized per window into a blue **Gemini Watching** tab group with `autoDiscardable: false` so Chrome Memory Saver never suspends them. Switching back to `Request Review` ungroups the tab and restores `autoDiscardable: true`.
- **Inline Mini-Timeline & Full History Tab**
  - Watching cards show live auto-approval counts, timestamps, and an expandable 3-item mini-timeline.
  - The **History** tab stores up to 200 recent events locally with `Timeline`, `By Conversation`, and `By Outcome` grouping plus search/filter controls.
- **Bilingual UI (English / Japanese)**
  - Supports Chrome's native `_locales` (`en` default, `ja`).
- **100% Local & Zero Telemetry**
  - All configuration and logs stay inside `chrome.storage.local` / `chrome.storage.session`. No external servers, analytics, or tracking SDKs are used. See [PRIVACY.md](PRIVACY.md).

## Installation

### Option 1: Download from GitHub Releases (Recommended)
1. Download `gemini-permissions-v2.5.0.zip` (or the latest release) from [GitHub Releases](https://github.com/kamihicouki/gemini-permissions/releases).
2. Unzip it into a permanent folder on your machine.
3. Open `chrome://extensions/` in Chrome, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

### Option 2: Clone & Build Locally
```bash
git clone https://github.com/kamihicouki/gemini-permissions.git
cd gemini-permissions
node publish-build.mjs
```
Then load the repository root or `dist/main/` in `chrome://extensions/`.

## Development & Release

- Run `node publish-build.mjs` after editing source files to syntax-check JS, update `build-info.json`, and generate `dist/<branch>/` (including `_locales/`).
- Merging into the `production` branch triggers `.github/workflows/chrome-web-store.yml` to verify the build, package a clean ZIP, and publish a GitHub Release (and optionally submit to the Chrome Web Store when secrets are configured).

## Privacy & License

- Privacy Policy: [PRIVACY.md](PRIVACY.md)
- License: [MIT License](LICENSE)
- Disclaimer: *Gemini Permissions is an independent open-source project and is not affiliated with or endorsed by Google LLC.*
