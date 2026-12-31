// `/upgrades/waves/$rolloutId` (track TUI19, QU19.4): one upgrade in waves with its report, by the
// page's address against the faked staff API.
import type { RolloutDetail, RolloutTargetEntry } from '@erp/api-contract-admin';
import { CONFIG_ISSUE_CODES } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { targetReason } from '../src/routes/waves/wave/words';
import { validateWaveSearch } from '../src/views/care/routes';
import {
  type Answers,
  button,
  buttonsIn,
  click,
  endCase,
  i18n,
  loadStaff,
  refusal,
  renderStaff,
  settle,
  staffApi,
  tx,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

let page: Awaited<ReturnType<typeof renderStaff>> | null = null;

// Loading the console takes seconds on a cold start; they are not the first case's.
await loadStaff('/upgrades/waves/r1');

afterEach(async () => {
  await endCase();
  page = null;
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'visibilityState');
});

const OWNER = ['tenants.read', 'templates.read', 'upgrades.run', 'staff.manage'];
const T1 = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-23T10:00:00.000Z';

const NO_COUNTS = {
  pending: 0,
  planned: 0,
  blocked: 0,
  skipped: 0,
  applying: 0,
  applied: 0,
  failed: 0,
  rolled_back: 0,
};

const detailOf = (more: Partial<RolloutDetail> = {}): RolloutDetail => ({
  id: 'r1',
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
  createdAt: AT,
  plannedAt: AT,
  startedAt: null,
  finishedAt: null,
  counts: { ...NO_COUNTS, planned: 11, skipped: 2 },
  waves: [
    { wave: 0, size: 1, applied: 0, failed: 0, doneAt: null, gate: null },
    { wave: 1, size: 10, applied: 0, failed: 0, doneAt: null, gate: null },
  ],
  ...more,
});

const targetOf = (n: number, more: Partial<RolloutTargetEntry> = {}): RolloutTargetEntry => ({
  tenantId: `t-${n}`,
  name: `Customer ${n}`,
  subdomain: `c${n}`,
  wave: 1,
  state: 'planned',
  fromVersion: 2,
  summary: { added: 1, changed: 2, removed: 3, kept: 4, merged: 5 },
  issues: [],
  errorCode: null,
  errorMessage: null,
  appliedAt: null,
  ...more,
});

const listOf = (items: RolloutTargetEntry[], nextCursor: string | null = null) => ({
  items,
  nextCursor,
});

const answersOf = (more: Answers = {}): Answers => ({
  'rollouts.get': detailOf(),
  'rollouts.targets': listOf([targetOf(1)]),
  'templates.list': {
    templates: [{ id: T1, key: 'crm', name: 'CRM', latestVersion: 3, draftOpen: false }],
  },
  ...more,
});

async function visit(answers: Answers = {}, permissions = OWNER, address = '/upgrades/waves/r1') {
  const staff = staffApi(answersOf(answers), permissions);
  page = await renderStaff(address);
  await until(() => expect(page?.host.querySelector('[data-care-page]')).not.toBeNull());
  await settle();
  return { ...page, staff };
}

/** The page's own word for an old answer; the progress by phase has a line of that name too. */
const STALE = '[data-slot="stale"][role="alert"]';
const text = () => document.body.textContent ?? '';
const one = (selector: string) => document.querySelector(selector)?.textContent ?? '';
const row = (id: string) => one(`[data-target="${id}"]`);
const shown = (id: string) => until(() => expect(row(id)).not.toBe(''));
const count = (state: string) => one(`[data-count="${state}"] dd`);
const title = () => one('[data-slot="page-title"]');
/** The select inside the label that begins with this text. */
const select = (key: string) =>
  [...document.querySelectorAll('label')]
    .find((l) => l.firstChild?.textContent === tx(key))
    ?.querySelector('select') as HTMLSelectElement;

