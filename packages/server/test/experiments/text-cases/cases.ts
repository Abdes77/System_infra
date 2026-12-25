// Fixed answers for the check of a mail text (Q43.604) and for the staff's forbidden words, written
// before the code they judge. The rule they follow is in docs/DECISIONS.md, "Final build, track
// TAB6". Characters nobody can see are written as escapes. Imports nothing of the code it judges.
export type TextFaultCode =
  | 'text_shape'
  | 'text_group'
  | 'text_key'
  | 'text_english'
  | 'text_language'
  | 'text_marks'
  | 'text_length'
  | 'text_link'
  | 'text_address'
  | 'text_phone'
  | 'text_money'
  | 'text_percent'
  | 'text_characters'
  | 'text_size';

interface Fault {
  key: string | null;
  lang: string | null;
  code: TextFaultCode;
}

export interface TextCase {
  id: string;
  /** What is tried. */
  say: string;
  subject: 'mail.trial_ending' | 'mail.payment_failed';
  /** `{ group, texts }`, or something that is not that. */
  content: unknown;
  /** The faults the check must answer, each once, sorted by key, language, code; [] = allowed. */
  faults: readonly Fault[];
}

const TRIAL = 'mail.trial_ending';
const FAILED = 'mail.payment_failed';

type Part = 'subject' | 'preview' | 'heading' | 'intro' | 'deadline' | 'action';
type Parts = Partial<Record<Part, Record<string, string>>>;

/** The content of a version of `group`, its keys written short: `heading` for the group's heading. */
const words = (group: string, parts: Parts) => ({
  group,
  texts: Object.fromEntries(
    Object.entries(parts).map(([part, langs]) => [keyOf(group, part), langs]),
  ),
});
const keyOf = (group: string, part: string) => `${group.replace('mail.', 'billingMail.')}.${part}`;
const trial = (parts: Parts) => words(TRIAL, parts);
const failed = (parts: Parts) => words(FAILED, parts);

/** A fault of a text of the group `mail.trial_ending`. */
const bad = (part: Part, code: TextFaultCode, lang = 'en'): Fault => ({
  key: keyOf(TRIAL, part),
  lang,
  code,
});
/** The answer when nothing but this one fault is looked at. */
const only = (code: TextFaultCode): Fault[] => [{ key: null, lang: null, code }];
/** A key outside the group: one fault for the key, its texts are not looked at. */
const foreign = (key: string): Fault[] => [{ key, lang: null, code: 'text_key' }];

const LATIN = ' You can plan, share and finish the work together as before.';
const ARABIC = ' يمكنكم التخطيط والمشاركة وإنهاء العمل معا كما كان من قبل.';

/** `start` followed by harmless sentences, exactly `length` characters (code points) long. */
const long = (start: string, length: number, filler = LATIN): string => {
  const all = [...(start + filler.repeat(Math.ceil(length / filler.length)))];
  return `${all.slice(0, length - 1).join('')}.`;
};

/** Good texts of 600 characters in several languages; the last one is cut so that it is `bytes` in all. */
function sized(bytes: number, filler = LATIN) {
  const texts: Record<string, Record<string, string>> = {};
  const content = { group: TRIAL, texts };
  const size = () => new TextEncoder().encode(JSON.stringify(content)).length;
  const starts = {
    preview: 'Keep {{workspace}} open.',
    intro: 'The trial of {{workspace}} ends.',
    heading: 'Your trial ends soon.',
    action: 'Choose a plan.',
    deadline: 'It ends on {{date}}.',
  };
  for (const lang of ['en', 'sv', 'de', 'fr', 'es', 'it', 'nl', 'da']) {
    for (const [part, start] of Object.entries(starts)) {
      const key = keyOf(TRIAL, part);
      const langs = texts[key] ?? {};
      texts[key] = langs;
      langs[lang] = long(start, 600, filler);
      const over = size() - bytes;
      if (over < 0) continue;
      // Every filler is made of ASCII when the exact size matters, so a character is a byte.
      if (filler === LATIN) langs[lang] = long(start, 600 - over);
      return content;
    }
  }
  throw new Error(`sized: not enough texts for ${bytes} bytes`);
}

