// One restore run and the past ones (track TUI19, QU19.8, QU19.11): the phases, the start, the
// progress with its cancel, restoring switched off meanwhile, why a run failed, and the undo point,
// by the page's address against the faked staff API; every action once more on the real client
// (board order 160).
import type { RestoreRunDetail } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bothZones, momentWords, typedMoment } from '../src/views/care/restore/moment';
import { phasesOfRestore } from '../src/views/care/restore/run/phases';
import { whyFailed } from '../src/views/care/restore/run/why';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  gate,
  i18n,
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

let page: { host: HTMLElement; unmount: () => Promise<void> } | null = null;
/** The time zone of the browser. */
let zone = 'UTC';

beforeEach(() => {
  zone = 'UTC';
  const real = Intl.DateTimeFormat.prototype.resolvedOptions;
  vi.spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions').mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...real.call(this), timeZone: zone };
  });
});

afterEach(async () => {
  await page?.unmount();
  page = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
  fake.real = false;
});

const T1 = '11111111-1111-4111-8111-111111111111';
const NAME = 'Globex Holdings';
const OWNER = ['tenants.read', 'tenants.restore', 'plans.write', 'audit.read'];
const ADDRESS = `/tenants/${T1}?tab=restore`;
const OF_RUN = `${ADDRESS}&run=run-1`;
const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const TENANT = {
  id: T1,
  name: NAME,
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
  members: [
    { userId: 'u1', name: 'Ann Member', email: 'ann@globex.test', joinedAt: '2025-02-01' },
    { userId: 'u2', name: 'Bo Member', email: 'bo@globex.test', joinedAt: '2025-02-01' },
  ],
  config: null,
};

const overrides = (enabled: boolean) => ({
  features: [
    {
      key: 'tenant_restore',
      description: null,
      inPlan: false,
      override: enabled ? true : null,
      enabled,
      source: enabled ? 'override_on' : 'override_off',
    },
  ],
});

type State = RestoreRunDetail['state'];

/** A real run; `preview` is a finished preview of an hour ago. */
const run = (more: Partial<RestoreRunDetail> = {}): RestoreRunDetail => ({
  id: 'run-1',
  tenantId: T1,
  at: '2026-12-20T10:00:00.000Z',
  dryRun: false,
  previewId: 'run-0',
  state: 'counting',
  reason: 'Wrong import',
  options: {},
  report: {},
  errorCode: null,
  requestedBy: 'staff-1',
  via: 'api',
  createdAt: '2026-12-23T10:00:00.000Z',
  startedAt: null,
  swappedAt: null,
  finishedAt: null,
  ...more,
});
/** The parts by which the start asks: nothing was deleted since, nobody's access changes. */
const COUNTED = {
  deleted: {
    total: 0,
    byType: {},
    ids: [],
    complete: true,
    comments: { total: 0, ids: [], complete: true },
    files: { total: 0, ids: [], complete: true },
  },
  access: {},
};
const preview = ({ report, ...more }: Partial<RestoreRunDetail> = {}) =>
  run({
    dryRun: true,
    previewId: null,
    state: 'done',
    finishedAt: ago(HOUR),
    report: { ...COUNTED, ...(report as object | undefined) },
    ...more,
  });
/** What the server wants confirmed (`accessToReview`), so that its box is there. */
const REVIEW = { report: { access: { tenantRolesChanged: ['u2'], review: ['user:u2:print'] } } };

const spent = (...states: State[]) => ({
  durations: Object.fromEntries(states.map((state) => [state, 12])),
});

const summaryOf = ({
  id,
  tenantId,
  at,
  dryRun,
  state,
  createdAt,
  finishedAt,
}: RestoreRunDetail) => ({
  id,
  tenantId,
  at,
  dryRun,
  state,
  createdAt,
  finishedAt,
});
const list = (...rows: RestoreRunDetail[]) => ({ rows: rows.map(summaryOf), nextCursor: null });

const answersOf = (of: unknown, more: Answers = {}): Answers => ({
  'tenants.get': TENANT,
  'tenants.plans': { plans: [] },
  'overrides.get': overrides(true),
  'tenantRestore.list': list(),
  'tenantRestore.get': of,
  'audit.list': { items: [], nextCursor: null },
  ...more,
});

const one = (selector: string): string | null =>
  document.querySelector(selector)?.textContent ?? null;
const text = () => page?.host.textContent ?? '';
const PROGRESS = '[data-care-part="care-part:phase-progress"]';
const status = () => one(`${PROGRESS} [role="status"]`);
const stateOf = (key: string) =>
  document.querySelector(`[data-phase="${key}"]`)?.getAttribute('data-state');
const offered = (label: string) => buttonsIn(document.body, tx(label)).length;
const focused = () => document.activeElement;
/** The focus is in the part of the page that shows the run. */
const inRun = () => focused()?.closest('[data-slot="restore-run"]') != null;

async function loaded() {
  await until(() => {
    expect(document.querySelector('[data-care-page="care-page:restore"]')).not.toBeNull();
    expect(text()).not.toContain(tx('restore.loading'));
    expect(text()).not.toContain(tx('restore.run.loading'));
  });
  await settle();
}

async function open(answers: Answers, address = OF_RUN, permissions = OWNER) {
  const staff = staffApi(answers, permissions);
  const seen = await renderStaff(address);
  page = seen;
  await loaded();
  return { staff, router: seen.router, client: seen.client };
}

