[English](README.md) | [日本語](README.ja.md)

# Gemini Gravity in Chrome

**Gemini Gravity in Chrome** (`v4.0.0`, unifying `gemini-permissions` and `agy-in-chrome`) is a Manifest V3 Chrome Side Panel extension that combines:

1. **Google Gemini Web (`gemini.google.com/app/*`) 4-Tier Permission Control & True Background Auto-Approval**
2. **Official Antigravity Remote Control (`antigravity.google.com`) Side Panel Switcher, Per-Tab Conversation Pinning & One-Touch Page Context Attachment**

## Dual-Surface Chrome Side Panel

Switch seamlessly in one click between:
- **Gravity Control Panel (`popup.html`)**: 4 tabs (**Tasks** / **AGY** / **Status** / **History**) + **Settings** for managing Gemini Web command approvals, Spark/Cloud unified status, and Antigravity Remote Control setup/context preview.
- **Official Antigravity Remote Control (`https://antigravity.google.com/...`)**: Opens directly inside the Chrome Side Panel on Chrome 157+ (and automatically falls back to a side-by-side popup window, split view, or tab on Chrome 130–156). Click the **✦** button injected next to the conversation pin icon—or right-click the extension toolbar icon—to return to the Gravity Control Panel at any time.

## Key Features

### 1. Gemini Web 4-Tier Permissions & Background `Turbo` Approval
- **Antigravity-Style 4 Tiers**: `Request Review` (Manual / Default), `Default` (Coming Soon), `Auto` (Coming Soon), and `⚡ Turbo` (Unrestricted auto-approval for selected conversations).
- **True Background Execution**: `page-bridge.js` (`MAIN` world at `document_start`) emulates active visibility and frame observers on watched tabs while Web Locks + Service Worker heartbeats prevent background throttling.
- **Tab Groups & Memory Saver Protection**: Watched `Turbo` tabs are grouped into **Gemini Watching** with `autoDiscardable: false`.
- **Approval Timeline & Quota Auto-Resume**: Local 200-event approval timeline, official sidebar order sync, and automatic resume when usage quotas reset.

### 2. Official Antigravity Remote Control & Page Context (`AGY`)
- **Per-Tab Conversation Pinning**: Pin an official Antigravity Remote Control conversation to a specific Chrome tab and switch tabs freely; unpinning preserves Side Panel availability across surfaces.
- **Account Handoff**: Right-click an official `https://antigravity.google.com/u/*/remote` tab and select *"Open Side Panel with this account"* to switch Google accounts cleanly within the current browser session.
- **One-Touch Page Context (`Add context`)**: Extract article Markdown (via bundled Readability + Turndown, stripping URL query/fragment secrets) or capture the visible viewport PNG from your active tab and attach or insert it directly into Antigravity's official `Add context` menu.

## Installation & Build

```bash
git clone https://github.com/kamihicouki/gemini-permissions.git
cd gemini-permissions
npm test
node publish-build.mjs
```

Load the repository root or `dist/<branch>/` via `chrome://extensions/` (**Developer mode** → **Load unpacked**).

## Privacy & License

- **100% Local & Zero Telemetry**: All settings, approval logs, and staged page contexts remain inside `chrome.storage.local` / `chrome.storage.session`. No external analytics or developer servers are used. See [PRIVACY.md](PRIVACY.md).
- **License**: [MIT License](LICENSE) (bundles Readability under Apache-2.0 and Turndown under MIT in `vendor/`).
- **Disclaimer**: *Gemini Gravity in Chrome is an independent open-source project and is not affiliated with or endorsed by Google LLC.*
