// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { STAFF_EXAMPLE } from '../../src/examples/index.ts';
import {
  checkSite,
  plansCurrentSchema,
  renderPage,
  type SiteData,
  type SiteDoc,
} from '../../src/index.ts';
import type { PlanCard } from '../../src/parts/plans/current.ts';
import type { PlansContent } from '../../src/parts/plans/index.tsx';
import { plans } from '../../src/parts/plans/index.tsx';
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
import { empties, longest } from '../support/part-page.ts';
import { intrusions } from '../support/read-page.ts';

const LANGUAGES = ['en', 'sv', 'ar'] as const;
type Language = (typeof LANGUAGES)[number];

const text = (word: string) => ({ en: `${word} en`, sv: `${word} sv`, ar: `${word} ar` });
const content: PlansContent = {
  title: text('Title'),
  text: text('Lead'),
  items: [],
  action: text('Start'),
  note: text('Note'),
};

type Offer = NonNullable<PlanCard['offer']>;
const OFFER: Offer = {
  days: 14,
  cardRequired: false,
  title: null,
  description: null,
  leavesOut: false,
  seats: null,
  records: null,
  someKinds: false,
};
const PRICE = { amount: 1250, currency: 'EUR', interval: 'month', tax: 'exclusive' } as const;
const CARD: PlanCard = {
  key: 'plan-a',
  name: 'Plan A',
  description: {},
  seats: 1,
  price: PRICE,
  offer: null,
  after: null,
  seller: null,
  link: { plan: 'plan-a', offer: null, seats: 1 },
};

function docOf(of: PlansContent, variant: string, languages: readonly string[]): SiteDoc {
  const { doc } = STAFF_EXAMPLE;
  const [home] = doc.pages;
  if (home === undefined) throw new Error('no page');
  const section = { id: 's1', part: 'plans', variant, content: of, facts: [] };
  const page = { ...home, title: text('Page'), description: text('Of it'), sections: [section] };
  return { ...doc, languages, nav: [], footer: [], pages: [page] };
}

interface Given {
  language?: string;
  languages?: readonly string[];
  variant?: string;
  of?: PlansContent;
  signup?: boolean;
}
/** The section with this value of the loader; `undefined`: the loader gave none. */
function shown(value: unknown, given: Given = {}): { html: string; section: Element } {
  const { language = 'en', languages = LANGUAGES, variant = 'cards', of = content } = given;
  const base = testBase(given.signup === false ? { signup: () => null } : {});
  const doc = docOf(of, variant, languages);
  const data: SiteData = value === undefined ? {} : { s1: { 'plans.current': value } };
  const html = renderPage({ doc, pageKey: 'home', language, data, base });
  const [section] = byClass('part-plans', one('main', read(html)));
  if (section === undefined) throw new Error('the section is not in the page');
  // Whatever is shown: no element without words, and no address but those the server made.
  expect(empties(section)).toEqual([]);
  expect(intrusions(html, { base, doc, data, twin: html })).toEqual([]);
  return { html, section };
}
/** What the one card says, line by line, without the direction marks `Intl` puts beside a number. */
function said(card: PlanCard, language: Language = 'en'): string[] {
  const { section } = shown({ cards: [card] }, { language });
  const [list] = byClass('items', section);
  if (list === undefined) throw new Error('no cards');
  return all('*', list)
    .filter(
      (e) => ['h3', 'h4', 'p'].includes(e.name) || (e.parent as Element).attribs.class === 'facts',
    )
    .map((e) => plain(words(e)));
}
const plain = (value: string) => value.replace(/[\u200e\u200f]/g, '').replace(/\s+/g, ' ');

