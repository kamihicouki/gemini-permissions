# AGENTS.md — Gemini Gravity in Chrome

- **リポジトリ**: `kamihicouki/gemini-permissions`
- **拡張機能名**: **Gemini Gravity in Chrome**（`v4.0.0`：`gemini-permissions` + `agy-in-chrome` 統合）
- **種別**: Chrome 拡張機能（Manifest V3 / Dual-Surface Side Panel / ES Module Service Worker）
- **対象サイト**:
  - 既定: `https://gemini.google.com/app/*`, `https://gemini.google.com/u/*/app/*`
  - 任意許可（AGY ワンタッチ連携有効時）: `https://antigravity.google.com/*`, `https://antigravity.static.usercontent.goog/*`, および利用者が許可した HTTP/HTTPS ページ

## 統合アーキテクチャ（v4.0.0）

- `manifest.json`: MV3 構成（`minimum_chrome_version: "130"`）。Service Worker は `"service_worker": "background.js", "type": "module"`。必須権限は `sidePanel`, `alarms`, `scripting`, `storage`, `tabGroups`, `activeTab`, `contextMenus`, `clipboardWrite`。任意権限として `optional_permissions: ["tabs"]` および `optional_host_permissions: ["https://*/*", "http://*/*"]`。
- `background.js`: Gemini Web 会話ごとの 4 モード設定（`review` / `default` / `auto` / `turbo`）・裏タブ自動承認リース・`Gemini 監視中` タブグループ保護・ローカル開発ビルド自動更新に加え、`agy/controller.mjs` を `import` してデュアルサーフェス Side Panel を統合制御する。
- `page-bridge.js` / `content.js`: Gemini Web 上のバックグラウンド描画維持（`MAIN` ワールド）と承認カード冪等クリック。
- `popup.html` / `popup.css` / `popup.js`: Material 3 踏襲の 4 タブ構成（`タスク` / `AGY` / `状態` / `履歴` ＋ ヘッダー歯車 `設定` ＋ ヘッダー右上 AGY パネル切替ボタン）。旧 `agy-in-chrome/panel.html` の接続先保存・表示方式選択・資料抽出・ワンタッチ連携許可を `AGY` タブへ完全統合。
- `agy/` モジュール群:
  - `agy/controller.mjs`: `popup.html` と公式 `https://antigravity.google.com/...` の Side Panel 双方向切替、拡張アイコン／右クリックメニュー制御、`popup.js` 向け状態・資料抽出 RPC。
  - `agy/remote.mjs`: 公式 Remote Control URL 検証、別窓／分割／タブ起動、Chrome 157 未満での外部 URL サイドパネル非対応時の自動別窓フォールバック。
  - `agy/pins.mjs`: Chrome タブ単位の公式会話固定。固定解除時も `enabled: true` を維持して Gravity パネルへの切り替え不能を防ぐ。
  - `agy/attachment.mjs` / `agy/context.mjs` / `agy/markdown.mjs` / `vendor/*`: 動的 Content Script 登録、Readability + Turndown によるページ本文 Markdown 抽出、表示範囲 PNG キャプチャ、時間窓つき添付リース。
  - `agy/composer.js` / `agy/composer-menu.css`: 公式 Antigravity Remote Control 画面へのタブ固定ボタン・**✦ Gravity 管理パネル復帰ボタン**・`Add context` 添付メニュー・マイク権限案内の注入。
  - `agy/attachment-settings.html` / `agy/attachment-settings.mjs` / `agy/panel.css`: サイト別・一括読み取り許可と接続フレーム診断ページ。

## 開発・ビルド・検証ルール

1. ソースを変更したら `manifest.json` の `version` を上げ、`node --test tests/*.test.mjs` で全単体テストを通過させたうえで `node publish-build.mjs` を実行する。
2. `publish-build.mjs` は全 `.js` / `.mjs` の構文チェック・`build-info.json` 更新・`dist/<safe-branch>/` 出力（`_locales/`, `icons/`, `agy/`, `vendor/` を含む、最後に `build-info.json` を書き出し）・Google Drive `repo/gemini-permissions/dist/<safe-branch>/` ミラーを行う。
3. `manifest.json` の権限を増やす変更を行った直後の 1 回のみ、`addsChromeAccess()` により自動リロードが保留されるため `chrome://extensions` で手動更新する。

## Agent CDP Bridge & デュアルエディション設計（v4.19.0）

- **エディション分離（`publish-build.mjs`）**:
  - **CWS Edition**（`node publish-build.mjs --edition=cws` / `dist/cws/` / `production` ブランチ CWS ZIP）: ルート `manifest.json` の最小権限を維持し、`bridge-ext/cws-stub.mjs` を `bridge-ext/controller.mjs` として配置。`debugger` / `nativeMessaging` 権限および関連 API 文字列を完全除外（`verifyCleanCwsDirectory` で静的検証）。UI 上では OSS Full Edition への導入案内を表示。
  - **OSS Full Edition**（`node publish-build.mjs --edition=oss` / `dist/<safe-branch>/` / `dist/oss/`）: 出力先 `manifest.json` にのみ `"debugger"`, `"nativeMessaging"` を注入し、`bridge-ext/controller.mjs` + `bridge-ext/semantic-dom.mjs` を同梱。
- **Side Panel 連動 Kill Switch & 4段階権限ゲート**:
  - `popup.html` が開いている間のみ `com.kamihicouki.gemini_gravity_bridge`（Native Messaging）へ接続し、パネル閉鎖時は全タブ即時 `chrome.debugger.detach` ＋ `503 GEMINI_GRAVITY_PANEL_CLOSED` 遮断。
  - 権限モード: `off` / `inspect`（読み取り専用）/ `confirm`（書き込み操作をパネル上で都度承認）/ `turbo`（許可スコープ内自動実行・30秒無通信で自動デタッチ）。
- **ローカルブリッジホスト（`bridge-host/`）と `canban` 非衝突設計**:
  - Native Host 名 `com.kamihicouki.gemini_gravity_bridge`、設定保存先 `~/.gemini-gravity/`、MCP ツール空間 `gravity_*`（Streamable HTTP `POST /mcp` および純粋 HTTPS REST `/v1/*`）に完全分離されており、セッション管理側の `canban`（`com.kamihicouki.canban` / `~/.canban/` / `canban_*`）と一切衝突せず相互補完で同時稼働する。
