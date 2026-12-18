// T11DS03: the generic notice to platform staff (the alert email) and the one catalog lookup.
// `platformNoticeMessage` renders the caller's title, body, link label and reason in the layout of
// the other emails, with only its "or open this link" line from the email catalog; the HTML is
// escaped. `emailText` is `catalogText` on the email catalog: the same text for every key.
import { describe, expect, it } from 'vitest';
import { catalogText, emailText, platformNoticeMessage } from '../../src/emails/index.ts';
import en from '../../src/emails/locales/en.json' with { type: 'json' };

const LINK = 'https://admin.erp.test/alerts?id=0190f5c2-7d1e-7a00-8000-00000000abcd';

describe('platformNoticeMessage', () => {
  it('renders the title, the body and the link in html and text', async () => {
    const m = await platformNoticeMessage('ops@example.test', {
      title: 'A worker stopped',
      body: 'No worker of database main has reported for more than 5 minutes.',
      link: LINK,
      linkLabel: 'Open the alert',
      reason: 'You get this email because your address is on the alert list.',
    });
    expect(m.to).toBe('ops@example.test');
    expect(m.subject).toBe('A worker stopped');
    // The plain text writes the heading in capitals.
    expect(m.html).toContain('A worker stopped');
    expect(m.text).toContain('A WORKER STOPPED');
    for (const part of [m.html, m.text]) {
      expect(part).toContain('No worker of database main has reported for more than 5 minutes.');
      expect(part).toContain(LINK);
      expect(part).toContain('Open the alert');
      expect(part).toContain('You get this email because your address is on the alert list.');
    }
    expect(m.html).toContain(`href="${LINK}"`);
    expect(m.text).toContain(emailText('platformNotice.linkHint', 'en', { link: LINK }));
    expect(m.html).toMatch(/<html[^>]*lang="en"/);
  });

  it('escapes the html and keeps the subject on one line', async () => {
    const m = await platformNoticeMessage('ops@example.test', {
      title: 'Title <b>&\nmore',
      body: 'Body <script>alert(1)</script>',
      link: LINK,
      linkLabel: 'Open <i>',
      reason: 'Reason & co',
    });
    expect(m.subject).toBe('Title <b>& more');
    expect(m.html).not.toContain('<script>');
    expect(m.html).not.toContain('<b>&');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.html).toContain('&lt;b&gt;&amp;');
    expect(m.html).toContain('Reason &amp; co');
  });
});

describe('emailText through catalogText', () => {
  /** Every key of the email catalog with the names of its placeholders. */
  const keys: [string, string[]][] = [];
  const walk = (node: Record<string, unknown>, prefix: string): void => {
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === 'string') {
        keys.push([`${prefix}${k}`, [...v.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] ?? '')]);
      } else walk(v as Record<string, unknown>, `${prefix}${k}.`);
    }
  };
  walk(en, '');

  it('gives the same text as catalogText on the email catalog for every key', () => {
    expect(keys.length).toBeGreaterThan(50);
    for (const [key, names] of keys) {
      const values = Object.fromEntries(names.map((n, i) => [n, `v${i}`]));
      const text = emailText(key, 'en', values);
      expect(text, key).toBe(catalogText({ en }, key, 'en', values));
      expect(emailText(key, 'fr-CA', values), key).toBe(text);
      for (const name of names) expect(text, key).not.toContain(`{{${name}}}`);
    }
  });

  it('fills numbers, leaves a missing value as written, and throws for a key without text', () => {
    expect(emailText('digest.subject', 'en', { count: 3 })).toBe('Your notifications: 3 new');
    expect(emailText('digest.subject')).toBe('Your notifications: {{count}} new');
    expect(() => emailText('signInCode.nothing', 'en')).toThrow(/no text for "signInCode.nothing"/);
    expect(() => emailText('signInCode', 'en')).toThrow(/no text/);
    expect(catalogText({ en }, 'signInCode.nothing')).toBeNull();
  });

  it('looks in the language, then its base language, then English', () => {
    const catalogs = {
      en: { a: { b: 'english {{x}}', c: 'only english' } },
      de: { a: { b: 'deutsch {{x}}' } },
      'de-CH': { a: { b: 'schweiz {{x}}' } },
    };
    expect(catalogText(catalogs, 'a.b', 'de-CH', { x: 1 })).toBe('schweiz 1');
    expect(catalogText(catalogs, 'a.b', 'de-AT', { x: 1 })).toBe('deutsch 1');
    expect(catalogText(catalogs, 'a.c', 'de-CH')).toBe('only english');
    expect(catalogText(catalogs, 'a.b', 'fr', { x: 'y' })).toBe('english y');
    expect(catalogText(catalogs, 'a.toString')).toBeNull();
    expect(catalogText(catalogs, 'a.b', 'en', {})).toBe('english {{x}}');
  });
});
