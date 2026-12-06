# Roulette GVN Frontend (Render)

This branch is deployed as a Render Static Site.

Render settings:
- Branch: `Frontend`
- Root Directory: leave blank
- Build Command: `npm install && npm run build`
- Publish Directory: `dist`
- Environment variable: `VITE_BACKEND_URL` = the Cloudflare Pages backend origin, e.g. `https://roulette-gvn-backend.pages.dev` (no trailing slash)

Vite injects `VITE_BACKEND_URL` into the browser bundle at build time. Redeploy after changing it.
