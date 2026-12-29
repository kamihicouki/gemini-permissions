(() => {
  const STORAGE_KEY = "gravityUiLanguage";
  const SUPPORTED_MODES = ["auto", "en", "zh-CN", "ja"];
  const TRANSLATABLE_ATTRS = ["placeholder", "title", "aria-label", "data-tip-title", "data-tip-sub"];
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "NOSCRIPT"]);
  const SKIP_TEXT_SELECTORS = [
    ".g-task-title",
    ".g-latest-cmd",
    ".g-history-cmd",
    ".g-meta-deep-body",
    ".g-p2-proj-name",
    ".g-project-modal-chip-name",
    ".g-lang-option",
    "[data-i18n-skip]",
    "textarea",
    "code",
    "pre",
    "#pending-command",
    "#auto-approval-latest-title",
    "#auto-approval-latest-cmd",
    "#task-meta-title",
    "#hover-card-title",
    "#dock-bar-title"
  ].join(",");

  const KEY_MESSAGES = {
    en: {
      tabWatch: "Tasks",
      tabAgy: "AGY",
      tabDashboard: "Status",
      tabLogs: "History",
      tabSettings: "Settings",
      masterPause: "Pause",
      masterResume: "Resume",
      addAndTurbo: "Add in Turbo",
      usageBtn: "Usage",
      openGeminiUsage: "Open Gemini Usage ↗",
      kpiLastHour: "Last 1h",
      kpiToday: "Today",
      kpiPace: "Pace",
      groupNone: "Group: None",
      groupAuto: "Group: Category",
      groupRepo: "Group: Repository",
      groupDesktop: "Group: Local Device",
      groupResource: "Group: Drive / Host",
      groupMode: "Group: Mode",
      groupTag: "Group: Tag",
      groupStatus: "Group: Status",
      sortSidebar: "Sort: Official Sidebar",
      sortRecent: "Sort: Recent",
      sortCount: "Sort: Approvals",
      sortTitle: "Sort: Name",
      deleteAssistTitle: "Delete modal auto-confirm",
      deleteAssistSub: "Auto-click Delete after countdown (Esc to cancel)",
      deleteShortcutTitle: "Delete keyboard shortcuts",
      deleteShortcutSub: "Press D in 3-dot menu to delete · Esc cancel · Enter confirm",
      autoResumeTitle: "Auto-resume on reset",
      autoResumeSub: "Resume watched tabs once quota resets",
      resumeModeLabel: "Resume behavior",
      resumeSafeTitle: "① Approval cards + unsent draft (Safe)",
      resumeSafeDesc: "Only click pending Allow buttons or send existing draft",
      resumePromptTitle: "② Also send continue prompt (Full Auto)",
      resumePromptDesc: "Send resume message to recently active empty tabs too",
      resumePromptLabel: "Continue prompt text (for ②)",
      autoOpenBackground: "Auto-open watched tabs in background",
      modeReviewDesc: "Every command requires approval.",
      modeDefaultDesc: "Ask before sensitive operations.",
      modeAutoDesc: "Automatically decide if commands run.",
      modeTurboDesc: "Run all commands without restrictions.",
      badgeSoon: "Soon",
      languageTitle: "Interface language",
      languageSub: "Choose English, Simplified Chinese, or Japanese for the UI",
      languageAuto: "Auto",
      languageAutoNote: "System language"
    },
    "zh-CN": {
      tabWatch: "任务",
      tabAgy: "AGY",
      tabDashboard: "状态",
      tabLogs: "历史",
      tabSettings: "设置",
      masterPause: "暂停",
      masterResume: "恢复",
      addAndTurbo: "添加",
      usageBtn: "使用情况",
      openGeminiUsage: "打开 Gemini 使用情况 ↗",
      kpiLastHour: "最近 1 小时",
      kpiToday: "今日批准",
      kpiPace: "运行节奏",
      groupNone: "分组: 无",
      groupAuto: "分组: 自动分类",
      groupRepo: "分组: 按仓库",
      groupDesktop: "分组: 按本地设备",
      groupResource: "分组: 按 Drive / 连接地址",
      groupMode: "分组: 按模式",
      groupTag: "分组: 按标签",
      groupStatus: "分组: 按状态",
      sortSidebar: "排序: 官方侧边栏顺序",
      sortRecent: "排序: 最新",
      sortCount: "排序: 批准次数",
      sortTitle: "排序: 名称",
      deleteAssistTitle: "删除弹窗倒计时自动确认",
      deleteAssistSub: "弹出后自动点击“删除”（按 Esc 取消）",
      deleteShortcutTitle: "删除键盘快捷键",
      deleteShortcutSub: "在三点菜单中按 D 选择删除 · Esc 取消 · Enter 确认",
      autoResumeTitle: "配额重置时自动恢复",
      autoResumeSub: "检测到额度恢复后自动恢复监控中的标签页",
      resumeModeLabel: "恢复方式",
      resumeSafeTitle: "① 重试审批卡片 ＋ 发送草稿（安全）",
      resumeSafeDesc: "仅自动处理残留的“允许”按钮或未发送文本",
      resumePromptTitle: "② 同时自动发送继续提示词（全自动）",
      resumePromptDesc: "也会向之前活跃的空闲标签页发送继续消息",
      resumePromptLabel: "继续提示词内容（选择 ② 时生效）",
      autoOpenBackground: "在后台自动打开监控标签页",
      modeReviewDesc: "每次执行命令都需要手动批准。",
      modeDefaultDesc: "在敏感操作前进行确认。",
      modeAutoDesc: "自动判断命令是否允许执行。",
      modeTurboDesc: "无限制自动执行所有命令。",
      badgeSoon: "即将推出",
      languageTitle: "界面语言",
      languageSub: "选择界面显示为英文、简体中文或日语",
      languageAuto: "自动",
      languageAutoNote: "跟随系统语言"
    },
    ja: {
      tabWatch: "タスク",
      tabAgy: "AGY",
      tabDashboard: "状態",
      tabLogs: "履歴",
      tabSettings: "設定",
      masterPause: "一時停止",
      masterResume: "再開",
      addAndTurbo: "追加",
      usageBtn: "使用状況",
      openGeminiUsage: "Gemini の「使用状況」を開く ↗",
      kpiLastHour: "直近 1 時間",
      kpiToday: "本日の承認",
      kpiPace: "稼働ペース",
      groupNone: "分類: なし",
      groupAuto: "分類: 自動カテゴリ",
      groupRepo: "分類: リポジトリ別",
      groupDesktop: "分類: 接続端末別",
      groupResource: "分類: Drive / 接続先別",
      groupMode: "分類: モード別",
      groupTag: "分類: タグ別",
      groupStatus: "分類: 状態別",
      sortSidebar: "並び: 本家サイドバー順",
      sortRecent: "並び: 最新順",
      sortCount: "並び: 回数順",
      sortTitle: "並び: 名前順",
      deleteAssistTitle: "削除モーダルのカウントダウン自動確定",
      deleteAssistSub: "表示後に自動で［削除］を押下（Esc で中止）",
      deleteShortcutTitle: "削除キーボードショートカット",
      deleteShortcutSub: "3点メニュー中に D で削除選択 · Esc 中止 · Enter 即削除",
      autoResumeTitle: "リセット時の自動再開",
      autoResumeSub: "上限解除を検知したら監視中タブを復帰",
      resumeModeLabel: "再開方式の選択",
      resumeSafeTitle: "① 承認カード再押下 ＋ 下書き送信（安全）",
      resumeSafeDesc: "残った［許可］や未送信テキストのみ自動処理",
      resumePromptTitle: "② 継続プロンプトも自動送信（全自動）",
      resumePromptDesc: "直前まで稼働していた空タブにも再開文を送信",
      resumePromptLabel: "継続プロンプト文言（②選択時）",
      autoOpenBackground: "監視タブを裏で自動起動",
      modeReviewDesc: "すべてのコマンドを手動で確認（オフ）",
      modeDefaultDesc: "センシティブな操作の前のみ確認",
      modeAutoDesc: "Gemini Nano・ルールで自動判定",
      modeTurboDesc: "有効な［許可］を制限なく自動押下",
      badgeSoon: "準備中",
      languageTitle: "表示言語",
      languageSub: "UI の表示言語を英語・中国語・日本語から選択",
      languageAuto: "自動",
      languageAutoNote: "ブラウザ言語に従う"
    }
  };

  // Exact Japanese UI text -> [English, Simplified Chinese]
  const TEXT_DICT = {
    // Header & navigation
    "タスク": ["Tasks", "任务"],
    "状態": ["Status", "状态"],
    "履歴": ["History", "历史"],
    "設定": ["Settings", "设置"],
    "表示切替": ["View switcher", "视图切换"],
    "一時停止": ["Pause", "暂停"],
    "再開": ["Resume", "恢复"],
    "開発ビルド": ["Dev build", "开发构建"],
    "開発版の更新設定": ["Dev build update settings", "开发版更新设置"],
    "Gemini Gravity バージョンと自動更新": ["Gemini Gravity version & auto-update", "Gemini Gravity 版本与自动更新"],
    "クリックしてビルド状態・自動更新を確認": ["Click to check build status & auto-update", "点击查看构建状态与自动更新"],
    "ローカルビルドの自動更新": ["Auto-update local build", "自动更新本地构建"],
    "ローカルビルドの自動更新 ON/OFF": ["Toggle local build auto-update", "切换本地构建自动更新"],
    "検証済みビルドを1分ごとに確認": ["Check verified builds every minute", "每分钟检查一次已验证构建"],
    "今すぐ更新を確認": ["Check for updates now", "立即检查更新"],
    "ローカルビルドの更新を確認中…": ["Checking for local build updates…", "正在检查本地构建更新…"],
    "タブ外の監視中タスクを裏で開く": ["Open closed watched tasks in background", "在后台打开未打开的监控任务"],
    "監視中タスクを裏で開く": ["Open watched tasks in background", "在后台打开监控任务"],
    "タブ外の監視中タスクをバックグラウンドタブで開きます": ["Opens closed watched tasks in background tabs", "在后台标签页中打开未打开的监控任务"],
    "Gemini 使用量上限": ["Gemini usage limits", "Gemini 用量上限"],
    "クリックして5時間枠・週間リミット・ペースを確認": ["Click to view 5-hour quota, weekly limit & pace", "点击查看 5 小时额度、每周上限与节奏"],
    "Antigravity Remote Control へ切替": ["Switch to Antigravity Remote Control", "切换到 Antigravity Remote Control"],
    "Antigravity 公式パネルへ切替": ["Switch to Antigravity panel", "切换到 Antigravity 官方面板"],
    "Antigravity Remote Control へ切替 (⌥⇧G でいつでも往復)": ["Switch to Antigravity Remote Control (⌥⇧G to toggle)", "切换到 Antigravity Remote Control (按 ⌥⇧G 随时切换)"],
    "Antigravity Remote Control へ切替 (⌥⇧G)": ["Switch to Antigravity Remote Control (⌥⇧G)", "切换到 Antigravity Remote Control (⌥⇧G)"],
    "Antigravity Remote Control へ切替 (⌥⇧G) — ドラッグで上下・左右エッジへ移動": ["Switch to Antigravity Remote Control (⌥⇧G) — drag to snap to any edge", "切换到 Antigravity Remote Control (⌥⇧G) — 拖动可停靠至任意边缘"],
    "Gemini Desktop App を開く": ["Open Gemini Desktop App", "打开 Gemini 桌面端"],
    "設定した URL スキーム (gemini://) で起動": ["Launch with configured URL scheme (gemini://)", "使用配置的 URL 协议 (gemini://) 启动"],
    "すべての自動承認を一時停止": ["Pause all auto-approvals", "暂停全部自动批准"],
    "全タブの Turbo 自動承認を一括で停止 / 再開": ["Pause or resume Turbo auto-approval across all tabs", "一键暂停或恢复所有标签页的 Turbo 自动批准"],
    "Antigravity 連携・1タブ管理・Desktop App・通知音": ["Language, Antigravity, single-tab focus, Desktop App & sounds", "界面语言、Antigravity 联动、单标签管理、桌面端与提示音"],
    "◫ AGY へ": ["◫ To AGY", "◫ 切至 AGY"],

    // Usage meter popover
    "使用量上限": ["Usage limits", "用量上限"],
    "使用量を更新": ["Refresh usage", "刷新用量"],
    "公式使用量を今すぐ取得": ["Fetch official usage now", "立即获取官方用量"],
    "公式 ↗": ["Official ↗", "官方 ↗"],
    "gemini.google.com/usage を開く": ["Open gemini.google.com/usage", "打开 gemini.google.com/usage"],
    "未取得 — 更新を押して公式使用量を同期": ["Not synced — click refresh to fetch official usage", "尚未获取 — 点击刷新以同步官方用量"],
    "未取得 — 更新を押すか gemini.google.com/usage を開くと自動同期": ["Not synced — refresh or open gemini.google.com/usage to sync", "尚未获取 — 点击刷新或打开 gemini.google.com/usage 自动同步"],
    "現在の使用量（5時間枠）": ["Current usage (5-hour window)", "当前用量（5 小时窗口）"],
    "リセット時刻未取得": ["Reset time unavailable", "未获取重置时间"],
    "リセット日時未取得": ["Reset date unavailable", "未获取重置日期"],
    "未取得": ["N/A", "未获取"],
    "1週間の上限": ["Weekly limit", "每周上限"],
    "現時点の理想ペース": ["Target pace right now", "当前理想节奏"],
    "週間残余: -- · 週末予測: --": ["Weekly remaining: -- · Projected: --", "本周剩余: -- · 周末预测: --"],
    "自動承認累計: 本日 0回 / 直近7日 0回": ["Auto-approved: 0 today / 0 last 7d", "累计自动批准: 今日 0 次 / 近 7 天 0 次"],
    "公式使用量ページから同期中…": ["Syncing from official usage page…", "正在从官方用量页面同步…"],
    "クリックして公式使用量を取得・表示": ["Click to fetch & show official usage", "点击获取并显示官方用量"],
    "適正ペース": ["On pace", "节奏正常"],

    // Dashboard
    "cloud-status.json 取込": ["Import cloud-status.json", "导入 cloud-status.json"],
    "閉じる": ["Close", "关闭"],
    "Google Drive の": ["Paste ", "粘贴 Google Drive 中的 "],
    "を貼り付けるとローカルに保存し即座に反映します。": [" to save locally and apply immediately.", " 即可本地保存并立即生效。"],
    "保存して反映": ["Save & apply", "保存并应用"],
    "初期値に戻す": ["Reset to default", "恢复默认值"],
    "cloud-status.json を保存・反映しました": ["Saved & applied cloud-status.json", "已保存并应用 cloud-status.json"],
    "初期スナップショット": ["Default snapshot", "初始快照"],
    "初期スナップショットに戻しました": ["Restored default snapshot", "已恢复为初始快照"],
    "24h スケジュール計器 (JST)": ["24h schedule gauge (JST)", "24 小时计划仪表 (JST)"],
    "15分ごと（chrome.alarms）": ["Every 15m (chrome.alarms)", "每 15 分钟（chrome.alarms）"],
    "5分ごと（chrome.alarms）": ["Every 5m (chrome.alarms)", "每 5 分钟（chrome.alarms）"],
    "1分ごと（chrome.alarms）": ["Every 1m (chrome.alarms)", "每 1 分钟（chrome.alarms）"],
    "CLOUD ノード ↓": ["CLOUD nodes ↓", "CLOUD 节点 ↓"],
    "Cloud ノード一覧へスクロール": ["Scroll to Cloud nodes list", "滚动到 Cloud 节点列表"],
    "SPARK 定時タスク ↗": ["SPARK schedules ↗", "SPARK 定时任务 ↗"],
    "Spark 定時タスクの会話へジャンプ": ["Jump to Spark scheduled task conversation", "跳转到 Spark 定时任务对话"],
    "⚡ Gemini同期": ["⚡ Sync Gemini", "⚡ Gemini 同步"],
    "JSON取込": ["Import JSON", "导入 JSON"],
    "JSON エンドポイント URL（任意）": ["JSON endpoint URL (optional)", "JSON 接口 URL（可选）"],
    "Gemini 自動抽出": ["Gemini auto-extract", "Gemini 自动提取"],
    "定期取得の間隔": ["Auto-refresh interval", "定时刷新间隔"],
    "定期自動取得": ["Auto-refresh", "定时自动获取"],
    "今すぐエンドポイント取得": ["Fetch endpoint now", "立即获取接口数据"],
    "オフ（Gemini自動抽出・手動取込のみ）": ["Off (Gemini auto-extract / manual import only)", "关闭（仅 Gemini 自动提取 / 手动导入）"],
    "設定を保存": ["Save settings", "保存设置"],
    "同期設定を閉じる": ["Close sync settings", "关闭同步设置"],
    "自動更新設定": ["Auto-refresh settings", "自动更新设置"],
    "自動更新設定を保存しました": ["Saved auto-refresh settings", "已保存自动更新设置"],
    "バックグラウンド自動更新設定": ["Background auto-refresh settings", "后台自动更新设置"],
    "最新ステータスを取得しました": ["Fetched latest status", "已获取最新状态"],
    "同期に失敗しました": ["Sync failed", "同步失败"],
    "同期プロンプトをコピーし Gemini を開きました。貼り付けて送信すると自動取込します。": ["Copied sync prompt & opened Gemini. Paste and send to import automatically.", "已复制同步提示词并打开 Gemini，粘贴发送即可自动导入。"],
    "Gemini 入力欄に同期プロンプトを入力しました。Enter で送信すると応答 JSON を自動取込します。": ["Inserted sync prompt into Gemini. Press Enter to send and auto-import JSON.", "已在 Gemini 输入框填入同步提示词，按回车发送即可自动导入 JSON。"],
    "Gemini 応答から最新ステータスを自動取り込みしました": ["Auto-imported latest status from Gemini reply", "已从 Gemini 回复中自动导入最新状态"],
    "スケジュールは未登録です。「⚡ Gemini同期」から最新を取得できます。": ["No schedules registered. Use \"⚡ Sync Gemini\" to fetch the latest.", "暂无已注册计划，点击“⚡ Gemini 同步”获取最新数据。"],
    "次回予定なし": ["No next run", "暂无下次计划"],
    "未同期": ["Not synced", "未同步"],
    "未登録": ["Not registered", "未注册"],

    // Patrol circuit breaker banner
    "⚠️ 通信制限を検知 — 自動巡回を一時停止中": ["⚠️ Rate limit detected — auto-patrol paused", "⚠️ 检测到请求限制 — 自动巡检已暂停"],
    "バックエンド通信エラーを検知したため、負荷抑制のため自動巡回を一時停止しました。": ["Auto-patrol was paused after backend errors to reduce load.", "检测到后端通信错误，为避免负载过高已暂停自动巡检。"],
    "確認タブを開く ↗": ["Open check tab ↗", "打开确认标签页 ↗"],
    "通信確認して再開": ["Verify & resume", "确认连接并恢复"],
    "まだ通信制限が継続しています。確認タブで画面を確認してから再度お試しください。": ["Rate limit is still active. Please verify in the check tab and try again.", "请求限制仍在持续，请在确认标签页检查后重试。"],
    "確認タブを開けませんでした。": ["Could not open check tab.", "无法打开确认标签页。"],
    "確認用の Gemini タブを開きました。画面の状態を確認後、「通信確認して再開」を押してください。": ["Opened a Gemini check tab. After checking it, click \"Verify & resume\".", "已打开用于确认的 Gemini 标签页，检查状态后请点击“确认连接并恢复”。"],
    "通信復旧を確認しました。スロースタート（負荷抑制）で自動巡回を再開します。": ["Connection recovered. Resuming auto-patrol with slow-start backoff.", "已确认连接恢复，将以慢启动方式恢复自动巡检。"],
    "通信確認に失敗しました。": ["Connection check failed.", "连接确认失败。"],
    "制限停止": ["Rate-limited", "限流暂停"],

    // Watch panel / Tasks
    "タスク一覧パネル": ["Task list panel", "任务列表面板"],
    "検索とオブジェクト切替": ["Search & filters", "搜索与筛选"],
    "タスクをフィルタ": ["Filter tasks", "筛选任务"],
    "タスクを検索…": ["Search tasks…", "搜索任务…"],
    "タスクを検索": ["Search tasks", "搜索任务"],
    "検索をクリア": ["Clear search", "清除搜索"],
    "有効なフィルタ条件": ["Active filters", "已启用的筛选条件"],
    "検索演算子ショートカット": ["Search operator shortcuts", "搜索运算符快捷方式"],
    "プロジェクト一覧": ["Projects", "项目列表"],
    "カテゴリ一覧": ["Categories", "分类列表"],
    "カテゴリで絞り込み": ["Filter by category", "按分类筛选"],
    "共通モーダルからカテゴリで上段一覧を絞り込みます": ["Filter the task list by category", "通过分类弹窗筛选上方任务列表"],
    "タグ一覧": ["Tags", "标签列表"],
    "Turbo 監視中のみ表示": ["Show Turbo-watched only", "仅显示 Turbo 监控中"],
    "自動承認が有効なタスクだけに絞り込みます": ["Filter to tasks with auto-approval enabled", "仅筛选已启用自动批准的任务"],
    "アーカイブ済みを表示": ["Show archived", "显示已归档"],
    "アーカイブした会話一覧と通常一覧を切り替え": ["Toggle between archived and active conversations", "在已归档对话与常规列表之间切换"],
    "アーカイブした会話一覧に切り替えます": ["Switch to archived conversations", "切换到已归档对话列表"],
    "アーカイブ表示中（クリックで通常一覧へ）": ["Viewing archive (click for active list)", "正在查看归档（点击返回常规列表）"],
    "アーカイブ済みの会話を表示": ["Show archived conversations", "显示已归档对话"],
    "通常のタスク一覧に戻ります": ["Return to active task list", "返回常规任务列表"],
    "通常のタスク一覧へ戻します": ["Restore to active task list", "恢复到常规任务列表"],
    "通常一覧へ戻る": ["Back to active list", "返回常规列表"],
    "表示・並び替え・同期": ["Display, sort & sync", "显示、排序与同步"],
    "表示・並び替え": ["Display & sort", "显示与排序"],
    "文字サイズ・並び順・グルーピング・同期を開きます": ["Open font size, sorting, grouping & sync options", "打开字号、排序、分组与同步选项"],
    "文字サイズ・折り返し": ["Font size & wrapping", "字号与换行"],
    "A- 小": ["A- Small", "A- 小"],
    "A 標準": ["A Normal", "A 标准"],
    "A+ 大": ["A+ Large", "A+ 大"],
    "↵ 2行表示": ["↵ 2-line", "↵ 双行显示"],
    "クイック設定": ["Quick actions", "快捷设置"],
    "🎯 上段自動絞込": ["🎯 Auto-filter", "🎯 自动筛选"],
    "↻ 今すぐ同期": ["↻ Sync now", "↻ 立即同步"],
    "＋ URL追加": ["＋ Add URL", "＋ 添加 URL"],
    "≡ コンパクト": ["≡ Compact", "≡ 紧凑"],
    "表示名（省略可）": ["Display name (optional)", "显示名称（可选）"],
    "追加": ["Add", "添加"],
    "一括適用": ["Apply all", "批量应用"],
    "グルーピング": ["Grouping", "分组方式"],
    "並び替え": ["Sorting", "排序方式"],
    "分類: なし": ["Group: None", "分组: 无"],
    "分類: 自動カテゴリ": ["Group: Category", "分组: 自动分类"],
    "分類: リポジトリ別": ["Group: Repository", "分组: 按仓库"],
    "分類: 接続端末別": ["Group: Local Device", "分组: 按本地设备"],
    "分類: Drive / 接続先別": ["Group: Drive / Host", "分组: 按 Drive / 连接地址"],
    "分類: モード別": ["Group: Mode", "分组: 按模式"],
    "分類: タグ別": ["Group: Tag", "分组: 按标签"],
    "分類: 状態別": ["Group: Status", "分组: 按状态"],
    "並び: 本家サイドバー順": ["Sort: Official Sidebar", "排序: 官方侧边栏顺序"],
    "並び: 最新順": ["Sort: Recent", "排序: 最新"],
    "並び: 回数順": ["Sort: Approvals", "排序: 批准次数"],
    "並び: 名前順": ["Sort: Name", "排序: 名称"],
    "本家順": ["Sidebar order", "官方顺序"],
    "最新順": ["Recent", "最新"],
    "回数順": ["Approvals", "次数"],
    "名前順": ["Name", "名称"],
    "自動カテゴリ": ["Category", "自动分类"],
    "リポジトリ別": ["Repository", "按仓库"],
    "接続端末別": ["Local device", "按本地设备"],
    "Drive / 接続先": ["Drive / Host", "Drive / 连接地址"],
    "モード別": ["Mode", "按模式"],
    "タグ別": ["Tag", "按标签"],
    "状態別": ["Status", "按状态"],
    "標準検索": ["Basic search", "标准搜索"],
    "未分類": ["Uncategorized", "未分类"],
    "📁 未分類": ["📁 Uncategorized", "📁 未分类"],
    "その他": ["Other", "其他"],
    "その他 · Other": ["Other", "其他 · Other"],
    "開発": ["Dev", "开发"],
    "開発 · Dev": ["Dev", "开发 · Dev"],
    "運用": ["Ops", "运维"],
    "運用・自動化 · Ops": ["Ops & Automation", "运维与自动化 · Ops"],
    "調査": ["Research", "调研"],
    "リサーチ · Research": ["Research", "调研 · Research"],
    "自動": ["Auto", "自动"],
    "すべて": ["All", "全部"],
    "すべてのカテゴリ": ["All categories", "全部分类"],
    "すべてのタグ": ["All tags", "全部标签"],
    "すべてのタスク": ["All tasks", "全部任务"],
    "すべてのタスク（本家順）": ["All tasks (sidebar order)", "全部任务（官方顺序）"],
    "すべての会話": ["All conversations", "全部对话"],
    "表示できる会話はありません": ["No conversations to display", "暂无可显示的对话"],
    "開いている Gemini タスクはありません。": ["No open Gemini tasks.", "当前没有打开的 Gemini 任务。"],
    "開いている Gemini タブがありません。": ["No open Gemini tabs.", "当前没有打开的 Gemini 标签页。"],
    "アーカイブ済みの会話はありません（タスク行の右端アイコンまたは下段パネルから整理できます）": ["No archived conversations (use the row archive icon or bottom panel).", "暂无已归档对话（可通过任务行右侧图标或下方详情面板整理）。"],
    "無題のタスク": ["Untitled task", "无标题任务"],
    "タスク未選択": ["No task selected", "未选择任务"],
    "タスクを選択してください": ["Select a task", "请选择一个任务"],
    "タスク一覧を取得できませんでした。": ["Could not load task list.", "无法获取任务列表。"],
    "Turbo 絞り込みを解除": ["Clear Turbo filter", "取消 Turbo 筛选"],
    "Turbo 自動承認を有効化": ["Enable Turbo auto-approval", "启用 Turbo 自动批准"],
    "Turbo 自動承認を解除": ["Disable Turbo auto-approval", "关闭 Turbo 自动批准"],
    "Turbo モードで監視対象に追加しました。": ["Added to watch list in Turbo mode.", "已以 Turbo 模式添加到监控列表。"],
    "Turbo切替に失敗しました。": ["Failed to toggle Turbo.", "切换 Turbo 失败。"],
    "⚡ Turbo のみ": ["⚡ Turbo only", "⚡ 仅 Turbo"],
    "⚡ Turbo 監視中": ["⚡ Turbo watching", "⚡ Turbo 监控中"],
    "⚡ 停止中": ["⚡ Paused", "⚡ 已暂停"],
    "✓ 絞込中 ×": ["✓ Filtered ×", "✓ 筛选中 ×"],
    "● 実行中": ["● Running", "● 运行中"],
    "● 未読": ["● Unread", "● 未读"],
    "● 未読更新": ["● Unread update", "● 未读更新"],
    "未読": ["Unread", "未读"],
    "実行中": ["Running", "运行中"],
    "回答生成中": ["Generating reply", "正在生成回复"],
    "監視中": ["Watching", "监控中"],
    "監視停止中": ["Watch paused", "监控已暂停"],
    "手動確認": ["Manual review", "手动确认"],
    "タブ起動中": ["Opening tab", "正在打开标签页"],
    "巡回タブを起動": ["Start patrol tab", "启动巡检标签页"],
    "巡回ワーカータブを起動": ["Start patrol worker tab", "启动巡检工作标签页"],
    "巡回ワーカー稼働中 (裏1タブ)": ["Patrol worker active (1 bg tab)", "巡检工作进程运行中（后台 1 标签）"],
    "シグナル待機中 (裏0タブ)": ["Waiting for signals (0 bg tabs)", "等待信号中（后台 0 标签）"],
    "休眠中 (🚩で自動復帰)": ["Hibernated (wakes on 🚩)", "休眠中（检测到 🚩 自动唤醒）"],
    "従来方式 · 1タスク1タブ常駐": ["Legacy · 1 tab per task", "传统模式 · 每任务常驻 1 标签"],
    "監視タブへ移動": ["Go to watched tab", "切换到监控标签页"],
    "裏で開く": ["Open in bg", "后台打开"],
    "未オープンの監視中タスクを裏で開く": ["Open closed watched tasks in background", "在后台打开未打开的监控任务"],
    "タブ外の監視中タスクあり": ["Closed watched tasks available", "有未打开的监控任务"],
    "▲ 折りたたむ": ["▲ Collapse", "▲ 收起"],
    "▼ 展開": ["▼ Expand", "▼ 展开"],
    "🚩 確認待ち": ["🚩 Needs review", "🚩 待确认"],
    "🚩 要確認・承認待ち": ["🚩 Review / Pending", "🚩 待确认 / 待审批"],
    "承認待ち": ["Pending", "待审批"],
    "承認待ちなし": ["No pending approvals", "无待审批项"],
    "承認待ち（複数）": ["Multiple pending", "多项待审批"],
    "承認待ち / BLOCKED ↗": ["Pending / BLOCKED ↗", "待审批 / BLOCKED ↗"],
    "監視中 / TURBO ↗": ["Watching / TURBO ↗", "监控中 / TURBO ↗"],
    "要確認・承認待ちタスクへジャンプ": ["Jump to task awaiting review", "跳转到待确认 / 待审批任务"],
    "承認カード待機中": ["Waiting for approval card", "等待审批卡片"],
    "自動承認処理中": ["Auto-approving", "正在自动批准"],
    "自動承認 (Turbo)": ["Auto-approve (Turbo)", "自动批准 (Turbo)"],
    "自動承認 (Turbo) 切替": ["Toggle auto-approve (Turbo)", "切换自动批准 (Turbo)"],
    "このタスクの自動承認 ON / OFF を切り替え": ["Toggle auto-approval for this task", "切换此任务的自动批准开关"],
    "自動承認 (Turbo): ON": ["Auto-approve (Turbo): ON", "自动批准 (Turbo): 开启"],
    "自動承認 (Turbo): OFF": ["Auto-approve (Turbo): OFF", "自动批准 (Turbo): 关闭"],
    "自動承認: 一時停止中": ["Auto-approve: Paused", "自动批准: 已暂停"],
    "クリックでこのタスクの自動承認 ON / OFF を切り替え": ["Click to toggle auto-approval for this task", "点击切换此任务的自动批准开关"],
    "クリックすると全タブの Turbo 自動承認を再開します": ["Click to resume Turbo auto-approval on all tabs", "点击恢复全部标签页的 Turbo 自动批准"],
    "一時停止中（クリックで再開）": ["Paused (click to resume)", "已暂停（点击恢复）"],
    "タブで承認待ち検知中": ["Pending approval detected in tab", "标签页中检测到待审批"],
    "クラウドのみ（未接続）": ["Cloud only (disconnected)", "仅云端（未连接）"],
    "☁️ クラウドのみ（未接続）": ["☁️ Cloud only (disconnected)", "☁️ 仅云端（未连接）"],
    "たった今": ["Just now", "刚刚"],
    "件": ["items", "项"],
    "済 ✓": ["Done ✓", "已完成 ✓"],
    "有効": ["Enabled", "已启用"],
    "基本": ["Basic", "基础"],
    "本文": ["Body", "正文"],
    "本文 Markdown": ["Markdown", "正文 Markdown"],
    "画像": ["Image", "图片"],
    "元に戻す": ["Undo", "撤销"],
    "元に戻せませんでした。": ["Could not undo.", "无法撤销。"],

    // Dock / Details panel
    "選択中タスク詳細パネル": ["Selected task details", "当前任务详情面板"],
    "タスク詳細タブ": ["Task detail tabs", "任务详情标签"],
    "関連": ["Related", "相关"],
    "関連・属性": ["Details & tags", "相关与属性"],
    "リンク": ["Links", "链接"],
    "使用状況": ["Usage", "使用情况"],
    "📌 ピン": ["📌 Pin", "📌 置顶"],
    "📌 ピン中": ["📌 Pinned", "📌 已置顶"],
    "📌 ピン留め": ["📌 Pin", "📌 置顶"],
    "📌 ピン留め中": ["📌 Pinned", "📌 已置顶"],
    "ピン留め": ["Pin", "置顶"],
    "ピン留め切替": ["Toggle pin", "切换置顶"],
    "ピン留めを解除": ["Unpin", "取消置顶"],
    "ピン留め操作に失敗しました。": ["Failed to update pin state.", "置顶操作失败。"],
    "1クリックでピン留めを切り替えます": ["Click to toggle pin", "单击切换置顶"],
    "クリックでピン留め": ["Click to pin", "点击置顶"],
    "クリックでピン留めを解除": ["Click to unpin", "点击取消置顶"],
    "公式サイドバーと連動してピン留めを切り替え": ["Toggle pin synced with official sidebar", "与官方侧边栏同步切换置顶"],
    "本家サイドバーに固定しました。": ["Pinned in official sidebar.", "已在官方侧边栏中置顶。"],
    "本家サイドバーに固定中…": ["Pinning in official sidebar…", "正在官方侧边栏中置顶…"],
    "本家サイドバーの固定を解除しました。": ["Unpinned from official sidebar.", "已取消官方侧边栏置顶。"],
    "本家サイドバーの固定を解除中…": ["Unpinning from official sidebar…", "正在取消官方侧边栏置顶…"],
    "拡張機能側でピン留めしました（本家サイドバー外）。": ["Pinned locally (not in official sidebar).", "已在扩展内本地置顶（不在官方侧边栏中）。"],
    "拡張機能側のピン留めを解除しました（本家サイドバー外）。": ["Unpinned locally (not in official sidebar).", "已取消扩展内本地置顶（不在官方侧边栏中）。"],
    "会話をアーカイブ": ["Archive conversation", "归档对话"],
    "通常一覧から隠してアーカイブへ移動": ["Hide from active list and move to archive", "从常规列表中隐藏并移至归档"],
    "アーカイブ": ["Archive", "归档"],
    "アーカイブに移動": ["Move to archive", "移至归档"],
    "アーカイブ済み": ["Archived", "已归档"],
    "アーカイブ解除": ["Unarchive", "取消归档"],
    "アーカイブを解除": ["Unarchive", "取消归档"],
    "アーカイブ操作に失敗しました。": ["Failed to update archive state.", "归档操作失败。"],
    "一覧から除外": ["Remove from list", "从列表中移除"],
    "拡張の一覧から除外": ["Remove from extension list", "从扩展列表中移除"],
    "拡張サイドバーからこの項目を消去します": ["Remove this entry from the extension sidebar", "从扩展侧边栏中删除此条目"],
    "削除済みの会話の残骸などをサイドバー一覧から消去します": ["Clear leftover entries of deleted conversations from the list", "清除已删除对话残留的侧边栏条目"],
    "一覧からの除外に失敗しました。": ["Failed to remove from list.", "从列表移除失败。"],
    "↑ 上段を絞る": ["↑ Filter list", "↑ 筛选上方列表"],
    "プロジェクト未設定": ["No project assigned", "未设置项目"],
    "＋ 新規プロジェクトを作成…": ["＋ Create new project…", "＋ 创建新项目…"],
    "作成": ["Create", "创建"],
    "新規プロジェクト名…": ["New project name…", "新项目名称…"],
    "プロジェクト選択": ["Select project", "选择项目"],
    "プロジェクトを選択": ["Choose a project", "选择项目"],
    "プロジェクト": ["Project", "项目"],
    "＋ プロジェクト": ["＋ Project", "＋ 项目"],
    "＋ 新規": ["＋ New", "＋ 新建"],
    "プロジェクト詳細設定で新規作成": ["Create project with color & rules", "打开弹窗创建项目（可设颜色与规则）"],
    "色・自動ルールを指定して作成": ["Specify color & auto-rules", "指定颜色与自动分类规则"],
    "プロジェクト作成モーダルを開きます": ["Opens the project creation modal", "打开项目创建弹窗"],
    "プロジェクトを編集": ["Edit project", "编辑项目"],
    "プロジェクトを削除しました。": ["Project deleted.", "已删除项目。"],
    "プロジェクトの作成に失敗しました。": ["Failed to create project.", "创建项目失败。"],
    "プロジェクトを選択すると上段を絞り込めます": ["Select a project to filter tasks", "选择项目以筛选上方任务"],
    "プロジェクト絞り込みを解除": ["Clear project filter", "取消项目筛选"],
    "先にプロジェクトを選択してください。": ["Please select a project first.", "请先选择一个项目。"],
    "このプロジェクトで上段を絞り込み": ["Filter tasks by this project", "按此项目筛选上方列表"],
    "選択中タスクのプロジェクトで上段一覧を絞り込み・解除します": ["Toggle filter for the selected task's project", "按当前任务所属项目筛选/取消筛选上方列表"],
    "このプロジェクトに属する他のタスクはまだありません。": ["No other tasks in this project yet.", "此项目下暂无其他任务。"],
    "上のドロップダウンからプロジェクトを割り当てると、同じプロジェクトのタスクがこのカード内に直結して並びます。": ["Assign a project above to show sibling tasks right here.", "在上方下拉菜单中分配项目后，同一项目的其他任务会直接显示在这里。"],
    "同Proj": ["Same proj", "同项目"],
    "同じプロジェクト": ["Same project", "同一项目"],
    "同じプロジェクトや共通タグの関連タスクはまだありません": ["No related tasks by project or shared tags yet.", "暂无同项目或共享标签的相关任务"],
    "カテゴリ": ["Category", "分类"],
    "カテゴリ選択": ["Select category", "选择分类"],
    "カテゴリを選択": ["Choose a category", "选择分类"],
    "カテゴリを変更": ["Change category", "更改分类"],
    "共通モーダルからカテゴリを設定・追加します": ["Set or add a category via modal", "通过弹窗设置或添加分类"],
    "カテゴリ名（例: デザイン）": ["Category name (e.g. Design)", "分类名称（如：设计）"],
    "カスタムカテゴリを追加…": ["Add custom category…", "添加自定义分类…"],
    "新規カテゴリを追加": ["Add new category", "添加新分类"],
    "カスタムカテゴリを追加してこのタスクへ割り当てます": ["Add a custom category and assign it to this task", "添加自定义分类并分配给此任务"],
    "このカテゴリで上段を絞り込み": ["Filter tasks by this category", "按此分类筛选上方列表"],
    "選択中タスクのカテゴリで上段一覧を絞り込み・解除します": ["Toggle filter for the selected task's category", "按当前任务分类筛选/取消筛选上方列表"],
    "上段タスク一覧をカテゴリで絞り込み": ["Filter task list by category", "按分类筛选上方任务列表"],
    "現在のタスクに設定するカテゴリを選択": ["Select a category for the current task", "为当前任务选择分类"],
    "カテゴリ絞り込みを解除": ["Clear category filter", "取消分类筛选"],
    "カテゴリの変更に失敗しました。": ["Failed to change category.", "更改分类失败。"],
    "カテゴリの追加に失敗しました。": ["Failed to add category.", "添加分类失败。"],
    "タグ": ["Tags", "标签"],
    "＋ タグ": ["＋ Tag", "＋ 标签"],
    "タグなし": ["No tags", "无标签"],
    "タグを選択": ["Choose a tag", "选择标签"],
    "タグを絞り込み…": ["Filter tags…", "筛选标签…"],
    "タグ名 Enter": ["Tag name + Enter", "标签名 回车添加"],
    "タグ名（例: hermes）": ["Tag name (e.g. hermes)", "标签名（如：hermes）"],
    "タグ追加…": ["Add tag…", "添加标签…"],
    "タグ（クリックで削除 / 追加）": ["Tags (click to remove / add)", "标签（点击删除 / 添加）"],
    "新規タグを追加": ["Add new tag", "添加新标签"],
    "このタスクに新しいタグを追加します": ["Add a new tag to this task", "为此任务添加新标签"],
    "選択中のタグで上段を絞り込み": ["Filter tasks by selected tag", "按所选标签筛选上方列表"],
    "タグで上段を絞り込み": ["Filter tasks by tag", "按标签筛选上方列表"],
    "選択中のタグレンズで上段一覧を絞り込み・解除します": ["Toggle filter for the active tag lens", "按当前选中的标签筛选/取消筛选上方列表"],
    "タグを追加すると上段を絞り込めます": ["Add tags to filter the task list", "添加标签后可用于筛选上方列表"],
    "タグ絞り込みを解除": ["Clear tag filter", "取消标签筛选"],
    "タグ絞り込みの更新に失敗しました。": ["Failed to update tag filter.", "更新标签筛选失败。"],
    "一致するタグがありません": ["No matching tags", "没有匹配的标签"],
    "このタスクにはタグがありません。": ["No tags on this task.", "此任务暂无标签。"],
    "手動タグはまだありません": ["No custom tags yet", "暂无手动标签"],
    "クリックでタグを削除": ["Click to remove tag", "点击删除标签"],
    "「＋ タグ」からタグを追加すると、同じタグを持つ関連タスクがここに色連動で表示されます。": ["Add tags via \"＋ Tag\" to see color-linked related tasks here.", "通过“＋ 标签”添加标签后，具有相同标签的相关任务将在此联动显示。"],
    "共通タグで関連": ["Shared tag", "共享标签关联"],
    "共通タグによる関連": ["Related by shared tags", "按共享标签关联"],
    "同じリポジトリを参照": ["Same repository", "引用同一仓库"],
    "同一リポジトリ": ["Same repo", "同一仓库"],
    "同一リポジトリによる関連": ["Related by same repository", "按同一仓库关联"],
    "設定中のタグと一致する他のタスクはまだありません。": ["No other tasks share these tags yet.", "暂无匹配当前标签的其他任务。"],
    "会話サマリー・整理": ["Summary & cleanup", "对话摘要与整理"],
    "会話サマリー": ["Conversation summary", "对话摘要"],
    "サマリー ▸": ["Summary ▸", "摘要 ▸"],
    "サマリー ▾": ["Summary ▾", "摘要 ▾"],
    "関連リンク": ["Related links", "相关链接"],
    "接続先リンク（自動検出）": ["Detected links", "检测到的链接"],
    "接続先未検出": ["No links detected", "未检测到链接"],
    "リポジトリ未検出": ["No repo detected", "未检测到仓库"],
    "検出された接続先リンクを表示": ["Show detected links", "显示检测到的链接"],
    "会話内の GitHub / Drive / SSH を自動検出します": ["Auto-detects GitHub / Drive / SSH links in chats", "自动检测对话中的 GitHub / Drive / SSH 链接"],
    "リソース": ["Resources", "资源"],
    "属性でプロジェクト・タグを設定": ["Set project & tags", "设置项目与标签"],
    "タスク分類とタグ編集": ["Edit task classification & tags", "编辑任务分类与标签"],
    "タスクの詳細と属性": ["Task details & attributes", "任务详情与属性"],
    "収集済みチャット詳細（SQLite インデックス）": ["Indexed chat details (SQLite)", "已索引对话详情（SQLite）"],
    "稼働中 · 本日 0回": ["Active · 0 today", "运行中 · 今日 0 次"],
    "Gemini の「使用状況」を開く ↗": ["Open Gemini Usage ↗", "打开 Gemini 使用情况 ↗"],
    "今すぐ確認": ["Check now", "立即检查"],
    "直近 1 時間": ["Last 1h", "最近 1 小时"],
    "本日の承認": ["Today", "今日批准"],
    "稼働ペース": ["Pace", "运行节奏"],
    "本日の会話別内訳": ["Today's breakdown", "今日各对话统计"],
    "Gemini タブで「使用状況」を開きました。": ["Opened Usage in the Gemini tab.", "已在 Gemini 标签页中打开“使用情况”。"],
    "Gemini タブを前面に表示しました（上限バナー表示時に使用状況を開けます）。": ["Focused the Gemini tab (Usage opens when quota banner is shown).", "已切换到 Gemini 标签页（出现上限横幅时可打开使用情况）。"],
    "リセット待機中": ["Waiting for reset", "等待重置"],
    "リセット時刻を過ぎました · 解除を確認中…": ["Past reset time · checking quota…", "已过重置时间 · 正在检查额度…"],
    "リセット時刻到達 · 再開確認中…": ["Reset reached · checking resume…", "已到达重置时间 · 正在确认恢复…"],
    "上限解除を待機中": ["Waiting for quota reset", "等待额度恢复"],

    // Project modal
    "新規プロジェクト": ["New project", "新建项目"],
    "プロジェクト名": ["Project name", "项目名称"],
    "例: Gemini Permissions": ["e.g. Gemini Permissions", "例如：Gemini Permissions"],
    "カラー": ["Color", "颜色"],
    "プロジェクトカラー": ["Project color", "项目颜色"],
    "自動分類ルール（カンマ区切り・リポジトリ名やキーワード）": ["Auto-match rules (comma-separated repos or keywords)", "自动分类规则（逗号分隔，填仓库名或关键词）"],
    "例: gemini-permissions, gravity, sidepanel": ["e.g. gemini-permissions, gravity, sidepanel", "例如：gemini-permissions, gravity, sidepanel"],
    "既定の自動承認モード（所属タスクへ自動適用）": ["Default approval mode (auto-applied to tasks)", "默认自动批准模式（自动应用于所属任务）"],
    "自動設定なし（個別設定を維持）": ["None (keep per-task settings)", "不自动设置（保留单任务设置）"],
    "⚡ Turbo（自動承認を既定で ON）": ["⚡ Turbo (auto-approve ON by default)", "⚡ Turbo（默认开启自动批准）"],
    "Review（手動確認を既定にする）": ["Review (manual confirmation by default)", "Review（默认手动确认）"],
    "削除": ["Delete", "删除"],
    "キャンセル": ["Cancel", "取消"],
    "保存": ["Save", "保存"],
    "割当解除": ["Unassign", "取消分配"],

    // History tab
    "履歴を検索…": ["Search history…", "搜索历史记录…"],
    "詳細フィルタ": ["Advanced filters", "高级筛选"],
    "消去": ["Clear", "清空"],
    "時系列": ["Timeline", "按时间"],
    "会話ごと": ["By conversation", "按对话"],
    "結果ごと": ["By outcome", "按结果"],
    "会話で絞り込み": ["Filter by conversation", "按对话筛选"],
    "この会話で絞り込み": ["Filter by this conversation", "筛选此对话"],
    "結果で絞り込み": ["Filter by outcome", "按结果筛选"],
    "承認": ["Approved", "已批准"],
    "再確認": ["Retry", "待重试"],
    "保留": ["Held", "已挂起"],
    "状態変化未確認": ["Unconfirmed", "状态变化未确认"],
    "クリック受付確認": ["Click accepted", "点击已确认"],
    "条件に一致する承認履歴はありません。": ["No approval logs match the current filter.", "没有符合条件的批准历史记录。"],
    "コマンド承認": ["Command approval", "命令批准"],
    "コマンド": ["Command", "命令"],
    "クリックでコマンド全文を展開": ["Click to expand full command", "点击展开完整命令"],
    "クリックで全文を展開": ["Click to expand full text", "点击展开全文"],
    "クリックで会話へ移動": ["Click to open conversation", "点击跳转到对话"],
    "クリックでコピー": ["Click to copy", "点击复制"],
    "開始日時 ↑": ["Started ↑", "开始时间 ↑"],
    "開始日時 ↓": ["Started ↓", "开始时间 ↓"],
    "質問:": ["Prompt:", "提问:"],
    "応答:": ["Reply:", "回复:"],
    "最新の許可操作": ["Latest approval", "最近一次批准操作"],

    // Smooth loop card (Settings)
    "自己改善ループ（遷移モニタ）": ["Self-improvement loop (nav monitor)", "自我改进循环（切换监控）"],
    "計測待機": ["Idle", "等待采集"],
    "SPA成功率": ["SPA rate", "SPA 成功率"],
    "切替中央値": ["Median switch", "切换中位数"],
    "リロード": ["Reloads", "重载次数"],
    "0回": ["0", "0 次"],
    "タスクを切り替えると遷移経路・ミリ秒・DOM構造を自動計測します": ["Switching tasks records route, latency (ms), and DOM structure.", "切换任务时自动记录跳转路径、耗时与 DOM 结构。"],
    "ループ動作": ["Loop mode", "循环模式"],
    "自己改善ループの動作モード": ["Self-improvement loop mode", "自我改进循环模式"],
    "観測のみ": ["Observe only", "仅观测"],
    "半自動・下書き": ["Draft only", "半自动·草稿"],
    "自律ループ": ["Autonomous", "自治循环"],
    "自律ループ詳細制御": ["Autonomous loop controls", "自治循环详细控制"],
    "改善先 Gemini タスク": ["Target Gemini task", "改进目标 Gemini 任务"],
    "未設定 — 改善用タスクを開いて「現在を設定」を押してください": ["Not set — open a target task and click \"Use current\"", "未设置 — 打开目标任务后点击“设为当前”"],
    "https://gemini.google.com/app/... または ID": ["https://gemini.google.com/app/... or ID", "https://gemini.google.com/app/... 或 ID"],
    "現在を設定": ["Use current", "设为当前"],
    "現在開いている Gemini タスクを改善先に設定": ["Use the active Gemini task as target", "将当前打开的 Gemini 任务设为目标"],
    "使用モデル": ["Model", "使用模型"],
    "自律ループで使用する Gemini モデル": ["Gemini model for autonomous loop", "自治循环使用的 Gemini 模型"],
    "現在のモデルを維持": ["Keep current model", "保持当前模型"],
    "Pro（コード修正推奨）": ["Pro (recommended for code)", "Pro（推荐代码修改）"],
    "Thinking（深い推論）": ["Thinking (deep reasoning)", "Thinking（深度推理）"],
    "Fast / Flash（高速）": ["Fast / Flash (fast)", "Fast / Flash（高速）"],
    "定期チェック間隔": ["Check interval", "定时检查间隔"],
    "自律ループの定期チェック間隔": ["Autonomous check interval", "自治循环定时检查间隔"],
    "イベント駆動のみ": ["Event-driven only", "仅事件驱动"],
    "15分ごと": ["Every 15m", "每 15 分钟"],
    "30分ごと": ["Every 30m", "每 30 分钟"],
    "1時間ごと": ["Every 1h", "每 1 小时"],
    "2時間ごと": ["Every 2h", "每 2 小时"],
    "収束目標 (P50)": ["Target P50", "收敛目标 (P50)"],
    "収束停止の目標 P50 レイテンシ": ["Target P50 latency to stop loop", "收敛停止目标 P50 延迟"],
    "120ms以下（公式級）": ["≤ 120ms (native-like)", "≤ 120ms（原生级）"],
    "250ms以下（高速）": ["≤ 250ms (fast)", "≤ 250ms（高速）"],
    "500ms以下（実用）": ["≤ 500ms (practical)", "≤ 500ms（实用）"],
    "1日の自律上限": ["Daily cap", "每日自治上限"],
    "1日の自律送信上限": ["Daily autonomous send limit", "每日自动发送上限"],
    "最大 3回/日": ["Max 3/day", "最多 3 次/天"],
    "最大 6回/日": ["Max 6/day", "最多 6 次/天"],
    "最大 12回/日": ["Max 12/day", "最多 12 次/天"],
    "クールダウン": ["Cooldown", "冷却时间"],
    "自律送信のクールダウン間隔": ["Cooldown between autonomous sends", "自动发送冷却间隔"],
    "5分": ["5m", "5 分钟"],
    "15分": ["15m", "15 分钟"],
    "30分": ["30m", "30 分钟"],
    "60分": ["60m", "60 分钟"],
    "自動送信": ["Auto-send", "自动发送"],
    "自動送信 ON": ["Auto-send ON", "自动发送开启"],
    "自動送信 OFF": ["Auto-send OFF", "自动发送关闭"],
    "自律ループ時にプロンプト投入後そのまま自動送信まで実行します": ["Automatically send prompt after drafting in autonomous mode", "自治模式下填入提示词后直接自动发送"],
    "更新後自動再開": ["Resume after update", "更新后自动恢复"],
    "新ビルドの自動リロード後に自律ループを自動で再起動します": ["Restart autonomous loop after auto-reloading a new build", "新构建自动重载后自动重启自治循环"],
    "本日 0/6回 · 更新後自動再開 ON": ["Today 0/6 · Resume after update ON", "今日 0/6 次 · 更新后自动恢复开启"],
    "🔧 入力欄へ流し込む": ["🔧 Draft in input", "🔧 填入输入框"],
    "改善先タスクを開き、入力欄に診断レポートを下書き投入します": ["Open target task and insert diagnostic report as draft", "打开目标任务并将诊断报告作为草稿填入输入框"],
    "⚡ 即送信": ["⚡ Send now", "⚡ 立即发送"],
    "改善先タスクの入力欄へ投入してそのまま送信します": ["Insert report into target task and send immediately", "填入诊断报告并立即发送"],
    "コピー": ["Copy", "复制"],
    "クリア": ["Clear", "清除"],
    "· 予約済み": ["· Scheduled", "· 已预约"],
    "· 劣化検知時に自動送信": ["· Auto-send on regression", "· 退化时自动发送"],
    "· 状態確認中": ["· Checking", "· 检查状态中"],
    "· 自動再開オフ": ["· Auto-resume off", "· 自动恢复已关闭"],
    "· 自律送信対象": ["· Auto-send target", "· 自动发送目标"],
    "改善先タスクの設定を解除しました。": ["Cleared target task.", "已清除改进目标任务。"],
    "使用モデルを「現在のモデルを維持」に設定しました。": ["Set model to \"Keep current model\".", "已将模型设为“保持当前模型”。"],
    "定期チェックをイベント駆動のみに設定しました。": ["Set check interval to event-driven only.", "已将定时检查设为仅事件驱动。"],
    "自律ループの自動送信を ON にしました。": ["Enabled auto-send for autonomous loop.", "已开启自治循环自动发送。"],
    "自律ループの自動送信を OFF（下書き投入のみ）にしました。": ["Disabled auto-send (draft only).", "已关闭自动发送（仅填入草稿）。"],
    "新ビルド自動リロード後の自動再開を ON にしました。": ["Enabled resume after build auto-reload.", "已开启新构建自动重载后自动恢复。"],
    "新ビルド自動リロード後の自動再開を OFF にしました。": ["Disabled resume after build auto-reload.", "已关闭新构建自动重载后自动恢复。"],
    "自律ループ設定の更新に失敗しました。": ["Failed to update autonomous loop settings.", "更新自治循环设置失败。"],
    "レポートがまだ準備できていません。": ["Report is not ready yet.", "诊断报告尚未就绪。"],
    "レポートの流し込みに失敗しました。": ["Failed to insert report.", "填入报告失败。"],
    "診断レポート [GG-SMOOTH-REPORT v1] をクリップボードにコピーしました。": ["Copied diagnostic report [GG-SMOOTH-REPORT v1].", "已将诊断报告 [GG-SMOOTH-REPORT v1] 复制到剪贴板。"],
    "診断レポートを改善先タスクへ送信しました。": ["Sent diagnostic report to target task.", "已将诊断报告发送至目标任务。"],
    "診断レポートを改善先タスクの入力欄へ流し込みました。確認して送信してください。": ["Drafted diagnostic report in target task. Review and send.", "已将诊断报告填入目标任务输入框，请确认后发送。"],
    "診断レポートを入力欄へ流し込みました（送信ボタンが非活性のため手動で送信してください）。": ["Drafted report (send button disabled; please send manually).", "已填入诊断报告（发送按钮不可用，请手动发送）。"],
    "診断レポートを入力欄へ流し込みましたが、送信完了を確認できなかったため未確定として保留しました。": ["Drafted report, but send confirmation failed; kept unconfirmed.", "已填入诊断报告，但未确认发送成功，已保持未确认状态。"],
    "改善先タスクが処理中のため自動送信は控え、入力欄へ下書きとして流し込みました。": ["Target task is busy; inserted report as draft instead.", "目标任务正在处理中，已改为填入草稿。"],
    "遷移テレメトリと自動送信ラッチをリセットしました。": ["Reset navigation telemetry and auto-send latch.", "已重置切换遥测数据与自动发送锁。"],
    "リセットに失敗しました。": ["Reset failed.", "重置失败。"],

    // Antigravity card (Settings)
    "Antigravity 連携": ["Antigravity integration", "Antigravity 联动"],
    "Antigravity Remote Control 連携": ["Antigravity Remote Control integration", "Antigravity Remote Control 联动"],
    "確認中": ["Checking", "检查中"],
    "連携中": ["Connected", "已连接"],
    "Antigravity の表示方法": ["Open Antigravity in", "Antigravity 打开方式"],
    "サイドパネルで開く": ["Open in side panel", "在侧边栏中打开"],
    "このサイドパネルを公式 AGY に切替 (⌥⇧G)": ["Switch this side panel to official AGY (⌥⇧G)", "将此侧边栏切换至官方 AGY (⌥⇧G)"],
    "分割表示で開く": ["Open in split view", "分屏打开"],
    "現在のタブと左右分割で公式画面を表示": ["Show side-by-side with the current tab", "与当前标签页左右分屏显示"],
    "別タブで開く": ["Open in new tab", "在新标签页打开"],
    "通常のブラウザタブで公式画面を開く": ["Open official view in a browser tab", "在普通浏览器标签页中打开"],
    "別ウィンドウで開く": ["Open in popup window", "在独立窗口打开"],
    "横並びの専用ポップアップウィンドウで開く": ["Open in a dedicated side-by-side window", "在并排的专用弹窗窗口中打开"],
    "接続先を選び直す": ["Choose remote target again", "重新选择连接目标"],
    "公式ホームから端末・会話を再選択": ["Re-select device or conversation from home", "从官方主页重新选择设备或对话"],
    "接続先リンク（任意）": ["Remote target URL (optional)", "连接目标链接（可选）"],
    "保存を解除": ["Clear saved URL", "清除已保存链接"],
    "解除": ["Clear", "解除"],
    "接続先リンクを保存しました。": ["Saved remote URL.", "已保存连接目标链接。"],
    "接続先リンクを解除しました。": ["Cleared remote URL.", "已清除连接目标链接。"],
    "保存した接続先を解除しました。": ["Cleared saved remote target.", "已清除已保存的连接目标。"],
    "アイコン起動": ["Icon click", "图标点击"],
    "アイコン左クリック時の既定画面": ["Default surface on toolbar icon click", "左键点击扩展图标时的默认页面"],
    "前回の画面": ["Last used", "上次页面"],
    "公式パネル連携（Add Context・タブ固定）": ["Official panel integration (Add Context & pin)", "官方面板联动（Add Context 与标签固定）"],
    "tabs 権限と Antigravity 2オリジンへの連携を有効化": ["Enable tabs permission & 2 Antigravity origins", "启用 tabs 权限与 2 个 Antigravity 域名联动"],
    "公式パネル連携 ON/OFF": ["Toggle official panel integration", "切换官方面板联动"],
    "公式パネル連携が有効になりました。": ["Official panel integration enabled.", "官方面板联动已启用。"],
    "公式パネル連携をオフにしました。": ["Official panel integration disabled.", "官方面板联动已关闭。"],
    "全サイト読み取り一括許可": ["Allow reading all sites", "允许读取所有网站"],
    "Add Context 添付時のサイトごとの確認を省略": ["Skip per-site prompts when attaching context", "使用 Add Context 附加资料时跳过逐站确认"],
    "全サイト読み取り一括許可 ON/OFF": ["Toggle all-site read permission", "切换全站读取权限"],
    "全 HTTP/HTTPS サイトの資料読み取りを一括許可しました。": ["Allowed reading all HTTP/HTTPS sites.", "已允许读取所有 HTTP/HTTPS 网站。"],
    "全サイト一括許可を解除しました（サイト別許可に戻ります）。": ["Revoked all-site access (reverted to per-site).", "已撤销全站权限（恢复为逐站许可）。"],
    "一括許可を見送りました。": ["Declined all-site access.", "已暂不授予全站权限。"],
    "サイト別 / 右クリック": ["Per-site / Context menu", "逐站许可 / 右键"],
    "ページ資料プレビュー・接続診断": ["Page context preview & diagnostics", "页面资料预览与连接诊断"],
    "選択": ["Selection", "选区"],
    "表示領域": ["Viewport", "可视区域"],
    "＋本文待機": ["＋ Stage MD", "＋ 暂存正文"],
    "＋画像待機": ["＋ Stage image", "＋ 暂存图片"],
    "コピーする資料": ["Context to copy", "要复制的资料"],
    "資料をコピー": ["Copy context", "复制资料"],
    "接続診断": ["Diagnostics", "连接诊断"],
    "Add Context 用に資料を準備中…": ["Preparing context for Add Context…", "正在为 Add Context 准备资料…"],
    "表示中のタブから資料を取得中…": ["Capturing context from active tab…", "正在从当前标签页获取资料…"],
    "資料を取得しました。内容を確認してコピーできます。": ["Context captured. Review and copy below.", "已获取资料，可预览并复制。"],
    "資料を待機させました。公式 AGY パネルの Add context から添付できます。": ["Context staged. Attach it via Add context in AGY.", "已暂存资料，可在官方 AGY 面板的 Add context 中附加。"],
    "AGY 操作に失敗しました。": ["AGY action failed.", "AGY 操作失败。"],
    "Chrome の許可が必要": ["Chrome permission required", "需要 Chrome 权限"],
    "外側フレーム": ["Outer frame", "外层框架"],
    "入力フレーム": ["Input frame", "输入框架"],
    "公式パネル外": ["Outside panel", "非官方面板"],
    "対象外のフレーム構成": ["Unexpected frame layout", "非预期框架结构"],
    "会話の入力欄を検出": ["Chat input detected", "已检测到对话输入框"],
    "会話の入力欄を未検出": ["Chat input not detected", "未检测到对话输入框"],
    "通信を確認": ["Connected", "通信正常"],
    "取得を開始": ["Capture started", "开始获取"],
    "直近の下書き追加を確認": ["Recent draft attached", "已确认最近草稿添加"],
    "直近の操作が失敗": ["Last action failed", "最近一次操作失败"],
    "未許可": ["Not granted", "未授权"],
    "許可済み": ["Granted", "已授权"],
    "この Chrome バージョンは外部 URL のサイドパネル表示 (Chrome 157+) に未対応のため、別ウィンドウで開きました。": ["Opened in a popup window (external URL side panel requires Chrome 157+).", "当前 Chrome 版本不支持外部 URL 侧边栏（需 Chrome 157+），已在独立窗口打开。"],

    // SQLite DB card
    "ローカル全文検索 DB": ["Local full-text search DB", "本地全文搜索 DB"],
    "ローカル全文検索 DB（SQLite WASM + FTS5）": ["Local full-text search DB (SQLite WASM + FTS5)", "本地全文搜索 DB（SQLite WASM + FTS5）"],
    "初期化中": ["Initializing", "初始化中"],
    "全件同期": ["Full sync", "全量同步"],
    "本家サイドバーを末尾まで取得": ["Crawl full official sidebar", "抓取官方侧边栏全部历史"],
    "公式サイドバーを自動スクロールして過去の会話一覧を一括取り込み": ["Auto-scroll official sidebar to import past conversations", "自动滚动官方侧边栏以批量导入历史对话"],
    "SQLite WASM (OPFS) + 二段 FTS5 インデックスを準備中…": ["Preparing SQLite WASM (OPFS) + FTS5 index…", "正在准备 SQLite WASM (OPFS) + FTS5 索引…"],
    "今すぐ同期": ["Sync now", "立即同步"],
    "FTS5 再構築": ["Rebuild FTS5", "重建 FTS5"],
    ".sqlite3 書出": ["Export .sqlite3", "导出 .sqlite3"],
    ".sqlite3 読込": ["Import .sqlite3", "导入 .sqlite3"],
    "OPFS 永続": ["OPFS persistent", "OPFS 持久化"],
    "メモリ同期": ["In-memory", "内存同步"],
    "フォールバック": ["Fallback", "回退模式"],
    "SQLite 起動中…": ["Starting SQLite…", "正在启动 SQLite…"],
    "SQLite エンジンが未準備です。": ["SQLite engine is not ready.", "SQLite 引擎尚未就绪。"],
    "SQLite データベースを書き出し中…": ["Exporting SQLite database…", "正在导出 SQLite 数据库…"],
    "FTS5 二段インデックスを再構築中…": ["Rebuilding FTS5 index…", "正在重建 FTS5 索引…"],
    "FTS5 インデックスを再構築しました。": ["Rebuilt FTS5 index.", "已重建 FTS5 索引。"],
    "公式サイドバーと会話内容を同期中…": ["Syncing official sidebar & chat bodies…", "正在同步官方侧边栏与对话内容…"],
    "公式サイドバーを末尾まで自動走査しています…": ["Crawling official sidebar to the end…", "正在自动扫描官方侧边栏至末尾…"],

    // Delete assistant card
    "会話削除アシスタント": ["Delete assistant", "对话删除助手"],
    "削除モーダルのカウントダウン自動確定": ["Delete modal auto-confirm", "删除弹窗倒计时自动确认"],
    "表示後に自動で［削除］を押下（Esc で中止）": ["Auto-click Delete after countdown (Esc to cancel)", "弹出后自动点击“删除”（按 Esc 取消）"],
    "削除自動確定 ON/OFF": ["Toggle delete auto-confirm", "切换删除自动确认"],
    "カウントダウン秒数": ["Countdown", "倒计时秒数"],
    "1秒": ["1s", "1 秒"],
    "2秒": ["2s", "2 秒"],
    "3秒": ["3s", "3 秒"],
    "5秒": ["5s", "5 秒"],
    "削除キーボードショートカット": ["Delete keyboard shortcuts", "删除键盘快捷键"],
    "3点メニュー中に D で削除選択 · Esc 中止 · Enter 即削除": ["Press D in 3-dot menu to delete · Esc cancel · Enter confirm", "在三点菜单中按 D 选择删除 · Esc 取消 · Enter 确认"],
    "削除ショートカット ON/OFF": ["Toggle delete shortcuts", "切换删除快捷键"],

    // Auto-resume card
    "自動再開設定": ["Auto-resume settings", "自动恢复设置"],
    "リセット時の自動再開": ["Auto-resume on reset", "配额重置时自动恢复"],
    "上限解除を検知したら監視中タブを復帰": ["Resume watched tabs once quota resets", "检测到额度恢复后自动恢复监控中的标签页"],
    "自動再開 ON/OFF": ["Toggle auto-resume", "切换自动恢复"],
    "再開方式の選択": ["Resume behavior", "恢复方式"],
    "① 承認カード再押下 ＋ 下書き送信（安全）": ["① Approval cards + unsent draft (Safe)", "① 重试审批卡片 ＋ 发送草稿（安全）"],
    "残った［許可］や未送信テキストのみ自動処理": ["Only click pending Allow buttons or send existing draft", "仅自动处理残留的“允许”按钮或未发送文本"],
    "② 継続プロンプトも自動送信（全自動）": ["② Also send continue prompt (Full Auto)", "② 同时自动发送继续提示词（全自动）"],
    "直前まで稼働していた空タブにも再開文を送信": ["Send resume message to recently active empty tabs too", "也会向之前活跃的空闲标签页发送继续消息"],
    "継続プロンプト文言（②選択時）": ["Continue prompt text (for ②)", "继续提示词内容（选择 ② 时生效）"],
    "続けてください": ["Please continue", "请继续"],

    // Sound card
    "サウンド通知設定": ["Sound notifications", "声音提醒设置"],
    "サウンド通知": ["Sound alerts", "声音提醒"],
    "承認待ち発生・自動承認時に短いデジタル音": ["Play subtle chimes on pending or approved actions", "在待审批或自动批准时播放简短提示音"],
    "サウンド通知 ON/OFF": ["Toggle sound alerts", "切换声音提醒"],
    "♪ 承認待ち音を試聴": ["♪ Preview pending sound", "♪ 试听待审批提示音"],
    "♪ 自動承認音を試聴": ["♪ Preview approved sound", "♪ 试听自动批准提示音"],
    "サウンド通知: ON（クリックでミュート）": ["Sound: ON (click to mute)", "声音提醒: 开启（点击静音）"],
    "サウンド通知: OFF（クリックで有効化）": ["Sound: OFF (click to enable)", "声音提醒: 关闭（点击开启）"],

    // Tab management card
    "タブ管理設定": ["Tab management", "标签页管理设置"],
    "バックグラウンド監視方式": ["Background watching strategy", "后台监控方式"],
    "バックグラウンド監視方式（省メモリ設定）": ["Background watching strategy (memory)", "后台监控方式（省内存设置）"],
    "① 推奨ハイブリッド（人間1タブ＋シグナル駆動の巡回1タブ）": ["① Hybrid (recommended: 1 active tab + 1 signal-driven patrol tab)", "① 推荐混合模式（1 个常用标签 + 1 个信号驱动巡检标签）"],
    "公式サイドバーの🚩・実行中シグナルを検知し、裏タブ1枚のSPA遷移で省メモリ自動承認": ["Watches sidebar 🚩/running signals and patrols via 1 background tab", "监听官方侧边栏 🚩 与运行中信号，仅用 1 个后台标签 SPA 切换巡检"],
    "② 従来方式（1タスク1タブ常駐）": ["② Legacy (1 resident tab per task)", "② 传统模式（每个任务常驻 1 个标签页）"],
    "すべてのTurbo監視タスクを個別タブで裏に常駐（メモリ消費大・即時反応）": ["Keeps every Turbo task in its own background tab (high memory, instant)", "所有 Turbo 监控任务各自常驻后台标签（内存较高、响应最快）"],
    "アイドル時の巡回タブ自動休眠": ["Auto-hibernate idle patrol tab", "空闲时自动休眠巡检标签"],
    "3分間巡回対象がない時に巡回タブを休眠(discard)してメモリ解放（既定: OFF）": ["Discards patrol tab after 3 min idle to free memory (default: OFF)", "3 分钟无巡检目标时休眠释放内存（默认：关闭）"],
    "自動休眠 ON/OFF": ["Toggle auto-hibernate", "切换自动休眠"],
    "1タブ表示＆監視グループ自動折りたたみ": ["Single-tab focus & auto-collapse group", "单标签聚焦并自动折叠监控分组"],
    "選択中の1タブだけを表示し、他の監視タブは監視グループに自動収納": ["Keep only the active tab out; tuck others into watching group", "仅显示当前选中标签，其他监控标签自动收纳至监控分组"],
    "1タブ表示＆監視グループ自動折りたたみ ON/OFF": ["Toggle single-tab focus", "切换单标签聚焦"],
    "監視タブを裏で自動起動": ["Auto-open watched tabs in background", "在后台自动打开监控标签页"],
    "未オープンの監視タスクを監視グループで自動復帰": ["Auto-restore closed watched tasks in the watching group", "自动在监控分组中恢复未打开的监控任务"],
    "裏タブ自動起動 ON/OFF": ["Toggle background auto-open", "切换后台自动打开"],
    "Gemini Desktop App 起動リンク": ["Gemini Desktop App URL", "Gemini 桌面端启动链接"],
    "ヘッダー「App」ボタンの遷移先（既定: gemini://、{id} で会話ID差し込み可）": ["Target URL for header App button (default: gemini://, supports {id})", "顶部 App 按钮跳转地址（默认 gemini://，支持 {id} 占位符）"],
    "gemini:// または shortcuts://...": ["gemini:// or shortcuts://...", "gemini:// 或 shortcuts://..."],
    "Desktop App リンクを保存しました。": ["Saved Desktop App URL.", "已保存桌面端启动链接。"],

    // Legacy / manual approval & Gemini Nano
    "高度な機能（手動承認パネル・Gemini Nano）": ["Advanced (manual approval & Gemini Nano)", "高级功能（手动审批面板与 Gemini Nano）"],
    "承認待ちタスク（手動）": ["Pending approvals (manual)", "待审批任务（手动）"],
    "Gemini を開く": ["Open Gemini", "打开 Gemini"],
    "更新": ["Refresh", "刷新"],
    "タスクを確認中…": ["Checking tasks…", "正在检查任务…"],
    "パネルを閉じている間も監視": ["Keep watching when panel is closed", "关闭面板后继续监控"],
    "対象タブを確認中…": ["Checking active tab…", "正在检查目标标签页…"],
    "Gemini Nano の判定": ["Gemini Nano analysis", "Gemini Nano 分析"],
    "利用可否を確認中…": ["Checking availability…", "正在检查可用性…"],
    "端末内モデルを準備": ["Prepare on-device model", "准备端侧模型"],
    "理由": ["Reason", "原因"],
    "読み取り": ["Reads", "读取"],
    "変更": ["Writes", "修改"],
    "通信先": ["Destinations", "通信目标"],
    "承認待ちのコマンド全文": ["Full pending command", "待审批完整命令"],
    "影響は限定的と推定": ["Estimated low impact", "预计影响有限"],
    "要確認": ["Needs review", "需确认"],
    "保留を推奨": ["Recommend hold", "建议挂起"],
    "初回は Chrome がモデルを取得します。": ["Chrome will download the model on first use.", "首次使用时 Chrome 将下载模型。"],
    "端末内モデルを利用できません。コマンドを直接確認してください。": ["On-device model unavailable. Review the command directly.", "端侧模型不可用，请直接检查命令。"],
    "長いコマンドです。全文を直接確認してください。": ["Command is long. Please review the full text.", "命令较长，请直接检查全文。"],
    "端末内で確認中…": ["Analyzing on device…", "正在端侧分析…"],
    "端末内モデルを準備中…": ["Preparing on-device model…", "正在准备端侧模型…"],
    "端末内で判定しました。": ["Analyzed on device.", "已完成端侧分析。"],
    "確認が時間内に完了しませんでした。コマンドを直接確認してください。": ["Analysis timed out. Please review the command directly.", "分析超时，请直接检查命令。"],
    "端末内での確認が完了しませんでした。コマンドを直接確認してください。": ["On-device analysis failed. Please review the command directly.", "端侧分析未完成，请直接检查命令。"],
    "判定結果の形式を確認できません。": ["Invalid analysis response format.", "无法识别分析结果格式。"],
    "承認待ちのコマンドはありません。": ["No pending command approval.", "暂无待审批命令。"],
    "承認待ちのコマンドを検出しました。": ["Pending command approval detected.", "检测到待审批命令。"],
    "承認待ちが複数あります。Gemini で確認してください。": ["Multiple pending approvals. Please check Gemini.", "有多项待审批，请在 Gemini 中查看。"],
    "新しい承認カードを待っています。": ["Waiting for new approval cards.", "正在等待新的审批卡片。"],
    "このカードは Gemini の画面で確認してください。": ["Please review this card in Gemini.", "请在 Gemini 页面中查看此卡片。"],
    "このコマンドを許可": ["Allow this command", "允许此命令"],
    "コマンドを取得中…": ["Fetching command…", "正在获取命令…"],
    "コマンドを取得できませんでした。": ["Could not fetch command.", "无法获取命令。"],
    "カードが変わりました。コマンド全文を開き直してください。": ["Card changed. Re-open the full command.", "卡片已变化，请重新展开完整命令。"],
    "許可操作を送信中…": ["Sending approval…", "正在发送批准操作…"],
    "許可操作を送りました。": ["Approval sent.", "已发送批准操作。"],
    "に許可操作を送りました。": [" — approval sent.", " 已发送批准操作。"],
    "許可がキャンセルされました。": ["Approval was canceled.", "批准操作已取消。"],
    "送信結果を確認できませんでした。Gemini で状態を確認してください。": ["Could not confirm result. Check status in Gemini.", "无法确认发送结果，请在 Gemini 中检查状态。"],
    "停止": ["Stop", "停止"],
    "詳細": ["Details", "详情"],

    // Permission mode menu
    "Permission モード選択": ["Permission mode", "权限模式选择"],
    "すべてのコマンドを手動で確認（オフ）": ["Require approval for every command (off)", "每次命令均需手动确认（关闭）"],
    "準備中": ["Soon", "即将推出"],
    "センシティブな操作の前のみ確認": ["Ask only before sensitive operations", "仅在敏感操作前确认"],
    "Gemini Nano・ルールで自動判定": ["Auto-decide via Gemini Nano & rules", "通过 Gemini Nano 与规则自动判定"],
    "有効な［許可］を制限なく自動押下": ["Auto-click Allow without restrictions", "无限制自动点击“允许”"],
    "モード変更に失敗しました。": ["Failed to change mode.", "切换模式失败。"],

    // General errors & feedback
    "Gemini の会話を開いてください。": ["Please open a Gemini conversation.", "请打开一个 Gemini 对话。"],
    "Gemini を開けませんでした。": ["Could not open Gemini.", "无法打开 Gemini。"],
    "Gemini タブを開いてください": ["Please open a Gemini tab", "请打开一个 Gemini 标签页"],
    "Gemini タブを開きました。": ["Opened Gemini tab.", "已打开 Gemini 标签页。"],
    "会話タブを開けませんでした。": ["Could not open conversation tab.", "无法打开对话标签页。"],
    "クリップボードにコピーしました。": ["Copied to clipboard.", "已复制到剪贴板。"],
    "クリップボードへのコピーに失敗しました。": ["Failed to copy to clipboard.", "复制到剪贴板失败。"],
    "自動コピーできませんでした。手動でコピーしてください。": ["Auto-copy failed. Please copy manually.", "自动复制失败，请手动复制。"],
    "保存に失敗しました。": ["Save failed.", "保存失败。"],
    "フィルタの更新に失敗しました。": ["Failed to update filter.", "更新筛选失败。"],
    "現在のタスクを取得できませんでした。": ["Could not get current task.", "无法获取当前任务。"],
    "自動承認の状態を取得できませんでした。": ["Could not load auto-approval status.", "无法获取自动批准状态。"],
    "拡張機能のバックグラウンドが応答しません。chrome://extensions/ で再読み込みしてください。": ["Extension background is unresponsive. Reload at chrome://extensions/.", "扩展后台无响应，请在 chrome://extensions/ 重新加载。"],

    // Attachment settings page (agy/attachment-settings.html & .mjs)
    "Gemini Gravity in Chrome – Antigravity 連携設定・診断": ["Gemini Gravity in Chrome – Antigravity Setup & Diagnostics", "Gemini Gravity in Chrome – Antigravity 联动设置与诊断"],
    "Antigravity へのページ添付・診断": ["Antigravity Page Attachment & Diagnostics", "Antigravity 页面附加与诊断"],
    "Chrome で許可": ["Allow in Chrome", "在 Chrome 中允许"],
    "サイトの読み取りを一括許可": ["Allow reading all sites", "批量允许读取所有网站"],
    "任意の設定です。Chrome で全 HTTP・HTTPS サイトへのアクセスを許可すると、サイトごとの許可操作を省けます。ページ本文は、Add Context で添付するか、右クリックから資料を用意するときに読み取ります。": ["Optional. Allowing all HTTP/HTTPS sites skips per-site prompts. Page content is only read when you attach via Add Context or prepare context from the context menu.", "可选设置。允许访问所有 HTTP/HTTPS 网站后可跳过逐站授权。仅在通过 Add Context 附加或右键准备资料时才会读取页面正文。"],
    "全 HTTP・HTTPS サイトを許可": ["Allow all HTTP/HTTPS sites", "允许所有 HTTP/HTTPS 网站"],
    "Chrome の拡張機能の「サイトへのアクセス」で変更できます。": ["You can change this anytime under the extension's Site Access settings in Chrome.", "可随时在 Chrome 扩展的“网站访问权限”中修改。"],
    "公式サイドパネルとの接続状態": ["Connection status with official side panel", "与官方侧边栏的连接状态"],
    "接続状態を再確認": ["Re-check connection", "重新检查连接状态"],
    "このサイトだけ許可": ["Allow this site only", "仅允许此网站"],
    "許可の期限が切れました。公式パネルからもう一度開いてください。": ["Permission request expired. Please re-open from the official panel.", "授权请求已过期，请从官方面板重新打开。"],
    "キャンセルしました。": ["Canceled.", "已取消。"],
    "許可しました。このタブを閉じて元のページに戻って、公式パネルの Add context から選んでください。": ["Allowed. Close this tab, return to your page, and select it from Add context.", "已授权。请关闭此标签页，返回原页面后在官方面板的 Add context 中选择。"],
    "有効になりました。Gemini Gravity パネルに戻ってから公式サイドパネルへ切り替えると反映されます。": ["Enabled. Return to Gemini Gravity and switch to the official panel to apply.", "已启用。返回 Gemini Gravity 面板并切换至官方侧边栏即可生效。"],
    "許可を設定できませんでした。": ["Could not update permission.", "无法设置权限。"],
    "設定を読み込めませんでした。": ["Could not load settings.", "无法加载设置。"],
    "許可の状態を確認できませんでした。": ["Could not check permission status.", "无法检查权限状态。"],
    "接続状態を確認できませんでした。": ["Could not check connection status.", "无法检查连接状态。"],
    "一括許可済み。Add Context から閲覧中のページ資料を添付できます。": ["All-site access granted. You can attach active page context via Add Context.", "已批量授权，可通过 Add Context 附加当前页面资料。"],
    "現在はサイトごとの許可、または閲覧中のページで拡張アイコンを押して利用します。": ["Currently using per-site access or toolbar icon click.", "当前使用逐站授权，或点击扩展图标授权当前页面。"],
    "一括許可済み。この設定タブを閉じ、元のページで Add Context を開き直してください。": ["All-site access granted. Close this tab and re-open Add Context on the original page.", "已批量授权。请关闭此设置标签页并在原页面重新打开 Add Context。"],
    "一括許可を見送りました。サイトごとに許可して使えます。": ["All-site access declined. You can allow sites individually.", "已暂不批量授权，可按网站单独允许。"],
    "一括許可を設定できませんでした。サイトごとに許可して使えます。": ["Could not enable all-site access. You can allow sites individually.", "无法开启批量授权，可按网站单独允许。"],
    "公式 Antigravity へのページ添付は設定済みです。ページ本文を読む範囲は下で選べます。": ["Antigravity page attachment is configured. Choose site read access below.", "官方 Antigravity 页面附加已配置，可在下方选择页面读取范围。"],
    "まず公式 Antigravity に添付項目を追加するための許可を設定します。ページ本文を読む範囲はその後に選べます。": ["First grant permissions to add attachment items to Antigravity, then choose site access below.", "请先授予向官方 Antigravity 添加附加项的权限，随后可选择页面读取范围。"],
    "会話の入力欄を検出できません": ["Chat input not detected", "未检测到对话输入框"],
    "直近の操作が失敗。パネル内の案内を確認": ["Last action failed. Check instructions in the panel.", "最近一次操作失败，请查看面板内提示。"],
    "公式パネルとして確認できません": ["Could not verify as official panel", "无法确认为官方面板"],
    "まだ検出していません": ["Not detected yet", "尚未检测到"],
    "状態不明": ["Unknown status", "状态未知"],
    "あり": ["Granted", "已授权"],
    "登録済み": ["Registered", "已注册"],
    "未登録": ["Not registered", "未注册"],
    "現在のタブを識別する許可": ["Active tab identification", "识别当前标签页权限"],
    "公式パネルの許可": ["Official panel permission", "官方面板权限"],
    "公式入力フレームの許可": ["Official input frame permission", "官方输入框架权限"],
    "拡張スクリプト登録": ["Content script registration", "扩展脚本注册"],
    "公式パネル": ["Official panel", "官方面板"],
    "公式入力フレーム": ["Official input frame", "官方输入框架"]
  };

  // Strict full-string regex patterns for dynamic counters / timestamps / status messages
  const PATTERN_RULES = [
    [/^(\d+)日前$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 天前` : `${m[1]}d ago`)],
    [/^(\d+)時間前$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 小时前` : `${m[1]}h ago`)],
    [/^(\d+)分前$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 分钟前` : `${m[1]}m ago`)],
    [/^(\d+)時間(\d+)分$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 小时 ${m[2]} 分` : `${m[1]}h ${m[2]}m`)],
    [/^(\d+)分(\d+)秒$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 分 ${m[2]} 秒` : `${m[1]}m ${m[2]}s`)],
    [/^(\d+)秒$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 秒` : `${m[1]}s`)],
    [/^(\d+)回$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 次` : `${m[1]}`)],
    [/^(\d+)\s*件$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 项` : `${m[1]} items`)],
    [/^(\d+)\s*ターン$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 轮` : `${m[1]} turns`)],
    [/^([\d,]+)\s*文字$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 字` : `${m[1]} chars`)],
    [/^他 (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `另 ${m[1]} 项` : `+${m[1]} more`)],
    [/^添付 (\d+)$/, (m, lang) => (lang === "zh-CN" ? `附件 ${m[1]}` : `Attachments ${m[1]}`)],
    [/^すべて \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `全部 (${m[1]})` : `All (${m[1]})`)],
    [/^すべてのタスク · (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `全部任务 · ${m[1]} 项` : `All tasks · ${m[1]}`)],
    [/^アーカイブ (\d+)$/, (m, lang) => (lang === "zh-CN" ? `归档 ${m[1]}` : `Archive ${m[1]}`)],
    [/^アーカイブ済み \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `已归档 (${m[1]})` : `Archived (${m[1]})`)],
    [/^アーカイブ済みを表示 \((\d+)件\)$/, (m, lang) => (lang === "zh-CN" ? `显示已归档 (${m[1]} 项)` : `Show archived (${m[1]})`)],
    [/^関連 \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `相关 (${m[1]})` : `Related (${m[1]})`)],
    [/^異常 (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `异常 ${m[1]} 项` : `${m[1]} errors`)],
    [/^タブ検知 (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `检测到 ${m[1]} 个标签页` : `${m[1]} tab(s) pending`)],
    [/^同プロジェクト (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `同项目 ${m[1]} 项` : `Same project (${m[1]})`)],
    [/^要確認・ブロック中 \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `待确认 / 阻塞中 (${m[1]})` : `Needs review / Blocked (${m[1]})`)],
    [/^良好 \((\d+)件\)$/, (m, lang) => (lang === "zh-CN" ? `良好 (${m[1]} 项)` : `Good (${m[1]})`)],
    [/^改善候補 \((\d+)件\)$/, (m, lang) => (lang === "zh-CN" ? `待优化 (${m[1]} 项)` : `Needs tuning (${m[1]})`)],
    [/^計測中 \((\d+\/\d+)件\)$/, (m, lang) => (lang === "zh-CN" ? `采集中 (${m[1]} 项)` : `Measuring (${m[1]})`)],
    [/^稼働中 · 本日 (\d+)回$/, (m, lang) => (lang === "zh-CN" ? `运行中 · 今日 ${m[1]} 次` : `Active · ${m[1]} today`)],
    [/^本日 (\d+\/\d+)回 · 更新後自動再開 (ON|OFF)$/, (m, lang) => (lang === "zh-CN" ? `今日 ${m[1]} 次 · 更新后自动恢复 ${m[2]}` : `Today ${m[1]} · Resume after update ${m[2]}`)],
    [/^本日 (\d+\/\d+)回$/, (m, lang) => (lang === "zh-CN" ? `今日 ${m[1]} 次` : `Today ${m[1]}`)],
    [/^本日自動承認 (\d+)回$/, (m, lang) => (lang === "zh-CN" ? `今日自动批准 ${m[1]} 次` : `Auto-approved today: ${m[1]}`)],
    [/^自動承認 (\d+)回$/, (m, lang) => (lang === "zh-CN" ? `自动批准 ${m[1]} 次` : `Auto-approved ${m[1]}`)],
    [/^自動承認累計: 本日 (\d+)回 \/ 直近7日 (\d+)回$/, (m, lang) => (lang === "zh-CN" ? `累计自动批准: 今日 ${m[1]} 次 / 近 7 天 ${m[2]} 次` : `Auto-approved: ${m[1]} today / ${m[2]} last 7d`)],
    [/^(\d+)% 使用中$/, (m, lang) => (lang === "zh-CN" ? `已用 ${m[1]}%` : `${m[1]}% used`)],
    [/^経過 (\d+)%$/, (m, lang) => (lang === "zh-CN" ? `已过 ${m[1]}%` : `${m[1]}% elapsed`)],
    [/^週間残余 (.*) · 週末予測 (.*)$/, (m, lang) => (lang === "zh-CN" ? `本周剩余 ${m[1]} · 周末预测 ${m[2]}` : `Weekly left ${m[1]} · Projected ${m[2]}`)],
    [/^週間残余 (.+)$/, (m, lang) => (lang === "zh-CN" ? `本周剩余 ${m[1]}` : `Weekly left ${m[1]}`)],
    [/^週末予測 (.+)$/, (m, lang) => (lang === "zh-CN" ? `周末预测 ${m[1]}` : `Projected ${m[1]}`)],
    [/^更新: (.+)$/, (m, lang) => (lang === "zh-CN" ? `更新: ${m[1]}` : `Updated: ${m[1]}`)],
    [/^更新 (.+)$/, (m, lang) => (lang === "zh-CN" ? `更新于 ${m[1]}` : `Updated ${m[1]}`)],
    [/^モデルを取得中… (\d+%)$/, (m, lang) => (lang === "zh-CN" ? `正在下载模型… ${m[1]}` : `Downloading model… ${m[1]}`)],
    [/^モデル: (.+)$/, (m, lang) => (lang === "zh-CN" ? `模型: ${m[1]}` : `Model: ${m[1]}`)],
    [/^(\d+)分周期$/, (m, lang) => (lang === "zh-CN" ? `每 ${m[1]} 分钟` : `Every ${m[1]}m`)],
    [/^次回まで (\d+:\d+:\d+)$/, (m, lang) => (lang === "zh-CN" ? `距下次 ${m[1]}` : `Next in ${m[1]}`)],
    [/^稼働バージョン (v[\d.]+)（自動更新 (ON|OFF)）$/, (m, lang) => (lang === "zh-CN" ? `运行版本 ${m[1]}（自动更新 ${m[2]}）` : `Running ${m[1]} (auto-update ${m[2]})`)],
    [/^稼働バージョン (v[\d.]+) · Gemini タブ (\d+) 件で稼働確認$/, (m, lang) => (lang === "zh-CN" ? `运行版本 ${m[1]} · 已在 ${m[2]} 个 Gemini 标签页确认运行` : `Running ${m[1]} · verified in ${m[2]} Gemini tab(s)`)],
    [/^(v[\d.]+) の更新待機中（(.+)）$/, (m, lang) => (lang === "zh-CN" ? `${m[1]} 等待更新（${translateText(m[2], lang)}）` : `${m[1]} pending update (${translateText(m[2], lang)})`)],
    [/^アイドル時に自動適用$/, (m, lang) => (lang === "zh-CN" ? "空闲时自动应用" : "auto-apply when idle")],
    [/^設定済み ID: (.+)$/, (m, lang) => (lang === "zh-CN" ? `已设置 ID: ${m[1]}` : `Target ID: ${m[1]}`)],
    [/^設定済み: (.+)（現在開いているタスク）$/, (m, lang) => (lang === "zh-CN" ? `已设置: ${m[1]}（当前打开的任务）` : `Target: ${m[1]} (current task)`)],
    [/^1日の自律上限を (\d+)回 に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将每日自动发送上限设为 ${m[1]} 次。` : `Set daily autonomous cap to ${m[1]}.`)],
    [/^クールダウンを (\d+)分 に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将冷却时间设为 ${m[1]} 分钟。` : `Set cooldown to ${m[1]}m.`)],
    [/^収束目標を P50 (\d+)ms 以下に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将收敛目标设为 P50 ≤ ${m[1]}ms。` : `Set target P50 to ≤ ${m[1]}ms.`)],
    [/^定期チェック間隔を (\d+)分ごと に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将定时检查间隔设为每 ${m[1]} 分钟。` : `Set check interval to every ${m[1]}m.`)],
    [/^使用モデルを「(.+)」に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将模型设为“${m[1]}”。` : `Set model to "${m[1]}".`)],
    [/^動作モードを「(.+)」に切り替えました。$/, (m, lang) => (lang === "zh-CN" ? `已将循环模式切换为“${translateText(m[1], lang)}”。` : `Switched loop mode to "${translateText(m[1], lang)}".`)],
    [/^全サイト読み取り一括許可: (.+)$/, (m, lang) => (lang === "zh-CN" ? `全站读取权限: ${translateText(m[1], lang)}` : `All-site read access: ${translateText(m[1], lang)}`)],
    [/^公式パネル連携: (.+)$/, (m, lang) => (lang === "zh-CN" ? `官方面板联动: ${translateText(m[1], lang)}` : `Official panel integration: ${translateText(m[1], lang)}`)],
    [/^セッション接続アカウント: (.+)$/, (m, lang) => (lang === "zh-CN" ? `当前会话账号: ${m[1]}` : `Session account: ${m[1]}`)],
    [/^起動先: (.+)$/, (m, lang) => (lang === "zh-CN" ? `启动地址: ${m[1]}` : `Launch URL: ${m[1]}`)],
    [/^コード: (.+)$/, (m, lang) => (lang === "zh-CN" ? `代码: ${m[1]}` : `Code: ${m[1]}`)],
    [/^共通タグ: (.+)$/, (m, lang) => (lang === "zh-CN" ? `共享标签: ${m[1]}` : `Shared tags: ${m[1]}`)],
    [/^自動タグ: (.+)$/, (m, lang) => (lang === "zh-CN" ? `自动标签: ${m[1]}` : `Auto tags: ${m[1]}`)],
    [/^Spark スケジュール \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `Spark 定时任务 (${m[1]})` : `Spark schedules (${m[1]})`)],
    [/^Cloud \/ Agent ノード \((\d+)\)$/, (m, lang) => (lang === "zh-CN" ? `Cloud / Agent 节点 (${m[1]})` : `Cloud / Agent nodes (${m[1]})`)],
    [/^「(.+)」を Turbo に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将“${m[1]}”设为 Turbo。` : `Set "${m[1]}" to Turbo.`)],
    [/^「(.+)」を Request Review に設定しました。$/, (m, lang) => (lang === "zh-CN" ? `已将“${m[1]}”设为 Request Review。` : `Set "${m[1]}" to Request Review.`)],
    [/^「(.+)」をアーカイブしました$/, (m, lang) => (lang === "zh-CN" ? `已归档“${m[1]}”` : `Archived "${m[1]}"`)],
    [/^「(.+)」を通常一覧に戻しました$/, (m, lang) => (lang === "zh-CN" ? `已将“${m[1]}”恢复到常规列表` : `Restored "${m[1]}" to active list`)],
    [/^「(.+)」を一覧から除外しました$/, (m, lang) => (lang === "zh-CN" ? `已将“${m[1]}”从列表中移除` : `Removed "${m[1]}" from list`)],
    [/^✨ (\d+)件の未分類タスクにルール一致候補$/, (m, lang) => (lang === "zh-CN" ? `✨ ${m[1]} 个未分类任务匹配到项目规则` : `✨ ${m[1]} uncategorized task(s) match rules`)],
    [/^✨ (\d+)件の未分類タスクにプロジェクト候補が見つかりました$/, (m, lang) => (lang === "zh-CN" ? `✨ 已为 ${m[1]} 个未分类任务找到推荐项目` : `✨ Found project suggestions for ${m[1]} task(s)`)],
    [/^(\d+)件のタスクをプロジェクトへ分類しました。$/, (m, lang) => (lang === "zh-CN" ? `已将 ${m[1]} 个任务分类至项目。` : `Assigned ${m[1]} task(s) to projects.`)],
    [/^▾ 他 (\d+)件の同プロジェクトタスクを表示$/, (m, lang) => (lang === "zh-CN" ? `▾ 显示同项目其余 ${m[1]} 个任务` : `▾ Show ${m[1]} more task(s) in project`)],
    [/^Gemini タブ (\d+) 件から最新状態を同期しました。$/, (m, lang) => (lang === "zh-CN" ? `已从 ${m[1]} 个 Gemini 标签页同步最新状态。` : `Synced latest state from ${m[1]} Gemini tab(s).`)],
    [/^公式サイドバー全件同期が完了しました（(\d+) 件取得）。$/, (m, lang) => (lang === "zh-CN" ? `官方侧边栏全量同步完成（共获取 ${m[1]} 项）。` : `Full sidebar sync complete (${m[1]} conversations).`)],
    [/^最新の許可操作 (.+)$/, (m, lang) => (lang === "zh-CN" ? `最近一次批准 ${m[1]}` : `Latest approval ${m[1]}`)],
    [/^自動再開まで あと ([^\s]+)(.*)$/, (m, lang) => (lang === "zh-CN" ? `距自动恢复还有 ${m[1]}${m[2]}` : `Auto-resume in ${m[1]}${m[2]}`)],
    [/^サンプル (\d+)件 · Tier1直撃 ([^ ]+) · P95 (.+)$/, (m, lang) => (lang === "zh-CN" ? `样本 ${m[1]} 条 · Tier1 直达 ${m[2]} · P95 ${m[3]}` : `${m[1]} samples · Tier1 ${m[2]} · P95 ${m[3]}`)],
    [/^省メモリ巡回 · (.+)$/, (m, lang) => (lang === "zh-CN" ? `省内存巡检 · ${translateText(m[1], lang)}` : `Hybrid patrol · ${translateText(m[1], lang)}`)],
    [/^最終: (.+)$/, (m, lang) => (lang === "zh-CN" ? `最近: ${m[1]}` : `Last: ${m[1]}`)],
    [/^会話 ([0-9a-zA-Z_-]+)$/, (m, lang) => (lang === "zh-CN" ? `对话 ${m[1]}` : `Chat ${m[1]}`)],
    [/^ローカル接続: (.+)$/, (m, lang) => (lang === "zh-CN" ? `本地连接: ${m[1]}` : `Local: ${m[1]}`)],
    [/^#([^\s]+) に一致する会話はありません$/, (m, lang) => (lang === "zh-CN" ? `没有匹配 #${m[1]} 的对话` : `No conversations matching #${m[1]}`)],
    [/^#([^\s]+) を削除$/, (m, lang) => (lang === "zh-CN" ? `移除 #${m[1]}` : `Remove #${m[1]}`)],
    [/^#([^\s]+) が付いた他のタスクはまだありません。$/, (m, lang) => (lang === "zh-CN" ? `暂无其他带 #${m[1]} 标签的任务。` : `No other tasks tagged #${m[1]}.`)],
    [/^#([^\s]+) を持つ他タスク · (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `带 #${m[1]} 的其他任务 · ${m[2]} 项` : `Other tasks with #${m[1]} · ${m[2]}`)],
    [/^(.+) を共有するタスク · (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `共享 ${m[1]} 的任务 · ${m[2]} 项` : `Tasks sharing ${m[1]} · ${m[2]}`)],
    [/^共通タグを持つタスク · (\d+)件$/, (m, lang) => (lang === "zh-CN" ? `共享标签的任务 · ${m[1]} 项` : `Tasks with shared tags · ${m[1]}`)],
    [/^アーカイブ済みに (\d+)件の一致があります — 表示$/, (m, lang) => (lang === "zh-CN" ? `已归档中有 ${m[1]} 项匹配 — 点击查看` : `${m[1]} match(es) in Archive — show`)],
    [/^アーカイブ済みに「(.+)」と一致する会話はありません$/, (m, lang) => (lang === "zh-CN" ? `已归档中没有匹配“${m[1]}”的对话` : `No archived conversations matching "${m[1]}"`)],
    [/^「(.+)」に一致するタスクはありません（タブ外の未閲覧会話は一度開くと本文が検索対象になります）$/, (m, lang) => (lang === "zh-CN" ? `没有匹配“${m[1]}”的任务（未打开过的历史对话打开一次后即可全文搜索）` : `No tasks matching "${m[1]}" (open older conversations once to index their body)`)],
    [/^(.+) の絞り込みを解除$/, (m, lang) => (lang === "zh-CN" ? `取消 ${m[1]} 筛选` : `Clear ${m[1]} filter`)],
    [/^(.+) — (あり|未許可|登録済み|未登録)$/, (m, lang) => (lang === "zh-CN" ? `${translateText(m[1], lang)} — ${translateText(m[2], lang)}` : `${translateText(m[1], lang)} — ${translateText(m[2], lang)}`)],
    [/^(.+) — まだ検出していません$/, (m, lang) => (lang === "zh-CN" ? `${translateText(m[1], lang)} — 尚未检测到` : `${translateText(m[1], lang)} — Not detected yet`)],
    [/^資料を選んだときだけ、(.+) の内容を読み取ります。$/, (m, lang) => (lang === "zh-CN" ? `仅在您选择附加资料时读取 ${m[1]} 的内容。` : `Only reads ${m[1]} when you choose to attach context.`)],
    [/^、編集欄 (\d+) 件、会話入力欄に一致 (\d+) 件$/, (m, lang) => (lang === "zh-CN" ? `，可见输入框 ${m[1]} 个，匹配对话输入框 ${m[2]} 个` : `, ${m[1]} editor(s), ${m[2]} matched`)]
  ];

  function normalizeLanguageMode(value) {
    const raw = String(value || "").trim();
    if (raw === "zh" || raw === "zh-CN" || raw === "zh_CN" || raw === "zh-Hans" || raw === "zh-SG") return "zh-CN";
    if (raw === "en" || raw.startsWith("en-") || raw.startsWith("en_")) return "en";
    if (raw === "ja" || raw.startsWith("ja-") || raw.startsWith("ja_")) return "ja";
    if (raw === "auto") return "auto";
    return "auto";
  }

  function detectBrowserLanguage() {
    const candidate =
      (typeof globalThis !== "undefined" &&
        ((typeof chrome !== "undefined" && chrome.i18n?.getUILanguage?.()) ||
          globalThis.navigator?.language)) ||
      "en";
    return String(candidate || "en");
  }

  function resolveLanguage(mode, browserLang = detectBrowserLanguage()) {
    const normalized = normalizeLanguageMode(mode);
    if (normalized !== "auto") return normalized;
    const raw = String(browserLang || "").toLowerCase();
    if (raw.startsWith("zh")) return "zh-CN";
    if (raw.startsWith("ja")) return "ja";
    return "en";
  }

  function getIntlLocale(lang = currentLang) {
    if (lang === "zh-CN") return "zh-CN";
    if (lang === "ja") return "ja-JP";
    return "en-US";
  }

  function getLanguageDisplayName(lang) {
    if (lang === "zh-CN") return "简体中文";
    if (lang === "ja") return "日本語";
    return "English";
  }

  function translateText(text, lang = currentLang) {
    if (typeof text !== "string" || !text) return text;
    if (lang === "ja") return text;
    const leading = text.match(/^\s*/)?.[0] || "";
    const trailing = text.match(/\s*$/)?.[0] || "";
    const trimmed = text.trim();
    if (!trimmed) return text;

    const entry = TEXT_DICT[trimmed];
    if (entry) {
      const translated = lang === "zh-CN" ? entry[1] : entry[0];
      return leading + translated + trailing;
    }

    for (const [regex, formatter] of PATTERN_RULES) {
      const match = trimmed.match(regex);
      if (match) {
        return leading + formatter(match, lang) + trailing;
      }
    }
    return text;
  }

  function t(key, fallback = "", lang = currentLang) {
    const table = KEY_MESSAGES[lang] || KEY_MESSAGES.en;
    if (table && Object.prototype.hasOwnProperty.call(table, key)) {
      return table[key];
    }
    if (lang === "ja" && typeof chrome !== "undefined" && chrome.i18n?.getMessage) {
      const msg = chrome.i18n.getMessage(key);
      if (msg) return msg;
    }
    return fallback || translateText(fallback, lang) || key;
  }

  let currentMode = "auto";
  let currentLang = resolveLanguage("auto");
  let applying = false;
  let observer = null;
  let observedRoot = null;
  const listeners = new Set();

  const textOrigMap = new WeakMap();
  const textLastMap = new WeakMap();
  const attrOrigMap = new WeakMap();
  const attrLastMap = new WeakMap();

  function shouldSkipTextNode(node) {
    const parent = node?.parentElement;
    if (!parent) return true;
    if (SKIP_TAGS.has(parent.tagName)) return true;
    if (parent.hasAttribute("data-i18n")) return true;
    if (typeof parent.closest === "function" && parent.closest(SKIP_TEXT_SELECTORS)) return true;
    return false;
  }

  function translateTextNode(node, lang) {
    if (!node || node.nodeType !== 3) return;
    if (shouldSkipTextNode(node)) return;
    const current = node.nodeValue ?? "";
    const last = textLastMap.get(node);
    if (!textOrigMap.has(node) || (last !== undefined && current !== last)) {
      textOrigMap.set(node, current);
    }
    const orig = textOrigMap.get(node);
    if (typeof orig !== "string" || !orig.trim()) return;
    const next = lang === "ja" ? orig : translateText(orig, lang);
    textLastMap.set(node, next);
    if (current !== next) {
      node.nodeValue = next;
    }
  }

  function translateElementAttrs(el, lang) {
    if (!el || el.nodeType !== 1 || SKIP_TAGS.has(el.tagName)) return;
    let origs = attrOrigMap.get(el);
    let lasts = attrLastMap.get(el);
    if (!origs) {
      origs = Object.create(null);
      attrOrigMap.set(el, origs);
    }
    if (!lasts) {
      lasts = Object.create(null);
      attrLastMap.set(el, lasts);
    }
    for (const attr of TRANSLATABLE_ATTRS) {
      if (!el.hasAttribute(attr)) continue;
      const cur = el.getAttribute(attr) ?? "";
      if (!(attr in origs) || (attr in lasts && cur !== lasts[attr])) {
        origs[attr] = cur;
      }
      const orig = origs[attr];
      if (!orig || !orig.trim()) continue;
      const next = lang === "ja" ? orig : translateText(orig, lang);
      lasts[attr] = next;
      if (cur !== next) {
        el.setAttribute(attr, next);
      }
    }
  }

  function applyToSubtree(node, lang) {
    if (!node) return;
    if (node.nodeType === 3) {
      translateTextNode(node, lang);
      return;
    }
    if (node.nodeType !== 1) return;
    if (SKIP_TAGS.has(node.tagName)) return;
    translateElementAttrs(node, lang);
    if (node.hasAttribute("data-i18n")) {
      const key = node.getAttribute("data-i18n");
      const val = key ? t(key, "", lang) : "";
      if (val && node.textContent !== val) {
        node.textContent = val;
      }
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      applyToSubtree(child, lang);
    }
  }

  function applyToDocument(root = typeof document !== "undefined" ? document : null, lang = currentLang) {
    if (!root || applying) return;
    applying = true;
    try {
      const doc = root.nodeType === 9 ? root : root.ownerDocument || document;
      if (doc?.documentElement) {
        doc.documentElement.lang = lang;
      }
      if (doc?.title) {
        if (!textOrigMap.has(doc)) {
          textOrigMap.set(doc, doc.title);
        }
        const origTitle = textOrigMap.get(doc);
        const nextTitle = lang === "ja" ? origTitle : translateText(origTitle, lang);
        if (doc.title !== nextTitle) doc.title = nextTitle;
      }
      const target = root.nodeType === 9 ? root.body || root.documentElement : root;
      if (target) {
        applyToSubtree(target, lang);
      }
    } finally {
      applying = false;
    }
  }

  function observeDocument(root = typeof document !== "undefined" ? document.body : null) {
    if (!root || typeof MutationObserver === "undefined") return;
    if (observer && observedRoot === root) return;
    observer?.disconnect();
    observedRoot = root;
    observer = new MutationObserver((mutations) => {
      if (applying) return;
      applying = true;
      try {
        for (const m of mutations) {
          if (m.type === "characterData") {
            translateTextNode(m.target, currentLang);
          } else if (m.type === "attributes" && m.target?.nodeType === 1) {
            if (TRANSLATABLE_ATTRS.includes(m.attributeName)) {
              translateElementAttrs(m.target, currentLang);
            }
          } else if (m.type === "childList" && m.addedNodes?.length) {
            for (const added of m.addedNodes) {
              applyToSubtree(added, currentLang);
            }
          }
        }
      } finally {
        applying = false;
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: TRANSLATABLE_ATTRS
    });
  }

  function notifyListeners() {
    for (const fn of listeners) {
      try {
        fn({ mode: currentMode, lang: currentLang });
      } catch {
        // Ignore listener errors so other subscribers still update
      }
    }
  }

  function applyModeInternal(nextMode, shouldApply = true) {
    currentMode = normalizeLanguageMode(nextMode);
    currentLang = resolveLanguage(currentMode);
    if (shouldApply && typeof document !== "undefined") {
      applyToDocument(document, currentLang);
      observeDocument(document.body);
    }
    notifyListeners();
    return { mode: currentMode, lang: currentLang };
  }

  async function load() {
    let stored = "auto";
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local?.get) {
        const res = await chrome.storage.local.get(STORAGE_KEY);
        if (typeof res?.[STORAGE_KEY] === "string") {
          stored = res[STORAGE_KEY];
        }
      }
    } catch {
      stored = "auto";
    }
    return applyModeInternal(stored, true);
  }

  async function setMode(mode) {
    const normalized = normalizeLanguageMode(mode);
    const result = applyModeInternal(normalized, true);
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local?.set) {
        await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
      }
    } catch {
      // Best-effort persistence
    }
    return result;
  }

  function onChange(listener) {
    if (typeof listener !== "function") return () => {};
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  if (typeof chrome !== "undefined" && chrome.storage?.onChanged?.addListener) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== "local" || !(STORAGE_KEY in changes)) return;
      const next = normalizeLanguageMode(changes[STORAGE_KEY]?.newValue);
      if (next !== currentMode || resolveLanguage(next) !== currentLang) {
        applyModeInternal(next, true);
      }
    });
  }

  globalThis.GravityI18n = {
    STORAGE_KEY,
    SUPPORTED_MODES,
    KEY_MESSAGES,
    normalizeLanguageMode,
    resolveLanguage,
    getIntlLocale,
    getLanguageDisplayName,
    getMode: () => currentMode,
    getLanguage: () => currentLang,
    t,
    translateText,
    applyToDocument,
    observeDocument,
    load,
    setMode,
    onChange
  };
})();
