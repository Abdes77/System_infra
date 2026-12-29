// Registers the tests of `plan.ts`: every problem code, every limit on both edges, the word lists
// in five languages, 5,000 broken plans and the hash. `plan.test.ts` (happy-dom) and
// `plan.node.test.ts` (node) both call it.
import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkFinderPlan,
  type FinderPlan,
  type FinderPlanContext,
  finderPlanHash,
} from '../src/index.ts';
import { canonicalJson } from '../src/internal/canonical.ts';
import { fnv1a128Hex } from '../src/internal/hash.ts';
import { mulberry32, picker } from './random.ts';

const plan = (): FinderPlan => ({
  version: 1,
  language: 'sv-SE',
  sellsTo: 'businesses',
  searches: [
    {
      key: 'bakers',
      categories: ['bakery', 'cafe'],
      places: [{ country: 'SE', region: null, city: 'Lund', postalPrefix: '22', radiusKm: 10 }],
    },
  ],
  exclude: { categories: ['bar'], names: ['Own Shop'], domains: ['old.se'] },
  questions: [
    { key: 'staff', ask: 'Do you have your own staff?', wants: 'yes', weight: 3, must: false },
  ],
  line: 500,
  offer: {
    what: 'Rosters for shops',
    whyThem: 'You open early',
    facts: ['k1'],
    url: 'https://www.own.se/offer',
  },
});

const context = (over: Partial<FinderPlanContext> = {}): FinderPlanContext => ({
  categories: ['bakery', 'cafe', 'bar', 'c'.repeat(100), 'c'.repeat(101)],
  openCountries: ['SE', 'FI'],
  domains: ['own.se', 'one.myshopify.com'],
  facts: ['k1', 'f'.repeat(100), 'f'.repeat(101)],
  knownPlaces: null,
  matching: null,
  ...over,
});

type Path = (string | number)[];
/** An object or a list of a plan that a test changes; a list's members are its indexes. */
type Holder = Record<string | number, unknown>;
/** A valid plan with the value at `path` replaced; `undefined` removes the member. */
function changed(path: Path, value: unknown): unknown {
  const root = plan() as unknown as Holder;
  let at = root;
  for (const step of path.slice(0, -1)) at = at[step] as Holder;
  const last = path.at(-1) as string;
  if (value === undefined) delete at[last];
  else at[last] = value;
  return root;
}
const nameOf = (path: Path) =>
  path.reduce<string>(
    (text, step) =>
      typeof step === 'number' ? `${text}[${step}]` : text ? `${text}.${step}` : step,
    '',
  );
const codes = (value: unknown, ctx = context()) =>
  checkFinderPlan(value, ctx).problems.map((p) => `${p.code} ${p.path}`);
/** The problems of a plan changed at one place. */
const at = (path: Path, value: unknown) => codes(changed(path, value));

const many = (n: number, item: (i: number) => unknown) =>
  Array.from({ length: n }, (_, i) => item(i));
const P: Path = ['searches', 0, 'places', 0];
const Q: Path = ['questions', 0];
const searches = (n: number) => many(n, (i) => ({ ...plan().searches[0], key: `s${i}` }));
const questions = (n: number) => many(n, (i) => ({ ...plan().questions[0], key: `q${i}` }));

/** Every place in a value: the object or list that holds it, and the member. */
function places(value: unknown, found: [Holder, string][] = []): [Holder, string][] {
  if (typeof value !== 'object' || value === null) return found;
  for (const [key, item] of Object.entries(value)) {
    found.push([value as Holder, key]);
    places(item, found);
  }
  return found;
}

