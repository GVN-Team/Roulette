// 画面のレイアウト(HTML)は、ここからJavaScriptで組み立てて表示する。
// 読み込み中は「読み込み中」「読み込み中.」「読み込み中..」「読み込み中…」を繰り返し表示する。

const FRAMES = ["読み込み中", "読み込み中.", "読み込み中..", "読み込み中…"];

// 要素の中に「読み込み中」のアニメーションを表示する。
// あとでその要素の textContent などで書き換えれば、アニメーションは自動で止まる。
export function showLoading(el){
  const s = document.createElement("span");
  let i = 0; s.textContent = FRAMES[0];
  const t = setInterval(() => { if (!s.isConnected) return clearInterval(t); i = (i + 1) % FRAMES.length; s.textContent = FRAMES[i]; }, 350);
  el.replaceChildren(s);
}

// この版の番号。管理画面(admin.html)と合っているか、起動時に確認する(片方だけ古いままだと、すぐ分かるように)
// サービスのアイコン(Discordは、形を確かめたもの。Chatterは、/chatter-icon.png)
const DISCORD_ICON = '<svg class="svc-ico" viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="5" fill="#5865F2"/><g transform="translate(3 3.3) scale(.75)" fill="#fff"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.4-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></g></svg>';
const CHATTER_ICON = '<img class="svc-ico" src="/chatter-icon.png" alt="">';
const DISCORD_ICON_L = DISCORD_ICON.replace('class="svc-ico"', 'width="36" height="36" style="flex:none;border-radius:9px"');
export const LAYOUT_VERSION = 18;

