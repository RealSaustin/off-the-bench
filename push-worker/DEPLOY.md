# Deploying Off the Bench game alerts

Two pieces:
- **The push worker.** A Cloudflare Worker with a D1 database, in this folder. It runs once a minute, checks ESPN for games people follow, and sends the alerts.
- **The site.** It needs one setting, the worker's URL, and then gets published as usual.

Nothing is live yet. Until the site is rebuilt with the worker URL, reminder buttons keep saving a calendar file (.ics), same as today.

## 1. Austin: make a free Cloudflare account (about 2 minutes, no card)
1. Go to https://dash.cloudflare.com/sign-up and sign up with an email and password.
2. Click the link in the verification email.
3. That's all. The free plan includes Workers, D1 and Cron Triggers. Don't add a card, and skip any domain or "add a site" prompts.

When the parent runs `wrangler login` (step 2), a Cloudflare page opens in the box's browser. Austin signs in there and clicks **Allow**.

## 2. Parent: deploy the worker (run on the box)
```bash
cd /workspace/propedge/push-worker
npx wrangler login                       # Austin signs in once and clicks Allow
npx wrangler whoami                      # confirm the account

npx wrangler d1 create otb-push          # prints a database_id
# paste that id into wrangler.toml -> [[d1_databases]] database_id = "..."
npx wrangler d1 execute otb-push --remote --file schema.sql

# VAPID private key: piped from the secrets file, never printed or committed
node -e "process.stdout.write(JSON.parse(require('fs').readFileSync('secrets/otb-vapid.json','utf8')).privateKey)" \
  | npx wrangler secret put VAPID_PRIVATE

npx wrangler deploy                      # first deploy asks you to pick a workers.dev subdomain
curl -s https://otb-push.<subdomain>.workers.dev/health    # {"ok":true}
```
The cron (`* * * * *`) starts on its own after the deploy. To watch it, run `npx wrangler tail`. A tick only logs when it sent something or hit an error.

## 3. Parent: point the site at the worker and publish
```bash
cd /workspace/propedge
echo 'VITE_PUSH_API=https://otb-push.<subdomain>.workers.dev' > .env.production
npm run build
# the usual checks: 0 lines* files in dist-static, ?v=2 x4 in index.html, x3 in manifest.webmanifest
```
Then publish `dist-static` to here.now the usual way.

The worker only accepts requests from `https://lilac-cipher-r42e.here.now` (`ALLOWED_ORIGINS` in wrangler.toml). If the site moves, change that value and run `npx wrangler deploy` again.

## 4. Check it on a phone
- **iPhone (iOS 16.4 or later):**
  1. Open the site in Safari, tap Share, then Add to Home Screen.
  2. Open it from the Home Screen.
  3. Go to More, tap Turn on alerts, allow notifications, then tap Send a test.
- **Android or desktop Chrome:** go to More, tap Turn on alerts, then Send a test.
- Star a team (More > Your teams) or tap Set reminder on an upcoming game. The start alert comes about 10 minutes before the game.

## Undo
- `npx wrangler delete` removes the worker. `npx wrangler d1 delete otb-push` removes the data.
- Remove `.env.production` and rebuild, and the site goes back to calendar reminders.

## Free plan limits and how we stay under them
| Limit (free plan) | Our use |
|---|---|
| 100k Worker requests/day | Cron runs 1,440 times a day. App calls only happen on subscribe and settings changes. |
| 10 ms CPU per run | A quiet tick is about 1 ms. Each tick is capped at 1 schedule refresh, 15 game polls, 8 play-by-play pages and 12 pushes, sent most important first. One push costs about 0.6 ms to encrypt. |
| 50 subrequests per run | At most 1 + 15 + 8 + 12 = 36. |
| D1: 5M rows read, 100k rows written per day | Each tick reads only the followed rows. Game rows are written only when a score or clock changes. Old games are cleaned up hourly. |
| Cron: once a minute at most | Alerts land within about 1 to 2 minutes of the play. |

Why D1 and not KV: KV's free plan allows 1,000 writes a day. Saving the state of every live game each minute would use that up within an hour on a busy Sunday. D1 allows 100k row writes a day, and it can read every follower in one query.

## Deployed 2026-11-22 (11:16–11:41 AM PST) via the Cloudflare API connector
- Worker: https://otb-push.offthebench.workers.dev (script `otb-push`, account subdomain `offthebench`), cron `* * * * *`
- D1: `otb-push`, id 7c5ae669-cd47-49a5-abaf-78412252f3c5 (schema loaded)
- Bindings: DB (D1), VAPID_PUBLIC / VAPID_SUBJECT / ALLOWED_ORIGINS (plain), VAPID_PRIVATE (secret_text)
- Site: `.env.production` has VITE_PUSH_API set; `npm run build` done; the here.now site is NOT published yet.
- Redeploy without wrangler login: `npx wrangler deploy --dry-run --outdir dist`, then upload dist/index.js with the same
  metadata through the API (the secret is read from a local secrets file, never printed).
- Note: ESPN's sports.core.api refuses requests from Workers (403 on the CF-Worker header), so football plays come from
  the scoreboard's latest play plus the site.api summary, fetched only when the ball changes hands or someone scores.

## Team news (deployed 2026-11-22 1:06 PM PST)
New tables in schema.sql (team_news, news_log) were added to the live D1 with CREATE TABLE IF NOT EXISTS before the upload.
No new bindings or secrets. The cron is unchanged (every minute); the news check is spread out, one followed team per minute.
