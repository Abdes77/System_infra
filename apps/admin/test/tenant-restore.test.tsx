// The restore tab of a customer (track TUI19, QU19.7): the switch and its guard, what stands while
// restoring is switched off, the moment, the preview and the report, by the page's address against
// the faked staff API; the changes once more on the real client (board order 160).
import type { AuditEntry, RestoreRunDetail } from '@erp/api-contract-admin';
import { act, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { lastKnownRuns } from '../src/views/care/restore/last-known';
import { bothZones, browserZone, typedMoment } from '../src/views/care/restore/moment';
import { RestoreReport } from '../src/views/care/restore/report-view';
import {
  type Answers,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  i18n,
  later,
  loadStaff,
  mount,
  refusal,
  refusalAt,
  renderStaff,
  renderStaffOverFetch,
  settle,
  slowly,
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

let page: { host: HTMLElement; unmount: () => Promise<void> } | null = null;

afterEach(async () => {
  await endCase();
  page = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  fake.real = false;
});

const T1 = '11111111-1111-4111-8111-111111111111';
const TYPE = '22222222-2222-4222-8222-222222222222';
const OWNER = ['tenants.read', 'tenants.restore', 'plans.write', 'audit.read', 'config.edit'];
const ADDRESS = `/tenants/${T1}?tab=restore`;
await loadStaff(ADDRESS);

const TENANT = {
  id: T1,
  name: 'Globex Holdings',
  subdomain: 'globex',
  status: 'active',
  planKey: 'pro',
  planName: 'Pro',
  createdAt: '2025-01-02T03:04:05.000Z',
  closedAt: null,
  hostnames: [],
  billing: {
    pastDueSince: null,
    graceDays: 14,
    graceUntil: null,
    locked: false,
    billingUserId: null,
  },
  features: [],
  limits: {},
  members: [{ userId: 'u1', name: 'Ann Member', email: 'ann@globex.test', joinedAt: '2025-02-01' }],
  config: null,
};

const overrides = (enabled: boolean, inPlan = false) => ({
  features: [
    {
      key: 'tenant_restore',
      description: null,
      inPlan,
      override: enabled ? true : null,
      enabled,
      source: enabled ? 'override_on' : 'override_off',
    },
  ],
});

const summary = (state: string, id = 'run-new') => ({
  id,
  tenantId: T1,
  at: '2026-12-20T10:00:00.000Z',
  dryRun: true,
  state,
  createdAt: '2026-12-23T10:00:00.000Z',
  finishedAt: null,
});
const list = (...rows: ReturnType<typeof summary>[]) => ({ rows, nextCursor: null });

const run = (more: Partial<RestoreRunDetail> = {}): RestoreRunDetail => ({
  id: 'run-1',
  tenantId: T1,
  at: '2026-12-20T10:00:00.000Z',
  dryRun: true,
  previewId: null,
  state: 'done',
  reason: 'Mistake',
  options: {},
  report: {},
  errorCode: null,
  requestedBy: 'staff-1',
  via: 'api',
  createdAt: '2026-12-23T10:00:00.000Z',
  startedAt: null,
  swappedAt: null,
  finishedAt: '2026-12-23T10:01:00.000Z',
  ...more,
});

const entry = (runId: string, action: string, at: string, more: Partial<AuditEntry> = {}) =>
  ({
    id: `${runId}-${action}`,
    at,
    actorUserId: null,
    actorStaffId: 'staff-1',
    action,
    objectKind: 'tenant_restore_run',
    objectId: runId,
    detail: null,
    requestId: null,
    ...more,
  }) as AuditEntry;

const answersOf = (enabled: boolean, more: Answers = {}): Answers => ({
  'tenants.get': TENANT,
  'tenants.plans': { plans: [] },
  'overrides.get': overrides(enabled),
  'tenantRestore.list': list(),
  'audit.list': { items: [], nextCursor: null },
  ...more,
});

const one = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const text = () => page?.host.textContent ?? '';

async function open(address: string, permissions: string[], answers: Answers) {
  const staff = staffApi(answers, permissions);
  const seen = await renderStaff(address);
  page = seen;
  await loaded();
  return { staff, router: seen.router };
}

/** The tab is a chunk of its own: waits until it has loaded and read whether it is allowed. */
async function loaded() {
  await until(() => {
    expect(document.querySelector('[data-care-page="care-page:restore"]')).not.toBeNull();
    expect(text()).not.toContain(tx('restore.loading'));
  });
  await settle();
}

const restoreCalls = (staff: ReturnType<typeof staffApi>) =>
  ['preview', 'get', 'list', 'start', 'cancel'].reduce(
    (sum, name) => sum + staff.count(`tenantRestore.${name}`),
    0,
  );

/** The reads of the switch's guard: the newest run alone. The list of past runs asks for a page. */
const guardReads = (staff: ReturnType<typeof staffApi>) =>
  staff.inputs('tenantRestore.list').filter((input) => (input as { limit: number }).limit === 1);

/** Answers the open question. */
async function confirm(label: string) {
  await click(button(dialog(), label));
}

/** The browser is in Berlin, where summer time begins on 29 March and ends on 25 October. */
function inBerlin() {
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone: 'Europe/Berlin' };
  });
}