/** Time passes for the timers of the queries alone; call `slowly` before the page is drawn. */
const slowly = () => vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
async function later(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

const featureOff = () => refusal('FORBIDDEN', { reason: 'feature_off' });
const invalid = (path: string, code: string) => refusal('VALIDATION', { issues: [{ path, code }] });

// ---------- the phases ----------

describe('phasesOfRestore', () => {
  const t = i18n.getFixedT('en', 'admin');
  const of = (value: RestoreRunDetail) => phasesOfRestore(value, t);
  /** `key:state` of each phase, in order. */
  const line = (value: RestoreRunDetail) =>
    of(value)
      .phases.map((phase) => `${phase.key}:${phase.state}`)
      .join(' ');

  const REAL = [
    'requested',
    'snapshot',
    'checking',
    'counting',
    'staging',
    'swapping',
    'auth',
    'finishing',
    'done',
  ] as const;
  const PREVIEW = ['requested', 'snapshot', 'checking', 'counting', 'finishing', 'done'] as const;

  const expected = (keys: readonly State[], here: State) =>
    keys
      .map((key, i) => {
        const at = keys.indexOf(here);
        const state = i < at || here === 'done' ? 'done' : i === at ? 'current' : 'waiting';
        return `${key}:${state}`;
      })
      .join(' ');

  it.each(REAL)('of a restore that is %s', (state) => {
    expect(line(run({ state }))).toBe(expected(REAL, state));
    // The phase under way has a duration too, once the server worked on it.
    const before = REAL.slice(0, REAL.indexOf(state) + 1).filter((key) => key !== 'done');
    expect(line(run({ state, report: spent(...before) }))).toBe(expected(REAL, state));
    expect(of(run({ state })).status).toEqual(
      state === 'done'
        ? { tone: 'done', text: tx('restoreRun.status.done') }
        : { tone: 'running', text: tx(`restore.run.state.${state}`) },
    );
  });

  it.each(PREVIEW)('of a preview that is %s, without the phases of the swap', (state) => {
    expect(line(preview({ state }))).toBe(expected(PREVIEW, state));
    if (state === 'done') {
      expect(of(preview()).status).toEqual({
        tone: 'done',
        text: tx('restoreRun.status.previewDone'),
      });
    }
  });

  const BEFORE = ['requested', 'snapshot', 'checking', 'counting', 'staging'] as const;

  it('of a restore that waits for the operator: the exchange was undone', () => {
    const waiting = run({ state: 'needs_command', report: spent(...BEFORE, 'swapping') });
    expect(line(waiting)).toBe(
      'requested:done snapshot:done checking:done counting:done staging:done swapping:stopped ' +
        'needs_command:current auth:waiting finishing:waiting done:waiting',
    );
    expect(of(waiting).status.tone).toBe('waiting');
    // Once the operator's command has done it, the phase stays.
    const resumed = run({ state: 'auth', report: spent(...BEFORE, 'swapping', 'needs_command') });
    expect(line(resumed)).toContain('swapping:done needs_command:done auth:current');
    // The operator's command failed too: the exchange was never done.
    const failed = run({
      state: 'failed',
      errorCode: 'internal',
      report: spent(...BEFORE, 'swapping', 'needs_command'),
    });
    expect(line(failed)).toContain(
      'staging:done swapping:stopped needs_command:stopped auth:skipped',
    );
  });

  it.each([
    ['failed', false],
    ['cancelled', false],
    ['failed', true],
    ['cancelled', true],
  ] as const)('of a run that ended %s (preview: %s)', (state, dryRun) => {
    const ended = { state, dryRun, errorCode: state === 'failed' ? 'internal' : 'cancelled' };
    const rest = dryRun
      ? 'finishing:skipped done:skipped'
      : 'staging:skipped swapping:skipped auth:skipped finishing:skipped done:skipped';
    expect(line(run({ ...ended, report: spent('requested', 'snapshot', 'checking') }))).toBe(
      `requested:done snapshot:done checking:stopped counting:skipped ${rest}`,
    );
    // Without durations no phase is named.
    expect(of(run({ ...ended, report: {} })).phases).toEqual([]);
    expect(of(run({ ...ended, report: null })).phases).toEqual([]);
    expect(of(run({ ...ended })).status.tone).toBe(state);
  });

  it('gives the times of the server and no others', () => {
    const { phases } = of(
      run({
        state: 'done',
        startedAt: '2026-12-23T10:00:05.000Z',
        swappedAt: '2026-12-23T10:04:37.000Z',
        finishedAt: '2026-12-23T10:05:00.000Z',
      }),
    );
    expect(phases.filter((p) => p.at).map((p) => [p.key, p.at])).toEqual([
      ['requested', '2026-12-23T10:00:00.000Z'],
      ['snapshot', '2026-12-23T10:00:05.000Z'],
      ['swapping', '2026-12-23T10:04:37.000Z'],
      ['done', '2026-12-23T10:05:00.000Z'],
    ]);
  });

  const NOTHING = 'Nothing was changed at the customer.';
  const COPY = 'The copy of that moment could not be made.';
  const SETUP = 'Restoring is not set up correctly on the platform.';
  const FAULT =
    "The restore stopped because of a fault. The platform's operator finds it under this run.";

  it.each([
    ['source_unavailable', COPY],
    ['source_failed', COPY],
    ['snapshot_no_database', COPY],
    ['snapshot_invalid_override', SETUP],
    ['snapshot_host_refused', SETUP],
    ['phase_unavailable', SETUP],
    ['tenant_absent', 'This customer does not exist.'],
    ['tenant_absent_at', 'This customer did not exist at that moment.'],
    [
      'online_step_since:0250_records_split',
      'The database was converted after that moment. Choose a later one. (0250_records_split)',
    ],
    [
      'changed_since:invoices',
      'This table was changed after that moment and is never turned back. (invoices)',
    ],
    [
      'changed_since:storage_state',
      'The way records are stored was changed after that moment. Choose a later one.',
    ],
    ['records_copying', "The customer's records are being moved. Try again when that is done."],
    [
      'no_owner_after',
      'The workspace would have no owner afterwards. If this was a restore, start it again and tick "Give removed people their access back". If it was a preview, choose another moment.',
    ],
    [
      'replay_missing:privacy.erasures',
      'An erased person could come back, so the restore was refused. (privacy.erasures)',
    ],
    [
      'access_review_required',
      'The restore would change access in a way that its preview did not show. Make a new preview, read it and start again.',
    ],
    ['foreign_key_blocked', FAULT],
    ['stage_missing', FAULT],
    ['invalid_table', FAULT],
    ['invalid_column', FAULT],
    ['invalid_argument', FAULT],
    ['wrong_tenant', FAULT],
    ['internal', FAULT],
    ['feature_off', 'Restoring was switched off for this customer while it ran.'],
    [
      'deleted_review_required',
      'A file was taken off its record after the preview and would come back. Make a new preview, read it and start again.',
    ],
    [
      'delete_rules_waiting',
      'Records are still being deleted together with one that stays deleted. Wait some minutes, make a new preview and start again. If it fails again, look under Operations at the failed jobs of this customer.',
    ],
    [
      'lifecycle_operation_open',
      'An export or the deletion of this customer is waiting or under way. Begin again when the export has ended.',
    ],
    [
      'deletion_begun',
      'A deletion of this customer has begun to remove its data, so nothing can be restored any more.',
    ],
    [
      'move_open',
      "This customer's data is being moved to another database, or was moved a moment ago. A move is open until its old copy is removed, seven days after the switch. Begin again when it has ended.",
    ],
    [
      'moved_since',
      "This customer's data was moved to another database after that moment, and its present database holds nothing of it from before. Choose a moment after the move, or ask the platform's operator.",
    ],
    ['brand_new:x', 'The restore stopped with the code brand_new:x.'],
    ['constructor', 'The restore stopped with the code constructor.'],
  ])('says why it failed: %s', (errorCode, sentence) => {
    const failed = (more: Partial<RestoreRunDetail>) =>
      of(run({ state: 'failed', errorCode, ...more })).status.text;
    expect(whyFailed(errorCode, t)).toBe(sentence);
    expect(failed({ report: spent('requested', 'snapshot') })).toBe(`${sentence} ${NOTHING}`);
    // From the exchange on, the page does not promise it.
    expect(failed({ report: spent(...BEFORE, 'swapping') })).toBe(sentence);
    expect(failed({ dryRun: true, report: spent(...BEFORE, 'finishing') })).toBe(
      `${sentence} ${NOTHING}`,
    );
  });
});

// ---------- the start ----------

const ACCESS = {
  membersRemoved: ['u1'],
  membersNotRestored: ['gone'],
  rolesLowered: [],
  rolesKeptLive: [],
  tenantRolesChanged: ['u2'],
};

const typeSubdomain = (value: string) =>
  type(field(dialog(), tx('restoreRun.start.subdomain', { subdomain: 'globex' })), value);
const startButton = () => button(dialog(), tx('restoreRun.start.confirm'));
const askStart = () => click(button(document.body, tx('restoreRun.start.open')));
const tick = (label: string) => click(field(dialog(), tx(label)) as HTMLElement);

describe('the start', () => {
  it.each([
    ['a preview of an hour ago', preview(), OWNER, 1],
    ['a preview of 25 hours ago', preview({ finishedAt: ago(25 * HOUR) }), OWNER, 0],
    ['an open preview', preview({ state: 'counting', finishedAt: null }), OWNER, 0],
    ['a failed preview', preview({ state: 'failed', errorCode: 'internal' }), OWNER, 0],
    ['a cancelled preview', preview({ state: 'cancelled' }), OWNER, 0],
    ['a finished restore', run({ state: 'done', finishedAt: ago(HOUR) }), OWNER, 0],
    ['a preview, to a reader', preview(), ['tenants.read'], 0],
    ['a preview without the deleted things', preview({ report: { deleted: undefined } }), OWNER, 0],
  ])('is offered from %s', async (_, of, permissions, times) => {
    await open(answersOf(of), OF_RUN, permissions);
    expect(offered('restoreRun.start.open')).toBe(times);
    expect(text().includes(tx('restoreRun.start.expired'))).toBe(_.includes('25 hours'));
    expect(text().includes(tx('restoreRun.start.notCounted'))).toBe(_.includes('deleted things'));
    expect(document.querySelector('[data-slot="start-who"]') !== null).toBe(permissions !== OWNER);
  });

  it('names the customer and the moment, waits for the subdomain, and sends one call', async () => {
    const { staff, router } = await open(
      answersOf((input: { runId: string }) =>
        input.runId === 'run-1' ? preview() : run({ id: 'run-2', state: 'requested' }),
      ),
    );
    staff.answers['tenantRestore.start'] = { runId: 'run-2' };
    await askStart();
    expect(dialog().textContent).toContain(NAME);
    // The browser of the tests runs in UTC: the moment is said once.
    expect(dialog().textContent).toContain('goes back to 2026-12-20 10:00 UTC.');
    expect(dialog().textContent?.match(/2026-12-20 10:00/g)).toHaveLength(1);
    // Neither box is ticked beforehand.
    for (const box of dialog().querySelectorAll('[role="checkbox"]')) {
      expect(box.getAttribute('aria-checked')).toBe('false');
    }
    expect(startButton().disabled).toBe(true);
    await typeSubdomain('globe');
    expect(startButton().disabled).toBe(true);
    await click(startButton());
    expect(staff.count('tenantRestore.start')).toBe(0);
    // As the server compares it.
    await typeSubdomain(' Globex ');
    expect(startButton().disabled).toBe(false);
    expect(staff.count('tenantRestore.start')).toBe(0);
    const answer = startButton();
    await act(async () => {
      answer.click();
      answer.click();
    });
    await until(() => expect(status()).toBe(tx('restore.run.state.requested')));
    // What the server does by itself when both boxes are left out.
    expect(staff.inputs('tenantRestore.start')).toEqual([
      {
        previewRunId: 'run-1',
        confirmSubdomain: 'Globex',
        restoreRemovedAccess: false,
        confirmAccessChanges: false,
      },
    ]);
    expect(router.state.location.search).toEqual({ tab: 'restore', run: 'run-2' });
    expect(one('[data-slot="restore-said"]')).toBe(tx('restoreRun.start.said', { name: NAME }));
    await until(() => expect(dialogs()).toBe(0));
    await until(() => expect(focused()?.getAttribute('data-slot')).toBe('restore-run'));
  });

  it('sends the boxes that were ticked, and forgets them when the question closes', async () => {
    const { staff } = await open(answersOf(preview(REVIEW)));
    staff.answers['tenantRestore.start'] = () => new Promise(() => {});
    await askStart();
    await typeSubdomain('globex');
    await tick('restoreRun.start.removed');
    await tick('restoreRun.start.review');
    await click(button(dialog(), tx('restoreRun.start.keep')));
    await until(() => expect(dialogs()).toBe(0));
    expect(focused()).toBe(button(document.body, tx('restoreRun.start.open')));
    await askStart();
    expect(startButton().disabled).toBe(true);
    expect(dialog().querySelector('[aria-checked="true"]')).toBeNull();
    await typeSubdomain('globex');
    await tick('restoreRun.start.removed');
    await tick('restoreRun.start.review');
    await click(startButton());
    expect(staff.inputs('tenantRestore.start')).toEqual([
      {
        previewRunId: 'run-1',
        confirmSubdomain: 'globex',
        restoreRemovedAccess: true,
        confirmAccessChanges: true,
      },
    ]);
  });

  const review = () => field(dialog(), tx('restoreRun.start.review'));

  it('says access_review_required at the box and shows the people', async () => {
    const { staff } = await open(answersOf(preview({ report: { access: ACCESS } })));
    staff.answers['tenantRestore.start'] = invalid(
      'confirmAccessChanges',
      'access_review_required',
    );
    await askStart();
    await typeSubdomain('globex');
    await click(startButton());
    await until(() =>
      expect(refusalAt(review())).toBe(tx('restoreRun.issue.access_review_required')),
    );
    expect(review().getAttribute('aria-invalid')).toBe('true');
    const people = () => dialog().querySelector('[data-slot="start-people"]')?.textContent;
    expect(people()).toContain(`${tx('restore.report.access.membersRemoved')}`);
    expect(people()).toContain('Ann Member');
    expect(people()).toContain('Bo Member');
    expect(people()).toContain(tx('restore.report.membersNotRestored', { count: 1 }));
    // With the first box the people who are gone may come back.
    await tick('restoreRun.start.removed');
    expect(people()).toContain(tx('restore.report.membersMayReturn', { count: 1 }));
    expect(people()).not.toContain(tx('restore.report.membersNotRestored', { count: 1 }));
    // Something was changed: the refusal is gone, and the next answer is asked for anew.
    expect(refusalAt(review())).toBeUndefined();
    await tick('restoreRun.start.review');
    await click(startButton());
    expect(staff.count('tenantRestore.start')).toBe(2);
  });

  it('promises no access to people who are gone: the preview does not say who has an account', async () => {
    const gone = ['gone', 'erased'];
    await open(answersOf(preview({ report: { access: { membersNotRestored: gone } } })));
    await askStart();
    const part = (key: string) =>
      dialog().querySelector(`[data-slot="start-people"] [data-access="${key}"]`);
    const former = `${tx('restore.report.formerMember')}`.repeat(2);
    const said = (key: string) =>
      `${tx(`restore.report.access.${key}`)}${tx(`restore.report.${key}`, { count: 2 })}${former}`;

    // Nobody of them is a member today, so nobody has a name here.
    expect(part('membersNotRestored')?.textContent).toBe(said('membersNotRestored'));
    expect(part('membersMayReturn')).toBeNull();
    await tick('restoreRun.start.removed');
    expect(part('membersMayReturn')?.textContent).toBe(said('membersMayReturn'));
    expect(part('membersMayReturn')?.textContent).toBe(
      `Members then, not nowWhoever still has an account and was not erased gets their access back. An erased person or a deleted account never comes back.${former}`,
    );
    expect(part('membersNotRestored')).toBeNull();
    expect(part('membersRestored')).toBeNull();
    // The help at the box stays.
    expect(dialog().textContent).toContain(tx('restoreRun.start.removedHelp'));
    await tick('restoreRun.start.removed');
    expect(part('membersNotRestored')?.textContent).toBe(said('membersNotRestored'));
  });

  it('says of one person who is gone that an erased one does not come back', async () => {
    // An erased person may still have an account: the account alone promises nothing.
    await open(answersOf(preview({ report: { access: { membersNotRestored: ['erased'] } } })));
    await askStart();
    await tick('restoreRun.start.removed');
    expect(dialog().querySelector('[data-access="membersMayReturn"] p')?.textContent).toBe(
      'If this person still has an account and was not erased, they get their access back. An erased person or a deleted account never comes back.',
    );
  });

  it('says of a finished restore exactly who got their access back', async () => {
    const access = { membersRestored: ['back'], membersNotRestored: ['erased'] };
    await open(answersOf(run({ state: 'done', finishedAt: ago(HOUR), report: { access } })));
    const part = (key: string) => one(`[data-slot="restore-report"] [data-access="${key}"]`);
    const former = tx('restore.report.formerMember');
    expect(part('membersRestored')).toBe(
      `Get access back${tx('restore.report.membersRestored', { count: 1 })}${former}`,
    );
    expect(part('membersNotRestored')).toBe(
      `Stay removed${tx('restore.report.membersNotRestored', { count: 1 })}${former}`,
    );
    expect(part('membersMayReturn')).toBeNull();
  });

  it.each([
    ['preview_required', 'previewRunId'],
    ['preview_expired', 'previewRunId'],
    ['at_too_old', 'at'],
    ['source_unavailable', 'at'],
  ])('says %s at the preview', async (code, path) => {
    const { staff } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = invalid(path, code);
    await askStart();
    await typeSubdomain('globex');
    await click(startButton());
    await until(() =>
      expect(one('[role="dialog"] [data-slot="start-preview"]')).toBe(
        tx(`restoreRun.issue.${code}`),
      ),
    );
  });

  it('says subdomain_mismatch at its field and reads the customer again', async () => {
    const { staff } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = invalid('confirmSubdomain', 'subdomain_mismatch');
    await askStart();
    await typeSubdomain('globex');
    staff.answers['tenants.get'] = { ...TENANT, subdomain: 'globex-new' };
    await click(startButton());
    await until(() =>
      field(dialog(), tx('restoreRun.start.subdomain', { subdomain: 'globex-new' })),
    );
    const typed = field(dialog(), tx('restoreRun.start.subdomain', { subdomain: 'globex-new' }));
    expect(refusalAt(typed)).toBe(tx('restoreRun.issue.subdomain_mismatch'));
    expect(startButton().disabled).toBe(true);
  });

  it('links the run that is not finished', async () => {
    const { staff } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = refusal('CONFLICT', { reason: 'run_open' });
    await askStart();
    await typeSubdomain('globex');
    staff.answers['tenantRestore.list'] = list(run({ id: 'run-7' }));
    await click(startButton());
    await until(() =>
      expect(one('[data-slot="start-open-run"]')).toContain(tx('restoreRun.issue.run_open')),
    );
    expect(document.querySelector('[data-slot="start-open-run"] a')?.getAttribute('href')).toBe(
      `${ADDRESS}&run=run-7`,
    );
  });

  it('after a lost answer says that it is not known, and reads the past runs again', async () => {
    const { staff } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = new Error('connection lost');
    await askStart();
    await typeSubdomain('globex');
    const reads = staff.count('tenantRestore.list');
    await click(startButton());
    await until(() => expect(dialog().textContent).toContain(tx('restoreRun.issue.unknown')));
    expect(staff.count('tenantRestore.list')).toBeGreaterThan(reads);
  });

  it('leaves who went to another tab in the meantime where they are', async () => {
    const answer = gate();
    const { staff, router } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = after(answer, { runId: 'run-2' });
    await askStart();
    await typeSubdomain('globex');
    await click(startButton());
    await act(async () => {
      await router.navigate({
        to: '/tenants/$tenantId',
        params: { tenantId: T1 },
        search: { tab: 'members' },
      });
    });
    await answer.open();
    expect(staff.count('tenantRestore.start')).toBe(1);
    expect(router.state.location.search).toEqual({ tab: 'members' });
  });

  it('turns the tab to "switched off" when restoring was switched off since', async () => {
    const { staff } = await open(answersOf(preview()));
    staff.answers['tenantRestore.start'] = featureOff();
    await askStart();
    await typeSubdomain('globex');
    staff.answers['overrides.get'] = overrides(false);
    await click(startButton());
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    await until(() => expect(dialogs()).toBe(0));
    expect(one('[data-slot="restore-said"]')).toBe(tx('restore.issue.feature_off'));
    expect(offered('restoreRun.start.open')).toBe(0);
    expect(focused()).not.toBe(document.body);
  });
});

// ---------- progress ----------

describe('the progress', () => {
  it('is the same after a reload, and shows no share of the work', async () => {
    const of = run({ state: 'staging', report: spent('requested', 'snapshot', 'checking') });
    for (let visit = 0; visit < 2; visit++) {
      await open(answersOf(of));
      expect(stateOf('staging')).toBe('current');
      expect(stateOf('counting')).toBe('done');
      expect(stateOf('swapping')).toBe('waiting');
      expect(status()).toBe(tx('restore.run.state.staging'));
      expect(document.querySelector('progress, [role="progressbar"]')).toBeNull();
      expect(one(PROGRESS)).not.toMatch(/%/);
      await page?.unmount();
      page = null;
    }
  });

  it('is read every 3 s, not in a hidden window, until the run ends', async () => {
    slowly();
    const { staff } = await open(answersOf(run()));
    expect(staff.count('tenantRestore.get')).toBe(1);
    await later(3_000);
    expect(staff.count('tenantRestore.get')).toBe(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));
    await later(12_000);
    expect(staff.count('tenantRestore.get')).toBe(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));
    staff.answers['tenantRestore.get'] = run({ state: 'done' });
    await later(3_000);
    await until(() => expect(status()).toBe(tx('restoreRun.status.done')));
    const reads = staff.count('tenantRestore.get');
    await later(12_000);
    expect(staff.count('tenantRestore.get')).toBe(reads);
  });

  it.each(['done', 'failed', 'cancelled', 'needs_command'] as const)(
    'is read once when the run is %s',
    async (state) => {
      slowly();
      const { staff } = await open(answersOf(run({ state })));
      await later(12_000);
      expect(staff.count('tenantRestore.get')).toBe(1);
    },
  );

  it('keeps the last answer when a read fails, says so, and goes on reading', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    staff.answers['tenantRestore.get'] = new Error('down');
    await later(3_000);
    await until(() => expect(one(`${PROGRESS} [data-slot="stale"]`)).toBe(tx('phases.stale')));
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    expect(stateOf('staging')).toBe('current');
    expect(offered('restoreRun.cancel.open')).toBe(1);
    expect(document.querySelector('[data-slot="run-off"]')).toBeNull();
    staff.answers['tenantRestore.get'] = run({ state: 'swapping' });
    await later(3_000);
    await until(() => expect(stateOf('swapping')).toBe('current'));
    expect(one(`${PROGRESS} [data-slot="stale"]`)).toBe('');
  });

  it('names the command that the operator runs, and can be read again', async () => {
    const { staff } = await open(
      answersOf(run({ state: 'needs_command', report: spent('staging', 'swapping') })),
    );
    expect(status()).toBe(tx('restoreRun.status.needs_command'));
    expect(one('[data-slot="run-command"] code')).toBe(
      'pnpm tenant:restore resume --run run-1 --staff <email>',
    );
    expect(offered('restoreRun.cancel.open')).toBe(0);
    staff.answers['tenantRestore.get'] = run({ state: 'done' });
    await click(button(document.body, tx('restoreRun.readAgain')));
    await until(() => expect(status()).toBe(tx('restoreRun.status.done')));
    // The button is gone: the focus stayed at its place.
    expect(offered('restoreRun.readAgain')).toBe(0);
    expect(inRun()).toBe(true);
  });

  it('says why a run failed, and what else the check found', async () => {
    await open(
      answersOf(
        run({
          state: 'failed',
          errorCode: 'changed_since:invoices',
          report: {
            ...spent('requested', 'snapshot', 'checking'),
            refusals: ['changed_since:invoices', 'records_copying'],
          },
        }),
      ),
    );
    expect(status()).toBe(
      `This table was changed after that moment and is never turned back. (invoices) ${tx(
        'restoreRun.why.nothingChanged',
      )}`,
    );
    const others = [...document.querySelectorAll('[data-slot="run-refusals"] li')];
    expect(others.map((li) => li.textContent)).toEqual([tx('restoreRun.why.records_copying')]);
    expect(stateOf('checking')).toBe('stopped');
    expect(one('[data-phase="counting"]')).toContain(tx('restoreRun.notReached'));
  });
});

