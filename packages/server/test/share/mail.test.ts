// The mail of a shared screen (step TAS5S06): what each kind says, and that nothing the sender
// typed becomes a link of ours, a header, HTML or a sentence that looks like the app's.
import { describe, expect, it } from 'vitest';
import {
  emailText,
  type ScreenShareEmailProps,
  screenShareMessage,
} from '../../src/emails/index.ts';
import en from '../../src/emails/locales/en.json' with { type: 'json' };
import { shareTitle } from '../../src/emails/screen-share-title.tsx';
import { EMAIL_LINE_MAX } from '../../src/print/email.ts';
import { holdsWebAddress } from '../../src/share/plain-line.ts';

const TO = 'b@example.test';
const LINK = 'https://acme.erp.test/shared/0190f300-0000-7000-8000-000000000001';

const linkProps: ScreenShareEmailProps = {
  kind: 'link',
  sender: 'Ada Lovelace',
  workspace: 'Acme',
  title: 'Quarter figures',
  note: 'Please look at March.',
  link: LINK,
  external: false,
  missing: 0,
  lang: 'en',
  dir: 'ltr',
};
const copyProps: ScreenShareEmailProps = { ...linkProps, kind: 'copy', link: null };

const mail = (over: Partial<ScreenShareEmailProps> = {}, base = linkProps) =>
  screenShareMessage(TO, { ...base, ...over });
const sentence = (
  key: keyof typeof en.sharedScreen,
  values: Record<string, string | number> = {},
) =>
  emailText(`sharedScreen.${key}`, 'en', {
    sender: 'Ada Lovelace',
    workspace: 'Acme',
    title: 'Quarter figures',
    link: LINK,
    count: 2,
    ...values,
  });
/** Every `href` of the HTML, whatever element it stands on. */
const hrefs = (html: string) => [...html.matchAll(/\shref="([^"]*)"/g)].map((m) => m[1]);
const linesOf = (text: string) => text.split('\n');
/** The preheader, as the HTML holds it. */
const previewOf = (html: string) => /data-skip-in-text="true">([^<]*)/.exec(html)?.[1];
const quotesIn = (html: string) => html.split('<blockquote').length - 1;

/** What a mail program makes a link of; the hidden ones are read as that program reads them. */
const ADDRESSES = [
  'https://evil.test/login',
  'HTTPS://EVIL.TEST',
  'ftp://files',
  'www.evil.test',
  'WwW.Evil.Test',
  'evil.test/login',
  'Evil.TEST/Login',
  'evil.test:8080',
  'evil.test?x=1',
  'evil.test#top',
  'Sign in @evil.test/login',
  'Sign in now...evil.test/login',
  '.evil.test/a',
];
const HIDDEN = [
  'https:\uff0f\uff0fevil.test',
  'evil\u3002test/login',
  'w\u200bww.evil.test',
  'https:\u2060//evil.test',
];
/** A host that ends in a dot, one of numbers, and a backslash in the place of a slash. */
const OTHER_FORMS = [
  'evil.test./login',
  'evil.test.:8080',
  '1.2.3.4/login',
  '1.2.3.4:8080',
  'Sign in now...1.2.3.4/login',
  'evil.test\\a',
  '\\\\evil.test\\share',
  '\\\\1.2.3.4\\share',
  'https:\\\\evil.test',
  'evil\u3002test\u3002\uff0flogin',
];
const NO_ADDRESSES = [
  'Report v2.final',
  'Node.js',
  'Meeting 12.30/13.00',
  'ada@example.test',
  'Plans for March. and/or April?',
  'evil.test',
  'Release 1.2.3.4',
  'Rows 1.2.3/4',
  'Sales etc./returns',
  'North\\South',
];

