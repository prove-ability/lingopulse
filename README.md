# LingoPulse (Phase 1 Starter)

동적 다국어(i18n) OTA 배포, 실제 화면 번역 QA, 카피 A/B 테스트를 하나로 묶은 SDK 모노레포 초기 구조입니다.

## 디렉터리 구조

```text
lingopulse/
├── packages/
│   ├── core/              # @lingopulse/core — Zero-dep 런타임 엔진 (캐시, 폴백, 보간, 한국어 조사, A/B 버킷팅, 배치 전송)
│   ├── react/             # @lingopulse/react — CopyProvider, useT, <T /> (Hydration-safe)
│   ├── i18next-adapter/   # @lingopulse/i18next-adapter — 기존 i18next 백엔드 플러그인
│   └── db/                # @lingopulse/db — PostgreSQL schema.sql & Drizzle ORM 스키마
└── (추후) apps/web/       # Next.js App Router 관리자 대시보드 & 수집 API
```

## 시작 방법 (Node.js 20+ & pnpm 필요)

```bash
pnpm install
pnpm typecheck
pnpm build
```

1. `.env.example`을 복사해 `.env`를 작성합니다.
2. PostgreSQL(Supabase 또는 Neon)에 `packages/db/schema.sql`을 적용합니다.
3. 추후 `apps/web`에 Next.js 대시보드와 `/api/v1/*` 라우트를 추가해 연결합니다.

## 주요 설계 원칙
- **읽기/쓰기 분리:** 고객 앱은 Immutable 버전 번들 + 짧은 TTL `manifest.json`만 CDN에서 조회합니다.
- **Hydration-safe:** 기본 `applyMode: 'next-load'`로 SSR 불일치와 깜빡임을 방지합니다.
- **런타임 AI 호출 0회:** AI 번역/검수/카피 추천은 대시보드에서 관리자가 요청할 때만 실행됩니다.
- **키 분리:** 브라우저용 `pk_*`(읽기·텔레메트리 전용)와 서버/CI용 `sk_*`(임포트·배포 전용, SHA-256 해시 저장)를 분리합니다.
