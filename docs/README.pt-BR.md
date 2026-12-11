<div align="center">

# MailShell

**O console visual de automação de e-mail sem VPS e nativo na Cloudflare para indie hackers e times SaaS multiprojeto.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · **Português** · [Italiano](./README.it.md)

</div>

Traga seu próprio provedor de envio (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook** ou **Mock** local), gerencie e-mails transacionais, automações comportamentais, segmentos dinâmicos e campanhas agendadas em sites ilimitados com **1 Cloudflare Worker + 1 banco D1 (`$0–$5/mês`)**, incorpore em qualquer painel admin (`?embed=1`) e personalize a interface com tokens CSS `--ms-*`.

![Visão geral do MailShell](./images/hero-overview.png)

---

## Por que escolher o MailShell?

Desenvolvedores independentes e times SaaS enxutos costumam ficar presos entre dois extremos: **degraus caros de preço por contato em SaaS** (`$100+/mês` ao crescer ou operar vários projetos) e **stacks auto-hospedadas pesadas** (VPS + Docker + Postgres + ClickHouse). O MailShell preenche exatamente essa lacuna:

| Dimensão | SaaS comercial *(Customer.io / Loops / Resend)* | Auto-hospedado pesado *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infraestrutura** | Nuvem proprietária | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Zero VPS)** |
| **Custo mensal** | $35 – $300+/mês (faixas por contato/time) | $10 – $30/mês VPS + manutenção | **$0 – $5/mês** + provedor BYO |
| **Multisite / Multiproduto** | Times separados ou planos extras | Single-tenant ou setup complexo | **Multisite nativo** (`acme`, `pulse`, `nova`) |
| **Ciclo de vida + Segmentos** | Completo (Customer.io) / Básico (Resend) | Listmonk = disparos; Dittofeed = pesado | **Transacional + Regras + Segmentos + Campanhas** |
| **Incorporável no seu admin** | Não | Não | **Sim** (`?embed=1&site=acme` ou `<MailShellApp />`) |
| **Vendor Lock-in** | Alto | Médio | **Zero** (BYO + importar/exportar JSON) |

---

## Pilares principais

![Automações e Estúdio de Modelos do MailShell](./images/hero-workflow.png)

1. **Runtime Edge sem VPS (`$0–$5/mês`)**: Executa nativamente em Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`), com leases atômicos e recuperação de falhas.
2. **Arquitetura clara em 3 pilares**:
   - **Transacional** *(OTP, recibos, alertas de cobrança)*: Envio imediato; ignora descadastro de marketing e horário silencioso.
   - **Automações comportamentais** *(onboarding, ativação, carrinho abandonado)*: Disparadas por evento, com atraso, cancelamento automático (`cancel_on_event`), segmentos e **Data Hook pré-envio** (`data_hook_url`).
   - **Campanhas agendadas**: Planeje disparos multilíngues semanas ou um ano antes com enfileiramento paginado.
3. **Segmentos dinâmicos + Descoberta automática de esquema**: Combine atributos do sistema (`country`, `locale`, `created_at`, `open_count_30d`), `traits` JSON livres, frequência de eventos (`feature.used >= 3 in 7d`) e tags com prévia SQL ao vivo (`GET /api/schema`).
4. **i18n global e proteção de entregabilidade**:
   - Desacoplamento estrito: **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**.
   - Cadeias de fallback BCP-47, `dir="rtl"` automático e motor de templates sem `eval` (`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - **Horário silencioso local** (`22:00–08:00`), **limite de frequência** (24h/7d), **supressão de bounces/denúncias** e **descadastro em 1 clique RFC 8058** (`/t/u/:token`).
5. **Desacoplamento simétrico de entrada e saída**: `POST /api/events` (`idempotency_key`, `scope_key`), `data_hook_url` com assinatura HMAC e `outbound_webhook_url` (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **UI Apple Liquid Glass incorporável**: **10 idiomas nativos** (`?lang=pt-BR`), tokens CSS `--ms-*` e embed `?embed=1&site=<slug>`.

---

## Início local em 60 segundos

> **Pré-requisito**: Node.js `>= 22.12`.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker   # Terminal 1 (porta 8787)
npm run dev          # Terminal 2 (porta 5173)
```

Abra `http://localhost:5173` (ou `http://localhost:8787` após `npm run build`).

---

## Deploy em produção (Cloudflare)

1. Crie o banco D1: `npx wrangler d1 create mailshell-db` e cole o `database_id` em `wrangler.jsonc`.
2. Aplique migrações remotas *(NÃO rode `db:seed:local` em produção)*: `npm run db:migrate:remote`.
3. Configure `MAILSHELL_ENV="production"`, `MAILSHELL_PUBLIC_URL="https://mail.yourdomain.com"` e `npx wrangler secret put ADMIN_API_KEY`.
4. Faça o deploy: `npm run deploy`.

---

## SDK em 3 linhas e Embed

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
  }, { ui_locale: 'pt-BR', country: 'BR', currency: 'BRL', timezone: 'America/Sao_Paulo', scope_key: 'ch_123' }),
);
```

```html
<iframe src="https://mail.example.com/?embed=1&site=acme&lang=pt-BR" style="width:100%;height:760px;border:0;border-radius:12px;"></iframe>
```

---

## Adaptadores de provedores (BYO-Email)

| Provedor | Descrição | Configuração necessária |
| --- | --- | --- |
| `cloudflare` | Cloudflare Email Sending nativo (binding ou API REST) | `EMAIL_SENDER` ou `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | API HTTP do Resend | `RESEND_API_KEY` ou `provider_config.apiKey` |
| `smtp` | Relay SMTP / HTTP-to-SMTP (SES, Postfix) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Encaminha o JSON renderizado para o seu endpoint | `provider_config.url` (+ `secret` HMAC opcional) |
| `mock` | Simulador local gratuito | Nenhuma |

---

## Idiomas da UI, Tokens e Testes

- **10 idiomas integrados**: Adicione ou remova um idioma em 1 linha em `web/src/i18n/registry.ts`.
- **Tokens CSS `--ms-*`**: Personalize cores e bordas em `web/src/styles/apple-glass.css`.
- **Testes**: `npm test` · `npm run typecheck` · `npm run build`

## Licença

MIT