// 画面で使う小さなアイコン(線の絵)
const svg = (d) => '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
export const ICONS = {
  edit: svg('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>'),
  trash: svg('<path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5h0a1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  mail: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  qr: svg('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M6 6h1M17 6h1M6 17h1M14 14h3v3M20 14v1M14 20h1M17 20h4v1M20 17v1"/>'),
  download: svg('<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>'),
};

function mount(html){
  const app = document.getElementById("app");
  app.innerHTML = html;   // 固定のレイアウトだけ(利用者が入力した内容は入れない)
}

export function buildPublic(){
  mount(`
<header class="brand"><a class="home" href="/" aria-label="Rouletterのホームへ"><img src="/favicon.svg" alt=""><div><h1>Rouletter</h1><div class="kana">ルーレッター</div></div></a><button class="qrbtn hide" id="setBtn" aria-label="設定">${ICONS.gear}</button><button class="qrbtn hide" id="dmBtn" aria-label="DMとお問い合わせ">${ICONS.mail}<span class="dmbadge hide" id="dmBadge"></span></button><button class="qrbtn" id="qrBtn" aria-label="QRコードを表示" aria-haspopup="dialog">${ICONS.qr}</button></header>

<div class="qr-back hide" id="qrBack"></div>
<div class="qr-sheet hide" id="qrSheet" role="dialog" aria-modal="true" aria-labelledby="qrTitle">
<div class="qr-head"><b id="qrTitle">QRコード</b><button class="sub" id="qrClose" aria-label="閉じる">✕</button></div>
<div class="qrbox" id="qrBox"></div>
<div class="qr-url" id="qrUrl"></div>
<button class="ibtn" id="qrSave">${ICONS.download}<span>保存</span></button>
<div class="msg" id="qrMsg"></div>
</div>

<div id="vioBanner" class="vio hide"></div>
<div class="screen hide" id="dmSheet" role="dialog" aria-modal="true" aria-labelledby="dmTitle">
<div class="screen-bar"><button class="sub" id="dmClose" aria-label="戻る">← 戻る</button><b id="dmTitle">公式DM</b><div class="dm-tabs" id="dmTabs"><button data-tab="all" class="on">すべて</button><button data-tab="ann">お知らせ</button><button data-tab="mine">あなた宛て</button></div></div>
<div class="screen-body">
<div id="dmList"></div>
<h3 class="dm-h">お問い合わせ</h3>
<textarea id="inqText" maxlength="1000" placeholder="運営への質問・ご要望(1000文字まで)" style="min-height:110px"></textarea>
<button id="inqSend" style="margin-top:8px">送信する</button>
<div class="msg" id="inqMsg"></div>
</div>
</div>
<div class="screen hide" id="setSheet" role="dialog" aria-modal="true" aria-labelledby="setTitle">
<div class="screen-bar"><button class="sub" id="setClose" aria-label="戻る">← 戻る</button><b id="setTitle">設定</b></div>
<div class="screen-body">
<h3 class="dm-h">アカウント</h3>
<div class="set-row"><span>アカウントの状態</span><b id="setStatus">読み込み中…</b></div>
<div class="sub-t" id="setStatusNote" style="margin:6px 0 12px"></div>
<div class="set-row"><span class="set-name">${DISCORD_ICON}Discord</span><b id="setDiscord">-</b></div>
<div class="set-btns"><button class="sub" id="setDiscordChange">連携アカウントを変更</button><button class="sub" id="setDiscordRe">再認証</button></div>
<div class="set-row"><span class="set-name">${CHATTER_ICON}Chatter</span><b id="setChatter">-</b></div>
<div class="set-btns"><button class="sub" id="setChatterChange">連携アカウントを変更</button></div>
<div class="set-row"><span>文字の大きさ(公式DM)</span><b id="setFs">中</b></div>
<div class="set-btns"><button class="sub" id="fsS">小</button><button class="sub" id="fsM">中</button><button class="sub" id="fsL">大</button></div>
<div class="set-row"><span>サーバーへの自動参加</span><b id="setRejoin">-</b></div>
<div class="sub-t" style="margin-top:6px">変更しても、応募と違反点数はそのままです。変更は、1時間に1回までです。「再認証」は、サーバーから抜けたときに参加し直せるように、Discordの許可を取り直します。</div>
<div class="msg" id="setMsg"></div>
<h3 class="dm-h">そのほか</h3>
<a href="/terms.html" target="_blank" rel="noopener">規約</a>
</div>
</div>

<section class="box" id="eventBox">
<a id="backLink" href="/" class="hide" style="display:inline-block;margin-bottom:8px;font-size:14px">← イベント一覧へ</a>
<h2 id="evTitle"></h2>
<div id="evDesc"></div>
<div id="quota" class="msg ok hide"></div>
<div class="msg err" id="evErr"></div>
</section>

<section class="box hide" id="notifyBox">
<h2>お知らせ通知</h2>
<p id="notifyText" style="margin:0;color:var(--sub)"></p>
<button id="notifyBtn" class="sub" style="margin-top:12px"></button>
<div class="msg" id="notifyMsg"></div>
</section>

<div id="body" class="hide">
<section class="box">
<h2>無料で応募する条件</h2>
<ol>
<li><a href="https://www.tiktok.com/@gvn.nanani?_r=1&_t=ZS-9C0K48dOM8T" target="_blank" rel="noopener">TikTok</a>をフォローする</li>
<li>投稿されている全ての動画にいいねする</li>
<li>投稿されている全ての動画を保存する</li>
<li><a href="https://discord.gg/ZwSvnS6H5d" target="_blank" rel="noopener">Discordサーバー</a>に参加する</li>
<li><a href="https://gvn-org-chat.onrender.com" target="_blank" rel="noopener">Chatter</a>に登録する(ゲストアカウントは不可。通常のアカウントを作ってください)</li>
</ol>
</section>

<section class="box">
<h2>有料で応募する</h2>
<p style="margin:0">1回 <span class="price">50円</span>。無料の条件は不要です。支払い方法は<a href="https://www.tiktok.com/@gvn.nanani?_r=1&_t=ZS-9C0K48dOM8T" target="_blank" rel="noopener">TikTokのDM</a>で案内します。</p>
</section>

<section class="box" id="loginBox">
<h2>応募する</h2>
<p style="margin:0 0 4px">Googleアカウントでログインしてください。</p>
<button id="loginBtn">Googleでログイン</button>
<div class="msg err" id="loginErr"></div>
</section>

<section class="box hide" id="formBox">
<div class="row"><span id="who" style="color:var(--sub);font-size:14px"></span><button class="sub" id="logoutBtn">ログアウト</button></div>
<div id="discordArea" class="hide">
<div style="display:flex;align-items:center;gap:10px;margin-top:14px">${DISCORD_ICON_L}<p style="margin:0;font-weight:700">認証 1/2:Discordで認証してください</p></div>
<small>指定のDiscordサーバーに参加しているか確認します。</small>
<button id="discordBtn">Discordで認証する</button>
<small>サーバーに参加していない場合は自動で参加されます(応募の期間中にサーバーから抜けた場合も、自動で参加し直します)</small>
</div>
<div id="chatterArea" class="hide">
<div style="display:flex;align-items:center;gap:10px;margin-top:14px"><img src="/chatter-icon.png" alt="" width="36" height="36" style="border-radius:9px;flex:none"><p style="margin:0;font-weight:700">認証 2/2:Chatterで認証してください</p></div>
<small>Chatterに登録した、通常のアカウント(ゲストは不可)かを確認します。まだ登録していない場合は、先に<a href="https://gvn-org-chat.onrender.com" target="_blank" rel="noopener">Chatterに登録</a>してください。</small>
<button id="chatterBtn">Chatterで認証する</button>
</div>
<div id="doneArea" class="hide">
<p style="margin:14px 0 4px;font-weight:700" id="doneText"></p>
<small id="doneSub"></small>
<button id="editBtn" class="sub" style="margin-top:12px">名前・連絡先を編集する</button>
</div>
<div id="formArea" class="hide">
<label for="name">応募者名</label>
<input id="name" maxlength="30" autocomplete="off">
<small>偽名でもOKです。公開される名前になります(30文字まで)。</small>
<label for="recv">連絡の受け取り方法</label>
<select id="recv"><option value="discord">Discord</option><option value="chatter">Chatter</option></select>
<small>当選したときの連絡を、どちらで受け取るかを選びます。サイトの公式DMにも届きます。</small>
<label for="roleTarget">当選したときの、ロールの付与先</label>
<select id="roleTarget"><option value="discord">Discord</option><option value="chatter">Chatter</option></select>
<div id="pwBox" class="hide">
<label for="entryPw">パスワード</label>
<input id="entryPw" type="password" autocomplete="off" maxlength="64" placeholder="応募に必要なパスワード">
<small>このイベントは、パスワードが合っている人だけが応募できます。パスワードは、運営からの案内をご覧ください。</small>
</div>
<small>応募すると、<a href="/terms.html" target="_blank" rel="noopener">規約</a>(Discordの連携を解除した場合の扱いを含みます)に同意したものとみなします。</small>
<button id="submitBtn">この内容で応募する</button>
<button id="cancelBtn" class="sub hide" style="margin-top:10px">キャンセル</button>
</div>
<div class="msg" id="msg"></div>
</section>
</div>
`);
  showLoading(document.getElementById("evTitle"));
}

export function buildAdmin(){
  mount(`
<header class="brand" id="brand"><img src="/favicon.svg" alt=""><div><h1>Rouletter 管理画面</h1><div class="kana">ルーレッター</div></div></header>

<section class="box" id="loginBox">
<p style="margin:0 0 10px">管理者パスワードを入力してください。</p>
<div class="row"><input type="password" id="pw" autocomplete="current-password" style="flex:1;min-width:0"><button id="loginBtn">ログイン</button></div>
<div class="msg err" id="loginErr"></div>
</section>

<div id="adminArea" class="hide">
<header class="topbar">
<button class="hamb" id="menuBtn" aria-label="メニューを開く" aria-expanded="false" aria-controls="drawer"><span></span><span></span><span></span></button>
<div class="tb-title" id="viewTitle"></div>
</header>

<div id="drawerBack" class="drawer-back hide"></div>
<nav class="drawer" id="drawer" aria-label="管理メニュー" aria-hidden="true">
<div class="drawer-head"><img src="/favicon.svg" alt=""><b>Rouletter 管理画面</b><button class="sub" id="menuClose" aria-label="メニューを閉じる">✕</button></div>
<a href="#events" data-view="events">イベント設定<span class="nav-note" id="evSum"></span></a>
<a href="#link" data-view="link">リンクと開催状態<span class="nav-note" id="linkSum"></span></a>
<a href="#limit" data-view="limit">無料の参加人数<span class="nav-note" id="limSum"></span></a>
<a href="#roulette" data-view="roulette">ルーレット抽選</a>
<a href="#entries" data-view="entries">応募者<span class="nav-note"><span id="count">0</span>人</span></a>
<a href="#history" data-view="history">当選履歴<span class="nav-note" id="histSum"></span></a>
<a href="#winmail" data-view="winmail">当選メール</a>
<a href="#winrole" data-view="winrole">当選ロール</a>
<a href="#ads" data-view="ads">広告</a>
<a href="#memberwatch" data-view="memberwatch">サーバー監視</a>
<a href="#blacklist" data-view="blacklist">ブラックリスト</a>
<a href="#inbox" data-view="inbox">お問い合わせ<span class="nav-note" id="inbSum"></span></a>
<a href="#push" data-view="push">お知らせ通知<span class="nav-note" id="pushSum"></span></a>
<div class="drawer-foot"><span class="sub-t" id="who"></span><button class="sub" id="logoutBtn">ログアウト</button></div>
</nav>

<div id="sheetBack" class="drawer-back hide"></div>
<div class="sheet hide" id="evPanel" role="dialog" aria-modal="true" aria-labelledby="evPanelTitle">
<div class="sheet-in">
<div class="sheet-head"><b id="evPanelTitle">イベント一覧</b><button class="sub" id="evPanelClose" aria-label="閉じる">✕</button></div>
<div id="evPanelList"></div>
<div style="margin-top:12px">
<button class="sub ibtn" id="evPanelAddBtn">${ICONS.plus}<span>追加</span></button>
<div id="evPanelAddForm" class="hide" style="margin-top:8px">
<input type="text" id="evPanelName" maxlength="60" placeholder="イベント名" enterkeyhint="done">
<select id="evPanelKind" style="width:100%;margin-top:8px"><option value="free">無料(誰でも応募できる)</option><option value="paid">有料(パスワードが必要)</option></select>
<input type="text" id="evPanelPw" class="hide" maxlength="64" autocomplete="off" placeholder="パスワード(4〜64文字)" style="margin-top:8px">
<label class="chk"><input type="checkbox" id="evPanelNotify"><span class="box" aria-hidden="true"></span><span>追加したら、通知を送る</span></label>
<div class="row" style="margin-top:10px"><button id="evPanelAddOk">追加する</button><button class="sub" id="evPanelAddCancel">キャンセル</button></div>
<div class="sub-t" style="margin-top:8px">リンクは自動で作られます。あとから「編集」で変えられます。</div>
</div>
</div>
<div class="msg" id="evPanelMsg"></div>
</div>
</div>

<div class="box" id="evBar">
<div class="sub-t" style="margin-bottom:6px">対象のイベント</div>
<div class="row" style="flex-wrap:nowrap"><select id="evSel" style="flex:1;min-width:0"></select><button class="sub ibtn" id="evEditBtn" aria-haspopup="dialog">${ICONS.edit}<span>編集</span></button></div>
<div class="msg" id="evMsg"></div>
</div>

<section class="box view hide" id="view-events">
<div id="descBody" class="hide">
<div class="sub-t" style="margin-bottom:4px">選択中のイベントの説明文</div>
<div style="font-weight:700;margin-bottom:8px;word-break:break-all" id="descFor"></div>
<textarea id="evDesc" placeholder="# 見出し&#10;**太字** や {{太字}}&#10;{表示する文字,link=https://example.com}"></textarea>
<div class="sub-t">書き方:行頭の # / ## / ### で大きい見出し、**文字** か {{文字}} で太字、{表示する文字,link=URL} でリンク</div>
<div class="prev" id="evPrev"></div>
<div class="row" style="margin-top:10px"><button id="descSaveBtn">説明文を保存</button></div>
<div class="msg" id="descMsg"></div>
</div>
<div class="noev sub-t hide">イベントがありません。上の「編集」ボタンから、イベントを追加してください。</div>
</section>

<section class="box view hide" id="view-link">
<div id="evInfo" class="hide">
<div class="linkbox" id="evLink"></div>
<div class="row"><button class="sub" id="copyBtn">リンクをコピー</button><button class="sub" id="toggleEvBtn"></button></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベント設定」から追加してください。</div>
</section>

<section class="box view hide" id="view-limit">
<div id="limitBody" class="hide">
<div class="row"><select id="limMode"><option value="unlimited">無制限</option><option value="limit">制限</option></select>
<input type="text" id="limNum" class="hide" inputmode="numeric" enterkeyhint="done" placeholder="人数を入力してEnter" style="width:190px"></div>
<div class="sub-t" id="limInfo" style="margin-top:4px"></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベント設定」から追加してください。</div>
</section>

<section class="box view hide" id="view-roulette">
<div id="rouletteBody" class="hide">
<div class="tickets">
<div class="trow"><span class="tname">無料</span><span class="tcnt" id="cntFree">0人</span><span class="tx">×</span><input type="number" id="wFree" value="1" min="0" step="1" inputmode="numeric" aria-label="無料の1人あたりの口数"><span class="tx">口</span><span class="tx">=</span><b class="ttot" id="totFree">0口</b></div>
<div class="trow"><span class="tname">有料</span><span class="tcnt" id="cntPaid">0人</span><span class="tx">×</span><input type="number" id="wPaid" value="1" min="0" step="1" inputmode="numeric" aria-label="有料の1人あたりの口数"><span class="tx">口</span><span class="tx">=</span><b class="ttot" id="totPaid">0口</b></div>
<div class="sub-t" id="totAll" style="margin-top:6px"></div>
</div>
<div class="stage"><div class="pin"></div><canvas id="wheel" width="680" height="680"></canvas></div>
<div class="winner" id="winner"></div>
<div style="text-align:center" id="winnerLink"></div>
<div class="row" style="justify-content:center;margin-top:10px"><button id="spinBtn">ルーレットを回す</button></div>
<div class="msg" id="spinMsg"></div>
<div class="sub-t" style="margin-top:6px">当選者を除いて回したいときは、応募者一覧でその人の区分を「除外」にしてください。</div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベント設定」から追加してください。</div>
</section>

<section class="box view hide" id="view-entries">
<div id="entriesBody" class="hide">
<div class="searchbox"><input type="search" id="entSearch" placeholder="名前で検索(@から始めるとTikTokのIDで検索)" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="応募者を検索"></div>
<div class="sub-t" id="entSearchInfo" style="margin:6px 0 4px"></div>
<div id="list"></div>
<div class="msg err" id="listErr"></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベント設定」から追加してください。</div>
</section>

<section class="box view hide" id="view-history">
<div id="histBody" class="hide"><div id="hist"></div></div>
<div class="noev sub-t hide">イベントがありません。「イベント設定」から追加してください。</div>
</section>

<section class="box view hide" id="view-ads">
<div class="sub-t" style="margin-bottom:8px">応募ページの下に表示する広告です。URLは https:// で始めてください。</div>
<input id="adTitle" placeholder="サイトの名前" maxlength="50" style="width:100%;margin-bottom:8px">
<input id="adDesc" placeholder="説明(省略できます)" maxlength="100" style="width:100%;margin-bottom:8px">
<input id="adUrl" type="url" placeholder="サイトのURL" style="width:100%;margin-bottom:8px">
<input id="adImage" type="url" placeholder="画像のURL(省略可・16:9推奨)" style="width:100%;margin-bottom:8px">
<button id="adAdd">追加する</button>
<div class="msg" id="adMsg"></div>
<div id="adList"></div>
</section>

<section class="box view hide" id="view-blacklist">
<div class="sub-t" style="margin-bottom:8px">Discordの連携を、合計5回解除した人です。登録されると、二度と応募できません。誤りの場合は、「解除する」で外せます(連携解除の回数も0に戻ります)。</div>
<div class="sub-t" id="blInfo" style="margin-bottom:8px"></div>
<div id="blList"></div>
<div class="msg err" id="blErr"></div>
</section>

<section class="box view hide" id="view-memberwatch">
<div class="sub-t" style="margin-bottom:8px">Discordで認証した人が、サーバーから抜けていないかを10分ごとに確認し、抜けていたら自動で参加し直させます。本人がDiscordで許可した「サーバーに参加させる」の許可を使います。</div>
<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="mwOn"> サーバーから抜けた人を、自動で追加し直す</label>
<label for="mwMax" style="display:block">追加し直す回数の上限(1人あたり)</label>
<input type="number" id="mwMax" min="1" max="10" value="3" style="width:96px">
<div class="sub-t" style="margin:6px 0 8px">上限を超えたら、その人はもう追加し直しません(何度も抜ける人を、引き戻し続けないためです)。BANされている人や、Discordの許可を取り消した人は、追加し直せません。この機能をオンにしたあとに認証した人が対象です。</div>
<button id="mwSave">保存する</button>
<div class="msg" id="mwMsg"></div>
<div class="sub-t" id="mwStat" style="margin-top:8px"></div>
<div class="sub-t" id="mwCount" style="margin-top:4px"></div>
<button class="sub" id="mwRun" style="margin-top:8px">今すぐ確認する</button>
<div class="sub-t" id="mwNotes" style="margin-top:8px;white-space:pre-wrap"></div>
<div class="sub-t" style="margin-top:18px;font-weight:700">他のサーバーへの一括追加(/add)</div>
<div class="sub-t" style="margin-top:4px">Discordで「/add」を実行すると、認証済みの人を、そのサーバーに全員追加します(許可証がある人だけ。1分に最大10人ずつ)。使えるのは、Workerの変数 <code>ADD_ADMIN_IDS</code> に入れたDiscordのユーザーIDの人だけです。</div>
<button class="sub" id="addReg" style="margin-top:8px">/add コマンドを登録する</button>
<div class="sub-t" id="addNote" style="margin-top:6px;white-space:pre-wrap"></div>
</section>

<section class="box view hide" id="view-winrole">
<div class="sub-t" style="margin-bottom:8px">当選した人に、Discordのロールを自動で付けます(付け外しをするのは、認証bot「Verify Checker」です)。応募のときに、ロールの付与先で「Discord」を選んだ人だけが対象です(Chatterのロールは、準備ができてから)。</div>
<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="wrOn"> 当選したらロールを付ける</label>
<label for="wrRole">付けるロール</label>
<select id="wrRole" style="width:100%"></select>
<label for="wrDays" style="display:block;margin-top:10px">外すまでの期間(日)</label>
<input type="number" id="wrDays" min="0" max="365" value="0" style="width:96px">
<div class="sub-t" style="margin:6px 0 8px">0にすると、外しません(ずっと付いたままです)。同じ人がまた当選したら、外す日が延びます。</div>
<button id="wrSave">保存する</button>
<div class="msg" id="wrMsg"></div>
</section>

<section class="box view hide" id="view-winmail">
<div class="sub-t" style="margin-bottom:8px">当選したとき、サイトの公式DMに自動で送る文章です。受け取り方法がDiscordの人には、DiscordのDMにも送ります。</div>
<label for="wmTarget">対象</label>
<select id="wmTarget" style="width:100%;margin-bottom:8px"></select>
<div class="sub-t" style="margin-bottom:8px">イベントごとの文章を保存すると、そのイベントの当選ではそちらが使われます。空にして保存すると、共通の文章に戻ります。</div>
<label style="display:flex;gap:8px;align-items:center;margin-bottom:8px"><input type="checkbox" id="wmOn"> 当選したら自動で送る</label>
<textarea id="wmText" maxlength="1000" placeholder="例: {名前} さん、{イベント} に当選しました!おめでとうございます🎉" style="min-height:140px;width:100%"></textarea>
<div class="sub-t" style="margin:6px 0 8px">使える言葉: <code>{名前}</code>(当選者の名前)、<code>{イベント}</code>(イベント名)。1000文字まで。</div>
<button id="wmSave">保存する</button>
<div class="msg" id="wmMsg"></div>
</section>

<section class="box view hide" id="view-inbox">
<div class="sub-t" id="inbInfo" style="margin-bottom:8px"></div>
<div id="inbList"></div>
<div class="msg err" id="inbErr"></div>
</section>

<section class="box view hide" id="view-push">
<div class="sub-t" id="pushCount" style="margin-bottom:8px">登録者数を確認中…</div>
<input type="text" id="pushTitle" maxlength="60" placeholder="タイトル(60文字まで)">
<textarea id="pushBody" maxlength="200" placeholder="本文(200文字まで)" style="min-height:80px;margin-top:8px"></textarea>
<div class="row" style="margin-top:8px"><span class="sub-t">タップしたときに開くページ:</span>
<select id="pushLink"><option value="top">トップページ</option><option value="event">選択中のイベント</option></select></div>
<div class="row" style="margin-top:10px"><button id="pushSend">通知を送る</button></div>
<div class="msg" id="pushMsg"></div>
</section>
</div>
`);
}
