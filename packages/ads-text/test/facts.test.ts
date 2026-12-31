// @vitest-environment node
// Facts, brands, figures, phone numbers and web addresses (Q41.309, Q41.307): each sentence of the
// requirement with a line that passes and one that does not. The example set holds many more lines.
import { describe, expect, it } from 'vitest';
import {
  type AdsPlatform,
  type AdText,
  type Category,
  checkAdText,
  type TextFacts,
  type TextIssue,
} from '../src/index.ts';

interface Change {
  proven?: string[];
  brands?: string[];
  otherBrands?: string[];
  language?: 'en' | 'es';
  categories?: Category[];
  platform?: AdsPlatform;
  businessName?: string;
}
const PLATFORMS = ['google', 'microsoft', 'meta', 'tiktok', 'linkedin'] as const;

/** Every issue of a headline and of the name; what the frame says of missing lines is left out. */
function issues(line: string, change: Change = {}): TextIssue[] {
  const { platform = 'meta', language = 'en', categories = [], businessName = '' } = change;
  const { proven = [], brands = [], otherBrands = [] } = change;
  const text: AdText = {
    headlines: line === '' ? [] : [line],
    longHeadlines: [],
    descriptions: [],
    primaryTexts: [],
    paths: [],
    businessName,
  };
  const facts: TextFacts = { proven, brands, otherBrands };
  const textKind = platform === 'google' || platform === 'microsoft' ? 'search' : 'feed';
  return checkAdText({ platform, textKind, language, categories, text, facts }).filter(
    ({ code }) => !/^too_|^not_supported/.test(code),
  );
}
/** The code and the part of the line of each issue. */
const found = (line: string, change?: Change) =>
  issues(line, change).map(({ code, from, to }) => `${code} ${line.slice(from, to)}`);
const foundInName = (businessName: string, change?: Change) =>
  issues('', { ...change, businessName }).map(
    ({ code, field, from, to }) => `${field} ${code} ${businessName.slice(from, to)}`,
  );

describe('a figure', () => {
  it.each([
    ['Pipes since 1998', 'number_unproven 1998'],
    ['Over 1,000 pipes', 'number_unproven 1,000'],
    ['Open 24/7', 'number_unproven 24/7'],
    ['A 5-star crew', 'number_unproven 5-star'],
    ['The 1st in town', 'number_unproven 1st'],
    ['.5 miles away', 'number_unproven .5 miles'],
    ['½ day of work', 'number_unproven ½ day'],
    ['Over ５００ pipes', 'number_unproven ５００'],
    ['Pipes ①', 'number_unproven ①'],
    ['98% stay', 'number_unproven 98%'],
    ['Drains $49', 'price_unproven $49'],
    ['Drains US$49.99', 'price_unproven US$49.99'],
    ['Drains 49 €', 'price_unproven 49 €'],
    ['Drains 50¢', 'price_unproven 50¢'],
    ['Drains USD 49', 'price_unproven USD 49'],
    ['Drains $49/mo', 'price_unproven $49/mo'],
    ['Drains $49 a month', 'price_unproven $49 a month'],
    ['Drains $2 million', 'price_unproven $2 million'],
    ['20% off drains', 'price_unproven 20%'],
    ['Drains -20%', 'price_unproven -20%'],
    ['Save up to 20%', 'price_unproven 20%'],
    ['20% senior savings', 'price_unproven 20%'],
  ])('without proof: "%s" is %s', (line, issue) => {
    expect(found(line)).toContain(issue);
  });

  it.each(['Pipes and drains', 'A new sink for your home', 'Vitamin C and plan B'])(
    'is none in "%s"',
    (line) => {
      expect(found(line)).toEqual([]);
    },
  );

  it('is an error of the checker itself, with the part of the line', () => {
    for (const platform of PLATFORMS) {
      expect(issues('Drains from  $49 now', { platform })).toEqual([
        {
          code: 'price_unproven',
          severity: 'error',
          field: 'headlines',
          index: 0,
          from: 13,
          to: 16,
          ruleId: 'core.price_unproven',
          params: { word: '$49' },
        },
      ]);
      expect(issues('Since 1998', { platform })).toMatchObject([
        { code: 'number_unproven', ruleId: 'core.number_unproven', from: 6, to: 10 },
      ]);
    }
  });

  it('is not named again inside words that are refused anyway', () => {
    expect(found('#1 plumber')).toEqual(['superlative_unproven #1']);
  });
});

