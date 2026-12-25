// The check of a mail text (Q43.604), the forbidden words, the facts and the limits, against the
// fixed cases of text-cases and the engine's own `checkFacts`.
import { describe, expect, test, vi } from 'vitest';
import { checkFacts } from '../../../experiment-rules/src/index.ts';
import { EMAIL_LANGUAGES, emailText } from '../../src/emails/text.ts';
import {
  BUILT_IN_REF,
  builtInSum,
  builtInTexts,
  faultsOfTexts,
  forbiddenIn,
  marksOf,
  speaks,
  TEXT_GROUPS,
  TEXT_KIND,
  TEXT_LIMITS,
  type TextContent,
  textFacts,
  textGroup,
  textVersion,
} from '../../src/experiments/index.ts';
import { TEXT_CASES, WORD_CASES } from './text-cases/cases.ts';

const TRIAL = 'mail.trial_ending';
const HEADING = 'billingMail.trial_ending.heading';
const INTRO = 'billingMail.trial_ending.intro';
const trial = textGroup(TRIAL);
if (!trial) throw new Error('no trial group');

const heading = (text: string) => ({ group: TRIAL, texts: { [HEADING]: { en: text } } });
const good = textVersion(trial, { [HEADING]: { en: 'Your trial is nearly over' } });
const noLimits = { values: {} };
const ask = (act: string, facts: ReturnType<typeof textFacts>, values = {}) =>
  checkFacts(TEXT_LIMITS, { values }, act, facts, { waived: [] });
const codesOf = (content: unknown) => faultsOfTexts(content).map((fault) => fault.code);

describe('the groups', () => {
  test('two groups of six keys, each with its English built-in text', () => {
    expect(TEXT_KIND).toBe('text');
    expect(TEXT_GROUPS.map((group) => group.key)).toEqual([TRIAL, 'mail.payment_failed']);
    expect(textGroup('mail.closed')).toBeUndefined();
    expect(textGroup('constructor')).toBeUndefined();
    for (const group of TEXT_GROUPS) {
      expect(group.keys).toHaveLength(6);
      expect(Object.keys(builtInTexts(group))).toEqual(group.keys);
      expect(
        builtInTexts(group)[`billing${group.key.replace('mail.', 'Mail.')}.subject`],
      ).toContain('{{workspace}}');
    }
  });

  test('the built-in words have no fault themselves', () => {
    for (const group of TEXT_GROUPS) {
      const texts = Object.fromEntries(
        Object.entries(builtInTexts(group)).map(([key, en]) => [key, { en }]),
      );
      expect(faultsOfTexts({ group: group.key, texts })).toEqual([]);
    }
  });

  test('marks are sorted and repeats are kept', () => {
    expect(marksOf('{{workspace}} {{date}} {{workspace}} {{ x }} {y}')).toEqual([
      'date',
      'workspace',
      'workspace',
    ]);
  });
});

describe('the 72 texts', () => {
  test.each(TEXT_CASES)('$id: $say', (c) => {
    expect(faultsOfTexts(c.content)).toEqual(c.faults);
  });
});

