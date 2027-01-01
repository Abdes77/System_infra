// `/trials`, the versions of an offer and what an offer can give (docs/design/part-42.md 4.5): one row
// an offer, drafts, a save that makes a version and the sentence before it, earlier versions, an
// offer without an end, kinds of record, what follows and the texts. The fake answers as the
// procedures of `packages/server-admin/src/procedures/trials.ts` do; every input is checked against
// the contract's own schema.
import {
  type Plan,
  type TrialOffer,
  type TrialOfferSaveInput,
  trialOfferSaveInputSchema,
} from '@erp/api-contract-admin';
import { TRIAL_DEFAULTS, withTrialGuards } from '@erp/config';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  makesVersion,
  offersQuery,
  openedWith,
  validateTrialsSearch,
} from '../src/routes/trials/queries';
import { differences, rowsOf } from '../src/routes/trials/versions';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  list: vi.fn(),
  save: vi.fn(),
  end: vi.fn(),
  reoffer: vi.fn(),
  figures: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    trials: {
      offers: {
        list: fake.list,
        save: fake.save,
        end: fake.end,
        reoffer: fake.reoffer,
        figures: fake.figures,
      },
    },
    plans: {
      list: async () => ({
        plans: [
          { key: 'small', name: 'Small', status: 'active' },
          { key: 'large', name: 'Large', status: 'active' },
        ] as Plan[],
      }),
    },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));

const { TrialsPage } = await import('../src/routes/trials/page');

const offer = (over: Partial<TrialOffer>): TrialOffer => ({
  id: 'a1',
  family: 'a1',
  offered: true,
  scope: 'campaign',
  code: 'autumn-fair',
  planKey: 'small',
  email: null,
  days: 20,
  cardRequired: false,
  featuresOff: ['domains.custom'],
  limits: { ...TRIAL_DEFAULTS.limits, 'records.count': 300 },
  recordTypes: null,
  nextFamily: null,
  perPerson: 1,
  title: null,
  description: null,
  maxUses: 40,
  uses: 2,
  validUntil: '2099-03-01T12:00:00.000Z',
  status: 'active',
  createdBy: 's1',
  createdAt: '2026-12-01T08:00:00.000Z',
  version: 'v1',
  ...over,
});
/** Three versions of one offer: the days changed first, then the limit and the title. */
const FIRST = offer({ offered: false });
const SECOND = offer({
  id: 'a2',
  offered: false,
  days: 30,
  createdAt: '2026-12-02T08:00:00.000Z',
});
const THIRD = offer({
  id: 'a3',
  days: 30,
  limits: { ...TRIAL_DEFAULTS.limits, 'records.count': 900 },
  title: { en: 'Autumn' },
  createdAt: '2026-12-03T08:00:00.000Z',
});
const OTHER = offer({
  id: 'b1',
  family: 'b1',
  scope: 'plan',
  code: null,
  planKey: 'large',
  title: { en: 'Start large' },
  createdAt: '2026-11-01T08:00:00.000Z',
});
const DRAFT = offer({
  id: 'c1',
  family: 'c1',
  code: 'winter-fair',
  status: 'draft',
  uses: 0,
  createdAt: '2026-12-05T08:00:00.000Z',
});

let stored: TrialOffer[];
/** What the next save is refused for, by field or as the reason of a conflict. */
let refused: { path: string; code: string }[] | string | null;
let made: number;
let page: Awaited<ReturnType<typeof mount>>;

