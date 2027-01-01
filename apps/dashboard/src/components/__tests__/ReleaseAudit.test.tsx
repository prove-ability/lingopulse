import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CopyProvider } from '@lingopulse/react';
import type { ReleaseEvent } from '../../lib/api.js';
import { APP_COPY } from '../../lib/dashboardMessages.js';
import { Actor, AuditEvents } from '../ReleaseAudit.js';
import { ReleaseNote } from '../ReleaseNote.js';

const record: ReleaseEvent = {
  id: 'one', action: 'publish', fromVersion: null, toVersion: 1,
  actor: { type: 'user', name: 'Alex <script>', id: 'deafbeef-aaaa-4444-8888-222222222222' },
  notes: 'Update <b>Buy</b>\nAll locales', status: 'succeeded', createdAt: '2027-01-01T19:00:00Z',
};
const events: ReleaseEvent[] = [
  { ...record, id: 'three', action: 'rollback', fromVersion: 2, notes: 'Restore CTA', status: 'pending' },
  { ...record, id: 'two', fromVersion: 1, toVersion: 2, status: 'failed', notes: null,
    actor: { type: 'secret', name: 'hidden credential', id: '0000abcd-1111-4000-9000-333333333333' } },
  record,
];

function render(locale: string, rows: ReleaseEvent[] = events) {
  return renderToStaticMarkup(
    <CopyProvider project="test" publishableKey="pk_test" locale={locale} defaultLocale="en"
      fallback={APP_COPY} namespaces={['dashboard']} seenSampleRate={0}>
      <AuditEvents events={rows} />
      <Actor actor={null} />
      <ReleaseNote id="prod-notes" value="" onChange={() => {}} disabled={false} />
      <ReleaseNote id="rollback-notes" value="Reason" onChange={() => {}} disabled />
    </CopyProvider>
  );
}

describe('release audit history', () => {
  it.each([
    ['en', 'Rollback', 'Not recorded', 'Unconfirmed', 'Release note (optional)'],
    ['ko', '롤백', '기록 없음', '결과 미확인', '배포 메모 (선택)'],
    ['zh-Hans', '回滚', '未记录', '结果待确认', '发布备注（可选）'],
    ['zh-Hant', '還原', '未記錄', '結果待確認', '發布備註（選填）'],
  ])('renders actions, legacy attribution and accessible note fields in %s', (locale, ...labels) => {
    const html = render(locale);
    for (const label of labels) expect(html).toContain(label);
    expect(html).toContain('v2 → v1');
    expect(html).toContain('v1 → v2');
    expect(html).not.toContain('vnull');
    expect(html.match(/<li /g)).toHaveLength(3);
    expect(html.match(/data-notes=/g)).toHaveLength(2);
    expect(html).toContain('dateTime="2027-01-01T19:00:00Z"');
    expect(html).toContain('for="prod-notes"');
    expect(html).toContain('aria-describedby="rollback-notes-hint"');
    expect(html.match(/maxLength="500"/gi)).toHaveLength(2);
    expect(html).toMatch(/id="prod-notes-hint"[^>]*>[^<]*Slack/);
    expect(html).not.toMatch(/id="rollback-notes-hint"[^>]*>[^<]*Slack/);
  });

  it('shows safe identities and renders notes as plain text', () => {
    const html = render('en');
    expect(html).toContain('Alex &lt;script&gt;');
    expect(html).toContain('Update &lt;b&gt;Buy&lt;/b&gt;\nAll locales');
    expect(html).toContain('Secret key');
    expect(html).toContain('#0000abcd');
    expect(html).not.toContain('hidden credential');
    expect(html).not.toContain('0000abcd-1111');
    expect(html).not.toContain('<script>');
  });

  it('separates a superseded action by an administrator from an anonymous legacy release', () => {
    const html = render('en', [{ ...record, status: 'superseded', actor: { type: 'admin', name: null, id: null } }]);
    expect(html).toContain('Superseded');
    expect(html).toContain('Bootstrap admin');
    expect(html).toContain('Not recorded');
  });
});