describe('a proven claim', () => {
  const proven = ['from $49'];

  it.each([
    ['Drains from $49', 'as it is'],
    ['Drains FROM  $４９!', 'in other case, white space and width'],
    ['"From $49"', 'between signs'],
    ['From $49 for drains', 'at the start'],
  ])('allows "%s": %s', (line) => {
    expect(found(line, { proven })).toEqual([]);
  });

  it.each([
    ['Drains only $49', '$49'],
    ['Drains $49', '$49'],
    ['Drains from $490', '$490'],
    ['Drains from $49.99', '$49.99'],
    ['Drains from $49,000', '$49,000'],
    ['Drains from $49k', '$49k'],
    ['Drains from $49+', '$49+'],
    ['Drains from $49/hr', '$49/hr'],
    ['Drains from $49 a week', '$49 a week'],
    ['Drains from $49 monthly', '$49 monthly'],
    ['Drains from US$49', 'US$49'],
    ['Drains therefrom $49', '$49'],
    ['From $49 to $99', '$99'],
  ])('does not allow "%s"', (line, part) => {
    expect(found(line, { proven })).toEqual([`price_unproven ${part}`]);
  });

  it('allows the words of a rule with `unlessProven`, inside it only', () => {
    expect(found('Voted best bakery in Reno', { proven: ['voted best bakery in Reno'] })).toEqual(
      [],
    );
    expect(found('Best bakery in Reno', { proven: ['voted best bakery in Reno'] })).toEqual([
      'superlative_unproven Best',
    ]);
    expect(found('Free estimates', { proven: ['free estimates'] })).toEqual([]);
    expect(found('Free estimates, free parking', { proven: ['free estimates'] })).toEqual([
      'price_unproven free',
    ]);
    expect(found('Twenty years', { proven: ['twenty years'] })).toEqual([]);
    expect(found('Desde $49', { language: 'es', proven: ['desde $49'] })).toEqual([]);
  });

  it('must hold the place alone: two claims side by side are not one', () => {
    const two = ['open 24', 'hours a day'];
    expect(found('Open 24 hours a day', { proven: two })).toEqual([
      'number_unproven 24 hours a day',
    ]);
    expect(found('Open 24 hours a day', { proven: [...two, 'open 24 hours a day'] })).toEqual([]);
  });

  it('lifts no other code', () => {
    const cases: [line: string, change: Change, code: string][] = [
      ['Results guaranteed', {}, 'guarantee guaranteed'],
      ['Call 212-555-0150', {}, 'phone_in_text 212-555-0150'],
      ['Book on example.com', {}, 'url_in_text example.com'],
      ['Nicer than Norvale', { otherBrands: ['Norvale'] }, 'other_brand Norvale'],
      ['Bread!!', { platform: 'google' }, 'repeated_punctuation !!'],
      ['No kids', { categories: ['housing'] }, 'discrimination No kids'],
    ];
    for (const [line, change, issue] of cases) {
      expect(found(line, { ...change, proven: [line] })).toContain(issue);
    }
  });
});