const draw = async (url = '/trials') => {
  const root = createRootRoute();
  const trials = createRoute({
    getParentRoute: () => root,
    path: '/trials',
    validateSearch: validateTrialsSearch,
    component: TrialsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([trials]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};

const label = (name: string) => tx(`trialsPage.${name}`);
const named = (name: string) => tx(`trialsPage.field.${name}`);
const issue = (name: string) => tx(`trialsPage.issue.${name}`);
const rowIds = () =>
  [...page.host.querySelectorAll('tr[data-offer]')].map((r) => r.getAttribute('data-offer'));
const row = (id: string) => page.host.querySelector<HTMLElement>(`tr[data-offer="${id}"]`);
const said = () => page.host.querySelector('[data-slot="page-said"]')?.textContent;
const openNew = () => click(button(page.host, label('create')));
const openOffer = (who: string) => click(button(page.host, tx('trialsPage.changeName', { who })));
const save = () => click(button(dialog(), 'Save'));
const saveDraft = () => click(button(dialog(), label('saveDraft')));
const publish = () => click(button(dialog(), label('publish')));
const lastSaved = () => fake.save.mock.calls.at(-1)?.[0] as TrialOfferSaveInput;
/** The sentence before a save that makes a version. */
const note = () => dialog().querySelector('[data-slot="form-note"]')?.textContent;
const radio = (name: string, value: string) =>
  dialog().querySelector<HTMLInputElement>(
    `input[name="${name}"][value="${value}"]`,
  ) as HTMLInputElement;
const has = (text: string) =>
  [...dialog().querySelectorAll('label')].some((l) => (l.textContent ?? '').startsWith(text));
const choose = async (control: Element, value: string) => {
  const select = control as HTMLSelectElement;
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};
const versionsShown = () =>
  [...dialog().querySelectorAll('[data-version]')].map((v) => v.getAttribute('data-version'));
const version = (id: string) =>
  dialog().querySelector<HTMLElement>(`[data-version="${id}"]`) as HTMLElement;
const title = (field: 'title' | 'description', tag = 'en') =>
  dialog().querySelector(`#offer-${field}_${tag}`) as HTMLInputElement;
const groupRefusal = (id: string) => {
  const group = dialog().querySelector(`[data-field="${id}"]`);
  return group?.getAttribute('data-invalid') === 'true'
    ? group.querySelector('[role="alert"]')?.textContent
    : undefined;
};
const addKind = async (key: string) => {
  await type(field(dialog(), label('newKind')), key);
  await click(button(dialog(), label('addKind')));
};

beforeEach(() => {
  stored = [DRAFT, THIRD, SECOND, FIRST, OTHER];
  refused = null;
  made = 0;
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.figures.mockReset().mockResolvedValue({ offers: [] });
  fake.list
    .mockReset()
    .mockImplementation(async (v: { scope?: string; status?: string; planKey?: string }) =>
      structuredClone({
        offers: stored.filter(
          (o) =>
            (!v.scope || o.scope === v.scope) &&
            (!v.status || o.status === v.status) &&
            (!v.planKey || o.planKey === v.planKey),
        ),
      }),
    );
  fake.save.mockReset().mockImplementation(async (sent: TrialOfferSaveInput) => {
    const { id, expectedVersion, days, ...input } = trialOfferSaveInputSchema.parse(sent);
    const current = stored.find((o) => o.id === id);
    if (typeof refused === 'string') throw refusal('CONFLICT', { reason: refused });
    if (refused) throw refusal('VALIDATION', { issues: refused });
    if (id !== undefined && (current?.version !== expectedVersion || !current?.offered)) {
      throw refusal('CONFLICT', { reason: 'stale' });
    }
    made += 1;
    const { days: _, ...before } = current ?? offer({ uses: 0, title: null });
    const next: TrialOffer = {
      ...before,
      ...(input as Partial<TrialOffer>),
      ...(days === null ? {} : { days }),
      limits: withTrialGuards(input.limits ?? {}),
      status: input.status ?? current?.status ?? 'active',
      id: id ?? `n${made}`,
      family: current?.family ?? `n${made}`,
      version: `w${made}`,
    };
    if (current && current.status !== 'draft' && differences(current, next).length > 0) {
      next.id = `n${made}`;
      next.createdAt = '2026-12-09T08:00:00.000Z';
      stored = stored.map((o) => (o.family === current.family ? { ...o, offered: false } : o));
    } else if (!current) next.createdAt = '2026-12-09T08:00:00.000Z';
    stored = [next, ...stored.filter((o) => o.id !== next.id)];
    return structuredClone(next);
  });
  fake.reoffer.mockReset().mockImplementation(async ({ id }: { id: string }) => {
    const again = stored.find((o) => o.id === id) as TrialOffer;
    stored = stored.map((o) => (o.family === again.family ? { ...o, offered: o.id === id } : o));
    return structuredClone({ ...again, offered: true });
  });
  fake.end.mockReset().mockImplementation(async ({ id }: { id: string }) => {
    const ended = stored.find((o) => o.id === id) as TrialOffer;
    stored = stored.map((o) => (o.family === ended.family ? { ...o, status: 'ended' } : o));
    return structuredClone({ ...ended, status: 'ended' });
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await page?.unmount();
});

describe('one row an offer', () => {
  it('the offered version stands for three, and a draft says that it is one', async () => {
    await draw();
    expect(rowIds()).toEqual(['c1', 'a3', 'b1']);
    expect(row('c1')?.textContent).toContain(label('statusValue.draft'));
    expect(row('a3')?.textContent).toContain(label('statusValue.active'));
  });

  it('without an offered version it is the newest one', () => {
    const ended = [FIRST, SECOND, { ...THIRD, offered: false }];
    expect(rowsOf(ended).map((r) => r.offer.id)).toEqual(['a3']);
  });

  it('an older server knows no versions: each offer is one row, and can be opened', async () => {
    const { family: _f, offered: _o, recordTypes: _r, nextFamily: _n, ...old } = THIRD;
    const { perPerson: _p, title: _t, description: _d, ...plain } = old;
    stored = [plain, { ...plain, id: 'z1', code: 'old-fair' }];
    await draw();
    expect(rowIds().sort()).toEqual(['a3', 'z1']);
    await openOffer('old-fair');
    expect(radio('offer-kinds', 'all').checked).toBe(true);
    expect(versionsShown()).toEqual([]);
    expect(note()).toBe('');
  });

  it('"Draft" is a filter, asked of the server', async () => {
    await draw('/trials?status=draft');
    expect(fake.list).toHaveBeenCalledWith({ status: 'draft' });
    expect(rowIds()).toEqual(['c1']);
  });

  it('an offer without an end says so in the column of the days', async () => {
    const { days: _, ...endless } = THIRD;
    stored = [endless];
    await draw();
    const cells = row('a3')?.querySelector(`[data-label="${label('days')}"]`);
    expect(cells?.textContent).toBe(label('noEndShort'));
  });

  it('a draft has no link to copy; it can be ended', async () => {
    await draw();
    const names = [...(row('c1')?.querySelectorAll('button') ?? [])].map((b) =>
      b.getAttribute('aria-label'),
    );
    expect(names).toEqual([
      tx('trialsPage.changeName', { who: 'winter-fair' }),
      tx('trialsPage.endName', { who: 'winter-fair' }),
    ]);
  });
});

describe('a save that makes a version', () => {
  it('is said before it, and leaves one row, the new version', async () => {
    await draw();
    await openOffer('autumn-fair');
    expect(note()).toBe('');
    await type(field(dialog(), named('days')), '45');
    expect(note()).toBe(label('newVersion'));
    await save();
    expect(lastSaved()).toMatchObject({ id: 'a3', expectedVersion: 'v1', days: 45 });
    expect(lastSaved().status).toBeUndefined();
    expect(rowIds()).toEqual(['n1', 'c1', 'b1']);
    expect(row('n1')?.textContent).toContain('45');
    await openOffer('autumn-fair');
    expect(versionsShown()).toEqual(['a3', 'a2', 'a1']);
  });

  it('nothing is said for how often, until when, or a value typed back', async () => {
    await draw();
    await openOffer('autumn-fair');
    await type(field(dialog(), named('maxUses')), '90');
    await type(field(dialog(), named('validUntil')), '2099-05-01T10:00');
    expect(note()).toBe('');
    await type(field(dialog(), named('days')), '31');
    expect(note()).toBe(label('newVersion'));
    await type(field(dialog(), named('days')), '30');
    expect(note()).toBe('');
    await save();
    expect(rowIds()).toEqual(['c1', 'a3', 'b1']);
    expect(row('a3')?.textContent).toContain('90');
  });

  it('is foreseen for every part of what an offer gives, and for no draft', () => {
    const from = openedWith(THIRD);
    const changes: Record<string, Partial<typeof from.values>> = {
      noEnd: { noEnd: true },
      card: { cardRequired: true },
      off: { featuresOff: [] },
      limits: { limits: { ...from.values.limits, 'records.count': '5' } },
      kinds: { allKinds: false, recordTypes: ['task'] },
      next: { nextFamily: 'b1' },
      title: { title_en: 'Other' },
      text: { description_en: 'More' },
      'no number': { days: 'x' },
    };
    for (const [name, change] of Object.entries(changes)) {
      expect(makesVersion({ ...from.values, ...change }, from), name).toBe(true);
    }
    // What is hidden or is not sent changes nothing.
    for (const change of [{ perPerson: '7' }, { title_en: ' Autumn ' }, { newKind: 'x' }]) {
      expect(makesVersion({ ...from.values, ...change }, from), JSON.stringify(change)).toBe(false);
    }
    const draft = openedWith(DRAFT);
    expect(makesVersion({ ...draft.values, days: '9' }, draft)).toBe(false);
  });

  it('an older list that arrives after it does not bring the version before back', async () => {
    await draw();
    let answer: () => void = () => {};
    fake.list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve({ offers: [DRAFT, THIRD, SECOND, FIRST, OTHER] });
      }),
    );
    await openOffer('autumn-fair');
    await act(async () => {
      void page.client.invalidateQueries({ queryKey: offersQuery({}).queryKey });
    });
    await type(field(dialog(), named('days')), '45');
    await save();
    answer();
    await settle();
    expect(rowIds()).toEqual(['n1', 'c1', 'b1']);
  });

  it('after stale: one row, theirs, and the next save is on it', async () => {
    await draw();
    await openOffer('autumn-fair');
    await type(field(dialog(), named('maxUses')), '7');
    stored = [
      { ...THIRD, id: 'a4', days: 60, version: 'x1', createdAt: '2026-12-08T08:00:00.000Z' },
      ...stored.map((o) => (o.family === 'a1' ? { ...o, offered: false } : o)),
    ];
    await save();
    expect(dialog().textContent).toContain(tx('pageParts.issue.stale'));
    expect(field(dialog(), named('maxUses')).value).toBe('7');
    expect(field(dialog(), named('days')).value).toBe('60');
    expect(rowIds()).toEqual(['a4', 'c1', 'b1']);
    await save();
    expect(lastSaved()).toMatchObject({ id: 'a4', expectedVersion: 'x1', maxUses: 7, days: 60 });
    expect(rowIds()).toEqual(['a4', 'c1', 'b1']);
  });
});

describe('after stale nothing that was typed is hidden and then not sent', () => {
  const changeAt = (id: string, over: Partial<TrialOffer>) => {
    const { days: _, ...rest } = stored.find((o) => o.id === id) as TrialOffer;
    const next = { ...rest, version: 'x1', ...over } as TrialOffer;
    stored = stored.map((o) => (o.id === id ? next : o));
  };
  const helpOf = (id: string) => dialog().querySelector(`#${id}-help`)?.textContent ?? '';

  it('days, while a colleague chose no end: theirs is named, and the days are sent', async () => {
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('days')), '45');
    changeAt('c1', {});
    await saveDraft();
    expect(radio('offer-length', 'days').checked).toBe(true);
    expect(field(dialog(), named('days')).value).toBe('45');
    expect(helpOf('offer-length')).toBe(tx('pageParts.newest', { value: label('noEndShort') }));
    await saveDraft();
    expect(lastSaved()).toMatchObject({ id: 'c1', expectedVersion: 'x1', days: 45 });
  });

  it('no end, while a colleague changed the days: both are said, and no end is sent', async () => {
    await draw();
    await openOffer('winter-fair');
    await click(radio('offer-length', 'none'));
    changeAt('c1', { days: 60 });
    await saveDraft();
    expect(radio('offer-length', 'none').checked).toBe(true);
    expect(helpOf('offer-length')).toBe(
      tx('pageParts.newest', { value: `${label('endsAfter')}: 60` }),
    );
    await saveDraft();
    expect(lastSaved()).toMatchObject({ id: 'c1', days: null });
  });

  it('an added kind, while a colleague chose all kinds; and the other way round', async () => {
    stored = [{ ...DRAFT, recordTypes: ['person'] }, ...stored.slice(1)];
    await draw();
    await openOffer('winter-fair');
    await addKind('visit');
    changeAt('c1', { days: 20, recordTypes: null });
    await saveDraft();
    expect(radio('offer-kinds', 'some').checked).toBe(true);
    expect(helpOf('offer-recordTypes')).toBe(tx('pageParts.newest', { value: label('allKinds') }));
    await saveDraft();
    expect(lastSaved()).toMatchObject({ recordTypes: ['person', 'visit'] });

    await openOffer('winter-fair');
    await click(radio('offer-kinds', 'all'));
    changeAt('c1', { days: 20, recordTypes: ['person', 'plot'], version: 'x2' });
    await saveDraft();
    expect(helpOf('offer-recordTypes')).toBe(
      tx('pageParts.newest', { value: `${label('someKinds')}: person, plot` }),
    );
    await saveDraft();
    expect(lastSaved()).toMatchObject({ expectedVersion: 'x2', recordTypes: null });
  });

  it('a draft a colleague published: what is fixed since is theirs, which is said, and the rest stays', async () => {
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('code')), 'snow-fair');
    await choose(field(dialog(), label('plan')), 'large');
    await type(field(dialog(), named('days')), '45');
    changeAt('c1', { days: 20, status: 'active' });
    await saveDraft();
    expect(dialog().textContent).toContain(label('publishedMeanwhile'));
    const code = field(dialog(), named('code'));
    expect([code.value, code.matches(':disabled')]).toEqual(['winter-fair', true]);
    expect(field(dialog(), named('days')).value).toBe('45');
    await save();
    expect(lastSaved()).toMatchObject({
      ...{ id: 'c1', expectedVersion: 'x1', scope: 'campaign' },
      ...{ code: 'winter-fair', planKey: 'small', days: 45 },
    });
    expect(said()).toBe(tx('trialsPage.saved', { who: 'winter-fair' }));
  });

  it('a draft a colleague published, with nothing typed that is fixed: nothing is said of it', async () => {
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('days')), '45');
    changeAt('c1', { days: 20, status: 'active' });
    await saveDraft();
    expect(dialog().textContent).toContain(tx('pageParts.newestHere'));
    expect(dialog().textContent).not.toContain(label('publishedMeanwhile'));
  });
});

