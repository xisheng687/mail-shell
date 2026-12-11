<div align="center">

# MailShell

**专为多项目独立开发者与 SaaS 团队打造的零 VPS、Cloudflare 原生可视化邮件外壳。**

[English](../README.md) · **简体中文** · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

自由插拔你的发件通道（**Cloudflare Email Sending**、**Resend**、**SMTP**、**Webhook** 或本地 **Mock**），仅用 **1 个 Cloudflare Worker + 1 个 D1 数据库（月成本 `$0–$5`）** 即可统一管理不限数量站点的交易直发、行为自动化、动态分群与排期群发；支持 `?embed=1` 无缝嵌入任意 SaaS 后台，并通过 `--ms-*` CSS 变量自由定制界面风格。

![MailShell 概览](./images/hero-overview.png)

---

## 为什么选择 MailShell？

大多数独立开发者和精益 SaaS 团队往往被夹在两个极端之间：**按联系人计费的商业 SaaS 价格悬崖**（用户增长或运营多个项目后轻松突破 `$100+/月`），以及**沉重的自托管技术栈**（维护 VPS + Docker + Postgres + ClickHouse）。MailShell 正好填补了这一空白：

| 对比维度 | 商业 SaaS *(Customer.io / Loops / Resend)* | 重型自托管 *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **基础设施** | 闭源云服务 | VPS + Docker + Postgres (+ ClickHouse) | **1 个 Cloudflare Worker + 1 个 D1（零 VPS）** |
| **月度成本** | $35 – $300+/月（按联系人/团队阶梯暴涨） | $10 – $30/月 VPS + 运维精力 | **$0 – $5/月** + 自带发件通道 |
| **多站点 / 多产品** | 拆分团队或叠加购买套餐 | 单租户或配置繁琐 | **原生多站点**（`acme`、`pulse`、`nova`） |
| **自动化 + 人群分群** | 强 (Customer.io) / 基础 (Resend) | Listmonk 仅群发；Dittofeed 部署沉重 | **交易直发 + 行为规则 + 动态分群 + 全年排期** |
| **嵌入业务后台** | 不支持 | 不支持 | **原生支持**（`?embed=1&site=acme` 或 `<MailShellApp />`） |
| **厂商锁定** | 高 | 中 | **零锁定**（BYO 通道 + JSON 导入导出） |

---

## 核心特性

![MailShell 自动发信与模板工作台](./images/hero-workflow.png)

1. **零 VPS 边缘运行（`$0–$5/月`）**：原生运行在 Cloudflare Workers + D1 SQLite + Cron Triggers（`*/5 * * * *`），内置原子任务租约、超时回收与按次批量优化，轻松贴合 Cloudflare 免费/付费套餐预算。
2. **清晰的三类发信模型**：
   - **系统直发（Transactional）** *(验证码、收据、账单预警)*：即时发送，自动绕过营销退订与静默时段。
   - **行为跟进（Behavioral Automations）** *(新客引导、功能激活、弃购挽回)*：事件驱动，支持延迟发送、目标事件自动取消（`cancel_on_event`）、人群分群过滤以及可选的**发送前数据拉取（`data_hook_url`）**。
   - **排期计划（Scheduled Campaigns）**：提前数周乃至全年规划多语言定向群发，采用分页游标入队。
3. **动态分群 + 自动模式发现**：自由组合系统属性（`country`、`locale`、`created_at`、`open_count_30d`）、任意自定义 JSON `traits`、滑动窗口事件频次（如 `feature.used >= 3 in 7d`）与静态标签，支持实时 SQL 预览及零配置字段发现（`GET /api/schema`）。
4. **全球化 i18n 与送达率护栏**：
   - 严格解耦 **`locale` ≠ `country` ≠ `currency` ≠ `timezone`**（例如在美国的简体中文用户收到中文模板 + `USD` 金额 + 美国白天发信）。
   - 支持 BCP-47 方言回退链（`zh-Hans-MY → zh-Hans → en`、`zh-Hant-HK → zh-Hant → en`）、自动 `dir="rtl"`，以及零 `eval` 模板引擎（`{{formatMoney amount_minor currency}}`、`{{#if}}`、`{{#each}}`）。
   - 内置本地**静默时段**（`22:00–08:00`）、**营销频控**（24h/7d 上限）、**硬退信与投诉黑名单**以及 **RFC 8058 一键退订**（`/t/u/:token`）。
5. **双向解耦（入站事件 + 出站 Webhook）**：通过 `POST /api/events` 上报事件（支持 `idempotency_key` 与 `scope_key`），通过 HMAC 签名 `data_hook_url` 发送前拉取实时数据，并通过 `outbound_webhook_url` 回传标准化事件（`email.sent`、`email.failed`、`email.opened`、`email.clicked`、`contact.unsubscribed`）。
6. **可嵌入、可换肤的 Apple Liquid Glass 界面**：内置 **10 国界面语言**（`?lang=zh-CN`）、`--ms-*` CSS 设计变量，并支持 `?embed=1&site=<slug>` iframe 或 React 组件直接嵌入。

