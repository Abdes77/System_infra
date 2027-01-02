// `/websites/visitors` (TWS3S13; autobuild/SPEC.md Q45.316) against a fake API: every state, one call
// for each choice, the figures as they are answered, a refusal in words, and forgetting a visitor with
// its question and its outcome. The records are those of a fake block runtime. The catalog is the real
// English one.
import { type BlockRuntime, BlockRuntimeContext } from '@erp/blocks';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastDays } from '../src/views/websites/queries';
import { loadData, VisitorsPage } from '../src/views/websites/visitors';
import { accessProblems, en, i18n, mount, settle } from './plan-page';

const fake = vi.hoisted(() => ({
  me: null as unknown,
  config: null as unknown,
  sites: vi.fn(),
  figures: vi.fn(),
  forget: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
  // The read of one record: by id its values, or a read that is still open or failed.
  records: {} as Record<string, Record<string, unknown> | 'pending' | 'error'>,
  again: vi.fn(),
  naming: false,
  pagesFor: [] as string[],
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  fake.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: fake.client,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => fake.me }),
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => fake.config }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      sites: { list: fake.sites },
      siteVisitors: { figures: fake.figures, forget: fake.forget },
    },
  };
});

const words = en.sites.visitors;
const site = (id: string, name: string, status = 'live') => ({
  id,
  name,
  status,
  freeAddress: null,
  mainAddress: null,
  rev: 1,
});
const SHOP = site('s1', 'Shop');
const CLUB = site('s2', 'Club');
const line = (over: Record<string, unknown> = {}) => ({
  pageKey: 'home',
  title: { en: 'Welcome', sv: 'Välkommen' },
  versionId: 'v3',
  versionNumber: 3,
  visits: 1200,
  views: 1900,
  read: { 25: 900, 50: 600, 75: 300, 100: 150 },
  partsSeen: 4000,
  clicks: 321,
  formsBegun: 40,
  formsSent: 25,
  ...over,
});
const figuresOf = (over: Record<string, unknown> = {}) => ({
  totals: {
    visits: 1534,
    views: 2876,
    arrivals: [
      { channel: 'ads', n: 800 },
      { channel: 'direct', n: 500 },
    ],
    outcomes: [{ via: 'form', n: 31 }],
    forms: { begun: 44, sent: 27, givenUp: 17 },
  },
  answers: { yes: 1001, no: 702, notAsked: 303 },
  tooFew: false,
  told: { from: '2026-12-08', to: '2026-12-30' },
  pages: [line()],
  more: false,
  ...over,
});
const FEW = figuresOf({
  totals: {
    visits: 4,
    views: 9,
    arrivals: [],
    outcomes: [],
    forms: { begun: 0, sent: 0, givenUp: 0 },
  },
  answers: { yes: 0, no: 0, notAsked: 0 },
  tooFew: true,
  told: null,
  pages: [],
});
const NOBODY = { ...FEW, totals: { ...FEW.totals, visits: 0, views: 0 } };

const meOf = (over: Record<string, unknown> = {}) => ({
  user: { id: 'u1' },
  tenant: { id: 't1' },
  grants: { customize: true },
  features: ['core', 'sites.core', 'sites.tracking'],
  support: null,
  ...over,
});
const typeOf = (id: string, name: string, named = true, read = true) => ({
  id,
  name: { en: name },
  ...(named ? { labelFieldId: `${id}-name` } : {}),
  fields: [],
  access: { read: { allow: read } },
});
const configOf = (...recordTypes: unknown[]) => ({ config: { recordTypes } });
const fieldOf = (id: string, type: string, name: string) => ({ id, type, name: { en: name } });
const LEAD = {
  ...typeOf('lead', 'Lead'),
  fields: [
    fieldOf('lead-name', 'text', 'Name'),
    fieldOf('work', 'email', 'Email'),
    fieldOf('mobile', 'phone', 'Phone'),
  ],
};
const CONFIG = configOf(
  LEAD,
  typeOf('contact', 'Contact'),
  typeOf('line', 'Line', false),
  typeOf('secret', 'Secret', true, false),
);