describe('a new offer whose save got no answer', () => {
  const fillNew = async () => {
    await openNew();
    await type(field(dialog(), named('code')), 'spring-fair');
    await choose(field(dialog(), label('plan')), 'large');
    await type(field(dialog(), named('days')), '14');
  };
  const drafts = () => stored.filter((o) => o.code === 'spring-fair');
  /** The next save is stored, in lower case as the server does, and its answer is lost. */
  const loseAnswer = () => {
    const store = fake.save.getMockImplementation() as (v: unknown) => Promise<unknown>;
    fake.save.mockImplementationOnce(async (input: TrialOfferSaveInput) => {
      await store({ ...input, code: input.code?.toLowerCase() ?? null });
      throw new TypeError('Failed to fetch');
    });
  };

  it('and was stored: the next save changes that one and makes no second', async () => {
    await draw();
    await fillNew();
    await type(field(dialog(), named('code')), 'Spring-Fair');
    loseAnswer();
    await saveDraft();
    expect(dialog().isConnected).toBe(true);
    expect(drafts()).toHaveLength(1);
    await type(field(dialog(), named('days')), '15');
    await saveDraft();
    expect(stored.filter((o) => o.code?.toLowerCase() === 'spring-fair')).toMatchObject([
      { days: 15, status: 'draft' },
    ]);
    expect(rowIds()).toHaveLength(4);
  });

  it('and was stored, and the code is another by now: that draft gets it', async () => {
    await draw();
    await fillNew();
    loseAnswer();
    await saveDraft();
    await type(field(dialog(), named('code')), 'meadow-fair');
    await saveDraft();
    expect(drafts()).toHaveLength(0);
    expect(stored.filter((o) => o.code === 'meadow-fair')).toHaveLength(1);
    expect(rowIds()).toHaveLength(4);
  });

  it('while a colleague made one for the same: theirs is never changed, and the server refuses', async () => {
    await draw();
    await fillNew();
    fake.save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await saveDraft();
    const theirs = offer({
      ...{ id: 'z1', family: 'z1', code: 'spring-fair', planKey: 'large', createdBy: 's2' },
      ...{ days: 60, status: 'draft' as const },
    });
    stored = [theirs, ...stored];
    refused = 'code_taken';
    await saveDraft();
    expect(lastSaved().id).toBeUndefined();
    expect(refusalAt(field(dialog(), named('code')))).toBe(issue('code_taken'));
    expect(stored[0]).toEqual(theirs);
  });

  it('and was not stored: the next save makes it', async () => {
    await draw();
    await fillNew();
    fake.save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await saveDraft();
    expect(drafts()).toHaveLength(0);
    await saveDraft();
    expect(lastSaved().id).toBeUndefined();
    expect(drafts()).toHaveLength(1);
  });
});

