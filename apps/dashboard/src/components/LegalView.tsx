import { Button, Card, ThemeToggle } from './ui';

export type LegalDocKind = 'privacy' | 'terms';

interface LegalViewProps {
  kind: LegalDocKind;
  onBack: () => void;
  onSwitch: (kind: LegalDocKind) => void;
}

/**
 * Public Privacy Policy (`/privacy`) and Terms of Service (`/terms`) pages.
 * Required for Google OAuth production verification and SaaS merchant compliance.
 */
export function LegalView({ kind, onBack, onSwitch }: LegalViewProps) {
  const isPrivacy = kind === 'privacy';

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="sticky top-0 z-30 border-b border-line bg-canvas/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-3.5">
          <button
            type="button"
            onClick={onBack}
            className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-ink hover:text-brand"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand text-xs font-bold text-white">
              LP
            </span>
            <span>LingoPulse</span>
          </button>
          <div className="flex items-center gap-2.5">
            <Button
              variant={isPrivacy ? 'primary' : 'ghost'}
              size="xs"
              onClick={() => onSwitch('privacy')}
            >
              개인정보처리방침
            </Button>
            <Button
              variant={!isPrivacy ? 'primary' : 'ghost'}
              size="xs"
              onClick={() => onSwitch('terms')}
            >
              이용약관
            </Button>
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-6 py-12">
        <Card className="space-y-6 p-7 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-5">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-ink">
                {isPrivacy ? '개인정보처리방침 (Privacy Policy)' : '서비스 이용약관 (Terms of Service)'}
              </h1>
              <p className="mt-1 text-xs text-ink-muted">
                최종 업데이트: 2026-12-25 · 운영: LingoPulse (proveailab.dev)
              </p>
            </div>
            <Button variant="secondary" size="xs" onClick={onBack}>
              ← 돌아가기
            </Button>
          </div>

          {isPrivacy ? (
            <div className="space-y-5 text-sm leading-relaxed text-ink-muted">
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">1. 수집하는 개인정보 항목</h2>
                <p>
                  LingoPulse는 대시보드 계정 인증 및 팀 협업 제공을 위해 최소한의 정보만 수집합니다:
                  이메일 주소, 표시 이름, 비밀번호 해시(PBKDF2-SHA256, 이메일 가입 시) 또는 Google
                  OAuth 검증 이메일·이름.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">2. 최종 사용자(End-User) 비식별 원칙</h2>
                <p>
                  고객 앱에 설치되는{' '}
                  <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-xs text-ink">
                    @lingopulse/*
                  </code>{' '}
                  SDK는 최종 사용자의 개인식별정보(PII)를 수집하지 않습니다. A/B 버킷팅과 DOM 잘림
                  리포트에는 브라우저 로컬 익명 ID와 집계 카운터만 사용됩니다.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">3. 보관·처리 인프라 및 제3자 제공</h2>
                <p>
                  데이터는 Neon PostgreSQL 및 Cloudflare Workers/R2 인프라에 암호화되어 저장됩니다.
                  사용자가 직접 BYOK AI 키로 번역을 요청하는 경우 해당 문구만 선택한 AI 제공사(Gemini
                  또는 OpenAI)로 전달되며, API 키는 서버 DB에 영구 저장하지 않습니다.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">4. 이용자 권리 및 문의</h2>
                <p>
                  계정 삭제, 데이터 열람·정정 요청 및 개인정보 문의는{' '}
                  <a
                    href="mailto:prove.ability00@gmail.com"
                    className="font-medium text-ink underline decoration-brand underline-offset-4 transition-colors hover:text-brand"
                  >
                    prove.ability00@gmail.com
                  </a>{' '}
                  또는 GitHub Issues를 통해 언제든 요청하실 수 있습니다.
                </p>
              </section>
            </div>
          ) : (
            <div className="space-y-5 text-sm leading-relaxed text-ink-muted">
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">1. 서비스 목적 및 범위</h2>
                <p>
                  LingoPulse는 동적 다국어(i18n) OTA 번들 배포, 번역 QA 검사, 인컨텍스트 편집 및 카피
                  A/B 테스트 기능을 제공하는 개발자용 SaaS 플랫폼입니다.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">2. 계정 보안 및 권한 책임</h2>
                <p>
                  이용자는 발급받은 Secret Key(
                  <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-xs text-ink">
                    sk_*
                  </code>
                  )와 계정 자격 증명을 안전하게 관리할 책임이 있습니다. 팀원 초대 및 권한(Owner /
                  Admin / Editor / Viewer) 관리는 조직 관리자의 책임 하에 운영됩니다.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">3. 허용 사용 정책 및 Early Access 안내</h2>
                <p>
                  비정상적인 대량 트래픽 유발, 타인의 조직·데이터 무단 접근 시도, 불법 콘텐츠 배포는
                  금지됩니다. 현재 Early Access 베타 기간 동안 핵심 기능을 무료로 제공하며, 유료
                  전환 시 최소 30일 전 사전 안내합니다.
                </p>
              </section>
              <section className="space-y-1.5">
                <h2 className="text-base font-semibold text-ink">4. 면책 및 문의</h2>
                <p>
                  SDK는 네트워크 장애 시에도 앱 내장{' '}
                  <code className="rounded bg-elevated px-1.5 py-0.5 font-mono text-xs text-ink">
                    fallback
                  </code>{' '}
                  문구로 안전하게 동작하도록 설계되어 있습니다. 서비스 관련 문의:{' '}
                  <a
                    href="mailto:prove.ability00@gmail.com"
                    className="font-medium text-ink underline decoration-brand underline-offset-4 transition-colors hover:text-brand"
                  >
                    prove.ability00@gmail.com
                  </a>
                </p>
              </section>
            </div>
          )}
        </Card>
      </main>
    </div>
  );
}
