# Privacy Policy — Gemini Permissions

Last Updated: December 1, 2026 / 最終更新日: 2026年12月1日

---

## English

**Gemini Permissions** is an open-source Chrome extension designed to manage command confirmation cards on `gemini.google.com`. Your privacy is fundamental to its design.

### 1. Data Collection & Storage
- **No External Transmission**: Gemini Permissions does **not** collect, transmit, sell, or share any personal data, conversation contents, or command histories with any external server, third-party service, or developer-operated backend.
- **Local Storage Only**: Watched conversation IDs/titles, permission mode settings, and up to the latest 200 approval history entries are stored strictly locally inside your browser using `chrome.storage.local` and `chrome.storage.session`.
- **User Control**: You can clear your approval history or remove watched conversations at any time directly from the Side Panel UI, or remove all data by uninstalling the extension.
- **No Analytics or Ads**: The extension contains zero analytics, telemetry, crash reporting, or advertising SDKs.

### 2. Permissions Usage
- `sidePanel`: Displays the Gemini Permissions control panel alongside Gemini Web tabs.
- `storage`: Persists your permission modes and local approval history (up to 200 items).
- `scripting`: Registers the `MAIN`-world visibility bridge (`page-bridge.js`) on `gemini.google.com` so watched background tabs stay responsive.
- `alarms`: Runs lightweight local heartbeat and optional local dev-build checks.
- `tabGroups`: Organizes watched `Turbo` tabs into a dedicated Chrome tab group and protects them from automatic tab discarding.
- Host permission (`https://gemini.google.com/*`): Operates exclusively on Google Gemini Web conversation pages.

### 3. Contact
If you have any questions about this Privacy Policy, please open an issue at:
https://github.com/kamihicouki/gemini-permissions/issues

---

## 日本語

**Gemini Permissions** は `gemini.google.com` 上のコマンド承認カードを管理するためのオープンソース Chrome 拡張機能です。

### 1. データの収集と保存
- **外部送信なし**: 本拡張機能は、個人情報・会話内容・コマンド履歴を外部サーバーや第三者サービスへ送信・共有・販売することは一切ありません。
- **ローカル完結**: 監視対象の会話 ID／タイトル、権限モード設定、承認履歴（直近最大 200 件）は、お使いのブラウザ内の `chrome.storage.local` および `chrome.storage.session` のみに保存されます。
- **ユーザーによる削除**: サイドパネル上の［履歴消去］ボタンや監視解除操作、または拡張機能のアンインストールにより、いつでもデータを削除できます。
- **計測・広告なし**: アクセス解析・テレメトリ・広告 SDK 等は一切含まれていません。

### 2. お問い合わせ
本プライバシーポリシーに関するご質問は、以下の GitHub Issues までお願いいたします。
https://github.com/kamihicouki/gemini-permissions/issues
