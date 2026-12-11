<div align="center">

# MailShell

**La console visuelle d’automatisation e-mail sans VPS, native Cloudflare, pour les indie hackers et équipes SaaS multi-projets.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · **Français** · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

Connectez votre propre fournisseur d’envoi (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook** ou **Mock** local), gérez vos e-mails transactionnels, automatisations comportementales, segments dynamiques et campagnes planifiées sur un nombre illimité de sites avec **1 Cloudflare Worker + 1 base D1 (`0–5 $/mois`)**, intégrez l’interface dans n’importe quel panneau d’administration (`?embed=1`) et personnalisez le thème via les tokens CSS `--ms-*`.

![Aperçu MailShell](./images/hero-overview.png)

---

## Pourquoi MailShell ?

Les développeurs indépendants et équipes SaaS sont souvent coincés entre deux extrêmes : les **paliers tarifaires SaaS par contact** (`100+ $/mois` dès que vous grandissez ou gérez plusieurs produits) et les **stacks auto-hébergées lourdes** (VPS + Docker + Postgres + ClickHouse). MailShell comble exactement cet écart :

| Critère | SaaS commercial *(Customer.io / Loops / Resend)* | Auto-hébergement lourd *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infrastructure** | Cloud propriétaire | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Zéro VPS)** |
| **Coût mensuel** | 35 – 300+ $/mois (paliers contacts/équipes) | 10 – 30 $/mois VPS + maintenance | **0 – 5 $/mois** + fournisseur BYO |
| **Multi-site / Multi-produit** | Équipes séparées ou forfaits supplémentaires | Mono-tenant ou configuration complexe | **Multi-site natif** (`acme`, `pulse`, `nova`) |
| **Cycle de vie + Segments** | Complet (Customer.io) / Basique (Resend) | Listmonk = campagnes ; Dittofeed = lourd | **Transactionnel + Règles + Segments + Campagnes** |
| **Intégrable dans votre admin** | Non | Non | **Oui** (`?embed=1&site=acme` ou `<MailShellApp />`) |
| **Verrouillage fournisseur** | Élevé | Moyen | **Zéro** (BYO + import/export JSON) |

---

## Piliers clés

![Automatisations et Studio de modèles MailShell](./images/hero-workflow.png)

1. **Exécution Edge sans VPS (`0–5 $/mois`)** : Tourne nativement sur Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`), avec verrous atomiques et reprise sur expiration.
2. **Architecture claire en 3 axes** :
   - **Transactionnel** *(OTP, reçus, alertes de facturation)* : Envoi immédiat, ignore le désabonnement marketing et les heures calmes.
   - **Automatisations comportementales** *(onboarding, activation, panier abandonné)* : Déclenchement par événement, délais, annulation sur objectif (`cancel_on_event`), ciblage par segment et **Data Hook pré-envoi** (`data_hook_url`).
   - **Campagnes planifiées** : Planifiez des envois multilingues des semaines ou une année à l’avance avec file paginée.
3. **Segments dynamiques + Découverte automatique de schéma** : Combinez attributs système (`country`, `locale`, `created_at`, `open_count_30d`), `traits` JSON libres, fréquence d’événements (`feature.used >= 3 in 7d`) et tags statiques avec aperçu SQL en direct (`GET /api/schema`).
4. **i18n mondial et garde-fous de délivrabilité** :
   - Découplage strict **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**.
   - Chaînes de repli BCP-47, `dir="rtl"` automatique et moteur de modèles sans `eval` (`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - **Heures calmes locales** (`22:00–08:00`), **limites de fréquence** (24h/7j), **liste d’exclusion rebonds/plaintes** et **désabonnement en un clic RFC 8058** (`/t/u/:token`).
5. **Découplage symétrique entrant & sortant** : `POST /api/events` (`idempotency_key`, `scope_key`), `data_hook_url` signé HMAC et `outbound_webhook_url` (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **Interface Apple Liquid Glass intégrable** : **10 langues intégrées** (`?lang=fr`), tokens CSS `--ms-*` et intégration `?embed=1&site=<slug>`.

---

## Démarrage local en 60 secondes

> **Prérequis** : Node.js `>= 22.12`.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker   # Terminal 1 (port 8787)
npm run dev          # Terminal 2 (port 5173)
```

Ouvrez `http://localhost:5173` (ou `http://localhost:8787` après `npm run build`).

---

## Déploiement en production (Cloudflare)

1. Créez la base D1 : `npx wrangler d1 create mailshell-db` et copiez `database_id` dans `wrangler.jsonc`.
2. Appliquez les migrations distantes *(ne lancez PAS `db:seed:local` en production)* : `npm run db:migrate:remote`.
3. Configurez `MAILSHELL_ENV="production"`, `MAILSHELL_PUBLIC_URL="https://mail.yourdomain.com"` et `npx wrangler secret put ADMIN_API_KEY`.
4. Déployez : `npm run deploy`.

---

## Intégration SDK (3 lignes) & Embed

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
  }, { ui_locale: 'fr', country: 'FR', currency: 'EUR', timezone: 'Europe/Paris', scope_key: 'ch_123' }),
);
```

```html
<iframe src="https://mail.example.com/?embed=1&site=acme&lang=fr" style="width:100%;height:760px;border:0;border-radius:12px;"></iframe>
```

---

## Adaptateurs de fournisseurs (BYO-Email)

| Fournisseur | Description | Configuration requise |
| --- | --- | --- |
| `cloudflare` | Cloudflare Email Sending natif (binding ou API REST) | `EMAIL_SENDER` ou `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | API HTTP Resend | `RESEND_API_KEY` ou `provider_config.apiKey` |
| `smtp` | Relais SMTP / HTTP-to-SMTP (SES, Postfix) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Transfère le JSON rendu vers votre endpoint | `provider_config.url` (+ `secret` HMAC optionnel) |
| `mock` | Simulateur local gratuit | Aucune |

---

## Langues UI, Tokens & Tests

- **10 langues intégrées** : Ajoutez ou supprimez une langue en 1 ligne dans `web/src/i18n/registry.ts`.
- **Tokens CSS `--ms-*`** : Personnalisez les couleurs et rayons dans `web/src/styles/apple-glass.css`.
- **Tests** : `npm test` · `npm run typecheck` · `npm run build`

## Licence

MIT
