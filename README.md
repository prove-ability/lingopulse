# LingoPulse (Phase 1 Starter)

동적 다국어(i18n) OTA 배포, 실제 화면 번역 QA, 카피 A/B 테스트를 하나로 묶은 SDK 모노레포입니다.

## 확정 기술 스택
- **SDK:** `@lingopulse/core` (Zero-dep TS), `@lingopulse/react`, `@lingopulse/i18next-adapter`
- **API (`apps/api`):** **Hono** on **Cloudflare Workers** (V8 Isolate) + R2 내장 바인딩 + Smart Placement
- **대시보드 (`apps/dashboard`):** **Vite + React + Tailwind CSS** (정적 SPA)
- **DB:** **Neon PostgreSQL** (`@neondatabase/serverless`) + Drizzle ORM
- **정적 번들 CDN:** **Cloudflare R2** (egress 0원, Immutable 버전 번들 + 짧은 TTL `manifest.json`)

## 디렉터리 구조

```text
lingopulse/
├── apps/
│   ├── api/               # Hono API (Cloudflare Workers, R2 바인딩, Neon/Drizzle)
│   └── dashboard/         # Vite + React + Tailwind 관리자 대시보드 (5개 메뉴 초안)
├── packages/
│   ├── core/              # @lingopulse/core — 런타임 엔진 (캐시, 폴백, 보간, 한국어 조사, A/B 버킷팅)
│   ├── react/             # @lingopulse/react — CopyProvider, useT, <T /> (Hydration-safe)
│   ├── i18next-adapter/   # @lingopulse/i18next-adapter — 기존 i18next 백엔드 플러그인
│   └── db/                # @lingopulse/db — PostgreSQL schema.sql & Drizzle ORM 스키마
└── docs/                  # 제품 기획서 & Phase 1 설계 문서
```

## 시작 방법 (Node.js 22+, 권장: 26 LTS & pnpm 필요)

```bash
pnpm install
pnpm typecheck
pnpm build
```

1. Neon PostgreSQL 프로젝트 생성 후 `packages/db/schema.sql`을 적용합니다.
2. Cloudflare R2 버킷(`lingopulse-bundles`)을 생성하고 `apps/api/wrangler.toml`을 확인합니다.
3. `wrangler secret put DATABASE_URL`로 Neon 연결 문자열을 등록합니다.
4. 로컬 개발: `pnpm --filter @lingopulse/api dev` / `pnpm --filter @lingopulse/dashboard dev`

## 주요 설계 원칙
- **읽기/쓰기 분리:** 고객 앱은 Immutable 버전 번들 + 짧은 TTL `manifest.json`만 CDN에서 조회합니다.
- **Hydration-safe:** 기본 `applyMode: 'next-load'`로 SSR 불일치와 깜빡임을 방지합니다.
- **런타임 AI 호출 0회:** AI 번역/검수/카피 추천은 대시보드에서 관리자가 요청할 때만 실행됩니다.
- **키 분리:** 브라우저용 `pk_*`(읽기·텔레메트리 전용)와 서버/CI용 `sk_*`(임포트·배포 전용, SHA-256 해시 저장)를 분리합니다.
