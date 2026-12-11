<div align="center">

# MailShell

**La consola visual de automatización de correo sin VPS y nativa en Cloudflare para indie hackers y equipos SaaS multiproyecto.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · **Español** · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

Conecta tu propio proveedor de envío (**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook** o **Mock** local), gestiona correos transaccionales, automatizaciones por comportamiento, segmentos dinámicos y campañas programadas en sitios ilimitados con **1 Cloudflare Worker + 1 base D1 (`$0–$5/mes`)**, incrústalo en cualquier panel de administración (`?embed=1`) y personaliza la interfaz con tokens CSS `--ms-*`.

![Resumen de MailShell](./images/hero-overview.png)

---

## ¿Por qué MailShell?

Los desarrolladores independientes y equipos SaaS suelen quedar atrapados entre dos extremos: **saltos agresivos de precios SaaS por contacto** (`$100+/mes` al crecer o gestionar varios productos) y **stacks autoalojados pesados** (VPS + Docker + Postgres + ClickHouse). MailShell cubre exactamente ese vacío:

| Dimensión | SaaS comercial *(Customer.io / Loops / Resend)* | Autoalojado pesado *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **Infraestructura** | Nube propietaria | VPS + Docker + Postgres (+ ClickHouse) | **1 Cloudflare Worker + 1 D1 (Cero VPS)** |
| **Costo mensual** | $35 – $300+/mes (escalado por contacto/equipo) | $10 – $30/mes VPS + mantenimiento | **$0 – $5/mes** + proveedor BYO |
| **Multisitio / Multiproducto** | Equipos separados o planes extra | Monoinquilino o configuración compleja | **Multisitio nativo** (`acme`, `pulse`, `nova`) |
| **Ciclo de vida + Segmentos** | Completo (Customer.io) / Básico (Resend) | Listmonk = solo envíos masivos; Dittofeed = pesado | **Transaccional + Reglas + Segmentos + Campañas** |
| **Incrustable en tu admin** | No | No | **Sí** (`?embed=1&site=acme` o `<MailShellApp />`) |
| **Bloqueo de proveedor** | Alto | Medio | **Cero** (BYO + importar/exportar JSON) |

---

## Pilares principales

![Automatizaciones y Estudio de Plantillas de MailShell](./images/hero-workflow.png)

1. **Runtime Edge sin VPS (`$0–$5/mes`)**: Funciona de forma nativa en Cloudflare Workers + D1 SQLite + Cron Triggers (`*/5 * * * *`) con bloqueos atómicos y recuperación ante fallos.
2. **Arquitectura clara de 3 vías**:
   - **Transaccional** *(OTP, recibos, alertas de cobro)*: Envío inmediato; omite bajas de marketing y horas silenciosas.
   - **Automatizaciones por comportamiento** *(onboarding, activación, carrito abandonado)*: Basadas en eventos, con retrasos, cancelación automática (`cancel_on_event`), segmentos y **Data Hook previo al envío** (`data_hook_url`).
   - **Campañas programadas**: Planifica envíos multilingües con semanas o un año de antelación mediante encolado paginado.
3. **Segmentos dinámicos + Descubrimiento automático de esquema**: Combina atributos del sistema (`country`, `locale`, `created_at`, `open_count_30d`), `traits` JSON libres, frecuencia de eventos (`feature.used >= 3 in 7d`) y etiquetas con vista previa SQL en vivo (`GET /api/schema`).
4. **i18n global y protección de entregabilidad**:
   - Desacoplamiento estricto: **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**.
   - Cadenas de respaldo BCP-47, `dir="rtl"` automático y motor de plantillas sin `eval` (`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - **Horas silenciosas locales** (`22:00–08:00`), **límites de frecuencia** (24h/7d), **listas de supresión por rebotes/quejas** y **baja en un clic RFC 8058** (`/t/u/:token`).
5. **Desacoplamiento simétrico entrante y saliente**: `POST /api/events` (`idempotency_key`, `scope_key`), `data_hook_url` firmado con HMAC y `outbound_webhook_url` (`email.sent`, `email.failed`, `email.opened`, `email.clicked`, `contact.unsubscribed`).
6. **UI Apple Liquid Glass incrustable**: **10 idiomas integrados** (`?lang=es`), tokens CSS `--ms-*` e incrustación `?embed=1&site=<slug>`.

---

## Inicio local en 60 segundos

> **Requisito**: Node.js `>= 22.12`.

```bash
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker   # Terminal 1 (puerto 8787)
npm run dev          # Terminal 2 (puerto 5173)
```

Abre `http://localhost:5173` (o `http://localhost:8787` tras `npm run build`).

---

## Despliegue a producción (Cloudflare)

1. Crea la base D1: `npx wrangler d1 create mailshell-db` y copia `database_id` en `wrangler.jsonc`.
2. Aplica migraciones remotas *(NO ejecutes `db:seed:local` en producción)*: `npm run db:migrate:remote`.
3. Configura `MAILSHELL_ENV="production"`, `MAILSHELL_PUBLIC_URL="https://mail.yourdomain.com"` y `npx wrangler secret put ADMIN_API_KEY`.
4. Despliega: `npm run deploy`.

---

## SDK en 3 líneas e incrustación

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
  }, { ui_locale: 'es', country: 'ES', currency: 'EUR', timezone: 'Europe/Madrid', scope_key: 'ch_123' }),
);
```

```html
<iframe src="https://mail.example.com/?embed=1&site=acme&lang=es" style="width:100%;height:760px;border:0;border-radius:12px;"></iframe>
```

---

## Adaptadores de proveedores (BYO-Email)

| Proveedor | Descripción | Configuración requerida |
| --- | --- | --- |
| `cloudflare` | Cloudflare Email Sending nativo (binding o API REST) | `EMAIL_SENDER` o `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | API HTTP de Resend | `RESEND_API_KEY` o `provider_config.apiKey` |
| `smtp` | Relay SMTP / HTTP-to-SMTP (SES, Postfix) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | Reenvía el JSON renderizado a tu propio endpoint | `provider_config.url` (+ `secret` HMAC opcional) |
| `mock` | Simulador local sin costo | Ninguna |

---

## Idiomas UI, Tokens y Pruebas

- **10 idiomas integrados**: Añade o elimina un idioma en 1 línea desde `web/src/i18n/registry.ts`.
- **Tokens CSS `--ms-*`**: Personaliza colores y radios en `web/src/styles/apple-glass.css`.
- **Pruebas**: `npm test` · `npm run typecheck` · `npm run build`

## Licencia

MIT
