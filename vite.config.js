import { defineConfig } from 'vite';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';

const root = dirname(fileURLToPath(import.meta.url));
const adminEntry = resolve(root, 'admins/admin/index.html');

// Keep the admin page available even if the nested file was omitted while
// copying the Frontend branch. The full page is restored from this template.
if (!existsSync(adminEntry)) {
  mkdirSync(dirname(adminEntry), { recursive: true });
  writeFileSync(adminEntry, `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Roulette Admin</title><link rel="stylesheet" href="/style.css"></head><body>
<header><a class="brand" href="/">🎡 Roulette GVN</a><span>ADMIN</span></header><main>
<section class="hero"><h1>管理者画面</h1><p>イベント・応募者・抽選を管理します。</p></section>
<section class="panel" id="loginPanel"><h2>管理者ログイン</h2><label>管理者パスワード<input id="password" type="password" autocomplete="current-password"></label><button class="button" id="login">ログイン</button><p id="loginStatus"></p></section>
<div id="dashboard" hidden><section class="panel"><div class="actions"><h2>イベント管理</h2><button class="button" id="logout">ログアウト</button></div><label>イベント名<input id="eventName"></label><label>説明<input id="eventDescription"></label><label>状態<select id="eventStatus"><option value="draft">準備中</option><option value="active">開催中</option><option value="ended">終了</option></select></label><button class="button" id="createEvent">イベントを作成</button><p id="eventStatusMsg"></p><div id="eventList"></div></section>
<section class="panel"><h2>応募者・ルーレット</h2><label>抽選イベント<select id="eventSelect"></select></label><div id="applicants">イベントを選択してください。</div><button class="button" id="spin">🎡 ルーレットを回す</button><div id="winner" class="hero" hidden></div><h3>当選履歴</h3><div id="winners"></div></section></div></main><script type="module" src="/admin.js"></script></body></html>\n`, 'utf8');
}

export default defineConfig({
  root,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(root, 'index.html'),
        admin: adminEntry
      }
    }
  }
});