describe('what is fixed once an offer is published', () => {
  it('for whom, the code and the plan can be read and not typed, with the reason', async () => {
    await draw();
    await openOffer('autumn-fair');
    const code = field(dialog(), named('code'));
    expect([code.value, code.matches(':disabled')]).toEqual(['autumn-fair', true]);
    expect(dialog().querySelector(`#${code.id}-help`)?.textContent).toBe(label('codeFixed'));
    expect(field(dialog(), label('plan')).matches(':disabled')).toBe(true);
    expect(radio('offer-scope', 'plan').matches('fieldset:disabled *')).toBe(true);
  });

  it('in a draft they can be changed', async () => {
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('code')), 'snow-fair');
    await choose(field(dialog(), label('plan')), 'large');
    await saveDraft();
    expect(lastSaved()).toMatchObject({
      id: 'c1',
      code: 'snow-fair',
      planKey: 'large',
      status: 'draft',
    });
  });
});

describe('a draft', () => {
  it('is made, changed and published, which asks once; only then it has a link', async () => {
    await draw();
    await openNew();
    await type(field(dialog(), named('code')), 'easter-fair');
    await choose(field(dialog(), label('plan')), 'small');
    await type(field(dialog(), named('days')), '10');
    await saveDraft();
    expect(lastSaved()).toMatchObject({ code: 'easter-fair', status: 'draft' });
    expect(said()).toBe(tx('trialsPage.savedDraft', { who: 'easter-fair' }));
    const link = () =>
      buttonsIn(page.host, tx('trialsPage.copyName', { who: 'easter-fair' })).length;
    expect(link()).toBe(0);

    await openOffer('easter-fair');
    await type(field(dialog(), named('days')), '12');
    // A draft is changed, so no version is made and nothing is said of one.
    expect(note()).toBe('');
    await saveDraft();
    expect(rowIds()).toEqual(['n1', 'c1', 'a3', 'b1']);

    await openOffer('easter-fair');
    await publish();
    expect(dialogs()).toBe(2);
    expect(dialog().textContent).toContain(label('publishText'));
    expect(fake.save).toHaveBeenCalledTimes(2);
    await publish();
    expect(lastSaved()).toMatchObject({ id: 'n1', days: 12, status: 'active' });
    expect(dialogs()).toBe(0);
    expect(said()).toBe(tx('trialsPage.published', { who: 'easter-fair' }));
    expect(link()).toBe(1);
  });

  it('"Cancel" in the question publishes nothing and keeps what was typed', async () => {
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('days')), '33');
    await publish();
    await click(button(dialog(), 'Cancel'));
    await settle();
    expect(fake.save).not.toHaveBeenCalled();
    expect(field(dialog(), named('days')).value).toBe('33');
    // The drawer is free again.
    await publish();
    expect(dialogs()).toBe(2);
  });

  it('that was not changed is not saved again, but can be published', async () => {
    await draw();
    await openOffer('winter-fair');
    await saveDraft();
    expect(dialog().textContent).toContain(issue('nothing'));
    expect(fake.save).not.toHaveBeenCalled();
    await publish();
    await publish();
    expect(lastSaved()).toMatchObject({ id: 'c1', status: 'active' });
  });

  it('a refusal of publishing stands in the drawer, with what was typed', async () => {
    refused = 'code_taken';
    await draw();
    await openOffer('winter-fair');
    await type(field(dialog(), named('days')), '33');
    await publish();
    await publish();
    await settle();
    expect(dialogs()).toBe(1);
    expect(refusalAt(field(dialog(), named('code')))).toBe(issue('code_taken'));
    expect(field(dialog(), named('days')).value).toBe('33');
  });
});

