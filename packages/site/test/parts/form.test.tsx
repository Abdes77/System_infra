// @vitest-environment node
import { describe, expect, it } from 'vitest';
import ar from '../../locales/ar.json' with { type: 'json' };
import en from '../../locales/en.json' with { type: 'json' };
import sv from '../../locales/sv.json' with { type: 'json' };
import { EXAMPLE_SITES } from '../../src/examples/index.ts';
import { DATA_SAMPLES } from '../../src/examples/samples.ts';
import {
  FORM_ANSWER,
  FORM_EITHER,
  FORM_ERROR_CODES,
  FORM_FIELDS,
  FORM_HIDDEN,
  FORM_LIMITS,
  FORM_REQUIRED,
  type FormAnswer,
  type FormContent,
  formFieldsOf,
  renderPage,
  type SiteBase,
  type SiteDoc,
  type SiteLegal,
} from '../../src/index.ts';
import { form } from '../../src/parts/form/index.tsx';
import {
  all,
  byClass,
  type Element,
  hrefs,
  ORIGIN,
  one,
  read,
  testBase,
  words,
} from '../render/read.ts';
import { CONTENT, formPage, QUESTIONS } from '../support/form-page.ts';
import { longest } from '../support/part-page.ts';
import { FULL_LEGAL } from './page-with.ts';

const CATALOGS = { en, sv, ar };
type Language = keyof typeof CATALOGS;
const LANGUAGES = Object.keys(CATALOGS) as Language[];

const content: FormContent = {
  title: { en: 'Write to us', sv: 'Skriv till oss', ar: 'اكتبوا إلينا' },
  intro: { en: 'Two sentences will do.', sv: 'Två meningar räcker.', ar: 'تكفي جملتان.' },
  message: true,
  questions: [],
  button: { en: 'Send it', sv: 'Skicka det', ar: 'أرسلوها' },
  thanks: { en: 'It is here.', sv: 'Det är framme.', ar: 'وصلت.' },
};
const answer = {
  state: 'confirm',
  values: {
    name: 'Maja',
    email: 'maja@a.example.com',
    phone: '031 390 06 12',
    message: 'One\nTwo',
  },
  errors: [],
  ticket: 'the-ticket',
  place: { versionId: 'version-7', pageKey: 'other', sectionId: 'elsewhere' },
  from: `${ORIGIN}/contact?utm_source=a&b="c"`,
} satisfies FormAnswer;

/** The fields of `content`, which asks no question of its own. */
const PLAIN = ['name', 'email', 'phone', 'message'] as const;

interface Given {
  content?: unknown;
  language?: Language;
  /** The value of `form.answer`. */
  answer?: unknown;
  mode?: unknown;
  current?: unknown;
  legal?: SiteLegal;
  base?: Partial<SiteBase>;
  privacy?: boolean;
}
function page(given: Given = {}): { html: string; section: Element; dir: string | undefined } {
  const [example] = EXAMPLE_SITES;
  if (example === undefined) throw new Error('no example');
  const title = { en: 'A page', sv: 'En sida', ar: 'صفحة' };
  const at = (key: string, path: string, sections: SiteDoc['pages'][0]['sections']) => ({
    ...{ key, path, title, description: title, noindex: false, sections },
  });
  const legal = { id: 'l1', part: 'legal', variant: 'full', facts: [], content: {} };
  const doc: SiteDoc = {
    ...example.doc,
    languages: LANGUAGES,
    legal: given.legal ?? FULL_LEGAL,
    nav: [],
    footer: [],
    pages: [
      at('home', '/', [
        { id: 's1', part: 'form', variant: 'simple', content: given.content ?? content, facts: [] },
      ]),
      at('about', '/about', [
        {
          ...legal,
          content: { title: null, extra: null },
          variant: given.privacy === false ? 'imprint' : 'full',
        },
      ]),
    ],
  };
  const data: Record<string, unknown> = {};
  if ('answer' in given) data[FORM_ANSWER] = given.answer;
  if ('mode' in given) data['site.mode'] = given.mode;
  if ('current' in given) data['profile.current'] = given.current;
  const html = renderPage({
    doc,
    pageKey: 'home',
    language: given.language ?? 'en',
    data: { s1: data },
    base: testBase(given.base),
  });
  const root = read(html);
  const [section] = byClass('part-form', one('main', root));
  if (section === undefined) throw new Error('the section is not in the page');
  return { html, section, dir: one('html', root).attribs.dir };
}

const fieldsIn = (root: Element): Element[] =>
  [...all('input', root), ...all('textarea', root)].filter((e) => e.attribs.type !== 'hidden');