// ---------- restoring switched off meanwhile ----------

describe('restoring switched off while the run is watched', () => {
  /** The last answer stands with its time and the sentence; nothing is read or offered. */
  function saysLastAnswer() {
    const said = one('[data-slot="run-off"]') ?? '';
    const time = /(\d\d:\d\d:\d\d) UTC/.exec(said)?.[1] ?? '';
    expect(said).toBe(tx('restoreRun.off.open', { time }));
    expect(one(`${PROGRESS} [data-slot="read-at"]`)).toBe(tx('phases.readAt', { time }));
    expect(one(`${PROGRESS} [data-slot="stale"]`)).toBe(tx('phases.stale'));
    expect(stateOf('staging')).toBe('current');
    expect(offered('restoreRun.cancel.open')).toBe(0);
    expect(text()).toContain(tx('restore.off.text'));
    expect(text().toLowerCase()).not.toContain('no restores');
    expect(document.querySelector('[data-slot="past-runs"]')).toBeNull();
    const off = document.querySelector('[data-slot="restore-off"]') as Element;
    const shown = document.querySelector('[data-slot="restore-run"]') as Element;
    expect(off.compareDocumentPosition(shown) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }

  it('a read that is refused so leaves the last phase, and all reading stops', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    const cancel = button(document.body, tx('restoreRun.cancel.open'));
    await act(async () => cancel.focus());
    staff.answers['tenantRestore.get'] = featureOff();
    staff.answers['tenantRestore.list'] = featureOff();
    staff.answers['overrides.get'] = overrides(false);
    await later(3_000);
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    saysLastAnswer();
    expect(inRun()).toBe(true);
    const reads = staff.count('tenantRestore.get');
    const lists = staff.count('tenantRestore.list');
    await later(12_000);
    expect(staff.count('tenantRestore.get')).toBe(reads);
    expect(staff.count('tenantRestore.list')).toBe(lists);

    // After a reload the tab shows what it always shows while restoring is switched off.
    await page?.unmount();
    page = null;
    const again = await open({ ...staff.answers });
    expect(text()).toContain(tx('restore.off.text'));
    expect(document.querySelector('[data-slot="restore-run"]')).toBeNull();
    expect(again.staff.count('tenantRestore.get')).toBe(0);
  });

  it('a cancel that is refused so does the same', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    staff.answers['tenantRestore.cancel'] = featureOff();
    await click(button(document.body, tx('restoreRun.cancel.open')));
    staff.answers['overrides.get'] = overrides(false);
    const reads = staff.count('tenantRestore.get');
    await click(button(dialog(), tx('restoreRun.cancel.confirm')));
    await until(() => expect(text()).toContain(tx('restore.off.text')));
    await until(() => expect(dialogs()).toBe(0));
    saysLastAnswer();
    expect(focused()).not.toBe(document.body);
    await later(12_000);
    expect(staff.count('tenantRestore.get')).toBe(reads);
  });

  it('a refused cancel stops the reading also while the customer cannot be read', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    staff.answers['tenantRestore.cancel'] = featureOff();
    staff.answers['overrides.get'] = new Error('down');
    await click(button(document.body, tx('restoreRun.cancel.open')));
    const reads = staff.count('tenantRestore.get');
    await click(button(dialog(), tx('restoreRun.cancel.confirm')));
    await until(() => expect(document.querySelector('[data-slot="run-off"]')).not.toBeNull());
    await later(12_000);
    expect(staff.count('tenantRestore.get')).toBe(reads);
    expect(offered('restoreRun.cancel.open')).toBe(0);
    staff.answers['tenantRestore.get'] = run({ state: 'swapping' });
    await click(button(document.body, tx('restoreRun.readAgain')));
    await until(() => expect(stateOf('swapping')).toBe('current'));
    expect(document.querySelector('[data-slot="run-off"]')).toBeNull();
  });

  it('goes on once restoring is allowed again', async () => {
    slowly();
    let enabled = true;
    const { staff } = await open({
      ...answersOf(run({ state: 'staging' })),
      'overrides.get': () => overrides(enabled),
      'overrides.setFeature': () => {
        enabled = true;
        return {};
      },
      'tenantRestore.cancel': () => {
        enabled = false;
        return featureOff();
      },
    });
    await click(button(document.body, tx('restoreRun.cancel.open')));
    await click(button(dialog(), tx('restoreRun.cancel.confirm')));
    await until(() => expect(document.querySelector('[data-slot="run-off"]')).not.toBeNull());
    await until(() => button(document.body, tx('restore.switch.allow')));
    staff.answers['tenantRestore.get'] = run({ state: 'auth' });
    await click(button(document.body, tx('restore.switch.allow')));
    await click(button(dialog(), tx('restore.switch.allow')));
    await until(() => expect(stateOf('auth')).toBe('current'));
    expect(document.querySelector('[data-slot="run-off"]')).toBeNull();
    const reads = staff.count('tenantRestore.get');
    await later(3_000);
    expect(staff.count('tenantRestore.get')).toBe(reads + 1);
  });

  it('does not ask an open question again by itself once it can be read', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    await click(button(document.body, tx('restoreRun.cancel.open')));
    staff.answers['tenantRestore.get'] = featureOff();
    await later(3_000);
    await until(() => expect(document.querySelector('[data-slot="run-off"]')).not.toBeNull());
    await until(() => expect(dialogs()).toBe(0));
    staff.answers['tenantRestore.get'] = run({ state: 'staging' });
    await click(button(document.body, tx('restoreRun.readAgain')));
    await until(() => expect(offered('restoreRun.cancel.open')).toBe(1));
    expect(dialogs()).toBe(0);
  });

  it('can be read again when the customer is allowed after all', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    staff.answers['tenantRestore.get'] = featureOff();
    await later(3_000);
    await until(() => expect(document.querySelector('[data-slot="run-off"]')).not.toBeNull());
    staff.answers['tenantRestore.get'] = run({ state: 'swapping' });
    await click(button(document.body, tx('restoreRun.readAgain')));
    await until(() => expect(stateOf('swapping')).toBe('current'));
    expect(document.querySelector('[data-slot="run-off"]')).toBeNull();
    expect(offered('restoreRun.readAgain')).toBe(0);
  });
});

