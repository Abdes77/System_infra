// Email texts come from packages/server/src/emails/locales/en.json through emailText(); the
// templates hold no literal text.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  emailText,
  invitationMessage,
  signInCodeMessage,
  staffAccessMessage,
} from '../../src/emails/index.ts';
import en from '../../src/emails/locales/en.json' with { type: 'json' };

const EMAILS = fileURLToPath(new URL('../../src/emails/', import.meta.url));

describe('emailText', () => {
  it('fills in values and falls back to English for another language', () => {
    expect(emailText('signInCode.subject', 'en', { code: '123456' })).toBe(
      en.signInCode.subject.replace('{{code}}', '123456'),
    );
    expect(emailText('signInCode.subject', 'de-AT', { code: '1' })).toBe(
      emailText('signInCode.subject', 'en', { code: '1' }),
    );
  });

  it('throws for a key that has no text', () => {
    expect(() => emailText('signInCode.nothing', 'en')).toThrow(/no text/);
  });
});

describe('the templates', () => {
  it('contain no literal text between tags', () => {
    const templates = readdirSync(EMAILS).filter((f) => f.endsWith('.tsx'));
    expect(templates.length).toBeGreaterThan(0);
    for (const file of templates) {
      const source = readFileSync(join(EMAILS, file), 'utf8');
      const literal = source.match(/>\s*[^\s<>{}()=;,'"`/][^<>{}]*</g) ?? [];
      expect(literal, file).toEqual([]);
    }
  });

  it('render the sign-in code email from the catalog', async () => {
    const m = await signInCodeMessage('a@example.test', { code: '482913', minutes: 10 });
    expect(m.subject).toBe(emailText('signInCode.subject', 'en', { code: '482913' }));
    expect(m.html).toContain('482913');
    expect(m.text).toContain(emailText('signInCode.intro', 'en', { minutes: 10 }));
    expect(m.text).toContain(en.signInCode.ignore);
  });

  it('render the invitation email with its link', async () => {
    const link = 'https://acme.erp.test/accept-invitation?id=abc';
    const m = await invitationMessage('b@example.test', {
      inviter: 'Ada',
      organization: 'Acme',
      link,
    });
    expect(m.subject).toBe(
      emailText('invitation.subject', 'en', { inviter: 'Ada', organization: 'Acme' }),
    );
    expect(m.html).toContain(`href="${link}"`);
    expect(m.text).toContain(
      emailText('invitation.intro', 'en', { inviter: 'Ada', organization: 'Acme' }),
    );
  });

  it('render the staff-access email with the names and the time, escaped', async () => {
    const m = await staffAccessMessage('c@example.test', {
      staffName: 'Dana <b>Support</b>',
      userName: 'Sam Sales',
      userEmail: 'sam@example.test',
      startedAt: new Date('2026-12-08T14:30:45Z'),
      expiresAt: new Date('2026-12-08T15:30:45Z'),
    });
    expect(m.to).toBe('c@example.test');
    expect(m.subject).toContain('Dana <b>Support</b>');
    expect(m.subject).toContain('Sam Sales (sam@example.test)');
    expect(m.text).toContain('2026-12-08 14:30 UTC');
    expect(m.text).toContain('2026-12-08 15:30 UTC');
    expect(m.html).not.toContain('<b>Support</b>');
    expect(m.html).toContain('Sam Sales (sam@example.test)');
  });
});
