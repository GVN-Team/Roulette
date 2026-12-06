# Roulette GVN Backend (Cloudflare Pages)

このBackendは **Cloudflare Pages** にデプロイします。通常のWorkersデプロイ (`wrangler deploy`) は使用しません。

## Cloudflare側の設定

Cloudflare Pagesプロジェクトを作成し、GitHubリポジトリ `GVN-Team/Roulette` の `Backend` ブランチを接続してください。

- Production branch: `Backend`
- Root directory: 空欄
- Build command: 空欄（ビルド不要）
- Build output directory: `.`
- Deploy commandを入力する画面がある場合は、必ず `npx wrangler pages deploy . --project-name roulette-api` を指定

**`npx wrangler deploy` は指定しないでください。** これは通常のWorkers用コマンドで、今回のPages構成とは異なります。

Pagesのデプロイが成功すると `https://roulette-api.pages.dev` が発行されます。プロジェクト名 `roulette-api` が既に使用中なら、Pagesプロジェクト名を別名にして、上記コマンドの `--project-name` も同じ名前に変更してください。

## PagesのSecrets / Variables

Cloudflare Pages → Settings → Variables and Secrets → Production に設定します。

- `ADMIN_PASSWORD` — Secret
- `SESSION_SECRET` — Secret（十分に長いランダム文字列）
- `FIREBASE_SERVICE_ACCOUNT` — Secret（FirebaseサービスアカウントJSON全文）
- `FIREBASE_API_KEY` — Variable
- `FIREBASE_PROJECT_ID` — Variable（`roulette-gvn`）

Firebase AuthenticationでGoogleログインを有効化し、Firestoreを作成してください。`firestore.rules` もFirestoreへ適用してください。

## API

- `GET /api/events`
- `POST /api/applications`
- `POST /api/admin/login`
- `GET /api/admin/events`
- `POST /api/admin/events`
- `GET /api/admin/events/:id/applications`
- `POST /api/admin/events/:id/draw`