// ---------- cancel ----------

describe('the cancel', () => {
  const askCancel = () => click(button(document.body, tx('restoreRun.cancel.open')));
  const cancelButton = () => button(dialog(), tx('restoreRun.cancel.confirm'));

  it.each([
    ['requested', 1],
    ['snapshot', 1],
    ['checking', 1],
    ['counting', 1],
    ['staging', 1],
    ['swapping', 0],
    ['auth', 0],
    ['finishing', 0],
    ['needs_command', 0],
    ['done', 0],
    ['failed', 0],
    ['cancelled', 0],
  ] as const)('of a run that is %s is offered %i time(s)', async (state, times) => {
    await open(answersOf(run({ state })));
    expect(offered('restoreRun.cancel.open')).toBe(times);
  });

  it('is not offered to a reader', async () => {
    await open(answersOf(run()), OF_RUN, ['tenants.read']);
    expect(offered('restoreRun.cancel.open')).toBe(0);
    expect(stateOf('counting')).toBe('current');
  });

  it('asks with the name, sends one call and shows the answer of the server', async () => {
    const read = gate();
    const { staff } = await open(answersOf(run()));
    staff.answers['tenantRestore.cancel'] = { state: 'cancelled' };
    await askCancel();
    expect(dialog().textContent).toContain(NAME);
    expect(staff.count('tenantRestore.cancel')).toBe(0);
    // The read after it is still on its way: the answer of the cancel itself is what stands.
    staff.answers['tenantRestore.get'] = after(
      read,
      run({ state: 'cancelled', report: spent('requested', 'snapshot'), errorCode: 'cancelled' }),
    );
    const answer = cancelButton();
    await act(async () => {
      answer.click();
      answer.click();
    });
    await until(() => expect(status()).toBe(tx('restoreRun.status.cancelled')));
    expect(staff.inputs('tenantRestore.cancel')).toEqual([{ runId: 'run-1' }]);
    await until(() => expect(dialogs()).toBe(0));
    // The button is gone with the state: the focus has a place all the same.
    expect(focused()).not.toBe(document.body);
    await read.open();
    await until(() => expect(stateOf('snapshot')).toBe('stopped'));
    expect(text()).not.toContain(tx('restore.run.code', { code: 'cancelled' }));
  });

  it('is not overwritten by a read that began before it', async () => {
    slowly();
    const older = gate();
    const newer = gate();
    const { staff } = await open(answersOf(run()));
    await askCancel();
    staff.answers['tenantRestore.get'] = after(older, run());
    await later(3_000);
    staff.answers['tenantRestore.get'] = after(newer, run({ state: 'cancelled' }));
    staff.answers['tenantRestore.cancel'] = { state: 'cancelled' };
    await click(cancelButton());
    await until(() => expect(status()).toBe(tx('restoreRun.status.cancelled')));
    await older.open();
    expect(status()).toBe(tx('restoreRun.status.cancelled'));
    await newer.open();
    expect(status()).toBe(tx('restoreRun.status.cancelled'));
  });

  it('shows another state when the server answers one', async () => {
    const { staff } = await open(answersOf(run()));
    staff.answers['tenantRestore.cancel'] = { state: 'staging' };
    staff.answers['tenantRestore.get'] = run({ state: 'staging' });
    await askCancel();
    await click(cancelButton());
    await until(() => expect(stateOf('staging')).toBe('current'));
    expect(text()).not.toContain(tx('restoreRun.status.cancelled'));
  });

  it.each([
    ['exchanging', run({ state: 'swapping' }), 'It is too late: the data is being exchanged.'],
    ['tooLate', run({ state: 'failed', errorCode: 'internal' }), undefined],
    ['tooLate', preview(), undefined],
  ] as const)('that comes too late says so (%s) and reads the state', async (key, now, words) => {
    const { staff } = await open(answersOf(run({ dryRun: now.dryRun })));
    staff.answers['tenantRestore.cancel'] = invalid('runId', 'not_cancellable');
    await askCancel();
    staff.answers['tenantRestore.get'] = now;
    await click(cancelButton());
    await until(() =>
      expect(one('[data-slot="cancel-refused"]')).toBe(words ?? tx(`restoreRun.cancel.${key}`)),
    );
    expect(one('[data-slot="run-state"]')).toBe(tx(`restore.run.state.${now.state}`));
    await until(() => expect(dialogs()).toBe(0));
    expect(offered('restoreRun.cancel.open')).toBe(0);
    expect(focused()).not.toBe(document.body);
  });

  it('no longer says that the data is being exchanged once it is', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    staff.answers['tenantRestore.cancel'] = invalid('runId', 'not_cancellable');
    await askCancel();
    staff.answers['tenantRestore.get'] = run({ state: 'swapping' });
    await click(cancelButton());
    const refused = () => one('[data-slot="cancel-refused"]');
    await until(() => expect(refused()).toBe(tx('restoreRun.cancel.exchanging')));
    staff.answers['tenantRestore.get'] = run({ state: 'done' });
    await later(3_000);
    await until(() => expect(status()).toBe(tx('restoreRun.status.done')));
    expect(refused()).toBe(tx('restoreRun.cancel.tooLate'));
  });

  it('without an answer keeps the question, unless the run has ended', async () => {
    const { staff } = await open(answersOf(run()));
    staff.answers['tenantRestore.cancel'] = new Error('connection lost');
    await askCancel();
    await click(cancelButton());
    await until(() => expect(dialog().textContent).toContain(tx('restoreRun.issue.unknown')));
    staff.answers['tenantRestore.get'] = run({ state: 'cancelled' });
    await click(cancelButton());
    await until(() => expect(status()).toBe(tx('restoreRun.status.cancelled')));
    await until(() => expect(dialogs()).toBe(0));
    expect(staff.count('tenantRestore.cancel')).toBe(2);
  });

  it('leaves the focus on the run when the button goes away by itself', async () => {
    slowly();
    const { staff } = await open(answersOf(run({ state: 'staging' })));
    await act(async () => button(document.body, tx('restoreRun.cancel.open')).focus());
    staff.answers['tenantRestore.get'] = run({ state: 'swapping' });
    await later(3_000);
    await until(() => expect(offered('restoreRun.cancel.open')).toBe(0));
    expect(inRun()).toBe(true);
  });
});

