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

function mount(html){
  const app = document.getElementById("app");
  app.innerHTML = html;   // 固定のレイアウトだけ(利用者が入力した内容は入れない)
}

export function buildPublic(){
  mount(`
<header class="brand"><img src="/favicon.svg" alt=""><div><h1>Rouletter</h1><div class="kana">ルーレッター</div></div></header>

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
<p style="margin:14px 0 4px;font-weight:700">認証 1/2:Discordで認証してください</p>
<small>指定のDiscordサーバーに参加しているか確認します。参加していない場合は、先に<a href="https://discord.gg/ZwSvnS6H5d" target="_blank" rel="noopener">サーバーに参加</a>してください。</small>
<button id="discordBtn">Discordで認証する</button>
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
<label for="contact">連絡先</label>
<input id="contact" maxlength="100" autocomplete="off" placeholder="メールアドレス または TikTokのID">
<small>TikTokのIDは「@」より後ろの部分だけを入力してください。</small>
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
<a href="#events" data-view="events">イベントの選択・作成<span class="nav-note" id="evSum"></span></a>
<a href="#link" data-view="link">リンクと開催状態<span class="nav-note" id="linkSum"></span></a>
<a href="#limit" data-view="limit">無料の参加人数<span class="nav-note" id="limSum"></span></a>
<a href="#roulette" data-view="roulette">ルーレット抽選</a>
<a href="#entries" data-view="entries">応募者<span class="nav-note"><span id="count">0</span>人</span></a>
<a href="#history" data-view="history">当選履歴<span class="nav-note" id="histSum"></span></a>
<a href="#push" data-view="push">お知らせ通知<span class="nav-note" id="pushSum"></span></a>
<div class="drawer-foot"><span class="sub-t" id="who"></span><button class="sub" id="logoutBtn">ログアウト</button></div>
</nav>

<div class="box" id="evBar">
<div class="sub-t" style="margin-bottom:6px">対象のイベント</div>
<select id="evSel" style="width:100%"></select>
<div class="msg" id="evMsg"></div>
</div>

<section class="box view hide" id="view-events">
<div class="row"><button class="sub" id="newEvBtn">+ 新しいイベント</button><button class="sub hide" id="editEvBtn">選んだイベントのタイトル・説明文を編集</button></div>
<div id="evForm" class="hide" style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
<label class="sub-t" for="evTitle">タイトル</label>
<input type="text" id="evTitle" maxlength="60">
<label class="sub-t" for="evDesc" style="display:block;margin-top:10px">説明文</label>
<textarea id="evDesc" placeholder="# 見出し&#10;**太字** や {{太字}}&#10;{表示する文字,link=https://example.com}"></textarea>
<div class="sub-t">書き方:行頭の # / ## / ### で大きい見出し、**文字** か {{文字}} で太字、{表示する文字,link=URL} でリンク</div>
<div class="prev" id="evPrev"></div>
<div id="slugBox" style="margin-top:10px">
<span class="sub-t">リンクの種類:</span>
<label class="r"><input type="radio" name="lt" value="random" checked>ランダム</label>
<label class="r"><input type="radio" name="lt" value="custom">指定</label>
<input type="text" id="evSlug" class="hide" maxlength="40" placeholder="英数字 - _ のみ(例: summer2026)" style="margin-top:6px">
<div style="margin-top:10px"><label class="r"><input type="checkbox" id="evNotify">作成したら、通知を送る</label></div>
</div>
<div class="row" style="margin-top:12px"><button id="saveEvBtn">作成する</button><button class="sub" id="cancelEvBtn">キャンセル</button></div>
</div>
</section>

<section class="box view hide" id="view-link">
<div id="evInfo" class="hide">
<div class="linkbox" id="evLink"></div>
<div class="row"><button class="sub" id="copyBtn">リンクをコピー</button><button class="sub" id="toggleEvBtn"></button></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベントの選択・作成」から作成してください。</div>
</section>

<section class="box view hide" id="view-limit">
<div id="limitBody" class="hide">
<div class="row"><select id="limMode"><option value="unlimited">無制限</option><option value="limit">制限</option></select>
<input type="text" id="limNum" class="hide" inputmode="numeric" enterkeyhint="done" placeholder="人数を入力してEnter" style="width:190px"></div>
<div class="sub-t" id="limInfo" style="margin-top:4px"></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベントの選択・作成」から作成してください。</div>
</section>

<section class="box view hide" id="view-roulette">
<div id="rouletteBody" class="hide">
<div class="row" style="margin-bottom:10px">
<label>無料の口数 <input type="number" id="wFree" value="1" min="0" step="1"></label>
<label>有料の口数 <input type="number" id="wPaid" value="1" min="0" step="1"></label>
</div>
<div class="stage"><div class="pin"></div><canvas id="wheel" width="680" height="680"></canvas></div>
<div class="winner" id="winner"></div>
<div style="text-align:center" id="winnerLink"></div>
<div class="row" style="justify-content:center;margin-top:10px"><button id="spinBtn">ルーレットを回す</button></div>
<div class="msg" id="spinMsg"></div>
<div class="sub-t" style="margin-top:6px">当選者を除いて回したいときは、応募者一覧でその人の区分を「除外」にしてください。</div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベントの選択・作成」から作成してください。</div>
</section>

<section class="box view hide" id="view-entries">
<div id="entriesBody" class="hide">
<div id="list"></div>
<div class="msg err" id="listErr"></div>
</div>
<div class="noev sub-t hide">イベントがありません。「イベントの選択・作成」から作成してください。</div>
</section>

<section class="box view hide" id="view-history">
<div id="histBody" class="hide"><div id="hist"></div></div>
<div class="noev sub-t hide">イベントがありません。「イベントの選択・作成」から作成してください。</div>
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
