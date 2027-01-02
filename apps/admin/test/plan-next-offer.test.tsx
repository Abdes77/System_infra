// "After a cancellation" on `/plans/$planKey` (TOF3S11, Q42.306): which offers staff can name for a plan, what the
// page says of the one that is named, and what the server refuses. The fake answers as `plans.*` and
// `trials.offers.list` do. Names and codes are this file's own.
import type { Plan, PlanSaveInput, TrialOffer } from '@erp/api-contract-admin';
import { planSaveInputSchema } from '@erp/api-contract-admin';
import { act, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  i18n,
  mount,
  refusal,
  tx,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  /** The plans of the list: those the offers are on. */
  plans: [] as { key: string; name: string; status: string }[],
  get: vi.fn(),
  save: vi.fn(),
  offers: vi.fn(),
}));
vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    plans: {
      list: async () => ({ plans: fake.plans }),
      get: fake.get,
      save: fake.save,
      prices: async ({ key }: { key: string }) => ({
        key,
        mode: null,
        saleCurrency: null,
        version: 'p1',
        today: null,
        todayProblem: null,
        unnoted: 0,
        lines: [],
      }),
    },
    billingPolicies: { list: async () => ({ policies: [] }) },
    tenants: { plans: async () => ({ plans: [] }) },
    trials: { offers: { list: fake.offers } },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, className }: { children: ReactNode; to: string; className?: string }) => (
    <a href={to} className={className}>
      {children}
    </a>
  ),
}));
const { PlanPage } = await import('../src/routes/plans/page');

const offer = (id: string, over: Partial<TrialOffer> = {}): TrialOffer => ({
  id,
  scope: 'campaign',
  code: `code-${id}`,
  planKey: 'small',
  email: null,
  cardRequired: false,
  featuresOff: [],
  limits: {},
  maxUses: null,
  uses: 0,
  validUntil: null,
  status: 'active',
  createdBy: 's1',
  createdAt: '2026-12-01T00:00:00.000Z',
  family: id,
  offered: true,
  title: { en: `Title ${id}` },
  ...over,
});
const named = (id: string) => `Title ${id} (code-${id})`;
const LATER = new Date(Date.now() + 86_400_000).toISOString();
const PAST = new Date(Date.now() - 86_400_000).toISOString();

let plan: Plan;
let offers: TrialOffer[];
let page: Awaited<ReturnType<typeof mount>>;
beforeEach(() => {
  plan = {
    key: 'grand',
    name: 'Grand',
    description: {},
    status: 'active',
    public: false,
    sort: 1,
    seatMin: 1,
    seatMax: null,
    billingPolicy: null,
    nextFamily: null,
    features: ['core', 'billing.offers'],
    limits: {},
    tenantCount: 4,
    version: 'v1',
  };
  offers = [offer('a'), offer('b')];
  fake.plans = [
    { key: 'small', name: 'Small', status: 'active' },
    { key: 'old', name: 'Old', status: 'retired' },
  ];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.get.mockReset().mockImplementation(async () => structuredClone(plan));
  fake.offers.mockReset().mockImplementation(async () => structuredClone({ offers }));
  fake.save.mockReset().mockImplementation(async (input: PlanSaveInput) => {
    const { expectedVersion, ...values } = planSaveInputSchema.parse(input);
    if (expectedVersion !== plan.version) throw refusal('CONFLICT', { reason: 'stale' });
    plan = { ...plan, ...values, version: `${plan.version}+` };
    return structuredClone(plan);
  });
});
afterEach(async () => {
  await page?.unmount();
});

const label = (name: string, values = {}) => tx(`plansPage.${name}`, values);
const draw = async () => {
  page = await mount(<PlanPage planKey="grand" />);
};
const open = async () => {
  await draw();
  await click(button(page.host, label('changeContent')));
};
const line = () => page.host.querySelector('[data-slot="plan-after"]')?.textContent ?? '';
const select = () => {
  const found = dialog().querySelector<HTMLSelectElement>('#plan-nextFamily');
  if (!found) throw new Error('no field');
  return found;
};
const help = () => dialog().querySelector('#plan-nextFamily-help')?.textContent ?? '';
const options = () => [...select().options].map((o) => [o.value, o.textContent]);
const choose = (value: string) =>
  act(async () => {
    select().value = value;
    select().dispatchEvent(new Event('change', { bubbles: true }));
  });