describe('earlier versions', () => {
  it('say when they were made and what they give differently from the next one', async () => {
    await draw();
    await openOffer('autumn-fair');
    expect(versionsShown()).toEqual(['a2', 'a1']);
    const differs = (id: string) =>
      [...version(id).querySelectorAll('[data-differs]')].map((d) => d.textContent);
    expect(differs('a2')).toEqual([
      tx('trialsPage.differs', {
        field: label('content.limits'),
        value: `${tx('limitNames.records_count')}: 300`,
      }),
      tx('trialsPage.differs', {
        field: label('content.title'),
        value: tx('pageParts.nothing'),
      }),
    ]);
    expect(differs('a1')).toEqual([
      tx('trialsPage.differs', { field: label('content.days'), value: '20' }),
    ]);
    expect(version('a1').textContent).toContain('2026');
  });

  it('"Offer this version again" asks, and the row is then that version', async () => {
    await draw();
    await openOffer('autumn-fair');
    await click(version('a1').querySelector('button') as HTMLElement);
    expect(dialogs()).toBe(2);
    expect(fake.reoffer).not.toHaveBeenCalled();
    await click(button(dialog(), label('reoffer')));
    expect(fake.reoffer).toHaveBeenCalledExactlyOnceWith({ id: 'a1' });
    expect(dialogs()).toBe(0);
    expect(said()).toBe(tx('trialsPage.reoffered', { who: 'autumn-fair' }));
    expect(rowIds()).toEqual(['c1', 'a1', 'b1']);
    await openOffer('autumn-fair');
    expect(versionsShown()).toEqual(['a3', 'a2']);
  });

  it('a refusal is said in the question', async () => {
    fake.reoffer.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'id', code: 'not_active' }] }),
    );
    await draw();
    await openOffer('autumn-fair');
    await click(version('a2').querySelector('button') as HTMLElement);
    await click(button(dialog(), label('reoffer')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(issue('not_active'));
    expect(rowIds()).toContain('a3');
  });

  it('are read at each opening, also while the table shows a filtered list', async () => {
    await draw('/trials?status=active');
    await openOffer('autumn-fair');
    await click(button(dialog(), 'Cancel'));
    stored = [
      { ...THIRD, id: 'a4', days: 60, createdAt: '2026-12-08T08:00:00.000Z' },
      ...stored.map((o) => (o.family === 'a1' ? { ...o, offered: false } : o)),
    ];
    await act(async () => {
      await page.client.invalidateQueries({
        queryKey: offersQuery({ status: 'active' }).queryKey,
        exact: true,
      });
    });
    await settle();
    await openOffer('autumn-fair');
    expect(versionsShown()).toEqual(['a3', 'a2', 'a1']);
  });

  it('say so when they could not be read', async () => {
    await draw('/trials?status=active');
    fake.list.mockRejectedValue(new Error('away'));
    await openOffer('autumn-fair');
    await settle();
    expect(dialog().querySelector('[data-slot="versions-failed"]')?.textContent).toBe(
      label('versionsFailed'),
    );
  });

  it('wait while something is typed, which offering one again would drop', async () => {
    await draw();
    await openOffer('autumn-fair');
    await type(field(dialog(), named('days')), '45');
    expect(version('a1').querySelector('button')?.matches(':disabled')).toBe(true);
    expect(dialog().textContent).toContain(label('earlierBlocked'));
  });

  it('whoever may not change offers reads them only', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    await click(button(page.host, tx('trialsPage.viewName', { who: 'autumn-fair' })));
    expect(versionsShown()).toEqual(['a2', 'a1']);
    expect(dialog().querySelectorAll('[data-version] button')).toHaveLength(0);
    for (const name of ['Save', label('publish'), label('saveDraft')]) {
      expect(buttonsIn(dialog(), name), name).toHaveLength(0);
    }
  });
});