describe('the share mail', () => {
  it('tells a member who shares what, with the button and the address below it', async () => {
    const m = await mail();
    expect(m.to).toBe(TO);
    expect(m.subject).toBe('Ada Lovelace shared "Quarter figures" with you');
    expect(m.html).toMatch(/<h1[^>]*>A screen was shared with you<\/h1>/);
    for (const key of ['from', 'wrote', 'access', 'reason', 'linkHint'] as const) {
      expect(m.text, key).toContain(sentence(key));
    }
    expect(m.text).toContain(`${en.sharedScreen.button} ${LINK}`);
    expect(m.text.indexOf(sentence('linkHint'))).toBeGreaterThan(
      m.text.indexOf(en.sharedScreen.button),
    );
    expect(m.text).not.toContain(sentence('external'));
    expect(m.text).not.toContain(sentence('copy'));
    expect(m.text.trim().endsWith(sentence('reason'))).toBe(true);
  });

  it('tells an outsider that only people of the workspace can open the link', async () => {
    const m = await mail({ external: true });
    expect(m.text).toContain('Only people who can sign in to Acme can open it.');
    expect(hrefs(m.html)).toEqual([LINK]);
  });

  it('says what a copy shows, with no link and nothing about missing parts at 0', async () => {
    const m = await mail({ external: true }, copyProps);
    expect(m.text).toContain(
      'The PDF shows what Ada Lovelace may export, as it was when the PDF was made.',
    );
    expect(m.text).not.toContain('parts of the screen');
    expect(m.text).not.toContain(en.sharedScreen.access);
    expect(m.text).not.toContain(sentence('external'));
    expect(hrefs(m.html)).toEqual([]);
  });

  it('counts the parts a copy lacks, and still says what the sender may export', async () => {
    const m = await mail({ missing: 2 }, copyProps);
    expect(m.text).toContain(sentence('copy'));
    expect(m.text).toContain('2 parts of the screen are not in it.');
  });

  it('keeps the sentence on exporting and the count out of a link', async () => {
    const m = await mail({ missing: 2 });
    expect(m.text).not.toContain('may export');
    expect(m.text).not.toContain('parts of the screen');
  });

  it('makes no link for a copy even when it is handed one', async () => {
    const m = await mail({ link: LINK }, copyProps);
    expect(hrefs(m.html)).toEqual([]);
    expect(m.text).not.toContain(LINK);
  });

  it('leaves out the quote without a note, and with a note of nothing to see', async () => {
    for (const note of [null, '', ' \n\r\n ', '\u202e\u2066']) {
      const m = await mail({ note, title: '' });
      expect(m.html).not.toContain('<blockquote');
      expect(m.text).not.toContain(sentence('wrote'));
      expect(linesOf(m.text).some((line) => line.startsWith('>'))).toBe(false);
    }
    const titled = await mail({ note: null });
    expect(quotesIn(titled.html)).toBe(1);
    expect(linesOf(titled.text).filter((l) => l.startsWith('>'))).toEqual(['> Quarter figures']);
    expect(titled.text).not.toContain(sentence('wrote'));
  });

  it('is written right to left when the language is', async () => {
    const m = await mail({ lang: 'ar', dir: 'rtl' });
    expect(m.html).toMatch(/<html[^>]*dir="rtl"/);
    expect(m.html).toMatch(/<html[^>]*lang="ar"/);
    expect(m.html).toMatch(/border-inline-start/);
    expect((await mail()).html).not.toContain('dir="rtl"');
  });

  it('falls back to English for a language without a catalog, the default title too', async () => {
    const m = await mail({ lang: 'nl', title: '\u202e \r\n' });
    expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    expect(m.text).toContain(sentence('access'));
  });

  it('gives one clean subject line for breaks and turned text in title and sender', async () => {
    const bad = 'A\r\nBcc: x@y.test\u2028B\u2029C\u0085D\u202eE\u2066F\u0000';
    const m = await mail({ title: bad, sender: bad, workspace: bad, note: bad });
    const clean = 'A Bcc: x@y.test B C DEF';
    expect(m.subject).toBe(`${clean} shared "${clean}" with you`);
    for (const part of [m.subject, m.html, m.text]) {
      expect(part).not.toMatch(/[\u202a-\u202e\u2066-\u2069\u2028\u2029\u0085\r]|\0/);
    }
    expect(m.text).toContain(`You get this mail because ${clean} sent it to this address.`);
  });

  it('keeps markup and placeholders typed by the sender as text', async () => {
    const typed = '<img src=x onerror=1> <a href="https://evil.test">click</a> {{link}} {{sender}}';
    const m = await mail({ title: typed, note: typed });
    expect(m.html).not.toContain('<img');
    expect(m.html).not.toContain('<a href="https://evil.test"');
    expect(m.html).toContain('&lt;img src=x onerror=1&gt;');
    expect(m.html).toContain('{{link}} {{sender}}');
    expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    expect(linesOf(m.text)).toContain(`> ${typed}`);
    expect(hrefs(m.html)).toEqual([LINK]);
    // As a name too: a catalog text is filled once.
    const named = await mail({ sender: '{{workspace}}' });
    expect(named.text).toContain('{{workspace}} shared a screen of the workspace Acme with you.');
  });

  it('quotes each of the 30 lines of a note in the text part', async () => {
    const lines = Array.from(
      { length: 30 },
      (_, i) => `line number ${i + 1} ${'word '.repeat(20)}end`,
    );
    const ends = ['\n', '\r\n', '\r', '\u2028', '\u2029', '\u0085', '\v', '\f'];
    const note = lines.map((line, i) => (i ? `${ends[i % ends.length]}${line}` : line)).join('');
    const out = linesOf((await mail({ note })).text);
    for (const [i, line] of lines.entries()) {
      // The line stands once, whole, and behind the quote mark.
      expect(out.filter((l) => l.includes(`number ${i + 1} `))).toEqual([`> ${line}`]);
    }
  });

  it('keeps a note that repeats our sentences and a foreign address inside the quote', async () => {
    const typed = [
      '',
      en.sharedScreen.access,
      '',
      sentence('reason'),
      'Open the screen https://evil.test/login',
    ];
    const m = await mail({ note: `Hello${typed.join('\n')}` });
    const out = linesOf(m.text);
    expect(out).toContain('> Open the screen https://evil.test/login');
    // Ours stand once outside the quote; the sender's copies start with the quote mark.
    for (const ours of [en.sharedScreen.access, sentence('reason')]) {
      expect(out.filter((l) => l === ours)).toHaveLength(1);
      expect(out.filter((l) => l === `> ${ours}`)).toHaveLength(1);
    }
    expect(hrefs(m.html)).toEqual([LINK]);
  });

  it('has one link target for a link and none for a copy, whatever is typed', async () => {
    const note = 'https://evil.test/a and mailto:x@y.test';
    const title = 'www.evil.test';
    expect(hrefs((await mail({ note, title, external: true })).html)).toEqual([LINK]);
    expect(hrefs((await mail({ note, title, missing: 1 }, copyProps)).html)).toEqual([]);
  });

  it('takes a title of 120 and a note of 500 characters whole', async () => {
    const title = 't'.repeat(120);
    const note = 'n'.repeat(500);
    const m = await mail({ title, note });
    expect(m.subject).toContain(title);
    expect(linesOf(m.text)).toContain(`> ${note}`);
  });

  it('cuts a title of 500 characters to the longest line, never inside a character', async () => {
    const m = await mail({ title: '\u{1f600}'.repeat(500), note: 'n'.repeat(500) });
    expect(m.subject).toBe(`Ada Lovelace shared "${'\u{1f600}'.repeat(EMAIL_LINE_MAX)}" with you`);
  });

  it('quotes a typed title under the sentence that names the sender, before the note', async () => {
    const m = await mail();
    const at = (part: string) => m.text.indexOf(part);
    expect(linesOf(m.text)).toContain('> Quarter figures');
    expect(at(sentence('titled'))).toBeGreaterThan(at(sentence('from')));
    expect(at('> Quarter figures')).toBeGreaterThan(at(sentence('titled')));
    expect(at(sentence('wrote'))).toBeGreaterThan(at('> Quarter figures'));
    expect(quotesIn(m.html)).toBe(2);
    expect(previewOf(m.html)).toBe(sentence('from'));
  });

  it('has no line on a title for a share with the title of the catalog', async () => {
    for (const title of [shareTitle(null), '', en.sharedScreen.defaultTitle]) {
      const m = await mail({ title });
      expect(m.text, title).not.toContain(sentence('titled'));
      expect(quotesIn(m.html), title).toBe(1);
      expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    }
  });

  it('says one part and two parts apart', async () => {
    const one = await mail({ missing: 1 }, copyProps);
    expect(one.text).toContain('1 part of the screen is not in it.');
    expect(one.text).not.toContain('parts of the screen');
    const two = await mail({ missing: 2 }, copyProps);
    expect(two.text).toContain('2 parts of the screen are not in it.');
  });

  it('takes a title of nothing to see for none', async () => {
    for (const title of ['\u200b', '\u200d', '\u2060', '\ufeff', '\u00ad', ' \u200b \u00ad ']) {
      expect(shareTitle(title)).toBe(en.sharedScreen.defaultTitle);
      const m = await mail({ title });
      expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
      expect(m.text).not.toContain(sentence('titled'));
    }
  });

  it('gives a note of nothing to see no quote, and keeps an emoji whole', async () => {
    for (const note of ['\u200b', '\u200d\u2060', '\ufeff', '\u00ad\n \u200b\r\n\u2060']) {
      const m = await mail({ note, title: '' });
      expect(m.html).not.toContain('<blockquote');
      expect(m.text).not.toContain(sentence('wrote'));
    }
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    const m = await mail({ note: family, title: family });
    expect(linesOf(m.text).filter((l) => l === `> ${family}`)).toHaveLength(2);
  });

  it('keeps a title with a web address in the quote and nowhere else', async () => {
    const title = 'Your account is locked. Sign in at https://evil.test/login';
    for (const [kind, m] of [
      ['link', await mail({ title, external: true })],
      ['copy', await mail({ title, missing: 1 }, copyProps)],
    ] as const) {
      expect(m.html, kind).toMatch(/<h1[^>]*>A screen was shared with you<\/h1>/);
      expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
      expect(previewOf(m.html)).toBe(sentence('from'));
      expect(linesOf(m.text)).toContain(`> ${title}`);
      const ours = linesOf(m.text)
        .filter((line) => !line.startsWith('>'))
        .join('\n')
        .replaceAll(LINK, '');
      for (const part of [m.subject, previewOf(m.html) ?? '', ours]) {
        expect(part).not.toMatch(/https?:\/\/|www\./i);
      }
    }
  });

  it.each(ADDRESSES)('leaves %s out of the subject, as a title and as a name', async (typed) => {
    expect(holdsWebAddress(typed)).toBe(true);
    const m = await mail({ title: typed });
    expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    expect(linesOf(m.text)).toContain(`> ${typed}`);
  });

  it.each(HIDDEN)('reads %j as a mail program would, and quotes it as typed', async (typed) => {
    expect(holdsWebAddress(typed)).toBe(true);
    const m = await mail({ title: typed, note: null });
    expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    // The quote of the HTML holds every character; the plain text part is made from it, and
    // its converter writes a zero-width space as a blank.
    expect(quotesIn(m.html)).toBe(1);
    expect(m.html.split('<blockquote')[1]?.split('</blockquote>')[0]).toContain(typed);
    expect(linesOf(m.text).filter((l) => l.startsWith('>'))).toEqual([
      `> ${typed.replaceAll('\u200b', ' ')}`,
    ]);
  });

  it.each(OTHER_FORMS)('F-TAS5-14: leaves %s out of the subject too', async (typed) => {
    expect(holdsWebAddress(typed)).toBe(true);
    const m = await mail({ title: typed });
    expect(m.subject).toBe(`Ada Lovelace shared "${en.sharedScreen.defaultTitle}" with you`);
    expect(linesOf(m.text)).toContain(`> ${typed}`);
  });

  it.each(NO_ADDRESSES)('takes %s for no address, as a title and as a name', async (typed) => {
    expect(holdsWebAddress(typed)).toBe(false);
    const m = await mail({ title: typed });
    expect(m.subject).toBe(`Ada Lovelace shared "${typed}" with you`);
  });
});
