// 認証bot(Cloudflare Worker / Discord の Interactions)
//  /verify role:(ロール) → 「認証」パネルを設置。ボタンを押した人に、そのロールを付与する。
//  パネルの情報は、ボタンの custom_id("verify:ロールID")としてDiscord側のメッセージに入っているので、
//  Workerを再デプロイ・再起動しても、前に設置したパネルがそのまま使える(保存先は不要)。
// 変数(普通の変数): DISCORD_APP_ID(アプリのID)、DISCORD_PUBLIC_KEY(アプリの公開鍵)
// シークレット:       DISCORD_BOT_TOKEN、SETUP_KEY(コマンド登録のときだけ使う合言葉。自分で決める)
const API = "https://discord.com/api/v10";
const MANAGE_ROLES = 1n << 28n, ADMINISTRATOR = 1n << 3n;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } });
const say = (content) => json({ type: 4, data: { content, flags: 64, allowed_mentions: { parse: [] } } });   // 本人にだけ見える返事
// 本人にだけ見える返事を、色つきのパネル(横線の色つき)で返す
const card = (description, color) => json({ type: 4, data: { embeds: [{ description, color }], flags: 64, allowed_mentions: { parse: [] } } });
const hex = (h) => Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)));

const VERIFY_CMD = {
  name: "verify", description: "認証パネルを設置します", type: 1,
  default_member_permissions: String(MANAGE_ROLES), dm_permission: false,   // 「ロールの管理」権限がある人だけ
  options: [
    { type: 8, name: "role", description: "認証したときに付与するロール", required: true },   // type 8 = ロール(サーバーの全ロールから選べる)
    // ※ Discordのオプション名には「.」が使えないので、button.color / label.color は button_color / label_color にしている
    // ※ ボタンの色は、Discordの決まりで4色(青・グレー・緑・赤)からしか選べない。好きなカラーコードは指定できない
    { type: 4, name: "button_color", description: "ボタンの色(省略すると緑)", required: false,
      choices: [{ name: "緑", value: 3 }, { name: "青", value: 1 }, { name: "グレー", value: 2 }, { name: "赤", value: 4 }] },
    // パネルの横線の色は、好きなカラーコードを指定できる
    { type: 3, name: "label_color", description: "パネルの横線の色。カラーコード(例: #57F287)。省略すると緑", required: false, max_length: 7 },
  ],
};

async function verifySig(request, body, publicKey) {
  const sig = request.headers.get("X-Signature-Ed25519"), ts = request.headers.get("X-Signature-Timestamp");
  if (!sig || !ts || !publicKey) return false;
  for (const alg of [{ name: "Ed25519" }, { name: "NODE-ED25519", namedCurve: "NODE-ED25519" }]) {
    try {
      const key = await crypto.subtle.importKey("raw", hex(publicKey), alg, false, ["verify"]);
      return await crypto.subtle.verify(alg.name, key, hex(sig), new TextEncoder().encode(ts + body));
    } catch (e) { /* 次の書き方を試す */ }
  }
  return false;
}

function panel(it) {
  const perms = BigInt(it.member?.permissions || "0");
  if (!(perms & (MANAGE_ROLES | ADMINISTRATOR))) return say("このコマンドは「ロールの管理」権限がある人だけ使えます。");
  const roleId = (it.data.options || []).find((o) => o.name === "role")?.value;
  const role = it.data.resolved?.roles?.[roleId];
  if (!roleId || !role) return say("ロールを取得できませんでした。もう一度お試しください。");
  if (roleId === it.guild_id) return say("@everyone は選べません。");
  if (role.managed) return say("ボットや連携が管理しているロールは、付与できません。");
  if (BigInt(role.permissions || "0") & ADMINISTRATOR) return say("管理者権限を持つロールは、安全のため選べません。");
  const opt = (n) => (it.data.options || []).find((o) => o.name === n)?.value;
  const style = [1, 2, 3, 4].includes(opt("button_color")) ? opt("button_color") : 3;
  let color = 0x57f287;
  if (opt("label_color") !== undefined) {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(String(opt("label_color")).trim());
    if (!m) return say("label_color は、#57F287 のように、6桁のカラーコードで入力してください。");
    color = parseInt(m[1], 16) || 1;   // 0(真っ黒)だと色なし扱いになるので、ほぼ黒にする
  }
  return json({ type: 4, data: {
    embeds: [{ title: "認証", description: `ボタンを押すと<@&${roleId}>が付与されます`, color }],
    components: [{ type: 1, components: [{ type: 2, style, label: "┋認証する", emoji: { name: "✅" }, custom_id: "verify:" + roleId }] }],
    allowed_mentions: { parse: [] },
  } });
}

async function grant(it, env) {
  const roleId = it.data.custom_id.slice("verify:".length);
  if (!/^\d{5,25}$/.test(roleId) || !it.guild_id || !it.member?.user) return say("このパネルでは操作できません。");
  if ((it.member.roles || []).includes(roleId)) return card("### ⚠️既に認証済です。", 0xed1a3d);
  const r = await fetch(`${API}/guilds/${it.guild_id}/members/${it.member.user.id}/roles/${roleId}`, {
    method: "PUT", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "X-Audit-Log-Reason": encodeURIComponent("認証パネル") },
  });
  if (r.status === 204 || r.status === 200) return card(`### ✅ロール: <@&${roleId}>を付与しました`, 0x57f287);
  if (r.status === 403) return say("付与できませんでした。管理者に、ボットのロールを「付与するロールより上」に移動してもらってください。");
  if (r.status === 404) return say("付与するロールが見つかりません。パネルを作り直してもらってください。");
  console.error("grant", r.status, await r.text());
  return say("付与できませんでした。しばらくしてからもう一度お試しください。");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // コマンドの登録(最初に1回だけ): https://このWorkerのURL/register?key=SETUP_KEY
    if (url.pathname === "/register") {
      if (!env.SETUP_KEY || url.searchParams.get("key") !== env.SETUP_KEY) return new Response("forbidden", { status: 403 });
      const r = await fetch(`${API}/applications/${env.DISCORD_APP_ID}/commands`, {
        method: "PUT", headers: { Authorization: "Bot " + env.DISCORD_BOT_TOKEN, "Content-Type": "application/json" }, body: JSON.stringify([VERIFY_CMD]),
      });
      return new Response(r.status + "\n" + (await r.text()), { status: r.ok ? 200 : 500 });
    }
    if (url.pathname === "/interactions" && request.method === "POST") {
      const body = await request.text();
      if (!(await verifySig(request, body, env.DISCORD_PUBLIC_KEY))) return new Response("bad signature", { status: 401 });
      const it = JSON.parse(body);
      if (it.type === 1) return json({ type: 1 });   // Discordからの接続確認
      if (it.type === 2 && it.data?.name === "verify") return panel(it);
      if (it.type === 3 && String(it.data?.custom_id || "").startsWith("verify:")) return grant(it, env);
      return say("未対応の操作です。");
    }
    return new Response("verify-bot OK");
  },
};
