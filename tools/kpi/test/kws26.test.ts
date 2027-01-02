// Tests of the pure parts of KWS26 (tools/kpi/sites/kws26.mjs): the reader of the page, by pages written
// here by hand and by the real part, whose words it has to know; what counts as a difference, each field
// alone; the verdict, each target missed alone and each planted fault that is not found; the turns; the
// arguments and the environment. The visits themselves (the site app, the client API, the database) are
// not run here.
import { describe, expect, it } from 'vitest';
import { STAFF_EXAMPLE } from '../../../packages/site/src/examples/index.ts';
import { renderPage, type SiteData, type SiteDoc } from '../../../packages/site/src/index.ts';
import { testBase } from '../../../packages/site/test/render/read.ts';
import { childEnv, DATABASE, kpi, measure, PLANTS, parseArgs } from '../sites/kws26.mjs';
import { canBeHad, differences, judge, SHOWN, saysAsSold } from '../sites/kws26-judge.mjs';
import { AWAY, LANES, SEED, turnsOf, VISITS } from '../sites/kws26-plan.mjs';
import { readMoney, readPlans } from '../sites/kws26-read.mjs';
import { KINDS, type Slot, soldBy } from '../sites/kws26-world.ts';

// ---------- the reader ----------

const LINK = 'https://app.erp.test/signup?plan=a';
/** A page with one card that says these lines. */
const pageOf = (lines: string[], { language = 'en', outside = '' } = {}) =>
  `<!doctype html><html lang="${language}"><head><title>€9.00</title></head><body><main>${outside}<ul>
   <li><div><h3><bdi>Plan A</bdi></h3></div><div>${lines.map((l) => `<p>${l}</p>`).join('')}
   <p><a href="${LINK}&amp;seats=2"><span>Start</span></a></p></div></li></ul></main></body></html>`;
const PAID = ['<span>€9.00</span> <span>per user and month</span>', 'Tax is included.'];
const NO_PRICE = 'Signup shows the price before you confirm anything.';

describe('the amount a visitor reads', () => {
  it.each([
    ['en', '€0.05', 5, 'eur'],
    ['en', '$1,234,567.89', 123_456_789, 'usd'],
    ['en', 'SEK 1,249.00', 124_900, 'sek'],
    ['en', '¥14,800', 14_800, 'jpy'],
    ['en', 'KWD 1,012.340', 1_012_340, 'kwd'],
    ['en', 'HUF 990', 990, 'huf'],
    ['sv', '0,05 €', 5, 'eur'],
    ['sv', '1 234 567,89 US$', 123_456_789, 'usd'],
    ['sv', '1 249,00 kr', 124_900, 'sek'],
    ['sv', '14 800 JPY', 14_800, 'jpy'],
    ['sv', '1 012,340 KWD', 1_012_340, 'kwd'],
    ['sv', '990 HUF', 990, 'huf'],
  ] as const)('%s: %s', (language, text, amount, currency) => {
    expect(readMoney(text, language)).toEqual({ amount, currency });
  });

  it.each([
    ['en', '€9'],
    ['en', '€9.0'],
    ['en', '€1249.00'],
    ['en', '€12,49.00'],
    ['en', '¥14,800.00'],
    ['en', 'KWD 1.00'],
    ['en', '9,00 €'],
    ['en', '9.00'],
    ['en', 'A$9.00'],
    ['sv', '€9.00'],
    ['sv', '9.00 €'],
    ['sv', '9,00 $'],
    ['sv', '9,00 Nkr'],
  ] as const)('%s: "%s" is not written right', (language, text) => {
    expect(() => readMoney(text, language)).toThrow();
  });
});

