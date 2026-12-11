<div align="center">

# MailShell

**멀티 프로젝트 인디 해커와 SaaS 팀을 위한 VPS 없는 Cloudflare 네이티브 비주얼 이메일 자동화 셸.**

[English](../README.md) · [简体中文](./README.zh-CN.md) · [繁體中文](./README.zh-TW.md) · [日本語](./README.ja.md) · **한국어** · [Français](./README.fr.md) · [Deutsch](./README.de.md) · [Español](./README.es.md) · [Português](./README.pt-BR.md) · [Italiano](./README.it.md)

</div>

원하는 발송 채널(**Cloudflare Email Sending**, **Resend**, **SMTP**, **Webhook**, 로컬 **Mock**)을 자유롭게 연결하고, **Cloudflare Worker 1개 + D1 데이터베이스 1개(월 `$0–$5`)**만으로 여러 사이트의 트랜잭션 알림, 행동 기반 자동화, 동적 세그먼트, 예약 캠페인을 통합 관리하세요. `?embed=1`로 어떤 SaaS 관리자 페이지에도 바로 임베드할 수 있으며, `--ms-*` CSS 토큰으로 UI를 손쉽게 커스터마이징할 수 있습니다.

![MailShell 대시보드 개요](./images/hero-overview.png)

---

## 왜 MailShell인가요?

인디 개발자와 소규모 SaaS 팀은 흔히 **연락처 수에 따라 급등하는 SaaS 요금 절벽**(`$100+/월`)과 **무거운 셀프호스팅 스택**(VPS + Docker + Postgres + ClickHouse 관리) 사이에 갇히곤 합니다. MailShell은 그 정확한 빈틈을 해결합니다:

| 비교 항목 | 상용 SaaS *(Customer.io / Loops / Resend)* | 무거운 셀프호스팅 *(Dittofeed / Mautic / Listmonk)* | **MailShell** |
| --- | --- | --- | --- |
| **인프라** | 폐쇄형 클라우드 | VPS + Docker + Postgres (+ ClickHouse) | **Cloudflare Worker 1개 + D1 1개 (VPS 불필요)** |
| **월간 비용** | $35 – $300+/월 (연락처/팀별 급등) | $10 – $30/월 VPS + 운영 부담 | **$0 – $5/월** + BYO 발송 채널 |
| **멀티 사이트 / 멀티 제품** | 팀 분리 또는 추가 요금제 | 단일 테넌트 또는 복잡한 설정 | **네이티브 멀티 사이트** (`acme`, `pulse`, `nova`) |
| **자동화 + 세그먼트** | 강력 (Customer.io) / 기본 (Resend) | Listmonk는 대량 발송 전용; Dittofeed는 무거움 | **트랜잭션 + 규칙 + 동적 세그먼트 + 연간 예약** |
| **관리자 페이지 임베드** | 미지원 | 미지원 | **지원** (`?embed=1&site=acme` / `<MailShellApp />`) |
| **벤더 종속성** | 높음 | 보통 | **없음** (BYO 프로바이더 + JSON 내보내기/가져오기) |

---

## 핵심 기능

![MailShell 자동 발송 및 템플릿 스튜디오](./images/hero-workflow.png)

1. **VPS 없는 엣지 런타임 (`$0–$5/월`)**: Cloudflare Workers + D1 SQLite + Cron Triggers(`*/5 * * * *`)에서 네이티브로 실행되며, 원자적 작업 리스와 타임아웃 복구로 Cloudflare 무료/유료 쿼리 한도 내에서 안정적으로 동작합니다.
2. **명확한 3가지 발송 모델**:
   - **트랜잭션 (Transactional)** *(OTP, 영수증, 결제 알림)*: 즉시 발송되며 마케팅 수신거부와 방해금지 시간을 우회합니다.
   - **행동 자동화 (Behavioral Automations)** *(온보딩 드립, 기능 활성화, 장바구니 이탈)*: 이벤트 트리거, 지연 발송, 목표 이벤트 발생 시 자동 취소(`cancel_on_event`), 세그먼트 타겟팅 및 발송 직전 **Data Hook(`data_hook_url`)** 지원.
   - **예약 캠페인 (Scheduled Campaigns)**: 몇 주에서 1년 뒤까지의 다국어 타겟 발송을 커서 기반 페이지네이션으로 안전하게 예약합니다.
3. **동적 세그먼트 + 자동 스키마 탐색**: 시스템 속성(`country`, `locale`, `created_at`, `open_count_30d`), 커스텀 JSON `traits`, 기간별 이벤트 빈도(`feature.used >= 3 in 7d`), 정적 태그를 조합해 실시간 SQL 미리보기를 제공합니다(`GET /api/schema`).
4. **글로벌 i18n 및 도달률 안전장치**:
   - **`locale` ≠ `country` ≠ `currency` ≠ `timezone`** 완전 분리 (예: 미국 거주 한국어 사용자에게 한국어 템플릿 + `USD` 통화 + 미국 낮 시간대 발송).
   - BCP-47 폴백 체인, 자동 `dir="rtl"`, eval 없는 안전한 템플릿 엔진(`{{formatMoney amount_minor currency}}`, `{{#if}}`, `{{#each}}`).
   - 현지 **방해금지 시간**(`22:00–08:00`), **발송 빈도 제한**(24h/7d), **하드 바운스/스팸 차단 목록**, **RFC 8058 원클릭 수신거부**(`/t/u/:token`).