// Ways round the rule that the cases do not name, and harmless sentences near them.
describe('further texts', () => {
  test.each([
    ['text_link', 'Choose a plan on xn--e1afmkfd.xn--p1ai today.'],
    ['text_link', 'Choose a plan on www.anything today.'],
    ['text_link', 'Choose a plan on slack://team today.'],
    ['text_link', '請到example.com領取方案，謝謝您的支持。'],
    ['text_link', 'Open {{workspace}}-shop.com to go on.'],
    ['text_link', 'Run JavaScript:void(0) to go on.'],
    ['text_link', 'Choose a plan on 10.0.0.1:80 today.'],
    ['text_link', 'Choose a plan on [fe80::1] today.'],
    ['text_address', 'Write to billing\uff20example.com today.'],
    ['text_address', 'Write to root@10.0.0.1 to go on.'],
    ['text_phone', 'Call 08.00.12.34.56 to go on.'],
    ['text_phone', 'Call 0800 - 123 - 4567 to go on.'],
    ['text_phone', 'Call 0800\u2013123\u20134567 to go on.'],
    ['text_phone', 'Call 0800_123_4567 to go on.'],
    ['text_phone', 'Call 99.99.2026 to go on.'],
    ['text_money', 'Go on for 49  CHF every month.'],
    ['text_money', '價格USD49，請選擇方案並付款。'],
    ['text_money', 'Go on for 49,- kr every month.'],
    ['text_money', 'Go on for $.50 a day, no more.'],
    ['text_characters', 'Your trial\ue000 ends soon.'],
    ['text_money', 'Go on for a 49-dollar plan today.'],
    ['text_money', 'Go on for US$ 49 every month.'],
    ['text_money', 'Go on for 49k EUR every year.'],
    ['text_money', 'Go on for Kr. 49 every month.'],
    ['text_money', 'Go on for \uff25\uff35\uff32 49 every month.'],
    ['text_percent', 'Save 20\ufe6a when you go on.'],
    ['text_characters', 'Your trial\u00a0ends soon\u2028now.'],
    ['text_characters', 'Your trial ends\u2800soon, choose.'],
    ['text_marks', 'Your trial of {{{workspace}}} ends.'],
    ['text_link', 'Choose a plan on example.co\u0332m today.'],
    ['text_phone', 'Call 08:00 12:34 56 to go on.'],
    ['text_phone', 'Call 0701 23:45 67 to go on.'],
    ['text_phone', 'Call 0800:123:4567 to go on.'],
    ['text_phone', 'Call 0800|123|4567 to go on.'],
    ['text_phone', 'Call 0800,123,4567 to go on.'],
    ['text_phone', 'Call [0800] [123] [4567] to go on.'],
    ['text_phone', 'Call 0\u20e38\u20e30\u20e30\u20e31\u20e32\u20e33\u20e3 to go on.'],
    ['text_phone', 'Call \u277d\u24ff\u24ff\u2776\u2777\u2778\u2779 to go on.'],
    ['text_money', 'Go on for 49 US dollars every month.'],
    ['text_money', 'Go on for 49 US$ every month.'],
    ['text_money', 'Go on for 49 Swedish kronor every month.'],
    ['text_money', 'We saved them 3 million euros last year.'],
    ['text_money', 'Go on for 49,\u2013 \u20ac every month.'],
    ['text_money', 'Go on for 49:\u2013 every month.'],
    ['text_money', 'Go on for 49 \u2013 \u20ac every month.'],
    ['text_money', 'Go on for 49 (EUR) every month.'],
    ['text_money', 'Price in EUR: 49 every month.'],
    ['text_money', 'Go on for $: 49 every month.'],
    ['text_money', 'Go on for 49/\u20ac every month.'],
    ['text_money', 'Go on for \u2779\u277e \u20ac every month.'],
    ['text_money', 'Go on for 4\u03329\u0332 \u20ac every month.'],
    ['text_characters', 'Your trial\u{1d159} ends soon.'],
    // The signs of the rial and the rupee, which NFKC turns into letters, beside other digits.
    ['text_money', 'فقط ۴۹ \ufdfc در ماه بپردازید.'],
    ['text_money', 'اختاروا خطة بسعر \ufdfc٤٩ فقط.'],
    ['text_money', 'केवल \u20a8 ४९ प्रति माह में जारी रखें।'],
    // linkify knows the endings of other scripts in small letters only.
    ['text_link', 'Выберите тариф на сайте ОПЛАТА.РФ сегодня.'],
    ['text_link', 'Επιλέξτε πρόγραμμα στο ΠΛΗΡΩΜΗ.ΕΛ σήμερα.'],
    ['text_link', 'Choose a plan on example.ՀԱՅ today.'],
    ['text_link', 'Choose a plan on example.ᲒᲔ today.'],
    ['text_link', 'Choose a plan on EXAMPLE.VERMÖGENSBERATER today.'],
    // Endings that are missing in its list.
    ['text_link', 'Choose a plan on example.hotel today.'],
    ['text_link', 'Choose a plan on example.onion today.'],
    ['text_link', '請到example.臺灣領取方案，謝謝您。 example.臺灣 example.澳门'],
    ...['پاكستان', 'السعوديه', 'السعودیة', 'السعودیۃ', 'سوريا', 'اليمن', 'ايران'].map(
      (ending): [string, string] => ['text_link', `Choose a plan on مثال.${ending} today.`],
    ),
    ['text_link', 'Open 1https://pay.internal/now to go on.'],
    ['text_link', 'Open 2026tel:112 to go on.'],
    ['text_link', 'Run 9javascript:alert(1) to go on.'],
    ['text_link', 'Open 1slack://team to go on.'],
    // A mark with a script of its own, here a Hebrew point, on digits.
    ['text_phone', `Call ${[...'08001234567'].join('\u05b0')} to go on.`],
    ['text_money', 'Go on for 4\u05b09\u05b0 € every month.'],
    ['text_phone', 'Call 0800 123,456 to go on, please.'],
    ['text_phone', 'Call 123,456 0800 to go on, please.'],
    ['text_phone', 'Call 0045 12.12.3456 to go on.'],
    ['text_phone', 'Call 20.12.3456 to go on, please.'],
    ['text_phone', 'Call 31/31/2026 to go on.'],
    ['text_phone', 'Call 12-30-2026 to go on.'],
    // A code point that Unicode has not given out.
    ['text_characters', 'Your trial\u0378ends soon.'],
    ['text_money', 'Go on for 49 usd every month.'],
    ['text_money', 'Go on for usd 49 every month.'],
    ['text_money', 'Go on for Usd 49 every month.'],
    ['text_money', 'Go on for 49 (eur) every month.'],
    ['text_money', 'تابعوا مقابل 49 دولار كل شهر.'],
    ['text_money', 'تابعوا مقابل ٤٩ دولارًا كل شهر.'],
    ['text_money', 'تابعوا مقابل 49 يورو كل شهر.'],
    ['text_money', 'تابعوا مقابل 49 ريال كل شهر.'],
    ['text_money', 'تابعوا مقابل 49 درهم كل شهر.'],
    ['text_money', 'تابعوا مقابل 49 جنيه كل شهر.'],
    ['text_money', 'السعر بالدولار 49 كل شهر.'],
  ])('%s: %s', (code, text) => {
    expect(codesOf({ group: TRIAL, texts: { [HEADING]: { en: text } } })).toContain(code);
  });

  const deadline = (en: string) => ({
    group: TRIAL,
    texts: { 'billingMail.trial_ending.deadline': { en } },
  });

  test.each([
    'It ends {{date}} 10.30 UTC.',
    'It ends on {{date}} (23:59 UTC). After that you can only read.',
    'It ends on {{date}} - 23:59 UTC.',
    'It ends on {{date}} / 23:59 UTC.',
    'It ends on {{date}} · 23:59 UTC.',
    'Ends {{date}} (٢٣:٥٩ UTC).',
  ])('a time after a date mark is no telephone number: %s', (text) => {
    expect(faultsOfTexts(deadline(text))).toEqual([]);
  });

  test.each([
    'Matatapos sa {{date}} ang inyong trial.',
    'Sa {{date}} mga 3 araw na lang ang natitira.',
  ])('a word of Filipino beside a date is no currency: %s', (text) => {
    expect(faultsOfTexts(deadline(text))).toEqual([]);
    const code = /ang|mga/.exec(text)?.[0].toUpperCase();
    expect(codesOf(deadline(`{{date}}: 49 ${code} to go on.`))).toEqual(['text_money']);
  });

  test.each([
    'Call {{date}} 08.00 12.34 56 to go on.',
    'Call 0800 {{date}} 10.30 to go on.',
    'Call 08.00 {{date}} to go on.',
    'Call {{date}}10:30 to go on.',
    'Call 123,456,{{date}} to go on.',
  ])('digits that a mark may complete stay a telephone number: %s', (text) => {
    expect(codesOf(deadline(text))).toEqual(['text_phone']);
  });

  test.each([
    'Support is open 10.30 - 16.45 on working days.',
    'It ends on 30.12.2026, at 16:00 at the latest.',
    'The 2 of us, and the top 100 teams, say thank you.',
    'ALL your work is kept. TRY it for one more day.',
    'Choose a plan. It takes 5 minutes, no more.',
    'Your data: kept safe. Note: nothing is lost.',
    'Step 1: choose a plan. Step 2: pay.',
    'Read the 3 steps before you go on, please.',
    'You can pay in euros. 3 steps are left.',
    'There are 5. Euros are welcome here.',
    'Come on 30.12.2026 10.30 and choose.',
    'Join us 10.30 - 16.45 (2 days only).',
    'Your trial ends soon. Note:: choose a plan.',
    'Come between 30.12.2026-31.12.2026 and choose.',
    'Come between 2026-12-01/2026-12-30 and choose.',
    'Come on 2026-12-30 08:00-12:00 and choose.',
    'Open 08:00\u201312:00 13:00\u201317:00 on working days.',
    'It ends on 2026-12-30 23:59:59 at the latest.',
    'Plans for 1,000,000-2,000,000 records are here.',
    'Used in 2024, 2025 and 2026 by many teams.',
    'Step 2: TRY it. Step 3 - ALL your work is kept.',
    'Tell the 3 American teams about the trial.',
    'Choose a plan by 12/30/2026 to keep working.',
    'Kies een plan voor 30-12-2026 om 23.59 uur.',
    'Choose a plan by 2026/12/30 to keep working.',
    'Choose a plan by 2026.12.30 to keep working.',
    'Bitte bis zum 30. 12. 2026 einen Tarif wählen.',
    'Plans for 10,000-20,000 records are here.',
    'In 2026 1,000,000 records are saved here.',
    'Used by 1,000,000.50 teams, on average.',
    'Try 2 times. The top 10 teams do. Tell all 3 admins.',
    'Take a pen 2 times. It is 3 cups, 1 cup or 1 mop.',
    'Metadata:x and Hotel:y are only words.',
    'The metadata is kept. Hotel guests too.',
  ])('allowed: %s', (text) => {
    expect(faultsOfTexts(heading(text))).toEqual([]);
  });
});

