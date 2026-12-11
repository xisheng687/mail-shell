<div align="center">

# MailShell

**La console visiva di automazione e-mail senza VPS e nativa su Cloudflare per indie hacker e team SaaS multiprogetto.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · **Italiano**

</div>

Collega il tuo provider di invio (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook** o **Mock** locale), gestisci e-mail transazionali, automazioni comportamentali, segmenti dinamici e campagne pianificate su siti illimitati con **1 Cloudflare Worker + 1 database D1 (`$0–$5/mese`)**, incorporalo in qualsiasi pannello admin (`?embed=1`) e personalizza l’interfaccia con i token CSS `--ms-*`.

![Panoramica MailShell](./images/hero-overview.png)

---

## Perché MailShell?

Gli sviluppatori indipendenti e i team SaaS snelli restano spesso intrappolati tra due estremi: **scaglioni SaaS costosi per contatto** (`$100+/mese` man mano che cresci o gestisci più prodotti) e **stack self-hosted pesanti** (VPS + Docker + Postgres + ClickHouse). MailShell colma esattamente questo divario:

| Dimensione | SaaS commerciale *(Customer.io / Loops / Resend)* | Self-hosted pesante *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infrastruttura** | Cloud proprietario | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Zero VPS)** |
| **Costo mensile** | $35 – $300+/mese (fasce per contatto/team) | $10 – $30/mese VPS + manutenzione | **$0 – $5/mese** + provider BYO |
| **Multisito / Multiprodotto** | Team separati o piani extra | Single-tenant o setup complesso | **Multisito nativo** (`acme`, `pulse`, `nova`) |
| **Lifecycle + Segmenti** | Completo (Customer.io) / Base (Resend) | Listmonk = solo invii; Dittofeed = pesante | **Transazionale + Regole + Segmenti + Campagne** |
| **Incorporabile nel tuo admin** | No | No | **Sì** (`?embed=1&site=acme` o `<MailShellApp />`) |
| **Vendor Lock-in** | Alto | Medio | **Zero** (BYO + import/export JSON) |

---

## Pilastri fondamentali

![Automazioni e Studio Modelli di MailShell](./images/hero-workflow.png)

1. **Runtime Edge senza VPS (`$0–$5/mese`)**: Funziona nativamente su Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`), con lease atomici e recupero automatico dei timeout.
2. **Architettura chiara a 3 vie**:
   - **Transazionale** *(OTP, ricevute, avvisi di fatturazione)*: Invio immediato; ignora disiscrizioni marketing e ore silenziose.
   - **Automazioni comportamentali** *(onboarding, attivazione, carrello abbandonato)*: Basate su eventi, con ritardi, cancellazione su obiettivo (`cancel_on_event`), segmenti e **Data Hook pre-invio** (`data_hook_url`).
   - **Campagne pianificate**: Programma invii multilingua con settimane o un anno di anticipo tramite accodamento paginato.
3. **Segmenti dinamici + Rilevamento automatico dello schema**: Combina attributi di sistema (`country`, `locale`, `created_at`, `open_count_30d`), `traits` JSON liberi, frequenza eventi (`feature.used >= 3 in 7d`) e tag con anteprima SQL dal vivo (`GET /api/schema`).
4. **i18n globale e protezioni di recapito**:
   - Disaccoppiamento rigoroso: **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**.
   - Catene di fallback BCP-47, `dir="rtl"` automatico e motore di modelli senza `eval` (`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - **Ore silenziose locali** (`22:00–08:00`), **limiti di frequenza** (24h/7g), **liste di soppressione rimbalzi/reclami** e **disiscrizione in 1 clic RFC 8058** (`/t/u/:token`).
5. **Disaccoppiamento simmetrico in ingresso e uscita**: `POST /api/events` (`idempotency_key`, `scope_key`), `data_hook_url` firmato HMAC e `outbound_webhook_url` (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **UI Apple Liquid Glass incorporabile**: **10 lingue integrate** (`?lang=it`), token CSS `--ms-*` e embed `?embed=1&site=<slug>`.

---

## Avvio locale in 60 secondi

> **Prerequisito**: Node.js `>= 22.12`.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker   # Terminale 1 (porta 8787)
npm run dev          # Terminale 2 (porta 5173)
```

Apri `http://localhost:5173` (oppure `http://localhost:8787` dopo `npm run build`).

---

## Deploy in produzione (Cloudflare)

1. Crea il database D1: `npx wrangler d1 create mailshell-db` e incolla `database_id` in `wrangler.jsonc`.
2. Applica le migrazioni remote *(NON eseguire `db:seed:local` in produzione)*: `npm run db:migrate:remote`.
3. Imposta `MAILSHELL_ENV="production"`, `MAILSHELL_PUBLIC_URL="https://mail.yourdomain.com"` e `npx wrangler secret put ADMIN_API_KEY`.
4. Distribuisci: `npm run deploy`.

---

## SDK in 3 righe ed Embed

```ts
import { createMailShellClient } from './sdk/mailshell-client';

const mail = createMailShellClient({
  baseUrl: 'https://mail.example.com',
  apiKey: env.MAILSHELL_API_KEY,
  site: 'acme',
});

ctx.waitUntil(
  mail.track('checkout.started', 'alex@example.com', {
    name: 'Alex',
    plan_name: 'Pro Annual',
    amount_minor: 19900,
  }, { ui_locale: 'it', country: 'IT', currency: 'EUR', timezone: 'Europe/Rome', scope_key: 'ch_123' }),
);
```

```html
<iframe src="https://mail.example.com/?embed=1&site=acme&lang=it" style="width:100%;height:760px;border:0;border-radius:12px;"></iframe>
```

---

## Adattatori provider (BYO-Email)

| Provider | Descrizione | Configurazione richiesta |
| --- | --- | --- |
| `cloudflare` | Cloudflare Email Sending nativo (binding o API REST) | `EMAIL_SENDER` o `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | API HTTP Resend | `RESEND_API_KEY` o `provider_config.apiKey` |
| `smtp` | Relay SMTP / HTTP-to-SMTP (SES, Postfix) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Inoltra il JSON renderizzato al tuo endpoint | `provider_config.url` (+ `secret` HMAC opzionale) |
| `mock` | Simulatore locale gratuito | Nessuna |

---

## Lingue UI, Token e Test

- **10 lingue integrate**: Aggiungi o rimuovi una lingua in 1 riga in `web/src/i18n/registry.ts`.
- **Token CSS `--ms-*`**: Personalizza colori e raggi in `web/src/styles/apple-glass.css`.
- **Test**: `npm test` · `npm run typecheck` · `npm run build`

## Licenza

MIT
