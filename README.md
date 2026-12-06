# Roulette GVN Backend (Cloudflare Pages)

This branch is deployed as a Cloudflare Pages project. It uses Pages Advanced Mode (`public/_worker.js`), not a separate Worker project and not a `functions/api/` directory.

Dashboard settings:
- Production branch: `Backend`
- Root directory: leave blank
- Build command: leave blank
- Build output directory: `public`

Pages → Settings → Variables and Secrets (Production):
- `ADMIN_PASSWORD` — Secret
- `SESSION_SECRET` — Secret (random, long value)
- `FIREBASE_SERVICE_ACCOUNT` — Secret (entire service-account JSON)
- `FIREBASE_API_KEY` — Variable
- `FIREBASE_PROJECT_ID` — Variable `roulette-gvn` (also in wrangler.toml)

Enable Google sign-in in Firebase Authentication and create Firestore. Deploy the supplied `firestore.rules` as your Firestore rules.