describe('the price', () => {
  it.each([
    ['en', '€12.50 per user and month', 'Tax is added where it applies.'],
    ['sv', '12,50 € per användare och månad', 'Skatt tillkommer där den gäller.'],
    ['ar', '12.50 € لكل مستخدم شهريًا', 'تضاف الضريبة حيثما تنطبق.'],
  ] as const)('in %s: a month, tax added', (language, price, tax) => {
    const lines = said(CARD, language);
    expect(lines).toContain(price);
    expect(lines).toContain(tax);
  });

  it.each([
    ['en', 'SEK 2,490.00 per user and year', 'Tax is included.'],
    ['sv', '2 490,00 kr per användare och år', 'Skatt ingår.'],
    ['ar', '2,490.00 SEK لكل مستخدم سنويًا', 'السعر شامل الضريبة.'],
  ] as const)('in %s: a year, tax included', (language, price, tax) => {
    const inclusive = { amount: 249000, currency: 'SEK', interval: 'year', tax: 'inclusive' };
    const lines = said({ ...CARD, price: inclusive as PlanCard['price'] }, language);
    expect(lines).toContain(price);
    expect(lines).toContain(tax);
  });

  it.each([
    ['JPY', 1250, '¥1,250 '],
    ['KWD', 1250, 'KWD 1.250 '],
    ['RSD', 1250, 'RSD 12.50 '],
    ['eur', 5, '€0.05 '],
    ['EUR', 1, '€0.01 '],
    // Divided by a hundred as a number this would be another amount.
    ['EUR', Number.MAX_SAFE_INTEGER, '€90,071,992,547,409.91 '],
  ])('has the digits of our own list, exactly: %s %d', (currency, amount, start) => {
    const line = said({ ...CARD, price: { ...PRICE, currency, amount } }).find((l) =>
      l.endsWith('per user and month'),
    );
    expect(line).toBe(`${start}per user and month`);
  });

  it('is for one user, never a total, and the users of the link are said', () => {
    const many = { ...CARD, seats: 3, link: { ...CARD.link, seats: 3 } };
    for (const [language, line] of [
      ['en', 'Users filled in at signup: 3.'],
      ['sv', 'Antal användare som är ifyllt vid registreringen: 3.'],
      ['ar', 'عدد المستخدمين المدخل عند التسجيل: 3.'],
    ] as const) {
      const lines = said(many, language);
      expect(lines).toContain(line);
      expect(lines.join('\n')).not.toMatch(/37[.,]50/);
      expect(said(CARD, language)).not.toContain(line.replace('3', '1'));
    }
  });
});

const NO_PRICE = {
  en: 'Signup shows the price before you confirm anything.',
  sv: 'Priset visas vid registreringen innan du bekräftar något.',
  ar: 'يظهر السعر عند التسجيل قبل أن تؤكد أي شيء.',
};
const CHARGED = {
  en: 'The price is charged by itself.',
  sv: 'Priset debiteras automatiskt.',
  ar: 'يُخصم السعر تلقائيًا.',
};
const AFTER_CHARGED = {
  en: 'Nothing is charged before the free period ends. Then the price is charged by itself.',
  sv: 'Inget debiteras innan gratisperioden är slut. Därefter debiteras priset automatiskt.',
  ar: 'لا يُخصم شيء قبل انتهاء الفترة المجانية، وبعدها يُخصم السعر تلقائيًا.',
};
const NO_FREE_DAYS = {
  en: 'No free period: payment starts when you sign up.',
  sv: 'Ingen gratisperiod: betalningen börjar när du registrerar dig.',
  ar: 'لا توجد فترة مجانية: يبدأ الدفع عند التسجيل.',
};
const FREE = { en: 'Free for 14 days.', sv: 'Gratis i 14 dygn.', ar: 'مجانًا لمدة 14 يومًا.' };
const NO_CARD = {
  en: 'No card is needed.',
  sv: 'Inget betalkort behövs.',
  ar: 'لا حاجة إلى بطاقة دفع.',
};
const WITH_CARD = {
  en: 'A card is needed.',
  sv: 'Ett betalkort behövs.',
  ar: 'يلزم وجود بطاقة دفع.',
};
const NO_END = {
  en: 'This offer has no end.',
  sv: 'Erbjudandet har inget slut.',
  ar: 'هذا العرض ليس له نهاية.',
};
const LATER = {
  en: 'If you buy the plan later:',
  sv: 'Om du köper planen senare:',
  ar: 'إذا اشتريت الخطة لاحقًا:',
};
const READ_ONLY = {
  en: 'If nothing is paid when the free period ends, the workspace turns read-only and later closes. Your data is not deleted by that.',
  sv: 'Om inget är betalt när gratisperioden är slut blir arbetsytan skrivskyddad och stängs senare. Dina data raderas inte av det.',
  ar: 'إذا لم يُدفع شيء عند انتهاء الفترة المجانية، تصبح مساحة العمل للقراءة فقط ثم تُغلق لاحقًا. ولا تُحذف بياناتك بسبب ذلك.',
};
const OTHER = {
  en: 'After that other conditions apply, which this page cannot describe.',
  sv: 'Därefter gäller andra villkor, som den här sidan inte kan beskriva.',
  ar: 'بعد ذلك تسري شروط أخرى لا يمكن لهذه الصفحة وصفها.',
};

