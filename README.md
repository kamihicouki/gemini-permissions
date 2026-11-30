# Gemini Permissions

Google Gemini Web（`gemini.google.com/app/*` および `gemini.google.com/u/*/app/*`）で表示されるコマンド承認カードを検出し、Chrome サイドパネルから権限モードや承認履歴を管理する Manifest V3 Chrome 拡張機能です。

## 権限モード（Antigravity Permissions モデル）

| モード | 説明 | 状態 |
| :--- | :--- | :--- |
| **Request Review** | すべてのコマンドで手動承認を要求 | **Gemini デフォルト**（監視オフ時） |
| **Default** | センシティブな操作の前のみ確認 | **今後実装予定** |
| **Auto** | ルールや端末内 Gemini Nano で実行可否を自動判定 | **今後実装予定** |
| **Turbo** | 指定した会話で有効な［許可］/［Allow］を自動押下 | **実装済み（現行）** |

## 主な機能

- **複数会話の同時バックグラウンド監視（Turbo モード / 初期状態オフ）**
  - 開いている Gemini タブの会話を自動検出し、サイドパネル上のスイッチで会話ごとに監視 ON/OFF を切り替えられます。
  - タスクタブがバックグラウンド（非表示）のままでも、フェードイン凍結回避・MAIN ワールド `requestAnimationFrame` 補完・即時評価により複数会話を並行して自動承認します。
  - 現在開いている会話は上部の［＋ すぐ監視］からワンタップで追加でき、まだ開いていない会話も［＋ URL / 会話 ID で任意追加］から追加できます。
  - 上部の［一時停止］ボタンで、全会話の自動承認を一括停止・再開できます。
- **Chrome タブグループ管理と自動サスペンド除外**
  - 監視 ON の会話タブは、ウィンドウごとの Chrome タブグループ（`Gemini 監視中` / ブルー）へ自動で集約され、監視 OFF でグループから外れます。
  - ピン留めタブは Chrome の仕様上グループ化できないため、未オープン会話の裏タブ自動起動は非アクティブ通常タブで作成して監視グループへ格納します（既存のピン留めタブも監視 ON 時に通常タブへ戻してグループ化します）。
  - 監視中のタブには `chrome.tabs.update(tabId, { autoDiscardable: false })` を適用して Chrome の自動サスペンド対象から除外し、監視 OFF 時に `true` へ戻します（万一休止状態になった場合も自動で再読み込みして復帰します）。
- **二重押下防止と受付確認**
  - 応答 ID・カード位置・コマンド内容と Service Worker 側の排他ロックにより、複数タブや再読み込み後の二重押下を防止します。
  - クリック後はカードの状態変化を監視し、「クリック受付確認」と「状態変化未確認」を区別して記録します（コマンド実行の成否とは別です）。
- **タイトルバーのバージョン表示・開発版ローカル自動更新（Gemini App 風 UI）**
  - タイトルバーのバージョンピル（`v2.2.0`）から、現在の稼働状況確認・ローカルビルド自動更新（1分周期の SHA-256 検証）・手動更新確認を行えます。
  - **権限変更時の注意**: `manifest.json` に新しい Chrome 権限（例: v2.2.0 での `"tabGroups"` 追加）が加わった初回のみ、安全のため自動リロードが保留されるため `chrome://extensions/` で手動の「更新（再読み込み）」を行ってください。以降は再び自動更新が有効になります。
- **承認履歴のグルーピング＆フィルタ / 手動承認・Gemini Nano 補助判定**
  - ［承認履歴］タブで直近最大 200 件を `時系列` / `会話ごと` / `結果ごと` でグルーピング・検索でき、手動運用時は承認待ちタスク一覧と Gemini Nano（Chrome Prompt API）による影響推定を利用できます。

## インストール（Chrome への読み込み）

1. このリポジトリをクローンまたはダウンロードします。
2. ビルドを実行してブランチ別の最新拡張ビルドを `dist/<branch>/` に出力します。
   ```bash
   node publish-build.mjs
   ```
3. Chrome で `chrome://extensions/` を開き、右上の **デベロッパー モード** をオンにします。
4. **［パッケージ化されていない拡張機能を読み込む］** をクリックし、`dist/<branch>/`（例: `dist/main/` または Google Drive 同期先の `repo/gemini-permissions/dist/<branch>/`）を選択します。
5. ツールバーの［Gemini Permissions］アイコンをクリックしてサイドパネルを開きます。

## 開発・ビルド・Google Drive 連携手順

ソースコードを変更した場合は、`manifest.json` の `version` を上げたうえで以下を実行します。構文チェック・`build-info.json` の更新・`dist/<branch>/` への出力に加え、ローカルに Google Drive（`kamihicouki@gmail.com` マイドライブ `repo/gemini-permissions/`、または環境変数 `GEMINI_PERMISSIONS_DRIVE_DIR`）が存在する場合は自動で `dist/<branch>/` へミラー反映します（`dist/` は `.gitignore` 対象です）。

```bash
node publish-build.mjs
```

## ライセンス

[MIT License](LICENSE)
