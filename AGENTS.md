# AGENTS.md — Gemini Permissions

- **リポジトリ**: `kamihicouki/gemini-permissions`
- **種別**: Chrome 拡張機能（Manifest V3 / Side Panel）
- **対象サイト**: `https://gemini.google.com/app/*`, `https://gemini.google.com/u/*/app/*`

## 権限モデルと実装計画（Antigravity Permissions 準拠）

本プロジェクトは、Antigravity（AGY）の Permissions 設定になぞらえて、Gemini Web のコマンド承認カードに対する動作を次の 4 段階で定義・実装する方針とする。

| モード | AGY での定義 | Gemini Web における位置づけ | 実装状況 |
| :--- | :--- | :--- | :--- |
| **Request Review** | Every command requires approval. | Gemini Web 標準の挙動（本拡張の自動承認がオフの状態） | **Gemini デフォルト** |
| **Default** | Ask before sensitive operations. | 危険・センシティブな操作の前のみ確認を求め、安全な定型操作を通すモード | **今後実装予定** |
| **Auto** | Automatically decide if commands run. | 端末内 Gemini Nano やルールに基づき実行可否を自動判断するモード | **今後実装予定** |
| **Turbo** | Run all commands without restrictions. | 指定した会話で有効な［許可］/［Allow］ボタンを制限なく自動押下するモード | **実装済み（現行 v2.2.x）** |

## 現行アーキテクチャ

- `manifest.json`: MV3 構成。権限は `sidePanel`, `alarms`, `scripting`, `storage`, `tabGroups`。
- `background.js`: 複数会話（`targets`）・一括停止（`masterPaused`）・承認履歴（`autoApprovalHistory`）の永続管理、排他ロック（`claim`）による二重押下防止、未オープン会話の裏タブ（非アクティブ通常タブ）自動起動、監視 ON タブの Chrome タブグループ（`Gemini 監視中`）管理と自動サスペンド除外（`autoDiscardable: false`、監視 OFF で解除・`true` 復帰）、非表示タブ向け MAIN ワールド `requestAnimationFrame` 補完ブリッジ、SPA 遷移タブへの `content.js` 自動注入復旧、監視ハートビート、開発版ローカル自動更新を担当。
- `content.js`: `MutationObserver`・`popstate`・`navigation`（`navigatesuccess`）・フォールバックスキャンで承認カード（`remy-confirmation-card-v2.draft-approval`）を監視し、裏タブでのフェードイン凍結（`opacity: 0`）に影響されない可視判定と即時マイクロタスク評価で有効な［許可］/［Allow］を一度だけ押下・状態変化を確認する。
- `popup.html` / `popup.css` / `popup.js`: Gemini App（Material 3）踏襲のサイドパネル UI（タイトルバーのバージョンピル＋自動更新・手動更新確認ポップオーバー、監視対象／承認履歴タブ、ON/OFF 上下スタック、簡易追加＋任意追加、履歴のグルーピング＆フィルタ、手動承認・Gemini Nano 補助判定）。

## 開発・ビルド・検証ルール

1. ソースを変更したら `manifest.json` の `version` を上げ、`node publish-build.mjs` を実行する。これにより構文チェック・`build-info.json` 更新・ブランチ別の最新拡張ビルド出力（`dist/<branch>/`、`dist/` は `.gitignore` 対象）および Google Drive マウント先（`repo/gemini-permissions/dist/<branch>/`、存在時または `GEMINI_PERMISSIONS_DRIVE_DIR` 指定時）へのミラー出力が行われる。
2. `manifest.json` の `permissions` / `host_permissions` / `content_scripts.matches` は安易に増やさない（開発版自動更新が権限増加を検知して保留し、`chrome://extensions/` での初回手動更新が必要になるため）。
3. 変更後は隔離プロファイルの Chromium 実機 E2E テスト（裏タブ自動承認、タブグループ・`autoDiscardable` 制御、重複会話防止、タイトルバー更新 UI、手動パネル承認）で回帰がないことを確認する。