---

## 60 秒本地快速启动

> **环境要求**：Node.js `>= 22.12`（Wrangler 与 `node:sqlite` 测试所需）。

```bash
# 1. 安装依赖并生成本地环境变量文件
npm install
cp .dev.vars.example .dev.vars

# 2. 执行本地 D1 数据库结构迁移
npm run db:migrate:local

# 3. 写入通用演示数据（acme、pulse、nova，仅使用 mock 通道）
npm run db:seed:local

# 4. 启动 Cloudflare Worker API（终端 1，端口 8787）
npm run dev:worker

# 5. 启动 Vite React 控制台（终端 2，端口 5173）
npm run dev
```

打开 `http://localhost:5173`（或执行 `npm run build` 后访问 `http://localhost:8787`）。

---

## 生产部署清单（Cloudflare）

1. **创建 D1 数据库**：
   ```bash
   npx wrangler d1 create mailshell-db
   ```
   将返回的 `database_id` 填入 `wrangler.jsonc`。
2. **执行线上结构迁移** *(切勿在生产环境执行 `db:seed:local`)*：
   ```bash
   npm run db:migrate:remote
   ```
3. **配置生产环境变量与密钥**：
   - `MAILSHELL_ENV = "production"`
   - `MAILSHELL_PUBLIC_URL = "https://mail.yourdomain.com"` *(用于生成打开/点击追踪与一键退订链接)*
   - `ADMIN_API_KEY` *(Worker Secret，保护所有管理端 `/api/*` 接口)*：
     ```bash
     npx wrangler secret put ADMIN_API_KEY
     ```
   - 按需配置发件通道密钥（`RESEND_API_KEY`、`CF_API_TOKEN`、`SMTP_PASSWORD`）及 `CORS_ORIGINS`。
4. **构建并部署**：
   ```bash
   npm run deploy
   ```

---

## 3 行 SDK 与事件接口接入（`POST /api/events`）

### 方式 A：零依赖 TypeScript SDK（`sdk/mailshell-client.ts`）

兼容 Cloudflare Workers（`ctx.waitUntil`）、Next.js、Node 18+ 与 Deno：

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
    ui_locale: 'zh-Hans',
    country: 'US',
    currency: 'USD',
    timezone: 'America/Los_Angeles',
    scope_key: 'ch_123',
    idempotency_key: 'evt_ch_123_started',
  }),
);
```

### 方式 B：直接调用 HTTP / `curl`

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

当 `checkout.completed` 到达时，MailShell 会自动取消该收件人对应 `scope_key` 下尚未发出的跟进任务。

---

## 嵌入任意 SaaS 后台

### 1. 一行 `<iframe>` 嵌入

自动隐藏外层侧边栏并锁定单一站点：

```html
<iframe
  src="https://mail.example.com/?embed=1&site=acme&lang=zh-CN"
  style="width:100%;height:760px;border:0;border-radius:12px;"
></iframe>
```

### 2. 直接引入 React 组件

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

## 发件通道适配器（BYO-Email）

每个站点可独立选择发件通道（并支持为营销邮件单独隔离发信通道）：

| 通道 | 说明 | 所需配置 / 环境变量 |
| --- | --- | --- |
| `cloudflare` | 原生 Cloudflare Email Sending（`EMAIL_SENDER` 绑定或 REST API） | `EMAIL_SENDER` 绑定或 `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API（`https://api.resend.com/emails`） | `RESEND_API_KEY` 或 `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP 中继（如 Amazon SES / Postfix） | `host`、`port`、`username`、`password` / `relayUrl` |
| `webhook` | 将渲染后的邮件 JSON 转发到你自己的服务端点 | `provider_config.url`（可选 HMAC `secret`） |
| `mock` | 零成本本地/测试模拟器，记录日志并支持追踪预览 | 无需配置 |

---

## 自定义界面语言与设计变量

- **内置 10 国界面语言**：`zh-CN`、`zh-TW`、`en`、`ja`、`ko`、`fr`、`de`、`es`、`pt-BR`、`it`，可通过左下角选择器或 `?lang=zh-CN` 随时切换。
- **1 行代码增删语言**：
  1. 复制 `web/src/i18n/locales/` 下任意语言文件并翻译（`TranslationDict` 编译期确保字段完整）。
  2. 在 `web/src/i18n/registry.ts` 的 `UI_LOCALES` 中增删一行即可。
- **通过 `--ms-*` CSS 变量定制品牌视觉**：覆写 `web/src/styles/apple-glass.css` 中的 `--ms-accent`、`--ms-canvas`、`--ms-glass-bg`、`--ms-card-bg`、`--ms-radius-*` 或 `--ms-font-sans` 即可快速贴合你的产品风格。

---

## 开发与测试

```bash
npm test          # 运行 Vitest 单元测试与 D1 集成测试（node:sqlite）
npm run typecheck # TypeScript 严格类型检查（tsc --noEmit）
npm run build     # 构建前端产物到 dist/
```

## 开源协议

MIT
