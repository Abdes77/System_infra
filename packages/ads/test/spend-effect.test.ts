// @vitest-environment node
// What a change does to spending (contract TADS, section 13): a table over every kind of change at every
// platform, and over generated inputs the proof that the answer is the one the guard acts on.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { addDays } from '../src/calendar.ts';
import type { Change, ChangeAction } from '../src/change.ts';
import {
  type GuardAccount,
  type GuardInput,
  type GuardItem,
  guardChanges,
  openLedger,
  type SpendEffect,
  spendEffect,
  weigh,
} from '../src/guard.ts';
import type { AdsPlatform } from '../src/model.ts';
import { broken, changeOf, createOf, deepFreeze, guardInput } from './guard-inputs.ts';
import { aLeadForm, anAd, anAdGroup } from './plans.ts';
import { PLATFORMS } from './spend-items.ts';

const NOW = '2027-01-16T12:00:00Z';

/** A campaign at 6,000 a day up to 1 February; it ran every day, up to `to` when it is paused. */
function anItem({ to = '2027-01-16', ...made }: Partial<GuardItem> & { to?: string } = {}) {
  const days: GuardItem['days'] = [];
  const maxMinor = made.dailyMinor ?? 6000;
  for (let day = '2027-01-01'; day <= to; day = addDays(day, 1)) days.push({ day, maxMinor });
  const item: GuardItem = {
    id: 'c',
    ours: true,
    status: 'active',
    dailyMinor: 6000,
    lifetimeLeftMinor: null,
    endDay: '2027-02-01',
    days,
    since: null,
    edits: [],
    ...made,
  };
  return item;
}

/** One account with these items; `spent` is what the first of them cost on each day before today. */
function anInput(
  platform: AdsPlatform,
  items: GuardItem[],
  { spent = 0, inFlight = [] as ChangeAction[] } = {},
): GuardInput {
  const account: GuardAccount = {
    id: 'acc',
    platform,
    origin: 'connected',
    currency: 'USD',
    timeZone: 'UTC',
    mode: 'automatic',
    stopped: false,
    limitMinor: 10_000_000,
    figuresReadAt: NOW,
    from: '2027-01-01',
    spend: (items[0]?.days ?? [])
      .filter(({ day }) => spent > 0 && day < '2027-01-16')
      .map(({ day }) => ({ itemId: 'c', day, minor: spent })),
    spentBeforeMinor: 0,
    items,
  };
  return {
    now: NOW,
    stopped: false,
    total: { limitMinor: 100_000_000, currency: 'USD', rates: {} },
    funds: null,
    accounts: [account],
    inFlight: inFlight.map((action) => changeOf('acc', action, { platform })),
    changes: [],
    approved: [],
  };
}

const answer = (input: GuardInput, platform: AdsPlatform, action: ChangeAction): SpendEffect =>
  spendEffect(input, changeOf('acc', action, { platform }));

// ---------- the table ----------

type Action<K extends ChangeAction['kind']> = Extract<ChangeAction, { kind: K }>;

const budgetTo = (objectId: string, toMinor: number): Action<'set_budget'> => ({
  kind: 'set_budget',
  objectId,
  fromMinor: 6000,
  toMinor,
});
const endTo = (objectId: string, toDay: string): Action<'set_end_day'> => ({
  kind: 'set_end_day',
  objectId,
  fromDay: '2027-02-01',
  toDay,
});
const statusTo = (
  objectId: string | null,
  status: GuardItem['status'],
  planKey: string | null = null,
): Action<'set_status'> => ({ kind: 'set_status', objectId, planKey, status });

/** The states of the item a change is asked for, and the items and changes in flight of each. */
const STATES = [
  { id: 'c', items: [anItem()] },
  { id: 'c', items: [anItem({ status: 'paused', to: '2027-01-10' })] },
  // an ad or a keyword: it costs nothing by itself
  { id: 'c', items: [anItem({ dailyMinor: 0, lifetimeLeftMinor: 0 })] },
  // not found
  { id: 'x', items: [anItem()] },
  // listed twice: malformed data
  { id: 'c', items: [anItem(), anItem()] },
  // a lower budget and an earlier end day are on their way
  { id: 'c', items: [anItem()], inFlight: [budgetTo('c', 500), endTo('c', '2027-01-20')] },
];

const WORDS = { L: 'lowers', R: 'raises', N: 'neither' } as const;
type Row<K extends ChangeAction['kind']> = {
  name: string;
  of: (id: string) => Action<K>;
  /** One letter for each of `STATES`: active, paused, without cost, not found, twice, in flight. */
  answers: string;
};
/** Every kind of change has its rows: a new kind does not compile until it has one. */
type Table = { [K in ChangeAction['kind']]: Row<K>[] };

const NEITHER = 'NNNNNN';

