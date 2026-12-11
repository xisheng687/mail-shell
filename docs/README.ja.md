<div align="center">

# MailShell

**複数プロジェクトを運営する個人開発者・SaaSチーム向けの、VPS不要・Cloudflareネイティブなビジュアルメール自動化シェル。**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · **日本語** · [한국어](./README.ko.md) · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

お好みの送信プロバイダー（**Cloudflare Email Sending**、**Resend**、**SMTP**、**Webhook**、ローカル **Mock**）を自由に切り替え、**Cloudflare Worker 1つ + D1 データベース 1つ（月額 `$0–$5`）** で複数サイトのトランザクション配信、行動オートメーション、動的セグメント、年間配信スケジュールを一元管理できます。`?embed=1` で任意の SaaS 管理画面に埋め込み可能で、`--ms-*` CSS トークンで UI も自在にカスタマイズできます。

![MailShell 概要](./images/hero-overview.png)

---

## なぜ MailShell なのか？

個人開発者や小規模 SaaS チームは、**連絡先数に応じた高額な SaaS 課金**（成長や複数プロダクト運営で月額 `$100+` に跳ね上がる）と、**重いセルフホスト構成**（VPS + Docker + Postgres + ClickHouse の保守負担）の間で悩みがちです。MailShell はその空白を埋めます：

| 比較項目 | 商用 SaaS *(Customer.io / Loops / Resend)* | 重量級セルフホスト *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **インフラ** | プロプライエタリクラウド | VPS + Docker + Postgres (+ ClickHouse) | **Cloudflare Worker × 1 + D1 × 1（VPS不要）** |
| **月額コスト** | $35 – $300+/月（件数・チーム課金） | $10 – $30/月 VPS + 保守コスト | **$0 – $5/月** + BYO 送信チャネル |
| **マルチサイト対応** | チーム分割・追加プランが必要 | 単一テナントまたは複雑な構成 | **ネイティブ複数サイト**（`acme`、`pulse`、`nova`） |
| **自動化 + セグメント** | 高機能 (Customer.io) / 基本 (Resend) | Listmonk は一斉配信のみ；Dittofeed は重い | **即時配信 + 行動ルール + 動的セグメント + 予約配信** |
| **管理画面への埋め込み** | 非対応 | 非対応 | **対応**（`?embed=1&site=acme` / `<MailShellApp />`） |
| **ベンダーロックイン** | 高 | 中 | **ゼロ**（BYO プロバイダー + JSON 入出力） |

---

## コア機能

![MailShell 自動配信とテンプレートスタジオ](./images/hero-workflow.png)

1. **VPS不要のエッジ実行（`$0–$5/月`）**：Cloudflare Workers + D1 SQLite + Cron Triggers（`*/5 * * * *`）でネイティブ動作。ジョブの原子リースとタイムアウト回収を備え、Cloudflare 無料・有料枠内で軽快に動作します。
2. **明確な3つの配信モデル**：
   - **トランザクション（Transactional）** *(認証コード、領収書、課金アラート)*：即時配信。配信停止とおやすみ時間帯をバイパス。
   - **行動オートメーション（Behavioral Automations）** *(オンボーディング、機能活用リマインド、カゴ落ち防止)*：イベントトリガー、遅延送信、目標イベントでの自動キャンセル（`cancel_on_event`）、セグメント指定、送信直前の **Data Hook（`data_hook_url`）** に対応。
   - **配信スケジュール（Scheduled Campaigns）**：数週間〜1年先までの多言語配信をページネーション付きキューで安全に予約。
3. **動的セグメント + 自動スキーマ検出**：システム属性（`country`、`locale`、`created_at`、`open_count_30d`）、任意の JSON `traits`、期間内イベント回数（`feature.used >= 3 in 7d`）、静的タグを組み合わせてリアルタイム抽出（`GET /api/schema` で自動補完）。
4. **グローバル i18n と到達率ガードレール**：
   - **`locale` ≠ `country` ≠ `currency` ≠ `timezone`** を厳密に分離（例：米国在住の日本語ユーザーに日本語文面 + `USD` 表示 + 米国の日中に配信）。
   - BCP-47 フォールバックチェーン（`zh-Hans-MY → zh-Hans → en` 等）、自動 `dir="rtl"`、eval 不使用のテンプレートエンジン（`{{formatMoney amount_minor currency}}`、`{{#if}}`、`{{#each}}`）。
   - 現地**おやすみ時間帯**（`22:00–08:00`）、**送信頻度制限**（24h/7d）、**バウンス・迷惑メール抑止リスト**、**RFC 8058 ワンクリック配信停止**（`/t/u/:token`）。