// ---------- past runs and the undo point ----------

describe('the past runs', () => {
  const pages = (staff: ReturnType<typeof staffApi>) =>
    staff.inputs('tenantRestore.list').filter((input) => (input as { limit: number }).limit > 1);
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-past]')];

  it('stand with moment, kind and state, without a name, and load more', async () => {
    const first = list(run({ id: 'run-9', state: 'done' }), preview({ id: 'run-8' }));
    const second = list(run({ id: 'run-7', state: 'failed' }));
    const { staff } = await open(
      {
        ...answersOf(run()),
        'tenantRestore.list': (input: { cursor?: string }) =>
          input.cursor === 'next' ? second : { ...first, nextCursor: 'next' },
      },
      ADDRESS,
    );
    await until(() => expect(rows()).toHaveLength(2));
    expect(rows()[0]?.textContent).toContain(
      tx('restoreRun.past.real', { local: '2026-12-20 10:00' }),
    );
    expect(rows()[1]?.textContent).toContain(
      tx('restoreRun.past.preview', { local: '2026-12-20 10:00' }),
    );
    expect(rows()[0]?.textContent).toContain(tx('restore.run.state.done'));
    for (const row of rows()) {
      expect(row.textContent).not.toMatch(/Ada Staff|staff-1|a colleague|\byou\b/i);
    }
    await click(button(document.body, tx('restoreRun.past.more')));
    await until(() => expect(rows()).toHaveLength(3));
    expect(pages(staff)).toEqual([
      { tenantId: T1, limit: 20 },
      { tenantId: T1, limit: 20, cursor: 'next' },
    ]);
    expect(offered('restoreRun.past.more')).toBe(0);
    // The button is gone: the focus goes on at the first new entry.
    expect(rows()[2]?.contains(focused())).toBe(true);
  });

  it('says that there are none, that they cannot be read, and that the answer is old', async () => {
    const { staff, client } = await open(answersOf(run()), ADDRESS);
    await until(() => expect(text()).toContain(tx('restoreRun.past.none')));
    staff.answers['tenantRestore.list'] = new Error('down');
    await act(async () => client.invalidateQueries({ queryKey: ['restore', 'past'] }));
    await until(() => expect(one('[data-slot="past-old"]')).toContain(tx('restoreRun.past.old')));
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    await page?.unmount();
    page = null;
    await open({ ...staff.answers }, ADDRESS);
    await until(() =>
      expect(one('[data-slot="past-runs"]')).toContain(tx('restoreRun.past.failed')),
    );
    expect(text()).not.toContain(tx('restoreRun.past.none'));
  });

  it('opens one, which takes the focus and is marked', async () => {
    const { router } = await open(
      { ...answersOf(run({ state: 'done' })), 'tenantRestore.list': list(run({ state: 'done' })) },
      ADDRESS,
    );
    await until(() => expect(rows()).toHaveLength(1));
    const link = () => rows()[0]?.querySelector('a') as HTMLAnchorElement;
    expect(link().getAttribute('href')).toBe(OF_RUN);
    await click(link());
    await until(() => expect(status()).toBe(tx('restoreRun.status.done')));
    expect(router.state.location.search).toEqual({ tab: 'restore', run: 'run-1' });
    expect(focused()?.getAttribute('data-slot')).toBe('restore-run');
    expect(rows()[0]?.getAttribute('aria-current')).toBe('true');
    await click(link());
    expect(focused()?.getAttribute('data-slot')).toBe('restore-run');
  });

  it('are read again when the watched run moves on', async () => {
    slowly();
    const { staff } = await open(answersOf(run()));
    expect(pages(staff)).toHaveLength(1);
    await later(3_000);
    expect(pages(staff)).toHaveLength(1);
    staff.answers['tenantRestore.get'] = run({ state: 'staging' });
    await later(3_000);
    await until(() => expect(pages(staff)).toHaveLength(2));
  });

  it.each([
    ['you', 'staff-1', OWNER, 'you'],
    ['a name', 'staff-2', [...OWNER, 'staff.manage'], 'Grace Staff'],
    ['a colleague', 'staff-2', OWNER, 'a colleague'],
  ])('the opened run says who asked: %s', async (_, requestedBy, permissions, who) => {
    await open(
      answersOf(run({ requestedBy }), {
        'staffUsers.list': { users: [{ staffId: 'staff-2', name: 'Grace Staff' }] },
      }),
      OF_RUN,
      permissions,
    );
    await until(() =>
      expect(one('[data-slot="run-asked"]')).toMatch(new RegExp(`by ${who},`, 'i')),
    );
  });
});