describe.each(LANGUAGES)('an offer in %s', (language) => {
  const offered = (offer: Partial<Offer>, more: Partial<PlanCard> = {}) =>
    said({ ...CARD, offer: { ...OFFER, ...offer }, ...more }, language);

  it('with days and without a card, and what follows when nothing is paid', () => {
    const lines = offered({}, { after: { kind: 'read_only', title: null } });
    for (const line of [FREE, NO_CARD, READ_ONLY]) expect(lines).toContain(line[language]);
    for (const line of [LATER, NO_FREE_DAYS, NO_END]) expect(lines).not.toContain(line[language]);
  });

  it('with a card: the price is charged after the days, or at once without an end', () => {
    const after = { kind: 'charged', title: null };
    const ends = offered({ cardRequired: true }, { after });
    for (const line of [FREE, WITH_CARD, AFTER_CHARGED]) expect(ends).toContain(line[language]);
    const endless = offered({ cardRequired: true, days: null }, { after });
    for (const line of [NO_END, WITH_CARD, CHARGED]) expect(endless).toContain(line[language]);
    expect(endless).not.toContain(LATER[language]);
  });

  it('without an end and a card: the price is that of a later purchase, and nothing follows', () => {
    // As signup, which says nothing of what follows here, whatever the value holds.
    for (const after of [null, { kind: 'charged', title: null }]) {
      const lines = offered({ days: null }, { after });
      for (const line of [NO_END, NO_CARD, LATER]) expect(lines).toContain(line[language]);
      expect(lines.indexOf(LATER[language]) + 1).toBe(
        lines.findIndex((line) => /12[.,]50/.test(line)),
      );
      for (const line of [CHARGED, AFTER_CHARGED]) expect(lines).not.toContain(line[language]);
    }
  });

  it('its limits, and that parts are left out', () => {
    const limits = {
      en: ['Users: at most 5.', 'Records: at most 1,000.'],
      sv: ['Användare: högst 5.', 'Poster: högst 1 000.'],
      ar: ['المستخدمون: 5 كحد أقصى.', 'السجلات: 1,000 كحد أقصى.'],
    }[language];
    const others = {
      en: [
        'Only some kinds of record can be added while this offer runs.',
        'Some parts of the plan are left out. Signup names them before you confirm anything.',
      ],
      sv: [
        'Bara vissa slags poster kan läggas till medan erbjudandet gäller.',
        'Vissa delar av planen ingår inte. De anges vid registreringen innan du bekräftar något.',
      ],
      ar: [
        'يمكن إضافة بعض أنواع السجلات فقط أثناء سريان هذا العرض.',
        'لا يشمل العرض بعض أجزاء الخطة، وتُذكر عند التسجيل قبل أن تؤكد أي شيء.',
      ],
    }[language];
    const lines = offered({ seats: 5, records: 1000, someKinds: true, leavesOut: true });
    for (const line of [...limits, ...others]) expect(lines).toContain(line);
    const without = offered({});
    for (const line of others) expect(without).not.toContain(line);
    expect(without).toHaveLength(lines.length - 4);
  });

  it('the offer that follows by its title, and a rule nobody knows as such', () => {
    const next = offered({}, { after: { kind: 'next_offer', title: text('Small') } });
    const line = {
      en: 'When this offer ends you can go on with Small en.',
      sv: 'När erbjudandet är slut kan du fortsätta med Small sv.',
      ar: 'عند انتهاء هذا العرض يمكنك المتابعة مع Small ar.',
    }[language];
    expect(next).toContain(line);
    for (const kind of ['next_offer', 'something', 'constructor']) {
      expect(offered({}, { after: { kind, title: null } })).toContain(OTHER[language]);
    }
  });

  it('a plan without an offer has no free period', () => {
    const lines = said(CARD, language);
    expect(lines).toContain(NO_FREE_DAYS[language]);
    for (const line of [FREE, NO_CARD, WITH_CARD, NO_END]) {
      expect(lines).not.toContain(line[language]);
    }
  });

  it('without a price: that signup shows it, and nothing of what is charged', () => {
    const after = { kind: 'charged', title: null };
    const cards: PlanCard[] = [
      { ...CARD, price: null },
      { ...CARD, price: null, offer: { ...OFFER, cardRequired: true }, after },
      { ...CARD, price: null, offer: { ...OFFER, days: null, cardRequired: true }, after },
      { ...CARD, price: null, offer: { ...OFFER, days: null } },
      { ...CARD, price: null, offer: OFFER, after: { kind: 'read_only', title: null } },
    ];
    for (const card of cards) {
      const lines = said(card, language);
      expect(lines).toContain(NO_PRICE[language]);
      const never = [CHARGED, AFTER_CHARGED, NO_FREE_DAYS, LATER];
      for (const line of never) expect(lines).not.toContain(line[language]);
      expect(byClass('price', shown({ cards: [card] }, { language }).section)).toEqual([]);
      expect(lines.join('\n')).not.toMatch(/Tax|Skatt|الضريبة/);
    }
    expect(said(cards[4] as PlanCard, language)).toContain(READ_ONLY[language]);
  });

  it('who sells', () => {
    const line = { en: 'Sold by S & Co.', sv: 'Säljs av S & Co.', ar: 'البائع: S & Co.' }[language];
    expect(said({ ...CARD, seller: 'S & Co' }, language)).toContain(line);
  });
});