describe('the page a visitor reads', () => {
  it('a card with its price, its offer and its link', () => {
    const lines = ['Free for 14 days.', 'A card is needed.', ...PAID];
    expect(readPlans(pageOf(lines), 'en')).toEqual({
      cards: [
        {
          name: 'Plan A',
          price: { amount: 900, currency: 'eur', interval: 'month', tax: 'inclusive' },
          days: 14,
          card: true,
          link: `${LINK}&seats=2`,
        },
      ],
      prices: 1,
      problems: [],
    });
  });

  it('a card without a price and without an offer', () => {
    const { cards, prices, problems } = readPlans(pageOf([NO_PRICE]), 'en');
    expect(cards).toMatchObject([{ price: null, days: null, card: null }]);
    expect([prices, problems]).toEqual([0, []]);
  });

  it.each([
    ['no tax', [PAID[0] as string]],
    ['two prices', [...PAID, PAID[0] as string]],
    ['no price, and no word of it', []],
    ['a price, and that there is none', [...PAID, NO_PRICE]],
    ['days without a word of the card', ['Free for 14 days.', ...PAID]],
    ['a word of the card without days', ['A card is needed.', ...PAID]],
    ['a tax without a price', [NO_PRICE, 'Tax is included.']],
    ['a price it cannot read', ['€9 per user and month', 'Tax is included.']],
  ])('%s: a problem, and no card', (_, lines) => {
    const { cards, problems } = readPlans(pageOf(lines), 'en');
    expect(cards).toEqual([]);
    expect(problems).toHaveLength(1);
  });

  it('a price anywhere else, and a page in another language, are problems', () => {
    for (const outside of ['<p>From €5.00</p>', '<p>Från 5 kr</p>', '<p>CHF 5</p>']) {
      const { prices, problems } = readPlans(pageOf(PAID, { outside }), 'en');
      expect([prices, problems]).toEqual([2, ['2 prices on the page, 1 of them in the plans']]);
    }
    const other = readPlans(pageOf([NO_PRICE], { language: 'sv' }), 'en');
    expect(other.problems).toEqual(['a page in sv']);
  });

  it('a page that shows only the way to signup has no card', () => {
    const html =
      '<html lang="en"><body><a href="https://app.erp.test/signup">Start</a></body></html>';
    expect(readPlans(html, 'en')).toEqual({ cards: [], prices: 0, problems: [] });
  });

  // When the words of the part change, the reader has to learn them: that shows here first.
  it.each(['en', 'sv'] as const)('the real page in %s is understood', (language) => {
    const card = {
      ...{ key: 'plan-a', name: 'Plan A', description: {}, seats: 2, offer: null },
      ...{ after: null, seller: 'Example Ltd', link: { plan: 'plan-a', offer: null, seats: 2 } },
    };
    const offer = {
      ...{ days: 14, cardRequired: true, title: null, description: null, leavesOut: true },
      ...{ seats: 1_000, records: 200, someKinds: true },
    };
    const price = { amount: 124_900, currency: 'sek', interval: 'month', tax: 'exclusive' };
    const yearly = { amount: 1_480, currency: 'jpy', interval: 'year', tax: 'inclusive' };
    const cards = [
      { ...card, price, offer, after: { kind: 'charged', title: null } },
      { ...card, price: yearly },
      { ...card, price, offer: { ...offer, days: 1, cardRequired: false } },
      { ...card, price: null, offer: { ...offer, days: null, cardRequired: false } },
    ];
    const html = renderPage({
      doc: STAFF_EXAMPLE.doc as SiteDoc,
      pageKey: 'plans',
      language,
      data: { 'plans-all': { 'plans.current': { cards } } } as SiteData,
      base: { ...testBase(), signup: () => LINK },
    });
    const told = { name: 'Plan A', link: LINK };
    expect(readPlans(html, language)).toEqual({
      cards: [
        { ...told, price, days: 14, card: true },
        { ...told, price: yearly, days: null, card: null },
        { ...told, price, days: 1, card: false },
        { ...told, price: null, days: 'endless', card: false },
      ],
      prices: 3,
      problems: [],
    });
  });
});

// ---------- what differs ----------