const NAMES: Record<string, string> = { l1: 'Ada Example', c1: 'Pat Example' };
const RECORDS: Record<string, string[]> = { lead: ['l1', 'l2'], contact: ['c1'] };
const runtime = {
  useRecords: ({ typeId }: { typeId: string }) => ({
    status: 'success',
    rows: (RECORDS[typeId] ?? []).map((id) => ({ id, typeId })),
    error: null,
    hasMore: false,
    loadMore() {},
    refetch() {},
  }),
  useLabels: (_type: string, ids: readonly string[]) => ({
    status: fake.naming ? 'pending' : 'success',
    labels: Object.fromEntries(
      ids.filter((i) => NAMES[i] && !fake.naming).map((i) => [i, NAMES[i]]),
    ),
  }),
  useRecord: (_type: string, id: string) => {
    const values = fake.records[id] ?? {};
    const status = typeof values === 'string' ? values : 'success';
    return {
      status,
      row: typeof values === 'string' ? null : { id, values },
      error: null,
      refetch: fake.again,
    };
  },
  useRecordOpener: () => ({
    hrefOf: (type: string, id: string) =>
      fake.pagesFor.includes(type) ? `/p/${type}?record=${id}` : null,
    open() {},
  }),
} as unknown as BlockRuntime;

const refused = (code: string, data?: unknown) =>
  Object.assign(new Error('server words'), { code, data });