describe('what an offer can give', () => {
  /** A new offer with all that is needed but its length. */
  const begin = async () => {
    await draw();
    await openNew();
    await type(field(dialog(), named('code')), 'easter-fair');
    await choose(field(dialog(), label('plan')), 'small');
  };

  it('with an end, a card, all kinds and an offer that follows', async () => {
    await begin();
    await type(field(dialog(), named('days')), '14');
    await click(field(dialog(), label('cardRequired')));
    const next = field(dialog(), named('nextFamily')) as unknown as HTMLSelectElement;
    // Published offers, by title or code; a draft cannot follow.
    expect([...next.options].map((o) => [o.value, o.textContent])).toEqual([
      ['', label('noNext')],
      ['a1', 'Autumn (autumn-fair)'],
      ['b1', `Start large (${tx('trialsPage.everyone', { plan: 'Large' })})`],
    ]);
    await choose(next, 'b1');
    await saveDraft();
    expect(lastSaved()).toMatchObject({
      days: 14,
      cardRequired: true,
      recordTypes: null,
      nextFamily: 'b1',
    });
    expect(lastSaved()).not.toHaveProperty('perPerson');
  });

  it('without an end: no days, no card and nothing that follows; workspaces a person', async () => {
    await begin();
    await click(field(dialog(), label('cardRequired')));
    await choose(field(dialog(), named('nextFamily')), 'b1');
    await click(radio('offer-length', 'none'));
    expect([has(named('days')), has(label('cardRequired')), has(named('nextFamily'))]).toEqual([
      false,
      false,
      false,
    ]);
    const perPerson = field(dialog(), named('perPerson'));
    expect(perPerson.value).toBe('1');
    await type(perPerson, '3');
    await saveDraft();
    expect(lastSaved()).toMatchObject({
      days: null,
      cardRequired: false,
      nextFamily: null,
      perPerson: 3,
    });
  });

  it('chosen kinds: added one by one, by Enter too, and removed', async () => {
    await begin();
    await click(radio('offer-length', 'none'));
    expect(dialog().querySelector('[data-slot="kinds-note"]')).toBeNull();
    await click(radio('offer-kinds', 'some'));
    expect(dialog().querySelector('[data-slot="kinds-note"]')?.textContent).toBe(
      label('kindsNote'),
    );
    await addKind('task');
    const more = field(dialog(), label('newKind'));
    expect([more.value, document.activeElement === more]).toEqual(['', true]);
    await type(more, 'person');
    await press('Enter');
    expect(fake.save).not.toHaveBeenCalled();
    await addKind('car');
    await click(button(dialog(), tx('trialsPage.removeKind', { name: 'car' })));
    await saveDraft();
    expect(lastSaved().recordTypes).toEqual(['person', 'task']);
  });

  it('a kind that is typed and not added is not lost: the save says so', async () => {
    await begin();
    await type(field(dialog(), named('days')), '14');
    await click(radio('offer-kinds', 'some'));
    await type(field(dialog(), label('newKind')), 'task');
    await saveDraft();
    expect(fake.save).not.toHaveBeenCalled();
    expect(groupRefusal('offer-recordTypes')).toBe(issue('recordTypes.not_added'));
    expect(field(dialog(), label('newKind')).value).toBe('task');
  });

  it('title and text by language, without the spaces around them; empty is none', async () => {
    await begin();
    await type(field(dialog(), named('days')), '14');
    await type(title('title'), ' For the fair ');
    await type(title('description', 'ar-XB'), 'Text');
    await saveDraft();
    expect(lastSaved()).toMatchObject({
      title: { en: 'For the fair' },
      description: { 'ar-XB': 'Text' },
    });
    await openOffer('easter-fair');
    await type(title('title'), '');
    await type(title('description', 'ar-XB'), '');
    await saveDraft();
    expect(lastSaved()).toMatchObject({ title: null, description: null });
  });

  it('the next offer stays chosen when it has ended, and a stored offer opens as it is', async () => {
    const { days: _, ...endless } = THIRD;
    stored = [
      { ...THIRD, nextFamily: 'b1', recordTypes: ['task'] },
      { ...OTHER, status: 'ended' },
      { ...endless, id: 'd1', family: 'd1', code: 'for-good', perPerson: 4 },
    ];
    await draw();
    await openOffer('autumn-fair');
    expect(field(dialog(), named('nextFamily')).value).toBe('b1');
    expect(radio('offer-kinds', 'some').checked).toBe(true);
    expect(dialog().querySelector('[data-kind="task"]')).not.toBeNull();
    await press('Escape');
    await openOffer('for-good');
    expect(radio('offer-length', 'none').checked).toBe(true);
    expect(field(dialog(), named('perPerson')).value).toBe('4');
  });
});

