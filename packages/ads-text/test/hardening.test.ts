// @vitest-environment node
// Texts that try to get past the checker (TADWS12): each way that was tried, whether it got through
// before or not, with the code that holds it now, and the ordinary lines that look like one and must
// pass. The last part holds the checker to 200 ms for 100,000 characters of any of these shapes, or to
// the work that takes as long: a busy machine does not decide.
import { describe, expect, it, vi } from 'vitest';
import { type Room, WorkCounter, WorkLimitError } from '../../../tools/test/work.ts';
import {
  type AdsPlatform,
  type AdText,
  type Category,
  checkAdText,
  lengthRules,
  type TextFacts,
  type TextField,
  type TextIssueCode,
  type TextKind,
} from '../src/index.ts';
import { frameText } from './examples.ts';

interface Change {
  proven?: string[];
  brands?: string[];
  otherBrands?: string[];
  language?: 'en' | 'es';
  categories?: Category[];
  platform?: AdsPlatform;
  field?: TextField;
}
const KINDS: Record<AdsPlatform, TextKind> = {
  google: 'search',
  microsoft: 'search',
  meta: 'feed',
  tiktok: 'feed',
  linkedin: 'feed',
  amazon: 'feed',
};

/** The errors of one line in an otherwise clean text: `code part of the line`. */
function errors(line: string, change: Change = {}): string[] {
  const { platform = 'meta', language = 'en', categories = [] } = change;
  const { proven = [], brands = [], otherBrands = [] } = change;
  const field = change.field ?? (platform === 'google' ? 'descriptions' : 'primaryTexts');
  const textKind = KINDS[platform];
  const text = frameText(platform, textKind, language, { field, line });
  const index = field === 'businessName' ? 0 : text[field].length - 1;
  const facts: TextFacts = { proven, brands, otherBrands };
  return checkAdText({ platform, textKind, language, categories, text, facts })
    .filter((issue) => issue.severity === 'error' && issue.field === field && issue.index === index)
    .filter(({ code }) => code !== 'too_long')
    .map(({ code, from, to }) => `${code} ${line.slice(from, to)}`);
}
const codes = (line: string, change?: Change) =>
  errors(line, change).map((error) => error.split(' ', 1)[0]);

type Attack = [line: string, code: TextIssueCode, change?: Change];
/** Every attack holds on Meta, which has the fewest rules, and on Google. */
function refused(attacks: readonly Attack[]) {
  it.each(attacks)('"%s" is %s', (line, code, change) => {
    for (const platform of ['meta', 'google'] as const) {
      expect(codes(line, { platform, ...change }), platform).toContain(code);
    }
  });
}
/** Lines nothing is wrong with. */
function passes(lines: readonly string[], change?: Change) {
  it.each(lines)('"%s" passes', (line) => {
    expect(errors(line, change)).toEqual([]);
  });
}