let page: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  fake.me = meOf();
  fake.config = CONFIG;
  fake.sites.mockReset().mockResolvedValue({ sites: [SHOP] });
  fake.figures.mockReset().mockResolvedValue(figuresOf());
  fake.forget.mockReset().mockResolvedValue({ visitors: 1 });
  fake.client?.clear();
  fake.records = {};
  fake.pagesFor = ['lead', 'contact'];
  fake.again.mockReset();
  fake.naming = false;
});
afterEach(() => {
  page?.unmount();
  page = undefined;
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

/** Loads the data as the route does, then draws the page. */
async function open() {
  const client = fake.client as NonNullable<typeof fake.client>;
  client.setQueryData(['me'], fake.me);
  await loadData(fake.me as never, client);
  page = await mount(
    <BlockRuntimeContext.Provider value={runtime}>
      <VisitorsPage />
    </BlockRuntimeContext.Provider>,
    client,
  );
  return page;
}

const host = () => page?.host as HTMLElement;
const slot = (name: string) => host().querySelector<HTMLElement>(`[data-slot="${name}"]`);
const sheet = () => document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
function button(name: string, within: ParentNode | null = document): HTMLButtonElement {
  const found = [...(within?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
  if (!found) throw new Error(`no button "${name}"`);
  return found;
}
function control<T extends HTMLElement>(label: string, within: ParentNode = document): T | null {
  const found = [...within.querySelectorAll('label')].find((l) => l.textContent === label);
  return found ? (document.getElementById(found.htmlFor) as T | null) : null;
}
async function click(element: HTMLElement) {
  element.focus();
  await act(async () => element.click());
  await settle();
}
async function select(label: string, value: string) {
  const box = control<HTMLSelectElement>(label);
  if (!box) throw new Error(`no choice "${label}"`);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(box, value);
    box.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}
/** The numbers of a card by their names. */
const sums = (title: string) => {
  const card = [...host().querySelectorAll('section')].find(
    (s) => s.querySelector(':scope > h3')?.textContent === title,
  );
  return Object.fromEntries(
    [...(card?.querySelectorAll('dl > div') ?? [])].map((row) => [
      row.querySelector('dt')?.textContent,
      row.querySelector('dd')?.textContent,
    ]),
  );
};
const totals = () =>
  [...(slot('visitors-totals')?.querySelectorAll('dd') ?? [])].map((d) => d.textContent);
const tableRows = () =>
  [...host().querySelectorAll('tbody tr')].map((row) =>
    [...row.children].map((c) => c.textContent),
  );

describe('the days that are asked for', () => {
  it('are the last ones, today included, by the day of UTC', () => {
    const now = Date.parse('2027-01-02T00:10:00+02:00');
    expect(lastDays(7, now)).toEqual({ from: '2026-12-26', to: '2027-01-01' });
    expect(lastDays(28, now)).toEqual({ from: '2026-12-05', to: '2027-01-01' });
    expect(lastDays(90, now)).toEqual({ from: '2026-10-04', to: '2027-01-01' });
  });
});

describe('who may open the page', () => {
  it.each([
    ['the right', { grants: { customize: false } }],
    ['the feature of visits', { features: ['core', 'sites.core'] }],
    ['the feature of websites', { features: ['core', 'sites.tracking'] }],
  ])('not found without %s, and nothing is asked', async (_name, over) => {
    fake.me = meOf(over);
    await open();
    expect(host().querySelector('h1')?.textContent).toBe('Page not found');
    expect(slot('website-visitors')).toBeNull();
    expect(fake.sites).not.toHaveBeenCalled();
    expect(fake.figures).not.toHaveBeenCalled();
  });
});

describe('the figures', () => {
  it('asks once for the first website and the last 28 days, and shows what is answered', async () => {
    await open();
    expect(fake.sites).toHaveBeenCalledTimes(1);
    expect(fake.figures.mock.calls).toEqual([[{ siteId: 's1', ...lastDays(28) }]]);
    expect(host().querySelector('h1')?.textContent).toBe('Website visitors');
    expect(totals()).toEqual(['1,534', '2,876']);
    // Said beside the numbers: these are not all visitors.
    expect(slot('visitors-totals')?.textContent).toContain(words.leftOut);
    expect(sums(words.arrivals.title)).toEqual({
      Advertisements: '800',
      'Directly, or not known': '500',
    });
    expect(sums(words.outcomes.title)).toEqual({ 'Through a form': '31' });
    expect(sums(words.forms.title)).toEqual({
      Begun: '44',
      Sent: '27',
      'Begun and not sent': '17',
    });
    expect(sums(words.answers.title)).toEqual({
      Yes: '1,001',
      No: '702',
      [words.answers.notAsked]: '303',
    });
    expect(accessProblems(host())).toEqual([]);
  });

  it('says in plain words which days the details are of, and hints at nothing left out', async () => {
    await open();
    const told = slot('visitors-told');
    // Intl sets thin spaces around the dash; the days are set apart for a text from right to left.
    expect(told?.querySelector('h2')?.textContent?.replace(/\s/g, ' ')).toBe(
      'In detail: \u2068Dec 8 – 30, 2026\u2069',
    );
    expect(told?.textContent).toContain(words.told.help);
    page?.unmount();
    fake.client?.clear();
    fake.figures.mockResolvedValue(figuresOf({ told: { from: '2026-12-30', to: '2026-12-30' } }));
    await open();
    expect(slot('visitors-told')?.querySelector('h2')?.textContent).toBe(
      'In detail: \u2068Dec 30, 2026\u2069',
    );
  });

  it('has a line of its own for each page of each version, in the order of the answer', async () => {
    fake.figures.mockResolvedValue(
      figuresOf({
        pages: [
          line(),
          line({ versionId: 'v2', versionNumber: 2, views: 7 }),
          line({ pageKey: 'start', views: 6 }),
          line({ pageKey: 'old', title: null, versionId: 'v0', versionNumber: null, views: 5 }),
          line({ pageKey: 'team', title: { sv: 'Om oss' }, views: 4 }),
        ],
        more: true,
      }),
    );
    await open();
    const heads = [...host().querySelectorAll('thead th')].map((h) => h.textContent);
    expect(heads).toEqual([
      'Page',
      'Version',
      'Visits',
      'Views',
      'Read to',
      'Parts seen',
      'Clicks',
      'Forms begun',
      'Forms sent',
    ]);
    const depths = '25%: 90050%: 60075%: 300100%: 150';
    const rest = [depths, '4,000', '321', '40', '25'];
    expect(tableRows()).toEqual([
      // Two pages of one title are told apart by their keys.
      ['Welcome (home)', '3', '1,200', '1,900', ...rest],
      ['Welcome (home)', '2', '1,200', '7', ...rest],
      ['Welcome (start)', '3', '1,200', '6', ...rest],
      ['A page that is gone (old)', 'Gone', '1,200', '5', ...rest],
      ['Om oss', '3', '1,200', '4', ...rest],
    ]);
    expect(slot('visitors-pages')?.textContent).toContain('Only the 5 lines with the most views');
  });

  it('shows a card with every number named on a phone', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }));
    await open();
    expect(host().querySelector('table')).toBeNull();
    const card = host().querySelector('li[data-row="home v3"]');
    expect([...(card?.children ?? [])].map((c) => c.textContent)).toEqual([
      'Welcome',
      'Version: 3',
      'Visits: 1,200',
      'Views: 1,900',
      'Read to:25%: 90050%: 60075%: 300100%: 150',
      'Parts seen: 4,000',
      'Clicks: 321',
      'Forms begun: 40',
      'Forms sent: 25',
    ]);
  });

  it("writes numbers and days in the person's language", async () => {
    await act(async () => void (await i18n.changeLanguage('de')));
    try {
      await open();
      expect(totals()).toEqual(['1.534', '2.876']);
      expect(slot('visitors-told')?.querySelector('h2')?.textContent).toContain('08.–30.12.2026');
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });

  it('with too few visits shows the two totals and why there is no more', async () => {
    fake.figures.mockResolvedValue(FEW);
    await open();
    expect(totals()).toEqual(['4', '9']);
    expect(slot('visitors-too-few')?.textContent).toBe(`${words.tooFew} ${words.tryLonger}`);
    expect(slot('visitors-told')).toBeNull();
    expect(host().querySelector('table')).toBeNull();
    // Zeros of an answer that tells nothing are not figures.
    expect(host().textContent).not.toContain(words.answers.title);
  });

  it('can have enough visits and still too few to tell of', async () => {
    fake.figures.mockResolvedValue({ ...FEW, totals: { ...FEW.totals, visits: 12 } });
    await open();
    expect(totals()).toEqual(['12', '9']);
    expect(slot('visitors-too-few')).not.toBeNull();
    // No longer time than the longest is advised.
    await select(words.span, '90');
    expect(slot('visitors-too-few')?.textContent).toBe(`${words.tooFew} ${words.tryLater}`);
  });
});

describe('the choices', () => {
  it('hides the choice of a website with one, and asks once for each choice', async () => {
    await open();
    expect(control(words.site)).toBeNull();
    page?.unmount();
    fake.client?.clear();
    fake.figures.mockClear();
    fake.sites.mockResolvedValue({ sites: [SHOP, CLUB] });
    fake.figures.mockImplementation(async ({ siteId, from }) =>
      siteId === 's2' ? figuresOf({ ...FEW }) : figuresOf({ from }),
    );
    await open();
    await select(words.site, 's2');
    expect(totals()).toEqual(['4', '9']);
    await select(words.span, '7');
    await select(words.span, '90');
    await select(words.span, '7');
    expect(fake.figures.mock.calls.map(([input]) => input)).toEqual([
      { siteId: 's1', ...lastDays(28) },
      { siteId: 's2', ...lastDays(28) },
      { siteId: 's2', ...lastDays(7) },
      { siteId: 's2', ...lastDays(90) },
    ]);
  });

  it('tells two websites of one name apart by their addresses', async () => {
    const at = (id: string, name: string) => ({
      ...site(id, name),
      mainAddress: `${id}.example.test`,
    });
    fake.sites.mockResolvedValue({ sites: [at('s1', 'Shop'), at('s2', 'Shop'), at('s3', 'Club')] });
    await open();
    const options = [...(control<HTMLSelectElement>(words.site)?.options ?? [])];
    expect(options.map((o) => o.textContent)).toEqual([
      'Shop (s1.example.test)',
      'Shop (s2.example.test)',
      'Club',
    ]);
  });

  it('never shows the numbers of one choice under another', async () => {
    await open();
    fake.figures.mockReturnValue(new Promise(() => {}));
    await select(words.span, '7');
    expect(slot('visitors-totals')).toBeNull();
    expect(host().querySelector('[data-state="loading"]')).not.toBeNull();
  });
});

describe('the other states', () => {
  it('says that there is no website, and offers nothing', async () => {
    fake.sites.mockResolvedValue({ sites: [] });
    await open();
    expect(host().querySelector('[data-state="empty"]')?.textContent).toBe(words.noSite);
    expect(fake.figures).not.toHaveBeenCalled();
    expect(host().querySelectorAll('button, select')).toHaveLength(0);
  });

  it.each(['live', 'new', 'paused', 'stopped'] as const)(
    'says without a visit what has to be so, for a website that is %s',
    async (status) => {
      fake.sites.mockResolvedValue({ sites: [{ ...SHOP, status }] });
      fake.figures.mockResolvedValue(NOBODY);
      await open();
      const said = host().querySelector('[data-state="empty"]')?.textContent;
      expect(said).toMatch(/^No visit was counted: .+\./);
      expect(said).toContain(words.status[status]);
      expect(slot('visitors-totals')).toBeNull();
    },
  );

  it.each([
    [refused('INTERNAL_SERVER_ERROR'), en.sites.reasons.generic],
    [refused('FORBIDDEN'), words.forbidden],
    [
      refused('VALIDATION', {
        issues: [{ path: 'to', code: 'in_future', message: 'server words' }],
      }),
      words.clock,
    ],
  ])('says a refusal in words and tries again (%s)', async (error, text) => {
    fake.figures.mockRejectedValueOnce(error);
    await open();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(text);
    expect(host().textContent).not.toContain('server words');
    await click(button('Try again'));
    expect(totals()).toEqual(['1,534', '2,876']);
  });

  it('says so when the websites cannot be read', async () => {
    fake.sites.mockRejectedValueOnce(refused('INTERNAL_SERVER_ERROR'));
    await open();
    expect(host().querySelector('[role="alert"]')?.textContent).toBe(en.sites.reasons.generic);
    await click(button('Try again'));
    expect(totals()).toEqual(['1,534', '2,876']);
  });
});

describe('forgetting a visitor', () => {
  const forget = words.forget;
  /** Chooses a lead: `at` is its place in the list. */
  async function choose(at = 0) {
    await click(button(forget.title, host()));
    await select(forget.type, 'lead');
    const box = control<HTMLInputElement>(forget.record);
    await act(async () => box?.focus());
    const options = sheet()?.querySelectorAll<HTMLElement>('[role="option"]');
    expect(options).toHaveLength(2);
    await act(async () => options?.[at]?.click());
    await settle();
  }

  it('says what will happen, asks once more by name, and then what was done', async () => {
    await open();
    await click(button(forget.title, host()));
    expect(sheet()?.textContent).toContain(forget.what);
    expect(sheet()?.textContent).toContain(forget.stays);
    const types = [...(control<HTMLSelectElement>(forget.type)?.options ?? [])];
    // Neither a type without names nor one that may not be read.
    expect(types.map((o) => o.textContent)).toEqual([forget.noChoice, 'Contact', 'Lead']);
    await click(button(forget.save, sheet()));
    expect(dialog()).toBeNull();
    await click(button('Cancel', sheet()));

    await choose();
    expect(accessProblems(document)).toEqual([]);
    await click(button(forget.save, sheet()));
    expect(dialog()?.textContent).toContain('Forget the visits of Ada Example?');
    await click(button('Cancel', dialog()));
    expect(fake.forget).not.toHaveBeenCalled();

    await click(button(forget.save, sheet()));
    await click(button(forget.confirm, dialog()));
    expect(fake.forget.mock.calls).toEqual([[{ typeId: 'lead', recordId: 'l1' }]]);
    expect(sheet()).toBeNull();
    expect(slot('visitors-said')?.textContent).toBe('1 visitor was forgotten, with all visits.');
    expect(document.activeElement).toBe(button(forget.title, host()));
  });

  const question = () => dialog()?.querySelector<HTMLElement>('[data-slot="forget-record"]');
  const ask = async (at = 0) => {
    await choose(at);
    await click(button(forget.save, sheet()));
  };

  it('tells two records of one name apart by address and phone, each with its link', async () => {
    const other = NAMES.l1 as string;
    NAMES.l2 = other;
    try {
      fake.records = {
        l1: { 'lead-name': other, work: 'ada@one.example.test', mobile: '+46 70 000 00 01' },
        l2: { 'lead-name': other, work: 'ada@two.example.test' },
      };
      await open();
      await ask(0);
      expect(dialog()?.textContent).toContain('Forget the visits of Ada Example?');
      expect([...(question()?.querySelectorAll('li') ?? [])].map((l) => l.textContent)).toEqual([
        'Email: ada@one.example.test',
        'Phone: +46 70 000 00 01',
      ]);
      const link = question()?.querySelector('a');
      expect(link?.textContent).toBe(forget.open);
      expect(link?.getAttribute('href')).toBe('/p/lead?record=l1');
      expect(link?.getAttribute('target')).toBe('_blank');
      expect(accessProblems(document)).toEqual([]);
      // A screen reader hears it with the question.
      const described = document.getElementById(dialog()?.getAttribute('aria-describedby') ?? '');
      expect(described?.textContent).toContain('ada@one.example.test');

      await click(button('Cancel', dialog()));
      await click(button('Cancel', sheet()));
      await ask(1);
      expect(question()?.textContent).toContain('ada@two.example.test');
      expect(question()?.textContent).not.toContain('ada@one.example.test');
      expect(question()?.querySelector('a')?.getAttribute('href')).toBe('/p/lead?record=l2');
    } finally {
      delete NAMES.l2;
    }
  });

  it('shows no address that the person may not read', async () => {
    // A hidden field is in no record type of the person; a value of it must not show either.
    fake.config = configOf({ ...LEAD, fields: LEAD.fields.filter((f) => f.type !== 'email') });
    fake.records = { l1: { work: 'hidden@one.example.test', mobile: '+46 70 000 00 01' } };
    await open();
    await ask();
    expect(dialog()?.textContent).not.toContain('hidden@');
    expect(question()?.textContent).toContain('+46 70 000 00 01');
  });

  it.each([
    ['there is no address and no phone', { work: '' }, forget.noContact],
    ['the record is still being read', 'pending', forget.reading],
    ['the record could not be read', 'error', forget.unread],
  ] as const)('says so when %s, and links to the record', async (_name, record, text) => {
    fake.records = { l1: record };
    await open();
    await ask();
    // Nobody says yes before the question could say whom it is about.
    const read = typeof record !== 'string';
    await click(button(forget.confirm, dialog()));
    expect(fake.forget).toHaveBeenCalledTimes(read ? 1 : 0);
    if (read) await ask();
    expect(question()?.textContent?.includes(forget.lookFirst)).toBe(read);
    expect(question()?.querySelector('p')?.textContent).toBe(text);
    expect(question()?.querySelector('li')).toBeNull();
    expect(question()?.querySelector('a')?.getAttribute('href')).toBe('/p/lead?record=l1');
  });

  it('reads the record again when that failed, and can be answered once it is read', async () => {
    fake.records = { l1: 'error' };
    await open();
    await ask();
    await click(button('Try again', question()));
    expect(fake.again).toHaveBeenCalledTimes(1);
    await click(button('Cancel', dialog()));
    fake.records = { l1: { work: 'ada@one.example.test' } };
    await click(button(forget.save, sheet()));
    expect(() => button('Try again', question())).toThrow();
    await click(button(forget.confirm, dialog()));
    expect(fake.forget).toHaveBeenCalledTimes(1);
  });

  it('cannot be answered with yes before the name is read', async () => {
    await open();
    await choose();
    fake.naming = true;
    await click(button(forget.save, sheet()));
    expect(dialog()?.textContent).toContain(forget.askNameless);
    await click(button(forget.confirm, dialog()));
    expect(fake.forget).not.toHaveBeenCalled();
  });

  it('says so when no page shows the record, and does not say to open it', async () => {
    fake.pagesFor = [];
    await open();
    await ask();
    expect(question()?.textContent).toContain(forget.noContact);
    expect(question()?.textContent).not.toContain(forget.lookFirst);
    expect(question()?.querySelector('a')).toBeNull();
    expect(question()?.textContent).toContain(forget.noPage);
  });

  it.each([
    [0, forget.none],
    [2, /^2 visitors were forgotten/],
  ])('says what %i means', async (visitors, text) => {
    fake.forget.mockResolvedValue({ visitors });
    await open();
    await choose();
    await click(button(forget.save, sheet()));
    await click(button(forget.confirm, dialog()));
    const said = slot('visitors-said')?.textContent;
    if (typeof text === 'string') expect(said).toBe(text);
    else expect(said).toMatch(text);
  });

  it('asks without a name for a record that has none', async () => {
    await open();
    await choose(1);
    await click(button(forget.save, sheet()));
    expect(dialog()?.textContent).toContain(forget.askNameless);
  });

  it.each([
    [refused('TENANT_READ_ONLY'), en.billing.readOnly.refused],
    [refused('FORBIDDEN'), forget.forbidden],
    [refused('NOT_FOUND'), forget.gone],
    [refused('INTERNAL_SERVER_ERROR'), en.sites.reasons.generic],
  ])('says a refusal in words and keeps the choice (%s)', async (error, text) => {
    fake.forget.mockRejectedValue(error);
    await open();
    await choose();
    await click(button(forget.save, sheet()));
    await click(button(forget.confirm, dialog()));
    expect(sheet()?.querySelector('[role="alert"]')?.textContent).toBe(text);
    expect(control<HTMLSelectElement>(forget.type)?.value).toBe('lead');
    expect(slot('visitors-said')?.textContent).toBe('');
  });

  it('says why nobody can be chosen without a kind of record that has names', async () => {
    fake.config = configOf(typeOf('line', 'Line', false));
    await open();
    await click(button(forget.title, host()));
    expect(sheet()?.textContent).toContain(forget.noType);
    expect(() => button(forget.save, sheet())).toThrow();
  });

  it('is not offered in a support session, and says who does it', async () => {
    fake.me = meOf({ support: { staffName: 'Sam' } });
    await open();
    expect(() => button(forget.title, host())).toThrow();
    expect(host().textContent).toContain(forget.support);
  });
});
