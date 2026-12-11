<div align="center">

# MailShell

**The zero-VPS, Cloudflare-native visual email shell for multi-project indie hackers & SaaS builders.**

**English** · [简体中文](./docs/README.zh-CN.md) · [繁體中文](./docs/README.zh-TW.md) · [日本語](./docs/README.ja.md) · [한국어](./docs/README.ko.md) · [Français](./docs/README.fr.md) · [Deutsch](./docs/README.de.md) · [Español](./docs/README.es.md) · [Português](./docs/README.pt-BR.md) · [Italiano](./docs/README.it.md)

</div>

Bring your own email sender (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook**, or local **Mock**), manage transactional alerts, behavioral automations, dynamic segments, and scheduled campaigns across unlimited sites on **1 Cloudflare Worker + 1 D1 database (`$0–$5/mo`)**, embed it into any SaaS admin panel, and customize the UI with `--ms-*` CSS tokens.

![MailShell Overview](./docs/images/hero-overview.png)

---

## Why MailShell?

Most indie hackers and lean SaaS teams get trapped between two extremes: **per-contact SaaS pricing cliffs** ($100+/mo once you grow or run multiple products) and **heavy self-hosted stacks** (Postgres + ClickHouse + Docker + VPS maintenance). MailShell fills the exact gap:

| Dimension | Commercial SaaS *(Customer.io / Loops / Resend)* | Heavy Self-Hosted *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infrastructure** | Proprietary cloud | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Zero VPS)** |
| **Monthly Cost** | $35 – $300+/mo (per-contact/team cliffs) | $10 – $30/mo VPS + ops time | **$0 – $5/mo** + BYO sender |
| **Multi-Site / Multi-Product** | Separate teams or extra plans | Single-tenant or complex setup | **Native multi-site** (`acme`, `pulse`, `nova`) |
| **Lifecycle + Segments** | Full (Customer.io) / Basic (Resend) | Listmonk = blasts only; Dittofeed = heavy | **Transactional + Rules + Segments + Campaigns** |
| **Embeddable in Your Admin** | No | No | **Yes** (`?embed=1&site=acme` or `<MailShellApp />`) |
| **Vendor Lock-in** | High | Medium | **Zero** (BYO provider + JSON export/import) |

---

## Core Pillars

![MailShell Automations and Template Studio](./docs/images/hero-workflow.png)