describe('each refusal stands at its field, and nothing typed is lost', () => {
  const at = (name: string) => () => refusalAt(field(dialog(), named(name)));
  it.each<[string, string, string, () => string | undefined]>([
    ['code', 'immutable', 'immutable', at('code')],
    ['planKey', 'immutable', 'immutable', () => refusalAt(field(dialog(), label('plan')))],
    ['days', 'out_of_range', 'days.out_of_range', at('days')],
    ['nextFamily', 'unknown_offer', 'nextFamily.unknown_offer', at('nextFamily')],
    [
      'recordTypes',
      'invalid_key',
      'recordTypes.invalid_key',
      () => groupRefusal('offer-recordTypes'),
    ],
    [
      'limits.records.count',
      'card_seats',
      'card_seats',
      () => refusalAt(dialog().querySelector('[id="offer-limit-records.count"]') as HTMLElement),
    ],
  ])('%s: %s', async (path, code, text, shown) => {
    refused = [{ path, code }];
    await draw();
    await openOffer('autumn-fair');
    await type(title('description'), 'What was typed');
    await save();
    expect(shown()).toBe(issue(text));
    expect(title('description').value).toBe('What was typed');
  });

  it('days: no_export, where there is no field of days', async () => {
    refused = [{ path: 'days', code: 'no_export' }];
    await draw();
    await openOffer('autumn-fair');
    await click(radio('offer-length', 'none'));
    await save();
    expect(groupRefusal('offer-length')).toBe(issue('days.no_export'));
    expect(document.activeElement).toBe(dialog().querySelector('[data-field="offer-length"]'));
    expect(radio('offer-length', 'none').checked).toBe(true);
  });

  it('perPerson, and a text that is too long in its language', async () => {
    refused = [
      { path: 'perPerson', code: 'out_of_range' },
      { path: 'title.ar-XB', code: 'too_long' },
    ];
    await draw();
    await openOffer('autumn-fair');
    await click(radio('offer-length', 'none'));
    await type(title('title', 'ar-XB'), 'x'.repeat(81));
    await save();
    expect(refusalAt(field(dialog(), named('perPerson')))).toBe(issue('perPerson.out_of_range'));
    expect(refusalAt(title('title', 'ar-XB'))).toBe(tx('pageParts.issue.too_long'));
    expect(refusalAt(title('title'))).toBeUndefined();
  });

  it('plan_offer_exists stands at the plan', async () => {
    refused = 'plan_offer_exists';
    await draw();
    await openOffer('winter-fair');
    await publish();
    await publish();
    await settle();
    expect(refusalAt(field(dialog(), label('plan')))).toBe(issue('plan_offer_exists'));
  });
});

