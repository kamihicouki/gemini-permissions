[English](README.md) | [日本語](README.ja.md)

# Gemini Gravity in Chrome

**Gemini Gravity in Chrome**（`v4.0.0`：`gemini-permissions` と `agy-in-chrome` の統合拡張機能）は、**Google Gemini Web の4段階自動承認管理** と **公式 Antigravity Remote Control のサイドパネル表示・会話タブ固定・閲覧ページ資料添付** を 1 つの Chrome サイドパネルに統合した Manifest V3 拡張機能です。

## デュアルサーフェス・サイドパネル

1 つのサイドパネル枠をワンクリックで相互に行き来できます。
- **Gravity 管理パネル（`popup.html`）**: **タスク** / **AGY** / **状態** / **履歴** の 4 タブ＋設定から、Gemini Web の自動承認・稼働状態ダッシュボード・Antigravity 接続先設定・閲覧ページの資料抽出を操作できます。
- **公式 Antigravity Remote Control（`https://antigravity.google.com/...`）**: Chrome 157 以降ではサイドパネル内に公式 Web アプリを直接表示し、Chrome 130〜156 環境では自動的に横並びのポップアップウィンドウ（または分割表示／別タブ）へフォールバックします。公式画面上部の **✦ ボタン**（会話固定アイコンの隣）または拡張アイコンの右クリックメニューから、いつでも Gravity 管理パネルへ戻れます。

## 主な機能

### 1. Gemini Web 4段階 Permission 制御・完全バックグラウンド自動承認
- **4段階モード**: `Request Review`（手動承認／既定）、`Default`（準備中）、`Auto`（準備中）、`⚡ Turbo`（指定した会話で有効な［許可］/［Allow］を即時・冪等に自動押下）。
- **裏タブ完全稼働**: `page-bridge.js`（`MAIN` ワールド）と共有 Web Lock 連携により、対象タブを一度もフォアグラウンドに出さずにカード描画・自動承認が完結します。
- **Chrome タブグループ保護**: `Turbo` タブを `Gemini 監視中` グループへ集約し、`autoDiscardable: false` でメモリセーバーの自動破棄から保護します。

### 2. 公式 Antigravity Remote Control 連携・ページ資料添付（`AGY`）
- **Chrome タブごとの公式会話固定**: 公式画面の検索アイコン横にあるタブ型ボタンで、閲覧中タブに特定の Antigravity 会話を固定できます（統合版では固定解除時もサイドパネルが無効化されず管理パネルへスムーズに復帰します）。
- **Google アカウント切り替え**: `https://antigravity.google.com/u/*/remote` タブの右クリック「このアカウントでサイドパネルを開く」から、別アカウントをセッション単位でサイドパネルへ引き継げます。
- **Add Context ワンタッチ資料添付**: 閲覧中ページの本文 Markdown（Readability + Turndown 抽出、URL のクエリ／フラグメント秘匿）や表示範囲の PNG 画像を、公式 `Add context` メニューや右クリックメニューから直接添付・下書き挿入・コピーできます。

## ビルド・テスト手順

```bash
node --test tests/*.test.mjs
node publish-build.mjs
```

`node publish-build.mjs` を実行すると、全 JS/MJS ファイルの構文検証・`build-info.json` 更新・`dist/<branch>/` へのバンドル出力（およびローカル Google Drive マウントが存在する場合は `repo/gemini-permissions/dist/<branch>/` へのミラー同期）が行われます。

## プライバシー・ライセンス

- プライバシーポリシー: [PRIVACY.md](PRIVACY.md)
- Chrome Web Store 掲載・審査情報: [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md)
- ライセンス: [MIT License](LICENSE)（`vendor/` 配下に Readability [Apache-2.0] および Turndown [MIT] を同梱）
- 免責事項: 本拡張機能は独立したオープンソースプロジェクトであり、Google LLC の公式製品ではありません。