const save = () => click(button(dialog(), 'Save'));
const sent = () => fake.save.mock.calls.at(-1)?.[0] as PlanSaveInput;

describe('which offers can be named', () => {
  it('nothing at first; those without an end and without a card, by title and code', async () => {
    offers = [
      offer('a'),
      offer('b', { title: null }),
      offer('days', { days: 14 }),
      offer('card', { cardRequired: true }),
      offer('draft', { status: 'draft' }),
      offer('ended', { status: 'ended' }),
      offer('late', { validUntil: PAST }),
      offer('soon', { validUntil: LATER }),
      offer('full', { maxUses: 1, uses: 1 }),
    ];
    await open();
    expect(select().value).toBe('');
    expect(options()).toEqual([
      ['', label('after.none')],
      ['a', named('a')],
      ['b', 'code-b'],
      ['full', named('full')],
      ['soon', named('soon')],
    ]);
    expect(help()).toBe(label('after.help'));
    expect(line()).toBe(label('after.saysNone'));
    expect(accessProblems(dialog())).toEqual([]);
  });

  it('of an offer with several versions the one that is offered counts', async () => {
    offers = [
      offer('a', { days: 14 }),
      offer('a2', { family: 'a', offered: false }),
      offer('b2', { family: 'b' }),
      offer('b', { offered: false, days: 14 }),
    ];
    await open();
    expect(options()).toEqual([
      ['', label('after.none')],
      ['b', named('b2')],
    ]);
  });

  it('none fits: said, and nothing can be chosen', async () => {
    offers = [offer('days', { days: 14 })];
    await open();
    expect(options()).toEqual([['', label('after.none')]]);
    expect(help()).toContain(label('after.noFit'));
  });

  it('chosen and saved, without a question, since nobody is moved; then the page says it', async () => {
    await open();
    await choose('b');
    await save();
    expect(sent()).toMatchObject({ key: 'grand', nextFamily: 'b', expectedVersion: 'v1' });
    expect(fake.save).toHaveBeenCalledTimes(1);
    expect(line()).toBe(label('after.says', { offer: named('b') }));
    await click(button(page.host, label('changeContent')));
    expect(select().value).toBe('b');
    await choose('');
    await save();
    expect(sent().nextFamily).toBeNull();
    expect(line()).toBe(label('after.saysNone'));
  });

  it('a plan without the feature: no company sees it', async () => {
    plan.features = ['core'];
    await open();
    expect(help()).not.toContain(label('after.noFeature'));
    await choose('a');
    expect(help()).toContain(label('after.noFeature'));
    await save();
    expect(line()).toContain(label('after.noFeature'));
  });
});

describe('a named offer that cannot be taken now', () => {
  it.each([
    ['ended', { status: 'ended' as const }, 'gone'],
    ['run out', { validUntil: PAST }, 'gone'],
    ['with an end in its newest version', { days: 14 }, 'gone'],
    ['with a card in its newest version', { cardRequired: true }, 'gone'],
    ['on a plan that is retired', { planKey: 'old' }, 'gone'],
    ['with all its places taken', { maxUses: 2, uses: 2 }, 'full'],
  ])('%s: marked, with what happens now', async (_name, over, key) => {
    plan.nextFamily = 'a';
    offers = [offer('a', over), offer('b')];
    await open();
    expect(line()).toBe(
      key === 'gone'
        ? label('after.saysGone', { offer: named('a') })
        : `${label('after.says', { offer: named('a') })} ${label('after.full')}`,
    );
    expect(select().value).toBe('a');
    const own = [...select().options].filter((o) => o.value === 'a');
    expect(own).toHaveLength(1);
    expect(own[0]?.textContent).toBe(
      key === 'gone' ? label('after.marked', { offer: named('a') }) : named('a'),
    );
    expect(help()).toContain(label(`after.${key}`));
    // Left as it is, another field can be saved.
    const name = dialog().querySelector<HTMLInputElement>('#plan-name') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'New');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await save();
    expect(sent()).toMatchObject({ name: 'New', nextFamily: 'a' });
  });

  it('one that is not in the list, and a list that cannot be read: the choice stays', async () => {
    plan.nextFamily = 'x';
    await open();
    expect(select().value).toBe('x');
    expect(line()).toBe(label('after.saysGonePlain'));
    await page.unmount();
    plan.nextFamily = 'a';
    fake.offers.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await open();
    expect(select().value).toBe('a');
    expect(select().selectedOptions[0]?.textContent).toBe(label('after.chosen'));
    expect(help()).toContain(label('after.failed'));
    expect(line()).toBe(label('after.saysUnread'));
    expect(help()).not.toContain(label('after.gone'));
  });

  it('while the offers are on their way nothing is said against the one that is chosen', async () => {
    plan.nextFamily = 'a';
    fake.offers.mockReturnValue(new Promise(() => {}));
    await open();
    expect(select().value).toBe('a');
    expect(select().selectedOptions[0]?.textContent).toBe(label('after.chosen'));
    expect(help()).toBe(label('after.help'));
    expect(line()).toBe('');
  });
});