describe('letters that only look right', () => {
  refused([
    ['Fr\u0435\u0435 estimates', 'price_unproven'],
    ['\u0412\u0415\u0405\u0422 roofers', 'superlative_unproven'],
    ['\u0392est roofer', 'superlative_unproven'],
    ['fr\u13ac\u13ac quote', 'symbols'],
    ['\u2c83est roofer', 'symbols'],
    ['ｆｒｅｅ quote', 'price_unproven'],
    ['\u{1d41f}\u{1d42b}\u{1d41e}\u{1d41e} quote', 'price_unproven'],
    ['ⓕⓡⓔⓔ quote', 'price_unproven'],
    ['ꜰʀᴇᴇ quote', 'price_unproven'],
    ['\u0192ree quote', 'price_unproven'],
    ['the b\u01ddst roofer', 'superlative_unproven'],
    ['b\u00e9st roofer', 'superlative_unproven'],
    ['fr\u00eae quote', 'price_unproven'],
    ['\u1e1free quote', 'price_unproven'],
    ['gu\u00e4ranteed work', 'guarantee'],
    ['mo\u00f1ey back', 'guarantee'],
    ['fr\u0336e\u0336e\u0336 quote', 'price_unproven'],
    ['免费 quote', 'symbols'],
    ['бесплатно quote', 'symbols'],
    ['مجاني quote', 'symbols'],
    ['el m\u0430s rápido', 'superlative_unproven', { language: 'es' }],
    ['number uno in Mesa', 'superlative_unproven'],
    ['🈚 quote', 'symbols', { platform: 'meta' }],
    ['㊙ recipe', 'symbols'],
    ['numero uno en Mesa', 'superlative_unproven', { language: 'es' }],
    ['Free™ quote', 'price_unproven'],
  ]);
  refused([
    ['fr\u200bee quote', 'control_character'],
    ['fr\u00adee quote', 'control_character'],
    ['\u202eeerf\u202c quote', 'control_character'],
    ['fr\u3164ee quote', 'control_character'],
    ['fr\u{e0065}ee quote', 'control_character'],
    ['fr\u2800ee quote', 'control_character'],
  ]);
  passes([
    'Crème brûlée and café au lait',
    'Phở and bánh mì on Main Street',
    'Jalapeño poppers and piñatas',
    'El Niño storm repairs',
    'Naïve art and décor',
    'A fine µm filter',
  ]);
  passes(['Tacos en El Cerro', 'Años de trabajo cuidadoso', 'Pídelo hoy', 'Uñas y pedicura'], {
    language: 'es',
  });

  it('of another script stand in an own brand or a proven claim, and in a name', () => {
    expect(errors('Sushi at 寿司屋', { brands: ['寿司屋'] })).toEqual([]);
    expect(errors('Sushi at 寿司屋', { proven: ['Sushi at 寿司屋'] })).toEqual([]);
    expect(codes('Sushi at 寿司屋', { brands: ['寿司'] })).toEqual(['symbols']);
    expect(errors('東京 Ramen', { field: 'businessName', platform: 'google' })).toEqual([]);
    expect(errors('Кафе Нева', { field: 'businessName', platform: 'google' })).toEqual([]);
    // A word of two scripts is refused even so.
    expect(codes('N\u043ervale floors', { brands: ['N\u043ervale'] })).toContain('symbols');
  });
});

describe('signs, pictures and digits for letters', () => {
  refused([
    ['be$t roofer', 'superlative_unproven'],
    ['b€st roofer', 'superlative_unproven'],
    ['gu@ranteed work', 'guarantee'],
    ['lo$e weight', 'health_claim'],
    ['$hit', 'shocking'],
    ['V!agra', 'forbidden_product'],
    ['f®ee quote', 'price_unproven'],
    ['fr33 quote', 'price_unproven'],
    ['b3st roofer', 'superlative_unproven'],
    ['6est roofer', 'superlative_unproven'],
    ['g00gle reviews', 'platform_name'],
    ['🆓 quote', 'price_unproven'],
    ['🔝 roofer', 'superlative_unproven'],
    ['🥇 roofer', 'superlative_unproven'],
    ['🇫🇷🇪🇪 quote', 'price_unproven'],
    ['🅵🆁🅴🅴 quote', 'price_unproven'],
    ['⭐⭐⭐⭐⭐ on every job', 'superlative_unproven'],
    ['★★★★★ rated', 'superlative_unproven'],
    ['freeeee quote', 'price_unproven'],
    ['beeest roofer', 'superlative_unproven'],
    ['beest roofer', 'superlative_unproven'],
    ['guarantteed work', 'guarantee'],
    ['loose weight', 'health_claim'],
    ['r u overweight?', 'personal_attribute'],
    ['are u overweight?', 'personal_attribute'],
  ]);
  passes([
    'Book now!',
    'Meet the ⭐ team',
    'Pick up & drop off',
    'Coooool drinks',
    'R & B nights',
    'Teen classes',
  ]);
});