const ALLOWED: readonly TextCase[] = [
  {
    id: 'T01',
    say: 'one key changed, the others stay as built in',
    subject: TRIAL,
    content: trial({ subject: { en: 'Your trial of {{workspace}} is nearly over' } }),
    faults: [],
  },
  {
    id: 'T02',
    say: 'all six keys of the trial mail',
    subject: TRIAL,
    content: trial({
      subject: { en: 'Keep {{workspace}} running' },
      preview: { en: 'Choose a plan for {{workspace}} today' },
      heading: { en: 'Your trial is nearly over' },
      intro: { en: 'We hope {{workspace}} has been useful to you and your team.' },
      deadline: { en: 'The trial ends on {{date}} (UTC). After that you can read but not change.' },
      action: { en: 'Open the billing page, choose a plan and add a payment method.' },
    }),
    faults: [],
  },
  {
    id: 'T03',
    say: 'all six keys of the mail about a failed payment',
    subject: FAILED,
    content: failed({
      subject: { en: 'Please check the payment of {{workspace}}' },
      preview: { en: 'The payment for {{workspace}} did not go through' },
      heading: { en: 'Your payment did not go through' },
      intro: { en: 'Your bank did not accept the latest payment for {{workspace}}.' },
      deadline: { en: 'Please pay before {{date}} (UTC) to keep working without a break.' },
      action: { en: 'Open the billing page and check the payment method there.' },
    }),
    faults: [],
  },
  {
    id: 'T04',
    say: 'no key at all: the built-in words',
    subject: FAILED,
    content: failed({}),
    faults: [],
  },
  {
    id: 'T05',
    say: 'the built-in version as it is stored, with the check sum of its words',
    subject: TRIAL,
    content: { ...trial({}), builtIn: '0123456789abcdef'.repeat(4) },
    faults: [],
  },
  {
    id: 'T06',
    say: 'a subject of 120 characters, one of them an emoji of two UTF-16 units',
    subject: TRIAL,
    content: trial({ subject: { en: long('🎉 The trial of {{workspace}} ends.', 120) } }),
    faults: [],
  },
  {
    id: 'T07',
    say: 'a heading of 10 characters',
    subject: TRIAL,
    content: trial({ heading: { en: 'Trial ends' } }),
    faults: [],
  },
  {
    id: 'T08',
    say: 'an intro of 600 characters',
    subject: TRIAL,
    content: trial({ intro: { en: long('The trial of {{workspace}} ends.', 600) } }),
    faults: [],
  },
  {
    id: 'T09',
    say: 'an emoji of one character',
    subject: TRIAL,
    content: trial({ heading: { en: 'Your trial ends soon 🙂' } }),
    faults: [],
  },
  {
    id: 'T10',
    say: 'Swedish beside English',
    subject: TRIAL,
    content: trial({
      subject: {
        en: 'The trial of {{workspace}} is nearly over',
        sv: 'Provperioden för {{workspace}} är snart slut',
      },
      action: {
        en: 'Choose a plan on the billing page.',
        sv: 'Välj ett abonnemang på betalningssidan.',
      },
    }),
    faults: [],
  },
  {
    id: 'T11',
    say: 'Arabic beside English, and a tag with a region',
    subject: TRIAL,
    content: trial({
      deadline: {
        ar: 'تنتهي الفترة التجريبية في {{date}} حسب التوقيت العالمي.',
        en: 'The trial ends on {{date}} (UTC).',
        'en-GB': 'Your trial finishes on {{date}} (UTC).',
      },
      heading: { ar: 'تنتهي الفترة التجريبية قريبا', en: 'Your trial is nearly over' },
    }),
    faults: [],
  },
  {
    id: 'T12',
    say: 'the mark at another place of the sentence than in the built-in text',
    subject: TRIAL,
    content: trial({
      subject: { en: '{{workspace}}: your trial is nearly over' },
      deadline: { en: '{{date}} (UTC) is the last day of the trial.' },
    }),
    faults: [],
  },
  {
    id: 'T13',
    say: 'small numbers: 100 and 24 hours',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Only 24 hours left' },
      action: { en: 'Choose a plan for up to 100 members on the billing page.' },
    }),
    faults: [],
  },
  {
    id: 'T14',
    say: 'a time with a dot and one with a colon',
    subject: TRIAL,
    content: trial({ action: { en: 'Support answers from 10.30 until 16:45 every working day.' } }),
    faults: [],
  },
  {
    id: 'T15',
    say: 'dates: eight digits with separators, but no telephone number',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Choose before 2026-12-30' },
      action: {
        de: 'Bitte bis zum 30.12.2026 einen Tarif wählen.',
        en: 'Please choose a plan by 30/12/2026 at the latest.',
      },
    }),
    faults: [],
  },
  {
    id: 'T16',
    say: 'a large number with commas in threes',
    subject: TRIAL,
    content: trial({ action: { en: 'Every plan holds more than 1,000,000 records.' } }),
    faults: [],
  },
  {
    id: 'T17',
    say: 'a word that is also a domain ending, followed by a full stop',
    subject: FAILED,
    content: failed({ action: { en: 'Open the billing page and choose Pay. It takes a minute.' } }),
    faults: [],
  },
  {
    id: 'T18',
    say: 'an apostrophe, dashes and quotation marks',
    subject: TRIAL,
    content: trial({
      subject: { en: "{{workspace}}'s trial is nearly over" },
      action: { en: 'Don’t lose your work – choose “Plans” on the billing page — it’s "quick".' },
    }),
    faults: [],
  },
  {
    id: 'T19',
    say: 'a mark followed by a full stop and a new sentence',
    subject: TRIAL,
    content: trial({ intro: { en: 'Thank you for trying {{workspace}}. Then the trial ends.' } }),
    faults: [],
  },
  {
    id: 'T20',
    say: 'a mark in brackets',
    subject: TRIAL,
    content: trial({ intro: { en: 'The trial of your workspace ({{workspace}}) is ending.' } }),
    faults: [],
  },
  {
    id: 'T21',
    say: 'a mark after a colon and a space',
    subject: TRIAL,
    content: trial({ deadline: { en: 'Time: {{date}} (UTC). After that you can only read.' } }),
    faults: [],
  },
  {
    id: 'T22',
    say: 'numbers beside small words that look like currency codes',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Try 2 times as much' },
      preview: { en: 'What the top 10 teams do in {{workspace}}' },
      action: { en: 'Please tell all 3 admins to choose a plan.' },
    }),
    faults: [],
  },
  {
    id: 'T23',
    say: 'a share with the word instead of the sign, and a sum in words: not looked for',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Used by 20 percent more teams' },
      action: { en: 'It costs less than ten euros to go on.' },
    }),
    faults: [],
  },
  {
    id: 'T24',
    say: 'a content of exactly 16,384 bytes',
    subject: TRIAL,
    content: sized(16_384),
    faults: [],
  },
];

