# Roulette GVN Backend — Cloudflare Pages Git deployment

このBackendは **Cloudflare PagesのGit連携による自動デプロイ**を使用します。
`wrangler pages deploy`、`wrangler deploy`、Deploy command、APIトークンは使用しません。

## Cloudflare Pagesの設定

Cloudflare Dashboardで **Workers & Pages → Create application → Pages → Connect to Git** を選び、
GitHubリポジトリ `GVN-Team/Roulette` を接続してください。

- Project name: `roulette-api`
- Production branch: `Backend`
- Root directory: 空欄
- Build command: 空欄
- Build output directory: `.`
- Deploy command: 設定項目が表示される場合は空欄（入力しない）

`Backend` ブランチの直下に `_worker.js`、`index.html`、`wrangler.toml` がある状態にしてください。
GitHubへBackendブランチをPushすると、Cloudflare Pagesが自動でビルド・デプロイします。

## Variables / Secrets

Cloudflare Pages → Settings → Variables and Secrets → Production に設定します。

**Secrets**
- `ADMIN_PASSWORD` — 管理画面パスワード
- `SESSION_SECRET` — 十分に長いランダム文字列
- `FIREBASE_SERVICE_ACCOUNT` — FirebaseサービスアカウントJSON全文

**Variables**
- `FIREBASE_API_KEY`
- `FIREBASE_PROJECT_ID` = `roulette-gvn`

Firebase AuthenticationでGoogleログインを有効化し、Firestoreを作成してください。
`firestore.rules` もFirestoreへ適用してください。

## API

- `GET /api/events`
- `POST /api/applications`
- `POST /api/admin/login`
- `GET /api/admin/events`
- `POST /api/admin/events`
- `GET /api/admin/events/:id/applications`
- `POST /api/admin/events/:id/draw`