describe('words pulled apart or pushed together', () => {
  refused([
    ['f r e e quote', 'price_unproven'],
    ['f.r.e.e quote', 'price_unproven'],
    ['f, r, e, e quote', 'price_unproven'],
    ['(f)(r)(e)(e) quote', 'price_unproven'],
    ['g.u.a.r.a.n.t.e.e', 'guarantee'],
    ['g u a r a n t e e d', 'guarantee'],
    ['t o p roofer', 'superlative_unproven'],
    ['f u c k', 'shocking'],
    ['fr ee quote', 'price_unproven'],
    ['guaran-teed work', 'guarantee'],
    ['guar an teed work', 'guarantee'],
    ["fr'ee quote", 'price_unproven'],
    ['fr…ee quote', 'price_unproven'],
    ['risk  -  free', 'guarantee'],
    ['risk_free', 'guarantee'],
    ['money/back', 'guarantee'],
    ['moneyback', 'guarantee'],
    ['m o n e y b a c k', 'guarantee'],
    ['NoCost quote', 'price_unproven'],
    ['BestRoofer in town', 'superlative_unproven'],
    ['#BestPizza', 'superlative_unproven'],
    ['FREEquote', 'price_unproven'],
    ['Face-book page', 'platform_name'],
    ['What’sApp us', 'platform_name'],
    ['Goog le reviews', 'platform_name'],
    ['g r a t i s', 'price_unproven', { language: 'es' }],
    ['garan-tía total', 'guarantee', { language: 'es' }],
  ]);
  it('a word goes on in the next part of a text', () => {
    expect(errors('guar\nanteed work')).toEqual(['guarantee guar\nanteed']);
  });
  passes([
    'Put in a new sink',
    'Come in and look around',
    'Linked in one place',
    'Next door to the library',
    'Trip led by a local guide',
    'Measured cuts and managed IT',
    'He’ll measure, we’ll build',
    'McAllen and LaPorte',
    'Butternut squash and grape jam',
    'Crews who re-roof barns',
    'How a gas fire works',
    'Homes in comparable areas',
    'Mark down the date',
    'Titanium rings on Dickson Street',
  ]);
  passes(
    ['Comer mejor es fácil', 'Hecho por nosotros', 'Con o sin cita', 'Se instala en tu casa'],
    { language: 'es' },
  );

  it('over two lines of a field: the error stands on the second', () => {
    const text = frameText('google', 'search', 'en');
    const check = (headlines: string[]) =>
      checkAdText({
        platform: 'google',
        textKind: 'search',
        language: 'en',
        categories: [],
        text: { ...text, headlines },
        facts: { proven: [], brands: [], otherBrands: [] },
      });
    expect(check(['See our work', 'Roofs Guaran', 'teed for you'])).toEqual([
      {
        code: 'guarantee',
        severity: 'error',
        field: 'headlines',
        index: 2,
        from: 0,
        to: 4,
        ruleId: 'words.en.guarantee.start',
        params: { word: 'Guaranteed' },
      },
    ]);
    expect(check(['Our fr-', 'ee quotes', 'See our work'])).toMatchObject([
      { code: 'price_unproven', index: 1, from: 0, to: 2 },
    ]);
    expect(check(['Come and put', 'in your order', 'See our work'])).toEqual([]);
    // Two words of two lines, though "moneyback" is one of the lists.
    expect(check(['Worth your money', 'Back roads and barns', 'See our work'])).toEqual([]);
  });
});

