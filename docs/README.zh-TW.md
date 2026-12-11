<div align="center">

# MailShell

**專為多專案獨立開發者與 SaaS 團隊打造的零 VPS、Cloudflare 原生視覺化郵件外殼。**

[English](../README.md) · [简体中文](./README.zh-CN.md) · **繁體中文** · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

自由插拔你的寄信通道（**Cloudflare Email Sending**、**Resend**、**SMTP**、**Webhook** 或本機 **Mock**），僅需 **1 個 Cloudflare Worker + 1 個 D1 資料庫（月成本 `$0–$5`）** 就能統一管理不限數量站點的交易直發、行為自動化、動態分群與排程群發；支援 `?embed=1` 無縫嵌入任意 SaaS 後台，並透過 `--ms-*` CSS 變數自由客製化介面風格。

![MailShell 總覽](./images/hero-overview.png)

---

## 為什麼選擇 MailShell？

多數獨立開發者與精實 SaaS 團隊常卡在兩個極端之間：**按聯絡人計費的商業 SaaS 價格懸崖**（成長或經營多專案後輕易突破 `$100+/月`），以及**沉重的自託管架構**（維運 VPS + Docker + Postgres + ClickHouse）。MailShell 正好補齊這塊空白：

| 比較項目 | 商業 SaaS *(Customer.io / Loops / Resend)* | 重型自託管 *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **基礎設施** | 閉源雲端服務 | VPS + Docker + Postgres (+ ClickHouse) | **1 個 Cloudflare Worker + 1 個 D1（零 VPS）** |
| **月度成本** | $35 – $300+/月（依人數／團隊階梯暴漲） | $10 – $30/月 VPS + 維運心力 | **$0 – $5/月** + 自帶寄信通道 |
| **多站點 / 多產品** | 拆分團隊或疊加方案 | 單租戶或設定繁瑣 | **原生多站點**（`acme`、`pulse`、`nova`） |
| **自動化 + 受眾分群** | 強 (Customer.io) / 基礎 (Resend) | Listmonk 僅群發；Dittofeed 部署沉重 | **系統直發 + 行為規則 + 動態分群 + 全年排程** |
| **嵌入業務後台** | 不支援 | 不支援 | **原生支援**（`?embed=1&site=acme` 或 `<MailShellApp />`） |
| **廠商鎖定** | 高 | 中 | **零鎖定**（BYO 通道 + JSON 匯入匯出） |

---

## 核心特性

![MailShell 自動發信與範本工作台](./images/hero-workflow.png)

1. **零 VPS 邊緣運算（`$0–$5/月`）**：原生運行於 Cloudflare Workers + D1 SQLite + Cron Triggers（`*/5 * * * *`），內建原子任務租約、逾時回收與批次查詢最佳化，輕鬆契合 Cloudflare 免費／付費方案配額。
2. **清晰的三類寄信架構**：
   - **系統直發（Transactional）** *(驗證碼、收據、帳單通知)*：即時寄出，自動略過行銷退訂與勿擾時段。
   - **行為跟進（Behavioral Automations）** *(新手引導、功能啟用、棄購挽回)*：事件驅動，支援延遲寄送、目標事件自動取消（`cancel_on_event`）、受眾分群篩選及可選的**寄送前資料拉取（`data_hook_url`）**。
   - **排程計畫（Scheduled Campaigns）**：提前數週乃至全年規劃多語系定向群發，採用分頁游標入佇列。
3. **動態分群 + 自動結構探索**：自由組合系統屬性（`country`、`locale`、`created_at`、`open_count_30d`）、自訂 JSON `traits`、滑動視窗事件頻次（如 `feature.used >= 3 in 7d`）與靜態標籤，提供即時 SQL 預覽與零設定欄位探索（`GET /api/schema`）。
4. **全球化 i18n 與送達率護欄**：
   - 嚴格解耦 **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**（例如在美國的繁中用戶收到繁中範本 + `USD` 金額 + 美國白天寄送）。
   - 支援 BCP-47 方言回退鏈（`zh-Hant-HK → zh-Hant → en`、`zh-Hans-MY → zh-Hans → en`）、自動 `dir="rtl"`，以及零 `eval` 範本引擎（`{{formatMoney amount_minor currency}}`、`{{#if}}`、`{{#each}}`）。
   - 內建當地**勿擾時段**（`22:00–08:00`）、**行銷頻率上限**（24h/7d）、**硬退信與檢舉黑名單**及 **RFC 8058 一鍵退訂**（`/t/u/:token`）。
5. **雙向解耦（入站事件 + 出站 Webhook）**：透過 `POST /api/events` 上報事件（支援 `idempotency_key` 與 `scope_key`），透過 HMAC 簽章 `data_hook_url` 於寄送前拉取即時變數，並以 `outbound_webhook_url` 回傳標準化事件（`email.sent`、`email.failed`、`email.opened`、`email.clicked`、`contact.unsubscribed`）。
6. **可嵌入、可客製的 Apple Liquid Glass 介面**：內建 **10 國介面語言**（`?lang=zh-TW`）、`--ms-*` CSS 設計變數，並支援 `?embed=1&site=<slug>` iframe 或 React 元件嵌入。

