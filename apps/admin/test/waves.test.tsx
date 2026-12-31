// `/upgrades/waves` (track TUI19, QU19.4): the list of upgrades in waves and the form of a new one,
// by the page's address against the faked staff API; and the tabs that stand over "Upgrades". The
// last part runs the real client with `fetch` faked, for the proof that creating really sends.
import type { RolloutEntry } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  loadStaff,
  refusal,
  refusalAt,
  renderStaff,
  renderStaffOverFetch,
  settle,
  staffApi,
  tx,
  type,
  until,
} from './care-support';

const fake = vi.hoisted(() => ({ real: false }));
vi.mock('@orpc/client', async (actual) => {
  const mocked = (await import('./care-support')).orpcMock;
  const real = await actual<typeof import('@orpc/client')>();
  return {
    ...real,
    createORPCClient: (...args: Parameters<typeof real.createORPCClient>) =>
      fake.real ? real.createORPCClient(...args) : mocked.createORPCClient(),
  };
});

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/upgrades/waves');

afterEach(async () => {
  await endCase();
  page = null;
  fake.real = false;
});

const OWNER = ['tenants.read', 'templates.read', 'templates.write', 'upgrades.run', 'staff.manage'];
const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';

const rolloutOf = (id: string, more: Partial<RolloutEntry> = {}): RolloutEntry => ({
  id,
  templateId: T1,
  targetVersion: 3,
  state: 'ready',
  selector: {},
  waveSizes: [10, 50, 250],
  observeMinutes: 30,
  maxFailures: 0,
  errorThreshold: 5,
  currentWave: null,
  waveDoneAt: null,
  pauseReason: null,
  note: null,
  createdBy: 'staff-1',
  createdAt: '2026-12-23T10:00:00.000Z',
  plannedAt: null,
  startedAt: null,
  finishedAt: null,
  ...more,
});

const templates = {
  templates: [
    { id: T1, key: 'crm', name: 'CRM', latestVersion: 3, draftOpen: false },
    { id: T2, key: 'shop', name: 'Shop', latestVersion: null, draftOpen: true },
  ],
};
const versions = {
  versions: [1, 3, 2].map((version) => ({
    version,
    publishedAt: null,
    publishedBy: null,
    author: null,
    pinnedBy: 0,
  })),
};
const CUSTOMERS = [
  { id: 'c1', name: 'Acme', subdomain: 'acme' },
  { id: 'c2', name: 'Bolt', subdomain: 'bolt' },
];

/** `tenants.list`: by region (only "eu" has customers) and by search. */
const tenantsList = ({ region, search }: { region?: string; search?: string }) => {
  if (region !== undefined)
    return { tenants: [], total: region === 'eu' ? 3 : 0, nextCursor: null };
  const found = CUSTOMERS.filter((c) =>
    c.name.toLowerCase().includes(String(search).toLowerCase()),
  );
  return { tenants: found, total: found.length, nextCursor: null };
};

const answersOf = (more: Answers = {}): Answers => ({
  'rollouts.list': { items: [], nextCursor: null },
  'rollouts.create': rolloutOf('new-1', { state: 'planning' }),
  'templates.list': templates,
  'templates.versions': versions,
  'tenants.plans': { plans: [{ key: 'pro', name: 'Pro' }] },
  'tenants.list': tenantsList,
  'staffUsers.list': { users: [{ staffId: 'staff-2', name: 'Bea Boss' }] },
  ...more,
});

async function visit(address: string, answers: Answers = {}, permissions = OWNER) {
  const staff = staffApi(answersOf(answers), permissions);
  page = await renderStaff(address);
  await until(() => expect(page?.host.querySelector('[data-care-page]')).not.toBeNull());
  await settle();
  return { ...page, staff };
}

const text = () => document.body.textContent ?? '';
const rows = () => [...document.querySelectorAll('[data-rollout]')].map((r) => r.textContent ?? '');

