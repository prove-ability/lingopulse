# GitHub Actions에서 CLI 전용 키 사용하기

[English](./cli-keys.md) · [CLI 사용법](../packages/cli/README.md) · [기존 Secret 키 교체](#기존-secret-키-교체)

먼저 **CLI 읽기** 키를 발급하세요. 번역을 저장하는 작업에만 **CLI 쓰기** 키를 추가합니다. CLI 0.3.1부터 `lingopulse --help`에서 두 키의 용도를 확인할 수 있습니다. 두 키 모두 환경 변수 이름은 `LINGOPULSE_SECRET_KEY`를 그대로 사용합니다.

| 작업 | 필요한 최소 권한 | 변경 범위 |
| --- | --- | --- |
| `init`, `pull` | CLI 읽기 | 로컬 설정 또는 JSON 파일 |
| `pull`, `push`에 `--check` 또는 `--dry-run` 사용 | CLI 읽기 | 파일과 번역 모두 유지 |
| 변경 사항이 있는 `push` | CLI 쓰기 | 서버가 기존 값을 확인한 뒤 편집 중인 번역에 반영 |
| 배포, 롤백, 프로젝트 관리 | 두 CLI 키 모두 사용 불가 | 권한이 있는 계정으로 대시보드에서 수행 |

**두 키 모두 프로젝트 전체의 미배포 초안을 읽을 수 있습니다.** 언어와 네임스페이스 옵션은 명령의 실행 범위를 정하고, GitHub 환경은 키에 대한 접근을 제어합니다. 이 설정으로 키 자체의 권한을 특정 언어, 네임스페이스 또는 LingoPulse 배포 환경으로 제한할 수는 없습니다. 테스트 데이터는 별도 프로젝트에서 관리하세요. `push`로 저장한 내용이 다음 릴리스에 포함될 수 있으므로 배포 전에 초안을 검토하세요.

## 로컬 프로젝트 설정

1. 소유자 또는 관리자 계정으로 [대시보드](https://lingopulse.proveailab.dev/)에서 프로젝트를 엽니다. **언어 · 릴리스 · 키 → API 키 관리**에서 **프로젝트 ID**(UUID)를 복사합니다. 아래쪽의 SDK 프로젝트 값(`deliveryKey`)은 별도 식별자입니다.
2. **키 이름**에 `store-local-read`처럼 용도를 구분할 수 있는 이름을 입력합니다. **키 유형**에서 **CLI 읽기**를 선택합니다. 기본값인 **공개** 키는 브라우저 SDK용입니다. **키 발급**을 누르고 한 번만 표시되는 값을 비밀 관리 도구에 저장한 뒤 **키 숨기기**를 누릅니다. CI용 키는 별도로 발급하세요.
3. 앱 디렉터리에서 Node.js 22 이상을 사용합니다. 키를 전달하기 전에 CLI부터 설치하세요.

```sh
npm install --save-dev --save-exact @lingopulse/cli@0.3.2
npx --no-install lingopulse --version
```

비밀 관리 도구로 CLI 실행 시에만 읽기 키를 `LINGOPULSE_SECRET_KEY` 환경 변수에 전달합니다. CLI는 dotenv 파일을 자동으로 읽지 않습니다. 명령줄 인수, 프런트엔드 변수, Git과 로그에 키를 남기지 마세요. 처음에는 `init`에 필요한 UUID를 `LINGOPULSE_PROJECT_ID`로 전달합니다. 설정 파일이 이미 있으면 그대로 두고 `init`을 건너뜁니다. 이후 명령은 설정 파일의 `projectId`를 읽습니다.

```sh
npx --no-install lingopulse init
npx --no-install lingopulse pull --locale en --namespace common --dry-run
```

예제는 기본 언어가 한국어(`ko`)이고 영어(`en`)가 활성화된 프로젝트에서 기존 `common` 네임스페이스를 사용합니다. `lingopulse.config.json`을 확인하고 `locales/ko/common.json`과 `locales/en/common.json`을 준비하세요. 새 네임스페이스라면 [원문부터 추가하세요](../packages/cli/README.md#first-sync). 설정 파일, 검토한 번역, `package.json`과 `package-lock.json`을 커밋합니다. 설정 파일에는 UUID와 경로가 들어갑니다. 키는 넣지 마세요.

## 예제 실행

**앱 저장소**에 필요한 워크플로만 복사합니다. 예제는 저장소 루트에 CLI 설정 파일과 npm 잠금 파일이 있다고 가정합니다. 프로젝트에 맞게 브랜치, 언어, 네임스페이스를 바꿀 때는 업로드 전 미리보기와 실제 업로드 단계에 같은 값을 지정하세요.

| `.github/workflows/`에 복사할 파일 | 실행 시점 | 동작 |
| --- | --- | --- |
| [lingopulse-check.yml](../examples/github-actions/lingopulse-check.yml) | `main`에 푸시하거나 `main`에서 수동 실행 | 영어 초안과 로컬 파일을 비교합니다. 차이가 있으면 종료 코드 2로 작업이 실패합니다. |
| [lingopulse-push.yml](../examples/github-actions/lingopulse-push.yml) | `main`에서 수동 실행 | 추가할 한국어 원문을 미리 확인합니다. `apply`를 선택하고 미리보기가 성공했으며 추가할 항목이 한 개 이상일 때만 업로드 작업을 진행합니다. |

### 먼저 시크릿 보호하기

**Settings → Environments**에서 아래 [GitHub 환경](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments)을 만듭니다. 보호된 `main` 브랜치만 허용하고 태그는 허용하지 마세요. 가능하면 쓰기 환경에 필수 검토자도 지정합니다. 워크플로에 `environment`만 지정하면 승인 절차가 생기지 않습니다. 해당 보호 기능을 사용할 수 없다면 읽기 작업에는 동등한 보호 조치를 적용하고 쓰기 작업은 신뢰할 수 있는 로컬 환경에서만 실행하세요.

| GitHub 환경 | 환경 시크릿 | LingoPulse에서 발급할 키 |
| --- | --- | --- |
| `lingopulse-read` | `LINGOPULSE_CLI_READ_KEY` | 전용 CLI 읽기 키(`sk_cli_read_…`) |
| `lingopulse-write` | `LINGOPULSE_CLI_WRITE_KEY` | 별도 CLI 쓰기 키(`sk_cli_write_…`) |

각 환경에 서로 다른 [환경 시크릿](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets)을 저장하세요. 저장소나 조직 수준에서 같은 이름의 시크릿을 사용하지 마세요. 예제는 CLI를 실행하는 단계에서만 해당 키를 `LINGOPULSE_SECRET_KEY`에 연결합니다. 키를 잘못 연결한 경우를 찾기 위해 접두사를 확인하며, 실제 권한은 서버가 검사합니다.

시크릿이 필요한 작업은 신뢰할 수 있는 코드에서만 실행하세요. 머지 전에 워크플로, 잠금 파일, CLI 설정과 원문 변경 사항을 검토합니다. `pull_request_target`을 포함해 어떤 방식으로도 신뢰할 수 없는 PR 코드에 두 키를 제공하지 마세요. 예제는 액션을 특정 커밋에 고정하고, 키를 전달하기 전에 설치 스크립트를 끈 상태로 잠금 파일에 지정된 의존성을 설치합니다. 로그에 번역 키 이름과 경로가 남지 않도록 `jq`로 출력 항목을 제한합니다. JSON 보고서 원본은 비공개로 보관하세요.

### 검사와 업로드

1. 선택한 워크플로 파일을 기본 브랜치에 머지합니다. **Actions**에서 **LingoPulse English draft check**를 선택하고 `main`에서 [Run workflow](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/manually-run-a-workflow)를 누릅니다. `pull` 검사는 서버에만 있는 항목과 값이 다른 항목을 찾습니다. 로컬에만 있는 키는 유지합니다. 신뢰할 수 있는 로컬 작업 사본에서 읽기 키로 차이를 확인하세요.
2. **LingoPulse Korean source upload**를 실행할 때는 먼저 **apply를 선택하지 않습니다**. `--dry-run`은 충돌이 있어도 종료 코드 0을 반환할 수 있어 예제는 충돌이 있으면 미리보기 단계를 실패로 처리합니다. 추가할 항목이 없으면 쓰기 작업을 건너뜁니다. `push --check`는 의도한 추가 항목도 차이로 감지해 2를 반환하므로 업로드 후 검증에 사용합니다.
3. 원문 파일과 커밋을 검토합니다. 추가할 항목이 맞으면 **apply를 선택**해 새로 실행합니다. 쓰기 환경을 승인하기 전에 이번 실행의 커밋과 변경 건수를 확인하세요. 한 번의 실행에서 미리보기와 업로드는 같은 커밋을 사용합니다. CLI는 업로드 시 다시 비교하고 충돌이 있으면 중단합니다. 예제는 `--overwrite`를 사용하지 않습니다.
4. 업로드 결과의 `status`가 `applied`인지 확인하고 대시보드에서 초안을 검토합니다. 승인 대기 중 같은 값이 이미 추가됐다면 `unchanged`가 표시되고 쓰기 요청은 생략됩니다. 같은 커밋에서 읽기 키로 아래 명령을 실행해 종료 코드가 0인지 확인하세요. OTA 배포는 대시보드에서 별도로 진행합니다.

```sh
npx --no-install lingopulse push --locale ko --namespace common --check
```

## 기존 Secret 키 교체

1. **사용처를 파악합니다.** 프로젝트, 키 이름과 접두사로 기존 비밀 키(Secret)를 식별합니다. 키를 사용하는 로컬 비밀 관리 도구, CI 작업, 예약 작업과 백엔드 서비스를 정리하세요. 브라우저용 공개 키는 별도로 관리합니다. 여러 작업이 비밀 키를 공유한다면 프로젝트 관리 작업에 필요한 자격 증명을 먼저 분리하세요.
2. **기존 키를 유지한 채 전용 키를 준비합니다.** 위 작업에 사용할 읽기 키와 쓰기 키를 따로 발급합니다. 한 번에 한 작업씩 교체하세요. 예를 들어 읽기 작업의 `env` 매핑에서 왼쪽 환경 변수 이름은 `LINGOPULSE_SECRET_KEY`로 유지하고 오른쪽의 `secrets.LINGOPULSE_SECRET_KEY`를 `secrets.LINGOPULSE_CLI_READ_KEY`로 바꿉니다. 전용 키가 없을 때 전체 권한의 비밀 키를 대신 쓰는 설정은 제거합니다.
3. **사용처별로 검증합니다.** 읽기 작업은 검사를 실행합니다. 쓰기 작업은 해당 작업에서 실제로 쓰는 프로젝트와 키로 검토한 항목 한 건을 추가해 확인합니다. 미리보기나 변경이 없는 `push`는 쓰기 요청을 보내지 않으므로 쓰기 권한을 검증할 수 없습니다. 실행 빈도가 낮은 작업은 다음 실행까지 기다리거나 안전하게 수동 실행하세요. 검증에 실패하면 해당 작업을 멈추고 키나 설정을 수정한 뒤 진행합니다.
4. **기존 키를 폐기합니다.** 모든 사용처를 전환한 뒤 프로젝트, 키 이름과 접두사를 다시 확인합니다. 대시보드에서 **폐기**를 누르면 즉시 적용됩니다. 모든 저장소에서 기존 시크릿을 삭제하고 검사를 다시 실행한 뒤 예약 작업을 확인합니다. 빠뜨린 작업이 실패하면 필요한 최소 권한의 키를 새로 발급하세요. 폐기한 키는 복구할 수 없습니다.

키가 유출됐다면 즉시 폐기한 뒤 새 키로 교체하고 최근 변경 내역을 검토하세요.

기존 읽기 작업에서는 아래처럼 연결할 시크릿만 바꿉니다. 쓰기 환경과 `LINGOPULSE_CLI_WRITE_KEY`는 실제 업로드 단계에만 사용하세요.

```diff
  env:
-   LINGOPULSE_SECRET_KEY: ${{ secrets.LINGOPULSE_SECRET_KEY }}
+   LINGOPULSE_SECRET_KEY: ${{ secrets.LINGOPULSE_CLI_READ_KEY }}
```

## 실행 실패 원인 찾기

| 증상 | 확인할 사항 |
| --- | --- |
| 키 누락 또는 접두사 불일치 | 키 값을 출력하지 말고 작업에 지정된 환경, 시크릿 이름과 키 유형을 확인합니다. |
| 종료 코드 1 | 설정과 파일 경로를 확인한 뒤 비공개 환경에서 미리보기를 실행합니다. HTTP 401은 키가 폐기됐거나 프로젝트가 다를 때 발생할 수 있습니다. 변경이 있는 `push`에서 403이 발생하면 CLI 쓰기 키인지 확인합니다. 422라면 원문과 변수 자리표시자를 확인합니다. |
| 종료 코드 2 | 검사한 방향으로 차이가 있습니다. 초안과 로컬 파일을 비교해 어느 쪽을 유지할지 결정합니다. |
| 종료 코드 3 또는 HTTP 409 | 값이 충돌하거나 동기화 도중 변경됐거나 키가 보관 처리됐습니다. 바로 재시도하지 말고 미리보기를 새로 실행해 차이를 해결합니다. |

업로드는 파일 단위로 적용됩니다. 여러 파일을 동기화하다 중단되면 앞선 파일은 이미 반영됐을 수 있습니다. 비공개 보고서의 `files[].status`와 해당 파일을 확인한 뒤 다시 시도하세요.