const TABLE: Table = {
  set_status: [
    { name: 'pause', of: (id) => statusTo(id, 'paused'), answers: 'LLLLLL' },
    { name: 'removal', of: (id) => statusTo(id, 'removed'), answers: 'LLLLLL' },
    { name: 'start', of: (id) => statusTo(id, 'active'), answers: 'RRNRRR' },
  ],
  set_budget: [
    { name: 'budget of 1,000', of: (id) => budgetTo(id, 1000), answers: 'LLRRLR' },
    { name: 'budget of 9,000', of: (id) => budgetTo(id, 9000), answers: 'RRRRRR' },
  ],
  set_end_day: [
    { name: 'earlier end day', of: (id) => endTo(id, '2027-01-25'), answers: 'LLLRLR' },
    { name: 'later end day', of: (id) => endTo(id, '2027-02-10'), answers: 'RRRRRR' },
  ],
  set_bid: [
    {
      name: 'bid',
      of: (objectId) => ({
        kind: 'set_bid',
        objectId,
        bid: { strategy: 'max_clicks', targetMinor: null, maxClickMinor: 900_000 },
      }),
      answers: NEITHER,
    },
  ],
  set_account_cap: [
    { name: 'cap', of: () => ({ kind: 'set_account_cap', moreMinor: 100_000 }), answers: NEITHER },
  ],
  add_negative_keywords: [
    {
      name: 'negative keywords',
      of: (objectId) => ({ kind: 'add_negative_keywords', objectId, texts: ['free'] }),
      answers: NEITHER,
    },
  ],
  create_campaign: [
    {
      name: 'new campaign',
      of: () => createOf('n1', 6000, '2027-02-01') as Action<'create_campaign'>,
      answers: NEITHER,
    },
  ],
  create_ad_group: [
    {
      name: 'new ad group',
      of: (parentKey) => ({
        kind: 'create_ad_group',
        planKey: 'c/g1',
        marker: 'abcdefghijkl',
        parentKey,
        endDay: '2027-02-01',
        group: anAdGroup(),
      }),
      answers: NEITHER,
    },
  ],
  create_ad: [
    {
      name: 'new ad',
      of: (parentKey) => ({
        kind: 'create_ad',
        planKey: 'c/g1/a1',
        marker: 'abcdefghijkl',
        parentKey,
        ad: anAd(),
      }),
      answers: NEITHER,
    },
  ],
  create_keywords: [
    {
      name: 'new keywords',
      of: (parentKey) => ({
        kind: 'create_keywords',
        parentKey,
        keywords: [{ text: 'shoes', match: 'exact' }],
      }),
      answers: NEITHER,
    },
  ],
  create_lead_form: [
    {
      name: 'new lead form',
      of: () => ({
        kind: 'create_lead_form',
        planKey: 'f1',
        marker: 'abcdefghijkl',
        form: aLeadForm(),
      }),
      answers: NEITHER,
    },
  ],
};

const ROWS = Object.values(TABLE).flat() as Row<ChangeAction['kind']>[];

describe.each(PLATFORMS)('%s: what a change does to spending', (platform) => {
  it.each(ROWS)(
    '$name: active, paused, without cost, not found, twice, in flight',
    ({ of, answers }) => {
      const given = STATES.map(({ id, items, inFlight = [] }) =>
        answer(anInput(platform, items, { inFlight }), platform, of(id)),
      );
      expect(given).toEqual([...answers].map((letter) => WORDS[letter as keyof typeof WORDS]));
    },
  );
});

// ---------- where the platforms differ ----------

const byPlatform = (letters: string): Record<string, SpendEffect> =>
  Object.fromEntries(PLATFORMS.map((p, n) => [p, WORDS[letters[n] as keyof typeof WORDS]]));
const atEach = (of: (platform: AdsPlatform) => SpendEffect): Record<string, SpendEffect> =>
  Object.fromEntries(PLATFORMS.map((p) => [p, of(p)]));

describe('where the platforms differ', () => {
  // in the order of `PLATFORMS`: google, meta, microsoft, tiktok, linkedin, amazon
  it('lists the platforms in the order of the letters here', () => {
    expect(PLATFORMS).toEqual(['google', 'meta', 'microsoft', 'tiktok', 'linkedin', 'amazon']);
  });

  it('a first end day: Meta allows a week more with one, LinkedIn loses its limit of a week', () => {
    const first: ChangeAction = {
      kind: 'set_end_day',
      objectId: 'c',
      fromDay: null,
      toDay: '2027-01-25',
    };
    const given = atEach((p) => answer(anInput(p, [anItem({ endDay: null })]), p, first));
    expect(given).toEqual(byPlatform('LRLLRL'));
  });

  it.each([
    // nothing spent: a small cut lowers, but for Amazon, which says nothing of the month after it
    [0, 'LLLLLR'],
    // the month is spent: the cut starts it anew at Google, so it costs more
    [12_000, 'RRRLLR'],
  ])('a cut from 6,000 to 5,700 after %i a day', (spent, letters) => {
    const given = atEach((p) => answer(anInput(p, [anItem()], { spent }), p, budgetTo('c', 5700)));
    expect(given).toEqual(byPlatform(letters));
  });
});