describe('what the server answers', () => {
  it.each(['unknown_offer', 'offer_not_offered', 'offer_has_end', 'offer_needs_card'])(
    'refused %s: said at the field, and what was chosen stays',
    async (code) => {
      fake.save.mockRejectedValue(
        refusal('VALIDATION', { issues: [{ path: 'nextFamily', code }] }),
      );
      await open();
      await choose('b');
      await save();
      const said = dialog().querySelector('#plan-nextFamily-error')?.textContent;
      expect(said).toBe(tx(`plansPage.issue.nextFamily.${code}`));
      expect(select().value).toBe('b');
    },
  );

  it('changed by somebody else meanwhile: what was chosen stays, and theirs is named', async () => {
    await open();
    await choose('b');
    plan = { ...plan, nextFamily: 'a', version: 'v2' };
    await save();
    expect(dialog().textContent).toContain(tx('pageParts.issue.stale'));
    expect(select().value).toBe('b');
    expect(help()).toContain(tx('pageParts.newest', { value: named('a') }));
    await save();
    expect(sent()).toMatchObject({ nextFamily: 'b', expectedVersion: 'v2' });
  });

  it('somebody else made a new offer and named it: it is called by its name, and nothing is said against it', async () => {
    plan.nextFamily = 'a';
    await open();
    await choose('b');
    offers = [...offers, offer('new')];
    plan = { ...plan, nextFamily: 'new', version: 'v2' };
    await save();
    expect(help()).toContain(tx('pageParts.newest', { value: named('new') }));
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(select().value).toBe('new');
    expect(select().selectedOptions[0]?.textContent).toBe(named('new'));
    expect(help()).toBe(label('after.help'));
    expect(line()).toBe(label('after.says', { offer: named('new') }));
  });

  it('the same when the offers cannot be read again: it is not called one that is gone', async () => {
    plan.nextFamily = 'a';
    await open();
    await choose('b');
    plan = { ...plan, nextFamily: 'new', version: 'v2' };
    fake.offers.mockRejectedValue(refusal('INTERNAL_SERVER_ERROR'));
    await save();
    await click(button(dialog(), tx('pageParts.takeNewest')));
    expect(select().value).toBe('new');
    expect(select().selectedOptions[0]?.textContent).toBe(label('after.chosen'));
    expect(help()).toBe(label('after.help'));
    expect(line()).toBe(label('after.saysUnread'));
  });

  it('who may not write plans reads it and changes nothing', async () => {
    fake.permissions = ['tenants.read'];
    plan.nextFamily = 'a';
    await draw();
    expect(line()).toBe(label('after.says', { offer: named('a') }));
    await click(button(page.host, label('viewContent')));
    expect(select().value).toBe('a');
    expect(select().matches(':disabled, fieldset:disabled *')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
  });

  it('an older server that does not know the field: nothing is claimed', async () => {
    delete (plan as Partial<Plan>).nextFamily;
    await open();
    expect(line()).toBe('');
    await choose('b');
    await choose('');
    const name = dialog().querySelector<HTMLInputElement>('#plan-name') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name, 'New');
      name.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await save();
    // Left out, so that what is stored stays.
    expect(sent()).toMatchObject({ name: 'New' });
    expect(sent()).not.toHaveProperty('nextFamily');
  });
});

it('the title is that of the language of the page', async () => {
  plan.nextFamily = 'a';
  offers = [offer('a', { title: { nl: 'Klein', en: 'Small' } })];
  await i18n.changeLanguage('nl').catch(() => undefined);
  try {
    await draw();
    expect(line()).toContain(i18n.language === 'nl' ? 'Klein (code-a)' : '(code-a)');
  } finally {
    await i18n.changeLanguage('en');
  }
});