async function choose(control: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

/** Opens the form and waits until its template is offered. */
async function openForm(address = '/upgrades/waves?new=1', answers: Answers = {}, may = OWNER) {
  const seen = await visit(address, answers, may);
  await until(() => expect(dialog().textContent).toContain('CRM (crm)'));
  return seen;
}

/** A form with template CRM, its newest version, ready to be saved. */
async function filledForm(answers: Answers = {}, may = OWNER) {
  const seen = await openForm(`/upgrades/waves?new=1&template=${T1}`, answers, may);
  await until(() => expect(select('waves.form.version').value).toBe('3'));
  return seen;
}

const select = (key: string) => field(dialog(), tx(key)) as HTMLSelectElement;
const input = (key: string, values: Record<string, unknown> = {}) =>
  field(dialog(), tx(key, values));
const save = () => click(button(dialog(), 'Save'));
const pick = (who: 'everybody' | 'plans' | 'regions' | 'chosen') =>
  click(field(dialog(), tx(`waves.form.whoIs.${who}`)) as HTMLElement);

describe('the list of upgrades in waves', () => {
  it('says each state in words, for whom, the wave, and who made it', async () => {
    const items = [
      rolloutOf('r1'),
      rolloutOf('r2', {
        state: 'running',
        currentWave: 2,
        createdBy: 'staff-2',
        selector: { regions: ['eu'], excludeTenantIds: ['c1'] },
      }),
      rolloutOf('r3', {
        state: 'planning',
        createdBy: 'staff-9',
        templateId: T2,
        selector: { planKeys: ['pro'] },
      }),
      rolloutOf('r4', { state: 'empty', selector: { tenantIds: ['c1', 'c2'] } }),
    ];
    await visit('/upgrades/waves', { 'rollouts.list': { items, nextCursor: null } });
    await until(() => expect(rows()[1]).toContain('Bea Boss'));
    const [r1, r2, r3, r4] = rows();
    expect(r1).toContain(tx('waves.name', { template: 'CRM', version: 3 }));
    expect(r1).toContain(tx('waves.state.ready'));
    expect(r1).toContain(tx('waves.whom.everybody'));
    expect(r1).toContain(tx('waves.noWave'));
    expect(r1).toContain(tx('waves.madeBy', { who: tx('alerts.who.you') }));
    expect(r2).toContain(tx('waves.state.running'));
    expect(r2).toContain(tx('waves.waveN', { wave: 2 }));
    expect(r2).toContain(tx('waves.whom.regions', { names: 'eu' }));
    expect(r2).toContain(tx('waves.whom.excluded', { count: 1 }));
    expect(r2).toContain(tx('waves.madeBy', { who: 'Bea Boss' }));
    expect(r3).toContain(tx('waves.state.planning'));
    expect(r3).toContain('Shop');
    expect(r3).toContain(tx('waves.whom.plans', { names: 'pro' }));
    expect(r3).toContain(tx('waves.madeBy', { who: tx('alerts.who.colleague') }));
    expect(r4).toContain(tx('waves.state.empty'));
    expect(r4).toContain(tx('waves.whom.chosen', { count: 2 }));
    expect(document.querySelector('[data-rollout="r1"] a')?.getAttribute('href')).toBe(
      '/upgrades/waves/r1',
    );
  });

  it('names a colleague for a reader without staff.manage and asks for no staff list', async () => {
    const { staff } = await visit(
      '/upgrades/waves',
      { 'rollouts.list': { items: [rolloutOf('r1', { createdBy: 'staff-2' })], nextCursor: null } },
      ['upgrades.run', 'templates.read'],
    );
    await until(() =>
      expect(rows()[0]).toContain(tx('waves.madeBy', { who: tx('alerts.who.colleague') })),
    );
    expect(staff.count('staffUsers.list')).toBe(0);
  });

  it('keeps the filter by state in the address', async () => {
    const { staff, router } = await visit('/upgrades/waves?state=paused');
    await until(() => expect(text()).toContain(tx('waves.empty.filtered')));
    expect(staff.inputs('rollouts.list').at(-1)).toEqual({ state: 'paused', limit: 20 });
    const filter = document.querySelector('[data-slot="staff-page"] select') as HTMLSelectElement;
    expect(filter.closest('label')?.textContent).toContain(tx('waves.filter'));
    await choose(filter, 'done');
    expect(router.state.location.search).toEqual({ state: 'done' });
    expect(staff.inputs('rollouts.list').at(-1)).toEqual({ state: 'done', limit: 20 });
    await click(button(document.body, tx('waves.empty.showAll')));
    expect(router.state.location.search).toEqual({});
    await until(() => expect(text()).toContain(tx('waves.empty.none')));
  });

  it('loads more', async () => {
    const { staff } = await visit('/upgrades/waves', {
      'rollouts.list': ({ cursor }: { cursor?: string }) =>
        cursor
          ? { items: [rolloutOf('r2')], nextCursor: null }
          : { items: [rolloutOf('r1')], nextCursor: 'next' },
    });
    await until(() => expect(rows()).toHaveLength(1));
    await click(button(document.body, tx('waves.more')));
    await until(() => expect(rows()).toHaveLength(2));
    expect(staff.inputs('rollouts.list').at(-1)).toEqual({ cursor: 'next', limit: 20 });
    expect(buttonsIn(document.body, tx('waves.more'))).toHaveLength(0);
  });

  it('says a further page that failed at its button alone', async () => {
    await visit('/upgrades/waves', {
      'rollouts.list': ({ cursor }: { cursor?: string }) =>
        cursor ? refusal('INTERNAL') : { items: [rolloutOf('r1')], nextCursor: 'next' },
    });
    await until(() => expect(rows()).toHaveLength(1));
    await click(button(document.body, tx('waves.more')));
    await until(() => expect(text()).toContain(tx('waves.moreFailed')));
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it('says that it loads, and that it failed with a way to try again', async () => {
    const held = gate();
    let fail = true;
    await visit('/upgrades/waves', {
      'rollouts.list': after(held, () =>
        fail ? refusal('INTERNAL') : { items: [rolloutOf('r1')], nextCursor: null },
      ),
    });
    expect(text()).toContain(tx('waves.loading'));
    await held.open();
    await until(() => expect(text()).toContain(tx('waves.failed')));
    fail = false;
    await click(button(document.body, tx('pageParts.retry')));
    await until(() => expect(rows()).toHaveLength(1));
  });

  it('has the tabs of "Upgrades" at 44 px on a phone', async () => {
    await visit('/upgrades/waves');
    const nav = document.querySelector(`nav[aria-label="${tx('waves.tabs.label')}"]`);
    expect(nav?.className).toContain('max-md:[&_a[data-slot=button]]:min-h-11');
    const links = [...(nav?.querySelectorAll('a[data-slot="button"]') ?? [])];
    expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      [tx('waves.tabs.single'), '/upgrades'],
      [tx('waves.tabs.waves'), '/upgrades/waves'],
      [tx('changeSets.tab'), '/upgrades/change-sets'],
    ]);
    expect(links.map((a) => a.getAttribute('aria-current'))).toEqual([null, 'page', null]);
  });

  it('stands as tabs over "Upgrades", also over its refusal', async () => {
    staffApi(answersOf(), ['templates.read']);
    page = await renderStaff('/upgrades');
    await until(() => expect(text()).toContain(tx('upgradesPage.notAllowed')));
    const nav = document.querySelector(`nav[aria-label="${tx('waves.tabs.label')}"]`);
    // `templates.read` alone offers the change sets, not the waves.
    expect([...(nav?.querySelectorAll('a') ?? [])].map((x) => x.textContent)).toEqual([
      tx('waves.tabs.single'),
      tx('changeSets.tab'),
    ]);
  });

  it('offers "In waves" on "Upgrades" with upgrades.run', async () => {
    staffApi(answersOf(), OWNER);
    page = await renderStaff('/upgrades');
    await until(() => expect(text()).toContain(tx('waves.tabs.waves')));
    const link = document.querySelector('a[href="/upgrades/waves"]');
    expect(link?.getAttribute('aria-current')).toBeNull();
  });
});

describe('a new upgrade in waves', () => {
  it('starts with the defaults and sends them', async () => {
    const { staff, router } = await filledForm();
    expect([1, 2, 3].map((n) => input('waves.form.sizeN', { number: n }).value)).toEqual([
      '10',
      '50',
      '250',
    ]);
    expect(input('waves.form.observe').value).toBe('30');
    expect(input('waves.form.maxFailures').value).toBe('0');
    expect(input('waves.form.errorThreshold').value).toBe('5');
    const offered = [...select('waves.form.version').querySelectorAll('option')];
    expect(offered.map((o) => o.value)).toEqual(['3', '2', '1']);
    // A template without a published version is no choice.
    expect(dialog().textContent).not.toContain('Shop');
    expect(dialog().textContent).toContain(tx('waves.form.nothingChanges'));
    await save();
    expect(staff.inputs('rollouts.create')).toEqual([
      {
        templateId: T1,
        version: 3,
        waveSizes: [10, 50, 250],
        observeMinutes: 30,
        maxFailures: 0,
        errorThreshold: 5,
      },
    ]);
    await until(() => expect(router.state.location.pathname).toBe('/upgrades/waves/new-1'));
  });

  it('holds each limit at its field and sends nothing', async () => {
    const { staff } = await filledForm();
    await type(input('waves.form.sizeN', { number: 1 }), '0');
    await type(input('waves.form.sizeN', { number: 2 }), '100001');
    await type(input('waves.form.sizeN', { number: 3 }), '1.5');
    await type(input('waves.form.observe'), '1441');
    await type(input('waves.form.maxFailures'), '-1');
    await type(input('waves.form.errorThreshold'), '0');
    await type(input('waves.form.note'), 'x'.repeat(501));
    await save();
    const at = (key: string, values = {}) => refusalAt(input(key, values));
    const size = tx('waves.issue.size.out_of_range');
    expect(at('waves.form.sizeN', { number: 1 })).toBe(size);
    expect(at('waves.form.sizeN', { number: 2 })).toBe(size);
    expect(at('waves.form.sizeN', { number: 3 })).toBe(tx('pageParts.issue.not_whole'));
    expect(at('waves.form.observe')).toBe(tx('waves.issue.observe.out_of_range'));
    expect(at('waves.form.maxFailures')).toBe(tx('waves.issue.maxFailures.out_of_range'));
    expect(at('waves.form.errorThreshold')).toBe(tx('waves.issue.errorThreshold.out_of_range'));
    expect(at('waves.form.note')).toBe(tx('pageParts.issue.too_long'));
    expect(document.activeElement).toBe(input('waves.form.sizeN', { number: 1 }));
    await type(input('waves.form.observe'), '');
    await save();
    expect(at('waves.form.observe')).toBe(tx('pageParts.issue.required'));
    expect(staff.count('rollouts.create')).toBe(0);
  });

  it('takes the limits themselves', async () => {
    const { staff } = await filledForm();
    await type(input('waves.form.sizeN', { number: 1 }), '1');
    await type(input('waves.form.sizeN', { number: 2 }), '100000');
    await type(input('waves.form.observe'), '1440');
    await type(input('waves.form.errorThreshold'), '1');
    await type(input('waves.form.note'), 'n'.repeat(500));
    await save();
    expect(staff.inputs('rollouts.create')[0]).toMatchObject({
      waveSizes: [1, 100000, 250],
      observeMinutes: 1440,
      errorThreshold: 1,
      note: 'n'.repeat(500),
    });
  });

  it('adds and removes sizes, 1 to 10, and sends the note without its spaces', async () => {
    const { staff } = await filledForm();
    for (let i = 0; i < 7; i++) await click(button(dialog(), tx('waves.form.addSize')));
    expect(buttonsIn(dialog(), tx('waves.form.addSize'))).toHaveLength(0);
    for (let i = 10; i > 1; i--) {
      await click(button(dialog(), tx('waves.form.removeSizeN', { number: i })));
    }
    expect(buttonsIn(dialog(), tx('waves.form.removeSizeN', { number: 1 }))).toHaveLength(0);
    await click(button(dialog(), tx('waves.form.addSize')));
    await type(input('waves.form.sizeN', { number: 2 }), '25');
    await type(input('waves.form.note'), '  after the holidays  ');
    await save();
    expect(staff.inputs('rollouts.create')[0]).toMatchObject({
      waveSizes: [10, 25],
      note: 'after the holidays',
    });
  });

  it('takes some plans, and asks for them only then', async () => {
    const { staff } = await filledForm();
    expect(staff.count('tenants.plans')).toBe(0);
    await pick('plans');
    await until(() => expect(dialog().textContent).toContain('Pro'));
    await save();
    expect(dialog().textContent).toContain(tx('waves.issue.plans.required'));
    expect(staff.count('rollouts.create')).toBe(0);
    await click(field(dialog(), 'Pro') as HTMLElement);
    await save();
    expect(staff.inputs('rollouts.create')[0]).toMatchObject({ selector: { planKeys: ['pro'] } });
  });

  it('counts a region, takes one with customers and refuses one without', async () => {
    const { staff } = await filledForm();
    await pick('regions');
    const region = () => input('waves.form.region');
    await save();
    expect(refusalAt(region())).toBe(tx('waves.issue.regions.required'));

    await type(region(), 'mars');
    await click(button(dialog(), tx('waves.form.addRegion')));
    await until(() =>
      expect(refusalAt(region())).toBe(tx('waves.form.regionNone', { region: 'mars' })),
    );
    // Typed and not added: never left out without a word, which would mean everybody.
    await save();
    expect(staff.count('rollouts.create')).toBe(0);

    await type(region(), 'eu');
    await save();
    expect(refusalAt(region())).toBe(tx('waves.issue.regions.not_added'));
    await click(button(dialog(), tx('waves.form.addRegion')));
    await until(() =>
      expect(dialog().textContent).toContain(
        tx('waves.form.regionCount', { region: 'eu', count: 3 }),
      ),
    );
    expect(region().value).toBe('');
    expect(staff.inputs('tenants.list')).toEqual([
      { region: 'mars', status: 'active', limit: 1 },
      { region: 'eu', status: 'active', limit: 1 },
    ]);
    await save();
    expect(staff.inputs('rollouts.create')).toEqual([
      expect.objectContaining({ selector: { regions: ['eu'] } }),
    ]);
  });

  it('takes chosen customers found by search', async () => {
    const { staff } = await filledForm();
    await pick('chosen');
    await save();
    expect(dialog().textContent).toContain(tx('waves.issue.chosen.required'));
    await type(input('waves.form.chosenSearch'), 'acm');
    await click(button(dialog(), tx('waves.form.search')));
    await until(() => expect(dialog().textContent).toContain('Acme (acme)'));
    await click(button(dialog(), tx('waves.form.addNamed', { name: 'Acme' })));
    expect(document.activeElement).toBe(input('waves.form.chosenSearch'));
    await save();
    expect(staff.inputs('rollouts.create')[0]).toMatchObject({ selector: { tenantIds: ['c1'] } });
    expect(staff.inputs('tenants.list')).toEqual([{ search: 'acm', status: 'active', limit: 20 }]);
  });

  it('leaves customers out, and takes one back', async () => {
    const { staff } = await filledForm();
    await type(input('waves.form.excludedSearch'), 'o');
    await click(button(dialog(), tx('waves.form.search')));
    await until(() => expect(dialog().textContent).toContain('Bolt (bolt)'));
    await click(button(dialog(), tx('waves.form.addNamed', { name: 'Bolt' })));
    await click(button(dialog(), tx('waves.form.removeNamed', { name: 'Bolt' })));
    expect(dialog().textContent).toContain(tx('waves.form.noneExcluded'));
    await click(button(dialog(), tx('waves.form.addNamed', { name: 'Bolt' })));
    await save();
    expect(staff.inputs('rollouts.create')[0]).toMatchObject({
      selector: { excludeTenantIds: ['c2'] },
    });
  });

  it('names the upgrade that is already open and links it', async () => {
    const open = rolloutOf('r7', { state: 'paused', targetVersion: 2 });
    const { router } = await filledForm({
      'rollouts.create': refusal('CONFLICT', { reason: 'rollout_open' }),
      'rollouts.list': ({ state }: { state?: string }) => ({
        items: state === 'paused' ? [rolloutOf('r6', { templateId: T2 }), open] : [],
        nextCursor: null,
      }),
    });
    await save();
    const name = tx('waves.name', { template: 'CRM', version: 2 });
    const link = tx('waves.openOne', { name, state: tx('waves.state.paused') });
    await until(() => expect(dialog().textContent).toContain(link));
    const problem = dialog().querySelector('[data-slot="form-problem"]');
    expect(problem?.textContent).toContain(tx('waves.issue.rollout_open'));
    // With a key held the click is the browser's (a new tab), and the form stays.
    const held = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    await act(async () => {
      problem?.querySelector('a')?.dispatchEvent(held);
    });
    await settle();
    expect(router.state.location.pathname).toBe('/upgrades/waves');
    await click(problem?.querySelector('a') as HTMLElement);
    await until(() => expect(router.state.location.pathname).toBe('/upgrades/waves/r7'));
  });

  it('shows the refusals of the server at their fields', async () => {
    const { staff } = await filledForm({
      'rollouts.create': refusal('VALIDATION', {
        issues: [
          { path: 'version', code: 'unknown_template_version' },
          { path: 'waveSizes.1', code: 'out_of_range' },
        ],
      }),
    });
    await save();
    await until(() =>
      expect(refusalAt(select('waves.form.version'))).toBe(
        tx('waves.issue.unknown_template_version'),
      ),
    );
    expect(refusalAt(input('waves.form.sizeN', { number: 2 }))).toBe(
      tx('waves.issue.size.out_of_range'),
    );
    expect(dialog().textContent).toContain(tx('pageParts.issue.check'));
    expect(staff.count('templates.versions')).toBeGreaterThan(1);
    // A second try after a refusal sends again.
    await save();
    expect(staff.count('rollouts.create')).toBe(2);
  });

  it('says that nothing was saved for a refusal of no field', async () => {
    await filledForm({
      'rollouts.create': refusal('VALIDATION', { issues: [{ path: '', code: 'invalid_shape' }] }),
    });
    await save();
    await until(() => expect(dialog().textContent).toContain(tx('pageParts.issue.unknown')));
    expect(dialog().textContent).not.toContain(tx('pageParts.issue.check'));
  });

  it('is filled in by the address and creates nothing by that', async () => {
    const { staff } = await openForm(`/upgrades/waves?new=1&template=${T1}&version=2`);
    await until(() => expect(select('waves.form.version').value).toBe('2'));
    expect(select('waves.form.template').value).toBe(T1);
    await settle();
    expect(staff.count('rollouts.create')).toBe(0);
  });

  it('does not put another version for one of the address that is not published', async () => {
    const { staff } = await openForm(`/upgrades/waves?new=1&template=${T1}&version=9`);
    await until(() =>
      expect(refusalAt(select('waves.form.version'))).toBe(
        tx('waves.issue.unknown_template_version'),
      ),
    );
    expect(select('waves.form.version').value).toBe('');
    await save();
    expect(staff.count('rollouts.create')).toBe(0);
  });

  it('sends once on two clicks in one turn', async () => {
    const held = gate();
    const { staff } = await filledForm({ 'rollouts.create': after(held, rolloutOf('new-1')) });
    const submit = button(dialog(), 'Save');
    await act(async () => {
      submit.click();
      submit.click();
    });
    await settle();
    expect(staff.count('rollouts.create')).toBe(1);
    await held.open();
  });

  it('sends nothing more once it was created, while the form is still drawn', async () => {
    const { staff, router } = await filledForm();
    // Neither way off the page is taken: the drawer is still there, as while it fades.
    vi.spyOn(router, 'navigate').mockImplementation(async () => {});
    vi.spyOn(router.history, 'push').mockImplementation(() => {});
    await save();
    await until(() => expect(button(dialog(), 'Save').getAttribute('aria-busy')).toBe('false'));
    await save();
    expect(staff.count('rollouts.create')).toBe(1);
  });

  it('is not made in the name of somebody else who signed in since', async () => {
    const { staff } = await filledForm();
    staff.somebodyElse();
    await save();
    await settle(20);
    expect(staff.count('rollouts.create')).toBe(0);
  });

  it('sends nothing after Cancel, while the form fades out', async () => {
    // happy-dom animates nothing; a browser keeps the closing drawer on screen for its fade.
    const drawn = window.getComputedStyle.bind(window);
    const fading = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el, pseudo) =>
        new Proxy(drawn(el, pseudo), {
          get: (of, key) =>
            key === 'animationName'
              ? el.getAttribute('data-state') === 'closed'
                ? 'exit'
                : 'enter'
              : Reflect.get(of, key, of),
        }),
    );
    try {
      const { staff } = await filledForm();
      await click(button(dialog(), 'Cancel'));
      expect(dialogs()).toBe(1);
      expect(dialog().dataset.state).toBe('closed');
      await click(button(dialog(), 'Save'));
      expect(staff.count('rollouts.create')).toBe(0);
    } finally {
      fading.mockRestore();
    }
  });

  it('leaves a person alone who went to another page before the answer came', async () => {
    const held = gate();
    const { staff, router } = await filledForm({
      'rollouts.create': after(held, rolloutOf('new-1')),
    });
    await save();
    expect(staff.count('rollouts.create')).toBe(1);
    await act(async () => router.history.push('/upgrades'));
    await settle();
    await held.open();
    expect(router.state.location.pathname).toBe('/upgrades');
  });

  it('keeps the focus in the form when the button that was pressed goes away', async () => {
    await filledForm();
    const size = (number: number) => input('waves.form.sizeN', { number });
    await click(button(dialog(), tx('waves.form.removeSizeN', { number: 3 })));
    expect(document.activeElement).toBe(size(2));
    await click(button(dialog(), tx('waves.form.removeSizeN', { number: 1 })));
    expect(size(1).value).toBe('50');
    expect(document.activeElement).toBe(size(1));
    // The tenth size takes the button "Add a size" away.
    for (let i = 2; i <= 10; i++) {
      await click(button(dialog(), tx('waves.form.addSize')));
      expect(document.activeElement).toBe(size(i));
    }
    await pick('regions');
    await type(input('waves.form.region'), 'eu');
    await click(button(dialog(), tx('waves.form.addRegion')));
    const remove = tx('waves.form.removeNamed', { name: 'eu' });
    await until(() => expect(buttonsIn(dialog(), remove)).toHaveLength(1));
    await click(button(dialog(), remove));
    expect(document.activeElement).toBe(input('waves.form.region'));
  });

  it('gives the focus back to the button, or to the title when the address opened it', async () => {
    const { router } = await openForm();
    await click(button(dialog(), tx('pageParts.closeForm')));
    expect(dialogs()).toBe(0);
    expect(router.state.location.search).toEqual({});
    const title = document.querySelector('[data-slot="page-title"]');
    expect(document.activeElement).toBe(title);
    const opener = button(
      document.querySelector('[data-slot="staff-page"] > div') as HTMLElement,
      tx('waves.new'),
    );
    await click(opener);
    await until(() => expect(dialogs()).toBe(1));
    await click(button(dialog(), tx('pageParts.closeForm')));
    expect(document.activeElement).toBe(opener);
  });

  it('asks before it throws away what was typed, and opens empty again', async () => {
    await filledForm();
    await type(input('waves.form.observe'), '45');
    await click(button(dialog(), tx('pageParts.closeForm')));
    await click(button(dialog(), tx('pageParts.discard')));
    expect(dialogs()).toBe(0);
    await click(
      button(
        document.querySelector('h1')?.parentElement?.parentElement as HTMLElement,
        tx('waves.new'),
      ),
    );
    await until(() => expect(input('waves.form.observe').value).toBe('30'));
  });
});