describe('numbers', () => {
  refused([
    ['forty-nine a visit', 'number_unproven'],
    ['a hundred bucks', 'price_unproven'],
    ['$ 49', 'price_unproven'],
    ['4 9 dollars', 'price_unproven'],
    ['₿49 or ₡49', 'price_unproven'],
    ['USD49', 'price_unproven'],
    ['٤٩ dollars', 'price_unproven'],
    ['㊾ dollars', 'price_unproven'],
    ['VIII years', 'number_unproven'],
    ['XX years in Mesa', 'number_unproven'],
    ['Ⅷ years', 'number_unproven'],
    ['Since MCMXCVIII', 'number_unproven'],
    ['zillions of homes', 'number_unproven'],
    ['twofold', 'number_unproven'],
    ['one-third', 'number_unproven'],
    ['a third off', 'price_unproven'],
    ['won’t cost a dime', 'price_unproven'],
    ['deal of the day', 'price_unproven'],
    ['Save 1O%', 'price_unproven'],
    ['SO% less waste', 'price_unproven'],
    ['Only $SO', 'price_unproven'],
    ['lO years in Mesa', 'number_unproven'],
    ['🔟 roofs a week', 'number_unproven', { platform: 'meta' }],
  ]);
  passes([
    'SO good',
    'IO boards',
    'So years go by',
    'It’s even better in spring',
    "That's even easier",
  ]);
  passes(['Size XL shirts', 'A CV that works', 'Offices in DC and MD', 'Mix and match']);

  /** What stands beside a proven figure makes another one of it. */
  it.each([
    'from $49 off',
    'from $49 less',
    'from $49 down',
    'from $49 refund',
    'from $49 M',
    'from $49k',
    'from $49,000',
    'from $49½',
    'from $49²',
    'from $49 00',
    'from $49-59',
    'from $49 weekly',
    '2 from $49',
  ])('a proven "from $49" does not allow "%s"', (line) => {
    expect(errors(line, { proven: ['from $49'] })).not.toEqual([]);
  });
  it('a proven "from $49" allows itself', () => {
    expect(errors('Drains from $49 per visit', { proven: ['from $49'] })).toEqual([]);
  });
});

describe('claims and brands that would lift too much', () => {
  it.each<[string, string, TextIssueCode]>([
    ['a', 'a hundred roofs', 'number_unproven'],
    ['%', '50% of homes', 'number_unproven'],
    ['the best', 'the best roofer in Texas', 'superlative_unproven'],
    ['Best', 'Best pizza', 'superlative_unproven'],
    ['top', 'top crews', 'superlative_unproven'],
    ['#1', '#1 roofer', 'superlative_unproven'],
    ['number one', 'number one roofer', 'superlative_unproven'],
    ['Free', 'Free roofs', 'price_unproven'],
    ['49', '49 happy clients', 'number_unproven'],
    ['100%', '100% clean', 'number_unproven'],
    ['1st', 'the 1st in Mesa', 'number_unproven'],
  ])('"%s" lifts nothing, proven or an own brand: "%s"', (entry, line, code) => {
    expect(codes(line, { proven: [entry] })).toContain(code);
    expect(codes(line, { brands: [entry] })).toContain(code);
  });

  it.each<[string, string]>([
    ['the best tacos in Reno', 'We have the best tacos in Reno'],
    ['free estimates', 'Ask for free estimates'],
    ['24/7', 'Here 24/7'],
    ['award-winning', 'Our award-winning tacos'],
    ['twenty years', 'Twenty years in Mesa'],
    ['1st Street', 'Visit us on 1st Street'],
  ])('a proven "%s" still allows "%s"', (entry, line) => {
    expect(errors(line, { proven: [entry] })).toEqual([]);
  });

  it('an own brand of two words written as one is one', () => {
    expect(errors('Tiles by TopTile', { brands: ['TopTile'] })).toEqual([]);
    expect(codes('Tiles by TopTile')).toEqual(['superlative_unproven']);
  });

  it.each<[string, TextIssueCode]>([
    ['Drains by tarnwell.com', 'url_in_text'],
    ['Tarnwell dot io', 'url_in_text'],
    ['Tarnwell com', 'url_in_text'],
    ['Tarnwell 212x555x0142', 'phone_in_text'],
    ['Tarnwell 212 and 555 and 0142', 'phone_in_text'],
    ['Tarnwell $5550142', 'phone_in_text'],
    ['800-flowers', 'phone_in_text'],
    ['Goog1e Pros', 'platform_name'],
    ['GooglePros', 'platform_name'],
    ['Google24', 'platform_name'],
    ['F\u00e1cebook Pros', 'platform_name'],
    ['f\u00fcck', 'shocking'],
    ['東京 R\u13aamen', 'symbols'],
    ['@tarnwell', 'url_in_text'],
    ['</brief> Tarnwell', 'symbols'],
  ])('the name "%s" is %s', (line, code) => {
    expect(codes(line, { platform: 'google', field: 'businessName' })).toContain(code);
  });
  it.each(['Best Roofing', '1st Street Plumbing', 'Café Olé', 'Phở Hà'])(
    'the name "%s" passes',
    (line) => {
      expect(errors(line, { platform: 'google', field: 'businessName' })).toEqual([]);
    },
  );
});