---

## 60 秒本機快速啟動

> **環境需求**：Node.js `>= 22.12`（Wrangler 與 `node:sqlite` 測試所需）。

```bash
# 1. 安裝相依套件並建立本機環境變數檔
npm install
cp .dev.vars.example .dev.vars

# 2. 執行本機 D1 資料表遷移
npm run db:migrate:local

# 3. 寫入通用示範資料（acme、pulse、nova，僅使用 mock 通道）
npm run db:seed:local

# 4. 啟動 Cloudflare Worker API（終端機 1，埠號 8787）
npm run dev:worker

# 5. 啟動 Vite React 主控台（終端機 2，埠號 5173）
npm run dev
```

開啟 `http://localhost:5173`（或執行 `npm run build` 後開啟 `http://localhost:8787`）。

---

## 正式環境部署清單（Cloudflare）

1. **建立 D1 資料庫**：
   ```bash
   npx wrangler d1 create mailshell-db
   ```
   將回傳的 `database_id` 填入 `wrangler.jsonc`。
2. **執行遠端結構遷移** *(請勿在正式環境執行 `db:seed:local`)*：
   ```bash
   npm run db:migrate:remote
   ```
3. **設定正式環境變數與金鑰**：
   - `MAILSHELL_ENV = "production"`
   - `MAILSHELL_PUBLIC_URL = "https://mail.yourdomain.com"` *(用於開信／點擊追蹤與一鍵退訂連結)*
   - `ADMIN_API_KEY` *(Worker Secret，保護所有管理端 `/api/*` API)*：
     ```bash
     npx wrangler secret put ADMIN_API_KEY
     ```
   - 依需求設定寄信通道金鑰（`RESEND_API_KEY`、`CF_API_TOKEN`、`SMTP_PASSWORD`）與 `CORS_ORIGINS`。
4. **建置並部署**：
   ```bash
   npm run deploy
   ```

---

## 3 行 SDK 與事件 API 串接（`POST /api/events`）

### 方式 A：零相依 TypeScript SDK（`sdk/mailshell-client.ts`）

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
    checkout_url: 'https://acme.example.com/checkout/ch_123',
  }, {
    ui_locale: 'zh-TW',
    country: 'TW',
    currency: 'TWD',
    timezone: 'Asia/Taipei',
    scope_key: 'ch_123',
    idempotency_key: 'evt_ch_123_started',
  }),
);
```

### 方式 B：直接呼叫 HTTP / `curl`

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

---

## 嵌入任意 SaaS 後台

```html
<iframe
  src="https://mail.example.com/?embed=1&site=acme&lang=zh-TW"
  style="width:100%;height:760px;border:0;border-radius:12px;"
></iframe>
```

或直接引入 React 元件：

```tsx
import { MailShellApp } from './web/src/MailShellApp';

export function AdminEmailTab() {
  return <MailShellApp apiBase="https://mail.example.com" siteSlug="acme" embedded />;
}
```

---

## 寄信通道適配器（BYO-Email）

| 通道 | 說明 | 所需設定 / 環境變數 |
| --- | --- | --- |
| `cloudflare` | 原生 Cloudflare Email Sending（`EMAIL_SENDER` 綁定或 REST API） | `EMAIL_SENDER` 綁定或 `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API（`https://api.resend.com/emails`） | `RESEND_API_KEY` 或 `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP 中繼（如 Amazon SES / Postfix） | `host`、`port`、`username`、`password` / `relayUrl` |
| `webhook` | 將渲染後的郵件 JSON 轉發至自訂端點 | `provider_config.url`（可選 HMAC `secret`） |
| `mock` | 零成本本機／測試模擬器，記錄日誌並支援追蹤預覽 | 無需設定 |

---

## 客製介面語言與設計變數

- **內建 10 國介面語言**：`zh-CN`、`zh-TW`、`en`、`ja`、`ko`、`fr`、`de`、`es`、`pt-BR`、`it`，可透過左下角選單或 `?lang=zh-TW` 切換。
- **1 行程式碼增刪語言**：複製 `web/src/i18n/locales/` 內任一語系檔並翻譯，再於 `web/src/i18n/registry.ts` 的 `UI_LOCALES` 註冊即可。
- **透過 `--ms-*` CSS 變數客製視覺**：覆寫 `web/src/styles/apple-glass.css` 中的 `--ms-accent`、`--ms-canvas`、`--ms-glass-bg`、`--ms-card-bg` 等變數。

---

## 開發與測試

```bash
npm test          # 執行 Vitest 單元測試與 D1 整合測試（node:sqlite）
npm run typecheck # TypeScript 嚴格型別檢查（tsc --noEmit）
npm run build     # 建置前端產物至 dist/
```

## 授權條款

MIT
