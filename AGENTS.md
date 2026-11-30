# AGENTS.md — Gemini Permissions

- **リポジトリ**: `kamihicouki/gemini-permissions`
- **種別**: Chrome 拡張機能（Manifest V3 / Side Panel）
- **対象サイト**: `https://gemini.google.com/app/*`, `https://gemini.google.com/u/*/app/*`

## 権限モデルと実装計画（Antigravity Permissions 準拠）

本プロジェクトは、Antigravity（AGY）の Permissions 設定になぞらえて、Gemini Web のコマンド承認カードに対する動作を次の 4 段階で定義・実装する方針とする。

| モード | AGY での定義 | Gemini Web における位置づけ | 実装状況 |
| :--- | :--- | :--- | :--- |
| **Request Review** | Every command requires approval. | Gemini Web 標準の挙動（本拡張の自動承認がオフの状態） | **選択可能（デフォルト）** |
| **Default** | Ask before sensitive operations. | 危険・センシティブな操作の前のみ確認を求め、安全な定型操作を通すモード | **UIグレーアウト（今後実装予定）** |
| **Auto** | Automatically decide if commands run. | 端末内 Gemini Nano やルールに基づき実行可否を自動判断するモード | **UIグレーアウト（今後実装予定）** |
| **Turbo** | Run all commands without restrictions. | 指定した会話で有効な［許可］/［Allow］ボタンを制限なく自動押下するモード | **選択可能（実装済み v2.3.x）** |

## 現行アーキテクチャ

- `manifest.json`: MV3 構成。権限は `sidePanel`, `alarms`, `scripting`, `storage`, `tabGroups`。
- `page-bridge.js`: `document_start` / `MAIN` ワールドで稼働し、監視対象タブ（Turbo）が非表示（バックグラウンド）状態にあっても `document.hidden = false` / `visibilityState = "visible"` / `hasFocus() = true`、`visibilitychange`・`blur` 遮断、および `requestAnimationFrame`・`IntersectionObserver`・`ResizeObserver` のフォールバック駆動によって Gemini Web のストリーミング更新・仮想スクロール・コンポーネント描画を止めずに維持する。
- `background.js`: 会話ごとの 4 モード設定（`mode: "review" | "default" | "auto" | "turbo"`）・一括停止（`masterPaused`）・承認履歴（`autoApprovalHistory`）の永続管理、時間窓つきの冪等リース＆リトライ排他制御、未オープン会話の裏タブ（非アクティブ通常タブ）自動起動、監視 ON タブの Chrome タブグループ（`Gemini 監視中`）管理と自動サスペンド除外（`autoDiscardable: false`）、開発版ローカル自動更新を担当。
- `content.js`: 承認カード（通常カードおよび「拒否が上・許可が下」のセンシティブ／ネットワーク確認カード）を文言ベースで正確に識別し、通しカードインデックスによる衝突回避と Pointer/Mouse/Click イベント送出・未確認時自動リトライで冪等に［許可］を押下する。
- `popup.html` / `popup.css` / `popup.js`: Gemini App（Material 3）踏襲のサイドパネル UI（タイトルバーのバージョンピル＋自動更新ポップオーバー、各会話カードの 4 モード選択ピル＋M3 ポップオーバーメニュー、監視対象／承認履歴タブ、手動承認・Gemini Nano 補助判定）。

## 開発・ビルド・検証ルール

1. ソースを変更したら `manifest.json` の `version` を上げ、`node publish-build.mjs` を実行する。これにより構文チェック・`build-info.json` 更新・ブランチ別の最新拡張ビルド出力（`dist/<branch>/`、`dist/` は `.gitignore` 対象）および Google Drive マウント先（`repo/gemini-permissions/dist/<branch>/`）へのミラー出力が行われる。
2. `manifest.json` の `permissions` / `host_permissions` / `content_scripts.matches` は安易に増やさない（開発版自動更新が権限増加を検知して保留するため）。
3. 変更後は隔離プロファイルの Chromium 実機 E2E テストで、非表示タブの完全バックグラウンド承認・途中オープン時の冪等承認・センシティブカード対応・4 モード UI・タブグループ制御に回帰がないことを確認する。