describe('an own brand', () => {
  it('is itself with a sign behind it', () => {
    expect(found('Best Bread™, warm', { brands: ['Best Bread'] })).toEqual([]);
    expect(found('Best™ bread')).toEqual(['superlative_unproven Best']);
    expect(found('As on Google™')).toEqual(['platform_name Google']);
  });

  it('allows the figures and claims inside it', () => {
    const brands = ['1st Street Plumbing', 'Best Free Bread'];
    expect(found('1st Street Plumbing at home', { brands })).toEqual([]);
    expect(found('Best Free Bread, warm', { brands })).toEqual([]);
    expect(found('1st in Street Plumbing', { brands })).toEqual(['number_unproven 1st']);
    expect(found('Best 1st Street Plumbing', { brands })).toEqual(['superlative_unproven Best']);
  });

  it('lifts no other code', () => {
    const line = 'Guaranteed Rides 212-555-0150';
    expect(found(line, { brands: [line] })).toEqual([
      'guarantee Guaranteed',
      'phone_in_text 212-555-0150',
    ]);
    expect(found('Cars.com', { brands: ['Cars.com'] })).toEqual(['url_in_text Cars.com']);
  });

  it('is not the name of the ad, which nobody proved', () => {
    const businessName = '1st Street Plumbing';
    expect(found('1st Street Plumbing', { businessName })).toEqual(['number_unproven 1st']);
    expect(found('1st Street Plumbing', { businessName, brands: [businessName] })).toEqual([]);
  });
});

describe('another brand', () => {
  const otherBrands = ['Norvale', 'Petal & Stem', 'Peinália'];

  it.each([
    ['Nicer than Norvale', 'Norvale'],
    ["NORVALE's beans", 'NORVALE'],
    ['Norvale-style floors', 'Norvale'],
    ['Roses like petal  & stem', 'petal  & stem'],
    ['Mejor corte que Peinalia', 'Peinalia'],
  ])('is refused in "%s"', (line, part) => {
    expect(found(line, { otherBrands })).toContain(`other_brand ${part}`);
  });

  it.each([
    ['Nicer than Norvale™', 'Norvale'],
    ['Nicer than Norvale℠ beans', 'Norvale'],
    ['Nicer than Corner Fit', 'Corner Fit'],
    ['Nicer than corner–fit', 'corner–fit'],
    ['Nicer than Barnabys', 'Barnabys'],
    ['Nicer than Barnaby’s', 'Barnaby’s'],
  ])('is refused in "%s", as it is commonly written', (line, part) => {
    const others = ['Norvale', 'Corner-Fit', "Barnaby's"];
    expect(found(line, { otherBrands: others })).toEqual([`other_brand ${part}`]);
    expect(foundInName(line, { otherBrands: others })).toContain(
      `businessName other_brand ${part}`,
    );
  });

  it('is not looked for as a common word that its signs keep apart', () => {
    const others = ["A's", "L'A", 'B-'];
    expect(found('As good as la plan B', { otherBrands: others })).toEqual([]);
    expect(found("The A's", { otherBrands: others })).toEqual(["other_brand A's"]);
  });

  it.each(['Petals and stems', 'Novale beans'])('is none in "%s"', (line) => {
    expect(found(line, { otherBrands })).toEqual([]);
  });

  it('is allowed inside an own brand only', () => {
    const brands = ['Norvale Hill Coffee'];
    expect(found('Norvale Hill Coffee', { brands, otherBrands })).toEqual([]);
    expect(found('Norvale Hill', { brands, otherBrands })).toEqual(['other_brand Norvale']);
    expect(issues('Norvale', { otherBrands })).toMatchObject([
      { severity: 'error', ruleId: 'core.other_brand', params: { word: 'Norvale' } },
    ]);
  });
});