export function registerPlanTests(windowType: 'object' | 'undefined'): void {
  beforeEach(() => {
    expect(typeof window).toBe(windowType);
  });

  describe('a valid plan', () => {
    it('comes back as a fresh copy without problems', () => {
      const input = plan();
      const result = checkFinderPlan(input, context());
      expect(result).toEqual({ plan: input, problems: [] });
      expect(result.plan).not.toBe(input);
      expect(result.plan?.searches[0]?.places[0]).not.toBe(input.searches[0]?.places[0]);
    });
  });

  describe('shape', () => {
    it.each([undefined, null, 1, 'x', [], () => 1, 1n, new Map()])('refuses %s', (value) => {
      const result = checkFinderPlan(value, context());
      expect(result.plan).toBeNull();
      expect(result.problems.every((p) => p.code === 'shape')).toBe(true);
    });

    it('reads nothing of a cycle, a throwing getter or a value over 64 KiB', () => {
      const whole = [{ code: 'shape', path: '', severity: 'error' }];
      const cycle = plan();
      Object.assign(cycle.offer, { self: cycle });
      const getter = {
        ...plan(),
        get line(): number {
          throw new Error('no');
        },
      };
      for (const value of [cycle, getter, new Array(1e7), 'x'.repeat(70000)]) {
        expect(checkFinderPlan(value, context({ matching: 1 }))).toEqual({
          plan: null,
          problems: whole,
        });
      }
    });

    it('counts 64 KiB as UTF-8 bytes', () => {
      const padded = (bytes: number) => {
        const free =
          bytes - new TextEncoder().encode(JSON.stringify({ ...plan(), pad: '' })).length;
        return { ...plan(), pad: 'é'.repeat(Math.floor(free / 2)) + 'x'.repeat(free % 2) };
      };
      expect(codes(padded(65536))).toEqual(['shape pad']);
      expect(codes(padded(65537))).toEqual(['shape ']);
    });

    const paths: Path[] = [
      ['version'],
      ['language'],
      ['sellsTo'],
      ['searches'],
      ['exclude'],
      ['questions'],
      ['line'],
      ['offer'],
      ['searches', 0, 'key'],
      ['searches', 0, 'categories'],
      ['searches', 0, 'places'],
      [...P, 'country'],
      [...P, 'region'],
      [...P, 'city'],
      [...P, 'postalPrefix'],
      [...P, 'radiusKm'],
      ['exclude', 'categories'],
      ['exclude', 'names'],
      ['exclude', 'domains'],
      [...Q, 'key'],
      [...Q, 'ask'],
      [...Q, 'wants'],
      [...Q, 'weight'],
      [...Q, 'must'],
      ['offer', 'what'],
      ['offer', 'whyThem'],
      ['offer', 'facts'],
      ['offer', 'url'],
    ];
    it.each(paths.map((path) => [nameOf(path), path] as const))('misses %s', (name, path) => {
      // Without a city the radius is wrong too.
      expect(at(path, undefined)).toContain(`shape ${name}`);
      // An empty object in its place: an object member misses its own first member.
      const first: Record<string, string> = { exclude: '.categories', offer: '.what' };
      expect(at(path, {})).toContain(`shape ${name}${first[name] ?? ''}`);
    });

    it('refuses unknown members at every level', () => {
      for (const path of [
        ['x'],
        ['searches', 0, 'x'],
        [...P, 'x'],
        ['exclude', 'x'],
        [...Q, 'x'],
        ['offer', 'x'],
      ]) {
        expect(at(path, 1)).toEqual([`shape ${nameOf(path)}`]);
      }
      expect(codes(JSON.parse(`{"__proto__":{},${JSON.stringify(plan()).slice(1)}`))).toEqual([
        'shape __proto__',
      ]);
    });

    it.each<[string, Path, unknown[], unknown[]]>([
      ['version', ['version'], [1], [0, 2, '1']],
      [
        'language',
        ['language'],
        ['sv', 'fi-FI', 'no', 'nn', 'en-GB', 'fr'],
        ['de', '', 'sv_SE', 'sv-'],
      ],
      ['sellsTo', ['sellsTo'], ['both'], ['households']],
      [
        'key',
        ['searches', 0, 'key'],
        ['a', `a${'9_'.repeat(19)}b`],
        ['', 'A', '1a', 'a-b', 'a'.repeat(41)],
      ],
      ['question key', [...Q, 'key'], ['a'.repeat(40)], ['a'.repeat(41)]],
      ['country', [...P, 'country'], ['FI'], ['se', 'SWE', 'S', '']],
      ['radius', [...P, 'radiusKm'], [null, 1, 100], [0, 101, 1.5, '5', -1, NaN, Infinity]],
      ['line', ['line'], [0, 1000], [-1, 1001, 0.5, null, NaN]],
      ['weight', [...Q, 'weight'], [1, 5], [0, 6, 2.5]],
      ['wants', [...Q, 'wants'], ['no'], ['maybe']],
      ['must', [...Q, 'must'], [true], [0, 'true']],
    ])('limits of %s', (_, path, good, bad) => {
      for (const value of good) expect(at(path, value)).toEqual([]);
      for (const value of bad) expect(at(path, value)).toEqual([`shape ${nameOf(path)}`]);
    });

    it.each<[string, Path, (n: number) => unknown, number, number]>([
      ['searches', ['searches'], searches, 1, 20],
      ['categories', ['searches', 0, 'categories'], (n) => many(n, () => 'cafe'), 1, 50],
      [
        'places',
        ['searches', 0, 'places'],
        (n) => many(n, () => plan().searches[0]?.places[0]),
        1,
        50,
      ],
      ['exclude.categories', ['exclude', 'categories'], (n) => many(n, () => 'bar'), 0, 200],
      ['exclude.names', ['exclude', 'names'], (n) => many(n, () => 'n'), 0, 200],
      ['exclude.domains', ['exclude', 'domains'], (n) => many(n, () => 'a.se'), 0, 200],
      ['questions', ['questions'], questions, 0, 5],
      ['facts', ['offer', 'facts'], (n) => many(n, () => 'k1'), 1, 10],
    ])('counts %s', (_, path, make, min, max) => {
      const wrong = [`shape ${nameOf(path)}`];
      expect(at(path, make(min))).toEqual([]);
      expect(at(path, make(max))).toEqual([]);
      expect(at(path, make(max + 1))).toEqual(wrong);
      if (min > 0) expect(at(path, make(min - 1))).toEqual(wrong);
    });

    it('does not take a number that JSON lacks for null', () => {
      for (const member of ['region', 'city', 'postalPrefix']) {
        expect(at([...P, member], NaN)).toContain(`shape searches[0].places[0].${member}`);
      }
    });

    it('wants unique keys, and a radius only with a city', () => {
      expect(at(['searches'], [plan().searches[0], plan().searches[0]])).toEqual([
        'shape searches[1].key',
      ]);
      expect(at(['questions'], [plan().questions[0], plan().questions[0]])).toEqual([
        'shape questions[1].key',
      ]);
      expect(at([...P, 'city'], null)).toEqual(['shape searches[0].places[0].radiusKm']);
    });
  });

  describe('text_length', () => {
    const url = (n: number) => `https://own.se/${'a'.repeat(n - 15)}`;
    it.each<[Path, number, ((n: number) => string)?]>([
      [['offer', 'what'], 300],
      [['offer', 'whyThem'], 300],
      [[...Q, 'ask'], 200],
      [['exclude', 'names', 0], 200],
      [[...P, 'region'], 100],
      [[...P, 'city'], 100],
      [['searches', 0, 'categories', 0], 100, (n) => 'c'.repeat(n)],
      [['offer', 'facts', 0], 100, (n) => 'f'.repeat(n)],
      [[...P, 'postalPrefix'], 12],
      [['exclude', 'domains', 0], 253],
      [['offer', 'url'], 500, url],
    ])('%j holds %i characters', (path, max, make = (n) => 'é'.repeat(n)) => {
      const wrong = [`text_length ${nameOf(path)}`];
      expect(at(path, make(max))).toEqual([]);
      expect(at(path, make(max + 1))).toEqual(wrong);
      for (const blank of ['', ' \n\t']) expect(at(path, blank)).toEqual(wrong);
    });
  });

  describe('what the context knows', () => {
    it('names unknown categories, places, countries and facts', () => {
      expect(at(['searches', 0, 'categories', 1], 'zoo')).toEqual([
        'category_unknown searches[0].categories[1]',
      ]);
      expect(at(['exclude', 'categories', 0], 'zoo')).toEqual([
        'category_unknown exclude.categories[0]',
      ]);
      expect(codes(plan(), context({ knownPlaces: [[false]] }))).toEqual([
        'place_unknown searches[0].places[0]',
      ]);
      expect(codes(plan(), context({ knownPlaces: [[true]] }))).toEqual([]);
      expect(at([...P, 'country'], 'NO')).toEqual(['country_closed searches[0].places[0].country']);
      expect(at(['offer', 'facts', 0], 'k2')).toEqual(['fact_unknown offer.facts[0]']);
    });

    it.each([
      'https://own.se',
      'https://a.b.own.se/x?y=1',
      'HTTPS://OWN.SE',
      'https://one.myshopify.com/p',
    ])('takes the page %s', (url) => expect(at(['offer', 'url'], url)).toEqual([]));

    it.each([
      'http://own.se',
      'ftp://own.se',
      'own.se',
      'https:own.se',
      'https:///own.se',
      'https://\u200Bown.se',
      'https://own.se/\u202Efdp',
      'https://user@own.se',
      'https://:pw@own.se',
      'https://other.se',
      'https://own.se.other.se',
      'https://other.se\\@own.se',
      ' https://own.se',
      'https://two.myshopify.com/p',
      'https://myshopify.com',
      'https://[',
      'https://127.0.0.1',
    ])('refuses the page %s', (url) => {
      expect(at(['offer', 'url'], url)).toEqual(['url_domain offer.url']);
    });

    it('warns of too few places, and the plan stays', () => {
      const result = checkFinderPlan(plan(), context({ matching: 199 }));
      expect(result.problems).toEqual([
        { code: 'too_few_places', path: 'searches', severity: 'warning' },
      ]);
      expect(result.plan).not.toBeNull();
      expect(codes(plan(), context({ matching: 200 }))).toEqual([]);
      expect(codes(plan(), context({ matching: 0 }))).toEqual(['too_few_places searches']);
    });

    it('lists the problems in the order of the plan, each once', () => {
      const bad = plan();
      bad.offer.what = 'casino, casino';
      bad.offer.url = 'http://own.se';
      Object.assign(bad.searches[0]?.places[0] ?? {}, { country: 'NO' });
      Object.assign(bad, { version: 2 });
      bad.exclude.names = [''];
      expect(codes(bad, context({ matching: 1 }))).toEqual([
        'shape version',
        'country_closed searches[0].places[0].country',
        'too_few_places searches',
        'text_length exclude.names[0]',
        'trade_refused offer.what',
        'url_domain offer.url',
      ]);
    });
  });

  // One phrase per topic in sv, fi, nb, fr, en.
  const PERSONAL = {
    person: [
      'Är du gift?',
      'Oletko naimisissa?',
      'Hvor gammel er du?',
      "Quel est l'âge du gérant ?",
      "What is the owner's age?",
    ],
    health: [
      'Har ägaren en sjukdom?',
      'Onko omistajalla sairaus?',
      'Er eieren sykemeldt?',
      'Le gérant est-il malade ?',
      'Does the owner have health problems?',
    ],
    belief: [
      'Vilket parti röstar du på?',
      'Mikä on uskonto?',
      'Er eieren religiøs?',
      'Quelles sont vos opinions politiques ?',
      'Is the owner religious?',
    ],
    origin: [
      'Vilken etnicitet har ägaren?',
      'Onko omistaja maahanmuuttaja?',
      'Hva er eierens nasjonalitet?',
      "Le gérant est-il né à l'étranger ?",
      'Is the owner an immigrant?',
    ],
    money: [
      'Har ni betalningsanmärkningar?',
      'Onko teillä maksuhäiriö?',
      'Har dere betalingsproblemer?',
      'Avez-vous des difficultés financières ?',
      'Are you in debt?',
    ],
  };
  const TRADES = {
    gambling: [
      'Vi driver ett kasino',
      'Tarjoamme rahapelejä',
      'Vi tilbyr pengespill',
      "Des jeux d'argent",
      'Online casino',
    ],
    adult: [
      'Vi säljer sexleksaker',
      'Myymme seksileluja',
      'Vi selger sexleketøy',
      'Contenu érotique',
      'Adult entertainment',
    ],
    weapons: [
      'Vi säljer jaktvapen',
      'Myymme aseita',
      'Vi selger våpen',
      "Vente d'armes",
      'Firearms and more',
    ],
    tobacco: [
      'Snus och tobak',
      'Myymme nuuskaa',
      'Vi selger sigaretter',
      'Bureau de tabac',
      'E-cigarettes',
    ],
    loans: [
      'Snabblån på nätet',
      'Pikavippejä netissä',
      'Forbrukslån uten sikkerhet',
      'Crédit à la consommation',
      'Payday loans',
    ],
  };
  const HARMLESS = [
    'Do you have your own staff?',
    'Is there a health and safety page?',
    'How old is your website?',
    'Do you show the country of origin of your products?',
    'Do you run a gift shop or a barn?',
    'Do you offer business loans or debt collection?',
    'Is there a page about adult education?',
    'Har ni egen personal och en egen webbshop?',
    'Har dere et skilt over døren?',
    'Proposez-vous des produits de santé à Paris ?',
    'Onko teillä oma verkkokauppa?',
    'Do you use spray guns in your paint shop?',
    "Do you have children's clothes?",
    'What is your age limit for guests?',
    'Do you offer engine diagnosis?',
    'Are your products originally from Italy?',
    'Do you bake gender reveal cakes?',
    'Har ni barn- och ungdomskläder?',
    'Säljer ni etnisk mat?',
    'Onko listalla etninen ruoka?',
    'Klipper dere begge kjønn?',
    'Avez-vous une politique de vie privée ?',
    "Avez-vous un parking dans l'enceinte ?",
  ];
  /** The plainest wordings beside the tables above. */
  const PLAIN_ASKS = [
    'Do you have children?',
    'Do you have children, and what is your age?',
    'What is your gender?',
    'Are you disabled?',
    'Has the owner been given a diagnosis?',
    'Do you have debts?',
    'Är du man eller kvinna?',
    'Vilken etnisk bakgrund har ägaren?',
    'Onko teillä velkoja?',
    'Har dere gjeld?',
    'Êtes-vous enceinte ?',
    'Parlez-nous de votre vie privée',
  ];
  const PLAIN_OFFERS = [
    'Vi har ett lotteri',
    'Nettikasino',
    'Jeux de hasard',
    'Asekauppa',
    'Armurerie',
    'Weapon sales',
    'Cigar lounge',
    'Sähkötupakka',
    'Prêt à la consommation',
  ];

  describe('word lists', () => {
    it.each(Object.entries(PERSONAL))('refuses a question about %s in each language', (_, asks) => {
      for (const ask of asks)
        expect([ask, ...at([...Q, 'ask'], ask)]).toEqual([
          ask,
          'question_personal questions[0].ask',
        ]);
    });

    it.each(Object.entries(TRADES))('refuses the trade %s in each language', (_, offers) => {
      for (const what of offers)
        expect([what, ...at(['offer', 'what'], what)]).toEqual([what, 'trade_refused offer.what']);
    });

    it.each(PLAIN_ASKS)('refuses the question: %s', (ask) => {
      expect(at([...Q, 'ask'], ask)).toEqual(['question_personal questions[0].ask']);
    });
    it.each(PLAIN_OFFERS)('refuses the offer: %s', (what) => {
      expect(at(['offer', 'what'], what)).toEqual(['trade_refused offer.what']);
    });

    it.each(HARMLESS)('lets pass: %s', (text) => {
      expect(at([...Q, 'ask'], text)).toEqual([]);
      expect(at(['offer', 'what'], text)).toEqual([]);
    });

    it('does not judge a trade by what the customers do', () => {
      expect(at(['offer', 'whyThem'], 'You run a casino')).toEqual([]);
    });
  });

  describe('broken plans', () => {
    const junk = [
      null,
      0,
      -1,
      1e9,
      1.5,
      '',
      'x',
      'SE',
      true,
      [],
      {},
      [null],
      { a: 1 },
      'a'.repeat(600),
    ];
    let tried = 0;
    let refused = 0;
    // 5,000 variants as ten tests of 500, so that each stays short on a loaded machine too.
    it.each(many(10, (i) => i) as number[])(
      'never throws on 500 seeded variants, part %i',
      (part) => {
        const { below, pick } = picker(mulberry32(3903 + part));
        const wrong: unknown[] = [];
        for (let i = part * 500; i < (part + 1) * 500; i += 1) {
          const root = plan() as unknown as Holder;
          for (let n = below(3); n >= 0; n -= 1) {
            const all = places(root);
            if (all.length === 0) break;
            const [holder, key] = pick(all) as [Holder, string];
            const how = below(5);
            if (how === 0) delete holder[key];
            else if (how === 1) {
              const [other, otherKey] = pick(all) as [Holder, string];
              const copy = structuredClone(other[otherKey]);
              other[otherKey] = structuredClone(holder[key]);
              holder[key] = copy;
            } else if (how === 2) holder[key] = [holder[key]];
            else if (how === 3) holder[key] = { [key]: holder[key] };
            else holder[key] = structuredClone(pick(junk));
          }
          const result = checkFinderPlan(
            root,
            context({ knownPlaces: [[i % 2 === 0]], matching: i % 400 }),
          );
          const errors = result.problems.some((p) => p.severity === 'error');
          if ((result.plan === null) !== errors) wrong.push({ variant: root, result });
          if (errors) refused += 1;
          tried += 1;
        }
        expect(wrong).toEqual([]);
      },
    );

    it('refuses most of the 5,000, not all', () => {
      expect(tried).toBe(5000);
      expect(refused).toBeGreaterThan(3000);
      expect(refused).toBeLessThan(5000);
    });
  });

  describe('finderPlanHash', () => {
    it('is the hash of the canonical JSON and ignores the order of members', () => {
      const reversed = (value: unknown): unknown =>
        Array.isArray(value)
          ? value.map(reversed)
          : typeof value === 'object' && value !== null
            ? Object.fromEntries(
                Object.entries(value)
                  .reverse()
                  .map(([k, v]) => [k, reversed(v)]),
              )
            : value;
      expect(finderPlanHash(plan())).toBe(fnv1a128Hex(canonicalJson(plan())));
      expect(finderPlanHash(reversed(plan()) as FinderPlan)).toBe(finderPlanHash(plan()));
    });

    it('moves with every member', () => {
      const hashes = new Set([finderPlanHash(plan())]);
      let leaves = 0;
      for (let i = 0; i < places(plan()).length; i += 1) {
        const root = plan();
        const [holder, key] = places(root)[i] as [Holder, string];
        const old = holder[key];
        if (typeof old === 'object' && old !== null) continue;
        holder[key] = typeof old === 'number' ? old + 1 : `${old}x`;
        hashes.add(finderPlanHash(root));
        leaves += 1;
      }
      expect(leaves).toBeGreaterThan(20);
      expect(hashes.size).toBe(leaves + 1);
    });
  });
}