/** A content that holds `text` as the intro. */
const holding = (text: string) => ({ group: TRIAL, texts: { [INTRO]: { en: text } } });

describe('the staff’s forbidden words', () => {
  test('a sign that is written as small letters does not make the word before it longer', () => {
    const texts = ['Your free™ trial is nearly over.', 'A Guaranteed℠ start.'];
    expect(forbiddenIn(texts, ['FrEe', 'guaranteed ', 'freetm'])).toEqual(['FrEe', 'guaranteed ']);
  });

  test.each(WORD_CASES)('$id: $say', (c) => {
    expect(forbiddenIn([c.text], c.list)).toEqual(c.found);
    const { words } = textFacts(
      { ref: 'x', content: holding(c.text) },
      'use',
      { group: TRIAL },
      c.list,
    );
    for (const entry of c.found) {
      const facts = { faults: [], words: words as readonly string[] };
      expect(ask('use', facts, { text_words_never: [entry] }), entry).toMatchObject({
        ok: false,
        code: 'text_words_never',
      });
    }
  });

  test('the usual spellings of every run of words are facts, so a new list refuses at once', () => {
    const { words } = textFacts(good, 'use', {}, []);
    for (const entry of ['trial', 'nearly over', 'NEARLY OVER', 'Nearly over', 'Your trial']) {
      expect(words, entry).toContain(entry);
    }
    // Built-in texts of the other keys count too; a run never holds a mark or six words.
    expect(words).toContain('payment method');
    expect((words as string[]).some((run) => run.includes('{'))).toBe(false);
    expect(words).toContain('The trial of');
    expect(words).not.toContain('of ends');
    expect(words).not.toContain('To keep working without a break');
    expect(textFacts(good, 'send', {}, ['trial']).words).toEqual([]);
  });
});