describe.each(plans.variants)('the variant %s', (variant) => {
  const offer = { ...OFFER, title: text('Spring'), description: text('Words') };
  const second = { ...CARD, name: 'Plan B', link: { plan: 'plan-b', offer: null, seats: 1 } };
  const first = { ...CARD, offer, link: { plan: 'plan-a', offer: 'spring', seats: 3 } };

  it.each(LANGUAGES)('has a card for each, in their order, with its link, in %s', (language) => {
    const { section } = shown({ cards: [first, second] }, { variant, language });
    expect(words(one('h2', section))).toBe(`Title ${language}`);
    expect(all('h3', section).map(words)).toEqual(['Plan A', 'Plan B']);
    expect(words(one('h4', section))).toBe(`Spring ${language}`);
    expect(words(section)).toContain(`Words ${language}`);
    expect(all('a', section).map(words)).toEqual([`Start ${language}`, `Start ${language}`]);
    expect(hrefs(section)).toEqual([
      `${ORIGIN}/signup/plan-a/spring/3`,
      `${ORIGIN}/signup/plan-b/-/1`,
    ]);
    expect(words(section).endsWith(`Note ${language}`)).toBe(true);
  });

  it('names each link by its own words, the plan and the offer', () => {
    const { html, section } = shown({ cards: [first, second] }, { variant });
    const byId = new Map(all('*', read(html)).map((e) => [e.attribs.id, e]));
    const names = all('a', section).map((a) =>
      (a.attribs['aria-labelledby'] ?? '').split(' ').map((id) => words(byId.get(id))),
    );
    expect(names).toEqual([
      ['Start en', 'Plan A', 'Spring en'],
      ['Start en', 'Plan B'],
    ]);
  });

  it.each(LANGUAGES)(
    'shows the words around it and the action without a card, in %s',
    (language) => {
      const said = ['Title', 'Lead', 'Start', 'Note'].map((word) => `${word} ${language}`);
      for (const value of [undefined, null, 'a', { cards: [] }, { cards: [null] }]) {
        const { section } = shown(value, { variant, language });
        expect(words(section)).toBe(said.join(''));
        expect(hrefs(section)).toEqual([`${ORIGIN}/signup`]);
        const off = shown(value, { variant, language, signup: false }).section;
        expect(words(off)).toBe(said.join(''));
        expect(hrefs(off)).toEqual([]);
      }
    },
  );

  it('has the label as plain text where there is no address of signup', () => {
    const { section } = shown({ cards: [first, second] }, { variant, signup: false });
    expect(hrefs(section)).toEqual([]);
    expect(byClass('start', section).map(words)).toEqual(['Start en', 'Start en']);
  });

  it('leaves out what is null, and holds the longest texts', () => {
    const bare = { ...content, text: null, note: null };
    expect(words(shown({ cards: [] }, { variant, of: bare }).section)).toBe('Title enStart en');
    const of = {
      title: longest(120),
      text: longest(400),
      action: longest(60),
      note: longest(400),
      items: Array.from({ length: 12 }, () => ({ plan: 'a'.repeat(64), offer: 'b'.repeat(64) })),
    };
    plans.schema.parse(of);
    const cards = Array.from({ length: 60 }, () => ({ ...first, name: 'n'.repeat(200) }));
    expect(all('h3', shown({ cards }, { variant, of }).section)).toHaveLength(60);
    expect(plans.schema.safeParse({ ...of, items: [...of.items, of.items[0]] }).success).toBe(
      false,
    );
  });
});

