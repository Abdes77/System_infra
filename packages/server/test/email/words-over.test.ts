// Words laid over the mails (Q43.605). Without them, or with words for another key, every text of
// today's catalog is what a plain lookup and fill gives. With them: the order of the lookup, own
// properties only, values filled in once; and in the whole billing mail exactly the part laid over
// differs from the mail as it was (`../experiments/text-cases/golden-mails.json`).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  billingNoticeMessage,
  catalogText,
  emailText,
  type TextCatalog,
  type Words,
} from '../../src/emails/index.ts';
import en from '../../src/emails/locales/en.json' with { type: 'json' };
import { GOLDEN_FILE, type GoldenMail } from '../experiments/text-cases/golden.ts';

const golden = JSON.parse(readFileSync(GOLDEN_FILE, 'utf8')) as {
  mails: Record<string, GoldenMail>;
};

const leaves = (node: TextCatalog, path = ''): [string, string][] =>
  Object.entries(node).flatMap(([name, child]) =>
    typeof child === 'string' ? [[path + name, child]] : leaves(child, `${path}${name}.`),
  );
const CATALOG = leaves(en);
const marksOf = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1] as string);

describe('without words for the key', () => {
  it('every text of the catalog is the plain lookup and fill, in every language asked', () => {
    expect(CATALOG.length).toBeGreaterThan(100);
    for (const [key, text] of CATALOG) {
      const marks = marksOf(text);
      // Every mark but the last has a value, so a mark without one is covered too; a value that
      // looks like a mark or a replacement pattern stays as it is.
      const values = Object.fromEntries(marks.slice(0, -1).map((m) => [m, `<${m}> {{date}} $&`]));
      const all = Object.fromEntries(marks.map((m, i) => [m, i]));
      for (const v of [{}, values, all] as Record<string, string | number>[]) {
        const plain = text
          .split(/(\{\{\w+\}\})/)
          .map((part, i) => (i % 2 === 1 ? String(v[part.slice(2, -2)] ?? part) : part))
          .join('');
        for (const lang of ['en', 'en-GB', 'de', 'de-AT', 'EN', '', '__proto__']) {
          expect(emailText(key, lang, v), key).toBe(plain);
          expect(emailText(key, lang, v, undefined), key).toBe(plain);
          expect(emailText(key, lang, v, {}), key).toBe(plain);
          expect(emailText(key, lang, v, { 'some.other': { en: 'X', [lang]: 'Y' } }), key).toBe(
            plain,
          );
        }
      }
      expect(emailText(key)).toBe(text);
    }
  });

  it('a key nobody has a text for still throws', () => {
    expect(() => emailText('billingMail.nothing', 'en', {}, {})).toThrow('no text for');
    expect(() => emailText('billingMail', 'en', {}, { other: { en: 'X' } })).toThrow('no text for');
  });
});

describe('the order of the lookup', () => {
  const catalogs = { 'de-AT': { k: 'built de-AT' }, de: { k: 'built de' }, en: { k: 'built en' } };
  const over = { 'de-AT': 'over de-AT', de: 'over de', en: 'over en' };

  it('laid over in the language, in its base, built in in both, then English laid over and built in', () => {
    const texts: Record<string, string> = { ...over };
    const built: Record<string, TextCatalog> = { ...catalogs };
    const ask = () => catalogText(built, 'k', 'de-AT', {}, { k: texts });
    expect(ask()).toBe('over de-AT');
    delete texts['de-AT'];
    expect(ask()).toBe('over de');
    delete texts.de;
    // The wording's English never comes before the reader's own language of the catalog.
    expect(ask()).toBe('built de-AT');
    delete built['de-AT'];
    expect(ask()).toBe('built de');
    delete built.de;
    expect(ask()).toBe('over en');
    delete texts.en;
    expect(ask()).toBe('built en');
    delete built.en;
    expect(ask()).toBeNull();
  });

  it('is the order of emailText', () => {
    const key = 'billingMail.button';
    const words = { [key]: over };
    expect(emailText(key, 'de-AT', {}, words)).toBe('over de-AT');
    expect(emailText(key, 'de-CH', {}, words)).toBe('over de');
    expect(emailText(key, 'fr', {}, words)).toBe('over en');
    expect(emailText(key, 'en-GB', {}, words)).toBe('over en');
    expect(emailText(key, undefined, undefined, words)).toBe('over en');
    expect(emailText(key, 'fr', {}, { [key]: { de: 'over de' } })).toBe(en.billingMail.button);
  });

  it('reads own properties only: a map with __proto__, or an inherited one, changes nothing', () => {
    const key = 'billingMail.button';
    const maps = [
      JSON.parse(`{"__proto__":{"${key}":{"en":"X"}}}`),
      JSON.parse(`{"${key}":{"__proto__":{"en":"X"}}}`),
      Object.create({ [key]: { en: 'X' } }),
      { [key]: Object.create({ en: 'X' }) },
      { [key]: null },
      { [key]: 'X' },
      { [key]: { en: 7 } },
    ] as Words[];
    for (const words of maps) expect(emailText(key, 'en', {}, words)).toBe(en.billingMail.button);
    for (const lang of ['__proto__', 'constructor', 'toString']) {
      expect(emailText(key, lang, {}, { [key]: {} })).toBe(en.billingMail.button);
    }
  });

  it('fills values in once, in the same way', () => {
    const words = { k: { en: '{{a}} and {{b}} and {{missing}}' } };
    expect(emailText('k', 'en', { a: '{{b}} $&', b: 2 }, words)).toBe(
      '{{b}} $& and 2 and {{missing}}',
    );
  });
});

