# LingoPulse — 1인 기업 마케팅 & 자동화 전략서

> **1인 개발자의 시간은 가장 비싼 자원입니다.** 광고비를 태우거나 SNS에 매일 수동으로 글을 쓰는 대신, **제품 자체가 유입을 만들고(PLG) 반복 작업은 코드/에이전트로 자동화**하는 구조로 설계했습니다.

---

## 1. 핵심 포지셔닝 (누구에게, 어떤 한 줄로 팔 것인가)

- **1차 타겟 (가장 빨리 반응하는 층):**
  1. 한국·글로벌 인디 해커 / 1~10인 SaaS 팀 (React/Next.js/Vite)
  2. 글로벌 진출을 막 시작한 한국 스타트업 (이미 `i18next`를 쓰지만 번역 배포·한국어 조사·UI 깨짐에 시달리는 팀)
- **핵심 카피 (Hook):**
  - 한국어: *"오타 하나 고치려고 배포하지 마세요. i18n OTA 배포 · 한국어 조사 자동 처리 · 화면 잘림 QA · 카피 A/B 테스트를 한 줄로."*
  - 영어: *"Ship copy changes in 1 second without redeploying — plus DOM overflow QA & copy A/B tests with unlimited seats."*
- **바이럴 트리거 2가지:**
  1. **인원 무제한(Unlimited Seats):** 개발자가 붙인 뒤 PM·마케터를 초대할 때 추가 요금이 없어서 팀 내 확산이 빠름
  2. **한국어 조사(`{planName|으로/로}`) 0원 처리:** 해외 툴(Lokalise/Crowdin)에 없는 뾰족한 차별점 → 한국 개발자 커뮤니티(디스콰이엇, 긱뉴스, X, Velog)에서 바로 공유됨

---

## 2. 1인 기업용 마케팅 자동화 파이프라인 4가지

```mermaid
flowchart LR
    A["무료 SEO 도구 (조사/JSON QA)"] -->|"검색 유입"| B["랜딩 페이지 & 3초 체험"]
    C["GitHub Release / 커밋"] -->|"자동 초안 생성"| D["블로그 · X · 디스콰이엇"]
    D -->|"개발자 유입"| B
    B -->|"Google 원클릭 가입"| E["온보딩 코치마크"]
    E -->|"미배포 유저 자동 리마인드 (Workers Cron)"| F["첫 OTA 배포 완료"]
    F -->|"주간 QA/A/B 리포트 이메일"| G["Pro / Growth 유료 전환"]
```

### 자동화 ① — "무료 미니 도구(Lead Magnet)"로 검색·공유 유입 자동화
이미 `@lingopulse/core` 안에 핵심 엔진이 들어 있습니다. 회원가입 없이 바로 써볼 수 있는 **무료 웹 도구 2개**를 랜딩 하단/서브경로에 붙여 검색 유입을 자동화합니다.
1. **i18next JSON 변수 누락·한국어 조사 무료 검사기** *(클라이언트 100% 실행, 서버비 \$0)*
   - `ko.json`, `en.json` 두 개를 붙여넣으면 누락된 `{var}`, 길이 초과, 하드코딩 조사(`{name}으로`)를 즉시 리포트 → 하단에 *"이 검사를 매 배포마다 자동화하려면 LingoPulse 무료 시작"* CTA
2. **한국어 조사 자동 변환 테스트기** (`{planName|으로/로}` 실시간 변환) — 랜딩 페이지에 이미 미니 버전 탑재 완료!

### 자동화 ② — 릴리스 기반 콘텐츠 자동 생성 (GitHub Actions)
- **트리거:** GitHub에 태그(`v0.2.0`)를 푸시하거나 주 1회 수동 실행
- **자동 처리:** 최근 커밋/PR 변경분을 요약해 아래 3종 초안을 자동 생성 (PR 코멘트 또는 슬랙/이메일 전송):
  1. **영문 Changelog / X(Twitter) Build-in-Public 스레드 초안**
  2. **한국어 개발자 커뮤니티(디스콰이엇 / 긱뉴스 / 블로그) 포스팅 초안**
  3. **npm 릴리스 노트**
- **사람의 역할:** 생성된 초안 1분 검수 후 복사·게시만 하면 끝 *(매주 2~3시간 절약)*

### 자동화 ③ — 제품 내 온보딩 & 리텐션 이메일 자동화 (Cloudflare Workers Cron)
Cloudflare Workers의 무료 `[triggers] crons` + 저비용 트랜잭션 이메일(Resend 무료 월 3,000건 등)로 완전 자동화:
- **D+1 (가입 후 첫 배포 안 한 유저):** *"5분 만에 첫 문구 배포하기"* 1통 자동 발송
- **매주 월요일 오전 (활성 프로젝트):** *"지난주 QA 경고 N건 · A/B 실험 전환율 변화"* 주간 다이제스트 자동 발송 → **대시보드 재방문율 & Pro/Growth 업셀 핵심**
- **팀원 초대 이메일:** `POST /members` 시 초대 링크 자동 발송

### 자동화 ④ — Antigravity `/schedule` 기반 주간 시장·경쟁사 모니터링
Antigravity의 `/schedule` (또는 `/automation`)을 사용하면 매주 정해진 시간에 자동으로:
- Reddit(`r/reactjs`, `r/nextjs`, `r/SaaS`), 긱뉴스, GitHub에서 *"i18n OTA"*, *"Lokalise alternative"*, *"react-i18next dynamic"* 관련 최신 불만·질문 수집
- 댓글로 자연스럽게 도움 줄 수 있는 스레드 TOP 5 + 답변 초안 정리

---

## 3. 첫 30일 1인 런칭 실행 플랜

| 주차 | 집중 목표 | 핵심 액션 |
|---|---|---|
| **1주차** | **Dogfooding & npm 배포** | `npm login` 후 `@lingopulse/core`, `react`, `i18next-adapter` 퍼블리시 + 본인 다른 프로젝트 1곳에 실제 연동해 1주일 운영 |
| **2주차** | **한국 커뮤니티 1차 런칭** | 디스콰이엇 · 긱뉴스(GeekNews) · 한국 개발자 오픈채팅/X에 *"Lokalise 대신 직접 만든 1인 i18n SDK + 한국어 조사 0원 처리"* 스토리 공유 (무료 JSON 검사기 링크 포함) |
| **3주차** | **글로벌 소프트 런칭** | `Show HN` (Hacker News), `r/webdev`, `r/reactjs`, `Dev.to`에 *"Zero-dep i18n OTA + DOM overflow QA + Copy A/B testing on Cloudflare R2"* 기술 아키텍처 글 게시 |
| **4주차** | **Product Hunt & 과금 전환** | 피드백 반영 + 결제(Polar/Paddle) 연결 + Product Hunt 런칭 |

---

## 4. 1인 기업 마케팅에서 절대 피할 것
- ❌ 유료 광고(Google Ads / Meta) 초기 집행 — 개발자 툴은 CAC가 너무 높고 신뢰가 먼저임
- ❌ 매일 억지로 SNS 콘텐츠 쓰기 — 2주 만에 지침 → **릴리스·기능 개선·실전 트러블슈팅(예: `window.fetch Illegal invocation` 해결기)**을 콘텐츠로 재활용할 것
- ❌ 모든 채널 동시 운영 — **한국 2곳(디스콰이엇·긱뉴스/X) + 글로벌 2곳(Show HN·Reddit/Product Hunt)**에만 집중