/** The field of a person with this name. */
function field(root: Element, name: string): Element {
  const found = fieldsIn(root).filter((e) => e.attribs.name === name);
  if (found.length !== 1) throw new Error(`${found.length} fields ${name}`);
  return found[0] as Element;
}
const hidden = (root: Element): Record<string, string | undefined> =>
  Object.fromEntries(
    all('input', root)
      .filter((e) => e.attribs.type === 'hidden')
      .map((e) => [e.attribs.name, e.attribs.value]),
  );
const names = (root: Element) => fieldsIn(root).map((e) => e.attribs.name);
const byId = (root: Element, id: string | undefined): Element | undefined =>
  all('*', root).find((e) => e.attribs.id === id);
const typedIn = (e: Element) =>
  e.name === 'textarea' ? words(e).replace(/^\n/, '') : e.attribs.value;

describe('the ordinary form', () => {
  it.each(['open', 'presentation'])('is drawn in the mode %s, and sends to us', (mode) => {
    const { section } = page({ mode });
    const { attribs } = one('form', section);
    expect(attribs).toEqual({ method: 'post', action: '/_s/form' });
    // `name`, then one of the two, then the message; the trap is none of them.
    expect(names(section)).toEqual(['_more', 'name', 'email', 'phone', 'message']);
    expect(hidden(section)).toEqual({ _version: 'v1', _page: 'home', _section: 's1' });
    expect(words(one('button', section))).toBe('Send it');
    expect(one('button', section).attribs.type).toBe('submit');
    expect(words(one('h2', section))).toBe('Write to us');
    const notices = byClass('notice', section).filter((e) => e.attribs.hidden === undefined);
    expect(notices).toEqual([]);
  });

  it('is the same where no server says a mode', () => {
    expect(page().html).toBe(page({ mode: 'open' }).html);
  });

  it('says what a browser may fill in, and what must be', () => {
    const { section } = page();
    const said = PLAIN.map((name) => {
      const { type, autocomplete, required } = field(section, name).attribs;
      return [name, type, autocomplete, required !== undefined];
    });
    expect(said).toEqual([
      ['name', 'text', 'name', true],
      ['email', 'email', 'email', false],
      ['phone', 'tel', 'tel', false],
      // Not `off`: a browser that goes back to the form would show it without the message.
      ['message', undefined, undefined, false],
    ]);
    expect(FORM_REQUIRED).toEqual(['name']);
    const [either] = all('fieldset', section);
    expect(names(either as Element)).toEqual(FORM_EITHER);
    expect(words(one('legend', either as Element))).toBe(en['form.either']);
  });

  it('has no field for a message without one', () => {
    const without = { ...content, message: false };
    expect(names(page({ content: without }).section)).toEqual(['_more', 'name', 'email', 'phone']);
    expect(formFieldsOf(without)).toEqual(['name', 'email', 'phone']);
    expect(formFieldsOf(content)).toEqual(PLAIN);
    const eight = Array.from({ length: 8 }, () => QUESTIONS[0] as (typeof QUESTIONS)[number]);
    expect(formFieldsOf({ message: true, questions: eight })).toEqual(FORM_FIELDS);
    // Nor does an answer bring it back.
    const errors = [{ field: 'message', code: 'too_long' }];
    const { section } = page({ content: without, answer: { ...answer, state: 'errors', errors } });
    expect(all('textarea', section)).toEqual([]);
    expect(words(section)).not.toContain('One');
    expect(byClass('wrong', section)).toEqual([]);
  });

  it.each(LANGUAGES)('binds every label to its field, in %s', (language) => {
    const { section, dir } = page({ language });
    expect(dir).toBe(language === 'ar' ? 'rtl' : 'ltr');
    const labels = all('label', section);
    const fields = fieldsIn(section);
    expect(labels.map((e) => e.attribs.for)).toEqual(fields.map((e) => e.attribs.id));
    expect(new Set(fields.map((e) => e.attribs.id)).size).toBe(fields.length);
    const catalog = CATALOGS[language];
    expect(labels.map(words)).toEqual([
      catalog['form.trap'],
      catalog['form.name'],
      catalog['contact.email'],
      catalog['contact.phone'],
      catalog['form.optional'].replace('{label}', catalog['form.message']),
    ]);
  });

  it('from right to left keeps the order of an e-mail address and a number', () => {
    const { section } = page({ language: 'ar' });
    const dirs = PLAIN.map((name) => field(section, name).attribs.dir);
    expect(dirs).toEqual([undefined, 'ltr', 'ltr', undefined]);
  });

  it('hides the trap from people and from screen readers', () => {
    const { section } = page();
    const trap = field(section, FORM_HIDDEN.trap);
    expect(trap.attribs).toMatchObject({ autocomplete: 'off', tabindex: '-1' });
    expect(trap.attribs.value).toBeUndefined();
    expect(trap.attribs.required).toBeUndefined();
    expect((trap.parent as Element).attribs.class).toBe('more');
    expect(byClass('more', section)).toHaveLength(1);
    expect(form.css).toContain('.part-form .more{display:none}');
    expect(form.css?.match(/\.more\b/g)).toHaveLength(1);
  });

  it('leads to the privacy text, and asks for no tick', () => {
    const { section } = page();
    const [link] = byClass('privacy', section);
    expect([link?.attribs.href, words(link)]).toEqual([`${ORIGIN}/en/about`, 'Privacy']);
    expect(all('input', section).map((e) => e.attribs.type)).not.toContain('checkbox');
    expect(hrefs(page({ privacy: false }).section)).toEqual([]);
  });

  it('has words of ours on a button without any, and nothing for an intro without', () => {
    const { section } = page({ content: { ...content, button: {}, intro: null } });
    expect(words(one('button', section))).toBe('Send');
    expect(byClass('lead', section)).toEqual([]);
  });

  it('holds the longest texts whole', () => {
    const [title, intro, button] = [longest(120), longest(300), longest(60)];
    const { section } = page({ content: { ...content, title, intro, button } });
    expect(words(one('h2', section))).toBe(title.en);
    expect(words(byClass('lead', section)[0])).toBe(intro.en);
    expect(words(one('button', section))).toBe(button.en);
  });

  it('holds the thanks, unseen by people and by screen readers', () => {
    for (const language of LANGUAGES) {
      for (const base of [{}, { preview: true }]) {
        const { section } = page({ language, base });
        const [thanks, ...more] = byClass('thanks', section);
        expect(more).toEqual([]);
        expect(words(thanks)).toBe(content.thanks?.[language]);
        // Nothing but the script that is to come takes the attribute away.
        expect(thanks?.attribs.hidden).toBe('');
        // Outside the form, which it is to stand in place of.
        expect(all('form', section).flatMap((e) => byClass('thanks', e))).toEqual([]);
      }
    }
    const without = page({ content: { ...content, thanks: null } }).section;
    expect(words(byClass('thanks', without)[0])).toBe(en['form.sent']);
    // A `display` of ours would win over the attribute and show it.
    const rules = form.css?.match(/[^{}]+\{[^{}]*\}/g) ?? [];
    const ofIt = rules.filter((rule) => /\.(?:notice|thanks)\s*(?:,|\{)/.test(rule));
    expect(ofIt).toHaveLength(1);
    expect(ofIt.join()).not.toMatch(/display|visibility/);
  });

  it('leaves the thanks out of every page that answers, and of a site that takes nothing', () => {
    for (const given of [
      { mode: 'pages' },
      { answer },
      { answer: { ...answer, state: 'errors' } },
      { answer: { state: 'too_many' } },
    ]) {
      expect(byClass('thanks', page(given).section)).toEqual([]);
    }
  });

  it('refuses what is none of its members', () => {
    expect(form.schema.safeParse(content).success).toBe(true);
    for (const wrong of [
      { ...content, more: 1 },
      { ...content, message: 'yes' },
    ]) {
      expect(form.schema.safeParse(wrong).success).toBe(false);
    }
  });
});

describe('a ticket', () => {
  it('is never in a page that no sending asked for', () => {
    for (const given of [{}, { mode: 'open' }, { mode: 'pages' }, { base: { preview: true } }]) {
      for (const language of LANGUAGES) {
        const { html } = page({ ...given, language });
        expect(html).not.toContain(FORM_HIDDEN.ticket);
        expect(html).not.toContain(`name="${FORM_HIDDEN.from}"`);
      }
    }
  });
});

describe('a site that takes nothing', () => {
  it.each(LANGUAGES)('says so in %s and names the other ways', (language) => {
    const { section } = page({ mode: 'pages', language });
    for (const name of ['form', 'input', 'textarea', 'button', 'label']) {
      expect(all(name, section)).toEqual([]);
    }
    const catalog = CATALOGS[language];
    expect(words(byClass('notice', section)[0])).toBe(catalog['form.closed']);
    expect(words(one('h2', section))).toBe(content.title[language]);
    expect(words(byClass('lead', section)[0])).toBe(content.intro?.[language]);
    expect(all('dt', section).map(words)).toEqual([
      catalog['contact.phone'],
      catalog['contact.email'],
    ]);
    expect(hrefs(section)).toEqual(['tel:+46313900612', 'mailto:hello@timber.example.com']);
  });

  it('is meant by every mode that is none of the two', () => {
    const closed = page({ mode: 'pages' }).html;
    for (const mode of ['', 'OPEN', 'shut', null, 7, {}, ['open']]) {
      expect(page({ mode }).html).toBe(closed);
    }
  });

  it('names newer ways in place of those of the site, and never one the site leaves out', () => {
    const current = { phone: '+46 31 390 06 45', email: 'new@timber.example.com' };
    const links = (given: Given) => hrefs(page({ mode: 'pages', ...given }).section);
    expect(links({ current })).toEqual(['tel:+46313900645', 'mailto:new@timber.example.com']);
    const noPhone = { ...FULL_LEGAL, phone: null };
    expect(links({ current, legal: noPhone })).toEqual(['mailto:new@timber.example.com']);
    expect(links({ current: { phone: '<b>' } })[0]).toBe('tel:+46313900612');
    const nothing = { ...noPhone, email: '' };
    expect(all('dl', page({ mode: 'pages', legal: nothing }).section)).toEqual([]);
  });

  it('draws no form for an answer either, but the way back', () => {
    for (const sample of DATA_SAMPLES[FORM_ANSWER] ?? []) {
      const { section } = page({ mode: 'pages', answer: sample });
      expect(all('form', section)).toEqual([]);
      expect(words(section)).toContain(en['form.closed']);
      expect(words(section)).not.toContain('Maja');
      expect(byClass('back', section)[0]?.attribs.href).toBe(`${ORIGIN}/en/home`);
    }
  });
});

describe('a preview', () => {
  it.each(LANGUAGES)('shows the form, and nothing of it can be used, in %s', (language) => {
    const { section } = page({ language, base: { preview: true } });
    const open = page({ language }).section;
    expect(one('form', section).attribs).toEqual({ method: 'post' });
    const [around] = all('fieldset', section);
    expect(around?.attribs).toMatchObject({ disabled: '' });
    expect(names(around as Element)).toEqual(names(open));
    expect(all('button', around as Element)).toHaveLength(1);
    expect(words(byClass('notice', section)[0])).toBe(CATALOGS[language]['form.preview']);
    expect(all('fieldset', open).map((e) => e.attribs.disabled)).toEqual([undefined]);
  });

  it('is what a page without a version is, too', () => {
    const { section } = page({ base: { version: null } });
    expect(one('form', section).attribs.action).toBeUndefined();
    expect(all('fieldset', section)[0]?.attribs.disabled).toBe('');
    expect(Object.keys(hidden(section))).toEqual(['_page', '_section']);
  });
});

describe('the answer `confirm`', () => {
  it.each(LANGUAGES)('shows what was typed once more, with the ticket, in %s', (language) => {
    const { section } = page({ language, answer });
    expect(words(byClass('notice', section)[0])).toBe(CATALOGS[language]['form.confirm']);
    for (const name of PLAIN) {
      expect(typedIn(field(section, name))).toBe(answer.values[name]);
      expect(field(section, name).attribs).not.toHaveProperty('aria-invalid');
    }
    expect(hidden(section)).toEqual({
      _version: 'version-7',
      _page: 'other',
      _section: 'elsewhere',
      _ticket: 'the-ticket',
      from: answer.from,
    });
    expect(one('form', section).attribs.action).toBe('/_s/form');
    expect(typedIn(field(section, '_more'))).toBeUndefined();
  });

  it('with nothing but its state is the form with the place of its page', () => {
    for (const bare of [
      { state: 'confirm' },
      { state: 'confirm', ticket: null, place: null, from: null },
    ]) {
      const { section } = page({ answer: bare });
      expect(hidden(section)).toEqual({ _version: 'v1', _page: 'home', _section: 's1' });
      expect(words(byClass('notice', section)[0])).toBe(en['form.confirm']);
    }
  });

  it('shows no name it does not know', () => {
    const values = { ...answer.values, admin: 'zq7', _more: 'zq7', __proto__: { x: 'zq7' } };
    const { html } = page({ answer: { ...answer, values, more: 'zq7' } });
    expect(html).not.toContain('zq7');
  });
});

describe('the answer `errors`', () => {
  const wrong = {
    ...answer,
    state: 'errors',
    errors: [
      { field: 'message', code: 'too_long' },
      { field: 'email', code: 'bad_email' },
      { field: 'email', code: 'too_long' },
    ],
  } satisfies FormAnswer;

  it.each(LANGUAGES)(
    'has each beside its field, and above the way to the first, in %s',
    (language) => {
      const catalog = CATALOGS[language];
      const { section } = page({ language, answer: wrong });
      const email = field(section, 'email');
      expect(email.attribs['aria-invalid']).toBe('true');
      const said = byId(section, email.attribs['aria-describedby']);
      expect(words(said)).toBe(catalog['form.error.email']);
      // It stands right behind its field.
      expect(said?.parent).toBe(email.parent);
      const message = field(section, 'message');
      expect(words(byId(section, message.attribs['aria-describedby']))).toBe(
        catalog['form.error.tooLong'].replace('{max}', '5000'),
      );
      for (const name of ['name', 'phone']) {
        expect(field(section, name).attribs).not.toHaveProperty('aria-invalid');
        expect(field(section, name).attribs).not.toHaveProperty('aria-describedby');
      }

      const [summary] = byClass('notice', section);
      expect(words(one('p', summary as Element))).toBe(catalog['form.errors']);
      expect(hrefs(summary as Element)).toEqual([`#${email.attribs.id}`, `#${message.attribs.id}`]);
      expect(words(all('a', summary as Element)[0])).toBe(
        `${catalog['contact.email']}: ${catalog['form.error.email']}`,
      );
      // The ticket was not used up, so it goes with the corrected words.
      expect(hidden(section)).toMatchObject({ _ticket: 'the-ticket', from: answer.from });
      expect(typedIn(email)).toBe(answer.values.email);
    },
  );

  it('has words of its own for every code, in every language', () => {
    for (const language of LANGUAGES) {
      const said = FORM_ERROR_CODES.map((code) => {
        const errors = [{ field: 'name', code }];
        const { section } = page({ language, answer: { ...wrong, errors } });
        return words(byClass('wrong', section)[0]);
      });
      expect(new Set(said).size).toBe(FORM_ERROR_CODES.length);
      for (const text of said) expect(text).not.toMatch(/^$|[{}]/);
    }
    // Every field has its longest value: those of all forms here, a question by its kind.
    expect(Object.keys(FORM_LIMITS)).toEqual(FORM_FIELDS.filter((name) => !/^q/.test(name)));
  });

  it('without an error the form knows is the page that asks once more', () => {
    for (const errors of [[], undefined]) {
      expect(page({ answer: { ...wrong, errors } }).html).toBe(page({ answer }).html);
    }
  });
});

describe.each([
  ['too_many', 'form.tooMany'],
  ['no_answer', 'form.reload'],
] as const)('the answer `%s`', (state, sentence) => {
  it.each(LANGUAGES)('says so, leaves the form to the page before, in %s', (language) => {
    const { section } = page({ language, answer: { ...answer, state } });
    expect(words(byClass('notice', section)[0])).toBe(CATALOGS[language][sentence]);
    expect(all('form', section)).toEqual([]);
    expect(hrefs(section)).toEqual(['tel:+46313900612', 'mailto:hello@timber.example.com']);
    // A second form, empty, would look as if the words were lost.
    expect(words(section)).not.toContain('Maja');
  });
});

describe('the answer `sent`', () => {
  it.each(LANGUAGES)('thanks in the words of the company, in %s', (language) => {
    const { section } = page({ language, answer: { ...answer, state: 'sent' } });
    const [status] = byClass('notice', section);
    expect(status?.attribs).toMatchObject({ role: 'status' });
    expect(status?.attribs).not.toHaveProperty('hidden');
    expect(words(status)).toBe(content.thanks?.[language]);
    expect(all('form', section)).toEqual([]);
    expect(hrefs(section)).toEqual([`${ORIGIN}/${language}/home`]);
    expect(words(section)).toBe(`${words(status)}${CATALOGS[language]['form.back']}`);
  });

  it('thanks in ours when it has none', () => {
    for (const thanks of [null, {}, { en: ' ' }]) {
      const { section } = page({ content: { ...content, thanks }, answer: { state: 'sent' } });
      expect(words(byClass('notice', section)[0])).toBe(en['form.sent']);
    }
  });
});

describe('hostile values', () => {
  const nul = String.fromCharCode(0);
  const rtl = String.fromCharCode(0x202e);
  const mark = String.fromCharCode(0x200f);
  const HOSTILE: [string, string, string?][] = [
    ['markup', '<img src=x onerror=zq7><script>zq7</script>'],
    ['the end of a field', '</textarea></form><form action="https://b.example.com/">'],
    ['quotes', `" autofocus onfocus="zq7" x='y' \``],
    ['a mark from right to left', `a${mark}b`],
    ['an override of the direction', `a${rtl}b`, 'ab'],
    ['U+0000', `a${nul}b`, 'ab'],
    ['a half of a pair', `a${String.fromCharCode(0xd800)}b`, 'ab'],
    ['10,000 characters', 'x<"'.repeat(3_334)],
    ['lines at the start', '\n\na'],
    ['a placeholder', '{label} {max} $&'],
    ['entities', '&lt;b&gt; &amp;quot;'],
  ];
  const shape = (html: string) =>
    all('*', read(html)).map((e) => [e.name, ...Object.keys(e.attribs)].join(' '));
  const spoilt = (value: string, state: string) => ({
    state,
    values: { name: value, email: value, phone: value, message: value },
    errors: FORM_FIELDS.map((name) => ({ field: name, code: 'bad_text' })),
    ticket: value,
    place: { versionId: value, pageKey: value, sectionId: value },
    from: value,
  });

  it.each(HOSTILE)('%s stays a value', (_what, value, shown = value) => {
    for (const language of LANGUAGES) {
      for (const state of ['confirm', 'errors']) {
        const { html, section } = page({ language, answer: spoilt(value, state) });
        for (const name of PLAIN) expect(typedIn(field(section, name))).toBe(shown);
        expect(new Set(Object.values(hidden(section)))).toEqual(new Set([shown]));
        // Elements and attributes are those of harmless words.
        expect(shape(html)).toEqual(shape(page({ language, answer: spoilt('a', state) }).html));
        expect(one('form', section).attribs.action).toBe('/_s/form');
      }
      for (const state of ['too_many', 'no_answer', 'sent']) {
        const given = { language, answer: spoilt(value, state) };
        expect(page(given).html).toBe(page({ language, answer: { state } }).html);
      }
    }
  });

  it('a value that is no answer is the ordinary form, and no exception', () => {
    const ordinary = page().html;
    for (const broken of [
      ...[undefined, null, 7, '', 'confirm', [], {}, [answer], { state: 'other' }],
      ...[
        { ...answer, state: undefined },
        { ...answer, values: 'a' },
        { ...answer, values: null },
      ],
      ...[
        { ...answer, values: { name: 7 } },
        { ...answer, values: { message: ['a'] } },
      ],
      ...[
        { ...answer, errors: {} },
        { ...answer, errors: [null] },
      ],
      ...[{ ...answer, errors: [{ field: 'name', code: 'zq7' }] }],
      ...[{ ...answer, errors: [{ field: 'constructor', code: 'required' }] }],
      ...[
        { ...answer, ticket: 7 },
        { ...answer, place: {} },
        { ...answer, place: 'home' },
      ],
      ...[{ ...answer, from: {} }],
    ]) {
      expect(page({ answer: broken }).html).toBe(ordinary);
    }
  });

  it('no page has a `style`, a handler or a script of its own', () => {
    const answers = [undefined, ...(DATA_SAMPLES[FORM_ANSWER] ?? [])];
    expect(answers).toHaveLength(6);
    for (const mode of ['open', 'pages']) {
      for (const preview of [false, true]) {
        for (const sample of answers) {
          const { section } = page({ mode, answer: sample, base: { preview } });
          for (const { name, attribs } of all('*', section)) {
            expect(['style', 'script']).not.toContain(name);
            for (const attribute of Object.keys(attribs)) {
              expect(attribute).not.toMatch(/^(?:style|on.*|formaction)$/);
            }
          }
        }
      }
    }
  });
});

it('two forms on one page share no id', () => {
  const [example] = EXAMPLE_SITES;
  const sections = ['a', 'a-name', 'a-name-error'].map((id) => ({
    ...{ id, part: 'form', variant: 'simple', content, facts: [] },
  }));
  const errors = FORM_FIELDS.map((name) => ({ field: name, code: 'required' }));
  const doc = { ...example?.doc, languages: ['en'] } as SiteDoc;
  const [first] = doc.pages;
  const html = renderPage({
    doc: { ...doc, pages: [{ ...(first as SiteDoc['pages'][0]), key: 'home', sections }] },
    pageKey: 'home',
    language: 'en',
    data: Object.fromEntries(
      sections.map(({ id }) => [id, { [FORM_ANSWER]: { ...answer, state: 'errors', errors } }]),
    ),
    base: testBase(),
  });
  const ids = all('*', read(html)).flatMap((e) => e.attribs.id ?? []);
  expect(ids.length).toBeGreaterThan(20);
  expect(new Set(ids).size).toBe(ids.length);
});

describe('a company’s own questions', () => {
  const ordinary = (language: Language, variant = 'simple') => {
    const root = read(formPage(language, { variant }));
    const [section] = byClass('part-form', one('main', root));
    return section as Element;
  };
  const labelled = (section: Element, name: string) => {
    const control = [
      ...all('input', section),
      ...all('textarea', section),
      ...all('select', section),
    ].find((e) => e.attribs.name === name) as Element;
    const label = all('label', section).find((e) => e.attribs.for === control.attribs.id);
    return { control, label: words(label as Element) };
  };

  it.each(LANGUAGES)('are q1 to q8 in the order of the document, by kind, in %s', (language) => {
    const section = ordinary(language);
    const optional = (label: string) =>
      CATALOGS[language]['form.optional'].replace('{label}', label);
    const kinds = ['input text', 'textarea ', 'select ', 'select ', 'input date'];
    QUESTIONS.forEach((question, at) => {
      const { control, label } = labelled(section, `q${at + 1}`);
      expect(`${control.name} ${control.attribs.type ?? ''}`).toBe(kinds[at]);
      const asked = question.label[language] ?? '';
      expect(label).toBe(question.required ? asked : optional(asked));
      expect('required' in control.attribs).toBe(question.required);
    });
    const [choice, yesNo] = all('select', section);
    const offered = (select: Element) =>
      all('option', select).map((e) => [e.attribs.value, words(e)]);
    const catalog = CATALOGS[language];
    const roof = QUESTIONS[2]?.options?.map((option) => option[language]) ?? [];
    expect(offered(choice as Element)).toEqual([
      ['', catalog['form.choose']],
      ...roof.map((words, at) => [String(at + 1), words]),
    ]);
    expect(offered(yesNo as Element)).toEqual([
      ['', catalog['form.choose']],
      ['yes', catalog['form.yes']],
      ['no', catalog['form.no']],
    ]);
  });

  it('is written from right to left in Arabic, a day from left to right', () => {
    const root = read(formPage('ar'));
    expect(one('html', root).attribs.dir).toBe('rtl');
    expect(all('input', root).find((e) => e.attribs.type === 'date')?.attribs.dir).toBe('ltr');
  });

  it.each(['simple', 'card'])('stand in the look %s', (variant) => {
    const section = ordinary('en', variant);
    expect(section.attribs.class).toContain(`v-${variant}`);
    expect(all('select', section)).toHaveLength(2);
  });

  it.each(LANGUAGES)('have each error with its words beside them, in %s', (language) => {
    const errors = [
      { field: 'q1', code: 'required' },
      { field: 'q2', code: 'too_long' },
      { field: 'q3', code: 'bad_choice' },
      { field: 'q4', code: 'bad_choice' },
      { field: 'q5', code: 'bad_date' },
    ] as const;
    const values = { q1: '', q3: 'Gone', q5: '2027-13-40' };
    const answered = { state: 'errors' as const, errors, values, ticket: 't' };
    const root = read(formPage(language, { answer: answered }));
    const catalog = CATALOGS[language];
    const said = [
      catalog['form.error.required'],
      catalog['form.error.tooLong'].replace('{max}', '600'),
      catalog['form.error.choice'],
      catalog['form.error.choice'],
      catalog['form.error.date'],
    ];
    errors.forEach(({ field }, at) => {
      const { control } = labelled(root as unknown as Element, field);
      expect(control.attribs['aria-invalid']).toBe('true');
      const beside = byId(root as unknown as Element, control.attribs['aria-describedby']);
      expect(words(beside as Element)).toBe(said[at]);
      expect(beside?.parent).toBe(control.parent);
    });
    // A choice that is gone is not chosen for the person.
    const chosen = all('option', root).filter((e) => 'selected' in e.attribs);
    expect(chosen.map((e) => e.attribs.value)).toEqual(['']);
  });

  it('keeps what was chosen on the page that asks once more', () => {
    const values = { q3: '2', q4: 'no', q2: 'One\nTwo' };
    const root = read(formPage('en', { answer: { state: 'confirm', values, ticket: 't' } }));
    const chosen = all('option', root).filter((e) => 'selected' in e.attribs);
    expect(chosen.map((e) => e.attribs.value)).toEqual(['2', 'no']);
    expect(words(all('textarea', root)[0] as Element)).toContain('One');
  });

  const question = { kind: 'text', label: { en: 'Which?' }, required: false, options: null };
  const two = [{ en: 'A' }, { en: 'B' }];
  const refused = (questions: unknown[]) => {
    const read = form.schema.safeParse({ ...CONTENT, questions });
    return read.success ? [] : read.error.issues.map((issue) => issue.message);
  };

  it('are at most eight, with 2 to 12 options for a choice and only there', () => {
    expect(refused(Array.from({ length: 8 }, () => question))).toEqual([]);
    expect(refused(Array.from({ length: 9 }, () => question))).not.toEqual([]);
    const choice = { ...question, kind: 'choice' };
    expect(refused([{ ...choice, options: two }])).toEqual([]);
    for (const options of [null, [], [two[0]], Array.from({ length: 13 }, () => two[0])]) {
      expect(refused([{ ...choice, options }])).not.toEqual([]);
    }
    for (const kind of ['text', 'longText', 'yesNo', 'date']) {
      expect(refused([{ ...question, kind, options: two }])).toEqual(['bad_value']);
    }
    for (const kind of ['password', 'file', 'card', 'number']) {
      expect(refused([{ ...question, kind }])).not.toEqual([]);
    }
  });

  it.each([
    'Your password',
    'PASS-WORD',
    'What is your PIN?',
    'Card number',
    'Credit card',
    'CVC',
    'Social Security number',
    'Your national insurance number',
    'Passport number',
    'Upload a photo',
    'Attach your drawing',
    'Lösenordet till nätverket',
    'Ditt personnummer',
    'Kortnumret',
    'Kreditkortsuppgifter',
    'Bifoga en bild',
    'Ladda upp ritningen',
    'كلمة المرور',
    'ما كَلِمَةُ السِّرّ؟',
    'رقم البطاقة',
    'رقم الهوية الوطنية',
    'أرفق صورة',
    'Card numbers',
    'Bankkortsnummer',
    'Betalkortsnummer',
    'Kontokortsnummer',
    'رقم بطاقتك',
    'أرقام البطاقة',
    'رقم هويتك',
    'رقم الهويه',
    'رقــم البِطَاقَة',
    'الباسورد',
    'الرمز السري',
    'كلمه مرورك',
    'pass\u00adword',
    'ｐａｓｓｗｏｒｄ',
    'Your secret word',
    'Your login code',
    'Log-in code',
    'The one-time code we sent you',
    'The number on your card',
    'The digits on your bank card',
    'Log in with password, write it here',
    'Ert kort nummer',
    'Numret på ditt kort',
    'Ditt hemliga ord är? Skriv ett hemligt ord',
    'Engångskoden i ditt sms',
    'Logga in med lösenord, skriv det här',
    'كلمة سرية',
    'رمز التحقق',
    'كود تسجيل الدخول',
    'الرقم الموجود على بطاقتك',
  ])('refuses a question, and an option, that asks: %s', (words) => {
    for (const language of LANGUAGES) {
      expect(refused([{ ...question, label: { [language]: words } }])).toEqual([
        'form_question_forbidden',
      ]);
      const options = [two[0], { [language]: words }];
      expect(refused([{ ...question, kind: 'choice', options }])).toEqual([
        'form_question_forbidden',
      ]);
    }
  });

  it.each([
    'Which street is it?',
    'How many guests?',
    'Your spinning wheel',
    'A shipping address',
    'Do you have a passage to the garden?',
    'Vilken dag passar?',
    'Har ni ett körkort?',
    'كم عدد الضيوف؟',
    'هل توجد مرافق قريبة؟',
    'Do you need an entrance without a passcode?',
    'Do you want a lock with a PIN?',
    'Shall we install a password manager?',
    'Gift card number',
    'Loyalty card number',
    'Medlemskortnummer',
    'رقم بطاقة الهدية',
    'What is the door code of the entrance?',
    'Vilken portkod har huset?',
    'ما رمز باب المبنى؟',
    'The number on your gift card',
    'Numret på ditt presentkort',
    'Do you want a number on the card?',
    'Do you want a lock with a PIN? Write how many.',
    'Kort beskrivning, nummer på huset',
    'How many cards do you need, and what is your number?',
  ])('takes an ordinary one: %s', (words) => {
    expect(refused([{ ...question, label: { en: words } }])).toEqual([]);
  });

  it('draws no form at all for a document with such a question', () => {
    const questions = [{ ...question, label: { en: 'Password' } }] as FormContent['questions'];
    const root = read(formPage('en', { content: { ...CONTENT, questions } }));
    expect(all('form', root)).toEqual([]);
  });
});

describe('the privacy text', () => {
  const privacy = (language: Language, withForm: boolean) => {
    const [example] = EXAMPLE_SITES;
    if (example === undefined) throw new Error('no example');
    const doc = structuredClone(example.doc);
    doc.languages = [language];
    doc.legal = FULL_LEGAL;
    for (const one of doc.pages) {
      one.sections = one.sections.filter(({ part }) => withForm || part !== 'form');
    }
    const key = doc.pages.find((p) => p.sections.some((s) => s.variant === 'privacy'))?.key;
    const html = renderPage({
      doc,
      pageKey: key as string,
      language,
      data: {},
      base: testBase(),
    });
    return words(one('main', read(html)));
  };

  it.each(LANGUAGES)('speaks of the form when the site has one, in %s', (language) => {
    const catalog = CATALOGS[language];
    const keys = ['legal.form.stored', 'legal.form.use', 'legal.form.keep'] as const;
    for (const key of keys) {
      expect(privacy(language, true)).toContain(catalog[key]);
      expect(privacy(language, false)).not.toContain(catalog[key]);
    }
    const erase = catalog['legal.form.erase'].replace('{email}', FULL_LEGAL.email);
    expect(privacy(language, true)).toContain(erase);
  });
});

describe('the page that asks once more', () => {
  it('says what to do, which is true also of words that were sent before', () => {
    expect(LANGUAGES.map((language) => CATALOGS[language]['form.confirm'])).toEqual([
      'Check what you wrote and press the button to send it.',
      'Kontrollera det du skrev och tryck på knappen för att skicka det.',
      'راجعوا ما كتبتم ثم اضغطوا على الزر لإرساله.',
    ]);
  });
});
