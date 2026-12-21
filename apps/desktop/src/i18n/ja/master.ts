// Japanese for the Master (docs/specs/master/overview.md), keyed by the English text as the code writes it.
export const MASTER: Record<string, string> = {
  // components/master/AccessRequestRow.tsx
  '{name} on {source} asks to use {master}': '{source} の {name} さんが {master} の利用を申請しています',
  Allow: '許可',
  Decline: '断る',

  // components/master/MasterAvatar.tsx
  'Waiting on you': 'あなたの対応待ち',

  // components/master/MasterChatHeader.tsx
  'from {chat}': '「{chat}」から',
  'a chat that is gone': '削除されたスレッド',
  'from {source}': '{source} から',
  'asked by {name}': '{name} さんの依頼',
  'A new chat with {name}': '{name} と新しいチャット',
  'The chat did not open': 'チャットを開けませんでした',
  'New chat': '新しいチャット',

  // components/master/MasterSettingsDialog.tsx
  'Master settings': 'マスターの設定',
  Avatar: 'アバター',
  'Empty: the agent’s default.': '空欄ならエージェントの既定',
  'Permission mode': '権限モード',

  // components/master/MasterPage.tsx
  '{n} min ago': '{n} 分前',
  '{n} h ago': '{n} 時間前',
  'Close Master': 'マスターを閉じる',
  'This computer has no Master.': 'このコンピューターにはマスターがいません。',

  // components/settings/MasterPane.tsx
  'In Discord, turn on Developer Mode (Settings → Advanced), then right-click your name and choose Copy User ID.':
    'Discord で開発者モード（設定 → 詳細設定）をオンにし、自分の名前を右クリックして「ユーザー ID をコピー」を選びます。',
  'In Slack, open your profile, choose ⋮ and Copy member ID.': 'Slack で自分のプロフィールを開き、⋮ から「メンバー ID をコピー」を選びます。',
  'Your GitHub login, as in github.com/<login>.': 'GitHub のログイン名（github.com/<login> の部分）です。',
  'In Linear, open your profile; the id is in the URL after /profiles/.': 'Linear で自分のプロフィールを開くと、URL の /profiles/ の後が ID です。',
  'Offline, retrying': 'オフライン（再接続中）',
  'Refused: pair again': '拒否されました。もう一度ペアリングしてください',
  'Not paired': '未ペアリング',
  Relay: 'リレー',
  'Worker URL': 'Worker の URL',
  'Host id': 'ホスト ID',
  'Last hello': '最後の接続',
  'Not yet': 'まだありません',
  'Next try': '次の再接続',
  Unpair: 'ペアリング解除',
  'Worker URL, https://zomfy-relay.<you>.workers.dev': 'Worker の URL（https://zomfy-relay.<you>.workers.dev）',
  'Setup code': 'セットアップコード',
  Pair: 'ペアリング',
  'Deploy to Cloudflare': 'Cloudflare にデプロイ',
  'the guide': '手順',
  'Interactions endpoint URL': 'Interactions Endpoint URL',
  Webhooks: 'Webhook',
  Sources: 'ソース',
  Configured: '設定済み',
  'Not configured': '未設定',
  'No relay': 'リレーなし',
  'Setup steps': '設定手順',
  'Your id (the owner)': 'あなたの ID（オーナー）',
  'Your {source} id': 'あなたの {source} の ID',
  Owner: 'オーナー',
  Member: 'メンバー',
  'Their id': '相手の ID',
  'Name (optional)': '名前（任意）',
  'Open INSTRUCTIONS.md': 'INSTRUCTIONS.md を開く',
  'Open MEMORY.md': 'MEMORY.md を開く',
  'Open home folder': 'ホームフォルダーを開く',
  'Who can ask': '依頼できる人',
  'Only you and the people listed here can start or steer the Master from a source. Others are told to ask you, and may send an access request.':
    'ソースからマスターに依頼・指示できるのは、あなたとここに載っている人だけです。それ以外の人にはあなたに頼むよう案内され、利用申請を送れます。',
  'Access requests': '利用申請',
  'Schedules and triggers': 'スケジュールとトリガー',
  'A paused Master takes no new requests; turns already running go on.': '一時停止中のマスターは新しい依頼を受け付けません。実行中のターンは続きます。',

  // components/automations/AutomationsPage.tsx (Master triggers)
  Webhook: 'Webhook',
  'any event': 'すべてのイベント',
  'On {source}: {kinds}': '{source}：{kinds}',

  // components/master/MasterNoticeRow.tsx
  'Webhook {hook} refused {n} calls in 10 minutes': 'Webhook {hook} が 10 分間に {n} 件の呼び出しを拒否しました',
  'Webhook {hook} reached its run cap': 'Webhook {hook} が実行回数の上限に達しました',

  // components/automations/AutomationEditorDialog.tsx (the Master's automation)
  'Edit schedule': 'スケジュールを編集',
  'Edit trigger': 'トリガーを編集',
  'New schedule': '新しいスケジュール',
  'New trigger': '新しいトリガー',
  'Pick the chat it continues.': '続けるチャットを選んでください。',
  'Name the place results go to.': '結果の送り先を指定してください。',
  'Create a webhook URL first.': '先に Webhook URL を作成してください。',

  // components/automations/MasterAutomationFields.tsx
  'Runs in': '実行先',
  'A new chat each run': '毎回新しいチャット',
  'One chat, continued': '1 つのチャットを継続',
  'Results go to': '結果の送り先',
  'Its chat': 'そのチャット',
  'The thread it runs for': '実行のきっかけになったスレッド',
  Nowhere: 'どこにも送らない',
  'A place': '指定の場所',
  Chat: 'チャット',
  'Pick a chat': 'チャットを選択',
  Place: '場所',
  'A Discord or Slack channel, or a Linear issue, as a ref.': 'Discord・Slack のチャンネル、または Linear の課題を ref で指定します。',
  Events: 'イベント',
  'None ticked means any of them.': '何も選ばなければすべてのイベントが対象です。',
  Places: '場所',
  'Refs, one per line, such as {example}. None means anywhere.': '1 行に 1 つの ref（例：{example}）。空ならどこでも対象です。',
  'Only from': '対象の人',
  "People's ids in the source, separated by commas. Empty means anyone who can ask.":
    'ソースでの ID をカンマ区切りで。空なら依頼できる人すべてが対象です。',
  'Text contains': '含むテキスト',
  'Only events whose text contains this, in any case.': 'テキストにこれを含むイベントだけが対象です（大文字・小文字は区別しません）。',
  'The relay answered without a webhook URL.': 'リレーが Webhook URL を返しませんでした。',
  'Webhook URL': 'Webhook URL',
  Key: 'キー',
  'The key is shown only now. Send it as a Bearer token, or add it to the URL as /<key>.':
    'キーが表示されるのは今だけです。Bearer トークンとして送るか、URL の末尾に /<key> として付けてください。',
  'Create webhook URL': 'Webhook URL を作成',
  'Each trigger gets a URL of its own from your relay.': 'トリガーごとにリレーから専用の URL が発行されます。',

  // components/settings/MasterPane.tsx (B2)
  'Event Subscriptions request URL': 'Event Subscriptions の Request URL',
  'Interactivity request URL': 'Interactivity の Request URL',
  'GitHub App webhook URL': 'GitHub App の Webhook URL',
  'Linear webhook URL': 'Linear の Webhook URL',
  'Find a member by name': '名前でメンバーを検索',
  'Finding…': '検索中…',
  'Nobody found.': '見つかりませんでした。',
  'Runs in the Master’s home, on this computer while Zomfy runs. A trigger needs the relay.':
    'マスターのホームで、Zomfy が動いている間このコンピューターで実行されます。トリガーにはリレーが必要です。',
  Untitled: '無題',
  Master: 'マスター'
}