const atField = (kind: 'date' | 'time') => document.getElementById(`restore-at-${kind}`) as never;

async function fill(date: string, time: string, reason: string) {
  await type(atField('date'), date);
  await type(atField('time'), time);
  await type(field(document.body, tx('restore.form.reason')), reason);
}

const send = async () => {
  await click(button(document.body, tx('restore.form.show')));
};

describe('the switch', () => {
  it('is allowed and stopped again, each asked with the customer’s name', async () => {
    let enabled = false;
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(false),
      'overrides.get': () => overrides(enabled),
      'overrides.setFeature': (input: { enabled: boolean | null }) => {
        enabled = input.enabled === true;
        return {};
      },
    });
    expect(text()).toContain(tx('restore.off.text'));

    await click(button(document.body, tx('restore.switch.allow')));
    expect(dialog().textContent).toContain('Globex Holdings');
    expect(staff.count('overrides.setFeature')).toBe(0);
    await confirm(tx('restore.switch.allow'));
    await until(() => expect(text()).toContain(tx('restore.switch.allowed')));
    expect(staff.inputs('overrides.setFeature')).toEqual([
      { tenantId: T1, key: 'tenant_restore', enabled: true },
    ]);
    expect(one('[data-slot="restore-said"]')).toBe(
      tx('restore.switch.said.allow', { name: 'Globex Holdings' }),
    );
    await until(() => expect(dialogs()).toBe(0));
    expect(document.activeElement?.getAttribute('data-slot')).toBe('page-title');

    await until(() => button(document.body, tx('restore.switch.stop')));
    await click(button(document.body, tx('restore.switch.stop')));
    expect(dialog().textContent).toContain('Globex Holdings');
    expect(dialog().textContent).toContain(tx('restore.switch.text.stop'));
    await confirm(tx('restore.switch.stop'));
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    expect(staff.inputs('overrides.setFeature').at(-1)).toEqual({
      tenantId: T1,
      key: 'tenant_restore',
      enabled: null,
    });
    await until(() => expect(dialogs()).toBe(0));
    expect(document.activeElement?.getAttribute('data-slot')).toBe('page-title');
  });

  it('is absent without plans.write, and one line says who may', async () => {
    const { staff } = await open(ADDRESS, ['tenants.read'], answersOf(false));
    expect(buttonsIn(document.body, tx('restore.switch.allow'))).toEqual([]);
    expect(one('[data-slot="switch-who"]')).toBe(tx('restore.switch.whoAllows'));
    expect(text()).toContain(tx('restore.off.text'));
    expect(restoreCalls(staff)).toBe(0);
  });

  it('offers no stop when the plan gives the feature', async () => {
    await open(ADDRESS, OWNER, { ...answersOf(true), 'overrides.get': overrides(true, true) });
    expect(text()).toContain(tx('restore.switch.fromPlan'));
    expect(buttonsIn(document.body, tx('restore.switch.stop'))).toEqual([]);
  });

  it('one call for two clicks on the answer', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(false),
      'overrides.setFeature': () => new Promise(() => {}),
    });
    await click(button(document.body, tx('restore.switch.allow')));
    const answer = button(dialog(), tx('restore.switch.allow'));
    await act(async () => {
      answer.click();
      answer.click();
    });
    await settle();
    expect(staff.count('overrides.setFeature')).toBe(1);
  });
});

describe('somebody else signed in since, in another tab', () => {
  it.each([
    ['allow', false],
    ['stop', true],
  ] as const)('%s is not sent as theirs', async (to, enabled) => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(enabled),
      'overrides.setFeature': {},
    });
    await until(() => button(document.body, tx(`restore.switch.${to}`)));
    await click(button(document.body, tx(`restore.switch.${to}`)));
    staff.somebodyElse();
    await confirm(tx(`restore.switch.${to}`));
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('overrides.setFeature')).toBe(0);
  });

  it('the preview is not asked for as theirs, with the reason that the first one typed', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.preview': { runId: 'run-1' },
    });
    await fill('2026-12-20', '10:00', 'Wrong import');
    await send();
    staff.somebodyElse();
    await confirm(tx('restore.form.show'));
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('tenantRestore.preview')).toBe(0);
  });
});