describe('businessName', () => {
  it.each([
    ['Boxmere Storage', 'other_brand Boxmere'],
    ['Lock & Key 555-0170', 'phone_in_text 555-0170'],
    ['1-800-FLOWERS', 'phone_in_text 1-800-FLOWERS'],
    ['www.example.net Movers', 'url_in_text www.example.net'],
    ['Cedar ★ Lane', 'symbols ★'],
    ['Cedar \u{1f600}', 'emoji \u{1f600}'],
    ['Cedar $2125550142', 'phone_in_text 2125550142'],
    ['1800FLOWERS', 'phone_in_text 1800FLOWERS'],
    ['Cedar!!', 'repeated_punctuation !!'],
    ['Cedar on Google', 'platform_name Google'],
    ['Holy Shit Bakery', 'shocking Shit'],
    ['Cedar\u200bLane', 'control_character \u200b'],
  ])('is refused as "%s", whatever is proven', (name, issue) => {
    const change = { otherBrands: ['Boxmere'], proven: [name] };
    for (const platform of PLATFORMS) {
      expect(foundInName(name, { ...change, platform })).toEqual([`businessName ${issue}`]);
    }
  });

  it('is checked for its length', () => {
    const codes = (businessName: string) =>
      checkAdText({
        platform: 'google',
        textKind: 'search',
        language: 'en',
        categories: [],
        text: {
          headlines: [],
          longHeadlines: [],
          descriptions: [],
          primaryTexts: [],
          paths: [],
          businessName,
        },
        facts: { proven: [], brands: [], otherBrands: [] },
      })
        .filter(({ field }) => field === 'businessName')
        .map(({ code }) => code);
    expect(codes('Cedar Lane')).toEqual([]);
    expect(codes('Cedar Lane'.repeat(3))).toEqual(['too_long']);
  });

  it.each(['Best Roofing 24', 'Guaranteed Rides', 'Free Bread $5', 'Hundred Oaks'])(
    'may be "%s": a legal name may hold a claim or a number',
    (name) => {
      expect(foundInName(name)).toEqual([]);
      expect(found(name)).not.toEqual([]);
    },
  );
});

describe('entries of the facts that say nothing', () => {
  it('are ignored: shorter than two characters, or without a letter or digit', () => {
    expect(found('Take 5', { proven: ['5', ' 5 ', '', ' ', '$', '--', '½'] })).toEqual([
      'number_unproven 5',
    ]);
    expect(found('Plan B & C -- now', { otherBrands: ['B', ' C ', '&', '--', ''] })).toEqual([]);
    expect(found('5 & 5', { brands: ['5', '&'] })).toHaveLength(2);
  });

  it('count from two characters on', () => {
    expect(found('Take $5', { proven: ['$5'] })).toEqual([]);
    expect(found('Plan BB now', { otherBrands: ['BB'] })).toEqual(['other_brand BB']);
  });
});

describe('the category credit', () => {
  const categories: Category[] = ['credit'];

  it.each([
    'Loans at 9.5%',
    'A car for $199',
    'Paid over 36 months',
    'A 30-year loan',
    'A 30yr loan',
    '24 easy payments',
    'Prime + 2',
    'APR 9.5',
    '250 monthly',
    '10% of the price',
  ])('calls the figure of "%s" credit_terms_missing', (line) => {
    const codes = new Set(issues(line, { categories }).map(({ code }) => code));
    expect([...codes]).toEqual(['credit_terms_missing']);
    expect(issues(line).map(({ code }) => code)).not.toContain('credit_terms_missing');
  });

  it('allows it inside a proven claim that holds the whole wording', () => {
    const proven = ['$5,000 loan: 24 payments of $229.57, 9.5% APR'];
    const whole = '$5,000 loan: 24 payments of $229.57, 9.5% APR.';
    expect(found(whole, { categories, proven })).toEqual([]);
    expect(found('Loans at 9.5%', { categories, proven })).toEqual(['credit_terms_missing 9.5%']);
  });

  it('leaves other numbers what they are', () => {
    expect(found('Lending since 1998', { categories })).toEqual(['number_unproven 1998']);
  });
});

