// A saved sign-in rule that the deployment cannot meet (J-3): what `pnpm signin:rules` names and the
// staff alert `signin_rule_unmet` counts (packages/server-admin/test/fleet/signin-rules.test.ts).
import { describe, expect, it } from 'vitest';
import type { SigninPolicyRow } from '../../src/auth/signin-policy.ts';
import { unmetRule } from '../../src/auth/unmet-rules.ts';

const row = (methods: string[], second = 'optional', required = false): SigninPolicyRow => ({
  methods,
  second_factor: second,
  idle_minutes: 60,
  remember_idle_days: 1,
  absolute_hours: 48,
  sso_required: required,
});
const EVERYTHING = ['password', 'passkey', 'google', 'microsoft', 'totp'];

describe('unmetRule', () => {
  it('a rule none of whose methods is deployed', () => {
    expect(unmetRule(row(['passkey']), [], ['password', 'totp'], false)).toBe('methods');
    expect(unmetRule(row(['password', 'google']), [], [], false)).toBe('methods');
    expect(unmetRule(row(['passkey']), [], EVERYTHING, false)).toBeNull();
    expect(unmetRule(row(['passkey', 'email-code']), [], [], false)).toBeNull();
    // Company sign-on is a way in where it serves; a connection switched off is the emailed code.
    expect(unmetRule(row(['passkey', 'sso']), ['signin.sso'], [], true)).toBeNull();
    expect(unmetRule(row(['passkey', 'sso']), [], [], true)).toBe('methods');
    expect(unmetRule(row(['sso']), [], [], false)).toBeNull();
  });

  it('a second factor required where no authenticator is deployed', () => {
    expect(unmetRule(row(['email-code'], 'required'), [], ['password'], false)).toBe(
      'second-factor',
    );
    expect(unmetRule(row(['email-code', 'passkey'], 'required'), [], ['passkey'], false)).toBe(
      'second-factor',
    );
    expect(unmetRule(row(['email-code'], 'required'), [], ['totp'], false)).toBeNull();
    // A passkey and company sign-on are both factors at once.
    expect(unmetRule(row(['passkey'], 'required'), [], ['passkey'], false)).toBeNull();
    expect(unmetRule(row(['sso'], 'required', true), [], [], true)).toBeNull();
  });
});