describe('with the keyboard, and for a screen reader', () => {
  it('publishes a draft and is back at its row', async () => {
    await draw();
    const opener = button(page.host, tx('trialsPage.changeName', { who: 'winter-fair' }));
    opener.focus();
    await press('Enter');
    title('description').focus();
    await tabTo(button(dialog(), label('publish')));
    await press('Enter');
    await tabTo(button(dialog(), label('publish')));
    await press('Enter');
    expect(lastSaved()).toMatchObject({ id: 'c1', status: 'active' });
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('the focus stays at the row whose version changed', async () => {
    await draw();
    const opener = button(page.host, tx('trialsPage.changeName', { who: 'autumn-fair' }));
    opener.focus();
    await press('Enter');
    await type(field(dialog(), named('days')), '45');
    await press('Enter');
    expect(rowIds()).toContain('n1');
    expect(document.activeElement).toBe(opener);
    expect(row('n1')?.contains(opener)).toBe(true);
  });

  it('accessProblems finds nothing in the list, the drawer and both questions', async () => {
    await draw();
    expect(accessProblems(page.host)).toEqual([]);
    await openOffer('autumn-fair');
    await click(radio('offer-kinds', 'some'));
    await addKind('task');
    expect(accessProblems(dialog())).toEqual([]);
    await click(radio('offer-length', 'none'));
    expect(accessProblems(dialog())).toEqual([]);
    await press('Escape');
    await click(button(dialog(), tx('pageParts.discard')));
    await openOffer('autumn-fair');
    await click(version('a1').querySelector('button') as HTMLElement);
    expect(accessProblems(dialog())).toEqual([]);
    await click(button(dialog(), 'Cancel'));
    await press('Escape');
    await openOffer('winter-fair');
    await publish();
    expect(dialog().textContent).toContain(label('publishText'));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('accessProblems finds nothing in a drawer with a refusal at a group', async () => {
    refused = [{ path: 'days', code: 'no_export' }];
    await draw();
    await openOffer('autumn-fair');
    await click(radio('offer-length', 'none'));
    await save();
    expect(groupRefusal('offer-length')).toBeDefined();
    expect(accessProblems(dialog())).toEqual([]);
  });
});

it('the drawer has the numbers of each version, and none for an offer with one', async () => {
  const all = { signups: 9, workspaces: 4, paying: 2 };
  fake.figures.mockResolvedValue({
    offers: [
      {
        family: 'a1',
        versions: [
          { id: 'a1', signups: 5, workspaces: 3, paying: 2 },
          { id: 'a2', signups: 0, workspaces: 0, paying: 0 },
          { id: 'a3', signups: 4, workspaces: 1, paying: 0 },
        ],
        all,
      },
    ],
  });
  await draw();
  // The row has those of the whole offer, whichever version it shows.
  expect(
    [...(row('a3')?.querySelectorAll('[data-figure]') ?? [])].map((c) => c.textContent),
  ).toEqual(['9', '4', '2']);
  await openOffer('autumn-fair');
  const shown = [...dialog().querySelectorAll('tr[data-version-figures]')].map((r) => [
    r.getAttribute('data-version-figures'),
    ...[...r.querySelectorAll('[data-figure]')].map((cell) => cell.textContent),
  ]);
  // Numbered as the running trials name them, the first one made is 1.
  expect(
    [...dialog().querySelectorAll('tr[data-version-figures] th')].map((th) =>
      th.firstChild?.textContent?.trim(),
    ),
  ).toEqual(['3', '2', '1'].map((number) => tx('trialsPage.versionNumber', { number })));
  expect(dialog().textContent).toContain(tx('trialsPage.versionFiguresHelp'));
  // The list has asked; the drawer shows the same answer.
  expect(fake.figures).toHaveBeenCalledTimes(1);
  expect(shown).toEqual([
    ['a3', '4', '1', '0'],
    ['a2', '0', '0', '0'],
    ['a1', '5', '3', '2'],
  ]);
  expect(accessProblems(dialog())).toEqual([]);
  await press('Escape');
  await settle();
  await openOffer('winter-fair');
  expect(dialog().querySelector('[data-slot="version-figures"]')).toBeNull();
});
