# Privacy Policy — Gemini Gravity in Chrome

Last Updated: December 7, 2026 / 最終更新日: 2026年12月7日

## English

**Gemini Gravity in Chrome** (formerly *Gemini Permissions*, unified with *agy in chrome*) is an open-source Chrome extension for managing command confirmation cards on `gemini.google.com` and interacting with official Antigravity Remote Control (`antigravity.google.com`) from the Chrome Side Panel.

### 1. Data Collection & Local Storage
- **No External Developer Servers**: The extension does **not** collect, transmit, sell, or share personal data, conversation contents, browsing history, or command logs with any developer-operated server or third-party analytics/advertising service.
- **Local Browser Storage Only**:
  - Gemini Web permission modes, watched conversation metadata, and up to 200 recent approval history entries are stored locally in `chrome.storage.local` and `chrome.storage.session`.
  - Saved Antigravity Remote Control device/conversation links and Side Panel view preferences are stored locally in `chrome.storage.local` (not synced externally).
  - Session-only state—such as selected Antigravity account routes, per-tab conversation pins, staged page contexts (expiring within 5 minutes), and frame connection diagnostics (timestamps and status codes without URLs or message text)—is stored in `chrome.storage.session` and cleared when Chrome closes.
- **User-Initiated Page Context Capture**: Only when you explicitly trigger a page-context action (via the `AGY` tab, right-click menu, or official `Add context` menu) does the extension read the active tab's title, sanitized URL (stripping credentials, query parameters, and fragments), selected/viewport text, article Markdown, or visible viewport screenshot. When you attach or paste that context into an official Google page, Google processes it under [Google's Privacy Policy](https://policies.google.com/privacy).

### 2. Permissions Usage
- `sidePanel`: Displays the unified Gemini Gravity control panel and switches to official Antigravity Remote Control.
- `storage`: Persists local settings, approval logs, and temporary session pins/staged context.
- `scripting` & `activeTab`: Runs Gemini Web visibility/approval scripts on `gemini.google.com` and extracts user-requested page context from the active tab.
- `alarms` & `tabGroups`: Maintains watched background Gemini tabs and protects `Turbo` tabs from automatic tab discarding.
- `contextMenus` & `clipboardWrite`: Provides toolbar/page context-menu shortcuts and copies user-requested page context to the clipboard.
- Optional `tabs` & Optional Host Permissions (`http://*/*`, `https://*/*`): Requested at runtime only if you enable one-touch Antigravity `Add context` integration, tab pinning, or optional per-site / all-site article reading.

### 3. Contact
Questions or issues: https://github.com/kamihicouki/gemini-permissions/issues

## 日本語

**Gemini Gravity in Chrome**（旧 *Gemini Permissions* および *agy in chrome* の統合版）は、`gemini.google.com` 上のコマンド承認カード管理と、公式 Antigravity Remote Control（`antigravity.google.com`）のサイドパネル連携・ページ資料添付を行うオープンソースの Chrome 拡張機能です。

### 1. データの取り扱いとローカル保存
- **外部送信・計測・広告なし**: 本拡張機能は、個人情報・会話内容・閲覧履歴・コマンド履歴を開発者のサーバーや第三者の解析・広告サービスへ送信することは一切ありません。
- **ブラウザ内ローカル完結**:
  - Gemini Web の監視対象設定、4段階 Permission モード、承認履歴（最大200件）、保存した Antigravity 接続先リンクは `chrome.storage.local` にのみ保存されます。
  - アカウント引き継ぎ URL、タブごとの会話固定情報、右クリック等で一時待機させたページ資料（最大5分で失効）、接続診断ステータス（URL や本文を含まない状態コードと時刻のみ）は `chrome.storage.session` にのみ保持され、ブラウザ終了時に破棄されます。
- **利用者操作時のみのページ資料取得**: 利用者が `AGY` タブ、右クリックメニュー、または公式 `Add context` から明示的に資料取得を選んだ場合に限り、対象タブのタイトル・秘匿化済み URL（認証情報・クエリ・フラグメントを除去）・テキスト／Markdown・表示範囲画像を取得します。利用者が公式画面へ添付・送信した後の処理には [Google のプライバシーポリシー](https://policies.google.com/privacy) が適用されます。

### 2. お問い合わせ
本ポリシーに関するお問い合わせは以下までお願いいたします。
https://github.com/kamihicouki/gemini-permissions/issues
