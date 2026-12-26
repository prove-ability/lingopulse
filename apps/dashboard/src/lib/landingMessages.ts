import type { FallbackTree } from '@lingopulse/core';
import type { UiLocale } from './uiLocale';

/**
 * 6-language self-dogfooding message tree powered live by `@lingopulse/react`.
 * Covers Korean, English, Japanese, Simplified Chinese, Spanish, and German.
 */
export const LANDING_COPY: FallbackTree = {
  ko: {
    landing: {
      'nav.playground': '라이브 체험',
      'nav.jsonQa': '무료 JSON QA',
      'nav.features': '기능 (A·B·C)',
      'nav.quickstart': '5분 연동',
      'nav.pricing': '요금제',
      'nav.cta': '무료로 시작하기',
      'hero.status': 'Edge CDN 가동 중 · Powered by @lingopulse/react',
      'hero.titleLine1': '배포 없이 문구를 바꾸고,',
      'hero.titleLine2': '화면 깨짐을 막고, 전환율을 실험하세요.',
      'hero.subtitle':
        '오타 하나 고치려고 빌드·배포하지 마세요. LingoPulse SDK 한 줄로 실시간 OTA 번역 배포, 변수·한국어 조사·글로벌 복수형/RTL·DOM 잘림 자동 QA, 카피 A/B 테스트까지 인원 제한 없이 시작할 수 있습니다.',
      'hero.ctaPrimary': 'Google / 이메일로 무료 시작 →',
      'hero.ctaTool': '무료 JSON QA 검사기 ↓',
      'hero.trustSeats': '팀원 시트 과금 $0',
      'hero.trustOss': 'MIT 오픈소스 SDK',
      'hero.trustCard': '카드 등록 불필요',
      'metric.ai': '런타임 AI 호출 (정적 CDN)',
      'metric.rollback': 'Immutable 포인터 롤백',
      'metric.seats': '팀원 시트 과금 $0',
      'metric.node': 'ESM + CJS 듀얼 SDK',
      'metric.aiVal': '0회',
      'metric.rollbackVal': '1초',
      'metric.seatsVal': '무제한',
      'playground.title': '한국어 조사 자동 처리 & 실시간 QA 체험',
      'playground.desc':
        '해외 i18n 툴(Lokalise · Crowdin)에 없는 한국어 조사 엔진과 변수 누락 차단을 브라우저에서 바로 테스트해 보세요.',
      'features.eyebrow': 'Unified Workflow',
      'features.title': '번역 배포부터 전환율 실험까지 하나의 파이프라인',
      'features.subtitle':
        '도구 3개를 따로 붙일 필요 없이 SDK 한 줄로 A → B → C 루프를 닫습니다.',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': '기존 프로젝트에 5분 만에 연동',
      'quickstart.subtitle':
        '신규 앱은 @lingopulse/react, 이미 i18next를 사용 중이라면 어댑터 3줄만 추가하세요.',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': '인원 수 제한 없는 투명한 요금제',
      'pricing.subtitle':
        '개발자·PM·마케터·디자이너 몇 명이 들어와도 시트 과금이 없습니다.',
      'pricing.earlyAccess':
        'Early Access 베타 기간 동안 모든 핵심 기능을 무료로 이용하실 수 있습니다 (카드 등록 불필요).',
    },
  },
  en: {
    landing: {
      'nav.playground': 'Playground',
      'nav.jsonQa': 'Free JSON QA',
      'nav.features': 'A·B·C Loop',
      'nav.quickstart': '5-Min Setup',
      'nav.pricing': 'Pricing',
      'nav.cta': 'Start Free',
      'hero.status': 'Edge CDN Live · Powered by @lingopulse/react',
      'hero.titleLine1': 'Ship copy changes in 1s,',
      'hero.titleLine2': 'catch UI breaks, and A/B test copy.',
      'hero.subtitle':
        'Stop redeploying your app to fix a single typo. One SDK line gives you Cloudflare R2 OTA delivery, global BCP 47 fallbacks, CLDR plurals & RTL, DOM overflow QA, Slack alerts, and copy A/B testing with unlimited seats.',
      'hero.ctaPrimary': 'Start Free with Google / Email →',
      'hero.ctaTool': 'Free JSON QA Checker ↓',
      'hero.trustSeats': '$0 seat tax',
      'hero.trustOss': 'MIT OSS SDK',
      'hero.trustCard': 'No card required',
      'metric.ai': 'Runtime AI Calls (Static CDN)',
      'metric.rollback': 'Immutable Pointer Rollback',
      'metric.seats': 'Team Seat Tax ($0)',
      'metric.node': 'ESM + CJS Dual SDK',
      'metric.aiVal': '0 calls',
      'metric.rollbackVal': '1s',
      'metric.seatsVal': 'Unlimited',
      'playground.title': 'Live Korean Particle & Rule QA Playground',
      'playground.desc':
        'Test our zero-cost placeholder validator and Korean particle engine ({planName|으로/로}) right in the browser.',
      'features.eyebrow': 'Unified Workflow',
      'features.title': 'One Pipeline from Copy Delivery to Conversion Lift',
      'features.subtitle':
        'Close the A → B → C loop with a single lightweight SDK instead of stitching 3 separate SaaS tools.',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': 'Drop into Any React or i18next App in 5 Minutes',
      'quickstart.subtitle':
        'Use @lingopulse/react for new apps, or add 3 lines with @lingopulse/i18next-adapter to existing projects.',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': 'Simple Pricing with Unlimited Seats',
      'pricing.subtitle':
        'Invite engineers, PMs, designers, and marketers with zero per-seat surcharges.',
      'pricing.earlyAccess':
        'All core features are free during Early Access — no credit card required.',
    },
  },
  ja: {
    landing: {
      'nav.playground': 'ライブ体験',
      'nav.jsonQa': '無料 JSON QA',
      'nav.features': '機能 (A·B·C)',
      'nav.quickstart': '5分導入',
      'nav.pricing': '料金プラン',
      'nav.cta': '無料で始める',
      'hero.status': 'Edge CDN 稼働中 · Powered by @lingopulse/react',
      'hero.titleLine1': '再デプロイなしで1秒更新、',
      'hero.titleLine2': 'UI崩れを防ぎ、文言A/Bテストまで。',
      'hero.subtitle':
        '誤字修正のたびにビルド・再デプロイする必要はありません。SDK1行でCloudflare R2 OTA配信、複数形・RTL・DOMはみ出し検知、Slack通知、文言A/Bテストまで人数無制限で始められます。',
      'hero.ctaPrimary': 'Google / メールで無料開始 →',
      'hero.ctaTool': '無料 JSON QA チェッカー ↓',
      'hero.trustSeats': 'シート課金 $0',
      'hero.trustOss': 'MIT オープンソース',
      'hero.trustCard': 'クレカ登録不要',
      'metric.ai': 'ランタイムAI呼び出し (静的CDN)',
      'metric.rollback': 'Immutable ポインタロールバック',
      'metric.seats': 'チーム人数課金 $0',
      'metric.node': 'ESM + CJS デュアル SDK',
      'metric.aiVal': '0回',
      'metric.rollbackVal': '1秒',
      'metric.seatsVal': '無制限',
      'playground.title': 'リアルタイム QA & 韓国語助詞エンジン体験',
      'playground.desc':
        'プレースホルダー欠落ブロックと多言語ルールQAをブラウザ上でそのまま試せます。',
      'features.eyebrow': 'Unified Workflow',
      'features.title': '翻訳配信からCV改善まで1本のパイプラインで',
      'features.subtitle':
        '3つのツールを組み合わせる代わりに、軽量SDK1つで A → B → C を完結します。',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': '既存プロジェクトに5分で導入',
      'quickstart.subtitle':
        '新規React/Next.jsは @lingopulse/react、既存の i18next にはアダプター3行を追加するだけです。',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': '人数制限なしのシンプルな料金体系',
      'pricing.subtitle':
        'エンジニア・PM・デザイナー何人招待しても追加シート課金はありません。',
      'pricing.earlyAccess':
        'Early Access 期間中はすべてのコア機能を無料でご利用いただけます（カード不要）。',
    },
  },
  'zh-Hans': {
    landing: {
      'nav.playground': '在线体验',
      'nav.jsonQa': '免费 JSON QA',
      'nav.features': '核心功能',
      'nav.quickstart': '5分钟接入',
      'nav.pricing': '价格方案',
      'nav.cta': '免费开始',
      'hero.status': 'Edge CDN 运行中 · Powered by @lingopulse/react',
      'hero.titleLine1': '无需重新部署，1秒更新文案，',
      'hero.titleLine2': '拦截排版溢出并做文案 A/B 测试。',
      'hero.subtitle':
        '别再为修改一个错别字重新构建部署。一行 SDK 即可获得 Cloudflare R2 OTA 热更新、BCP 47 地区回退、CLDR 复数与 RTL、DOM 溢出告警及不限人数的团队协作。',
      'hero.ctaPrimary': '使用 Google / 邮箱免费开始 →',
      'hero.ctaTool': '免费 JSON QA 检测工具 ↓',
      'hero.trustSeats': '团队席位 $0',
      'hero.trustOss': 'MIT 开源 SDK',
      'hero.trustCard': '无需信用卡',
      'metric.ai': '运行时 AI 调用 (静态 CDN)',
      'metric.rollback': '不可变指针瞬间回滚',
      'metric.seats': '团队席位费用 $0',
      'metric.node': 'ESM + CJS 双模块 SDK',
      'metric.aiVal': '0次',
      'metric.rollbackVal': '1秒',
      'metric.seatsVal': '不限人数',
      'playground.title': '实时变量 QA 与多语言引擎体验',
      'playground.desc':
        '直接在浏览器中测试占位符缺失拦截、韩语助词与全球多语言复数规则。',
      'features.eyebrow': 'Unified Workflow',
      'features.title': '从多语言热更新到转化率提升的一体化闭环',
      'features.subtitle': '无需拼接 3 个独立 SaaS，一行轻量 SDK 打通 A → B → C 全流程。',
      'quickstart.eyebrow': '5-Minute Setup',
      'quickstart.title': '5 分钟接入现有 React 或 i18next 项目',
      'quickstart.subtitle':
        '新项目使用 @lingopulse/react，已有 i18next 项目只需增加 3 行适配器代码。',
      'pricing.eyebrow': 'Transparent Pricing',
      'pricing.title': '不限团队人数的透明定价',
      'pricing.subtitle': '无论邀请多少工程师、产品经理或运营成员，均不收取席位费。',
      'pricing.earlyAccess': 'Early Access 公测期间所有核心功能免费开放（无需绑定信用卡）。',
    },
  },
  es: {
    landing: {
      'nav.playground': 'Demo en vivo',
      'nav.jsonQa': 'QA JSON Gratis',
      'nav.features': 'Flujo A·B·C',
      'nav.quickstart': 'En 5 min',
      'nav.pricing': 'Precios',
      'nav.cta': 'Empezar gratis',
      'hero.status': 'Edge CDN Activo · Powered by @lingopulse/react',
      'hero.titleLine1': 'Actualiza textos en 1s sin redesplegar,',
      'hero.titleLine2': 'evita cortes de UI y haz A/B testing.',
      'hero.subtitle':
        'Deja de redesplegar tu app por un solo error tipográfico. Una línea de SDK te da entregas OTA en Cloudflare R2, plurales CLDR y RTL, alertas de desbordamiento DOM y pruebas A/B sin cobrar por usuario.',
      'hero.ctaPrimary': 'Empezar gratis con Google / Email →',
      'hero.ctaTool': 'Validador JSON QA Gratis ↓',
      'hero.trustSeats': '$0 por asiento',
      'hero.trustOss': 'SDK MIT Open Source',
      'hero.trustCard': 'Sin tarjeta',
      'metric.ai': 'Llamadas IA en runtime (CDN)',
      'metric.rollback': 'Rollback inmutable por puntero',
      'metric.seats': 'Costo por miembro ($0)',
      'metric.node': 'SDK dual ESM + CJS',
      'metric.aiVal': '0',
      'metric.rollbackVal': '1s',
      'metric.seatsVal': 'Ilimitados',
      'playground.title': 'Playground de QA en vivo y motor multilingüe',
      'playground.desc':
        'Prueba el validador de placeholders, plurales CLDR y soporte RTL directamente en tu navegador.',
      'features.eyebrow': 'Flujo Unificado',
      'features.title': 'Un solo pipeline desde la traducción hasta la conversión',
      'features.subtitle':
        'Cierra el ciclo A → B → C con un SDK ligero en lugar de integrar 3 herramientas separadas.',
      'quickstart.eyebrow': 'Integración en 5 minutos',
      'quickstart.title': 'Conéctalo a React o i18next en minutos',
      'quickstart.subtitle':
        'Usa @lingopulse/react en apps nuevas o añade 3 líneas con @lingopulse/i18next-adapter.',
      'pricing.eyebrow': 'Precios Transparentes',
      'pricing.title': 'Precios simples con miembros ilimitados',
      'pricing.subtitle':
        'Invita a desarrolladores, PMs y diseñadores sin pagar cargos extra por asiento.',
      'pricing.earlyAccess':
        'Todas las funciones principales son gratis durante Early Access — sin tarjeta de crédito.',
    },
  },
  de: {
    landing: {
      'nav.playground': 'Playground',
      'nav.jsonQa': 'Gratis JSON-QA',
      'nav.features': 'A·B·C Loop',
      'nav.quickstart': '5-Min Setup',
      'nav.pricing': 'Preise',
      'nav.cta': 'Kostenlos starten',
      'hero.status': 'Edge CDN Live · Powered by @lingopulse/react',
      'hero.titleLine1': 'Texte in 1s ohne Redeploy ändern,',
      'hero.titleLine2': 'UI-Überläufe stoppen & Copy A/B-testen.',
      'hero.subtitle':
        'Kein neuer Build mehr für einen Tippfehler. Eine SDK-Zeile liefert Cloudflare R2 OTA-Updates, BCP-47-Fallbacks, CLDR-Plurale & RTL, DOM-Overflow-QA, Slack-Alerts und Copy-A/B-Tests ohne Seat-Gebühren.',
      'hero.ctaPrimary': 'Kostenlos mit Google / E-Mail starten →',
      'hero.ctaTool': 'Gratis JSON-QA-Prüfer ↓',
      'hero.trustSeats': '$0 pro Sitzplatz',
      'hero.trustOss': 'MIT Open-Source SDK',
      'hero.trustCard': 'Keine Kreditkarte',
      'metric.ai': 'Runtime-KI-Aufrufe (Static CDN)',
      'metric.rollback': 'Immutable Pointer-Rollback',
      'metric.seats': 'Team-Sitzplatzkosten ($0)',
      'metric.node': 'ESM + CJS Dual-SDK',
      'metric.aiVal': '0',
      'metric.rollbackVal': '1s',
      'metric.seatsVal': 'Unbegrenzt',
      'playground.title': 'Live QA- & Mehrsprachigkeits-Playground',
      'playground.desc':
        'Teste Platzhalter-Validierung, globale Pluralregeln und RTL-Erkennung direkt im Browser.',
      'features.eyebrow': 'Einheitlicher Workflow',
      'features.title': 'Eine Pipeline von Copy-Updates bis zu höherer Conversion',
      'features.subtitle':
        'Schließe den A → B → C Loop mit einem schlanken SDK statt 3 getrennten Tools.',
      'quickstart.eyebrow': '5-Minuten-Setup',
      'quickstart.title': 'In 5 Minuten in React oder i18next integriert',
      'quickstart.subtitle':
        'Nutze @lingopulse/react für neue Apps oder 3 Zeilen mit @lingopulse/i18next-adapter.',
      'pricing.eyebrow': 'Transparente Preise',
      'pricing.title': 'Einfache Preise ohne Sitzplatz-Limits',
      'pricing.subtitle':
        'Lade Entwickler, PMs und Designer ohne zusätzliche Kosten pro Nutzer ein.',
      'pricing.earlyAccess':
        'Alle Kernfunktionen sind im Early Access kostenlos — keine Kreditkarte erforderlich.',
    },
  },
};