async function choose(control: Element, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(control, value);
    control.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

/** `ms` of the page's polling clock go by; only `setInterval` is faked. */
async function later(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

describe('the report of one upgrade in waves', () => {
  it('while planning counts who was looked at, shows no total, and reads again every 5 s', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const planning = detailOf({
      state: 'planning',
      plannedAt: null,
      counts: { ...NO_COUNTS, planned: 6, blocked: 1 },
      waves: [],
    });
    const { staff } = await visit({
      'rollouts.get': planning,
      'rollouts.targets': listOf([targetOf(1, { wave: null })]),
    });
    await shown('t-1');
    expect(one('[data-slot="wave-state"]')).toBe(
      tx('wave.stateIs', { state: tx('waves.state.planning') }),
    );
    expect(one('[data-slot="planning"]')).toBe(tx('wave.planning', { count: 7 }));
    expect(one('[data-slot="planning"]')).not.toMatch(/ of |%/);
    expect(row('t-1')).toContain(tx('wave.targets.noWave'));
    expect([staff.count('rollouts.get'), staff.count('rollouts.targets')]).toEqual([1, 1]);
    await later(5_000);
    expect([staff.count('rollouts.get'), staff.count('rollouts.targets')]).toEqual([2, 2]);

    // Not in a hidden window.
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));
    await later(15_000);
    expect([staff.count('rollouts.get'), staff.count('rollouts.targets')]).toEqual([2, 2]);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));

    // Planning ends: the customers are read once more for their waves, and then no longer by the
    // clock. The upgrade itself is read as long as it is open (S06).
    staff.answers['rollouts.get'] = detailOf();
    staff.answers['rollouts.targets'] = listOf([targetOf(1, { wave: 1 })]);
    await later(5_000);
    await until(() => expect(row('t-1')).toContain(tx('waves.waveN', { wave: 1 })));
    expect(document.querySelector('[data-slot="planning"]')).toBeNull();
    const customers = staff.count('rollouts.targets');
    const upgrade = staff.count('rollouts.get');
    await later(30_000);
    expect(staff.count('rollouts.targets')).toBe(customers);
    expect(staff.count('rollouts.get')).toBeGreaterThan(upgrade);
  });

  it('reads the customers again when the state has changed, also without its clock', async () => {
    const { staff, client } = await visit({
      'rollouts.get': detailOf({ state: 'planning', waves: [] }),
      'rollouts.targets': listOf([targetOf(1, { wave: null })]),
    });
    await shown('t-1');
    staff.answers['rollouts.get'] = detailOf();
    staff.answers['rollouts.targets'] = listOf([targetOf(1, { wave: 1 })]);
    // The upgrade alone is read again, as when its read saw the end of planning first.
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts', 'one', 'r1'] }));
    await until(() => expect(row('t-1')).toContain(tx('waves.waveN', { wave: 1 })));
    expect(staff.count('rollouts.targets')).toBe(2);
  });

  it('says of a ready upgrade who gets what, with the waves and the counts per state', async () => {
    const counts = {
      pending: 1,
      planned: 2,
      blocked: 3,
      skipped: 4,
      applying: 5,
      applied: 6,
      failed: 0,
      rolled_back: 8,
    };
    const { staff } = await visit({
      'rollouts.get': detailOf({ counts, note: 'First the pilots', selector: { regions: ['eu'] } }),
      'rollouts.targets': listOf([
        targetOf(1, { wave: 0 }),
        targetOf(2, { name: null, subdomain: null, summary: null, fromVersion: null }),
      ]),
    });
    await shown('t-2');
    expect(title()).toBe(tx('waves.name', { template: 'CRM', version: 3 }));
    for (const [state, n] of Object.entries(counts)) expect(count(state)).toBe(String(n));
    expect(one('[data-wave="0"]')).toContain(tx('wave.ownWave'));
    expect(one('[data-wave="1"]')).toContain(tx('waves.waveN', { wave: 1 }));
    expect(one('[data-wave="1"]')).toContain(tx('wave.size', { count: 10 }));
    expect(text()).toContain('First the pilots');
    expect(text()).toContain(tx('waves.whom.regions', { names: 'eu' }));
    expect(text()).toContain(tx('wave.sizes', { sizes: '10, 50, 250' }));
    expect(row('t-1')).toContain('Customer 1');
    expect(row('t-1')).toContain(tx('wave.ownWave'));
    expect(row('t-1')).toContain(tx('waves.versionN', { version: 2 }));
    for (const [change, n] of Object.entries(targetOf(1).summary ?? {})) {
      expect(row('t-1')).toContain(tx(`wave.targets.change.${change}`, { count: n }));
    }
    expect(row('t-2')).toContain(tx('wave.targets.deleted'));
    expect(row('t-2')).toContain('t-2');
    expect(row('t-2')).toContain(tx('wave.targets.unknownVersion'));
    expect(row('t-2')).toContain(tx('wave.targets.noChangeList'));
    expect(document.querySelector('[data-slot="not-retried"]')).toBeNull();
    expect(document.querySelector('[data-slot="nobody"]')).toBeNull();
    expect(staff.inputs('rollouts.get')).toEqual([{ rolloutId: 'r1' }]);
    expect(staff.inputs('rollouts.targets')).toEqual([{ rolloutId: 'r1', limit: 50 }]);
  });

  it('says of an empty upgrade that nobody needs the version, or that nobody can have it', async () => {
    await visit({
      'rollouts.get': detailOf({ state: 'empty', counts: NO_COUNTS, waves: [] }),
      'rollouts.targets': listOf([]),
    });
    await until(() => expect(text()).toContain(tx('wave.targets.noneText')));
    expect(one('[data-slot="nobody"]')).toBe(tx('wave.nobodyNeeds'));
    await page?.unmount();
    await visit({
      'rollouts.get': detailOf({ state: 'empty', counts: { ...NO_COUNTS, blocked: 2 }, waves: [] }),
    });
    await until(() => expect(one('[data-slot="nobody"]')).not.toBe(''));
    expect(one('[data-slot="nobody"]')).toBe(tx('wave.nobodyCan', { count: 2 }));
    expect(text()).not.toContain(tx('wave.nobodyNeeds'));
  });

  it('gives each code its words, shows an unknown one as it is, and every issue at its place', async () => {
    const codes = [
      'at_target',
      'not_active',
      'workflow_issues',
      'not_upgraded',
      'not_provisioned',
      'VALIDATION',
      'CONFLICT',
      'CONFIG_FORMAT',
      'TENANT_NOT_FOUND',
      'ERROR',
      // What the planning writes at a customer whose draft no longer fits, or that it could not read.
      'stale_base',
      'error',
    ];
    await visit({
      'rollouts.targets': listOf([
        ...codes.map((errorCode, n) => targetOf(n, { state: 'skipped', errorCode })),
        targetOf(20, { state: 'blocked', errorCode: 'brand_new_code' }),
        targetOf(21, {
          state: 'blocked',
          issues: [
            { path: 'objects.3.body', code: 'missing_ref', message: 'hidden detail' },
            { path: '', code: 'too_many_active' },
            { path: 'pins', code: 'brand_new_issue' },
          ],
        }),
      ]),
    });
    await shown('t-21');
    codes.forEach((code, n) => {
      const words = tx(`wave.code.${code}`);
      expect(words).not.toBe(code);
      expect(row(`t-${n}`)).toContain(words);
    });
    expect(row('t-0')).toContain('Already has this version or a newer one');
    expect(row('t-1')).toContain('The workspace is not active');
    // As it is: `toContain` would also pass for the key of the catalog that has no words.
    expect(row('t-20').endsWith(`${tx('wave.targets.why')}brand_new_code`)).toBe(true);
    const items = [...document.querySelectorAll('[data-target="t-21"] li')].map(
      (li) => li.textContent,
    );
    expect(items).toEqual([
      `objects.3.body: ${tx('wave.issue.missing_ref')}`,
      tx('wave.issue.too_many_active'),
      'pins: brand_new_issue',
    ]);
  });

  it('has words for every kind of issue of a configuration', () => {
    const t = i18n.getFixedT(null, 'admin') as unknown as Parameters<typeof targetReason>[1];
    const { issues } = targetReason(
      {
        errorCode: null,
        errorMessage: null,
        issues: CONFIG_ISSUE_CODES.map((code) => ({ path: 'p', code })),
      },
      t,
    );
    expect(issues.filter((i) => i.text === i.code).map((i) => i.code)).toEqual([]);
  });

  it('shows a failed customer with its message and says it is not tried again', async () => {
    await visit({
      'rollouts.get': detailOf({ state: 'paused', counts: { ...NO_COUNTS, failed: 1 } }),
      'rollouts.targets': listOf([
        targetOf(1, { state: 'failed', errorCode: 'CONFLICT', errorMessage: 'stale base here' }),
      ]),
    });
    await shown('t-1');
    expect(row('t-1')).toContain(`${tx('wave.code.CONFLICT')}stale base here`);
    const sentence = document.querySelector('[data-slot="not-retried"]');
    expect(sentence?.textContent).toContain(tx('wave.notRetried'));
    const link = sentence?.querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe('/upgrades');
    await click(link);
    await until(() => expect(page?.router.state.location.pathname).toBe('/upgrades'));
  });

  it('keeps the filter by state and wave in the address and asks the server with it', async () => {
    const { staff, router } = await visit({}, OWNER, '/upgrades/waves/r1?state=failed&wave=0');
    await shown('t-1');
    expect(staff.inputs('rollouts.targets')).toEqual([
      { rolloutId: 'r1', state: 'failed', wave: 0, limit: 50 },
    ]);
    expect(select('wave.targets.byState').value).toBe('failed');
    expect(select('wave.targets.byWave').value).toBe('0');
    await choose(select('wave.targets.byWave'), '1');
    expect(router.state.location.search).toEqual({ state: 'failed', wave: 1 });
    staff.answers['rollouts.targets'] = listOf([]);
    await choose(select('wave.targets.byState'), 'applied');
    expect(router.state.location.search).toEqual({ state: 'applied', wave: 1 });
    expect(staff.inputs('rollouts.targets').at(-1)).toEqual({
      rolloutId: 'r1',
      state: 'applied',
      wave: 1,
      limit: 50,
    });
    await until(() => expect(text()).toContain(tx('wave.targets.noneFiltered')));
    await click(button(document.body, tx('wave.targets.showAll')));
    expect(router.state.location.search).toEqual({});
  });

  it('reads only a state and a wave the server knows from the address', () => {
    expect(validateWaveSearch({ state: 'x', wave: '' })).toEqual({});
    for (const wave of [-1, 1.5, 'x', null, 3e9]) expect(validateWaveSearch({ wave })).toEqual({});
    expect(validateWaveSearch({ state: 'rolled_back', wave: '2' })).toEqual({
      state: 'rolled_back',
      wave: 2,
    });
  });

  it('loads more customers after those shown, each once', async () => {
    const { staff } = await visit({
      'rollouts.targets': ({ cursor }: { cursor?: string }) =>
        cursor ? listOf([targetOf(2), targetOf(3)]) : listOf([targetOf(1), targetOf(2)], 'c2'),
    });
    await shown('t-2');
    await click(button(document.body, tx('waves.more')));
    await shown('t-3');
    expect(document.querySelectorAll('[data-target]')).toHaveLength(3);
    expect(staff.inputs('rollouts.targets').at(-1)).toMatchObject({ cursor: 'c2' });
    expect(buttonsIn(document.body, tx('waves.more'))).toHaveLength(0);
  });

  it('says that more customers could not be loaded, keeps those shown and asks again', async () => {
    const { staff } = await visit({
      'rollouts.targets': ({ cursor }: { cursor?: string }) =>
        cursor ? refusal('INTERNAL') : listOf([targetOf(1)], 'c2'),
    });
    await shown('t-1');
    await click(button(document.body, tx('waves.more')));
    await until(() => expect(text()).toContain(tx('wave.targets.moreFailed')));
    expect(row('t-1')).not.toBe('');
    // The list itself was read: only the button says that something is missing.
    expect(document.querySelector(STALE)).toBeNull();
    staff.answers['rollouts.targets'] = listOf([targetOf(2)]);
    await click(button(document.body, tx('waves.more')));
    await shown('t-2');
    expect(row('t-1')).not.toBe('');
    expect(text()).not.toContain(tx('wave.targets.moreFailed'));
  });

  it('asks for no state or wave the server refuses, and keeps a wave that the upgrade lacks', async () => {
    const { staff } = await visit({}, OWNER, '/upgrades/waves/r1?state=lost&wave=-1');
    await shown('t-1');
    expect(staff.inputs('rollouts.targets')).toEqual([{ rolloutId: 'r1', limit: 50 }]);
    await page?.unmount();
    await visit({ 'rollouts.targets': listOf([]) }, OWNER, '/upgrades/waves/r1?wave=7');
    await until(() => expect(text()).toContain(tx('wave.targets.noneFiltered')));
    const byWave = select('wave.targets.byWave');
    expect(byWave.value).toBe('7');
    expect([...byWave.options].map((option) => option.value)).toEqual(['', '0', '1', '7']);
  });

  it('says while planning that nobody has been looked at yet', async () => {
    await visit({
      'rollouts.get': detailOf({ state: 'planning', counts: NO_COUNTS, waves: [] }),
      'rollouts.targets': listOf([]),
    });
    await until(() => expect(text()).toContain(tx('wave.targets.nonePlanning')));
    expect(one('[data-slot="planning"]')).toBe(tx('wave.planning', { count: 0 }));
  });

  it('says that a later read failed while the old answer stays', async () => {
    const { staff, client } = await visit();
    await shown('t-1');
    expect(document.querySelector(STALE)).toBeNull();
    staff.answers['rollouts.get'] = refusal('INTERNAL');
    staff.answers['rollouts.targets'] = refusal('INTERNAL');
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts'] }));
    await until(() => expect(document.querySelectorAll(STALE)).toHaveLength(2));
    expect(row('t-1')).not.toBe('');
    // The page says it with the time of the answer; the shared part does not say it once more.
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    staff.answers['rollouts.get'] = detailOf();
    staff.answers['rollouts.targets'] = listOf([targetOf(1)]);
    for (const retry of buttonsIn(document.body, 'Try again')) await click(retry);
    await until(() => expect(document.querySelector(STALE)).toBeNull());
  });

  // The rule of `PageState` since the join with TUI08: an old answer does not outlive the right to it.
  it('takes the old answer away when a later read is refused, and says so', async () => {
    const { staff, client } = await visit();
    await shown('t-1');
    staff.answers['rollouts.targets'] = refusal('FORBIDDEN');
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts'] }));
    await until(() => expect(text()).toContain(tx('pageParts.notAllowed')));
    expect(text()).not.toContain('t-1');
    expect(document.querySelector(STALE)).toBeNull();
    expect(text()).toContain(tx('waves.column.customers'));
    staff.answers['rollouts.get'] = refusal('FORBIDDEN');
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts'] }));
    await until(() => expect(text()).not.toContain(tx('waves.column.customers')));
    expect(text()).toContain(tx('pageParts.notAllowed'));
    expect(document.querySelector(STALE)).toBeNull();
  });

  it('says that the customers or the upgrade could not be loaded, and loads them again', async () => {
    const { staff } = await visit({ 'rollouts.targets': refusal('INTERNAL') });
    await until(() => expect(text()).toContain(tx('wave.targets.failed')));
    staff.answers['rollouts.targets'] = listOf([targetOf(1)]);
    await click(button(document.body, 'Try again'));
    await shown('t-1');
    await page?.unmount();
    await visit({ 'rollouts.get': refusal('INTERNAL') });
    await until(() => expect(text()).toContain(tx('wave.failed')));
  });

  it.each(['NOT_FOUND', 'VALIDATION'])('says of %s that there is no such upgrade', async (code) => {
    const { staff } = await visit({ 'rollouts.get': refusal(code) });
    await until(() => expect(text()).toContain(tx('wave.notFound')));
    expect(staff.count('rollouts.targets')).toBe(0);
    expect(document.querySelector('a[href="/upgrades/waves"]')).not.toBeNull();
  });

  it('asks nothing of the upgrade without upgrades.run', async () => {
    const { staff } = await visit({}, ['tenants.read', 'templates.read']);
    await until(() => expect(text()).toContain(tx('pageParts.notAllowed')));
    expect(staff.count('rollouts.get')).toBe(0);
    expect(staff.count('rollouts.targets')).toBe(0);
    expect(staff.count('templates.list')).toBe(0);
  });

  it('shows the template by its id without templates.read, and says why', async () => {
    const { staff } = await visit({}, ['upgrades.run']);
    await shown('t-1');
    expect(title()).toBe(tx('waves.name', { template: T1, version: 3 }));
    expect(one('[data-slot="read-only"]')).toBe(
      tx('wave.noTemplates', { permission: tx('permissions.templates.read.label') }),
    );
    expect(staff.count('templates.list')).toBe(0);
  });
});
