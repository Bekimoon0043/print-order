# Print ordering

Customers upload drawings, pick paper and finishing, see the price line by line,
and pay. The owner then gets the order and the files in Telegram.

| Part | Runs on | Cost |
|---|---|---|
| Website (React, Vite, Tailwind) and API | one Node server on Render or one Cloudflare Worker | Free plans available |
| Orders and uploaded files | Supabase database and private storage | Free plan |
| Notifications and attachments | Telegram Bot API | free |
| Payment | mock (test), CBE/Telebirr receipts through Cheki, or Chapa | Provider fees may apply |

> **CBE and Telebirr accept real transfers.** Orders are marked paid only after the
> receipt provider confirms the exact amount, currency, recipient name, and receiving
> account. Use `mock` only for local tests. Test orders are marked `TEST PAYMENT`
> in Telegram. Do not print for them.

> **All prices are placeholders.** Set the real ones before launch.

## Run it on your computer

Needs Node.js 22 or newer.

```bash
npm install
npm run demo        # no accounts needed, open http://localhost:8787
```

In demo mode nothing leaves your computer. The "Telegram" messages and files
appear in `.demo/telegram/`. Data is forgotten when you stop it.

To run with persistent local file storage and real Telegram, set `TELEGRAM_BOT_TOKEN`
and `TELEGRAM_CHAT_ID` in your environment, then run `npm start`. Orders are written to
`.data/` by default. Set `FILE_STORAGE_DIR` to choose another directory.

For the optional Supabase adapter, copy `.dev.vars.example` to
`.dev.vars`, fill it in, then run `npm run dev:api` in one terminal and
`npm run dev` in another (open the address Vite prints).

Tests: `npm test` (prices and validation) and `npm run test:flow` (whole orders:
payment, retries, clean-up).

## 1. Create the Telegram bot

1. In Telegram, open **@BotFather**, send `/newbot` and follow the questions.
   Copy the token. This is `TELEGRAM_BOT_TOKEN`. Treat it like a password.
2. The **owner** opens the new bot and presses **Start** (a bot cannot message
   someone who has not done this). For a team, add the bot to a group instead and
   send `/start@your_bot_name` in the group.
3. Visit `https://api.telegram.org/bot<TOKEN>/getUpdates` in a browser and find
   `"chat":{"id":...}`. That number is `TELEGRAM_CHAT_ID` (group IDs start with `-`).

## 2. Create the Supabase database and storage

1. Make a free project at supabase.com.
2. **SQL Editor → New query**, paste all of `supabase/schema.sql`, **Run**.
3. In **Project Settings**, copy the project URL (`SUPABASE_URL`) and a **secret**
   key (`SUPABASE_SECRET_KEY`, starts `sb_secret_`). Never put this key in the website code.

## Deploy on Render

The repository includes `render.yaml` for a Render Blueprint deployment:

