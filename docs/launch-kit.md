# LingoPulse 공개 런칭 키트 (Early Access)

> 긱뉴스, 디스콰이엇, Show HN, X, Reddit에 게시할 때 사용하는 데모와 공개 전 체크리스트입니다.

## 게시 직전 5분 체크리스트
1. Google 로그인 콜백 주소가 `https://lingopulse-api.proveailab.dev/api/v1/auth/google/callback`인지 확인합니다. [서비스](https://lingopulse.proveailab.dev/)에서 Google 로그인 후 테스트 프로젝트에 샘플 5개를 추가하고 staging 배포를 확인합니다.
2. 이미 배포한 SDK 세 패키지의 npm 버전과 게시글의 버전이 일치하는지 확인합니다. 기존 버전을 다시 배포할 필요는 없습니다.
3. 실제 서비스에서 프로젝트를 열고 한국어, 영어, 중국어 간체(简体中文)와 번체(繁體中文)를 전환합니다. 문구 편집, QA, 실험, 용어집, 설정 화면과 시작 가이드까지 확인한 뒤 아래 영문 소개를 사용합니다.
4. CLI를 소개할 때는 조건부 저장 API와 npm 설치를 먼저 확인합니다. 공개 전에는 설치 명령 대신 [개발 중인 CLI 문서](../packages/cli/README.md)를 안내합니다.

## Show HN / Reddit 소개 문구

Our project dashboard runs on our own React SDK, with bundled translations in Korean, English, Simplified Chinese and Traditional Chinese. The landing page and sign-in flow offer seven locale options. The editor falls back to English for other languages.

## 데모

[영문 플레이그라운드 GIF](./media/LingoPulse-playground.gif)

대체 텍스트로 다음 문구를 사용할 수 있습니다.

> Changing the plan name updates the Korean particle. Switching to Arabic changes the text direction and plural form.

OTA 배포 및 롤백은 매니페스트를 전환합니다. 캐시와 SDK 설정에 따라 화면에 적용되는 시점이 달라지므로 고정된 반영 시간을 약속하지 않습니다.

## 공식 링크
- **서비스 & 무료 JSON QA 도구:** https://lingopulse.proveailab.dev/
- **GitHub (MIT):** https://github.com/prove-ability/lingopulse
- **npm:** `@lingopulse/core` · `@lingopulse/react` · `@lingopulse/i18next-adapter`

## 데모와 함께 올릴 짧은 글

**디스콰이엇 · 긱뉴스**

같은 문구에서 요금제 이름만 바꿔 봤습니다. ‘프로로’, ‘팀플랜으로’, ‘서울로’처럼 받침과 ㄹ 예외에 맞춰 조사가 달라집니다. 아랍어로 전환하면 글자 방향이 바뀌고 1명, 2명, 5명에 따라 단어의 형태도 바뀝니다. [로그인 없이 직접 해 볼 수 있습니다.](https://lingopulse.proveailab.dev/#playground)

**X · Reddit**

One Korean template, three outputs. 프로로, 팀플랜으로, 서울로. Then switch to Arabic and try 1, 2 and 5 to see singular, dual and plural forms in a right-to-left layout. [Try the playground without signing in.](https://lingopulse.proveailab.dev/#playground)
