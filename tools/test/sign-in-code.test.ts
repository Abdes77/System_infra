// The sign-in code the browser tests read from the fake inbox (tools/e2e/sign-in-code.mjs).
import { describe, expect, it } from 'vitest';
import { signInCodeSubject } from '../../packages/server/src/emails/sign-in-code.tsx';
import { newestSignInCode } from '../e2e/sign-in-code.mjs';

const code = (value: string) => ({ subject: signInCodeSubject(value), text: value });
const notice = {
  subject: 'Support from support signed in as admin@gallery.test',
  text: 'Request 654321',
};

describe('newestSignInCode', () => {
  it('finds the code also when another message to the person arrived after it', () => {
    expect(newestSignInCode([code('123456'), notice])).toBe('123456');
    expect(newestSignInCode([notice, code('123456'), notice, notice])).toBe('123456');
  });

  it('takes the newest of two codes: a new one replaces the one before', () => {
    expect(newestSignInCode([code('111111'), code('222222'), notice])).toBe('222222');
  });

  it('is undefined while no code has arrived, whatever else has', () => {
    expect(newestSignInCode([])).toBeUndefined();
    expect(newestSignInCode([notice])).toBeUndefined();
  });
});