1. Push this repository to GitHub and run all of `supabase/schema.sql` in the Supabase SQL Editor.
2. Open [Deploy to Render](https://render.com/deploy?repo=https://github.com/Bekimoon0043/print-order)
   and select this repository.
3. Enter `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `TELEGRAM_BOT_TOKEN`,
   `TELEGRAM_CHAT_ID`, `ADMIN_PASSWORD`, and `ADMIN_SECRET` when prompted.
4. Deploy the web service. Render runs `npm ci && npm run build`, then `npm start`,
   and checks `/api/health`.

`STORAGE_MODE=supabase` keeps orders and files in Supabase. `CONFIG_FROM_DB=true`
lets the admin area update prices and settings without another deployment. Use a
unique admin password of at least 8 characters and a separate long random
`ADMIN_SECRET` for signing sessions.

`PAYMENT_PROVIDER` is `cheki` and `DEMO_MODE` is `false` in the blueprint. The default
`CHEKI_API_URL` verifies CBE through cheki.et. For automatic Telebirr verification,
set `CHEKI_API_URL` to a permanent HTTPS Cheki relay running on an Ethiopian network.
`PUBLIC_URL` is optional because Render's external URL is detected automatically.

To create the service manually, use **New → Web Service**, Node runtime, build command
`npm ci && npm run build`, and start command `npm start`.

## Admin dashboard

Open `/admin` and sign in with `ADMIN_PASSWORD`. Sessions last 8 hours and use an
HttpOnly, Secure, SameSite=Strict cookie signed with `ADMIN_SECRET`.

The dashboard provides:

- Latest orders, payment references, fulfillment status, and signed file downloads.
- Paper types, page prices, finishing options, and delivery charges.
- Shop identity, pickup address, Telegram username, and upload limits.
- CBE and Telebirr recipient names and account numbers used by receipt validation.

Configuration is stored in `app_config`. Every save writes the previous and new values
to `admin_audit`. Customer-facing configuration refreshes within 15 seconds.

## 3. Deploy to Cloudflare

1. Create a free Cloudflare account. Copy your **Account ID** (Workers & Pages
   page) and create an **API token** using the *Edit Cloudflare Workers* template.
2. This repository is already on GitHub at https://github.com/Bekimoon0043/print-order
3. In the repository: **Settings → Secrets and variables → Actions**, add
   `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
4. **Actions → Deploy → Run workflow** (later, every push deploys automatically).
5. In Cloudflare: **Workers & Pages → print-order → Settings → Variables and
   Secrets**. Add each of these with type **Secret**:

| Name | Needed | What it is |
|---|---|---|
| `SUPABASE_URL` | always | project URL |
| `SUPABASE_SECRET_KEY` | always | secret key |
| `TELEGRAM_BOT_TOKEN` | always | from BotFather |
| `TELEGRAM_CHAT_ID` | always | where orders go |
| `CHAPA_SECRET_KEY` | Chapa only | from the Chapa dashboard |
| `CHAPA_WEBHOOK_SECRET` | Chapa only | any long random text you choose |

`PAYMENT_PROVIDER` (`mock` or `chapa`) is not secret; it lives in `wrangler.jsonc`.

The site is then at `https://print-order.<your-subdomain>.workers.dev`.
(The website and API are deployed together, so GitHub Pages is not needed.)

### Deploy directly from this computer

After creating the Supabase project and running `supabase/schema.sql`:

```bash
npx wrangler login
npx wrangler secret put SUPABASE_URL
npx wrangler secret put SUPABASE_SECRET_KEY
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
npm run deploy
```

For Chapa, also set `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` with
`npx wrangler secret put`, then change `PAYMENT_PROVIDER` in `wrangler.jsonc`.
The command prints the public `workers.dev` URL after a successful deployment.

### Check after the first deploy

- Place one test order with a small PDF and confirm it reaches Telegram.
- Place one with your **largest realistic file** (30–45 MB). Cloudflare's free
  plan limits processing time, and this is only enforced online, not locally.
  If the attachment does not arrive, the download link in the message still works;
  lower `maxFileMB` or move to the paid Workers plan.

## Change paper, prices and shop details

Edit the files on GitHub (pencil icon), commit, and the site redeploys.

**`config/shop.json`**

- Set the shop name, pickup address, phone, upload limits, and retention periods.
- `telegramUsername` is the public customer contact. It is currently **@Abri1225**.
  This username creates `https://t.me/Abri1225` links; order notifications still require
  the bot token and numeric chat ID described above.

**Accepted uploads**

PDF, JPG, PNG, WebP, TIFF, DWG, DXF, DWT, DWS, and DWF. PDF pages are detected
automatically. AutoCAD files start at one sheet; the customer enters the number of
layouts or sheets to print, and the shop confirms that count before printing.

**`config/pricing.json`**

- `papers`: one entry per thing you sell. `bw` / `color` are the price **per printed
  page**; `null` means not offered. `duplex` allows double-sided. `id` must be unique.
- `extras`: `per` is `"copy"` (binding) or `"sheet"` (lamination). `prices` lists the
  sizes it applies to. Extras sharing a `group` are a pick-one list.
- `delivery`: keep the ids `pickup` and `addis` (the address form depends on them).
- `duplexDiscountPercent`, `minimumOrder`, `currency`.

## Taking real payments

### CBE and Telebirr with Cheki

`config/payments.json` contains the receiving CBE account, Telebirr number, and
recipient name shown to customers. Keep `PAYMENT_PROVIDER` set to `"cheki"`.
Customers transfer externally, then provide their receipt reference. The worker calls
[Cheki](https://github.com/1RB/cheki) and accepts only `verified: true` results with
matching payment details. A verified transaction reference can be used only once.

The default `CHEKI_API_URL` is `https://cheki.et`. Its hosted API verifies CBE directly.
Telebirr blocks cloud servers, so automatic Telebirr checks require a Cheki relay on an
Ethiopian network:

```bash
git clone https://github.com/1RB/cheki.git
cd cheki
npm install
npm run dev -- --hostname 127.0.0.1 --port 3000
```

Expose that relay to the worker over HTTPS and set `CHEKI_API_URL` to its base URL.
A `502` with a `fallbackUrl` is only a manual-check fallback; it never marks an order
paid. Production needs persistent file or Supabase order storage and a permanent hosting
account rather than demo storage.

### Chapa

1. Sign up at https://chapa.co and get API keys.
2. Set `PAYMENT_PROVIDER` to `"chapa"` in `wrangler.jsonc`.
3. Add `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` secrets in Cloudflare.
4. Point Chapa webhook to your worker `/api/webhooks/chapa` URL.

## License

Private project for local print shop use.