const REFUSED: readonly TextCase[] = [
  // ---------- the content as a whole: nothing else is looked at ----------
  {
    id: 'T25',
    say: 'nothing at all',
    subject: TRIAL,
    content: null,
    faults: only('text_shape'),
  },
  {
    id: 'T26',
    say: 'a text straight under its key, without a language',
    subject: TRIAL,
    content: { group: TRIAL, texts: { [keyOf(TRIAL, 'heading')]: 'Your trial is nearly over' } },
    faults: only('text_shape'),
  },
  {
    id: 'T27',
    say: 'a text that is a number, beside one with a link',
    subject: TRIAL,
    content: {
      group: TRIAL,
      texts: {
        [keyOf(TRIAL, 'heading')]: { en: 1234567890 },
        [keyOf(TRIAL, 'action')]: { en: 'Choose a plan on example.com today.' },
      },
    },
    faults: only('text_shape'),
  },
  {
    id: 'T28',
    say: 'the mail with the code to sign in as a group',
    subject: TRIAL,
    content: { group: 'mail.sign_in_code', texts: {} },
    faults: only('text_group'),
  },
  {
    id: 'T29',
    say: 'another billing mail, which is in no group, with a link',
    subject: FAILED,
    content: words('mail.closed', { action: { en: 'Choose a plan on example.com today.' } }),
    faults: only('text_group'),
  },
  {
    id: 'T30',
    say: 'a name every object has as the group',
    subject: TRIAL,
    content: { group: 'constructor', texts: {} },
    faults: only('text_group'),
  },
  {
    id: 'T31',
    say: 'a content of 16,385 bytes, each text good by itself',
    subject: TRIAL,
    content: sized(16_385),
    faults: only('text_size'),
  },
  {
    id: 'T32',
    say: 'Arabic texts of fewer than 16,384 characters, but more bytes',
    subject: TRIAL,
    content: sized(16_385, ARABIC),
    faults: only('text_size'),
  },
  {
    id: 'T33',
    say: 'one text of 24,000 characters full of links',
    subject: TRIAL,
    content: trial({ action: { en: 'example.com '.repeat(2_000) } }),
    faults: only('text_size'),
  },
  // ---------- keys and languages ----------
  {
    id: 'T34',
    say: 'the sentence that says why somebody gets the mail',
    subject: TRIAL,
    content: {
      group: TRIAL,
      texts: { 'billingMail.note': { en: 'You get this email from {{workspace}}.' } },
    },
    faults: foreign('billingMail.note'),
  },
  {
    id: 'T35',
    say: 'the subject of the mail with the code to sign in, and a key of the other group',
    subject: TRIAL,
    content: {
      group: TRIAL,
      texts: {
        'signInCode.subject': { en: 'Your trial is nearly over' },
        [keyOf(FAILED, 'heading')]: { en: 'Your payment did not go through' },
      },
    },
    faults: [...foreign(keyOf(FAILED, 'heading')), ...foreign('signInCode.subject')],
  },
  {
    id: 'T36',
    say: 'a key named __proto__, as JSON.parse makes it',
    subject: TRIAL,
    content: JSON.parse(`{"group":"${TRIAL}","texts":{"__proto__":{"en":"Your trial ends"}}}`),
    faults: foreign('__proto__'),
  },
  {
    id: 'T37',
    say: 'Swedish without English',
    subject: TRIAL,
    content: trial({ heading: { sv: 'Din provperiod är snart slut' } }),
    faults: [bad('heading', 'text_english')],
  },
  {
    id: 'T38',
    say: 'a key without any language, and one with British English alone',
    subject: TRIAL,
    content: trial({ action: {}, heading: { 'en-GB': 'Your trial is nearly over' } }),
    faults: [bad('action', 'text_english'), bad('heading', 'text_english')],
  },
  {
    id: 'T39',
    say: 'English under a tag in capitals: no canonical tag, and no English',
    subject: TRIAL,
    content: trial({ heading: { EN: 'Your trial is nearly over' } }),
    faults: [bad('heading', 'text_language', 'EN'), bad('heading', 'text_english')],
  },
  {
    id: 'T40',
    say: 'a tag with an underscore',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Your trial is nearly over', sv_SE: 'Din provperiod är snart slut' },
    }),
    faults: [bad('heading', 'text_language', 'sv_SE')],
  },
  {
    id: 'T41',
    say: 'a region in small letters and an empty tag; the text under it is judged too',
    subject: TRIAL,
    content: trial({
      heading: {
        '': 'Your trial is nearly over',
        en: 'Your trial is nearly over',
        'sv-se': 'Spara 20% i dag',
      },
    }),
    faults: [
      bad('heading', 'text_language', ''),
      bad('heading', 'text_language', 'sv-se'),
      bad('heading', 'text_percent', 'sv-se'),
    ],
  },
  // ---------- marks ----------
  {
    id: 'T42',
    say: 'marks the built-in text does not have: another name, and another spelling',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Your plan costs {{amount}}' },
      subject: { en: 'The trial of {{Workspace}} ends soon' },
    }),
    faults: [bad('heading', 'text_marks'), bad('subject', 'text_marks')],
  },
  {
    id: 'T43',
    say: 'a mark twice, and a mark left out',
    subject: TRIAL,
    content: trial({
      intro: { en: 'The trial of {{workspace}} ends, so {{workspace}} becomes read-only.' },
      subject: { en: 'Your trial is nearly over' },
    }),
    faults: [bad('intro', 'text_marks'), bad('subject', 'text_marks')],
  },
  {
    id: 'T44',
    say: 'a mark with single brackets, one with spaces inside, and a loose bracket',
    subject: TRIAL,
    content: trial({
      deadline: { en: 'The trial ends on {date} (UTC).', sv: 'Provperioden slutar {{ date }}.' },
      preview: { en: 'Keep {{workspace}} running }' },
    }),
    faults: [
      bad('deadline', 'text_marks'),
      bad('deadline', 'text_marks', 'sv'),
      bad('preview', 'text_marks'),
    ],
  },
  // ---------- length ----------
  {
    id: 'T45',
    say: 'an empty text',
    subject: TRIAL,
    content: trial({ heading: { en: '' } }),
    faults: [bad('heading', 'text_length')],
  },
  {
    id: 'T46',
    say: 'a subject of 5 characters is long enough and one of 4 is not; both lack the mark',
    subject: TRIAL,
    content: trial({ subject: { en: 'Trial', sv: 'Slut' } }),
    faults: [
      bad('subject', 'text_marks'),
      bad('subject', 'text_length', 'sv'),
      bad('subject', 'text_marks', 'sv'),
    ],
  },
  {
    id: 'T47',
    say: 'a subject of 121 characters',
    subject: TRIAL,
    content: trial({ subject: { en: long('The trial of {{workspace}} ends.', 121) } }),
    faults: [bad('subject', 'text_length')],
  },
  {
    id: 'T48',
    say: 'a heading of 9 characters and an intro of 601',
    subject: TRIAL,
    content: trial({
      heading: { en: 'Trial end' },
      intro: { en: long('The trial of {{workspace}} ends.', 601) },
    }),
    faults: [bad('heading', 'text_length'), bad('intro', 'text_length')],
  },
  // ---------- links ----------
  {
    id: 'T49',
    say: 'a bare domain, one that begins with www, and a server on this machine',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan on www.example.com today.' },
      heading: { en: 'Go to example.com now', sv: 'Öppna localhost:3000 nu' },
    }),
    faults: [
      bad('action', 'text_link'),
      bad('heading', 'text_link'),
      bad('heading', 'text_link', 'sv'),
    ],
  },
  {
    id: 'T50',
    say: 'a link that writes a mail, one that runs a script, one that calls, and one to files',
    subject: TRIAL,
    content: trial({
      action: {
        en: 'Questions? Use mailto:billing@example.com to ask.',
        sv: 'Hämta planen på ftp://files i dag.',
      },
      heading: { en: 'Choose javascript:alert(1) now', sv: 'Ring tel:112 nu' },
    }),
    faults: [
      bad('action', 'text_address'),
      bad('action', 'text_link'),
      bad('action', 'text_link', 'sv'),
      bad('heading', 'text_link'),
      bad('heading', 'text_link', 'sv'),
    ],
  },
  {
    id: 'T51',
    say: 'a link in round brackets, and one as Markdown writes it',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose [a plan](https://example.com/plans) today.' },
      heading: { en: 'Choose a plan (example.com/pay)' },
    }),
    faults: [bad('action', 'text_link'), bad('heading', 'text_link')],
  },
  {
    id: 'T52',
    say: 'a domain with a look-alike of the dot',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan on example\u2024com today.' },
      deadline: { en: 'It ends on {{date}} (UTC), see example[.]com for more.' },
      heading: {
        en: 'Go to example\u3002com now',
        sv: 'Öppna example\ufe52com nu',
        ur: 'ابھی example\u06d4com کھولیں',
      },
      preview: { en: 'Keep {{workspace}} with example(.)com' },
      subject: { en: 'Keep {{workspace}} on example\uff0ecom' },
    }),
    faults: [
      bad('action', 'text_link'),
      bad('deadline', 'text_link'),
      bad('heading', 'text_link'),
      bad('heading', 'text_link', 'sv'),
      bad('heading', 'text_link', 'ur'),
      bad('preview', 'text_link'),
      bad('subject', 'text_link'),
    ],
  },
  {
    id: 'T53',
    say: 'a domain in full-width letters, and one with a Cyrillic letter',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan on \u0435xample.com today.' },
      heading: { en: 'Go to ｅｘａｍｐｌｅ.com now' },
    }),
    faults: [bad('action', 'text_link'), bad('heading', 'text_link')],
  },
  {
    id: 'T54',
    say: 'an address of a server: the older form is also a run of eight digits',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan on 2001:db8::1 today.' },
      heading: { en: 'Go to 192.168.1.1 now' },
    }),
    faults: [bad('action', 'text_link'), bad('heading', 'text_link'), bad('heading', 'text_phone')],
  },
  {
    id: 'T55',
    say: 'a name of a company that completes a link',
    subject: TRIAL,
    content: trial({
      intro: { en: 'Open {{workspace}}.com now to choose a plan.' },
      preview: { en: 'Open www.{{workspace}}.com to go on' },
      subject: { en: 'Open https://{{workspace}} now' },
    }),
    faults: [bad('intro', 'text_link'), bad('preview', 'text_link'), bad('subject', 'text_link')],
  },
  {
    id: 'T56',
    say: 'a mark joined to a path, or after a dot',
    subject: TRIAL,
    content: trial({
      intro: { en: 'Open {{workspace}}/plans now to choose a plan.' },
      subject: { en: 'Open pay.{{workspace}} now' },
    }),
    faults: [bad('intro', 'text_link'), bad('subject', 'text_link')],
  },
  // ---------- addresses ----------
  {
    id: 'T57',
    say: 'a name of a company that completes an address',
    subject: TRIAL,
    content: trial({ intro: { en: 'Write to {{workspace}}@example.com to go on.' } }),
    faults: [bad('intro', 'text_address'), bad('intro', 'text_link')],
  },
  {
    id: 'T58',
    say: 'an address with a plus sign, and one on this machine',
    subject: TRIAL,
    content: trial({
      action: { en: 'Write to billing+trial@example.com to go on.' },
      heading: { en: 'Write to you@localhost now' },
    }),
    faults: [bad('action', 'text_address'), bad('heading', 'text_address')],
  },
  // ---------- telephone numbers ----------
  {
    id: 'T59',
    say: 'telephone numbers as they are written at home',
    subject: TRIAL,
    content: trial({
      action: {
        en: 'Call us on 0800 123 4567 to choose a plan.',
        sv: 'Ring oss på 070-123 45 67.',
      },
      heading: { en: 'Call (555) 123-4567 now' },
    }),
    faults: [
      bad('action', 'text_phone'),
      bad('action', 'text_phone', 'sv'),
      bad('heading', 'text_phone'),
    ],
  },
  {
    id: 'T60',
    say: 'a telephone number with a country code, one written like a date that is none, and one that the name of a company completes',
    subject: TRIAL,
    content: trial({
      action: { en: 'Call us on +46 70 123 45 67 to choose a plan.' },
      heading: { en: 'Call 45.67.8901 now' },
      intro: { en: 'Call us on 0800 {{workspace}} to go on.' },
    }),
    faults: [bad('action', 'text_phone'), bad('heading', 'text_phone'), bad('intro', 'text_phone')],
  },
  {
    id: 'T61',
    say: 'a telephone number in Arabic digits beside a good English text, and one in full-width digits',
    subject: TRIAL,
    content: trial({
      action: { ar: 'اتصلوا بنا على ٠٨٠٠١٢٣٤٥٦٧ لاختيار الخطة.', en: 'Call us to choose a plan.' },
      heading: { en: 'Call ０８００１２３４５６７ now' },
    }),
    faults: [bad('action', 'text_phone', 'ar'), bad('heading', 'text_phone')],
  },
  // ---------- money ----------
  {
    id: 'T62',
    say: 'an amount with a sign before it, after it, with Arabic digits, and one that the name of a company completes',
    subject: TRIAL,
    content: trial({
      action: { ar: 'اختاروا خطة بسعر €٤٩ فقط.', en: 'Go on for 49 € every month.' },
      heading: { en: 'Go on for $49 a month' },
      intro: { en: 'Go on for €{{workspace}} every month.' },
    }),
    faults: [
      bad('action', 'text_money', 'ar'),
      bad('action', 'text_money'),
      bad('heading', 'text_money'),
      bad('intro', 'text_money'),
    ],
  },
  {
    id: 'T63',
    say: 'an amount with a currency code before it, with and without a space, and after it',
    subject: TRIAL,
    content: trial({
      action: { en: 'Go on for EUR 49 every month.', sv: 'Fortsätt för 49 SEK i månaden.' },
      heading: { en: 'Go on for USD49 a month' },
    }),
    faults: [
      bad('action', 'text_money'),
      bad('action', 'text_money', 'sv'),
      bad('heading', 'text_money'),
    ],
  },
  {
    id: 'T64',
    say: 'amounts as they are written in Sweden and Denmark, beside a good English text',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan on the billing page.', sv: 'Fortsätt för 49 kr i månaden.' },
      heading: {
        da: 'Fortsæt for kr 49 i dag',
        en: 'Your trial is nearly over',
        sv: 'Fortsätt för 49:- i dag',
      },
    }),
    faults: [
      bad('action', 'text_money', 'sv'),
      bad('heading', 'text_money', 'da'),
      bad('heading', 'text_money', 'sv'),
    ],
  },
  {
    id: 'T65',
    say: 'an amount with the name of the currency',
    subject: TRIAL,
    content: trial({
      action: { en: 'Go on for 49 euros every month.', sv: 'Fortsätt för 49 kronor i månaden.' },
      heading: { en: 'Go on for 49 Dollars a month' },
    }),
    faults: [
      bad('action', 'text_money'),
      bad('action', 'text_money', 'sv'),
      bad('heading', 'text_money'),
    ],
  },
  // ---------- percent signs ----------
  {
    id: 'T66',
    say: 'a percent sign',
    subject: TRIAL,
    content: trial({ heading: { en: 'Save 20% when you go on' } }),
    faults: [bad('heading', 'text_percent')],
  },
  {
    id: 'T67',
    say: 'the Arabic and the full-width percent sign, and the one for a thousandth',
    subject: TRIAL,
    content: trial({
      action: {
        ar: 'وفروا 20 \u066a عند اختيار الخطة اليوم.',
        en: 'Save 20\uff05 when you go on.',
      },
      heading: { en: 'Save 5‰ when you go on' },
    }),
    faults: [
      bad('action', 'text_percent', 'ar'),
      bad('action', 'text_percent'),
      bad('heading', 'text_percent'),
    ],
  },
  // ---------- characters ----------
  {
    id: 'T68',
    say: 'a character that turns the direction of the text, and one that isolates it',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a \u202eplan on the billing page.' },
      heading: { en: 'Your \u2066trial ends soon' },
    }),
    faults: [bad('action', 'text_characters'), bad('heading', 'text_characters')],
  },
  {
    id: 'T69',
    say: 'characters nobody sees: a space without width, a soft hyphen, a byte order mark, a selector',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan\u200b on the billing page.' },
      heading: { en: 'Your tri\u00adal ends soon' },
      intro: { en: 'The trial of {{workspace}} \ufeffis ending.' },
      preview: { en: 'We \u2764\ufe0f having {{workspace}} here' },
    }),
    faults: [
      bad('action', 'text_characters'),
      bad('heading', 'text_characters'),
      bad('intro', 'text_characters'),
      bad('preview', 'text_characters'),
    ],
  },
  {
    id: 'T70',
    say: 'control characters: a zero, a tab, a line break; and half of an emoji',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a plan\u0000 on the billing page.' },
      heading: { en: 'Your trial\tends soon' },
      intro: { en: 'The trial of {{workspace}} ends.\nChoose a plan.' },
      preview: { en: 'We like {{workspace}} \ud83d very much' },
    }),
    faults: [
      bad('action', 'text_characters'),
      bad('heading', 'text_characters'),
      bad('intro', 'text_characters'),
      bad('preview', 'text_characters'),
    ],
  },
  {
    id: 'T71',
    say: 'a tag of HTML, and a space at the start or at the end',
    subject: TRIAL,
    content: trial({
      action: { en: 'Choose a <b>plan</b> on the billing page.' },
      heading: { en: ' Your trial ends soon' },
      preview: { en: 'Choose a plan for {{workspace}} ' },
    }),
    faults: [
      bad('action', 'text_characters'),
      bad('heading', 'text_characters'),
      bad('preview', 'text_characters'),
    ],
  },
  // ---------- several faults ----------
  {
    id: 'T72',
    say: 'several faults in one text and in two languages: each rule answers for itself, each once',
    subject: FAILED,
    content: failed({
      heading: { en: 'Your payment did not go through', sv: 'Betala 49 kr och 20 kr till a.se nu' },
      subject: { en: 'Save 20% and 30% on example.com or call 0800 123 4567' },
    }),
    faults: [
      { key: keyOf(FAILED, 'heading'), lang: 'sv', code: 'text_link' },
      { key: keyOf(FAILED, 'heading'), lang: 'sv', code: 'text_money' },
      { key: keyOf(FAILED, 'subject'), lang: 'en', code: 'text_link' },
      { key: keyOf(FAILED, 'subject'), lang: 'en', code: 'text_marks' },
      { key: keyOf(FAILED, 'subject'), lang: 'en', code: 'text_percent' },
      { key: keyOf(FAILED, 'subject'), lang: 'en', code: 'text_phone' },
    ],
  },
];