5. **대칭형 인바운드 & 아웃바운드 웹훅**: `POST /api/events`(`idempotency_key`, `scope_key`), HMAC 서명 `data_hook_url`, 그리고 발송·오픈·클릭·수신거부 상태를 호스트 SaaS로 되돌려주는 `outbound_webhook_url`을 제공합니다.
6. **임베드 & 커스터마이징 가능한 Apple Liquid Glass UI**: **10개 UI 언어**(`?lang=ko`), `--ms-*` CSS 토큰, `?embed=1&site=<slug>` iframe 및 React 컴포넌트를 지원합니다.

---

## 60초 로컬 빠른 시작

> **필수 환경**: Node.js `>= 22.12` (Wrangler 및 `node:sqlite` 테스트에 필요).

```bash
# 1. 의존성 설치 및 로컬 환경 변수 생성
npm install
cp .dev.vars.example .dev.vars

# 2. 로컬 D1 마이그레이션 적용
npm run db:migrate:local

# 3. 일반 데모 데이터 로드 (acme, pulse, nova — mock 프로바이더 전용)
npm run db:seed:local

# 4. Cloudflare Worker API 실행 (터미널 1, 포트 8787)
npm run dev:worker

# 5. Vite React 콘솔 실행 (터미널 2, 포트 5173)
npm run dev
```

`http://localhost:5173` (또는 `npm run build` 후 `http://localhost:8787`)을 여세요.

---

## 프로덕션 배포 체크리스트 (Cloudflare)

1. **D1 데이터베이스 생성**: `npx wrangler d1 create mailshell-db` 실행 후 `database_id`를 `wrangler.jsonc`에 입력합니다.
2. **원격 마이그레이션 적용** *(프로덕션에 `db:seed:local`을 실행하지 마세요)*: `npm run db:migrate:remote`
3. **필수 프로덕션 변수 및 시크릿 설정**:
   - `MAILSHELL_ENV = "production"`
   - `MAILSHELL_PUBLIC_URL = "https://mail.yourdomain.com"`
   - `npx wrangler secret put ADMIN_API_KEY`
   - 필요에 따라 `RESEND_API_KEY`, `CF_API_TOKEN`, `SMTP_PASSWORD`, `CORS_ORIGINS` 설정.
4. **빌드 및 배포**: `npm run deploy`

---

## 3줄 SDK 및 이벤트 API 연동 (`POST /api/events`)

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
    ui_locale: 'ko',
    country: 'KR',
    currency: 'KRW',
    timezone: 'Asia/Seoul',
    scope_key: 'ch_123',
    idempotency_key: 'evt_ch_123_started',
  }),
);
```

---

## SaaS 관리자 페이지에 임베드하기

```html
<iframe
  src="https://mail.example.com/?embed=1&site=acme&lang=ko"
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

## 발송 프로바이더 어댑터 (BYO-Email)

| 프로바이더 | 설명 | 필수 설정 / 환경 변수 |
| --- | --- | --- |
| `cloudflare` | 네이티브 Cloudflare Email Sending (바인딩 또는 REST API) | `EMAIL_SENDER` 또는 `CF_ACCOUNT_ID` + `CF_API_TOKEN` |
| `resend` | Resend HTTP API (`https://api.resend.com/emails`) | `RESEND_API_KEY` 또는 `provider_config.apiKey` |
| `smtp` | SMTP / HTTP-to-SMTP 릴레이 (Amazon SES / Postfix 등) | `host`, `port`, `username`, `password` / `relayUrl` |
| `webhook` | 렌더링된 이메일 JSON을 자체 엔드포인트로 전달 | `provider_config.url` (선택적 HMAC `secret`) |
| `mock` | 비용 없는 로컬·스테이징 시뮬레이터 | 설정 불필요 |

---

## UI 언어 및 디자인 토큰 커스터마이징

- **10개 UI 언어 기본 제공**: `zh-CN`, `zh-TW`, `en`, `ja`, `ko`, `fr`, `de`, `es`, `pt-BR`, `it` (`?lang=ko` 또는 사이드바 하단에서 전환).
- **1줄로 언어 추가/제거**: `web/src/i18n/locales/`에 번역 파일을 추가하고 `web/src/i18n/registry.ts`의 `UI_LOCALES`에 등록하세요.
- **`--ms-*` CSS 토큰**: `web/src/styles/apple-glass.css` 변수를 재정의해 브랜드 테마에 맞출 수 있습니다.

---

## 개발 및 테스트

```bash
npm test          # Vitest 단위 및 D1 통합 테스트 실행 (node:sqlite)
npm run typecheck # TypeScript 타입 검사 (tsc --noEmit)
npm run build     # 프론트엔드 번들 빌드 (dist/)
```

## 라이선스

MIT
