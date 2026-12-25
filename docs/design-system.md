# LingoPulse Design System (Lightweight Reference)

> **목적:** 1인 개발자 및 향후 투입될 AI 에이전트가 UI를 수정·확장할 때 디자인 톤과 접근성이 깨지지 않도록 최소한의 표준 규칙을 고정합니다.

---

## 1. 디자인 전략 (Developer-Grade SaaS Aesthetic)
Linear · Resend · Stripe · Clerk 스타일의 **차분한 정밀함(Calm Precision)**과 **코드로 증명하기(Proof Through Code)**를 핵심 원칙으로 삼습니다.

- **다크 모드 계층 상승 모델 (단순 반전 금지):**
  - `bg-canvas` (`#09090B`) → `bg-surface` (`#111114`) → `bg-elevated` (`#18181B`) → `bg-subtle` (`#202026`)
  - 무거운 그림자 대신 `border-line` (`1px` 반투명 헤어라인 보더)로 영역을 구분합니다.
- **라이트 모드 페이퍼 톤:**
  - `bg-canvas` (`#FAFAFB`) → `bg-surface` (`#FFFFFF`) → `bg-elevated` (`#F4F4F6`)
- **코드 블록 독립 다크 스킴:** `.lp-code-surface`는 라이트 모드에서도 항상 가독성 높은 다크 배경(`#0C0C0F`)을 유지합니다.

## 2. 시맨틱 컬러 토큰 (`apps/dashboard/src/index.css`)
절대 `bg-slate-950`, `text-slate-100` 같은 원시 팔레트를 신규 컴포넌트에 하드코딩하지 말고 아래 시맨틱 토큰만 사용합니다.

| 용도 | Tailwind 클래스 |
|---|---|
| 페이지 배경 / 카드 / 팝오버 | `bg-canvas`, `bg-surface`, `bg-elevated`, `bg-subtle` |
| 헤어라인 보더 | `border-line`, `border-line-strong` |
| 텍스트 위계 (주 / 보조 / 약함) | `text-ink`, `text-ink-muted`, `text-ink-faint` |
| 브랜드 강조 | `bg-brand`, `hover:bg-brand-hover`, `bg-brand-soft`, `text-brand` |
| 상태 (성공 / 경고 / 위험) | `text-success`, `text-warning`, `text-danger` |

## 3. 테마 전환 아키텍처
- 기본값은 시스템 설정 추종 (`<meta name="color-scheme" content="light dark">`).
- `index.html`의 인라인 스크립트가 `localStorage.getItem('color-scheme')`을 즉시 반영해 FOUC(깜빡임)를 방지합니다.
- `ThemeToggle` (`System` / `Light` / `Dark`)은 `<meta name="color-scheme">`과 `localStorage`를 동기화하며, `storage` 이벤트로 탭 간에도 동기화됩니다.

## 4. 공용 UI 프리미티브 (`apps/dashboard/src/components/ui/`)
새 화면/탭을 만들 때는 반드시 아래 공용 컴포넌트를 재사용합니다.
- **`Button`**: `variant="primary" | "secondary" | "success" | "ghost" | "danger"`, `size="xs" | "sm" | "md"`
- **`Card` / `CardHeader`**: 일관된 라운드(`rounded-xl`), `border-line`, `bg-surface` 컨테이너
- **`Input` / `Select` / `TextArea`**: 통일된 패딩·포커스 링(`focus:border-brand`)
- **`Badge`**: `tone="neutral" | "brand" | "success" | "warning" | "danger"`
- **`Banner`**: 상단 성공/오류 피드백 바
- **`ThemeToggle`**: 3상태 (`System / Light / Dark`) 테마 스위처
- **`InfoTooltip`** (`components/InfoTooltip.tsx`): 네이티브 `popover="hint"` + `popovertarget` + `aria-expanded` 기반 접근성 툴팁 (`Escape` 닫기 지원)

## 5. 타이포그래피
- 본문/UI: `Inter` + `Pretendard` (한국어 가독성 최적화)
- 키 이름, API 키, 버전(`v1`), 코드 스니펫: 반드시 `font-mono` (`JetBrains Mono`)
- 히어로 헤드라인: `tracking-tight` + `leading-tight`

## 6. SDK 예외 규칙
고객 웹 사이트에 삽입되는 `packages/react/src/InContextOverlay.tsx`는 고객 앱의 CSS 프레임워크와 충돌하지 않도록 의도적으로 **독립 인라인 스타일**을 유지합니다.