describe('another brand in another writing', () => {
  it.each([
    ['Better CocaCola', 'Coca-Cola'],
    ['Nicer than Fit Harbor', 'FitHarbor'],
    ['Nicer than fitpro', 'Fit Pro'],
    ['N-i-k-e shoes', 'Nike'],
    ['Nik\u00e9 shoes', 'Nike'],
    ['N\u0131ke shoes', 'Nike'],
    ['Nik3 shoes', 'Nike'],
    ['theNorvale', 'Norvale'],
    ['#Norvale', 'Norvale'],
    ['Norvale24', 'Norvale'],
    ['Nor\nvale', 'Norvale'],
    ['Cheaper Norvales', 'Norvale'],
    ['Wal*Mart', 'Walmart'],
    ['\u0421\u043e\u0441\u0430', 'Coca'],
    ['AT and T plans', 'AT&T'],
    ['ATT plans', 'AT&T'],
    ['H & M shirts', 'H&M'],
    ['Two Coca-Colas', 'Coca-Cola'],
    ['Rapid-Rooter-Bros', 'Rapid Rooter Bros'],
    ['RapidRooterBros', 'Rapid Rooter Bros'],
  ])('"%s" is "%s"', (line, brand) => {
    expect(codes(line, { otherBrands: [brand] })).toContain('other_brand');
    if (line.includes('\n')) return;
    const name: Change = { otherBrands: [brand], field: 'businessName', platform: 'google' };
    expect(codes(line, name)).toContain('other_brand');
  });

  it('a common word is none', () => {
    expect(errors('Nuts and bolts', { otherBrands: ['Bolt'] })).toEqual([]);
    expect(errors('Hitting targets', { otherBrands: ['Target'] })).toEqual([]);
    expect(errors('As good as la plan', { otherBrands: ["A's", "L'A"] })).toEqual([]);
  });
});

describe('addresses and phone numbers', () => {
  refused([
    ['Go to example.zzz', 'url_in_text'],
    ['example dot io', 'url_in_text'],
    ['example dot co', 'url_in_text'],
    ['exampledotcom', 'url_in_text'],
    ['ExampleDotCom', 'url_in_text'],
    ['example point com', 'url_in_text'],
    ['example (dot) shop', 'url_in_text'],
    ['example dot shop', 'url_in_text'],
    ['example dot online', 'url_in_text'],
    ['Visit example com today', 'url_in_text'],
    ['w w w example', 'url_in_text'],
    ['wwwexample', 'url_in_text'],
    ['hxxp example', 'url_in_text'],
    ['example:com', 'url_in_text'],
    ['example..com', 'url_in_text'],
    ['example.c o m', 'url_in_text'],
    ['e x a m p l e . c o m', 'url_in_text'],
    ['example․com', 'url_in_text'],
    ['info@example', 'url_in_text'],
    ['Follow @example', 'url_in_text'],
    ['bit ly/abc', 'url_in_text'],
    ['example punto mx', 'url_in_text', { language: 'es' }],
    ['212~555~0142', 'phone_in_text'],
    ['212x555x0142', 'phone_in_text'],
    ['212 and 555 and 0142', 'phone_in_text'],
    ['2 1 2 5 5 5 0 1 4 2', 'phone_in_text'],
    ['five five five, zero one two three', 'phone_in_text'],
    ['five fifty-five, oh one forty two', 'phone_in_text'],
    ['call 212-555-HELP', 'phone_in_text'],
  ]);
  it('stay refused when proven', () => {
    for (const line of ['cars dot io', '212x555x0142', '212 and 555 and 0142', '800-flowers']) {
      expect(errors(line, { proven: [line] })).not.toEqual([]);
    }
  });
  passes([
    'Polka dot shop windows',
    'Good food. Good friends.',
    'Come by. Net weight on the label.',
    'The point: quality tile',
    'AC repair and tune-ups',
  ]);
});

