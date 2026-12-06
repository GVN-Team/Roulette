import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = process.cwd();
console.log('\n========================================');
console.log(' Roulette GVN - Cloudflare Pages deploy');
console.log('========================================');
console.log(`[INFO] Working directory: ${root}`);

const required = ['wrangler.toml', '_worker.js', 'index.html'];
let missing = false;
for (const file of required) {
  const ok = existsSync(resolve(root, file));
  console.log(`${ok ? '[OK]' : '[ERROR]'} ${file}${ok ? '' : ' が見つかりません'}`);
  if (!ok) missing = true;
}
if (missing) {
  console.error('\n[原因] CloudflareのRoot DirectoryまたはGitHub Backendブランチの配置が違います。');
  console.error('[対処] Backendブランチの直下に wrangler.toml / _worker.js / index.html を配置してください。');
  process.exit(1);
}

const command = 'npx';
const args = ['wrangler', 'pages', 'deploy', '.', '--project-name', 'roulette-api'];
console.log(`\n[INFO] 実行: ${command} ${args.join(' ')}`);
const result = spawnSync(command, args, { stdio: 'inherit', shell: process.platform === 'win32' });
if (result.error) {
  console.error(`\n[ERROR] Wranglerを起動できません: ${result.error.message}`);
  console.error('[対処] package.json に wrangler が含まれているか確認してください。');
  process.exit(1);
}
if (result.status !== 0) {
  console.error('\n[DEPLOY FAILED] Cloudflare Pagesへのデプロイに失敗しました。');
  console.error('[確認1] Cloudflare Pagesプロジェクト名が roulette-api と一致しているか');
  console.error('[確認2] CloudflareのDeploy commandが node deploy.mjs になっているか');
  console.error('[確認3] Backendブランチが選択され、Root Directoryが空欄か');
  console.error('[確認4] Wranglerの直前のエラー行（ERROR）を確認してください。');
  process.exit(result.status ?? 1);
}
console.log('\n[SUCCESS] Cloudflare Pagesへのデプロイが完了しました。');
