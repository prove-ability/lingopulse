import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { AUTH_UI_COPY, LANDING_COPY } from '../../lib/landingMessages.js';
import { UI_LOCALE_OPTIONS } from '../../lib/uiLocale.js';
import { ConnectPanel } from '../ConnectPanel.js';
import { LandingView } from '../LandingView.js';

it.each(UI_LOCALE_OPTIONS)('covers landing and authentication keys for $code', ({ code }) => {
  for (const [labels, source] of [
    [LANDING_COPY[code].landing, LANDING_COPY.en.landing],
    [AUTH_UI_COPY[code], AUTH_UI_COPY.en],
  ] as const) {
    expect(Object.keys(labels).sort()).toEqual(Object.keys(source).sort());
    expect(Object.values(labels).every(value => value.trim())).toBe(true);
  }
});

async function noRequest(): Promise<never> {
  throw new Error('Screen rendering should not call project APIs');
}

it.each(UI_LOCALE_OPTIONS)('explains project sign-in only for release links in $code', ({ code }) => {
  const screen = (releaseEnv?: 'staging') => renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={code} defaultLocale="en"
      namespaces={['landing', 'dashboard']} fallback={APP_COPY} seenSampleRate={0}>
      <ConnectPanel uiLocale={code} connected={false} releaseEnv={releaseEnv}
        onSwitchUiLocale={() => {}} apiBaseUrl="" loading={false}
        googleEnabled currentUser={null} projects={[]} selectedProjectId={null}
        onLogin={noRequest} onSignup={noRequest} onGoogleLogin={noRequest}
        onConnectAdminToken={noRequest} onLogout={() => {}} onSelectProject={() => {}}
        onBootstrap={noRequest} />
    </CopyProvider>
  );
  const html = screen('staging');
  const copy = AUTH_UI_COPY[code];
  expect(html).toContain(copy.releaseRequest);
  expect(html).toContain('staging');
  expect(html).toContain(copy.releaseSignIn);
  expect(html).toContain(copy.releaseProfile);
  for (const service of ['LingoPulse', 'Slack', 'Google']) expect(copy.releaseSignIn).toContain(service);
  expect(html.match(/aria-describedby="linked-release-hint"/g)).toHaveLength(2);
  expect(screen()).not.toContain('linked-release-');
});

it.each([
  { locale: 'zh-Hans', labels: ['复数形式与 RTL', '免费试用 Pro', '登录', '创建项目', '默认语言'] },
  { locale: 'zh-Hant', labels: ['複數形式與 RTL', '免費試用 Pro', '登入', '建立專案', '預設語言'] },
] as const)('renders $locale from landing through project setup', ({ locale, labels }) => {
  const html = renderToStaticMarkup(
    <CopyProvider
      project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      namespaces={['landing', 'dashboard']} fallback={APP_COPY} seenSampleRate={0}
    >
      <LandingView
        locale={locale} onSwitchLocale={() => {}} onStartAuth={() => {}} onOpenLegal={() => {}}
      />
      {[false, true].map(connected => (
        <ConnectPanel
          key={String(connected)} uiLocale={locale} connected={connected}
          onSwitchUiLocale={() => {}} googleError="cancelled" apiBaseUrl="" loading={false}
          googleEnabled={false} currentUser={null} projects={[]} selectedProjectId={null}
          onLogin={noRequest} onSignup={noRequest} onGoogleLogin={noRequest}
          onConnectAdminToken={noRequest} onLogout={() => {}} onSelectProject={noRequest}
          onBootstrap={noRequest}
        />
      ))}
    </CopyProvider>
  );
  for (const label of [...labels, '每月 $19', '每月 $49']) expect(html).toContain(label);
  expect(html).toContain(AUTH_UI_COPY[locale].googleCancelled);
  expect(html).toContain('autoComplete="current-password"');
  expect(html).toContain('autoComplete="username"');
  expect(html).toContain('project=&quot;YOUR_DELIVERY_KEY&quot;');
  expect(html).not.toMatch(/Global Plurals|Try Pro for free|Create Project/);
  const pricing = html.split('id="pricing"')[1]!.split('</section>')[0];
  expect(pricing).not.toMatch(/\{plan\}|\{amount\}/);
});