5. **双方向デカップリング（インバウンド & アウトバウンド）**：`POST /api/events`（`idempotency_key`・`scope_key` 対応）、HMAC 署名付き `data_hook_url`、さらに配信・開封・クリック・配信停止を通知する `outbound_webhook_url` を完備。
6. **埋め込み可能＆10言語対応の Apple Liquid Glass UI**：10言語 UI（`?lang=ja`）、`--ms-*` CSS トークン、`?embed=1&site=<slug>` 埋め込みに対応。

---

## 60秒ローカルクイックスタート

> **前提条件**：Node.js `>= 22.12`（Wrangler および `node:sqlite` テストに必要）。

```bash
# 1. 依存関係のインストールとローカル環境変数の作成
npm install
cp .dev.vars.example .dev.vars

# 2. ローカル D1 マイグレーション適用
npm run db:migrate:local

# 3. 汎用デモデータの投入（acme / pulse / nova、Mock プロバイダーのみ）
npm run db:seed:local

# 4. Cloudflare Worker API 起動（ターミナル 1、ポート 8787）
npm run dev:worker

# 5. Vite React コンソール起動（ターミナル 2、ポート 5173）
npm run dev
```

`http://localhost:5173`（または `npm run build` 後に `http://localhost:8787`）を開きます。

---

## 本番デプロイ手順（Cloudflare）

1. **D1 データベースを作成**：`npx wrangler d1 create mailshell-db` を実行し、`database_id` を `wrangler.jsonc` に設定します。
2. **リモートへマイグレーション適用** *(本番 DB に `db:seed:local` は実行しないでください)*：`npm run db:migrate:remote`
3. **必須の本番変数・シークレットを設定**：
   - `MAILSHELL_ENV = "production"`
   - `MAILSHELL_PUBLIC_URL = "https://mail.yourdomain.com"`
   - `npx wrangler secret put ADMIN_API_KEY`
   - 必要に応じて `RESEND_API_KEY`、`CF_API_TOKEN`、`SMTP_PASSWORD`、`CORS_ORIGINS` を設定。
4. **ビルド＆デプロイ**：`npm run deploy`

---

## 3行 SDK・イベント API 連携（`POST /api/events`）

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
    ui_locale: 'ja',
    country: 'JP',
    currency: 'JPY',
    timezone: 'Asia/Tokyo',
    scope_key: 'ch_123',
    idempotency_key: 'evt_ch_123_started',
  }),
);
```

---

## SaaS 管理画面への埋め込み

```html
<iframe
  src="https://mail.example.com/?embed=1&site=acme&lang=ja"
  style="width:100%;height:760px;border:0;border-radius:12px;"
></iframe>
```

```tsx
import { MailShellApp } from './web/src/MailShellApp';

export function AdminEmailTab() {
  return <MailShellApp apiBase="https://mail.example.com" siteSlug="acme" embedded />;
}
```

---

## プロバイダーアダプター（BYO-Email）

| プロバイダー | 説明 | 必要な設定 / 環境変数 |
| --- | --- | --- |
| `cloudflare` | ネイティブ Cloudflare Email Sending（バインディング / REST API） | `EMAIL_SENDER` または `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API（`https://api.resend.com/emails`） | `RESEND_API_KEY` または `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP リレー（Amazon SES / Postfix 等） | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | レンダリング済みメール JSON を独自エンドポイントへ転送 | `provider_config.url`（任意で HMAC `secret`） |
| `mock` | ゼロコストのローカル検証シミュレーター | 設定不要 |

---

## 言語・UI トークンのカスタマイズ

- **10言語対応**：`zh-CN`、`zh-TW`、`en`、`ja`、`ko`、`fr`、`de`、`es`、`pt-BR`、`it`（サイドバーまたは `?lang=ja` で切替）。
- **1行で言語を追加・削除**：`web/src/i18n/locales/` に翻訳ファイルを追加し、`web/src/i18n/registry.ts` の `UI_LOCALES` に登録するだけ。
- **`--ms-*` CSS トークン**：`web/src/styles/apple-glass.css` の変数を上書きして自社ブランドに合わせられます。

---

## 開発・テスト

```bash
npm test          # Vitest ユニット＆D1 統合テスト（node:sqlite）
npm run typecheck # TypeScript 型チェック（tsc --noEmit）
npm run build     # フロントエンドビルド（dist/）
```

## ライセンス

MIT
