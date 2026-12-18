# 認証bot(verify-bot)

`/verify role:(ロール)` で「認証」パネルを設置し、ボタンを押した人にそのロールを付与するbot。
Cloudflare Worker で動く。**Roulette GVN の Worker(roulette-api)とは別のWorker・別のDiscordアプリ**。

## パネルの記憶(再起動しても使える理由)
パネルの情報は、ボタンの `custom_id`(`verify:ロールID`)として Discord 側のメッセージに入っている。
Worker には保存先が無く、再デプロイしても、前に設置したパネルがそのまま使える。
(パネルは消さない限り残る。ロールを消した場合は、パネルを作り直す。)

## セットアップ(最初の1回)
1. Developer Portal で「New Application」を作る(名前は自由)。
2. 「General Information」の **Application ID** と **Public Key** を控える。
3. 「Bot」タブで「Reset Token」→ トークンを控える(人に見せない)。
4. このフォルダを、新しいCloudflare Worker(名前 `verify-bot`)としてデプロイ。
5. Workerの「変数とシークレット」に追加:
   - 変数: `DISCORD_APP_ID`(= Application ID)、`DISCORD_PUBLIC_KEY`(= Public Key)
   - シークレット: `DISCORD_BOT_TOKEN`、`SETUP_KEY`(好きな合言葉)
6. Developer Portal の「General Information」→ **Interactions Endpoint URL** に
   `https://verify-bot.○○.workers.dev/interactions` を入れて保存(接続確認が通れば成功)。
7. コマンドを登録(ブラウザで1回開く): `https://verify-bot.○○.workers.dev/register?key=SETUP_KEY`
   → `200` と出れば成功。
8. サーバーに追加(権限は「ロールの管理」だけ):
   `https://discord.com/oauth2/authorize?client_id=Application ID&permissions=268435456&integration_type=0&scope=bot%20applications.commands`
9. サーバー設定 → ロール で、**ボットのロールを、付与したいロールより上**に移動する(これをしないと403で付与できない)。

## 当選ロールの自動付与(Roulette GVN と連携するとき)
Roulette GVN の Worker から、ロールの付け外しを頼まれる窓口(`/api/role/…`)がある。
- 認証botのWorkerに追加: 変数 `GUILD_ID`(ロールを付けるサーバーのID)、シークレット `ROLE_API_KEY`(好きな長い合言葉)。
- Roulette GVN のWorkerにも追加: 変数 `VERIFY_BOT_URL`(認証botのWorkerのURL。末尾に `/` なし)、シークレット `ROLE_API_KEY`(**認証botと同じ合言葉**)。
- 合言葉が合わない呼び出しは、すべて断る。付けられるのは `GUILD_ID` のサーバーだけ。

## 使い方
- 設置したいチャンネルで `/verify role:○○`(「ロールの管理」権限がある人だけ使える)。
- 色(省略できる。省略すると緑):
  - `button_color` … ボタンの色。**青・グレー・緑・赤の4色から選ぶ**(Discordの決まりで、ボタンは好きな色にできない)。
  - `label_color` … パネルの横線の色。`#57F287` のようなカラーコードで指定できる(`#` は付けても付けなくてもよい)。
  - ※ Discordのオプション名には「.」が使えないため、`button.color` ではなく `button_color`。
- コマンドの内容を変えたときは、`/register?key=合言葉` をもう一度開いて登録し直す。
- 管理者権限を持つロール・@everyone・ボット管理のロールは、安全のため選べない。