describe('the undo point', () => {
  const UNDO = '2026-12-23T10:04:36.000Z';
  const finished = (more: Partial<RestoreRunDetail> = {}) =>
    run({ state: 'done', report: { undoAt: UNDO }, ...more });
  const at = (kind: 'date' | 'time') =>
    (document.getElementById(`restore-at-${kind}`) as HTMLInputElement).value;

  it('fills the form to the second and sends nothing; then a preview is asked as always', async () => {
    const { staff } = await open(answersOf(finished()));
    expect(one('[data-slot="restore-undo"]')).toContain('2026-12-23 10:04:36 UTC');
    await click(button(document.body, tx('restoreRun.undo.fill')));
    expect([at('date'), at('time')]).toEqual(['2026-12-23', '10:04:36']);
    expect(focused()?.id).toBe('restore-at-date');
    expect(dialogs()).toBe(0);
    expect(staff.count('tenantRestore.preview')).toBe(0);
    expect(staff.count('tenantRestore.start')).toBe(0);
    expect(one('[data-slot="restore-said"]')).toBe(tx('restoreRun.undo.filled'));

    staff.answers['tenantRestore.preview'] = { runId: 'run-1' };
    await type(field(document.body, tx('restore.form.reason')), 'Undo it');
    await click(button(document.body, tx('restore.form.show')));
    expect(dialog().textContent).toContain(NAME);
    expect(dialog().textContent).toContain('2026-12-23 10:04:36 UTC');
    await click(button(dialog(), tx('restore.form.show')));
    // Not a second earlier or later: changes of that minute would be lost, or the swap kept.
    expect(staff.inputs('tenantRestore.preview')).toEqual([
      { tenantId: T1, at: UNDO, reason: 'Undo it' },
    ]);
  });

  it('takes away what was refused about the moment before', async () => {
    const { staff } = await open(answersOf(finished()));
    staff.answers['tenantRestore.preview'] = invalid('at', 'at_too_old');
    await type(document.getElementById('restore-at-date') as HTMLInputElement, '2020-01-01');
    await type(document.getElementById('restore-at-time') as HTMLInputElement, '10:00');
    await type(field(document.body, tx('restore.form.reason')), 'Undo it');
    await click(button(document.body, tx('restore.form.show')));
    await click(button(dialog(), tx('restore.form.show')));
    await until(() => expect(one('#restore-at-error')).toBe(tx('restore.issue.at_too_old')));
    await until(() => expect(dialogs()).toBe(0));
    await click(button(document.body, tx('restoreRun.undo.fill')));
    expect(at('time')).toBe('10:04:36');
    await until(() => expect(one('#restore-at-error')).toBeNull());
  });

  it('keeps a filled moment of the second doubled hour, and what is typed counts after it', async () => {
    zone = 'Europe/Berlin';
    // 02:30:10 for the second time that night; the fields alone would mean the first.
    const second = '2026-10-25T01:30:10.000Z';
    await open(answersOf(finished({ report: { undoAt: second } })));
    await click(button(document.body, tx('restoreRun.undo.fill')));
    expect(at('time')).toBe('02:30:10');
    expect(one('#restore-at-zone')).toContain('2026-10-25 01:30:10 UTC');
    await type(document.getElementById('restore-at-date') as HTMLInputElement, '2026-10-26');
    expect(one('#restore-at-zone')).toContain('2026-10-26 01:30:10 UTC');
  });

  it.each([
    ['a preview', preview({ report: { undoAt: UNDO } })],
    ['a run without the point', finished({ report: {} })],
    ['a run that is not finished', finished({ state: 'auth' })],
  ])('is not there for %s', async (_, of) => {
    await open(answersOf(of));
    expect(document.querySelector('[data-slot="restore-undo"]')).toBeNull();
  });

  it('is shown without the button to a reader', async () => {
    await open(answersOf(finished()), OF_RUN, ['tenants.read']);
    expect(one('[data-slot="restore-undo"]')).toContain('10:04:36');
    expect(offered('restoreRun.undo.fill')).toBe(0);
  });

  it('knows seconds in the fields and in both zones', () => {
    expect(typedMoment('2026-12-23', '10:04:36', 'UTC')).toEqual({
      kind: 'ok',
      instant: new Date(UNDO),
    });
    expect(typedMoment('2026-12-23', '10:04:60', 'UTC').kind).toBe('invalid');
    expect(typedMoment('2026-03-29', '02:30:10', 'Europe/Berlin').kind).toBe('skipped');
    expect(bothZones(UNDO, 'Europe/Berlin')).toEqual({
      local: '2026-12-23 11:04:36',
      utc: '2026-12-23 10:04:36',
    });
  });

  it('says a moment once in a zone that is UTC, and twice in another one', () => {
    const say = i18n.getFixedT('en', 'admin');
    for (const zone of ['UTC', 'Etc/UTC', 'Etc/Universal']) {
      expect(bothZones(UNDO, zone)).toEqual({ local: '2026-12-23 10:04:36' });
      expect(momentWords(UNDO, zone, say)).toBe('2026-12-23 10:04:36 UTC');
    }
    expect(momentWords(UNDO, 'Europe/Berlin', say)).toBe(
      '2026-12-23 11:04:36 (Europe/Berlin), 2026-12-23 10:04:36 UTC',
    );
    // Today the same clock as UTC, but its name says more.
    expect(momentWords(UNDO, 'Europe/London', say)).toBe(
      '2026-12-23 10:04:36 (Europe/London), 2026-12-23 10:04:36 UTC',
    );
  });
});