describe('the guard of "Stop allowing"', () => {
  it.each(['requested', 'counting', 'swapping', 'needs_command'])(
    'does not offer it while the newest run is %s',
    async (state) => {
      const { staff } = await open(ADDRESS, OWNER, {
        ...answersOf(true),
        'tenantRestore.list': list(summary(state)),
      });
      await until(() => expect(one('[data-slot="guard"]')).toContain(tx('restore.switch.open')));
      expect(buttonsIn(document.body, tx('restore.switch.stop'))).toEqual([]);
      expect(document.querySelector('[data-slot="guard"] a')?.getAttribute('href')).toBe(
        `${ADDRESS}&run=run-new`,
      );
      expect(guardReads(staff)).toEqual([{ tenantId: T1, limit: 1 }]);
    },
  );

  it.each(['done', 'failed', 'cancelled'])('offers it after a %s run', async (state) => {
    await open(ADDRESS, OWNER, { ...answersOf(true), 'tenantRestore.list': list(summary(state)) });
    await until(() => button(document.body, tx('restore.switch.stop')));
  });

  it('does not offer it when the runs cannot be read', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.list': new Error('down'),
    });
    await until(() => expect(one('[data-slot="guard"]')).toContain(tx('restore.switch.unread')));
    expect(buttonsIn(document.body, tx('restore.switch.stop'))).toEqual([]);
    staff.answers['tenantRestore.list'] = list();
    const guard = document.querySelector('[data-slot="guard"]') as HTMLElement;
    await click(button(guard, tx('pageParts.retry')));
    await until(() => button(document.body, tx('restore.switch.stop')));
    // The button that was pressed is gone: the focus stayed at its place.
    expect(document.activeElement?.getAttribute('data-slot')).toBe('restore-switch');
  });

  it('turns the tab to "switched off" when the runs answer so', async () => {
    let enabled = true;
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'overrides.get': () => overrides(enabled),
      'tenantRestore.list': () => {
        enabled = false;
        return refusal('FORBIDDEN', { reason: 'feature_off' });
      },
    });
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    expect(document.querySelector('[data-slot="guard"]')).toBeNull();
    expect(guardReads(staff)).toHaveLength(1);
  });

  it.each([
    ['a run began', list(summary('requested')), 'restore.switch.open'],
    ['the read fails', new Error('down'), 'restore.switch.unread'],
  ])('sends nothing when %s since it was offered', async (_, then, says) => {
    const { staff } = await open(ADDRESS, OWNER, answersOf(true));
    await until(() => button(document.body, tx('restore.switch.stop')));
    await click(button(document.body, tx('restore.switch.stop')));
    staff.answers['tenantRestore.list'] = then;
    await confirm(tx('restore.switch.stop'));
    await until(() => expect(dialogs()).toBe(0));
    expect(staff.count('overrides.setFeature')).toBe(0);
    expect(one('[data-slot="guard"]')).toContain(tx(says));
    expect(document.activeElement?.getAttribute('data-slot')).toBe('page-title');
    expect(one('[data-slot="restore-said"]')).toBe('');
  });
});

