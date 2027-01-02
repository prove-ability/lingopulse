# LingoPulse — 허점 검수 & Phase 1 기술 설계서

> **SDK 캐시 복구** — [Core 업그레이드 안내](../packages/core/README.md#upgrading-from-020)를 참고하세요. 0.2.0이 내장 문구와 OTA 문구를 합쳐 저장한 캐시는 사용하지 않습니다. 앱 기본 번역으로 시작해 CDN에서 검증한 번들만 새 캐시에 저장합니다. 저장이 끝나면 해당 프로젝트·환경의 이전 번역 캐시만 정리합니다. `next-load`는 다음 클라이언트 시작 시, `immediate`는 내려받은 직후 반영합니다. 이전 버전으로 롤백한 경우에도 요청 순서와 매니페스트를 기준으로 반영합니다.

> 작업용 코드명 **`LingoPulse` (`@lingopulse/*`)** 기준으로 작성했습니다. 공개 런칭 전에는 npm scope와 도메인(`.com`, `.dev`, `.io`) 중복 여부를 반드시 확인하세요.

---

## 1. 기존 기획 허점 검수 (Red-Team Audit)

| # | 발견한 허점 | 터졌을 때 벌어지는 일 | 설계 보완책 (이번 스펙에 반영) |
|---|---|---|---|
| **1** | **같은 JSON 덮어쓰기 캐시 문제** | 배포 직후 캐시 때문에 일부 유저만 구버전 노출, 롤백 시 반영 지연 | **Immutable 버전 번들**(`v{n}.{hash}.json`) + 짧은 TTL의 **포인터 `manifest.json`** (`max-age=15, stale-while-revalidate=60`) |
| **2** | **SSR / Hydration Mismatch & 깜빡임** | Next.js에서 서버 HTML ≠ 클라이언트 OTA 문구로 에러 및 화면 깜빡임 | 기본 `applyMode: 'next-load'` (현재 렌더는 fallback/캐시 유지, 새 번들은 백그라운드 저장 후 다음 로드 적용). 즉시 교체는 클라이언트 마운트 이후에만 허용 |
| **3** | **인컨텍스트 편집 보안 구멍** | `?edit=true`만으로 외부인이 미공개 드래프트 열람·변조 시도 가능 | 대시보드 발급 **단기 서명 토큰(TTL 15~30분)** + 프로젝트 `allowed_origins` 검증 필수 |
| **4** | **API 키 권한 분리** | 브라우저나 CI에 노출된 키로 과도한 권한 행사 | 공개 SDK 키, CLI 읽기·쓰기 키, 전체 권한 비밀 키를 구분하고 SHA-256 해시로 인증 |
| **5** | **복수형 · 중첩 키 · 변수 파괴** | `i18next` 중첩 JSON 임포트 실패, 비개발자 수정 중 `{price}` 삭제로 앱 오류 | 내부 표준 모델 `namespace` + `dot.key` + `placeholders` 메타 추출. **변수 불일치 시 배포 차단 경고/거부** |
| **6** | **A/B 테스트 중복 집계 · 통계 오판 · PII** | 리렌더마다 노출수 뻥튀기, 소수 트래픽에서 성급한 승자 확정, 개인정보 이슈 | PII 없는 익명 `anon_id` 해시, `(session_id, experiment_id, variant)` 중복 제거, **최소 표본 미달 경고 + 자동 승격 금지** |
| **7** | **Dead Key 오판 & 이벤트 폭탄** | 결제완료·드문 에러 문구를 안 쓰는 키로 착각해 삭제, 무료 고객 이벤트 폭주 | `last_seen_at`은 **90일 미관측 기준** + 샘플링(1~5%) 전송. 원시 이벤트 장기 보관 대신 **일별 집계 테이블** 사용 |
| **8** | **다중 테넌트 / 결제 / 세금 사각지대** | 추후 팀/요금제 붙일 때 DB 전면 마이그레이션, 해외 VAT 처리 복잡 | 초기 스키마부터 모든 리소스에 `org_id`/`project_id` + 인덱스 적용. 글로벌 과금은 MoR(Polar/Paddle/LemonSqueezy), 국내는 토스페이먼츠 선택지 분리 |

---

## 2. 네이밍 & 기술 스택 확정

### 네이밍 (작업용 확정 + 대안)
- **확정 코드명:** **`LingoPulse`** (`@lingopulse/core`, `@lingopulse/react`, `@lingopulse/i18next-adapter`, `@lingopulse/db`)
  - 이유: `Lingo`(다국어) + `Pulse`(실시간 OTA · 라이브 QA · 전환 맥락)가 제품 정체성 A→B→C를 그대로 표현
- **대안 후보 (도메인 중복 시 교체):** `CopyDeck` (`@copydeck/*`), `VerbaKit` (`@verbakit/*`), `Glossa` (`@glossa/*`)

### 1인 개발 저비용 · 최고 성능 확정 스택

| 레이어 | 선택 기술 | 선택 이유 |
|---|---|---|
| **모노레포** | `pnpm` Workspaces + TypeScript 5 (strict) | SDK/DB/API/대시보드 타입 100% 공유, 빌드 속도 빠름 |
| **Core SDK** | `@lingopulse/core` (Zero-dependency TS) | 초경량 번들, 웹·모바일 공통 사용 |
| **Web SDK** | `@lingopulse/react` (React 18/19, Next.js 호환) | Hydration-safe, DOM 잘림 감지·인컨텍스트 훅 내장 |
| **호환 어댑터** | `@lingopulse/i18next-adapter` | 기존 `i18next` 팀 5분 연동 (flatten/unflatten 지원) |
| **API 서버 (`apps/api`)** | **Hono** on **Cloudflare Workers** (V8 Isolate) | 콜드 스타트 거의 없음, 전 세계 Edge 응답, R2 내장 바인딩으로 HTTP 오버헤드 제거 |
| **대시보드 (`apps/dashboard`)** | **Vite + React + Tailwind CSS** (정적 SPA) | RSC 복잡도 없음, 정적 자산 무료 호스팅, 탭/검색/편집 즉시 반응 |
| **DB / ORM** | **Neon PostgreSQL** (`@neondatabase/serverless`) + Drizzle ORM | 무료 티어 + 사용량 종량제(최소료 0원), TCP 풀 걱정 없이 Workers와 즉시 연동 |
| **정적 번들 CDN** | **Cloudflare R2** + Custom Domain CDN | 10 GB 무료 + Egress 과금 0원으로 무료 플랜 트래픽 방어 |
| **AI (Phase 2+)** | Provider 추상화 인터페이스 + BYOK 옵션 | 경량 모델(Flash/Mini급) 교체 및 고객 자체 키 허용 |

> **성능 팁:** Neon DB 프로젝트는 주 사용자와 가까운 리전(한국/아시아는 싱가포르·도쿄 등)에 생성하고, Workers의 **Smart Placement**를 켜서 DB 쿼리 왕복 지연(RTT)을 최소화합니다. 텔레메트리는 `c.executionCtx.waitUntil(...)`로 비동기 처리합니다.

---

## 3. DB 스키마 설계 (Phase 1 핵심 + Phase 2~4 확장 대비)

전체 실행 가능한 SQL은 [schema.sql](file:///C:/Users/a0103/.gemini/antigravity/scratch/lingopulse/packages/db/schema.sql), Drizzle 스키마는 [schema.ts](file:///C:/Users/a0103/.gemini/antigravity/scratch/lingopulse/packages/db/src/schema.ts)에 작성합니다.

```mermaid
erDiagram
    organizations ||--o{ org_members : has
    organizations ||--o{ projects : owns
    projects ||--o{ environments : has
    projects ||--o{ api_keys : issues
    projects ||--o{ namespaces : groups
    namespaces ||--o{ string_keys : contains
    string_keys ||--o{ translations : localized_as
    environments ||--o{ releases : publishes
    environments ||--o{ release_audit_events : records
    environments ||--o{ release_requests : reviews
    environments ||--o{ experiments : runs
    experiments ||--o{ experiment_variants : splits
    experiments ||--o{ experiment_daily_stats : aggregates
    string_keys ||--o{ qa_issues : flagged_in
    projects ||--o{ glossary_terms : defines
```

### 핵심 설계 포인트
- **매니페스트 포인터 롤백 구조:** `environments.active_release_id`가 현재 활성 `releases.id`를 가리키고, 각 `releases`는 불변 `bundle_manifest`와 `release_snapshots`를 보존합니다. 롤백 = 포인터 변경 + `manifest.json` 재업로드. 클라이언트 반영 시점은 캐시와 SDK 적용 방식에 따라 달라진다.
- **초안 비교**는 선택한 환경의 활성 스냅샷과 프로젝트에 저장된 번역을 네임스페이스·키·언어별로 비교합니다. 첫 배포 전에는 모두 추가로, 배포 후 보관한 키는 삭제로 표시합니다. 롤백하면 복구한 버전이 기준이 됩니다. 미저장 편집, 메타데이터, A/B 실험은 제외합니다. 검색과 필터는 비교 화면에만 적용되며 배포 범위는 그대로입니다.
- **보안:** `api_keys`에는 평문 키를 저장하지 않고 `key_prefix`(화면 표시용)와 `key_hash`(SHA-256)만 저장합니다.
- **원가 방어:** `experiment_daily_stats`는 `(experiment_id, variant_key, locale, stat_date)` 유니크 키로 일별 업서트(upsert)해 원시 이벤트 폭탄을 막습니다.
- **한국어/ICU QA 대비:** `string_keys.placeholders`에 `{name}`, `{count}` 등 필수 토큰을 캐시하고, `max_length`·`context_note`를 함께 저장해 AI 번역 및 QA 정확도를 높입니다.

---

## 4. CDN 매니페스트 & SDK / API 스펙

### 4-1. Edge CDN 정적 번들 규격 (읽기 경로 — 무장애)

대시보드 설정에서 SDK용 `project` 값(`deliveryKey`)을 복사합니다. 새 프로젝트의 값은 `lp-`로 시작하는 고유 식별자입니다. 아래 `my-saas`는 기존 주소를 유지한 프로젝트의 예입니다. [기존 DB 전환 절차](./cdn-delivery.md)를 참고하세요.

**포인터 매니페스트** (`GET https://lingopulse-cdn.proveailab.dev/v1/{deliveryKey}/{env}/manifest.json`)
- 헤더: `Cache-Control: public, max-age=15, stale-while-revalidate=60`
```json
{
  "schemaVersion": 1,
  "project": "my-saas",
  "env": "prod",
  "releaseVersion": 42,
  "publishedAt": "2026-12-23T14:00:00Z",
  "defaultLocale": "ko",
  "locales": {
    "ko": {
      "common": {
        "url": "https://lingopulse-cdn.proveailab.dev/v1/my-saas/prod/bundles/v42/ko.common.a1b2c3d4.json",
        "hash": "a1b2c3d4",
        "bytes": 1840
      }
    },
    "en": {
      "common": {
        "url": "https://lingopulse-cdn.proveailab.dev/v1/my-saas/prod/bundles/v42/en.common.e5f6a7b8.json",
        "hash": "e5f6a7b8",
        "bytes": 2110
      }
    }
  },
  "activeExperiments": []
}
```

**불변 번역 번들** (`GET .../bundles/v42/ko.common.a1b2c3d4.json`)
- 헤더: `Cache-Control: public, max-age=31536000, immutable`
```json
{
  "locale": "ko",
  "namespace": "common",
  "version": 42,
  "messages": {
    "checkout.cta": "{planName}{planName|으로/로} 시작하기",
    "nav.pricing": "요금제",
    "greeting": "안녕하세요, {name}님!"
  }
}
```
> Core SDK는 `|{var}|조사1/조사2` 같은 **한국어 조사 자동 선택 문법**을 내장 지원해 LLM 없이 0원으로 자연스러운 문장을 렌더링합니다(추후 `{count}` 복수형과 ICU 확장).

### 4-2. 수집 · 관리 API 엔드포인트 (쓰기 경로)

| 메서드 & 경로 | 인증 | 용도 | Phase |
|---|---|---|---|
| `POST /api/v1/sdk/telemetry` | `pk_*` + Origin 체크 | QA 메타(`lastSeen`, 오버플로우 샘플) · 활성 실험 노출/전환 배치 수신 | 1~4 |
| `POST /api/v1/auth/browser-session` | 대시보드 출처 + 서명된 사용자 세션 | 기존 만료 시각을 유지하는 HttpOnly 쿠키 설정 | 1 |
| `POST /api/v1/auth/browser-session/restore` | 대시보드 출처 + 복원 헤더 | 현재 사용자와 만료 시각만 반환. 미로그인·만료 시 `user: null`. [복원 전용 한도](./slack-approvals.md#session-restore-limits) 초과 시 `429`, `Retry-After: 10` | 1 |
| `DELETE /api/v1/auth/browser-session` | 대시보드 출처 + 사용자 ID 헤더 | 브라우저 세션 종료. 다른 계정의 쿠키는 유지하고 409 반환 | 1 |
| `GET /api/v1/projects/:id/overview` | 세션 / 전체 권한 키 / CLI 읽기·쓰기 | CLI는 프로젝트 UUID·언어·네임스페이스만 조회 | v0.3 |
| `GET /api/v1/projects/:id/strings` | 세션 / 전체 권한 키 / CLI 읽기·쓰기 | CLI는 번역과 변수 검사에 필요한 값만 조회 | v0.3 |
| `POST /api/v1/projects/:id/import` | 편집 권한 세션 / 전체 권한 키 | 대시보드 JSON 일괄 임포트 | 1 |
| `GET /api/v1/projects/:id/export` | 세션 / 전체 권한 키 / CLI 읽기·쓰기 | 현재 편집 중인 번역 JSON 조회 (미배포 문구 포함) | 1 |
| `POST /api/v1/projects/:id/import/checked` | 편집 권한 세션 / 전체 권한 키 / CLI 쓰기 | [CLI](../packages/cli/README.md) 파일 단위 조건부 저장, 충돌 시 409 | v0.3 |
| `GET /api/v1/projects/:id/slack/approvals` | 소유자·관리자 세션 | 사용 가능 여부와 본인의 연결 상태만 조회 | 1 |
| `PUT /api/v1/projects/:id/slack/approvals` | 소유자 세션 | `{"enabled":true}`로 Slack 버튼 활성화. 해제 시 연결 및 코드 삭제 | 1 |
| `POST /api/v1/projects/:id/slack/approvals/link` | 소유자·관리자 세션 | 본인이 발급한 5분짜리 `code`로 계정 연결 | 1 |
| `DELETE /api/v1/projects/:id/slack/approvals/link` | 소유자·관리자 세션 | 본인 계정 연결 해제 | 1 |
| `POST /api/v1/slack/interactions` | Slack 앱 서명 | 검증한 버튼 요청을 비동기로 처리. HTTP 200은 수신 확인이며 실제 결과는 감사 로그에 표시 | 1 |
| `GET /api/v1/projects/:id/releases/audit?env=prod` | 프로젝트 세션 / 전체 권한 키 | 환경별 감사 로그 최신 20건. `requestId`로 특정 요청 이력만 조회 가능. 다음 페이지는 같은 환경에서 `cursor`에 직전 응답의 `nextCursor`를 전달 | 1 |
| `GET /api/v1/projects/:id/releases/diff?env=staging` | 프로젝트 세션 / 전체 권한 키 | 환경별 활성 버전과 저장된 번역의 차이 조회. `env`는 dev, staging, prod 중 하나. 활성 스냅샷이 누락되면 409 | 1 |
| `GET /api/v1/projects/:id/releases/requests?env=prod` | 프로젝트 세션 / 전체 권한 키 | 대기 중인 요청과 재검토 필요 여부 조회 | 1 |
| `POST /api/v1/projects/:id/releases/requests` | 편집자 세션 | `env`, `reviewToken`, 선택 입력인 `notes`로 요청 | 1 |
| `POST /api/v1/projects/:id/releases/requests/:requestId/reject` | 소유자·관리자 세션 | `{}` 또는 `notes`에 반려 사유를 담아 전달 | 1 |
| `POST /api/v1/projects/:id/releases` | 소유자·관리자 세션 / 직접 배포 시 전체 권한 키 | 승인 배포는 모든 환경에서 `requestId`와 `reviewToken` 필수. 직접 배포는 prod에서 검토 토큰 필수 | 1 |
| `GET /api/v1/projects/:id/releases/compare?env=prod&from=:from&to=:rid` | 프로젝트 세션 / 전체 권한 키 | 같은 환경의 릴리스 UUID 두 개를 비교. `from=active`로 현재 버전과 비교한 경우에만 롤백용 `reviewToken` 반환 | 1 |
| `POST /api/v1/projects/:id/releases/:rid/rollback` | 소유자·관리자 세션 / 전체 권한 키 | 모든 환경에서 롤백 검토용 `reviewToken` 필수. 검토한 활성 버전과 일치할 때만 선택한 릴리스로 전환 | 1 |
| `POST /api/v1/edit-sessions` | 세션 | 인컨텍스트 편집용 단기 서명 토큰(TTL 30m) 발급 | 3 |
| `POST /api/v1/ai/translate` | 세션 | 변경분 배치 AI 맥락 번역 (용어집/말투 주입 + 캐싱) | 2 |

### 배포 요청과 승인

1. 편집자는 dev, staging, prod 중 환경을 선택하고 저장한 초안과 현재 배포본을 비교합니다. 요청 시 변경 내역과 필수 변수를 검증합니다. 요청만으로 배포본이나 CDN은 바뀌지 않습니다.
2. 다른 계정의 소유자나 관리자가 같은 환경에서 **배포 요청 검토**를 선택합니다. 요청자와 메모, 추가·수정·삭제 내역, 기본 언어, A/B 실험 변경 여부를 확인하고 **승인 후 배포** 또는 **반려**를 선택합니다. 승인은 원래 요청의 메모를 유지합니다. 자신의 요청을 승인하거나 반려할 수 없습니다.
3. 환경마다 한 건만 대기할 수 있습니다. 대기 중에는 전체 권한 키를 포함한 직접 배포를 409 `REQUEST_PENDING`으로 차단합니다. 요청·결정에는 로그인 세션이 필요합니다. 편집자는 직접 배포하거나 롤백할 수 없습니다.
4. 서버는 배포 직전에 요청 ID, 검토한 버전과 현재 권한을 다시 확인합니다. 초안·기본 언어·활성 배포본·실행 중인 실험이 달라졌거나 요청자가 편집 권한을 잃으면 승인할 수 없습니다. 편집자가 새 요청으로 대체하거나 검토자가 반려합니다. 중복 요청과 오래된 확인은 자동으로 재시도하지 않습니다.
5. 기존 DB에는 [마이그레이션 003](../packages/db/migrations/003-release-audit.sql) 다음에 [마이그레이션 004](../packages/db/migrations/004-release-approvals.sql)를 적용합니다. 요청과 결정은 `release_requests`에 저장합니다. 감사 로그는 `requestId`로 요청·결정·실행을 연결합니다. 승인과 활성화는 하나의 DB 작업이며 실제 CDN 전송 결과는 별도로 확인합니다.
6. [마이그레이션 005](../packages/db/migrations/005-slack-approvals.sql)를 적용한 뒤 새 API를 배포합니다. 기존 웹훅은 요청·승인·반려 알림과 해당 요청 링크를 받습니다. 소유자가 [Slack 버튼](./slack-approvals.md)을 켜면 연결된 검토자가 Slack에서도 승인·반려할 수 있습니다. 검토자의 LingoPulse ID와 결정 시각은 `decided_by`, `decided_at`에 남습니다. Slack 경유 시 결정 이벤트의 `slack`에 `teamId`와 `userId`가 추가되며 대시보드 결정에서는 `null`입니다. Slack 장애는 대시보드 검토를 차단하지 않습니다.

### 배포 감사 로그

- 프로젝트의 해당 환경에서 배포와 롤백 실행 시각, 실행자, 전환 전후 버전, 메모, CDN 반영 결과를 최신순으로 조회합니다. 프로젝트 구성원과 전체 권한 키가 조회할 수 있습니다. CLI 키에는 허용하지 않습니다.
- 배포와 롤백 요청에 선택 필드 `notes`를 보낼 수 있습니다. 최대 500 UTF-16 코드 단위이며 앞뒤 공백을 제거합니다. 직접 배포 메모는 연결된 Slack으로 전송됩니다. 승인 워크플로의 요청 메모와 반려 사유는 채널에 전송하지 않습니다. 롤백 사유는 해당 실행 건에만 남습니다.
- 실행자는 서버에서 인증한 사용자 이름과 ID, Secret Key의 내부 ID 또는 시스템 관리자 구분으로 기록합니다. 사용자 ID는 기존 배포 테이블의 `published_by`에도 저장합니다. 롤백해도 원래 배포자의 기록과 메모는 유지합니다. 기존 DB에는 [마이그레이션 003](../packages/db/migrations/003-release-audit.sql)을 먼저 적용합니다. 이전 실행 이력은 소급 생성하지 않습니다.
- 활성 버전을 변경하는 SQL 문에서 `pending`으로 기록합니다. 매니페스트가 저장되면 `succeeded`, 저장 실패 시 `failed`, 다른 작업으로 대체되면 `superseded`로 표시합니다. 명시적인 반려와 반려 사유는 기록합니다. 창을 닫거나 유효성 검증에서 차단된 경우 실행 기록을 만들지 않습니다. DB와 R2 사이에서 작업이 중단되면 결과가 미확인 상태로 남을 수 있습니다. `DELIVERY_UNCONFIRMED` 응답은 재시도 전에 활성 버전과 R2 매니페스트의 일치 여부를 확인해야 한다는 뜻입니다.

### 배포 이력 비교와 롤백

- 이력의 두 배포본을 선택하면 저장 당시의 스냅샷을 기준 버전에서 비교 버전 방향으로 비교한다. 번역을 네임스페이스·키·언어별로 집계한다. 빈 문자열과 누락을 구분한다. 기준 언어와 A/B 실험 구성의 차이는 별도로 표시한다.
- 롤백은 비교창의 검색 결과와 상관없이 현재 활성 버전에서 선택한 버전으로 전환한다. 활성 버전을 다시 조회하고 삭제될 번역 목록과 전체 영향을 확인한다. 초안, 실험 편집 설정, 배포 이력, 불변 번들은 변경하지 않는다.
- dev, staging, prod 모두 활성 버전과 대상 버전에 묶인 토큰으로 롤백을 승인한다. 현재 활성 버전이 바뀌거나 토큰이 유효하지 않으면 409 `REVIEW_REQUIRED`로 중단한다. 최신 내역을 다시 검토하고 명시적으로 승인해야 한다. 이미 활성화된 버전을 미리 보려는 경우 409 `ALREADY_ACTIVE`를 반환한다.
- 배포와 롤백 모두 R2 매니페스트를 조건부로 갱신한다. DB의 활성 버전을 바꾸는 요청을 자동 재시도하지 않는다. 캐시와 SDK 설정에 따라 반영 시점이 다를 수 있다.

### prod 배포 직전 확인

1. `GET /api/v1/projects/:id/releases/diff?env=prod`에서 `activeVersion`, `changes`, `reviewToken`을 받습니다. 배포 대상은 검색 조건과 관계없이 저장된 번역 전체입니다. 네임스페이스·키·언어마다 한 건으로 집계하고 삭제할 항목은 키와 언어를 따로 표시합니다. A/B 실험은 이 번역 비교에 포함되지 않습니다.
2. 검토 후 `POST /api/v1/projects/:id/releases`에 `{"env":"prod","reviewToken":"<조회한 값>"}`을 보냅니다. 기존 직접 호출도 이 절차가 필요합니다. 토큰은 검토한 데이터의 버전을 식별하며 배포 권한을 부여하지 않습니다. dev와 staging의 직접 배포는 기존 요청 형식을 유지합니다. 모든 환경에서 대기 요청이 없어야 직접 배포할 수 있습니다.
3. 검토 값이 누락되거나 저장된 번역·변수·기본 언어·활성 버전이 바뀌면 HTTP 409와 `details.code = REVIEW_REQUIRED`를 반환합니다. 자동 재시도하지 않고 최신 내용을 다시 확인합니다. 번들 업로드 도중 변경되면 새 릴리스와 매니페스트를 반영하지 않습니다. 이때 업로드된 불변 번들은 참조되지 않은 채 남을 수 있습니다. 필수 변수 누락은 기존처럼 HTTP 422로 차단합니다.

### CLI 키 발급과 전환

기존 DB는 [002 마이그레이션](../packages/db/migrations/002-cli-key-types.sql)을 한 번 실행하고 API와 대시보드 순서로 배포합니다. 새 DB에는 `schema.sql`에 제약이 포함돼 있습니다. 기존 키와 권한은 유지됩니다.

프로젝트 소유자나 관리자는 설정에서 CLI 읽기(`cli_read`) 또는 CLI 쓰기(`cli_write`) 키를 발급할 수 있습니다. API로 발급할 때는 `POST /api/v1/projects/:id/keys`에 `name`과 `keyType`을 보내세요. 두 키 모두 해당 프로젝트의 편집본 전체를 동기화하므로 `environmentId`와 `envTag`는 지정할 수 없습니다. 전체 권한 키를 사용하는 CI는 [키 전환 절차](../packages/cli/README.md#choose-a-cli-key)를 따르세요.

---

## 5. SDK 사용 경험 (DX) 예시

### A. 신규 프로젝트 (`@lingopulse/react`)
```tsx
import { CopyProvider, T, useT } from '@lingopulse/react';
import fallbackKo from './locales/ko.common.json';

export function App() {
  return (
    <CopyProvider
      project="my-saas"
      env="prod"
      publishableKey="pk_live_xxxx"
      locale="ko"
      namespaces={['common']}
      applyMode="next-load" // SSR Hydration 안전 기본값
      fallback={{ ko: { common: fallbackKo } }}
    >
      <CheckoutButton />
    </CopyProvider>
  );
}

function CheckoutButton() {
  const { t } = useT('common');
  return (
    <button>
      {t('checkout.cta', { planName: '프로' })}
      {/* 또는 <T id="checkout.cta" values={{ planName: '프로' }} /> */}
    </button>
  );
}
```

### B. 기존 `i18next` 프로젝트 (`@lingopulse/i18next-adapter`)
```ts
import i18next from 'i18next';
import { createLingoPulseBackend } from '@lingopulse/i18next-adapter';

i18next
  .use(
    createLingoPulseBackend({
      project: 'my-saas',
      env: 'prod',
      publishableKey: 'pk_live_xxxx',
      cdnBaseUrl: 'https://lingopulse-cdn.proveailab.dev',
    })
  )
  .init({ lng: 'ko', fallbackLng: 'ko', ns: ['common'] });
```

---

## 6. 다음 실행 체크리스트
- [x] 기획 허점 8가지 검수 및 해결책 반영
- [x] 작업명(`LingoPulse`) 및 저비용 모노레포 스택 확정
- [x] DB 스키마 + CDN 매니페스트 + SDK API 스펙 작성
- [x] `lingopulse` 모노레포 Phase 1 초기 구조 세팅
- [ ] 로컬 PC에 Node.js 22+ / pnpm 설치 확인 후 `pnpm install && pnpm build` 검증
- [ ] Supabase/Neon + Cloudflare R2 무료 프로젝트 생성 후 첫 Dogfooding 연동