describe('the card beside the answer of signup', () => {
  const price = { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' };
  const card = { name: 'Plan A', price, days: 14, card: true, link: LINK };
  const offer = { days: 14, cardRequired: true };
  const answer = (over: object = {}) => ({
    status: 200,
    data: { plan: { name: 'Plan A' }, price, offer, ...over },
  });

  it('the same is no difference; a day, an end and no offer are told apart', () => {
    expect(differences(card, answer())).toEqual([]);
    const endless = { ...card, days: 'endless', card: false };
    const without = { ...card, days: null, card: null };
    const noEnd = answer({ offer: { days: null, cardRequired: false } });
    expect(differences(endless, noEnd)).toEqual([]);
    expect(differences(without, answer({ offer: null }))).toEqual([]);
    expect(differences(without, noEnd)).toEqual(['days', 'card']);
    expect(differences(endless, answer({ offer: null }))).toEqual(['days', 'card']);
  });

  it.each([
    ['amount', { price: { ...price, amount: 901 } }],
    ['currency', { price: { ...price, currency: 'usd' } }],
    ['interval', { price: { ...price, interval: 'year' } }],
    ['tax', { price: { ...price, tax: 'inclusive' } }],
    ['days', { offer: { ...offer, days: 15 } }],
    ['card', { offer: { ...offer, cardRequired: false } }],
    ['plan', { plan: { name: 'Plan B' } }],
    ['amount', { price: null }],
  ])('another %s alone is found', (field, over) => {
    expect(differences(card, answer(over))).toEqual([field]);
  });

  it('a refused link; a price that is missing, unless the site could not read it', () => {
    expect(differences(card, { status: 422, data: {} })).toEqual(['plan']);
    const bare = { ...card, price: null };
    expect(differences(bare, answer())).toEqual(['amount']);
    expect(differences(bare, answer(), true)).toEqual([]);
    expect(differences({ ...bare, days: 7 }, answer(), true)).toEqual(['days']);
    expect(differences(bare, answer({ price: null }))).toEqual([]);
  });
});

describe('the answer of signup beside what staff sell', () => {
  const line = (currency: string, interval: 'month' | 'year', amountMinor: number) => {
    return { line: {}, of: { currency, interval, amountMinor, tax: 'exclusive' } };
  };
  const coded = { id: 'a', open: true, days: 14, card: true, own: null };
  const lines = [line('USD', 'year', 9_000), line('EUR', 'year', 8_000), line('EUR', 'month', 900)];
  const slot = (over: object = {}) =>
    ({ coded, whole: null, byKey: false, lines, sale: 'EUR', ...over }) as unknown as Slot;
  const euros = { amount: 900, currency: 'eur', interval: 'month', tax: 'exclusive' };
  const dollars = { amount: 9_000, currency: 'usd', interval: 'year', tax: 'exclusive' };

  it('the line of the sale currency by the month, or of the currency in use the longest', () => {
    expect(soldBy(slot(), undefined)).toEqual({ price: euros, offer: null, ownPrice: false });
    expect(soldBy(slot({ sale: 'SEK' }), undefined).price).toEqual(dollars);
    expect(soldBy(slot({ lines: [] }), undefined).price).toBeNull();
    expect(soldBy(slot({ lines: [], byKey: true }), undefined).price).toBe('by key');
  });

  it('an offer that is open, with its own price if it has one; never one that is over', () => {
    const offer = { days: 14, cardRequired: true };
    expect(soldBy(slot(), 'a')).toEqual({ price: euros, offer, ownPrice: false });
    const own = { currency: 'USD', interval: 'year', amountMinor: 9_000, tax: 'exclusive' };
    const priced = slot({ coded: { ...coded, own } });
    expect(soldBy(priced, 'a')).toEqual({ price: dollars, offer, ownPrice: true });
    expect(soldBy(slot({ coded: { ...coded, open: false } }), 'a').offer).toBeNull();
  });

  it('the same is right, and each thing alone that is not what staff sell is found', () => {
    const offer = { days: 14, cardRequired: true };
    const sold = { price: euros, offer };
    const answer = { price: euros, offer, seller: 'Example Ltd' };
    expect(saysAsSold(answer, sold)).toBe(true);
    expect(saysAsSold({ price: null, offer: null }, { price: null, offer: null })).toBe(true);
    for (const wrong of [
      ...[{ amount: 901 }, { currency: 'usd' }, { interval: 'year' }, { tax: 'inclusive' }].map(
        (other) => ({ ...answer, price: { ...euros, ...other } }),
      ),
      { ...answer, price: null },
      { ...answer, offer: null },
      { ...answer, offer: { ...offer, days: null } },
      { ...answer, offer: { ...offer, cardRequired: false } },
    ]) {
      expect(saysAsSold(wrong, sold), JSON.stringify(wrong)).toBe(false);
    }
    const byKey = { price: 'by key', offer };
    expect(saysAsSold({ price: euros, offer }, byKey)).toBe(true);
    expect(saysAsSold(answer, byKey)).toBe(false);
    expect(saysAsSold({ price: null, offer }, byKey)).toBe(false);
  });

  it('terms can be had with a price, or with an offer that needs no card and can be sold', () => {
    const free = { cardRequired: false };
    expect(canBeHad({ price: euros, offer: null })).toBe(true);
    expect(canBeHad({ price: null, offer: free })).toBe(true);
    expect(canBeHad({ price: null, offer: null })).toBe(false);
    expect(canBeHad({ price: null, offer: { cardRequired: true } })).toBe(false);
    expect(canBeHad({ price: null, offer: free, unsold: true })).toBe(false);
  });
});

// ---------- the verdict ----------

describe('the verdict', () => {
  const good = {
    ...{
      visits: VISITS,
      priced: 900,
      cards: 2_600,
      prices: 2_400,
      asked: 1_700,
      unread: 0,
      slow: 0,
    },
    met: Object.fromEntries(KINDS.map((kind) => [kind, 1])),
    ...{ people: 170, languages: { en: 500, sv: 500 }, away: { prices: 40 } },
    ...{ changes: { 'new price': 9 }, shown: Object.fromEntries(SHOWN.map((name) => [name, 1])) },
    ...{ different: {}, found: [] as number[], planted: [] as number[] | null, examples: [''] },
  };
  const run = { visits: VISITS, seed: SEED, plant: null, seconds: 60 };

  it('nothing differs: the target is met, and the seed is said', () => {
    const { pass, value, reading, detail } = judge(good, run);
    expect([pass, value]).toEqual([
      true,
      { differences: 0, unread: 0, visits: 1_000, priced: 900 },
    ]);
    expect(reading).toBe('0 differences and 0 prices that could not be read, in 1,000 visits');
    expect(detail).toContain(`seed ${SEED}`);
    // Fewer visits are a trial: the runner records nothing of it.
    const small = { ...good, visits: 200, priced: 180, shown: {} };
    expect(judge(small, { ...run, visits: 200 })).toMatchObject({ pass: true, reading: null });
  });

  it('one difference, or one price that could not be read, is a miss', () => {
    const differs = judge({ ...good, different: { tax: 1 }, found: [7] }, run);
    expect(differs).toMatchObject({ pass: false, value: { differences: 1 } });
    expect(differs.detail).toContain('tax 1');
    const unread = judge({ ...good, unread: 1, found: [7] }, run);
    expect(unread).toMatchObject({ pass: false, value: { differences: 0, unread: 1 } });
  });

  it('a run that did not see what it has to is an error, not a pass', () => {
    expect(judge({ ...good, priced: 600 }, run).pass).toBe(true);
    expect(() => judge({ ...good, priced: 599 }, run)).toThrow('only 599 of 1000 visits');
    expect(() => judge({ ...good, visits: 999 }, run)).toThrow('999 visits');
    for (const name of SHOWN) {
      const shown = { ...good.shown, [name]: 0 };
      expect(() => judge({ ...good, shown }, run)).toThrow(`no page showed: ${name}`);
    }
    // Every kind of change there is, each before a visit with a price.
    expect(KINDS).toHaveLength(13);
    for (const kind of KINDS) {
      const met = { ...good.met, [kind]: 0 };
      expect(() => judge({ ...good, met }, run)).toThrow(`came after: ${kind} (`);
    }
    // A late site shows nothing, and so hides what it would have shown.
    expect(judge({ ...good, slow: 20 }, run).pass).toBe(true);
    expect(() => judge({ ...good, slow: 21 }, run)).toThrow('too slow at 21 of 1000 visits');
  });

  it('a planted fault is a miss that is never recorded, and an error when it was not found', () => {
    const planted = { ...good, different: { days: 2 }, found: [3, 28], planted: [28, 3] };
    const plant = { ...run, plant: 'link' };
    expect(judge(planted, plant)).toMatchObject({ pass: false, reading: null });
    for (const found of [[], [3], [3, 28, 29]]) {
      expect(() => judge({ ...planted, found }, plant)).toThrow('was not found as it was planted');
    }
    // Nothing was planted, so nothing was proven.
    expect(() => judge({ ...good, planted: [] }, plant)).toThrow('0 visits planted');
    const all = { ...run, plant: 'mode' };
    expect(judge({ ...planted, planted: null }, all)).toMatchObject({ pass: false, reading: null });
    expect(() => judge({ ...good, planted: null }, all)).toThrow('all visits planted, 0 found');
  });
});

// ---------- the turns and the command ----------

describe('the turns', () => {
  it.each([0, 1, SEED, 4_294_967_295])(
    'seed %i: 1,000 visits, one turn of ten out of reach',
    (seed) => {
      const turns = turnsOf({ seed });
      expect(turns).toEqual(turnsOf({ seed }));
      const visits = turns.reduce((sum, { lanes, list }) => sum + lanes + (list ? 1 : 0), 0);
      expect(visits).toBe(VISITS);
      const away = turns.flatMap((turn) => (turn.away === null ? [] : [turn.away]));
      expect(new Set(away)).toEqual(new Set(AWAY));
      expect(turns[0]?.away).toBeNull();
      // So many visits can have a price: far more than the 600 there have to be.
      expect(VISITS - away.length * (LANES + 1)).toBeGreaterThan(800);
      expect(turns.filter(({ list, away: out }) => list && out === null).length).toBeGreaterThan(5);
    },
  );

  it('another seed has other turns, another number of visits is met as well', () => {
    expect(turnsOf({ seed: 1 })).not.toEqual(turnsOf({ seed: 2 }));
    for (const visits of [100, 101, 109, 999]) {
      const turns = turnsOf({ visits, seed: SEED });
      expect(turns.reduce((sum, { lanes, list }) => sum + lanes + Number(list), 0)).toBe(visits);
    }
  });
});

describe('the command', () => {
  it('takes a seed, a number of visits and a fault, and refuses anything else', async () => {
    expect(kpi.id).toBe('KWS26');
    expect(parseArgs(['--only', 'KWS26', '--gate'])).toEqual({
      visits: 1_000,
      seed: SEED,
      plant: null,
    });
    for (const plant of PLANTS) {
      const argv = ['--seed', '7', '--visits', '300', '--plant', plant];
      expect(parseArgs(argv)).toEqual({ visits: 300, seed: 7, plant });
    }
    for (const argv of [
      ['--seed', 'x'],
      ['--seed', '-1'],
      ['--seed'],
      ['--visits', '99'],
      ['--visits', '1001'],
      ['--plant'],
      ['--plant', 'other'],
    ]) {
      expect(() => parseArgs(argv), argv.join(' ')).toThrow();
      // Before a database is made.
      await expect(measure({ argv })).rejects.toThrow('takes');
    }
  });

  it('asks its own database only, and no real payment service', () => {
    const env: NodeJS.ProcessEnv = childEnv({
      ...{ PATH: '/bin', STRIPE_SECRET_KEY: 'sk_live_made_up', DEPLOY_MODE: 'test' },
      ...{ PLAN_PRICES_MODE: 'live', CLIENT_PLATFORM_DATABASE_URL: 'postgres://a@db.test/prod' },
      DATABASE_URL: 'postgres://a@db.test/prod',
    });
    const urls = Object.keys(env).filter((name) => name.includes('DATABASE_URL'));
    expect(urls.length).toBeGreaterThan(5);
    for (const name of urls) {
      const url = new URL(env[name] as string);
      expect([url.hostname, url.pathname]).toEqual(['localhost', `/${DATABASE}`]);
    }
    for (const name of ['STRIPE_SECRET_KEY', 'DEPLOY_MODE', 'PLAN_PRICES_MODE']) {
      expect(env).not.toHaveProperty(name);
    }
    expect(env.PATH).toBe('/bin');
  });
});