describe('the whole billing mail', () => {
  const link = 'https://acme.example.test/settings/billing';
  const date = new Date('2026-12-30T10:30:00.000Z');
  const GROUPS = ['payment_failed', 'trial_ending'] as const;
  const PARTS = ['subject', 'preview', 'heading', 'intro', 'deadline', 'action'] as const;
  const send = async (
    kind: (typeof GROUPS)[number],
    words: Words | undefined,
    over: { workspace?: string; link?: string | null; date?: Date | null } = {},
  ): Promise<GoldenMail> => {
    const props = { kind, workspace: 'Acme', link, date, words, ...over };
    const { subject, html, text } = await billingNoticeMessage('payer@example.test', props);
    return { subject, html, text };
  };
  const goldenOf = (name: string) => golden.mails[name] as GoldenMail;

  for (const kind of GROUPS) {
    for (const part of PARTS) {
      it(`${kind}: ${part} laid over changes exactly that part`, async () => {
        const before = goldenOf(`${kind}, link and date`);
        const builtIn = en.billingMail[kind][part]
          .replace('{{workspace}}', 'Acme')
          .replace('{{date}}', '2026-12-30');
        // As long as the built-in one: the preview is padded to a fixed length.
        const other = 'Zq '
          .repeat(builtIn.length)
          .slice(0, builtIn.length - 1)
          .concat('.');
        const swap = (text: string, a: string, b: string, times: number) => {
          expect(text.split(a)).toHaveLength(times + 1);
          return text.replaceAll(a, b);
        };
        const expected = { ...before };
        if (part === 'subject') expected.subject = other;
        // The preview is the title of the page too, and is not in the plain text.
        else expected.html = swap(before.html, builtIn, other, part === 'preview' ? 2 : 1);
        if (part === 'heading') {
          expected.text = swap(before.text, builtIn.toUpperCase(), other.toUpperCase(), 1);
        } else if (part !== 'subject' && part !== 'preview') {
          expected.text = swap(before.text, builtIn, other, 1);
        }
        const words = { [`billingMail.${kind}.${part}`]: { en: other } };
        const mail = await send(kind, words);
        expect(mail).toEqual(expected);
        expect(mail).not.toEqual(before);
      });
    }

    it(`${kind}: no words, words of the other group and the five shared keys change nothing`, async () => {
      const otherKind = kind === 'trial_ending' ? 'payment_failed' : 'trial_ending';
      const shared = ['button', 'linkHint', 'noLink', 'closedNoLink', 'note'];
      const maps: (Words | undefined)[] = [
        undefined,
        {},
        Object.fromEntries(shared.map((k) => [`billingMail.${k}`, { en: 'Changed' }])),
        Object.fromEntries(PARTS.map((p) => [`billingMail.${otherKind}.${p}`, { en: 'Changed' }])),
      ];
      for (const words of maps) {
        expect(await send(kind, words)).toEqual(goldenOf(`${kind}, link and date`));
        expect(await send(kind, words, { link: null })).toEqual(goldenOf(`${kind}, no link`));
        expect(await send(kind, words, { date: null })).toEqual(goldenOf(`${kind}, no date`));
      }
    });

    it(`${kind}: a laid over deadline is left out without a date, as the built-in one`, async () => {
      const words = { [`billingMail.${kind}.deadline`]: { en: 'Until {{date}}.' } };
      expect((await send(kind, words)).text).toContain('Until 2026-12-30.');
      expect(await send(kind, words, { date: null })).toEqual(goldenOf(`${kind}, no date`));
    });
  }

  it('the closed mail, whose closedNoLink is shared, is unchanged too', async () => {
    const words = { 'billingMail.closedNoLink': { en: 'Changed' } };
    const props = { kind: 'closed', workspace: 'Acme', link: null, date, words } as const;
    const { subject, html, text } = await billingNoticeMessage('payer@example.test', props);
    expect({ subject, html, text }).toEqual(goldenOf('closed, no link'));
  });

  it('a workspace name with {{date}} or <b> stays text in laid over words', async () => {
    const workspace = 'A&B <b>{{date}}</b>';
    const words = Object.fromEntries(
      PARTS.map((p) => [`billingMail.trial_ending.${p}`, { en: `${p}: {{workspace}}` }]),
    );
    const mail = await send('trial_ending', words, { workspace });
    expect(mail.subject).toBe(`subject: ${workspace}`);
    for (const p of ['preview', 'heading', 'intro', 'deadline', 'action']) {
      expect(mail.html).toContain(`${p}: A&amp;B &lt;b&gt;{{date}}&lt;/b&gt;`);
    }
    expect(mail.html).not.toContain('<b>');
    expect(mail.text).toContain(`intro: ${workspace}`);
    expect(mail.text).not.toContain('2026-12-30');
  });
});