describe.each(PLATFORMS)('%s: a campaign that is being made', (platform) => {
  const create = createOf('n1', 6000, '2027-02-01', platform);
  const start = statusTo(null, 'active', 'n1');
  const dearer = createOf('n1', 9000, '2027-02-01', platform);

  it('a pause of it lowers and a start of it raises', () => {
    const input = anInput(platform, [], { inFlight: [create] });
    expect(answer(input, platform, statusTo(null, 'paused', 'n1'))).toBe('lowers');
    expect(answer(input, platform, start)).toBe('raises');
  });

  it('a create raises only when the campaign may be running already and gets dearer', () => {
    const made = anInput(platform, [], { inFlight: [create] });
    expect(answer(made, platform, dearer)).toBe('neither');
    const started = anInput(platform, [], { inFlight: [create, start] });
    expect(answer(started, platform, dearer)).toBe('raises');
    expect(answer(started, platform, create)).toBe('neither');
  });
});

describe('what it reads', () => {
  it('does not read the changes and the approvals of the input, and changes nothing', () => {
    const input = anInput('google', [anItem()]);
    const cut = changeOf('acc', budgetTo('c', 1000));
    const listed = {
      ...input,
      changes: [changeOf('acc', budgetTo('c', 500)), cut, cut],
      approved: null as unknown as string[],
    };
    expect(spendEffect(deepFreeze(listed), deepFreeze(cut))).toBe('lowers');
  });

  it('answers on broken data as the guard does, and never throws', () => {
    const input = anInput('google', [anItem()]);
    expect(answer(input, 'google', budgetTo('c', Number.NaN))).toBe('raises');
    expect(answer(input, 'google', endTo('c', '2027-02-30'))).toBe('raises');
    const [account] = input.accounts as [GuardAccount];
    const unread = { ...input, accounts: [{ ...account, timeZone: 'x' }] };
    expect(answer(unread, 'google', budgetTo('c', 9000))).toBe('raises');
    expect(answer(unread, 'google', endTo('c', '2027-02-10'))).toBe('raises');
    expect(answer(unread, 'google', statusTo('c', 'paused'))).toBe('lowers');
    // not higher than the budget there is: the guard lets the stop switch send it
    expect(answer(unread, 'google', budgetTo('c', 1000))).toBe('lowers');
    const none = { ...input, accounts: [] };
    expect(answer(none, 'google', budgetTo('c', 1000))).toBe('raises');
    expect(answer(none, 'google', statusTo('c', 'removed'))).toBe('lowers');
  });
});

// ---------- against the guard itself ----------

const BATCH = 2500;

/** The verdict of the guard on the change alone, asked as the stop switch asks. */
function safetyAllows(input: GuardInput, change: Change): boolean {
  const basis = { kind: 'safety' as const, cause: 'limit' as const, at: input.now };
  const [verdict] = guardChanges({ ...input, changes: [{ ...change, basis }] });
  return verdict?.verdict === 'allowed';
}

const inputs = {
  usual: guardInput(),
  plain: guardInput(true),
  broken: fc
    .tuple(guardInput(), fc.nat(), fc.nat())
    .map(([input, pick, which]) => broken(input, pick, which)),
};

describe('against the guard, over 20,000 generated inputs', () => {
  it.each<[keyof typeof inputs, number]>([
    ['usual', 1],
    ['usual', 2],
    ['usual', 3],
    ['usual', 4],
    ['usual', 5],
    ['plain', 6],
    ['broken', 7],
    ['broken', 8],
  ])(
    '%s, seed %i: lowers as the stop switch may, raises as the guard weighs',
    async (kind, seed) => {
      const wrong: string[] = [];
      const seen = { lowers: 0, raises: 0, neither: 0 };
      const sample = await fc.sample(inputs[kind], { numRuns: BATCH, seed });
      for (const [n, input] of sample.entries()) {
        const change = input.changes[n % input.changes.length] as Change;
        const given = spendEffect(input, change);
        seen[given] += 1;
        const isAllowed = safetyAllows(input, change);
        const { isRaising } = weigh(openLedger(input), change);
        // `neither` is what is left: not for the stop switch, and nothing the guard weighs as a raise
        const isRight = (given === 'lowers') === isAllowed && (given === 'raises') === isRaising;
        if (!isRight && wrong.length < 3) {
          wrong.push(
            `${given}, allowed ${isAllowed}, raising ${isRaising}: ${JSON.stringify({ change, input })}`,
          );
        }
      }
      expect(wrong).toEqual([]);
      expect(sample).toHaveLength(BATCH);
      expect(seen.lowers).toBeGreaterThan(200);
      expect(seen.raises).toBeGreaterThan(200);
      expect(seen.neither).toBeGreaterThan(50);
    },
  );
});
