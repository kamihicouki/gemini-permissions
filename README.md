# Gemini Permissions

Google Gemini Web（`gemini.google.com/app/*` および `gemini.google.com/u/*/app/*`）で表示されるコマンド承認カードを検出し、Chrome サイドパネルから Antigravity 準拠の 4 段階 Permission モードや承認履歴を管理する Manifest V3 Chrome 拡張機能です。

## 権限モード（Antigravity Permissions モデル）

各会話カードの右側にあるモードピル（`Review ▾` / `⚡ Turbo ▾`）から Material 3 メニューを開いてモードを選択できます（現在未実装の 2 モードは「準備中」としてグレーアウト表示されます）。

| モード | 説明 | 状態 |
| :--- | :--- | :--- |
| **Request Review** | すべてのコマンドで手動承認を要求 | **選択可能**（デフォルト / 監視オフ） |
| **Default** | センシティブな操作の前のみ確認 | **準備中**（グレーアウト） |
| **Auto** | ルールや端末内 Gemini Nano で実行可否を自動判定 | **準備中**（グレーアウト） |
| **Turbo** | 指定した会話で有効な［許可］/［Allow］を自動押下 | **選択可能**（実装済み） |

## 主な機能

- **完全バックグラウンド＆冪等な自動承認（Turbo モード）**
  - `page-bridge.js`（`document_start` / MAIN ワールド）が監視対象タブに対して可視状態（`visibilityState: "visible"` / `hasFocus: true`）および `requestAnimationFrame`・`IntersectionObserver`・`ResizeObserver` をエミュレートするため、タスクタブを一切フォアグラウンドに表示しなくても裏で会話同期・カード描画・自動承認が完結します。
  - 承認リクエスト発生後に裏タブを開いた場合や、同一コマンドが複数回実行される場合、センシティブ／ネットワークアクセス確認カード（上に「拒否」・下に「許可」が並ぶ構成）でも、文言解決と時間窓つきリース・自動リトライにより冪等に［許可］を実行します。
- **Chrome タブグループ管理と自動サスペンド除外**
  - `Turbo` モードの会話タブはウィンドウごとの Chrome タブグループ（`Gemini 監視中` / ブルー）へ集約され、`chrome.tabs.update(tabId, { autoDiscardable: false })` により Chrome の自動サスペンド対象から除外されます（`Request Review` に戻すとグループ解除・`autoDiscardable: true` に復帰）。
- **タイトルバーのバージョン表示・開発版ローカル自動更新（Gemini App 風 UI）**
  - タイトルバーのバージョンピル（`v2.3.0`）から稼働状況確認・ローカルビルド自動更新（1分周期の SHA-256 検証）・手動更新確認を行えます。
- **承認履歴のグルーピング＆フィルタ / 手動承認・Gemini Nano 補助判定**
  - ［承認履歴］タブで直近最大 200 件を `時系列` / `会話ごと` / `結果ごと` でグルーピング・検索でき、`Request Review` 会話では承認待ちタスク一覧と Gemini Nano（Chrome Prompt API）による影響推定を利用できます。

## インストール・ビルド・Google Drive 連携手順

ソースコードを変更した場合は、`manifest.json` の `version` を上げたうえで以下を実行します。構文チェック・`build-info.json` 更新・`dist/<branch>/` 出力に加え、ローカルに Google Drive（`kamihicouki@gmail.com` マイドライブ `repo/gemini-permissions/`、または環境変数 `GEMINI_PERMISSIONS_DRIVE_DIR`）が存在する場合は自動で `dist/<branch>/` へミラー反映します。

```bash
node publish-build.mjs
```

## ライセンス

[MIT License](LICENSE)