describe('the permissions', () => {
  it('asks nothing of rollouts without upgrades.run, and says why', async () => {
    const { staff } = await visit('/upgrades/waves?new=1', {}, ['tenants.read', 'templates.read']);
    await until(() => expect(text()).toContain(tx('pageParts.notAllowed')));
    expect(staff.count('rollouts.list')).toBe(0);
    expect(staff.count('templates.list')).toBe(0);
    expect(dialogs()).toBe(0);
  });

  it('shows the template by its id and offers no form without templates.read', async () => {
    const { staff } = await visit(
      '/upgrades/waves?new=1',
      { 'rollouts.list': { items: [rolloutOf('r1')], nextCursor: null } },
      ['upgrades.run', 'tenants.read'],
    );
    await until(() => expect(rows()).toHaveLength(1));
    expect(rows()[0]).toContain(tx('waves.name', { template: T1, version: 3 }));
    expect(text()).toContain(
      tx('waves.noTemplates', { permission: tx('permissions.templates.read.label') }),
    );
    expect(buttonsIn(document.body, tx('waves.new'))).toHaveLength(0);
    expect(dialogs()).toBe(0);
    expect(staff.count('templates.list')).toBe(0);
  });

  it('has a form for everybody only without tenants.read', async () => {
    const { staff } = await filledForm({}, ['upgrades.run', 'templates.read']);
    expect(dialog().textContent).toContain(
      tx('waves.form.everybodyOnly', { permission: tx('permissions.tenants.read.label') }),
    );
    expect(dialog().querySelector('input[type="radio"]')).toBeNull();
    expect(dialog().textContent).not.toContain(tx('waves.form.excludedSearch'));
    await save();
    expect(staff.count('rollouts.create')).toBe(1);
    expect(staff.inputs('rollouts.create')[0]).not.toHaveProperty('selector');
    expect(staff.count('tenants.list')).toBe(0);
    expect(staff.count('tenants.plans')).toBe(0);
  });
});

describe('creating on the real client', () => {
  it('sends the request and opens the new upgrade', async () => {
    fake.real = true;
    const seen = await renderStaffOverFetch(
      `/upgrades/waves?new=1&template=${T1}&version=2`,
      answersOf(),
      OWNER,
    );
    page = seen;
    await until(() => expect(select('waves.form.version').value).toBe('2'));
    await save();
    await until(() => expect(seen.router.state.location.pathname).toBe('/upgrades/waves/new-1'));
    expect(seen.sent('rollouts/create')).toEqual([
      {
        method: 'POST',
        path: 'rollouts/create',
        input: {
          templateId: T1,
          version: 2,
          waveSizes: [10, 50, 250],
          observeMinutes: 30,
          maxFailures: 0,
          errorThreshold: 5,
        },
      },
    ]);
  });
});