describe('a phone number', () => {
  it.each([
    '555-0100',
    '5550100',
    '2125550177',
    '(212) 555-0142',
    '+1 212 555 0198',
    '212.555.0111',
    '212/555/0111',
    '212–555–0111',
    '212, 555, 0111',
    '+44 20 7946 0958',
    '612 34 56 78',
    '5 5 5 - 0 1 0 5',
    '２１２-５５５-０１００',
    '5\ufe0f\u20e35\ufe0f\u20e35\ufe0f\u20e30\ufe0f\u20e31\ufe0f\u20e30\ufe0f\u20e30\ufe0f\u20e3',
    'five five five, zero one two three',
    'cinco cinco cinco cero uno dos tres',
    '1-800-FLOWERS',
    '1-800-flowers',
    '212-555-HELP',
    '1800FLOWERS',
    '1800flowers',
    '1800-FLOWERS',
    '(800)FLOWERS',
    '2,125,550,142',
  ])('is refused as %s on every platform, also when it is proven', (number) => {
    const line = `Call ${number} now`;
    for (const platform of PLATFORMS) {
      const phones = issues(line, { platform, proven: [line], brands: [number] }).filter(
        ({ code }) => code === 'phone_in_text',
      );
      expect(phones.map(({ from, to }) => line.slice(from, to))).toEqual([number]);
    }
  });

  it.each([
    'License no. 1047739',
    'Licencia 0755501',
    'Open 9:00-17:00',
    'On 12/31/2026',
    'From 1998-2026',
    'Homes $250,000-300,000',
    'Homes of 1500-2500 sq ft',
    'Over 1,000,000 served',
    'Homes from $1250000',
    'Sales of $1,250,000,000',
    'An 1855-Victorian home',
    'Más de 1 800 clientes',
    'Open 24/7, 365 days',
    'Rated 4.9 (12,345 reviews)',
    '$49.99, $59.99, 9.5%',
  ])('is not seen in the proven claim "%s"', (line) => {
    expect(found(line, { proven: [line] })).toEqual([]);
  });

  it('names its rule: confirmed where the platform has a page', () => {
    const rule = (platform: AdsPlatform) =>
      issues('555-0100', { platform, proven: ['555-0100'] }).map(({ ruleId }) => ruleId);
    expect(rule('google')).toEqual(['style.google.phone_in_text']);
    expect(rule('microsoft')).toEqual(['style.microsoft.phone_in_text']);
    expect(rule('meta')).toEqual(['style.other.phone_in_text']);
  });
});

describe('a web address', () => {
  it.each([
    ['https://example.com/a?b=c'],
    ['www.example.com'],
    ['Example.Com'],
    ['example.bakery'],
    ['office@example.com'],
    ['t.co/abc'],
    ['peluquería.mx'],
    ['ｅｘａｍｐｌｅ．ｃｏｍ'],
    ['example . com'],
    ['example .com'],
    ['example dot com'],
    ['example (dot) com'],
    ['ejemplo punto com'],
    ['example[.]com'],
    ['example,com'],
    ['example.com.y'],
  ])('is refused as %s on every platform, also when it is proven', (address) => {
    const line = `Order at ${address}, today.`;
    for (const platform of PLATFORMS) {
      const urls = issues(line, { platform, proven: [line], brands: [address] }).filter(
        ({ code }) => code === 'url_in_text',
      );
      expect(urls.map(({ from, to }) => line.slice(from, to))).toEqual([address]);
    }
  });

  it.each([
    'Learn Node.js after school',
    'Homes in St. Louis by Dr. Kim, M.D.',
    'Pine & Ray P.C.',
    'Made in the U.S.A. from a.m. to p.m.',
    'Envíos a EE.UU. y p.ej. México',
    'Gross pay. Net pay. Shop with us.',
    'Bread… more bread, etc.',
    'Polka dot dresses',
    'S.A. de C.V.',
  ])('is not seen in "%s"', (line) => {
    expect(found(line).filter((one) => one.startsWith('url_in_text'))).toEqual([]);
  });
});

describe('a long line', () => {
  it('is read to its end: every figure, address and brand of it is found', () => {
    const times = 5000;
    const change = { proven: ['from $49'], otherBrands: ['Norvale'] };
    const line = 'from $49 only $49 a@b.co Norvale 555-0100, '.repeat(times);
    const count = new Map<string, number>();
    for (const { code } of issues(line, change)) count.set(code, (count.get(code) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual({
      price_unproven: times,
      url_in_text: times,
      other_brand: times,
      number_unproven: times,
      phone_in_text: times,
    });
  });
});