describe('restoring switched off', () => {
  const ENTRIES = [
    entry('run-e', 'tenant.restore.cancelled', '2026-12-23T05:00:00.000Z'),
    entry('run-d', 'tenant.restore.failed', '2026-12-23T04:00:00.000Z'),
    entry('run-c', 'tenant.restore.applied', '2026-12-23T03:00:00.000Z'),
    entry('run-b', 'tenant.restore.previewed', '2026-12-23T02:00:00.000Z'),
    entry('run-a', 'tenant.restore.requested', '2026-12-23T01:00:00.000Z'),
    // The older entry of a run is not shown.
    entry('run-d', 'tenant.restore.requested', '2026-12-23T00:30:00.000Z'),
  ];

  /** The first sentence stands, and nothing that could be taken for "there were none". */
  function saysSwitchedOff() {
    expect(text()).toContain(tx('restore.off.text'));
    expect(text().toLowerCase()).not.toContain('no restores');
    expect(document.querySelector('[data-slot="restore-off"] table')).toBeNull();
    expect(document.querySelector('[data-slot="restore-run"]')).toBeNull();
  }

  it('after a reload with ?run= calls no tenantRestore and shows the audit log', async () => {
    const { staff } = await open(`${ADDRESS}&run=run-b`, OWNER, {
      ...answersOf(false),
      'audit.list': { items: ENTRIES, nextCursor: null },
      'staffUsers.list': { users: [] },
    });
    await until(() => expect(document.querySelectorAll('[data-run]')).toHaveLength(5));
    saysSwitchedOff();
    const lines = [...document.querySelectorAll('[data-run]')];
    expect(lines.map((line) => line.getAttribute('data-run'))).toEqual([
      'run-b',
      'run-e',
      'run-d',
      'run-c',
      'run-a',
    ]);
    const words = ['previewed', 'cancelled', 'failed', 'applied', 'requested'];
    for (const [at, word] of words.entries()) {
      expect(lines[at]?.textContent).toContain(tx(`restore.off.action.${word}`));
      expect(lines[at]?.textContent).toContain(tx('alerts.who.you'));
    }
    expect(restoreCalls(staff)).toBe(0);
    expect(staff.inputs('audit.list')).toEqual([
      { tenantId: T1, filter: { objectKind: 'tenant_restore_run' }, limit: 50 },
    ]);
    expect(text()).not.toContain(tx('restore.off.older'));

    // Read once: not on focus, not when the network comes back.
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('visibilitychange'));
      // Only a client that was offline takes `online` for news.
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(staff.count('audit.list')).toBe(1);
  });

  it('says that the log names none', async () => {
    await open(ADDRESS, OWNER, answersOf(false));
    await until(() => expect(text()).toContain(tx('restore.off.logNamesNone')));
    saysSwitchedOff();
  });

  it('links the audit tab when there are more than 50 entries', async () => {
    await open(ADDRESS, OWNER, {
      ...answersOf(false),
      'audit.list': { items: ENTRIES, nextCursor: 'more' },
    });
    await until(() => expect(text()).toContain(tx('restore.off.older')));
    const link = [...document.querySelectorAll('a')].find(
      (a) => a.textContent === tx('restore.off.older'),
    );
    expect(link?.getAttribute('href')).toBe(`/tenants/${T1}?tab=audit`);
    saysSwitchedOff();
  });

  it('says that the log could not be read, and tries again', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(false),
      'audit.list': new Error('down'),
    });
    await until(() => expect(text()).toContain(tx('restore.off.failed')));
    saysSwitchedOff();
    staff.answers['audit.list'] = { items: [], nextCursor: null };
    await click(button(document.body, tx('pageParts.retry')));
    await until(() => expect(text()).toContain(tx('restore.off.logNamesNone')));
    // The button that was pressed is gone: the focus stayed at its place.
    expect(document.activeElement?.getAttribute('data-slot')).toBe('restore-off');
  });

  it.each([
    ['allowed', true],
    ['switched off', false],
  ])('does not trust an older answer that says %s', async (_, before) => {
    const staff = staffApi(answersOf(!before), OWNER);
    const seen = await renderStaff(`/tenants/${T1}`);
    page = seen;
    // As the plan tab leaves it behind.
    seen.client.setQueryData(['tenants', 'overrides', T1], overrides(before));
    await act(async () => {
      await seen.router.navigate({
        to: '/tenants/$tenantId',
        params: { tenantId: T1 },
        search: { tab: 'restore', run: 'run-1' },
      });
    });
    staff.answers['tenantRestore.get'] = run();
    await loaded();
    await until(() =>
      expect(text()).toContain(tx(before ? 'restore.off.text' : 'restore.switch.allowed')),
    );
    if (before) expect(restoreCalls(staff)).toBe(0);
    else expect(staff.count('audit.list')).toBe(0);
  });

  it('without audit.read reads nothing and says who can', async () => {
    const { staff } = await open(`${ADDRESS}&run=run-b`, ['tenants.read'], answersOf(false));
    expect(text()).toContain(tx('restore.off.noPermission'));
    saysSwitchedOff();
    expect(staff.count('audit.list')).toBe(0);
    expect(restoreCalls(staff)).toBe(0);
  });

  it('reads the audit log not at all while restoring is allowed', async () => {
    const { staff } = await open(ADDRESS, OWNER, answersOf(true));
    await until(() => button(document.body, tx('restore.switch.stop')));
    expect(staff.count('audit.list')).toBe(0);
  });

  it('keeps one line per run, the newest entry, the opened one first', () => {
    const unknown = entry('run-x', 'tenant.restore.paused', '2026-12-24T00:00:00.000Z');
    const runs = lastKnownRuns([...ENTRIES, unknown], 'run-a');
    expect(runs.map((r) => [r.runId, r.action])).toEqual([
      ['run-a', 'tenant.restore.requested'],
      ['run-x', 'tenant.restore.paused'],
      ['run-e', 'tenant.restore.cancelled'],
      ['run-d', 'tenant.restore.failed'],
      ['run-c', 'tenant.restore.applied'],
      ['run-b', 'tenant.restore.previewed'],
    ]);
    expect(lastKnownRuns(ENTRIES, 'run-gone')[0]?.runId).toBe('run-e');
    expect(lastKnownRuns([])).toEqual([]);
  });

  it('shows an action it has no words for as it is', async () => {
    await open(ADDRESS, OWNER, {
      ...answersOf(false),
      'audit.list': {
        items: [entry('run-x', 'tenant.restore.paused', '2026-12-24T00:00:00.000Z')],
        nextCursor: null,
      },
      'staffUsers.list': { users: [] },
    });
    await until(() => expect(one('[data-run="run-x"]')).toContain('tenant.restore.paused'));
  });
});