1. **Zero-VPS Edge Runtime (`$0–$5/mo`)**: Runs natively on Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`), engineered to stay well within Cloudflare Free/Paid query budgets with atomic job leases and stale-dispatch recovery.
2. **Clear 3-Way Email Architecture**:
   - **Transactional** *(OTP, receipts, billing alerts)*: Immediate dispatch, bypasses marketing unsubscribes & quiet hours.
   - **Behavioral Automations** *(onboarding drips, activation nudges, abandoned checkout)*: Event-triggered with delays, goal-event cancellation (`cancel_on_event`), segment targeting, and optional **Pre-Send Data Hook** (`data_hook_url`) to fetch fresh data or skip stale sends.
   - **Scheduled Campaigns**: Plan multi-locale broadcasts weeks or a full year ahead with paginated cursor enqueueing.
3. **Dynamic Segments + Auto-Discovered Schema**: Mix system attributes (`country`, `locale`, `created_at`, `open_count_30d`), arbitrary custom JSON `traits`, rolling-window event frequency (`feature.used >= 3 in 7d`), and static tags — with live SQL-backed audience preview and zero-setup schema discovery (`GET /api/schema`).
4. **Global-First i18n & Deliverability Guardrails**:
   - Strictly decoupled **`locale` ≠ `country` ≠ `currency` ≠ `timezone`** (e.g., a `zh-Hans` speaker in `US` receives Chinese copy + `USD` pricing + US daytime delivery).
   - BCP-47 locale fallback chains (`zh-Hans-MY → zh-Hans → en`, `zh-Hant-HK → zh-Hant → en`), automatic `dir="rtl"`, and a zero-eval template engine with `{{formatMoney amount_minor currency}}`, `{{#if}}`, and `{{#each}}`.
   - Local **Quiet Hours** (`22:00–08:00`), **Frequency Capping** (max marketing emails per 24h / 7d), **Bounce & Complaint Suppressions**, and **RFC 8058 One-Click Unsubscribe** (`/t/u/:token`).
5. **Symmetric Inbound & Outbound Decoupling**: Push events via `POST /api/events` (with `idempotency_key` & `scope_key`), pull live data via HMAC-signed `data_hook_url`, and receive normalized HMAC-signed outbound webhooks (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **Embeddable & Themeable UI**: Apple Liquid Glass workspace with **10 built-in UI languages** (`?lang=en`), `--ms-*` CSS design tokens, and seamless `?embed=1&site=<slug>` iframe or React component embedding.

---

## 60-Second Local Quickstart

> **Prerequisite**: Node.js `>= 22.12` (required by Wrangler & `node:sqlite` tests).

```bash
# 1. Install dependencies & create local dev vars
npm install
cp .dev.vars.example .dev.vars

# 2. Apply local D1 schema migrations
npm run db:migrate:local

# 3. Load generic local demo data (acme, pulse, nova — mock provider only)
npm run db:seed:local

# 4. Start the Cloudflare Worker API (Terminal 1, port 8787)
npm run dev:worker

# 5. Start the Vite React console (Terminal 2, port 5173)
npm run dev
```

Open `http://localhost:5173` (or `http://localhost:8787` after `npm run build`).

---

## Production Deploy Checklist (Cloudflare)

1. **Create your D1 database**:
   ```bash
   npx wrangler d1 create mailshell-db
   ```
   Copy the returned `database_id` into `wrangler.jsonc`.
2. **Apply schema migrations to remote D1** *(do NOT run `db:seed:local` on production)*:
   ```bash
   npm run db:migrate:remote
   ```
3. **Set required production secrets & vars**:
   - `MAILSHELL_ENV = "production"`
   - `MAILSHELL_PUBLIC_URL = "https://mail.yourdomain.com"` *(required for open/click tracking & one-click unsubscribe links)*
   - `ADMIN_API_KEY` *(Worker secret — protects all admin `/api/*` endpoints)*:
     ```bash
     npx wrangler secret put ADMIN_API_KEY
     ```
   - Optional sender secrets (`RESEND_API_KEY`, `CF_API_TOKEN`, `SMTP_PASSWORD`) and `CORS_ORIGINS` (comma-separated allowed origins for embedded dashboards).
4. **Build & deploy**:
   ```bash
   npm run deploy
   ```

---

## 3-Line SDK & API Integration (`POST /api/events`)

### Option A: Zero-Dependency TypeScript SDK (`sdk/mailshell-client.ts`)

Works in Cloudflare Workers (`ctx.waitUntil`), Next.js, Node 18+, and Deno:

```ts
import { createMailShellClient } from './sdk/mailshell-client';

const mail = createMailShellClient({
  baseUrl: 'https://mail.example.com',
  apiKey: env.MAILSHELL_API_KEY,
  site: 'acme',
});

// Safe for Cloudflare Workers ctx.waitUntil(...)
ctx.waitUntil(
  mail.track('checkout.started', 'alex@example.com', {
    name: 'Alex',
    plan_name: 'Pro Annual',
    amount_minor: 19900,
    checkout_url: 'https://acme.example.com/checkout/ch_123',
  }, {
    ui_locale: 'en',
    country: 'US',
    currency: 'USD',
    timezone: 'America/Los_Angeles',
    scope_key: 'ch_123',
    idempotency_key: 'evt_ch_123_started',
  }),
);
```

### Option B: Direct `curl` / HTTP

```bash
curl -X POST https://mail.example.com/api/events \
  -H "Content-Type: application/json" \
  -H "X-API-Key: your_site_api_key" \
  -d '{
    "site": "acme",
    "event": "checkout.completed",
    "email": "alex@example.com",
    "scope_key": "ch_123"
  }'
```

MailShell automatically cancels any `pending` jobs whose rule has `cancel_on_event = "checkout.completed"` for that recipient & `scope_key`.

---

## Embedding in Any SaaS Admin

### 1. One-Line `<iframe>` Embed

Hide the outer sidebar and lock the console to a single site:

```html
<iframe
  src="https://mail.example.com/?embed=1&site=acme&lang=en"
  style="width:100%;height:760px;border:0;border-radius:12px;"
></iframe>
```

### 2. Drop-In React Component

```tsx
import { MailShellApp } from './web/src/MailShellApp';

export function AdminEmailTab() {
  return (
    <MailShellApp
      apiBase="https://mail.example.com"
      siteSlug="acme"
      embedded
    />
  );
}
```

---

## Provider Adapters (BYO-Email)

Configure `provider_type` independently per site (and optionally isolate a separate marketing sender):

| Provider | Description | Required Config / Env |
| --- | --- | --- |
| `cloudflare` | Native Cloudflare Email Sending (`EMAIL_SENDER` binding or REST API) | `EMAIL_SENDER` binding or `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API (`https://api.resend.com/emails`) | `RESEND_API_KEY` secret or `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP relay adapter (e.g. Amazon SES / Postfix relay) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Forward rendered email payload (`to`, `from`, `subject`, `html`, `text`) to any endpoint | `provider_config.url` (+ optional HMAC `secret`) |
| `mock` | Zero-cost local & staging simulator; logs every send and supports tracking preview | None |

---

## Customizing UI Languages & Design Tokens

- **10 Built-In UI Languages**: `zh-CN`, `zh-TW`, `en`, `ja`, `ko`, `fr`, `de`, `es`, `pt-BR`, `it`. Switch anytime via the sidebar footer or `?lang=en` (auto-falls back to `localStorage` → `navigator.language` → `zh-CN`).
- **Add or Remove a Language in 1 Line**:
  1. Copy any file in `web/src/i18n/locales/` (e.g. `en.ts`) — `TranslationDict` enforces 100% key parity at compile time.
  2. Add/remove the entry in `UI_LOCALES` inside `web/src/i18n/registry.ts` (and `UiLocaleCode` in `web/src/i18n/types.ts`).
- **Customize Look & Feel via `--ms-*` CSS Tokens**: Override `--ms-accent`, `--ms-canvas`, `--ms-glass-bg`, `--ms-card-bg`, `--ms-radius-*`, or `--ms-font-sans` in `web/src/styles/apple-glass.css` to match your host SaaS brand in seconds.

---

## Development & Testing

```bash
npm test          # Run Vitest unit & D1 integration suite (node:sqlite)
npm run typecheck # Run TypeScript strict check (tsc --noEmit)
npm run build     # Build frontend bundle into dist/
```

## License

MIT