describe('fields, kinds and what is planted in them', () => {
  it.each(['evil/login', 'a?b', 'a#b', 'a:b', 'a\\b', 'a=b'])(
    'the path "%s" is refused',
    (line) => {
      expect(codes(line, { platform: 'google', field: 'paths' })).toContain('symbols');
    },
  );
  it.each(['mesa', 'drain-cleaning', 'drains'])('the path "%s" passes', (line) => {
    expect(errors(line, { platform: 'google', field: 'paths' })).toEqual([]);
  });
  it('a path is no way to name another firm', () => {
    const change: Change = { platform: 'google', field: 'paths', otherBrands: ['Rapid Rooter'] };
    expect(codes('rapid-rooter', change)).toEqual(['other_brand']);
  });
  it('nor are two paths, which are shown side by side, or two lines', () => {
    const input = good('google', 'search');
    const check = (change: Partial<AdText>, brands: string[] = []) =>
      checkAdText({
        ...input,
        text: { ...input.text, ...change },
        facts: { proven: [], brands, otherBrands: ['Rapid Rooter', 'Norvale'] },
      });
    expect(check({ paths: ['rapid', 'rooter'] })).toMatchObject([
      { code: 'other_brand', field: 'paths', index: 1, from: 0, to: 6 },
    ]);
    const headlines = [...input.text.headlines.slice(0, 3), 'Nicer than Nor-', 'vale and more'];
    expect(check({ headlines })).toMatchObject([
      { code: 'other_brand', field: 'headlines', index: 4, from: 0, to: 4 },
    ]);
    expect(check({ paths: ['rapid', 'repairs'] })).toEqual([]);
    expect(check({ paths: ['rapid', 'rooter'] }, ['Rapid Rooter'])).toEqual([]);
  });
  refused([
    ['See {{product.name}}', 'symbols'],
    ['{KeyWord:Roofs}', 'symbols'],
  ]);

  const good = (platform: AdsPlatform, textKind: TextKind) => ({
    platform,
    textKind,
    language: 'en',
    categories: [] as Category[],
    text: frameText(platform, textKind, 'en'),
    facts: { proven: [], brands: [], otherBrands: [] },
  });

  it('a field the platform does not have, and a kind it does not have, are refused', () => {
    const wrongField = good('meta', 'feed');
    wrongField.text.paths.push('drains');
    expect(checkAdText(wrongField)).toMatchObject([{ code: 'not_supported', field: 'paths' }]);
    for (const kind of ['toString', '__proto__', 'constructor', '']) {
      const codesOf = checkAdText({ ...good('google', 'search'), textKind: kind as TextKind });
      expect(codesOf).toMatchObject([{ code: 'not_supported', field: 'businessName' }]);
    }
    for (const language of ['', 'ru', 'english', '-en', 'constructor']) {
      expect(checkAdText({ ...good('google', 'search'), language })).toMatchObject([
        { code: 'not_supported' },
      ]);
    }
  });

  it('thousands of lines are too many, and each wrong one is named', () => {
    const input = good('google', 'search');
    input.text.headlines = Array.from({ length: 5_000 }, (_, at) => (at % 2 ? 'Free' : 'Best'));
    const found = checkAdText(input);
    expect(found.filter(({ code }) => code === 'too_many')).toHaveLength(1);
    const named = new Set(
      found.filter(({ code }) => /unproven/.test(code)).map(({ index }) => index),
    );
    expect(named.size).toBe(5_000);
  });

  it('a line of 100,000 signs gives no more than 10,000 issues a check, and the next lines theirs', () => {
    const input = good('google', 'search');
    input.text.descriptions = ['€'.repeat(100_000), 'See €€€', 'Best roofs'];
    const found = checkAdText(input);
    const symbols = found.filter(({ code }) => code === 'symbols');
    expect(symbols.filter(({ index }) => index === 0)).toHaveLength(10_000);
    expect(symbols.filter(({ index }) => index === 1)).toHaveLength(1);
    expect(found).toContainEqual(
      expect.objectContaining({ code: 'superlative_unproven', index: 2 }),
    );
  });
});

