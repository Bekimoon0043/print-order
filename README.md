# Print ordering

Customers upload drawings, pick paper and finishing, see the price line by line,
and pay. The owner then gets the order and the files in Telegram.

| Part | Runs on | Cost |
|---|---|---|
| Website (React, Vite, Tailwind) and API | one Cloudflare Worker | free plan |
| Orders database and file storage | Supabase | free plan |
| Notifications and attachments | Telegram Bot API | free |
| Payment | mock (test) or Chapa | Chapa charges per transaction |

> **The site starts in test mode.** Anyone can "pay" without paying. Test orders are
> marked `TEST PAYMENT` in Telegram. Do not print for them. See
> [Taking real payments](#taking-real-payments) before you launch.

> **All prices are placeholders.** Set the real ones before launch.

## Run it on your computer

Needs Node.js 22 or newer.

```bash
npm install
npm run demo        # no accounts needed, open http://localhost:8787
```

In demo mode nothing leaves your computer. The "Telegram" messages and files
appear in `.demo/telegram/`. Data is forgotten when you stop it.

To run against your real Supabase and Telegram, copy `.dev.vars.example` to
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

## 2. Create the database and storage

1. Make a free project at supabase.com.
2. **SQL Editor → New query**, paste all of `supabase/schema.sql`, **Run**.
3. In **Project Settings**, copy the project URL (`SUPABASE_URL`) and a **secret**
   key (`SUPABASE_SECRET_KEY`, starts `sb_secret_`). Never put this key in the website code.

## 3. Deploy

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

### Check after the first deploy

- Place one test order with a small PDF and confirm it reaches Telegram.
- Place one with your **largest realistic file** (30–45 MB). Cloudflare's free
  plan limits processing time, and this is only enforced online, not locally.
  If the attachment does not arrive, the download link in the message still works;
  lower `maxFileMB` or move to the paid Workers plan.

## Change paper, prices and shop details

Edit the files on GitHub (pencil icon), commit, and the site redeploys.

**`config/pricing.json`**

- `papers`: one entry per thing you sell. `bw` / `color` are the price **per printed
  page**; `null` means not offered. `duplex` allows double-sided. `id` must be unique.
- `extras`: `per` is `"copy"` (binding) or `"sheet"` (lamination). `prices` lists the
  sizes it applies to. Extras sharing a `group` are a pick-one list.
- `delivery`: keep the ids `pickup` and `addis` (the address form depends on them).
- `duplexDiscountPercent`, `minimumOrder`, `currency`.

## Taking real payments

1. Sign up at https://chapa.co and get API keys.
2. Set `PAYMENT_PROVIDER` to `"chapa"` in `wrangler.jsonc`.
3. Add `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` secrets in Cloudflare.
4. Point Chapa webhook to your worker `/api/webhooks/chapa` URL.

## License

Private project for local print shop use.