describe('the moment', () => {
  it('knows both changes of summer time', () => {
    const zone = 'Europe/Berlin';
    expect(typedMoment('2026-03-29', '02:30', zone)).toEqual({ kind: 'skipped' });
    expect(typedMoment('2026-10-25', '02:30', zone)).toEqual({
      kind: 'ok',
      instant: new Date('2026-10-25T00:30:00.000Z'),
    });
    expect(bothZones('2026-10-25T00:30:00.000Z', zone)).toEqual({
      local: '2026-10-25 02:30',
      utc: '2026-10-25 00:30',
    });
    for (const [date, time] of [
      ['', ''],
      ['2026-04-31', '10:00'],
      ['2026-04-01', ''],
      ['2026-04-01', '25:00'],
    ] as const) {
      expect(typedMoment(date, time, zone).kind).toBe('invalid');
    }
  });

  it('reckons in UTC when the browser does not know its zone', () => {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
      this: Intl.DateTimeFormat,
    ) {
      return { ...real.call(this), timeZone: 'Etc/Unknown' };
    });
    expect(browserZone()).toBe('UTC');
  });

  it('shows the UTC time beside a doubled hour and refuses a skipped one', async () => {
    inBerlin();
    const { staff } = await open(ADDRESS, OWNER, answersOf(true));
    await fill('2026-10-25', '02:30', 'Wrong import');
    expect(text()).toContain(tx('restore.utc', { time: '2026-10-25 00:30' }));
    await fill('2026-03-29', '02:30', 'Wrong import');
    expect(one('#restore-at-error')).toBe(tx('restore.form.skipped'));
    await send();
    expect(dialogs()).toBe(0);
    expect(staff.count('tenantRestore.preview')).toBe(0);
  });

  it('sends nothing for a form left untouched or a reason out of bounds', async () => {
    const { staff } = await open(ADDRESS, OWNER, answersOf(true));
    await send();
    expect(one('#restore-at-error')).toBe(tx('restore.issue.invalid_time'));
    expect(refusalAt(field(document.body, tx('restore.form.reason')))).toBe(
      tx('restore.issue.reason_length'),
    );
    for (const reason of ['  ab  ', 'x'.repeat(501)]) {
      await fill('2026-12-20', '10:00', reason);
      await send();
      expect(dialogs()).toBe(0);
    }
    expect(staff.count('tenantRestore.preview')).toBe(0);
  });

  const invalid = (path: string, code: string) =>
    refusal('VALIDATION', { issues: [{ path, code }] });

  it.each([
    ['at', 'at_in_future'],
    ['at', 'at_too_old'],
    ['at', 'invalid_time'],
    ['at', 'source_unavailable'],
    ['reason', 'reason_length'],
  ])('says the refusal of %s: %s at its field', async (path, code) => {
    await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.preview': invalid(path, code),
    });
    await fill('2026-12-20', '10:00', 'Wrong import');
    await send();
    await confirm(tx('restore.form.show'));
    const control =
      path === 'at'
        ? (atField('date') as HTMLElement)
        : field(document.body, tx('restore.form.reason'));
    const said = () =>
      path === 'at' ? one('#restore-at-error') : (refusalAt(control as Element) ?? null);
    await until(() => expect(said()).toBe(tx(`restore.issue.${code}`)));
    expect(control.getAttribute('aria-invalid')).toBe('true');
    await until(() => expect(dialogs()).toBe(0));
    // Typed again: what was refused is gone.
    await fill('2026-12-21', '11:00', 'Another reason');
    expect(said()).toBeNull();
  });

  it('links the run that is not finished', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.preview': refusal('CONFLICT', { reason: 'run_open' }),
    });
    await fill('2026-12-20', '10:00', 'Wrong import');
    await send();
    staff.answers['tenantRestore.list'] = list(summary('counting', 'run-7'));
    await confirm(tx('restore.form.show'));
    await until(() =>
      expect(one('[data-slot="form-problem"]')).toContain(tx('restore.issue.run_open')),
    );
    expect(document.querySelector('[data-slot="form-problem"] a')?.getAttribute('href')).toBe(
      `${ADDRESS}&run=run-7`,
    );
  });

  it('says that restoring is not allowed, and shows the tab switched off', async () => {
    const { staff } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.preview': refusal('FORBIDDEN', { reason: 'feature_off' }),
    });
    await fill('2026-12-20', '10:00', 'Wrong import');
    await send();
    staff.answers['overrides.get'] = overrides(false);
    await confirm(tx('restore.form.show'));
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    expect(one('[data-slot="restore-said"]')).toBe(tx('restore.issue.feature_off'));
  });
});

describe('the preview', () => {
  it('is asked with the name, says that nothing changes, and sends the reason', async () => {
    inBerlin();
    const { staff, router } = await open(ADDRESS, OWNER, {
      ...answersOf(true),
      'tenantRestore.preview': { runId: 'run-1' },
      'tenantRestore.get': run(),
    });
    await fill('2026-12-20', '10:00', '  Wrong import  ');
    await send();
    expect(dialog().textContent).toContain('Globex Holdings');
    expect(dialog().textContent).toContain('A preview changes nothing at the customer.');
    expect(dialog().textContent).toContain('2026-12-20 09:00 UTC');
    expect(staff.count('tenantRestore.preview')).toBe(0);
    const answer = button(dialog(), tx('restore.form.show'));
    await act(async () => {
      answer.click();
      answer.click();
    });
    await until(() => expect(one('[data-slot="run-state"]')).toBe(tx('restore.run.state.done')));
    expect(staff.inputs('tenantRestore.preview')).toEqual([
      { tenantId: T1, at: '2026-12-20T09:00:00.000Z', reason: 'Wrong import' },
    ]);
    expect(router.state.location.search).toEqual({ tab: 'restore', run: 'run-1' });
    expect(one('[data-slot="restore-said"]')).toBe(tx('restore.form.asked'));
  });

  it('is not offered with tenants.read alone, past runs can be read', async () => {
    const { staff } = await open(`${ADDRESS}&run=run-1`, ['tenants.read'], {
      ...answersOf(true),
      'tenantRestore.get': run(),
    });
    await until(() => expect(one('[data-slot="run-state"]')).toBe(tx('restore.run.state.done')));
    expect(document.querySelector('form')).toBeNull();
    expect(one('[data-slot="restore-who"]')).toBe(tx('restore.who'));
    expect(one('[data-slot="switch-who"]')).toBe(tx('restore.switch.whoStops'));
    expect(guardReads(staff)).toEqual([]);
  });
});

