import { expect, it } from 'vitest';
import { loginCallback } from '../loginCallback.js';

it('keeps ordinary landing anchors and returns the Google session for API verification', () => {
  expect(loginCallback('#pricing')).toBeNull();
  expect(loginCallback('#lp_token=lp_sess_ab-c%2Ede_f')).toEqual({ token: 'lp_sess_ab-c.de_f' });
});

it('accepts only fixed failure labels and never treats malformed redirects as sessions', () => {
  expect(loginCallback('#lp_auth_error=cancelled')).toEqual({ error: 'cancelled' });
  for (const hash of ['#lp_token=', '#lp_token=%ZZ', '#lp_token=lp_admin_test', '#lp_auth_error=failed', '#lp_auth_error=private']) {
    expect(loginCallback(hash)).toEqual({ error: 'failed' });
  }
});
