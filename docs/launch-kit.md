# LingoPulse 공개 런칭 키트 (Early Access)

> 이 문서는 긱뉴스(GeekNews), 디스콰이엇(Disquiet), Show HN, X/Reddit 공개 런칭용 복붙 포스트와 사전 체크리스트를 보관합니다.

## 게시 직전 5분 체크리스트
1. Google Cloud 콘솔 승인된 리디렉션 URI에 `https://lingopulse-api.proveailab.dev/api/v1/auth/google/callback` 저장 확인 후 https://lingopulse.proveailab.dev/ 에서 Google 로그인 → 샘플 5개 채우기 → `prod` 배포 1회 완주
2. `pnpm publish:sdk` 실행으로 `@lingopulse/core`, `@lingopulse/react`, `@lingopulse/i18next-adapter` **`v0.2.0`** npm 반영
3. 랜딩 플레이그라운드 또는 대시보드 OTA 배포/롤백 15초 GIF 1장 캡처

## 공식 링크
- **서비스 & 무료 JSON QA 도구:** https://lingopulse.proveailab.dev/
- **GitHub (MIT):** https://github.com/prove-ability/lingopulse
- **npm:** `@lingopulse/core` · `@lingopulse/react` · `@lingopulse/i18next-adapter`

*(채널별 상세 포스트 전문은 아티팩트 `lingopulse_launch_kit.md`를 참고하세요.)*