describe('the run of the address', () => {
  it('reads an open run again and shows its report once it is done', async () => {
    slowly();
    const { staff } = await open(`${ADDRESS}&run=run-1`, OWNER, {
      ...answersOf(true),
      'tenantRestore.get': run({ state: 'counting', report: { keepLive: {} } }),
      'tenantRestore.list': list(summary('counting', 'run-1')),
    });
    await until(() =>
      expect(one('[data-slot="run-state"]')).toBe(tx('restore.run.state.counting')),
    );
    // Half counted numbers are no report.
    expect(document.querySelector('[data-slot="restore-report"]')).toBeNull();
    staff.answers['tenantRestore.get'] = run({ report: { keepLive: { audit_log: 3 } } });
    staff.answers['tenantRestore.list'] = list(summary('done', 'run-1'));
    await later(3_200);
    expect(document.querySelector('[data-slot="restore-report"]')).not.toBeNull();
    // The switch heard of the end.
    await until(() => button(document.body, tx('restore.switch.stop')));
  });

  it('says why a run failed and shows no report', async () => {
    await open(`${ADDRESS}&run=run-1`, OWNER, {
      ...answersOf(true),
      'tenantRestore.get': run({
        state: 'failed',
        errorCode: 'source_failed',
        report: { tables: {} },
      }),
    });
    await until(() => expect(text()).toContain(tx('restoreRun.why.copy')));
    expect(document.querySelector('[data-slot="restore-report"]')).toBeNull();
  });

  it('does not show the run of another customer', async () => {
    await open(`${ADDRESS}&run=run-1`, OWNER, {
      ...answersOf(true),
      'tenantRestore.get': run({ tenantId: 'other', reason: 'Secret of another' }),
    });
    await until(() => expect(text()).toContain(tx('restore.run.otherCustomer')));
    expect(text()).not.toContain('Secret of another');
  });

  it('turns the tab to "switched off" when the run answers so', async () => {
    let enabled = true;
    await open(`${ADDRESS}&run=run-1`, OWNER, {
      ...answersOf(true),
      'overrides.get': () => overrides(enabled),
      'tenantRestore.get': () => {
        enabled = false;
        return refusal('FORBIDDEN', { reason: 'feature_off' });
      },
    });
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    expect(document.querySelector('[data-slot="restore-run"]')).toBeNull();
  });

  it('says that a run cannot be read', async () => {
    await open(`${ADDRESS}&run=run-1`, OWNER, {
      ...answersOf(true),
      'tenantRestore.get': new Error('down'),
    });
    await until(() => expect(text()).toContain(tx('restore.run.failed')));
  });

  it.each([
    ['NOT_FOUND', 1],
    ['VALIDATION', 1],
    ['INTERNAL_SERVER_ERROR', 2],
  ])('after %s reads the run %i time(s)', async (code, reads) => {
    slowly();
    const { staff } = await open(`${ADDRESS}&run=gone`, OWNER, {
      ...answersOf(true),
      'tenantRestore.get': refusal(code),
    });
    await until(() => expect(text()).toContain(tx('restore.run.failed')));
    await later(3_200);
    expect(staff.count('tenantRestore.get')).toBe(reads);
  });

  const RECORDS = { [TYPE]: { live: 7, snapshot: 6, removed: 2, added: 1 } };
  const CONFIG = {
    draft: {
      doc: {
        schemaVersion: 2,
        objects: [
          {
            id: TYPE,
            kind: 'record_type',
            key: 't_deal',
            rev: 1,
            body: { name: { en: 'Deal' }, pluralName: { en: 'Deals' }, storage: 'json' },
          },
        ],
      },
    },
    layers: [],
  };

  it.each([
    ['with config.edit by name', OWNER, 'Deals', 1],
    ['without it by the short id', ['tenants.read'], TYPE.slice(-8), 0],
  ])('names a record type %s', async (_, permissions, name, reads) => {
    const { staff } = await open(`${ADDRESS}&run=run-1`, permissions, {
      ...answersOf(true),
      'tenantRestore.get': run({ report: { records: RECORDS } }),
      'tenantConfig.draftGet': CONFIG,
    });
    await until(() => expect(one(`[data-type="${TYPE}"] span`)).toBe(name));
    expect(staff.count('tenantConfig.draftGet')).toBe(reads);
  });
});

