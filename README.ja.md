[English](README.md) | [日本語](README.ja.md)

# Gemini Permissions

Google Gemini Web（`gemini.google.com/app/*` および `gemini.google.com/u/*/app/*`）で表示されるコマンド承認カードを検出し、Chrome サイドパネルから Antigravity 準拠の **4段階 Permission モード**・**完全バックグラウンド自動承認**・**承認履歴タイムライン** を管理する Manifest V3 Chrome 拡張機能です。

## 権限モード（Antigravity Permissions モデル）

各会話カードの右側にあるモードピル（`Review ▾` / `⚡ Turbo ▾`）から Material 3 メニューを開いてモードを選択できます（現在未実装の 2 モードは「準備中」としてグレーアウト表示されます）。

| モード | 説明 | 状態 |
| :--- | :--- | :--- |
| **Request Review** | すべてのコマンドで手動承認を要求 | **選択可能**（デフォルト / 監視オフ） |
| **Default** | センシティブな操作の前のみ確認 | **準備中**（グレーアウト） |
| **Auto** | ルールや端末内 Gemini Nano で実行可否を自動判定 | **準備中**（グレーアウト） |
| **Turbo** | 指定した会話で有効な［許可］/［Allow］を自動押下 | **選択可能**（実装済み） |

## 主な機能

- **完全バックグラウンド＆即時・冪等な自動承認（Turbo モード）**
  - `page-bridge.js`（`document_start` / MAIN ワールド）が監視対象タブに対して可視状態（`visibilityState: "visible"` / `hasFocus: true`）および `requestAnimationFrame`・`IntersectionObserver`・`ResizeObserver` をエミュレートするため、タスクタブを一切フォアグラウンドに表示しなくても裏で会話同期・カード描画・自動承認が完結します。
  - 共有 Web Lock と Service Worker のパルス連携により Chromium のバックグラウンドスロットリング（Intensive Wake Up Throttling）を回避し、遅延なく即時承認します。
  - 承認リクエスト発生後に裏タブを開いた場合や、同一コマンドが複数回実行される場合、センシティブ／ネットワークアクセス確認カード（上に「拒否」・下に「許可」が並ぶ構成）でも、文言解決と時間窓つきリース・自動リトライにより冪等に［許可］を実行します。
- **Chrome タブグループ管理と自動サスペンド除外**
  - `Turbo` モードの会話タブはウィンドウごとの Chrome タブグループ（`Gemini 監視中` / ブルー）へ集約され、`chrome.tabs.update(tabId, { autoDiscardable: false })` により Chrome の自動サスペンド対象から除外されます（`Request Review` に戻すとグループ解除・`autoDiscardable: true` に復帰）。
- **監視カード内ミニタイムライン＆縦タイムライン承認履歴**
  - 監視カードから直近3件のミニタイムラインを展開でき、［承認履歴］タブでは直近最大 200 件を `時系列` / `会話ごと` / `結果ごと` でグルーピング・検索できます。
- **多言語対応（英語 / 日本語）**
  - Chrome 標準の `_locales/`（既定: `en`、日本語: `ja`）に対応しています。
- **100% ローカル完結・外部送信なし**
  - 設定・履歴はすべて `chrome.storage.local` / `chrome.storage.session` 内に保存され、外部サーバーへの送信や計測は一切行いません。詳細は [PRIVACY.md](PRIVACY.md) をご覧ください。

## インストール・ビルド手順

### GitHub Releases から導入する場合（推奨）
1. [GitHub Releases](https://github.com/kamihicouki/gemini-permissions/releases) から最新の `gemini-permissions-vX.Y.Z.zip` をダウンロードして展開します。
2. Chrome で `chrome://extensions/` を開き、「デベロッパーモード」を ON にして「パッケージ化されていない拡張機能を読み込む」から展開したフォルダを選択します。

### ソースからビルドする場合
ソースコードを変更した場合は、`manifest.json` の `version` を上げたうえで以下を実行します。構文チェック・`build-info.json` 更新・`dist/<branch>/` 出力（`_locales/` を含む）に加え、ローカルに Google Drive の同期先が存在する場合は自動でミラー反映します。

```bash
node publish-build.mjs
```

## プライバシー・ライセンス

- プライバシーポリシー: [PRIVACY.md](PRIVACY.md)
- ライセンス: [MIT License](LICENSE)
- 免責事項: 本拡張機能は独立したオープンソースプロジェクトであり、Google LLC の公式製品ではありません。