describe('facts and limits', () => {
  test('a good version passes both acts', () => {
    for (const act of ['use', 'send']) {
      const facts = textFacts(good, act, { group: TRIAL }, []);
      expect(facts.faults).toEqual([]);
      expect(ask(act, facts, { text_words_never: [] })).toEqual({ ok: true });
    }
  });

  test('a staff list without a value lets the version in use through and no other', () => {
    const facts = textFacts(good, 'use', {}, []);
    expect(checkFacts(TEXT_LIMITS, noLimits, 'use', facts, 'skip')).toEqual({ ok: true });
    expect(checkFacts(TEXT_LIMITS, noLimits, 'use', facts, { waived: [] })).toMatchObject({
      kind: 'limit_missing',
      code: 'text_words_never',
    });
  });

  test('the values of the limits', () => {
    const fault = (code: string) => ({
      code,
      kind: 'never',
      act: 'use',
      fact: 'faults',
      op: 'none_of',
      value: { fixed: [code] },
    });
    const codes = [
      ...['text_shape', 'text_group', 'text_key', 'text_english', 'text_language', 'text_marks'],
      ...['text_length', 'text_link', 'text_address', 'text_phone', 'text_money', 'text_percent'],
      ...['text_characters', 'text_size', 'text_ref'],
    ];
    expect(TEXT_LIMITS).toEqual([
      ...codes.map(fault),
      { ...fault('text_send'), act: 'send', value: { fixed: codes } },
      { ...fault('text_words_never'), fact: 'words', value: { staff: true, type: 'list' } },
    ]);
  });

  test('nobody can change a limit for the whole process', () => {
    for (const limit of TEXT_LIMITS) {
      expect(Object.isFrozen(limit), limit.code).toBe(true);
      expect(Object.isFrozen(limit.value), limit.code).toBe(true);
      const { fixed = [] } = limit.value as { fixed?: string[] };
      expect(fixed.length === 0 || Object.isFrozen(fixed), limit.code).toBe(true);
    }
  });

  test('a content is as large with the check sum of the built-in words as without it', () => {
    const contentOf = (id: string) =>
      TEXT_CASES.find((c) => c.id === id)?.content as {
        group: string;
        texts: TextContent['texts'];
      };
    const [fits, over] = ['T24', 'T31'].map((id) => textVersion(trial, contentOf(id).texts));
    expect(Buffer.byteLength(JSON.stringify(contentOf('T24')))).toBe(16_384);
    expect(faultsOfTexts(fits?.content)).toEqual([]);
    for (const act of ['use', 'send']) {
      expect(textFacts(fits as typeof good, act, {}, []).faults).toEqual([]);
      expect(textFacts(over as typeof good, act, {}, []).faults).toEqual(['text_size']);
    }
    expect(codesOf({ ...contentOf('T03'), builtIn: 'a'.repeat(1_000_000) })).toEqual(['text_size']);
  });

  test('each act has limits, each code once and well formed', () => {
    const codes = TEXT_LIMITS.map((limit) => limit.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new Set(TEXT_LIMITS.map((limit) => limit.act))).toEqual(new Set(['use', 'send']));
    for (const code of codes) expect(code).toMatch(/^(?!engine\.)[^:]{1,76}$/);
  });

  test.each(TEXT_CASES.filter((c) => c.faults.length > 0))(
    '$id: the limit that refuses has a fault’s code',
    (c) => {
      const codes = [...new Set(c.faults.map((fault) => fault.code))].sort();
      const facts = textFacts({ ref: 'proposal:1', content: c.content }, 'use', {}, []);
      expect(facts.faults).toEqual(codes);
      const answer = ask('use', facts, { text_words_never: [] });
      expect(answer.ok).toBe(false);
      if (!answer.ok) expect(codes).toContain(answer.code);
      expect(
        ask('send', textFacts({ ref: 'x', content: c.content }, 'send', {}, [])),
      ).toMatchObject({ code: 'text_send' });
    },
  );

  test('a wrong ref is text_ref, a proposal’s stand-in only at send', () => {
    const wrong = { ref: '0'.repeat(64), content: good.content };
    expect(textFacts(wrong, 'use', {}, []).faults).toEqual(['text_ref']);
    expect(ask('use', textFacts(wrong, 'use', {}, []))).toMatchObject({ code: 'text_ref' });
    const proposal = { ref: 'proposal:7', content: good.content };
    expect(textFacts(proposal, 'use', {}, []).faults).toEqual([]);
    expect(textFacts(proposal, 'send', {}, []).faults).toEqual(['text_ref']);
  });

  test('builtIn: none is fine, another sum is fine, one that is no sum is text_ref', () => {
    const { builtIn: _, ...bare } = good.content;
    expect(textFacts({ ref: good.ref, content: bare }, 'send', {}, []).faults).toEqual([]);
    const other = { ...good.content, builtIn: 'a'.repeat(64) };
    expect(textFacts({ ref: good.ref, content: other }, 'send', {}, []).faults).toEqual([]);
    for (const builtIn of ['', 'abc', 'G'.repeat(64)]) {
      const content = { ...good.content, builtIn };
      expect(textFacts({ ref: good.ref, content }, 'use', {}, []).faults).toEqual(['text_ref']);
    }
  });

  test('a foreign group in the input is text_group', () => {
    const facts = textFacts(good, 'use', { group: 'mail.payment_failed' }, []);
    expect(facts.faults).toEqual(['text_group']);
    expect(ask('use', facts)).toMatchObject({ code: 'text_group' });
    for (const input of [null, {}, 'mail.payment_failed', 7]) {
      expect(textFacts(good, 'use', input, []).faults).toEqual([]);
    }
  });

  test('the built-in version', () => {
    const version = textVersion(trial, {});
    expect(version).toEqual({
      ref: BUILT_IN_REF,
      content: { group: TRIAL, texts: {}, builtIn: builtInSum(trial) },
    });
    expect(textFacts(version, 'use', {}, []).faults).toEqual([]);
    expect(textFacts({ ...version, ref: good.ref }, 'use', {}, []).faults).toEqual(['text_ref']);
  });

  test('the ref does not depend on the order of the keys', () => {
    const one = textVersion(trial, { [HEADING]: { en: 'a', sv: 'b' }, [INTRO]: { en: 'c' } });
    const two = textVersion(trial, { [INTRO]: { en: 'c' }, [HEADING]: { sv: 'b', en: 'a' } });
    expect(one.ref).toBe(two.ref);
    expect(one.ref).toMatch(/^[0-9a-f]{64}$/);
    expect(good.content.builtIn).toBe(builtInSum(trial));
  });
});