describe('the report', () => {
  const report = (key: string, count: number) => tx(`restore.report.${key}`, { count });
  const NONE = () => tx('restore.report.none');
  const ids = (n: number) => Array.from({ length: n }, (_, at) => `gone-${at}`);

  async function draw(value: unknown, typeNames: Record<string, string> = {}) {
    page = await mount(
      <RestoreReport run={{ report: value }} members={TENANT.members} typeNames={typeNames} />,
    );
  }

  const ACCESS = [
    'membersRemoved',
    'membersNotRestored',
    'membersRestored',
    'rolesLowered',
    'rolesRaised',
    'rolesKeptLive',
    'tenantRolesChanged',
    'invitationsRemoved',
    'sessionsEnded',
  ];

  it('says every sentence with the numbers of the server', async () => {
    await draw(
      {
        tables: {
          records: { removed: 3, added: 2, kept: 5 },
          late_table: { removed: 4, added: 0, kept: 0, absentAtPoint: true },
          idle: { removed: 0, added: 0, kept: 0 },
        },
        records: { [TYPE]: { live: 7, snapshot: 6, removed: 2, added: 1 } },
        keepLive: { audit_log: 9, emails: 2 },
        outbox: { setAside: 4 },
        access: Object.fromEntries(ACCESS.map((key) => [key, ['U1', 'gone']])),
        objects: { checked: true, missing: 2, newerKept: 3 },
        schema: { migrationsSince: ['a', 'b'], onlineStepsSince: ['c'] },
      },
      { [TYPE]: 'Deals' },
    );
    const table = one('[data-table="records"]');
    expect(table).toContain(report('removed', 3));
    expect(table).toContain(report('added', 2));
    expect(table).toContain(report('kept', 5));
    expect(one('[data-table="late_table"]')).toContain(tx('restore.report.absent'));
    expect(one('[data-table="late_table"] [data-rows="added"] dd')).toBe(NONE());
    expect(one('[data-slot="empty-tables"] summary')).toBe(report('emptyTables', 1));
    expect(one('[data-slot="empty-tables"]')).toContain('idle');
    expect(document.querySelector('[data-table="idle"]')).toBeNull();
    const type_ = one(`[data-type="${TYPE}"]`);
    expect(type_).toContain('Deals');
    expect(type_).toContain(report('removed', 2));
    expect(type_).toContain(report('added', 1));
    expect(type_).toContain(report('kept', 5));
    expect(text()).toContain(report('keepLive', 2));
    expect(text()).toContain(report('setAside', 4));
    for (const key of ACCESS) {
      expect(one(`[data-access="${key}"] p`)).toBe(report(key, 2));
    }
    expect(one('[data-access="membersRemoved"] ul')).toBe(
      `Ann Member${tx('restore.report.formerMember')}`,
    );
    expect(document.querySelector('[data-access="invitationsRemoved"] ul')).toBeNull();
    expect(document.querySelector('[data-access="sessionsEnded"] ul')).toBeNull();
    expect(one('[data-slot="files-missing"]')).toBe(report('missing', 2));
    expect(one('[data-slot="files-newer"]')).toBe(report('newerKept', 3));
    expect(text()).toContain(report('schema', 3));
  });

  it('says "None" for every part that is zero, and that files were not checked', async () => {
    await draw({
      tables: {},
      records: {},
      keepLive: {},
      outbox: { setAside: 0 },
      access: Object.fromEntries(ACCESS.map((key) => [key, []])),
      objects: { checked: false, missing: 0, newerKept: 0 },
      schema: { migrationsSince: [], onlineStepsSince: [] },
    });
    for (const key of ACCESS) expect(one(`[data-access="${key}"] p`)).toBe(NONE());
    expect(text()).toContain(tx('restore.report.notChecked'));
    expect(document.querySelector('[data-slot="files-missing"]')).toBeNull();
    expect(one('[data-slot="files-newer"]')).toBe(NONE());
    for (const title of ['keptTitle', 'eventsTitle', 'schemaTitle', 'tablesTitle']) {
      const section = [...document.querySelectorAll('h3')].find(
        (h) => h.textContent === tx(`restore.report.${title}`),
      )?.parentElement;
      expect(section?.querySelector('p')?.textContent).toBe(NONE());
    }
  });

  it('leaves out what the server did not send', async () => {
    await draw({});
    expect(page?.host.querySelector('[data-slot="restore-report"]')?.textContent).toBe('');
    await page?.unmount();
    await draw({
      tables: { records: { removed: 1 } },
      access: { membersRemoved: [] },
      objects: {},
    });
    expect(document.querySelectorAll('[data-rows]')).toHaveLength(1);
    expect(document.querySelectorAll('[data-access]')).toHaveLength(1);
    expect(document.querySelector('[data-slot="files-missing"]')).toBeNull();
    expect(document.querySelector('[data-slot="files-newer"]')).toBeNull();
    expect(text()).not.toContain(tx('restore.report.schemaTitle'));
  });

  it('puts the tables whose rows go or come back before the unchanged ones', async () => {
    await draw({
      tables: {
        a_same: { removed: 0, added: 0, kept: 9 },
        b_partly: { kept: 9 },
        y_back: { removed: 0, added: 1, kept: 0 },
        z_gone: { removed: 1, added: 0, kept: 0 },
      },
    });
    expect(
      [...document.querySelectorAll('[data-table]')].map((el) => el.getAttribute('data-table')),
    ).toEqual(['y_back', 'z_gone', 'a_same', 'b_partly']);
  });

  // The server sends the same report before and after a restore; the swap keeps the larger number
  // of a counter and takes none away (`tenant_fn.restore_swap`).
  it.each([
    ['a preview', {}],
    ['a finished restore', { swap: { ms: 5, tables: {} }, undoAt: '2026-12-23T10:04:36.000Z' }],
  ])('says of the counters in %s that they keep the larger number', async (_, more) => {
    await draw({
      tables: {
        record_counters: { kind: 'counter', removed: 2, added: 1, kept: 3 },
        records: { kind: 'restore', removed: 1, added: 0, kept: 3 },
        z_counter: { kind: 'counter', removed: 1, added: 0, kept: 0 },
      },
      ...more,
    });
    const counters = one('[data-table="record_counters"]');
    expect(counters).toContain(report('counterRemoved', 2));
    expect(counters).toContain(tx('restore.report.rowsLabel.counterRemoved'));
    expect(counters).toContain(report('added', 1));
    expect(counters).toContain(report('counterKept', 3));
    expect(counters).not.toContain(report('kept', 3));
    expect(counters).not.toContain(report('removed', 2));
    expect(one('[data-table="records"]')).toContain(report('kept', 3));
    // A counter that only today has does not go, so it is no change.
    expect(
      [...document.querySelectorAll('[data-table]')].map((el) => el.getAttribute('data-table')),
    ).toEqual(['record_counters', 'records', 'z_counter']);
  });

  it('folds long lists with their number', async () => {
    const tables = Object.fromEntries(
      Array.from({ length: 13 }, (_, at) => [`t${at + 10}`, { removed: 1, added: 0, kept: 0 }]),
    );
    await draw({ tables, access: { membersRemoved: ids(12) } });
    const summaries = [...document.querySelectorAll('summary')].map((s) => s.textContent);
    // People stand before tables: whose access changes is looked at first.
    expect(summaries).toEqual([report('more', 2), report('more', 3)]);
    expect(document.querySelectorAll('[data-table]')).toHaveLength(13);
    expect(document.querySelectorAll('[data-access="membersRemoved"] li')).toHaveLength(12);
  });
});