describe('the words of staff', () => {
  const nameOf = (description: PlanCard['description'], language: string, languages?: string[]) => {
    const { section } = shown(
      { cards: [{ ...CARD, description }] },
      { language, ...(languages ? { languages } : {}) },
    );
    const [line] = all('span', one('ul', section)).filter((e) => words(e).startsWith('D'));
    return line && [words(line), line.attribs.lang, line.attribs.dir];
  };

  it('are in the language of the page, then of its first part, then in English, and marked', () => {
    const map = { en: 'D en', sv: 'D sv', 'sv-FI': 'D sv-FI', ar: 'D ar' };
    expect(nameOf(map, 'sv')).toEqual(['D sv', undefined, undefined]);
    expect(nameOf(map, 'sv-FI', ['sv-FI', 'en'])).toEqual(['D sv-FI', undefined, undefined]);
    expect(nameOf(map, 'sv-SE', ['sv-SE', 'en'])).toEqual(['D sv', 'sv', undefined]);
    expect(nameOf({ en: 'D en', sv: ' ' }, 'sv')).toEqual(['D en', 'en', undefined]);
    expect(nameOf({ en: 'D en' }, 'ar')).toEqual(['D en', 'en', 'ltr']);
  });

  it('are left out in any other language, the default one of the site too', () => {
    expect(nameOf({ sv: 'D sv' }, 'ar', ['sv', 'ar'])).toBeUndefined();
  });

  it('a plan without a name shows its key', () => {
    expect(said({ ...CARD, name: ' ' })).toContain('plan-a');
  });

  it('in a language our catalog lacks, our sentences are English and the amount is not', () => {
    const { section } = shown(
      { cards: [{ ...CARD, offer: OFFER }] },
      { language: 'fi', languages: ['en', 'fi'] },
    );
    const [price] = byClass('price', section);
    expect(words(price).replace(/\s/g, ' ')).toBe('12,50 € per user and month');
    const marked = all('span', section).filter((e) => e.attribs.lang === 'en');
    expect(marked.map(words)).toContain('Free for 14 days.');
  });

  it('inside an English sentence of ours, the title that follows is marked with its own language', () => {
    for (const [language, dir] of [
      ['fi', undefined],
      ['he', 'rtl'],
    ] as const) {
      const after = { kind: 'next_offer', title: { en: 'T en', [language]: 'T own' } };
      const { section } = shown(
        { cards: [{ ...CARD, offer: OFFER, after }] },
        { language, languages: ['en', language] },
      );
      const title = all('span', section).find((e) => words(e) === 'T own');
      if (title === undefined) throw new Error('no title');
      expect((title.parent as Element).attribs.lang).toBe('en');
      expect([title.attribs.lang, title.attribs.dir]).toEqual([language, dir]);
    }
  });
});

