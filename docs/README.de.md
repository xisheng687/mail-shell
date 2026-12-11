<div align="center">

# MailShell

**Die VPS-freie, Cloudflare-native visuelle E-Mail-Automatisierungs-Shell für Multi-Projekt-Indie-Hacker & SaaS-Teams.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · **Deutsch** · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

Verbinden Sie Ihren eigenen E-Mail-Anbieter (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook** oder lokales **Mock**), verwalten Sie Transaktions-E-Mails, Verhaltens-Automationen, dynamische Segmente und geplante Kampagnen für beliebig viele Sites auf **1 Cloudflare Worker + 1 D1-Datenbank (`0–5 $/Monat`)**, betten Sie die Konsole in jedes SaaS-Adminpanel ein (`?embed=1`) und passen Sie das Design per `--ms-*` CSS-Tokens an.

![MailShell Übersicht](./images/hero-overview.png)

---

## Warum MailShell?

Indie-Entwickler und schlanke SaaS-Teams stecken oft zwischen zwei Extremen fest: **kontaktbasierten SaaS-Preis-Klippen** (`100+ $/Monat` bei Wachstum oder mehreren Produkten) und **schweren Self-Hosting-Stacks** (VPS + Docker + Postgres + ClickHouse). MailShell schließt genau diese Lücke:

| Kriterium | Kommerzielles SaaS *(Customer.io / Loops / Resend)* | Schweres Self-Hosting *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infrastruktur** | Proprietäre Cloud | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Kein VPS)** |
| **Monatliche Kosten** | 35 – 300+ $/Monat (Kontakt-/Team-Staffeln) | 10 – 30 $/Monat VPS + Wartung | **0 – 5 $/Monat** + BYO-Versand |
| **Multi-Site / Multi-Produkt** | Getrennte Teams oder Zusatzpläne | Single-Tenant oder komplex | **Natives Multi-Site** (`acme`, `pulse`, `nova`) |
| **Lifecycle + Segmente** | Voll (Customer.io) / Basis (Resend) | Listmonk = nur Newsletter; Dittofeed = schwer | **Transaktional + Regeln + Segmente + Kampagnen** |
| **Im Admin einbettbar** | Nein | Nein | **Ja** (`?embed=1&site=acme` oder `<MailShellApp />`) |
| **Vendor Lock-in** | Hoch | Mittel | **Keiner** (BYO-Provider + JSON Export/Import) |

---

## Kernfunktionen

![MailShell Automationen und Vorlagenstudio](./images/hero-workflow.png)

1. **VPS-freie Edge-Laufzeit (`0–5 $/Monat`)**: Läuft nativ auf Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`) mit atomaren Job-Leases und Timeout-Wiederherstellung.
2. **Klares 3-Säulen-Versandmodell**:
   - **Transaktional** *(OTP, Rechnungen, Zahlungshinweise)*: Sofortversand, umgeht Marketing-Abmeldungen & Ruhezeiten.
   - **Verhaltens-Automationen** *(Onboarding, Aktivierung, Warenkorbabbrüche)*: Event-gesteuert mit Verzögerungen, Ziel-Abbruch (`cancel_on_event`), Segment-Filter und optionalem **Pre-Send Data Hook** (`data_hook_url`).
   - **Geplante Kampagnen**: Planen Sie mehrsprachige Aussendungen Wochen oder ein ganzes Jahr im Voraus per Cursor-Pagination.
3. **Dynamische Segmente + Auto-Schema-Erkennung**: Kombinieren Sie Systemattribute (`country`, `locale`, `created_at`, `open_count_30d`), beliebige JSON-`traits`, Event-Häufigkeit (`feature.used >= 3 in 7d`) und Tags mit Live-SQL-Vorschau (`GET /api/schema`).
4. **Globale i18n & Zustellbarkeits-Schutz**:
   - Strikt entkoppelt: **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**.
   - BCP-47 Fallback-Ketten, automatisches `dir="rtl"`, eval-freie Template-Engine (`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - Lokale **Ruhezeiten** (`22:00–08:00`), **Frequenzbegrenzung** (24h/7T), **Bounce-/Beschwerde-Sperrlisten** und **RFC 8058 One-Click-Abmeldung** (`/t/u/:token`).
5. **Symmetrische Ein- & Ausgangs-Entkopplung**: `POST /api/events` (`idempotency_key`, `scope_key`), HMAC-signierter `data_hook_url` und `outbound_webhook_url` (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **Einbettbare Apple Liquid Glass UI**: **10 integrierte UI-Sprachen** (`?lang=de`), `--ms-*` CSS-Tokens und `?embed=1&site=<slug>`.

---

## 60-Sekunden-Schnellstart (Lokal)

> **Voraussetzung**: Node.js `>= 22.12`.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker   # Terminal 1 (Port 8787)
npm run dev          # Terminal 2 (Port 5173)
```

Öffnen Sie `http://localhost:5173` (oder `http://localhost:8787` nach `npm run build`).

---

## Produktions-Deployment (Cloudflare)

1. D1-Datenbank erstellen: `npx wrangler d1 create mailshell-db` und `database_id` in `wrangler.jsonc` eintragen.
2. Remote-Migrationen ausführen *(KEIN `db:seed:local` in Produktion)*: `npm run db:migrate:remote`.
3. `MAILSHELL_ENV="production"`, `MAILSHELL_PUBLIC_URL="https://mail.yourdomain.com"` und `npx wrangler secret put ADMIN_API_KEY` setzen.
4. Deployen: `npm run deploy`.

---

## 3-Zeilen-SDK & Embed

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
  }, { ui_locale: 'de', country: 'DE', currency: 'EUR', timezone: 'Europe/Berlin', scope_key: 'ch_123' }),
);
```

```html
<iframe src="https://mail.example.com/?embed=1&site=acme&lang=de" style="width:100%;height:760px;border:0;border-radius:12px;"></iframe>
```

---

## Anbieter-Adapter (BYO-Email)

| Anbieter | Beschreibung | Erforderliche Konfiguration |
| --- | --- | --- |
| `cloudflare` | Natives Cloudflare Email Sending (Binding oder REST API) | `EMAIL_SENDER` oder `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API | `RESEND_API_KEY` oder `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP-Relay (SES, Postfix) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Leitet gerenderte E-Mail-JSONs an Ihren Endpoint weiter | `provider_config.url` (+ optionales HMAC-`secret`) |
| `mock` | Kostenloser lokaler Simulator | Keine |

---

## Sprachen, Design-Tokens & Tests

- **10 UI-Sprachen**: Neue Sprachen in 1 Zeile über `web/src/i18n/registry.ts` hinzufügen oder entfernen.
- **`--ms-*` CSS-Tokens**: Farben und Radien in `web/src/styles/apple-glass.css` anpassen.
- **Tests**: `npm test` · `npm run typecheck` · `npm run build`

## Lizenz

MIT