describe('the check sum of the built-in words', () => {
  test('changes with one changed word', async () => {
    const before = builtInSum(trial);
    expect(before).toMatch(/^[0-9a-f]{64}$/);
    vi.resetModules();
    vi.doMock('../../src/emails/locales/en.json', async (original) => {
      const { default: en } = await original<{ default: Record<string, unknown> }>();
      const changed = structuredClone(en) as {
        billingMail: { trial_ending: { heading: string } };
      };
      changed.billingMail.trial_ending.heading = 'Your trial ends shortly';
      return { default: changed };
    });
    try {
      const fresh = await import('../../src/experiments/kinds/text-rules.ts');
      const group = fresh.textGroup(TRIAL);
      expect(group && fresh.builtInSum(group)).not.toBe(before);
    } finally {
      vi.doUnmock('../../src/emails/locales/en.json');
      vi.resetModules();
    }
  });
});

describe('speaks', () => {
  const content = (texts: TextContent['texts']): TextContent => ({ group: TRIAL, texts });

  test('the built-in words speak the catalog’s languages and their regions', () => {
    expect(EMAIL_LANGUAGES).toEqual(['en']);
    expect(emailText(HEADING)).toBe('Your trial ends soon');
    expect(speaks(content({}), 'en')).toBe(true);
    expect(speaks(content({}), 'en-GB')).toBe(true);
    expect(speaks(content({}), 'sv')).toBe(false);
  });

  test('a changed key speaks the languages of its map', () => {
    const changed = content({ [HEADING]: { en: 'x', sv: 'y' } });
    expect(speaks(changed, 'en')).toBe(true);
    // The five other keys are built in, and English as the last resort does not count.
    expect(speaks(changed, 'sv')).toBe(false);
    const all = content(Object.fromEntries(trial.keys.map((key) => [key, { en: 'x', sv: 'y' }])));
    expect(speaks(all, 'sv')).toBe(true);
    expect(speaks(all, 'sv-SE')).toBe(true);
    expect(speaks(all, 'de')).toBe(false);
    expect(speaks(content({ [HEADING]: { 'en-GB': 'x' } }), 'en')).toBe(false);
  });

  test('an unreadable content speaks nothing', () => {
    expect(speaks(null as unknown as TextContent, 'en')).toBe(false);
    expect(speaks({ group: 'mail.closed', texts: {} }, 'en')).toBe(false);
  });
});