describe('a value that is hostile or broken', () => {
  const evil = '<script>zq7</script><img src=x onerror=zq7>';

  it.each(LANGUAGES)('script in a name or a text stays a text, in %s', (language) => {
    const evils = { en: evil, sv: evil, ar: evil };
    const offer = { ...OFFER, title: evils, description: evils };
    const after = { kind: 'next_offer', title: evils };
    const card = { ...CARD, name: evil, description: evils, seller: evil, offer, after };
    // `shown` reads the page for anything that became more than text.
    const { section } = shown({ cards: [card] }, { language });
    expect(words(one('h3', section))).toBe(evil);
    expect(words(section).split(evil)).toHaveLength(7);
    expect(all('script', section)).toEqual([]);
    expect(all('img', section)).toEqual([]);
  });

  const link = CARD.link;
  const price = PRICE;
  it.each<[string, object]>([
    ['a plan that is an address', { link: { ...link, plan: 'https://zq7.example.com/' } }],
    ['a plan that is a script', { link: { ...link, plan: `java${'script:zq7'}` } }],
    ['a plan that goes up a path', { link: { ...link, plan: '../x' } }],
    ['a code that is an address', { link: { ...link, offer: '//zq7.example.com' } }],
    ['a code with more of a query', { link: { ...link, offer: 'a&plan=b' } }],
    ['a link with an address of its own', { link: 'https://zq7.example.com/' }],
    ['a key that is an address', { key: 'https://zq7.example.com/' }],
    ['no number of users', { link: { ...link, seats: 0 } }],
    ['a negative amount', { price: { ...price, amount: -1250 } }],
    ['an amount of nothing', { price: { ...price, amount: 0 } }],
    ['a fractional amount', { price: { ...price, amount: 12.5 } }],
    ['an amount no number holds', { price: { ...price, amount: 2 ** 53 } }],
    ['an amount that is a text', { price: { ...price, amount: '1250' } }],
    ['not a number', { price: { ...price, amount: Number.NaN } }],
    ['an unknown currency', { price: { ...price, currency: 'ZZZ' } }],
    ['a currency every object has', { price: { ...price, currency: 'constructor' } }],
    ['another period', { price: { ...price, interval: 'week' } }],
    ['an unknown tax', { price: { ...price, tax: 'unspecified' } }],
    ['days that are none', { offer: { ...OFFER, days: 0 } }],
    ['a name with a control character', { name: 'a\u0000b' }],
    ['a text that turns the direction', { description: { en: '\u202egnp' } }],
    ['a missing member', { price: undefined }],
  ])('%s: no card at all, no price, and the way to signup', (_, change) => {
    const value = { cards: [CARD, { ...CARD, ...change }] };
    expect(plansCurrentSchema.safeParse(value).success).toBe(false);
    for (const language of LANGUAGES) {
      const { section } = shown(value, { language });
      expect(all('li', section)).toEqual([]);
      expect(words(section)).not.toMatch(/\d/);
      expect(hrefs(section)).toEqual([`${ORIGIN}/signup`]);
    }
  });

  it('takes the code of an offer that begins with a hyphen, and a member it does not know', () => {
    const value = { cards: [{ ...CARD, link: { ...link, offer: '-spring' }, more: evil }] };
    expect(hrefs(shown(value).section)).toEqual([`${ORIGIN}/signup/plan-a/-spring/1`]);
  });
});

describe('who may use it', () => {
  const { doc } = STAFF_EXAMPLE;
  const options = (features: string[], entitlements: string[]) => ({
    features,
    entitlements,
    imageIds: new Set<string>(),
  });
  const codes = (features: string[], entitlements: string[]) => {
    const result = checkSite(doc, options(features, entitlements));
    return result.ok ? [] : result.problems.map(({ path, code }) => `${path} ${code}`);
  };
  const both = (code: string) => [
    `pages.0.sections.1.part ${code}`,
    `pages.1.sections.0.part ${code}`,
  ];

  it('the example for staff is accepted with the feature and the entitlement, without a note', () => {
    expect(checkSite(doc, options(['sites.plans'], ['staff']))).toEqual({
      ok: true,
      doc,
      notes: [],
    });
  });

  it('is refused without the one or the other', () => {
    expect(codes(['sites.plans'], [])).toEqual(both('entitlement_missing'));
    expect(codes([], ['staff'])).toEqual(both('feature_missing'));
    expect(codes(['staff'], ['sites.plans'])).toEqual(
      expect.arrayContaining([...both('feature_missing'), ...both('entitlement_missing')]),
    );
  });

  it('the document itself names no price, and there is no structured data of one', () => {
    expect(JSON.stringify(doc.pages)).not.toMatch(/\d\s?(?:€|kr|EUR|SEK|%)|[€$£]\s?\d/);
    const html = renderPage({
      doc,
      pageKey: 'plans',
      language: 'en',
      data: { 'plans-all': { 'plans.current': { cards: [CARD] } } },
      base: testBase(),
    });
    expect(html).toContain('€12.50');
    const [graph] = all('script', read(html)).filter((e) => e.attribs.type?.includes('ld+json'));
    expect(words(graph)).not.toMatch(/"[^"]*(?:offer|price)[^"]*":|"Offer"|12\.50/i);
  });
});