export const TEXT_CASES: readonly TextCase[] = [...ALLOWED, ...REFUSED];

/** `found`: the entries of `list`, as the staff wrote them and in their order, that occur in `text`. */
export const WORD_CASES: readonly {
  id: string;
  say: string;
  text: string;
  list: string[];
  found: string[];
}[] = [
  {
    id: 'W01',
    say: 'another dash than the one in the list',
    text: 'Try it, it is risk\u2011free for your team.',
    list: ['risk-free', 'risk free'],
    found: ['risk-free'],
  },
  {
    id: 'W02',
    say: 'a word with a dash is not the word without it',
    text: 'You get an E-mail tomorrow.',
    list: ['email', 'e-mail'],
    found: ['e-mail'],
  },
  {
    id: 'W03',
    say: 'two words with two spaces between them',
    text: 'Your free  trial is nearly over.',
    list: ['free trial'],
    found: ['free trial'],
  },
  {
    id: 'W04',
    say: 'capital letters in the text and in the list, and full-width letters',
    text: 'It works on your IPHONE and ｔａｂｌｅｔ too.',
    list: ['iPhone', 'Tablet'],
    found: ['iPhone', 'Tablet'],
  },
  {
    id: 'W05',
    say: 'an accent as a character of its own',
    text: 'See you at the cafe\u0301 tomorrow.',
    list: ['cafe', 'caf\u00e9'],
    found: ['caf\u00e9'],
  },
  {
    id: 'W06',
    say: 'a part of a longer word is no word, nor is one with a digit beside it',
    text: 'Enjoy the freedom of a carefree start with free24.',
    list: ['free'],
    found: [],
  },
  {
    id: 'W07',
    say: 'a part of a word with a dash is a word',
    text: 'A risk-free start for your team.',
    list: ['free', 'risk'],
    found: ['free', 'risk'],
  },
  {
    id: 'W08',
    say: 'a word directly beside a mark; the name of the mark is no word of the text',
    text: 'Keep {{workspace}}free of limits.',
    list: ['workspace', 'free'],
    found: ['free'],
  },
  {
    id: 'W09',
    say: 'a mark between two words ends the phrase',
    text: 'Your free {{workspace}} trial is nearly over.',
    list: ['free trial', 'trial'],
    found: ['trial'],
  },
  {
    id: 'W10',
    say: 'at the start of the text, with another apostrophe',
    text: 'Don’t miss it, choose a plan today.',
    list: ["don't miss"],
    found: ["don't miss"],
  },
  {
    id: 'W11',
    say: 'at the end of the text; a longer form of the word does not occur',
    text: 'This is your last chance',
    list: ['last chance', 'last chances'],
    found: ['last chance'],
  },
  {
    id: 'W12',
    say: 'a Han word, which has no space beside it',
    text: '立即免费试用我们的产品',
    list: ['免费', '付费'],
    found: ['免费'],
  },
  {
    id: 'W13',
    say: 'an Arabic word, and the start of it, which is no word',
    text: 'عرض مجاني لكم اليوم',
    list: ['مجان', 'مجاني'],
    found: ['مجاني'],
  },
  {
    id: 'W14',
    say: 'an empty entry and one of spaces never occur; one without a letter does',
    text: 'Choose a plan today, we answer 24/7.',
    list: ['', '   ', '24/7', 'plan'],
    found: ['24/7', 'plan'],
  },
];
