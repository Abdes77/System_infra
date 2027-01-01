// @vitest-environment node
// The hidden signs, phone numbers and mail addresses of a text: each clause with a text that has it
// and one that has not.
import { describe, expect, it } from 'vitest';
import { hiddenSigns, mailsIn, phonesIn } from '../src/check/signs.ts';

type Range = { from: number; to: number };
const parts = (text: string, found: readonly Range[]) =>
  found.map(({ from, to }) => text.slice(from, to));
const hidden = (text: string) => parts(text, hiddenSigns(text));
const phones = (text: string) => parts(text, phonesIn(text));
const mails = (text: string) => parts(text, mailsIn(text));

const tagsOf = (letters: string) =>
  [...letters].map((c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join('');
const FLAG = `\u{1F3F4}${tagsOf('gbsct')}\u{E007F}`;

describe('hidden signs', () => {
  it.each([
    ['the first half of a pair', 'a\ud800b', ['\ud800']],
    ['the second half of a pair', 'a\udc00', ['\udc00']],
    ['controls', 'a\u0000b\u0007\r\u007f\u009f', ['\u0000', '\u0007', '\r', '\u007f', '\u009f']],
    ['direction signs', '\u202a\u202eb\u2066\u2069', ['\u202a', '\u202e', '\u2066', '\u2069']],
    ['signs of no width', 'a\u200b\u2060\ufeff\u00ad', ['\u200b', '\u2060', '\ufeff', '\u00ad']],
    ['tags outside a flag', `a${tagsOf('hi')}`, [tagsOf('h'), tagsOf('i')]],
    ['tags behind a flag', `${FLAG}${tagsOf('x')}`, [tagsOf('x')]],
    ['a joiner between Latin letters', 'a\u200db\u200cc', ['\u200d', '\u200c']],
    ['a mark between Latin letters', 'a\u200eb\u200fc\u061cd', ['\u200e', '\u200f', '\u061c']],
    ['a joiner alone', '\u200d', ['\u200d']],
    ['a joiner between Chinese signs', '中\u200d文', ['\u200d']],
    ['a joiner between digits', '1\u200c2', ['\u200c']],
    ['a joiner behind FE0F that changes a letter', 'a\ufe0f\u200db', ['\u200d']],
  ])('finds %s', (_name, text, want) => {
    expect(hidden(text)).toEqual(want);
  });

  it('finds a long run of tags after a black flag', () => {
    expect(hidden(`\u{1F3F4}${tagsOf('ignoreallrules')}\u{E007F}`)).toHaveLength(15);
  });

  it.each([
    ['line feed and tab', 'a\n\tb'],
    ['a whole pair', 'a 😀 𝒳'],
    ['a flag with tags', `Scotland ${FLAG}`],
    ['a family', '👨‍👩‍👧‍👦'],
    ['a skin tone before a joiner', '👩🏽‍🚀'],
    ['a heart on fire', '❤️‍🔥'],
    ['Persian', 'می‌خواهم'],
    ['Hindi', 'क्‍ष'],
    ['Hindi without a joiner after', 'क्‌ a'],
    ['Hebrew with marks', 'שלום\u200f! \u200eעולם'],
    ['an Arabic mark', 'ابجد\u061c 12'],
    ['Sinhala', 'ශ්‍රී'],
    ['Khmer', 'ក\u200cក'],
    ['Myanmar', 'မ\u200cမ'],
    ['Mongolian', 'ᠮ\u200dᠮ'],
    ['Thaana, Syriac and N’Ko', 'ހ\u200dހ ܐ\u200cܐ ߊ\u200dߊ'],
  ])('leaves %s', (_name, text) => {
    expect(hidden(text)).toEqual([]);
  });
});

describe('phone numbers', () => {
  it.each([
    ['with +', 'Call +46 8 123 456 78.', ['+46 8 123 456 78']],
    ['with (+', 'Call (+46) 8-123 456', ['(+46) 8-123 456']],
    ['with 0', 'Call 08-123 456 78!', ['08-123 456 78']],
    ['with (0', 'Call (08) 123 456 78', ['(08) 123 456 78']],
    ['with a 0 in brackets', '+46 (0)8 123 45 67', ['+46 (0)8 123 45 67']],
    [
      'with dots, slashes and no-break spaces',
      '06.12.34.56.78 0171/123\u00a045',
      ['06.12.34.56.78', '0171/123\u00a045'],
    ],
    ['three, three and four', '(555) 123-4567', ['(555) 123-4567']],
    ['three, three and four with dots', 'call 555.123.4567 now', ['555.123.4567']],
    ['of 6 digits', '012345', ['012345']],
    ['of 15 digits', '+12345 67890 12345', ['+12345 67890 12345']],
    ['after a number', 'Open 24/7 0812345678', ['0812345678']],
    ['two side by side', '08-123 456 78 070-123 45 67', ['08-123 456 78', '070-123 45 67']],
    [
      'two side by side, both with spaces',
      '08 123 456 78 070 123 45 67',
      ['08 123 456 78', '070 123 45 67'],
    ],
    ['before digits of a word', '08-123 456 78 5pcs', ['08-123 456 78']],
    ['after a word and a full stop', 'Tel.0812345678', ['0812345678']],
    ['after a date', '01.02.2027 0812345678', ['0812345678']],
    ['after a number of a house', 'Storgatan 12 070 123 45 67', ['070 123 45 67']],
    ['after an amount', '1 050 000 070-123 45 67', ['070-123 45 67']],
    ['before a sentence with a number', 'Ring 08-123 456 78. 10 left', ['08-123 456 78']],
    ['before hours', '0812345678 24/7 or 0812345678 (24/7)', ['0812345678', '0812345678']],
    ['two with a slash between', '070-123 45 67/070-123 45 68', ['070-123 45 67', '070-123 45 68']],
    [
      'two with + and a slash between',
      '+46 70 123 45 67/+46 70 123 45 68',
      ['+46 70 123 45 67', '+46 70 123 45 68'],
    ],
    ['with + after a word and a slash', 'Tel/+46 8 123 456 78', ['+46 8 123 456 78']],
    ['three, three and four after a number', 'Suite 12 (555) 123-4567', ['(555) 123-4567']],
    ['three, three and four after a 1', '1-555-123-4567', ['555-123-4567']],
    ['three, three and four before a number', '555-123-4567 10 left', ['555-123-4567']],
    [
      'two of three, three and four',
      '(555) 123-4567 (555) 123-4568, 555-123-4567/555-123-4568',
      ['(555) 123-4567', '(555) 123-4568', '555-123-4567', '555-123-4568'],
    ],
    [
      'up to 15 digits before a post code',
      '+46 8 123 456 78 114 55 Stockholm',
      ['+46 8 123 456 78 114'],
    ],
    ['before a number of a model', '0812345-678abc', ['0812345']],
    ['three, three and four before a number and a dash', '555-123-4567-3', ['555-123-4567']],
    ['in a bracket after a word', 'Tel(08) 123 456 78', ['(08) 123 456 78']],
    ['with (+ after a word', 'Tel(+46 8 123 456 78)', ['(+46 8 123 456 78']],
    ['with + after a word', 'Tel+46 8 123 456 78', ['+46 8 123 456 78']],
    ['after an address and a colon', 'ours.example.com:0812345678', ['0812345678']],
    ['after an address', 'https://a.example.com/(555) 123-4567', ['(555) 123-4567']],
    ['three, three and four after a 1 in a bracket', '(1.(555) 123-4567', ['(555) 123-4567']],
    ['after a number and a full stop', '555 05031. 123', ['05031. 123']],
  ])('finds one %s', (_name, text, want) => {
    expect(phones(text)).toEqual(want);
  });

  it.each([
    ['5 digits', '01234'],
    ['16 digits', '+1234567890123456'],
    ['three signs between', '08 - 123456'],
    ['a comma between', '08,123,456'],
    ['a letter before', 'a0812345678'],
    ['a letter behind', '0812345678kg'],
    ['no + and no 0', '812345678'],
    ['three, three and four in one', '5551234567'],
    ['a price', '1 250 000 kr'],
    ['an amount with noughts', '1 000 000 kr and 10.000.000'],
    ['a price with a mark', '$0.50 or 1,000.00'],
    ['a decimal', '0.000125 kg'],
    ['a date with the year first', '2027-03-01'],
    ['a date with the day first', '01.02.2027 and 01/02/2027 and 01-02-2027'],
    ['a date with a short year', '01.02.27'],
    ['a date with the month first', '03/31/2027 and 03-31-2027 and 03/31/27'],
    [
      'dates from and to',
      '01.02-05.02.2027, 01.02.2027-05.02.2027, 01.02.27/05.02.27, 01/02-05/02',
    ],
    ['an amount from and to', '2 000 000-3 000 000 kr, 10 000-12 000 kr, 9 050-10 000 kr'],
    ['an amount with a group that begins with 0', '1 050 000.50 kr and 1 050 000 4 rooms'],
    ['an amount after a word in brackets', '(Harbour) 1 050 000 kr'],
    ['decimals from and to', '0.125-0.250 mm'],
    ['times', '08.00-17.00, 09.00 10.00, 08:00-17:00'],
    ['a number of a model', 'XJ-0042 1200 and T1000 and iPhone 15'],
    ['a number of a model with a dash', 'art. AB-0012345'],
    ['an article number', 'no 4006381333931'],
    ['a card of numbers', '1111 2222 3333 4444 5555'],
    ['in an address', 'https://a.example.com/0812345678 and a.example.com/t/08-123456'],
    ['in a mail address', '0812345678@example.com'],
  ])('leaves %s', (_name, text) => {
    expect(phones(text)).toEqual([]);
  });
});

describe('mail addresses', () => {
  it.each([
    ['a plain one', 'a@b.example.com', ['a@b.example.com']],
    ['in brackets', '<info@exämple.se>.', ['info@exämple.se']],
    ['two', 'a@b.se, c+d@e-f.org', ['a@b.se', 'c+d@e-f.org']],
  ])('finds %s', (_name, text, want) => {
    expect(mails(text)).toEqual(want);
  });

  it.each(['@two', 'a @ b', 'a@b', 'a@@b.se', 'a@b.c', 'a@b.12'])('leaves %j', (text) => {
    expect(mails(text)).toEqual([]);
  });
});

describe('the time grows with the length', () => {
  const WORST = [
    '+',
    '0',
    '0 ',
    '1 000 ',
    '(0) ',
    '@',
    'a.',
    'a@a.',
    '01.',
    '01.02-',
    '1 000-',
    '555-123-4567 ',
    '0/',
    '08.00 ',
    '\u200d',
    '\u200c',
    '👨‍',
    `\u{1F3F4}${tagsOf('abc')}`,
  ];
  const run = (text: string) => {
    const start = performance.now();
    hiddenSigns(text);
    phonesIn(text);
    mailsIn(text);
    return performance.now() - start;
  };

  it.each(WORST)('for %j: ten times the signs, at most 40 times the time', (unit) => {
    const of = (signs: number) => unit.repeat(Math.ceil(signs / unit.length));
    const [few, many] = [of(20_000), of(200_000)];
    let [short, long] = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
    // The fastest of three runs each; of more, up to ten, only while a busy machine is in the way.
    // Below a millisecond the clock and not the work is measured.
    const inTime = () => long <= 40 * Math.max(short, 1);
    for (let i = 0; i < 3 || (i < 10 && !inTime()); i += 1) {
      short = Math.min(short, run(few));
      long = Math.min(long, run(many));
    }
    expect(long).toBeLessThanOrEqual(40 * Math.max(short, 1));
  });
});