describe('a case that ran into its time limit', () => {
  const OVER = 'this case is over';

  // As the limit leaves it: the body goes on, and `afterEach` runs beside it.
  async function body() {
    slowly();
    await open(ADDRESS, OWNER, answersOf(true));
    for (;;) await later(1);
  }

  it.each([
    ['is loading', () => true],
    ['is half drawn', () => document.body.childElementCount > 0],
    ['lets time pass', () => page !== null],
  ])('leaves no page behind when it %s, and the next page is whole', async (_, reached) => {
    const over = expect(body()).rejects.toThrow(OVER);
    while (!reached()) await new Promise((resolve) => setTimeout(resolve, 0));
    await endCase();
    await over;
    expect(document.body.childElementCount).toBe(0);
    vi.useRealTimers();
    await open(ADDRESS, OWNER, answersOf(true));
    expect(document.querySelectorAll('[data-care-page="care-page:restore"]')).toHaveLength(1);
  });

  it('leaves nothing of a page whose first drawing it had just begun', async () => {
    const over = expect(mount(<p>late</p>)).rejects.toThrow(OVER);
    await endCase();
    await over;
    expect(document.body.childElementCount).toBe(0);
  });

  it('leaves nothing of a page that it was taking away itself', async () => {
    const gone = vi.fn();
    const own = await mount(<p>first</p>, gone);
    await Promise.all([own.unmount(), endCase()]);
    expect(document.body.childElementCount).toBe(0);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it('says that a page failed as it went, once, and leaves neither it nor the one before', async () => {
    function Fails() {
      useEffect(
        () => () => {
          throw new Error('failed as it went');
        },
        [],
      );
      return null;
    }
    await mount(<p>first</p>);
    await mount(<Fails />);
    await expect(endCase()).rejects.toThrow('failed as it went');
    expect(document.body.childElementCount).toBe(0);
    await endCase();
  });

  it('is stopped by the `unmount` of a page that is long gone', async () => {
    const before = await mount(<p>first</p>);
    await before.unmount();
    let steps = 0;
    const over = expect(
      (async () => {
        for (;;) {
          await settle(1);
          steps += 1;
        }
      })(),
    ).rejects.toThrow(OVER);
    await before.unmount();
    await over;
    const then = steps;
    await settle();
    expect(steps).toBe(then);
  });
});

describe('on the real client', () => {
  async function overFetch(answers: Answers) {
    fake.real = true;
    const seen = await renderStaffOverFetch(ADDRESS, answers, OWNER);
    page = seen;
    await loaded();
    return seen;
  }

  const post = (path: string, input: unknown) => ({ method: 'POST', path, input });

  it('allows and stops restoring', async () => {
    let enabled = false;
    const seen = await overFetch({
      ...answersOf(false),
      'overrides.get': () => overrides(enabled),
      'overrides.setFeature': (input: { enabled: boolean | null }) => {
        enabled = input.enabled === true;
        return {};
      },
    });
    for (const [to, sent] of [
      ['allow', true],
      ['stop', null],
    ] as const) {
      await until(() => button(document.body, tx(`restore.switch.${to}`)));
      await click(button(document.body, tx(`restore.switch.${to}`)));
      await confirm(tx(`restore.switch.${to}`));
      await until(() =>
        expect(one('[data-slot="restore-said"]')).toBe(
          tx(`restore.switch.said.${to}`, { name: 'Globex Holdings' }),
        ),
      );
      expect(seen.sent('overrides/setFeature').at(-1)).toEqual(
        post('overrides/setFeature', { tenantId: T1, key: 'tenant_restore', enabled: sent }),
      );
      await until(() => expect(dialogs()).toBe(0));
    }
  });

  it('asks for a preview', async () => {
    inBerlin();
    const seen = await overFetch({
      ...answersOf(true),
      'tenantRestore.preview': { runId: 'run-1' },
      'tenantRestore.get': run(),
    });
    await fill('2026-12-20', '10:00', 'Wrong import');
    await send();
    await confirm(tx('restore.form.show'));
    await until(() => expect(one('[data-slot="restore-said"]')).toBe(tx('restore.form.asked')));
    expect(seen.sent('tenantRestore/preview')).toEqual([
      post('tenantRestore/preview', {
        tenantId: T1,
        at: '2026-12-20T09:00:00.000Z',
        reason: 'Wrong import',
      }),
    ]);
    expect(i18n.language).toBe('en');
  });
});