// ---------- the real client ----------

describe('somebody else signed in since, in another tab', () => {
  it('no restore is started as theirs', async () => {
    const { staff } = await open({
      ...answersOf(preview()),
      'tenantRestore.start': { runId: 'run-2' },
    });
    await askStart();
    await typeSubdomain('globex');
    staff.somebodyElse();
    await click(startButton());
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('tenantRestore.start')).toBe(0);
  });

  it('no run is cancelled as theirs', async () => {
    const { staff } = await open({
      ...answersOf(run({ state: 'staging' })),
      'tenantRestore.cancel': { state: 'cancelled' },
    });
    await click(button(document.body, tx('restoreRun.cancel.open')));
    staff.somebodyElse();
    await click(button(dialog(), tx('restoreRun.cancel.confirm')));
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count('tenantRestore.cancel')).toBe(0);
  });
});

describe('on the real client', () => {
  async function overFetch(answers: Answers) {
    fake.real = true;
    const seen = await renderStaffOverFetch(OF_RUN, answers, OWNER);
    page = seen;
    await loaded();
    return seen;
  }

  it('starts a restore', async () => {
    const seen = await overFetch({
      ...answersOf((input: { runId: string }) =>
        input.runId === 'run-1' ? preview(REVIEW) : run({ id: 'run-2', state: 'requested' }),
      ),
      'tenantRestore.start': { runId: 'run-2' },
    });
    await askStart();
    await typeSubdomain('globex');
    await tick('restoreRun.start.review');
    await click(startButton());
    await until(() =>
      expect(one('[data-slot="restore-said"]')).toBe(tx('restoreRun.start.said', { name: NAME })),
    );
    expect(seen.sent('tenantRestore/start')).toEqual([
      {
        method: 'POST',
        path: 'tenantRestore/start',
        input: {
          previewRunId: 'run-1',
          confirmSubdomain: 'globex',
          restoreRemovedAccess: false,
          confirmAccessChanges: true,
        },
      },
    ]);
  });

  it('cancels a run', async () => {
    let state: State = 'counting';
    const seen = await overFetch({
      ...answersOf(() => run({ state })),
      'tenantRestore.cancel': () => {
        state = 'cancelled';
        return { state };
      },
    });
    await click(button(document.body, tx('restoreRun.cancel.open')));
    await click(button(dialog(), tx('restoreRun.cancel.confirm')));
    await until(() => expect(status()).toBe(tx('restoreRun.status.cancelled')));
    expect(seen.sent('tenantRestore/cancel')).toEqual([
      { method: 'POST', path: 'tenantRestore/cancel', input: { runId: 'run-1' } },
    ]);
  });

  it('asks for the preview that undoes a restore', async () => {
    const undoAt = '2026-12-23T10:04:36.000Z';
    const seen = await overFetch({
      ...answersOf(run({ state: 'done', report: { undoAt } })),
      'tenantRestore.preview': { runId: 'run-1' },
    });
    await click(button(document.body, tx('restoreRun.undo.fill')));
    expect(seen.sent('tenantRestore/preview')).toEqual([]);
    await type(field(document.body, tx('restore.form.reason')), 'Undo it');
    await click(button(document.body, tx('restore.form.show')));
    await click(button(dialog(), tx('restore.form.show')));
    await until(() => expect(one('[data-slot="restore-said"]')).toBe(tx('restore.form.asked')));
    expect(seen.sent('tenantRestore/preview')).toEqual([
      {
        method: 'POST',
        path: 'tenantRestore/preview',
        input: { tenantId: T1, at: undoAt, reason: 'Undo it' },
      },
    ]);
  });
});
