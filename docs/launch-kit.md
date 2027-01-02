# LingoPulse 공개 런칭 키트 (Early Access)

> 긱뉴스, 디스콰이엇, Show HN, X, Reddit에 게시할 때 사용하는 데모와 공개 전 체크리스트입니다.

## 게시 직전 5분 체크리스트
1. Google 로그인 콜백 주소가 `https://lingopulse-api.proveailab.dev/api/v1/auth/google/callback`인지 확인합니다. [서비스](https://lingopulse.proveailab.dev/)에서 Google 로그인 후 테스트 프로젝트에 샘플 5개를 추가하고 staging 배포를 확인합니다.
2. 게시 전에 SDK 세 패키지(`v0.2.1`)와 별도 배포한 CLI(`v0.3.2`)가 npm에 모두 공개됐는지 확인합니다.
3. 실제 서비스에서 프로젝트를 열고 한국어, 영어, 중국어 간체(简体中文)와 번체(繁體中文)를 전환합니다. 문구 편집, QA, 실험, 용어집, 설정 화면과 시작 가이드까지 확인한 뒤 아래 영문 소개를 사용합니다.
4. CLI는 npm `latest`로 공개했고 스테이징 프로젝트에서 조건부 저장을 검증했습니다. 설치 예시와 [첫 동기화 가이드](../packages/cli/README.md)를 함께 안내합니다.

## CLI 소개 문구

Node.js 22 이상에서 `npm install --save-dev @lingopulse/cli@0.3.2`로 설치하고 `npx lingopulse --version`으로 버전을 확인하세요. 대시보드의 CLI 읽기 키로 `init`, `pull`, 변경 확인과 미리보기를 할 수 있습니다. `init`은 설정 파일을 만듭니다. 첫 `push` 전에는 기본 언어의 JSON 파일과 CLI 쓰기 키를 준비하세요. 사용자에게 공개하려면 대시보드에서 별도로 배포하세요.

## Show HN / Reddit 소개 문구

Our project dashboard runs on our own React SDK, with bundled translations in Korean, English, Simplified Chinese and Traditional Chinese. The landing page and sign-in flow offer seven locale options. The editor falls back to English for other languages.

The [Node.js 22+ CLI](https://www.npmjs.com/package/@lingopulse/cli) syncs local JSON with editable translations. Preview changes with `push --dry-run` or check for differences in CI with `pull --check`. You choose when to publish from the dashboard.

## 데모

[영문 플레이그라운드 GIF](./media/LingoPulse-playground.gif)

대체 텍스트로 다음 문구를 사용할 수 있습니다.

> Changing the plan name updates the Korean particle. Switching to Arabic changes the text direction and plural form.

OTA 배포 및 롤백은 매니페스트를 전환합니다. 캐시와 SDK 설정에 따라 화면에 적용되는 시점이 달라지므로 고정된 반영 시간을 약속하지 않습니다.

## 공식 링크
- **서비스 & 무료 JSON QA 도구:** https://lingopulse.proveailab.dev/
- **GitHub (MIT):** https://github.com/prove-ability/lingopulse
- **npm SDK v0.2.1** — `@lingopulse/core` · `@lingopulse/react` · `@lingopulse/i18next-adapter`
- **npm CLI v0.3.2** — [`@lingopulse/cli`](https://www.npmjs.com/package/@lingopulse/cli)

## 데모와 함께 올릴 짧은 글

**디스콰이엇 · 긱뉴스**

같은 문구에서 요금제 이름만 바꿔 봤습니다. ‘프로로’, ‘팀플랜으로’, ‘서울로’처럼 받침과 ㄹ 예외에 맞춰 조사가 달라집니다. 아랍어로 전환하면 글자 방향이 바뀌고 1명, 2명, 5명에 따라 단어의 형태도 바뀝니다. [로그인 없이 직접 해 볼 수 있습니다.](https://lingopulse.proveailab.dev/#playground)

**X · Reddit**

One Korean template, three outputs. 프로로, 팀플랜으로, 서울로. Then switch to Arabic and try 1, 2 and 5 to see singular, dual and plural forms in a right-to-left layout. [Try the playground without signing in.](https://lingopulse.proveailab.dev/#playground)