export interface AuthUiCopy {
  backToLanding: string;
  googleCta: string;
  orEmail: string;
  signIn: string;
  signUp: string;
  name: string;
  email: string;
  password: string;
  createAccount: string;
  working: string;
  devOptionsShow: string;
  devOptionsHide: string;
  yourProjects: string;
  open: string;
  logOut: string;
  createProjectTitle: string;
  createProjectCta: string;
  orgSlugLabel: string;
  projectSlugLabel: string;
  displayNameLabel: string;
  localesLabel: string;
  defaultLocaleLabel: string;
}

export const AUTH_UI_COPY: Record<UiLocale, AuthUiCopy> = {
  ko: {
    backToLanding: '← 소개 페이지로 돌아가기',
    googleCta: 'Google로 계속하기',
    orEmail: '또는 이메일로 계속하기',
    signIn: '로그인',
    signUp: '회원가입',
    name: '이름',
    email: '이메일',
    password: '비밀번호 (8자 이상)',
    createAccount: '무료 계정 만들기',
    working: '처리 중...',
    devOptionsShow: '▼ 개발자용 Admin Token / API URL 설정',
    devOptionsHide: '▲ 개발자 옵션 숨기기',
    yourProjects: '내 프로젝트',
    open: '열기 →',
    logOut: '로그아웃',
    createProjectTitle: '새 프로젝트 만들기 (조직 + 환경 + API 키 자동 생성)',
    createProjectCta: '프로젝트 생성하기',
    orgSlugLabel: '고유 조직 슬러그',
    projectSlugLabel: '프로젝트 슬러그',
    displayNameLabel: '표시 이름',
    localesLabel: '글로벌 지원 언어 선택 (32개 지역 + 커스텀 가능)',
    defaultLocaleLabel: '기준 언어:',
  },
  en: {
    backToLanding: '← Back to landing page',
    googleCta: 'Continue with Google',
    orEmail: 'or continue with email',
    signIn: 'Sign In',
    signUp: 'Sign Up',
    name: 'Name',
    email: 'Email',
    password: 'Password (min 8 chars)',
    createAccount: 'Create Free Account',
    working: 'Working...',
    devOptionsShow: '▼ Developer Admin Token / API URL',
    devOptionsHide: '▲ Hide developer options',
    yourProjects: 'Your Projects',
    open: 'Open →',
    logOut: 'Log out',
    createProjectTitle: 'Create New Project (Auto-provisions Org, Envs & API Keys)',
    createProjectCta: 'Create Project',
    orgSlugLabel: 'Unique Org Slug',
    projectSlugLabel: 'Project Slug',
    displayNameLabel: 'Display Name',
    localesLabel: 'Target Global & Regional Locales (32 presets + custom)',
    defaultLocaleLabel: 'Default:',
  },
  ja: {
    backToLanding: '← トップページに戻る',
    googleCta: 'Googleで続行',
    orEmail: 'またはメールで続行',
    signIn: 'ログイン',
    signUp: '新規登録',
    name: '名前',
    email: 'メールアドレス',
    password: 'パスワード (8文字以上)',
    createAccount: '無料アカウントを作成',
    working: '処理中...',
    devOptionsShow: '▼ 開発者向け Admin Token / API URL',
    devOptionsHide: '▲ 開発者オプションを隠す',
    yourProjects: 'マイプロジェクト',
    open: '開く →',
    logOut: 'ログアウト',
    createProjectTitle: '新規プロジェクト作成（組織・環境・APIキーを自動発行）',
    createProjectCta: 'プロジェクトを作成',
    orgSlugLabel: '固有の組織スラッグ',
    projectSlugLabel: 'プロジェクトスラッグ',
    displayNameLabel: '表示名',
    localesLabel: '対応地域言語を選択（32地域＋カスタム対応）',
    defaultLocaleLabel: '基準言語:',
  },
  'zh-Hans': {
    backToLanding: '← 返回首页',
    googleCta: '使用 Google 继续',
    orEmail: '或使用邮箱继续',
    signIn: '登录',
    signUp: '注册',
    name: '姓名',
    email: '邮箱',
    password: '密码 (至少 8 位)',
    createAccount: '创建免费账号',
    working: '处理中...',
    devOptionsShow: '▼ 开发者 Admin Token / API URL',
    devOptionsHide: '▲ 隐藏开发者选项',
    yourProjects: '我的项目',
    open: '打开 →',
    logOut: '退出登录',
    createProjectTitle: '创建新项目（自动生成组织、环境与 API 密钥）',
    createProjectCta: '创建项目',
    orgSlugLabel: '唯一组织标识',
    projectSlugLabel: '项目标识',
    displayNameLabel: '显示名称',
    localesLabel: '选择全球目标语言（32个地区预设 + 自定义）',
    defaultLocaleLabel: '默认语言:',
  },
  es: {
    backToLanding: '← Volver al inicio',
    googleCta: 'Continuar con Google',
    orEmail: 'o continuar con correo',
    signIn: 'Iniciar sesión',
    signUp: 'Registrarse',
    name: 'Nombre',
    email: 'Correo electrónico',
    password: 'Contraseña (mín. 8 caracteres)',
    createAccount: 'Crear cuenta gratis',
    working: 'Procesando...',
    devOptionsShow: '▼ Admin Token / API URL (Desarrolladores)',
    devOptionsHide: '▲ Ocultar opciones',
    yourProjects: 'Tus proyectos',
    open: 'Abrir →',
    logOut: 'Cerrar sesión',
    createProjectTitle: 'Crear nuevo proyecto (Org, entornos y claves API automáticos)',
    createProjectCta: 'Crear proyecto',
    orgSlugLabel: 'Slug único de organización',
    projectSlugLabel: 'Slug del proyecto',
    displayNameLabel: 'Nombre visible',
    localesLabel: 'Idiomas regionales (32 preajustes + personalizados)',
    defaultLocaleLabel: 'Base:',
  },
  de: {
    backToLanding: '← Zur Startseite',
    googleCta: 'Mit Google fortfahren',
    orEmail: 'oder mit E-Mail fortfahren',
    signIn: 'Anmelden',
    signUp: 'Registrieren',
    name: 'Name',
    email: 'E-Mail',
    password: 'Passwort (mind. 8 Zeichen)',
    createAccount: 'Kostenloses Konto erstellen',
    working: 'Wird verarbeitet...',
    devOptionsShow: '▼ Entwickler Admin Token / API URL',
    devOptionsHide: '▲ Optionen ausblenden',
    yourProjects: 'Deine Projekte',
    open: 'Öffnen →',
    logOut: 'Abmelden',
    createProjectTitle: 'Neues Projekt erstellen (Org, Umgebungen & API-Keys automatisch)',
    createProjectCta: 'Projekt erstellen',
    orgSlugLabel: 'Eindeutiger Org-Slug',
    projectSlugLabel: 'Projekt-Slug',
    displayNameLabel: 'Anzeigename',
    localesLabel: 'Regionale Zielsprachen (32 Presets + eigene)',
    defaultLocaleLabel: 'Standard:',
  },
};