describe('hostile contents', () => {
  const thrower = () => {
    throw new Error('no');
  };
  const trap = new Proxy({}, { getPrototypeOf: thrower, ownKeys: thrower, get: thrower });
  const getter = Object.defineProperty({}, 'group', { enumerable: true, get: thrower });
  const big = 'x'.repeat(1_000_000);
  const slow = [
    'a.',
    'a@',
    'a-',
    '1 ',
    '1.',
    '. ',
    'http://',
    '((',
    '{{',
    '{{a}}.',
    'a@a.',
    '10:30 - ',
    '1-',
    '$',
    'USD ',
    'www.',
    'a::',
    '\ufdfa',
    ' ',
    'a\u0301',
    // The slowest of the further reading of TAB6S03a.
    '\u0660 ',
    '1:1 ',
    '+1',
  ];
  const hostile: [string, unknown][] = [
    ['a getter that throws', getter],
    ['a proxy that throws', trap],
    ['texts that throw', { group: TRIAL, texts: trap }],
    ['__proto__', JSON.parse('{"__proto__":{"group":"x"},"group":"mail.trial_ending"}')],
    ['one text of 1 MB', heading(big)],
    ['a group of 1 MB', { group: big, texts: {} }],
    [
      '100,000 keys',
      {
        group: TRIAL,
        texts: Object.fromEntries(Array.from({ length: 100_000 }, (_, i) => [`k${i}`, {}])),
      },
    ],
    ...slow.flatMap((unit): [string, unknown][] => {
      return [[`600 of ${JSON.stringify(unit)}`, heading(unit.repeat(600).slice(0, 600))]];
    }),
    // The longest text a content can hold: an expression that grows with the square shows here.
    ...['a.', 'a@', '((', '. ', '$ '].map((unit): [string, unknown] => [
      `15,900 of ${JSON.stringify(unit)}`,
      heading(unit.repeat(7_950)),
    ]),
  ];

  test('what is not a readable content is refused', () => {
    for (const content of [getter, trap, { group: TRIAL, texts: trap }, heading(big)]) {
      expect(faultsOfTexts(content)).toHaveLength(1);
    }
  });

  test.each(hostile)('%s', (_name, content) => {
    for (const run of [
      () => faultsOfTexts(content),
      () => textFacts({ ref: 'x', content }, 'use', { group: TRIAL }, ['free']),
      () => speaks(content as TextContent, 'en'),
    ]) {
      const started = performance.now();
      expect(run).not.toThrow();
      expect(performance.now() - started).toBeLessThan(200);
    }
  });

  test('a version or input that cannot be read is text_shape', () => {
    const unreadable = Object.defineProperty({}, 'ref', { get: thrower });
    expect(textFacts(unreadable as never, 'use', {}, [])).toEqual({
      faults: ['text_shape'],
      words: [],
    });
    const input = Object.defineProperty({}, 'group', { get: thrower });
    expect(textFacts(good, 'use', input, []).faults).toEqual(['text_shape']);
  });
});