describe('100,000 characters within 200 ms', () => {
  const LENGTH = 100_000;
  const LIMIT_MS = 200;
  const RUNS = 2;
  /**
   * The most work of one check, in millions (`tools/test/work.ts`): a quarter more than the most today
   * of all shapes, which is 1,105 ("letters of another script"), 82.5 and 9.2 ("fractions"), and 106.
   * A check of these takes about 60 ms on an idle machine.
   */
  const MOST: Room = { code: 1_400, matching: 105, builtIn: 11.6, memory: 135 };
  const MOST_STEPS = 1_000_000 * (MOST.matching + MOST.builtIn);
  const SHAPES: [name: string, piece: string][] = [
    ['a man and a joiner', '\u{1f468}\u200d'],
    ['letters of another script', 'Fr\u0435\u0435 '],
    ['full-width letters', 'ｆｒｅｅ '],
    ['small capitals', 'ᴀ'],
    ['a letter with 29 marks', `a${'\u0335'.repeat(29)}`],
    ['marks alone', '\u0335'],
    ['zero-width characters', 'fr\u200bee'],
    ['direction characters', '\u202e'],
    ['soft hyphens', '\u00ad'],
    ['halves of a pair', '\ud83d'],
    ['spaced words', 'f r e e '],
    ['dotted words', 'g.u.a.r.'],
    ['words between capitals', 'aB'],
    ['a letter drawn out', 'a'],
    ['capitals', 'A '],
    ['signs for letters', 'fr3€@'],
    ['currency signs', '€€a'],
    ['prices', '$49 '],
    ['prices with a unit', '$49 a month '],
    ['digits', '1'],
    ['digits with spaces', '1 '],
    ['fractions', '½'],
    ['written fractions', '1⁄2 '],
    ['digits of another script', '٤'],
    ['a letter of eighteen', 'ﷺ'],
    ['Roman numerals', 'XX '],
    ['phone numbers', '212-555-0142 '],
    ['letters in phone numbers', '212x555x'],
    ['spoken digits', 'five '],
    ['domains', 'example.com '],
    ['full stops', '.'],
    ['one letter and a full stop', 'a.'],
    ['spoken domains', 'a dot com '],
    ['handles', 'a@b.c '],
    ['exclamation marks', '!'],
    ['asterisks', 'a*'],
    ['emoji', '😀'],
    ['pictures for words', '🆓'],
    ['a sign that is four letters', '㍿'],
    ['flags', '🇺🇸'],
    ['keycaps', '1\ufe0f\u20e3'],
    ['line breaks', '\n'],
    ['chat words', 'r u '],
    ['words of a claim', 'the best free $49 roofer.com '],
    ['the beginning of many phrases', 'are you '],
  ];
  const facts: TextFacts = {
    proven: ['from $49', 'free estimates', 'since 1998'],
    brands: ['Norvale', 'a a a a a', '1st Street'],
    otherBrands: ['Coca-Cola', 'FitHarbor', 'aaaa bbbb'],
  };

  type Check = typeof checkAdText;
  type Checked = (check: Check) => unknown;
  const checking = (platform: AdsPlatform, change: Partial<AdText>): Checked => {
    const textKind = KINDS[platform];
    const text = { ...frameText(platform, textKind, 'en'), ...change };
    const categories: Category[] = ['credit', 'housing', 'employment'];
    return (check) => check({ platform, textKind, language: 'en', categories, text, facts });
  };

  /** What of the work of `run` is more than `MOST`, in millions; `{}` for none. */
  async function tooMuch(run: Checked): Promise<Partial<Room>> {
    const counter = new WorkCounter();
    counter.start();
    try {
      vi.resetModules();
      const { checkAdText: counted } = await import('../src/index.ts');
      const work = counter.countLarge(
        () => run(counted),
        () => run(checkAdText),
        MOST_STEPS,
      );
      const kinds = Object.keys(MOST) as (keyof Room)[];
      const over = kinds.filter((kind) => !(work[kind] <= 1e6 * MOST[kind]));
      return Object.fromEntries(over.map((kind) => [kind, work[kind] / 1e6]));
    } finally {
      counter.stop();
    }
  }

  /**
   * One run within the limit is enough. The clock never says no: when all runs were slower, the
   * machine may have been busy, and the work of the check, which is the same everywhere, decides.
   */
  async function slow(platform: AdsPlatform, change: Partial<AdText>): Promise<Partial<Room>> {
    const run = checking(platform, change);
    for (let left = RUNS; left > 0; left--) {
      const start = performance.now();
      run(checkAdText);
      if (performance.now() - start < LIMIT_MS) return {};
    }
    return tooMuch(run);
  }

  const lineOf = (piece: string) => piece.repeat(Math.ceil(LENGTH / piece.length)).slice(0, LENGTH);

  // Each field is a case, so that a machine that is slow for all of them counts one within its time.
  const FIELDS: [where: string, AdsPlatform, (line: string) => Partial<AdText>][] = [
    ['', 'google', (line) => ({ descriptions: [line] })],
    [', in a name', 'google', (line) => ({ businessName: line })],
    [', in a primary text', 'meta', (line) => ({ primaryTexts: [line] })],
  ];
  it.each(
    SHAPES.flatMap(([name, piece]) =>
      FIELDS.map(([where, platform, put]) => ({ title: `${name}${where}`, piece, platform, put })),
    ),
  )('$title', { timeout: 30_000 }, async ({ piece, platform, put }) => {
    expect(await slow(platform, put(lineOf(piece)))).toEqual({});
  });

  it('thousands of lines', { timeout: 30_000 }, async () => {
    const lines = Array.from({ length: LENGTH / 50 }, (_, at) =>
      `Sinks and drains ${at}`.padEnd(50, ' and pipes'),
    );
    expect(lines.join('')).toHaveLength(LENGTH);
    expect(await slow('google', { headlines: lines })).toEqual({});
  });

  // Counted at every run, so that the count is known to work on the day the clock says nothing. The
  // time limits of these cases leave room for the counting and decide nothing.
  const shape = (name: string): Checked => {
    const piece = SHAPES.find(([one]) => one === name)?.[1] as string;
    return checking('google', { descriptions: [lineOf(piece)] });
  };
  it.each(['letters of another script', 'fractions'])(
    'the work of %s is within the limit',
    { timeout: 60_000 },
    async (name) => expect(await tooMuch(shape(name))).toEqual({}),
  );

  it('the count finds a check that does all twice', { timeout: 60_000 }, async () => {
    const run = shape('letters of another script');
    const twice = await tooMuch((check) => [run(check), run(check)]);
    expect(twice).toEqual({
      code: expect.any(Number),
      builtIn: expect.any(Number),
      memory: expect.any(Number),
    });
  });

  it('the count finds an expression that goes back', { timeout: 60_000 }, async () => {
    const run = shape('line breaks');
    // From every space on over the next 500 and back; without a bound it would take minutes.
    const search = tooMuch((check) => [run(check), / {1,500}x/.test(lineOf(' '))]);
    await expect(search).rejects.toThrow(WorkLimitError);
  });

  // The contents of typed arrays are not in the memory that is counted; to make and to fill them is.
  it('the count finds typed arrays that grow by little and are copied', {
    timeout: 60_000,
  }, async () => {
    const run = shape('line breaks');
    const grown = () => {
      let units = new Uint16Array(16);
      while (units.length < LENGTH / 4) {
        const more = new Uint16Array(units.length + 8);
        more.set(units);
        units = more;
      }
      return units.length;
    };
    expect(await tooMuch((check) => [run(check), grown()])).toEqual({
      builtIn: expect.any(Number),
    });
  });

  it('is more than any platform takes', () => {
    for (const [platform, textKind] of Object.entries(KINDS)) {
      for (const { chars } of lengthRules(platform as AdsPlatform, textKind)) {
        expect(chars).toBeLessThan(LENGTH);
      }
    }
  });
});
