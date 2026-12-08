# Chrome Web Store 掲載・審査情報 — Gemini Gravity in Chrome

更新日: 2026-12-07（`v4.1.1` 統合リリース用）

| 項目 | 入力内容 |
| :--- | :--- |
| **名前** | Gemini Gravity in Chrome — Antigravity Remote Control / AGY RC |
| **短い説明 (EN)** | Chrome Side Panel for Gemini Web 4-tier auto-approval and Antigravity (AGY / Anti-Gravity) Remote Control with page context. |
| **短い説明 (JA)** | Gemini Web の4段階自動承認と Antigravity（AGY / Anti-Gravity）Remote Control・ページ資料添付を統合した Chrome サイドパネル拡張機能。 |
| **カテゴリ** | Developer Tools |
| **単一の目的 (Single Purpose)** | Chrome のサイドパネルから Google の AI エージェント（Gemini Web および公式 Antigravity Remote Control）の実行権限・会話タブ固定・閲覧ページのコンテキスト連携を一元管理する。 |
| **プライバシーポリシー** | https://github.com/kamihicouki/gemini-permissions/blob/main/PRIVACY.md |
| **サポート URL** | https://github.com/kamihicouki/gemini-permissions/issues |

## 各権限の審査申請理由（Permission Justifications）

- **`sidePanel`**: Gemini Web の権限・監視管理パネル（`popup.html`）および公式 Antigravity Remote Control ビューを Chrome のサイドパネルに表示し、両者をワンクリックで切り替えるために使用します。
- **`storage`**: 会話ごとの権限モード設定、ローカル承認履歴（最大200件）、保存した Remote Control リンク、およびセッション内の会話タブ固定・一時待機資料をブラウザ内に保持するために使用します（外部送信は一切ありません）。
- **`scripting`**: `gemini.google.com` でのバックグラウンド表示維持・承認カード操作、利用者が選択した閲覧ページからの本文・選択範囲抽出、および利用者が許可した場合の公式 Antigravity 2オリジンへの固定ボタン・Add Context 連携項目の追加に使用します。
- **`activeTab`**: 利用者がツールバーや右クリックメニューから明示的に選んだ現在のタブに対してのみ、一時的に本文テキストや表示範囲のスクリーンショットを取得するために使用します。
- **`alarms`**: 監視対象 Gemini タブの状態確認ハートビート、上限解除時の自動再開判定、および開発ビルドのローカル更新確認に使用します。
- **`tabGroups`**: `Turbo` 自動承認モードに設定した Gemini タブを専用タブグループに整理し、自動メモリ破棄から保護するために使用します。
- **`contextMenus`**: 拡張アイコンからのパネル切り替え・設定診断、公式アカウントタブのサイドパネル引き継ぎ、および閲覧ページの右クリックからの資料コピー・待機・保存メニューを提供するために使用します。
- **`clipboardWrite`**: 利用者が資料のコピー操作を実行したときに限り、抽出したページ資料をクリップボードへ書き込むために使用します。
- **`host_permissions` (`https://gemini.google.com/*`)**: Google Gemini Web の会話画面でコマンド承認カードの検出・自動承認を行うために使用します。
- **`optional_permissions` (`tabs`) & `optional_host_permissions` (`http://*/*`, `https://*/*`)**: 公式 Antigravity パネルでのタブ固定・Add Context 直接添付を利用者が有効化した場合にのみ、現在のタブ URL の照合および利用者が許可したサイトからの本文 Markdown 抽出に使用します（サイト単位の許可と任意の一括許可を選択できます）。
- **リモートコード不使用の申告**: 拡張機能のロジックおよび Markdown 変換ライブラリ（Readability / Turndown）はすべてパッケージ内に同梱されています。サイドパネルに表示する Google 公式 Web アプリ自体は Google のサーバーから配信されます。
