// What staff do with one upgrade in waves (track TUI19, QU19.5 and QU19.11): the phases in words, the
// five actions with their questions, and the taking back, each by the page's address against the
// faked staff API; at the end the same actions on the real client (board order 160).
import type { RolloutDetail, RolloutTargetEntry } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { phasesOfRollout } from '../src/routes/waves/control/phases';
import {
  BUSY_WAIT_MS,
  type Customer,
  type TakeBackProgress,
  takeBack,
} from '../src/routes/waves/control/take-back';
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
  i18n,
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
await loadStaff('/upgrades/waves/r1');

afterEach(async () => {
  await endCase();
  page = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  fake.real = false;
  Reflect.deleteProperty(document, 'visibilityState');
});

const OWNER = ['tenants.read', 'templates.read', 'upgrades.run', 'staff.manage'];
const T1 = '11111111-1111-4111-8111-111111111111';
const AT = '2026-12-23T10:00:00.000Z';
const STARTED = '2026-12-23T11:00:00.000Z';
const WAVE_END = '2026-12-23T12:00:00.000Z';
const ENDED = '2026-12-23T13:00:00.000Z';

type Wave = RolloutDetail['waves'][number];
type Reasons = NonNullable<Wave['gate']>['reasons'];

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

const waveOf = (wave: number, more: Partial<Wave> = {}): Wave => ({
  wave,
  size: 10,
  applied: 0,
  failed: 0,
  doneAt: null,
  gate: null,
  ...more,
});

const doneWave = (wave: number, gateOf: Wave['gate'], more: Partial<Wave> = {}) =>
  waveOf(wave, { applied: 10, doneAt: WAVE_END, gate: gateOf, ...more });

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
  counts: { ...NO_COUNTS, planned: 14 },
  waves: [waveOf(1), waveOf(2, { size: 4 })],
  ...more,
});

const running = (more: Partial<RolloutDetail> = {}) =>
  detailOf({ state: 'running', startedAt: STARTED, currentWave: 1, ...more });
const paused = (more: Partial<RolloutDetail> = {}) =>
  running({ state: 'paused', pauseReason: 'staff', ...more });
const ended = (more: Partial<RolloutDetail> = {}) =>
  running({
    state: 'done',
    currentWave: 2,
    finishedAt: ENDED,
    waves: [doneWave(1, { ok: true, reasons: [] }), doneWave(2, { ok: true, reasons: [] })],
    counts: { ...NO_COUNTS, applied: 20 },
    ...more,
  });

const idOf = (n: number) => `t-${String(n).padStart(3, '0')}`;
const targetOf = (n: number, more: Partial<RolloutTargetEntry> = {}): RolloutTargetEntry => ({
  tenantId: idOf(n),
  name: `Customer ${n}`,
  subdomain: `c${n}`,
  wave: 1,
  state: 'planned',
  fromVersion: 2,
  summary: null,
  issues: [],
  errorCode: null,
  errorMessage: null,
  appliedAt: null,
  ...more,
});

type TargetsInput = { state?: string; wave?: number; cursor?: string; limit?: number };

/** `rollouts.targets` as the server answers it: by id, filtered, in pages. */
const targetsOf = (all: () => RolloutTargetEntry[]) => (input: unknown) => {
  const { state, wave, cursor = '', limit = 50 } = input as TargetsInput;
  const fit = all().filter(
    (x) =>
      (state === undefined || x.state === state) &&
      (wave === undefined || x.wave === wave) &&
      x.tenantId > cursor,
  );
  const items = fit.slice(0, limit);
  return { items, nextCursor: fit.length > limit ? (items.at(-1)?.tenantId ?? null) : null };
};

const many = (count: number, more: Partial<RolloutTargetEntry> = {}) =>
  Array.from({ length: count }, (_, i) => targetOf(i + 1, more));

const answersOf = (more: Answers = {}): Answers => ({
  'rollouts.get': detailOf(),
  'rollouts.targets': targetsOf(() => many(14)),
  'templates.list': {
    templates: [{ id: T1, key: 'crm', name: 'CRM', latestVersion: 3, draftOpen: false }],
  },
  ...more,
});

const one = (selector: string) => document.querySelector(selector)?.textContent ?? '';
const NAME = 'CRM, version 3';

async function visit(answers: Answers = {}) {
  const staff = staffApi(answersOf(answers), OWNER);
  page = await renderStaff('/upgrades/waves/r1');
  await until(() => {
    expect(one('[data-slot="wave-state"]')).not.toBe('');
    expect(one('[data-slot="page-title"]')).toBe(NAME);
  });
  await settle();
  return { ...page, staff };
}

const text = () => document.body.textContent ?? '';
const actionNames = () =>
  [...document.querySelectorAll('[data-slot="wave-actions"] button')].map((b) => b.textContent);
const openAsk = async (action: string) => {
  await click(button(document.body, tx(`wavesRun.action.${action}`)));
  await until(() =>
    expect(
      dialog().querySelectorAll('[data-slot="care-names"] li').length > 0 ||
        dialog().querySelector('[data-slot="wave-names-failed"]') !== null,
    ).toBe(true),
  );
};
const confirmButton = (action: string) => button(dialog(), tx(`wavesRun.ask.${action}.confirm`));
const names = () =>
  [...dialog().querySelectorAll('[data-slot="care-names"] li')].map((li) => li.textContent);
const status = () => one('[data-care-part="care-part:phase-progress"] [role="status"]');

/** `ms` of the page's clock go by. */
async function later(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  await settle();
}

// ---------- the phases ----------

const words = {
  t: i18n.getFixedT(null, 'admin') as unknown as Parameters<typeof phasesOfRollout>[1]['t'],
  when: (iso: string) => iso,
  language: 'en',
};
/** Key and state of every phase. */
const drawn = (rollout: RolloutDetail) =>
  phasesOfRollout(rollout, words).phases.map((p) => `${p.key} ${p.state}`);
const phaseOf = (rollout: RolloutDetail, key: string) =>
  phasesOfRollout(rollout, words).phases.find((p) => p.key === key);

describe('phasesOfRollout', () => {
  const cases: [string, RolloutDetail, string[], string, string][] = [
    [
      'planning',
      detailOf({ state: 'planning', plannedAt: null, waves: [] }),
      ['planning current', 'ready waiting', 'done waiting'],
      'running',
      tx('wavesRun.status.planning'),
    ],
    [
      'ready',
      detailOf(),
      ['planning done', 'ready current', 'wave-1 waiting', 'wave-2 waiting', 'done waiting'],
      'waiting',
      tx('wavesRun.status.ready'),
    ],
    [
      'empty',
      detailOf({ state: 'empty', waves: [], finishedAt: AT }),
      ['planning done', 'ready skipped', 'done skipped'],
      'done',
      tx('wavesRun.status.empty'),
    ],
    [
      'running',
      running({ waves: [waveOf(1, { applied: 4, failed: 1 }), waveOf(2)] }),
      ['planning done', 'ready done', 'wave-1 current', 'wave-2 waiting', 'done waiting'],
      'running',
      tx('wavesRun.status.running', { wave: 'Wave 1' }),
    ],
    [
      'paused by staff',
      paused({ pauseReason: 'Call the customer first' }),
      ['planning done', 'ready done', 'wave-1 stopped', 'wave-2 waiting', 'done waiting'],
      'waiting',
      tx('wavesRun.status.pausedWhy', { reason: 'Call the customer first' }),
    ],
    [
      'stopped because its person is no longer staff',
      paused({ pauseReason: 'starter_gone' }),
      ['planning done', 'ready done', 'wave-1 stopped', 'wave-2 waiting', 'done waiting'],
      'waiting',
      tx('wavesRun.status.starterGone'),
    ],
    [
      'done',
      ended(),
      ['planning done', 'ready done', 'wave-1 done', 'wave-2 done', 'done done'],
      'done',
      tx('wavesRun.status.done', { applied: '20', failed: '0' }),
    ],
    [
      'cancelled in a wave',
      running({ state: 'cancelled', finishedAt: ENDED }),
      ['planning done', 'ready done', 'wave-1 stopped', 'wave-2 skipped', 'done skipped'],
      'cancelled',
      tx('wavesRun.status.cancelledAt', { time: ENDED }),
    ],
    [
      'cancelled before the start',
      detailOf({ state: 'cancelled', finishedAt: ENDED }),
      ['planning done', 'ready stopped', 'wave-1 skipped', 'wave-2 skipped', 'done skipped'],
      'cancelled',
      tx('wavesRun.status.cancelledAt', { time: ENDED }),
    ],
    [
      'cancelled while planning',
      detailOf({ state: 'cancelled', plannedAt: null, waves: [], finishedAt: ENDED }),
      ['planning stopped', 'ready skipped', 'done skipped'],
      'cancelled',
      tx('wavesRun.status.cancelledAt', { time: ENDED }),
    ],
    [
      'watching a wave',
      running({ waves: [doneWave(1, null), waveOf(2)] }),
      ['planning done', 'ready done', 'wave-1 done', 'wave-2 waiting', 'done waiting'],
      'running',
      tx('wavesRun.status.watching', { wave: 'Wave 1', time: '2026-12-23T12:30:00.000Z' }),
    ],
  ];
  it.each(cases)('%s', (_, rollout, phases, tone, said) => {
    expect(drawn(rollout)).toEqual(phases);
    expect(phasesOfRollout(rollout, words).status).toEqual({ tone, text: said });
  });

  it('gives a wave the numbers and the time of the server, and until when it is watched', () => {
    const wave = doneWave(1, null, { applied: 9, failed: 1 });
    expect(phaseOf(running({ waves: [wave, waveOf(2)] }), 'wave-1')).toEqual({
      key: 'wave-1',
      label: 'Wave 1',
      state: 'done',
      count: { done: 9, total: 10, failed: 1 },
      at: WAVE_END,
      detail: tx('wavesRun.wave.watched.running', { time: '2026-12-23T12:30:00.000Z' }),
    });
    expect(phaseOf(paused({ waves: [wave, waveOf(2)] }), 'wave-1')?.detail).toBe(
      tx('wavesRun.wave.watched.paused', { time: '2026-12-23T12:30:00.000Z' }),
    );
    expect(
      phaseOf(running({ state: 'cancelled', waves: [wave, waveOf(2)] }), 'wave-1')?.detail,
    ).toBe(tx('wavesRun.wave.notChecked'));
    expect(phaseOf(running({ waves: [waveOf(0, { size: 1 })] }), 'wave-0')?.label).toBe(
      tx('wave.ownWave'),
    );
  });

  it.each(['wave_failures', 'job_failures', 'errors'] as const)(
    'says of a check that stopped the waves what it found: %s',
    (reason) => {
      const rollout = paused({
        pauseReason: reason,
        waves: [doneWave(1, { ok: false, reasons: [reason] }), waveOf(2)],
      });
      const found = tx(`wavesRun.found.${reason}`);
      expect(phaseOf(rollout, 'wave-1')).toMatchObject({
        state: 'stopped',
        detail: tx('wavesRun.wave.checkStopped', { found }),
      });
      expect(phasesOfRollout(rollout, words).status).toEqual({
        tone: 'waiting',
        text: tx('wavesRun.status.stopped', { wave: 'Wave 1', found }),
      });
    },
  );

  const all: Reasons = ['wave_failures', 'job_failures', 'errors'];
  const failed = { ok: false, reasons: all };
  const found =
    'more customers failed than allowed, background jobs of an upgraded customer failed, and an upgraded customer had too many new errors';
  const wentOn = tx('wavesRun.wave.wentOn', { found });

  it('names every reason, and says that the waves went on, once they are past the check', () => {
    expect(
      phaseOf(paused({ pauseReason: 'wave_failures', waves: [doneWave(1, failed)] }), 'wave-1')
        ?.detail,
    ).toBe(tx('wavesRun.wave.checkStopped', { found }));
    for (const rollout of [
      running({ currentWave: 2, waves: [doneWave(1, failed), waveOf(2)] }),
      // The next wave is paused, not this one.
      paused({ currentWave: 2, waves: [doneWave(1, failed), waveOf(2)] }),
      // The last wave has no wave after it: the upgrade stays at it and ends.
      running({ waves: [doneWave(1, failed)] }),
      ended({ currentWave: 1, waves: [doneWave(1, failed)] }),
      // Gone on from the last wave, then paused by staff: the pause is not the check's.
      paused({ pauseReason: 'Lunch', waves: [doneWave(1, failed)] }),
      running({ state: 'cancelled', currentWave: 2, waves: [doneWave(1, failed), waveOf(2)] }),
    ]) {
      expect(phaseOf(rollout, 'wave-1')).toMatchObject({ state: 'done', detail: wentOn });
    }
  });

  it('does not say that anybody went on when the upgrade was cancelled at the failed check', () => {
    const rollout = running({ state: 'cancelled', waves: [doneWave(1, failed), waveOf(2)] });
    expect(phaseOf(rollout, 'wave-1')).toMatchObject({
      state: 'done',
      detail: tx('wavesRun.wave.checkFound', { found }),
    });
  });
});

// ---------- the actions ----------

const ACTIONS = [
  {
    action: 'start',
    from: detailOf(),
    to: { state: 'running', startedAt: STARTED, currentWave: 1 },
    conflict: 'not_ready',
  },
  {
    action: 'pause',
    from: running(),
    to: { state: 'paused', pauseReason: 'Too many calls' },
    conflict: 'not_running',
  },
  {
    action: 'resume',
    from: paused(),
    to: { state: 'running', pauseReason: null },
    conflict: 'not_paused',
  },
  {
    action: 'cancel',
    from: running(),
    to: { state: 'cancelled', finishedAt: ENDED },
    conflict: 'not_open',
  },
] as const;

describe('start, pause, resume and cancel', () => {
  it.each([
    ['planning', ['cancel']],
    ['ready', ['start', 'cancel']],
    ['running', ['pause', 'cancel']],
    ['paused', ['resume', 'cancel']],
    ['empty', []],
    ['done', []],
    ['cancelled', []],
  ] as const)('are offered in the state %s as the server takes them', async (state, actions) => {
    await visit({ 'rollouts.get': detailOf({ state }) });
    expect(actionNames()).toEqual(actions.map((a) => tx(`wavesRun.action.${a}`)));
  });

  it.each(ACTIONS)(
    '$action asks with template, version, customers and ten names, then calls once',
    async ({ action, from, to }) => {
      const { staff } = await visit({
        'rollouts.get': from,
        [`rollouts.${action}`]: { ...from, ...to },
      });
      await openAsk(action);
      expect(dialog().textContent).toContain(NAME);
      expect(dialog().textContent).toContain(tx(`wavesRun.ask.${action}.touches`, { count: 14 }));
      expect(names()).toEqual(many(10).map((x) => x.name));
      expect(dialog().textContent).toContain(tx('care.more', { count: 4 }));
      expect(staff.inputs('rollouts.targets').at(-1)).toEqual({
        rolloutId: 'r1',
        state: 'planned',
        limit: 10,
      });
      expect(dialog().querySelector('textarea') !== null).toBe(action === 'pause');
      if (action === 'pause')
        await type(field(dialog(), tx('wavesRun.ask.pause.reason')), ' Too many calls ');
      expect(staff.count(`rollouts.${action}`)).toBe(0);

      staff.answers['rollouts.get'] = { ...from, ...to };
      const yes = confirmButton(action);
      await act(async () => {
        yes.click();
        yes.click();
      });
      await until(() =>
        expect(one('[data-slot="wave-said"]')).toBe(tx(`wavesRun.said.${action}`, { name: NAME })),
      );
      expect(staff.inputs(`rollouts.${action}`)).toEqual([
        { rolloutId: 'r1', ...(action === 'pause' ? { reason: 'Too many calls' } : {}) },
      ]);
      await until(() => expect(dialogs()).toBe(0));
      expect(one('[data-slot="wave-state"]')).toBe(
        tx('wave.stateIs', { state: tx(`waves.state.${to.state}`) }),
      );
      // The button that asked is gone with its state: the focus is not lost.
      expect(document.activeElement).toBe(document.querySelector('[data-slot="page-title"]'));
    },
  );

  it.each(ACTIONS)('$action calls nothing when the question is left', async ({ action, from }) => {
    const { staff } = await visit({ 'rollouts.get': from });
    await openAsk(action);
    await click(button(dialog(), tx('wavesRun.ask.keep')));
    await until(() => expect(dialogs()).toBe(0));
    expect(staff.count(`rollouts.${action}`)).toBe(0);
    expect(document.activeElement).toBe(button(document.body, tx(`wavesRun.action.${action}`)));
  });

  it.each(ACTIONS)(
    '$action says $conflict, reads the state again and shows it',
    async ({ action, from, conflict }) => {
      const { staff } = await visit({
        'rollouts.get': from,
        [`rollouts.${action}`]: refusal('CONFLICT', { reason: conflict }),
      });
      await openAsk(action);
      if (action === 'pause') await type(field(dialog(), tx('wavesRun.ask.pause.reason')), 'Why');
      const read = staff.count('rollouts.get');
      // The newest state comes after the question has closed.
      const slow = gate();
      staff.answers['rollouts.get'] = after(slow, ended());
      await click(confirmButton(action));
      await until(() => expect(dialogs()).toBe(0));
      const said = document.querySelector('[data-slot="wave-conflict"]');
      expect(said?.getAttribute('role')).toBe('alert');
      expect(said?.textContent).toBe(tx(`wavesRun.issue.${conflict}`));
      expect(staff.count('rollouts.get')).toBeGreaterThan(read);
      expect(document.activeElement).toBe(button(document.body, tx(`wavesRun.action.${action}`)));
      await slow.open();
      await until(() => expect(one('[data-slot="wave-state"]')).toContain(tx('waves.state.done')));
      expect(actionNames()).toEqual([]);
      expect(document.activeElement).toBe(document.querySelector('[data-slot="page-title"]'));
    },
  );

  it.each(ACTIONS)('$action is not sent as somebody else', async ({ action, from }) => {
    const { staff } = await visit({ 'rollouts.get': from, [`rollouts.${action}`]: from });
    await openAsk(action);
    if (action === 'pause') await type(field(dialog(), tx('wavesRun.ask.pause.reason')), 'Why');
    staff.somebodyElse();
    await click(confirmButton(action));
    // The page is drawn anew for them, without the question of the one before.
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count(`rollouts.${action}`)).toBe(0);
  });

  it('keeps the question with what went wrong, and can be asked again', async () => {
    const { staff } = await visit({ 'rollouts.start': refusal('INTERNAL') });
    await openAsk('start');
    for (const calls of [1, 2]) {
      const read = staff.count('rollouts.get');
      await click(confirmButton('start'));
      await until(() => expect(staff.count('rollouts.start')).toBe(calls));
      await until(() => expect(dialog().textContent).toContain(tx('wavesRun.issue.unknown')));
      // The answer may have been lost on its way: the state is read.
      await until(() => expect(staff.count('rollouts.get')).toBeGreaterThan(read));
    }
    expect(one('[data-slot="wave-said"]')).toBe('');
  });

  it('refuses the words of the server and too long a text as reason of a pause', async () => {
    const { staff } = await visit({ 'rollouts.get': running(), 'rollouts.pause': paused() });
    await openAsk('pause');
    const why = field(dialog(), tx('wavesRun.ask.pause.reason'));
    expect(confirmButton('pause').disabled).toBe(true);
    for (const word of ['wave_failures', 'job_failures', ' errors ']) {
      await type(why, word);
      expect(refusalAt(why)).toBe(tx('wavesRun.ask.pause.reserved'));
      expect(confirmButton('pause').disabled).toBe(true);
    }
    await type(why, 'x'.repeat(201));
    expect(refusalAt(why)).toBe(tx('pageParts.issue.too_long'));
    expect(confirmButton('pause').disabled).toBe(true);
    await type(why, 'x'.repeat(200));
    expect(refusalAt(why)).toBeUndefined();
    await click(confirmButton('pause'));
    await until(() =>
      expect(staff.inputs('rollouts.pause')).toEqual([
        { rolloutId: 'r1', reason: 'x'.repeat(200) },
      ]),
    );
  });

  it('says before going on what the check found and that going on accepts it', async () => {
    await visit({
      'rollouts.get': paused({
        pauseReason: 'errors',
        waves: [doneWave(1, { ok: false, reasons: ['errors'] }), waveOf(2)],
      }),
    });
    await openAsk('resume');
    const accepts = tx('wavesRun.ask.resume.accepts', {
      wave: 'Wave 1',
      found: tx('wavesRun.found.errors'),
    });
    expect(dialog().querySelector('[data-slot="wave-accepts"]')?.textContent).toBe(accepts);
    expect(accepts).toContain('not checked again');
    await page?.unmount();
    await visit({ 'rollouts.get': paused() });
    await openAsk('resume');
    expect(dialog().querySelector('[data-slot="wave-accepts"]')).toBeNull();
  });

  it('can stop but not start while the customers cannot be read', async () => {
    const { staff } = await visit({ 'rollouts.targets': refusal('INTERNAL') });
    await openAsk('start');
    expect(dialog().textContent).toContain(tx('wave.targets.failed'));
    expect(confirmButton('start').disabled).toBe(true);
    staff.answers['rollouts.targets'] = targetsOf(() => many(14));
    await click(button(dialog(), tx('pageParts.retry')));
    await until(() => expect(names()).toHaveLength(10));
    expect(confirmButton('start').disabled).toBe(false);
    await click(button(dialog(), tx('wavesRun.ask.keep')));
    staff.answers['rollouts.targets'] = refusal('INTERNAL');
    await until(() => expect(dialogs()).toBe(0));
    await openAsk('cancel');
    expect(confirmButton('cancel').disabled).toBe(false);
  });
});

describe('the progress on the page', () => {
  it.each([
    ['ready', detailOf()],
    ['running', running()],
    ['paused', paused()],
  ])('is read again every 5 s while %s, not in a hidden window, until it ends', async (_, open) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { staff } = await visit({ 'rollouts.get': open });
    expect(staff.count('rollouts.get')).toBe(1);
    await later(5_000);
    expect(staff.count('rollouts.get')).toBe(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));
    await later(15_000);
    expect(staff.count('rollouts.get')).toBe(2);
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    await act(async () => window.dispatchEvent(new Event('visibilitychange')));
    staff.answers['rollouts.get'] = ended();
    await later(5_000);
    await until(() => expect(one('[data-slot="wave-state"]')).toContain(tx('waves.state.done')));
    const read = staff.count('rollouts.get');
    await later(30_000);
    expect(staff.count('rollouts.get')).toBe(read);
  });

  it.each(['done', 'cancelled', 'empty'] as const)('is read once when %s', async (state) => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const { staff } = await visit({ 'rollouts.get': detailOf({ state }) });
    await later(30_000);
    expect(staff.count('rollouts.get')).toBe(1);
  });

  it('reads the customers again when their counts have changed', async () => {
    const { staff, client } = await visit({ 'rollouts.get': running() });
    await until(() => expect(staff.count('rollouts.targets')).toBe(1));
    staff.answers['rollouts.get'] = running({ counts: { ...NO_COUNTS, planned: 10, applied: 4 } });
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts', 'one', 'r1'] }));
    await until(() => expect(staff.count('rollouts.targets')).toBe(2));
  });

  it('keeps the last answer when a read fails, and says so', async () => {
    const { staff, client } = await visit({
      'rollouts.get': running({ waves: [waveOf(1, { applied: 4 }), waveOf(2)] }),
    });
    staff.answers['rollouts.get'] = refusal('INTERNAL');
    await act(async () => client.invalidateQueries({ queryKey: ['rollouts', 'one', 'r1'] }));
    const part = '[data-care-part="care-part:phase-progress"]';
    await until(() => expect(one(`${part} [data-slot="stale"]`)).toBe(tx('phases.stale')));
    expect(document.querySelector('[data-slot="stale"][role="alert"]')).not.toBeNull();
    expect(one('[data-phase="wave-1"]')).toContain(tx('phases.count', { done: 4, total: 10 }));
    expect(actionNames()).toHaveLength(2);
  });

  it('says how the server works, and shows no percentage, estimate or moving bar', async () => {
    const states = [
      detailOf({ state: 'planning', plannedAt: null, waves: [] }),
      detailOf(),
      running({ waves: [doneWave(1, null), waveOf(2)] }),
      paused({ counts: { ...NO_COUNTS, applied: 4, rolled_back: 2 } }),
      ended(),
    ];
    for (const state of states) {
      await visit({ 'rollouts.get': state });
      expect(document.querySelector('[data-slot="wave-ticks"]') !== null).toBe(
        state.state === 'planning' || state.state === 'running',
      );
      expect(status()).toBe(phasesOfRollout(state, { ...words, when: stamp }).status.text);
      expect(text()).not.toMatch(/%|percent|estimate|remaining|about \d+ (min|h)/i);
      expect(document.querySelector('progress, meter, [role="progressbar"]')).toBeNull();
      await page?.unmount();
      page = null;
    }
  });

  it('offers to read again after a cancel that left customers being upgraded', async () => {
    const cancelled = running({
      state: 'cancelled',
      finishedAt: ENDED,
      counts: { ...NO_COUNTS, applying: 2 },
    });
    const { staff } = await visit({ 'rollouts.get': cancelled });
    expect(one('[data-slot="wave-under-way"]')).toContain(tx('wavesRun.underWay', { count: 2 }));
    expect(document.querySelector('[data-slot="take-back"]')).toBeNull();
    staff.answers['rollouts.get'] = { ...cancelled, counts: { ...NO_COUNTS, applied: 2 } };
    await click(button(document.body, tx('wavesRun.readAgain')));
    await until(() => expect(document.querySelector('[data-slot="take-back"]')).not.toBeNull());
    expect(document.querySelector('[data-slot="wave-under-way"]')).toBeNull();
    expect(document.activeElement).toBe(document.querySelector('[data-slot="page-title"]'));
  });
});

const stamp = (iso: string) =>
  new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'medium',
    timeZone: 'UTC',
  }).format(new Date(iso));

// ---------- taking back ----------

/** A server with `count` upgraded customers that refuses some; it answers as the real one does. */
function server(count: number, refuses: (n: number) => boolean = () => false, wave = 1) {
  const customers = many(count, { state: 'applied', wave });
  const applied = () => customers.filter((x) => x.state === 'applied');
  const rollback = (input: unknown) => {
    const { tenantIds } = input as { tenantIds: string[] };
    const taken = applied()
      .filter((x) => tenantIds.includes(x.tenantId))
      .slice(0, 100);
    const refused = taken
      .filter((x) => refuses(customers.indexOf(x) + 1))
      .map((x) => ({ tenantId: x.tenantId, code: 'not_upgraded' }));
    for (const x of taken) {
      if (!refused.some((r) => r.tenantId === x.tenantId)) x.state = 'rolled_back';
    }
    return { rolledBack: taken.length - refused.length, refused, left: 0 };
  };
  const get = () =>
    ended({
      counts: { ...NO_COUNTS, applied: applied().length, rolled_back: count - applied().length },
      waves: [
        doneWave(wave, { ok: true, reasons: [] }, { size: count, applied: applied().length }),
        doneWave(wave + 1, { ok: true, reasons: [] }, { applied: 0 }),
      ],
    });
  return {
    applied,
    rollback,
    answers: {
      'rollouts.get': get,
      'rollouts.targets': targetsOf(() => customers),
      'rollouts.rollback': rollback,
    } satisfies Answers,
  };
}

const choice = (from: string) =>
  document.querySelector(`input[name="take-back-from"][value="${from}"]`) as HTMLInputElement;
/** Opens the question; without `from` the choice stands already. */
const askBack = async (from?: 'all') => {
  if (from) await click(choice(from));
  await click(button(document.body, tx('wavesRun.takeBack.ask')));
  await until(() => expect(names().length).toBeGreaterThan(0));
};
const confirmBack = () => click(confirmButton('takeBack'));
const idsOf = (inputs: unknown[]) => inputs.map((x) => (x as { tenantIds: string[] }).tenantIds);
const back = (done: number, total: number) =>
  tx('wavesRun.taking.done', { done: String(done), total: String(total) });
const sums = (b: number, refused: number) =>
  tx('wavesRun.taking.sums', { back: String(b), refused: String(refused) });

async function pick(value: string) {
  const select = document.querySelector('[data-slot="take-back"] select') as HTMLSelectElement;
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set;
  await act(async () => {
    setter?.call(select, value);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
}

describe('taking back', () => {
  it.each([
    ['ready', detailOf({ counts: { ...NO_COUNTS, planned: 1 } }), false],
    ['running', running({ counts: { ...NO_COUNTS, applied: 3 } }), false],
    ['paused', paused({ counts: { ...NO_COUNTS, applied: 3 } }), true],
    ['cancelled', running({ state: 'cancelled', counts: { ...NO_COUNTS, applied: 3 } }), true],
    ['done', ended(), true],
    ['done with nobody left', ended({ counts: { ...NO_COUNTS, rolled_back: 3 } }), false],
  ])('is offered when the server would do it: %s', async (_, rollout, offered) => {
    await visit({ 'rollouts.get': rollout });
    expect(document.querySelector('[data-slot="take-back"]') !== null).toBe(offered);
  });

  it('takes back all 50 good ones behind 100 refused, in two calls, each refusal said once', async () => {
    const upgraded = server(150, (n) => n <= 100);
    const { staff } = await visit(upgraded.answers);
    await askBack('all');
    expect(dialog().textContent).toContain(NAME);
    expect(dialog().textContent).toContain(tx('wavesRun.ask.takeBack.touches', { count: 150 }));
    expect(names()).toEqual(many(10).map((x) => x.name));
    expect(dialog().textContent).toContain(tx('care.more', { count: 140 }));
    expect(staff.count('rollouts.rollback')).toBe(0);
    const yes = confirmButton('takeBack');
    await act(async () => {
      yes.click();
      yes.click();
    });
    await until(() => expect(one('[data-slot="taking-done"]')).toBe(back(150, 150)));
    await until(() => expect(text()).toContain(tx('wavesRun.taking.ended')));
    expect(one('[data-slot="taking-sums"]')).toBe(sums(50, 100));
    expect(document.querySelector('[data-slot="taking-left"]')).toBeNull();
    const calls = staff.inputs('rollouts.rollback');
    expect(calls).toHaveLength(2);
    expect(idsOf(calls).flat()).toEqual(many(150).map((x) => x.tenantId));
    expect(upgraded.applied().map((x) => x.tenantId)).toEqual(many(100).map((x) => x.tenantId));
    const refused = [...document.querySelectorAll('[data-refused]')];
    expect(refused.map((li) => li.getAttribute('data-refused'))).toEqual(
      many(100).map((x) => x.tenantId),
    );
    expect(refused[0]?.textContent).toBe(`Customer 1 c1: ${tx('wavesRun.refused.not_upgraded')}`);
    await until(() =>
      expect(one('[data-slot="wave-taken-back"]')).toBe(tx('wavesRun.takenBack', { count: 50 })),
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it('has nothing chosen beforehand, and does not turn a choice into everybody afterwards', async () => {
    const upgraded = server(3);
    const { staff } = await visit(upgraded.answers);
    const ask = () => button(document.body, tx('wavesRun.takeBack.ask'));
    const chosen = () => document.querySelector('input[name="take-back-from"]:checked');
    expect(chosen()).toBeNull();
    expect(ask().disabled).toBe(true);
    await click(ask());
    expect(dialogs()).toBe(0);
    await click(choice('chosen'));
    const box = () => document.querySelector('[data-slot="take-back"] [role="checkbox"]');
    await until(() => expect(box()).not.toBeNull());
    expect(ask().disabled).toBe(true);
    await click(box() as HTMLElement);
    await askBack();
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(1, 0)));
    // The part comes back for the two others: the same button again must not mean all of them.
    await until(() => expect(document.querySelector('[data-slot="take-back"]')).not.toBeNull());
    expect(chosen()).toBeNull();
    expect(ask().disabled).toBe(true);
    await click(ask());
    expect(dialogs()).toBe(0);
    expect(idsOf(staff.inputs('rollouts.rollback'))).toEqual([[idOf(1)]]);
  });

  it('takes wave 0 back by the ids of its customers and never names the wave', async () => {
    const upgraded = server(1, undefined, 0);
    const { staff } = await visit(upgraded.answers);
    await click(choice('wave'));
    expect(button(document.body, tx('wavesRun.takeBack.ask')).disabled).toBe(true);
    const select = document.querySelector('[data-slot="take-back"] select') as HTMLSelectElement;
    // Only waves with somebody who has the version.
    expect([...select.options].map((o) => o.value)).toEqual(['', '0']);
    await pick('0');
    await askBack();
    expect(dialog().textContent).toContain(tx('wave.ownWave'));
    expect(dialog().textContent).toContain(tx('wavesRun.ask.takeBack.touches', { count: 1 }));
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(1, 0)));
    expect(staff.inputs('rollouts.rollback')).toEqual([{ rolloutId: 'r1', tenantIds: [idOf(1)] }]);
    expect(staff.inputs('rollouts.targets')).toContainEqual({
      rolloutId: 'r1',
      state: 'applied',
      wave: 0,
      limit: 100,
    });
    // The section went away with the last customer who had the version.
    await until(() => expect(document.querySelector('[data-slot="take-back"]')).toBeNull());
  });

  it('keeps the customers to choose among when a later read fails, and takes them away when it is refused', async () => {
    const upgraded = server(3);
    const { staff, client } = await visit(upgraded.answers);
    await click(choice('chosen'));
    const boxes = () =>
      document.querySelectorAll('[data-slot="take-back"] [role="checkbox"]').length;
    const stale = () => document.querySelector('[data-slot="take-back"] [data-slot="stale"]');
    await until(() => expect(boxes()).toBe(3));
    const readAgain = async (code: string) => {
      staff.answers['rollouts.targets'] = refusal(code);
      await act(async () => client.invalidateQueries({ queryKey: ['rollouts'] }));
    };
    await readAgain('INTERNAL');
    await until(() => expect(stale()).not.toBeNull());
    expect(boxes()).toBe(3);
    await readAgain('FORBIDDEN');
    await until(() => expect(boxes()).toBe(0));
    expect(stale()).toBeNull();
    expect(one('[data-slot="take-back"]')).toContain(tx('pageParts.notAllowed'));
  });

  it('takes back only the chosen customers', async () => {
    const upgraded = server(60);
    const { staff } = await visit(upgraded.answers);
    await click(choice('chosen'));
    await until(() =>
      expect(document.querySelectorAll('[data-slot="take-back"] [role="checkbox"]')).toHaveLength(
        50,
      ),
    );
    await click(button(document.body, tx('wavesRun.takeBack.more')));
    const boxes = () => [
      ...document.querySelectorAll<HTMLElement>('[data-slot="take-back"] [role="checkbox"]'),
    ];
    await until(() => expect(boxes()).toHaveLength(60));
    expect(button(document.body, tx('wavesRun.takeBack.ask')).disabled).toBe(true);
    for (const n of [2, 5, 57]) await click(boxes()[n - 1] as HTMLElement);
    await click(boxes()[4] as HTMLElement);
    expect(text()).toContain(tx('wavesRun.takeBack.chosen', { count: 2 }));
    await askBack();
    expect(names()).toEqual(['Customer 2', 'Customer 57']);
    expect(dialog().textContent).toContain(tx('wavesRun.ask.takeBack.touches', { count: 2 }));
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(2, 0)));
    expect(staff.inputs('rollouts.rollback')).toEqual([
      { rolloutId: 'r1', tenantIds: [idOf(2), idOf(57)] },
    ]);
  });

  it('repeats a busy call three times 10 s apart, then says what is left', async () => {
    // The page's waiting of 10 s ends when the test says so; every other timer is the real one.
    const waits: (() => void)[] = [];
    const real = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
      if (ms !== BUSY_WAIT_MS) return real(run, ms);
      waits.push(run);
      return 0;
    }) as unknown as typeof setTimeout);
    const upgraded = server(120);
    const { staff } = await visit(upgraded.answers);
    let calls = 0;
    staff.answers['rollouts.rollback'] = (input: unknown) => {
      calls += 1;
      return calls === 1
        ? upgraded.rollback(input)
        : refusal('CONFLICT', { reason: 'rollout_busy' });
    };
    await askBack('all');
    await confirmBack();
    let read = 0;
    // The call that was refused, and the same three times more.
    for (const repeats of [1, 2, 3]) {
      await until(() => expect(waits).toHaveLength(repeats));
      await until(() => expect(one('[data-slot="taking-waits"]')).not.toBe(''));
      await settle(20);
      expect(staff.count('rollouts.rollback')).toBe(1 + repeats);
      if (repeats === 3) read = staff.count('rollouts.get');
      await act(async () => waits.at(-1)?.());
    }
    await until(() => expect(one('[data-slot="taking-end"]')).toBe(tx('wavesRun.taking.end.busy')));
    await until(() => expect(staff.count('rollouts.get')).toBeGreaterThan(read));
    expect(waits).toHaveLength(3);
    expect(staff.count('rollouts.rollback')).toBe(5);
    expect(one('[data-slot="taking-left"]')).toBe(tx('wavesRun.taking.left', { count: 20 }));
    const sentIds = idsOf(staff.inputs('rollouts.rollback'));
    expect(sentIds[2]).toEqual(sentIds[1]);
    expect(sentIds[3]).toEqual(sentIds[1]);
    expect(sentIds[4]).toEqual(sentIds[1]);
    expect(sentIds[1]).not.toContain(sentIds[0]?.[0]);
  });

  it.each([
    ['rollout_running', refusal('CONFLICT', { reason: 'rollout_running' }), 'running'],
    ['a lost answer', refusal('INTERNAL'), 'failed'],
  ])('stops at %s, says so and reads the state again', async (_, error, end) => {
    const upgraded = server(3);
    const { staff } = await visit({ ...upgraded.answers, 'rollouts.rollback': error });
    await askBack('all');
    const read = staff.count('rollouts.get');
    await confirmBack();
    await until(() =>
      expect(one('[data-slot="taking-end"]')).toBe(tx(`wavesRun.taking.end.${end}`)),
    );
    expect(one('[data-slot="taking-left"]')).toBe(tx('wavesRun.taking.left', { count: 3 }));
    expect(staff.count('rollouts.rollback')).toBe(1);
    await until(() => expect(staff.count('rollouts.get')).toBeGreaterThan(read));
  });

  it('stops after the call under way when the page is closed; a new visit finds the rest', async () => {
    const upgraded = server(150);
    const { staff } = await visit(upgraded.answers);
    const slow = gate();
    staff.answers['rollouts.rollback'] = after(slow, upgraded.rollback);
    await askBack('all');
    await confirmBack();
    await until(() => expect(staff.count('rollouts.rollback')).toBe(1));
    await page?.unmount();
    page = null;
    await slow.open();
    await settle(20);
    expect(staff.count('rollouts.rollback')).toBe(1);
    expect(upgraded.applied()).toHaveLength(50);

    const again = await visit(upgraded.answers);
    expect(one('[data-slot="take-back"]')).toContain(tx('wavesRun.takeBack.intro', { count: 50 }));
    await askBack('all');
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(50, 0)));
    expect(again.staff.count('rollouts.rollback')).toBe(1);
    expect(upgraded.applied()).toHaveLength(0);
  });

  it('says further customers that could not be loaded at the button alone', async () => {
    const upgraded = server(60);
    const { staff } = await visit(upgraded.answers);
    await click(choice('chosen'));
    await until(() => expect(text()).toContain(tx('wavesRun.takeBack.more')));
    staff.answers['rollouts.targets'] = refusal('INTERNAL');
    await click(button(document.body, tx('wavesRun.takeBack.more')));
    await until(() => expect(text()).toContain(tx('wave.targets.moreFailed')));
    expect(document.querySelector('[data-slot="refresh-failed"]')).toBeNull();
    expect(one('[data-slot="take-back"]')).toContain('Customer 50');
  });

  it('takes nobody back as somebody else who signs in during it', async () => {
    const upgraded = server(250);
    const { staff } = await visit(upgraded.answers);
    const slow = gate();
    staff.answers['rollouts.rollback'] = after(slow, upgraded.rollback);
    await askBack('all');
    await confirmBack();
    await until(() => expect(staff.count('rollouts.rollback')).toBe(1));
    staff.somebodyElse();
    await slow.open();
    await settle(40);
    expect(staff.count('rollouts.rollback')).toBe(1);
    expect(upgraded.applied()).toHaveLength(150);
  });

  it('stops when it cannot be read who is signed in, and says what is left', async () => {
    const upgraded = server(150);
    const { staff } = await visit(upgraded.answers);
    const me = staff.answers['staff.me'];
    staff.answers['rollouts.rollback'] = (input: unknown) => {
      staff.answers['staff.me'] = new TypeError('Failed to fetch');
      return upgraded.rollback(input);
    };
    await askBack('all');
    await confirmBack();
    await until(() =>
      expect(one('[data-slot="taking-end"]')).toBe(tx('wavesRun.taking.end.staff')),
    );
    expect(one('[data-slot="taking-left"]')).toBe(tx('wavesRun.taking.left', { count: 50 }));
    expect(staff.count('rollouts.rollback')).toBe(1);
    // The rest is taken back by the same person, asked anew.
    staff.answers['staff.me'] = me;
    await askBack('all');
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(50, 0)));
  });

  it('can be stopped after the call under way, and offers no other action meanwhile', async () => {
    const upgraded = server(150);
    const { staff } = await visit({
      ...upgraded.answers,
      'rollouts.get': () => ({ ...upgraded.answers['rollouts.get'](), state: 'paused' }),
    });
    const slow = gate();
    staff.answers['rollouts.rollback'] = after(slow, upgraded.rollback);
    expect(actionNames()).toHaveLength(2);
    await askBack('all');
    await confirmBack();
    await until(() => expect(staff.count('rollouts.rollback')).toBe(1));
    expect(actionNames()).toEqual([]);
    expect(buttonsIn(document.body, tx('wavesRun.takeBack.ask'))).toHaveLength(0);
    await click(button(document.body, tx('wavesRun.taking.stop')));
    await slow.open();
    await until(() =>
      expect(one('[data-slot="taking-end"]')).toBe(tx('wavesRun.taking.end.stopped')),
    );
    expect(one('[data-slot="taking-left"]')).toBe(tx('wavesRun.taking.left', { count: 50 }));
    expect(staff.count('rollouts.rollback')).toBe(1);
    expect(actionNames()).toHaveLength(2);
  });
});

describe('takeBack', () => {
  const pages = (all: readonly Customer[], size = 100) =>
    vi.fn(async (cursor?: string) => {
      const from = cursor === undefined ? 0 : Number(cursor);
      const next = from + size;
      return {
        items: all.slice(from, next),
        nextCursor: next < all.length ? String(next) : null,
      };
    });
  const good = async (ids: string[]) => ({ rolledBack: ids.length, refused: [], left: 99 });
  const plain = { sameStaff: async () => {}, wait: async () => {}, onProgress: () => {} };

  it('names 250 customers in three calls, one after another, none twice', async () => {
    let open = 0;
    const seen: TakeBackProgress[] = [];
    const rollback = vi.fn(async (ids: string[]) => {
      open += 1;
      expect(open).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 1));
      open -= 1;
      return good(ids);
    });
    // While it reads, a customer can come twice.
    const list = pages([...many(120), ...many(250).slice(119)]);
    const end = await takeBack({
      ...plain,
      list,
      rollback,
      onProgress: (now) => seen.push(now),
      signal: new AbortController().signal,
    });
    expect(end).toMatchObject({ end: 'finished', total: 250, done: 250, rolledBack: 250 });
    expect(rollback.mock.calls.map(([ids]) => ids.length)).toEqual([100, 100, 50]);
    expect(new Set(rollback.mock.calls.flatMap(([ids]) => ids)).size).toBe(250);
    expect(seen.map((now) => [now.total, now.done])).toEqual([
      [null, 0],
      [250, 0],
      [250, 100],
      [250, 200],
      [250, 250],
    ]);
  });

  it('calls nothing when the customers cannot be read, or there is none', async () => {
    const rollback = vi.fn(good);
    const { signal } = new AbortController();
    const list = async () => Promise.reject(refusal('INTERNAL'));
    expect(await takeBack({ ...plain, list, rollback, signal })).toMatchObject({
      end: 'unread',
      total: null,
    });
    expect(await takeBack({ ...plain, list: pages([]), rollback, signal })).toMatchObject({
      end: 'finished',
      total: 0,
    });
    expect(rollback).not.toHaveBeenCalled();
  });

  it('goes on after a busy call that then goes through, and stops while it waits', async () => {
    const waits: number[] = [];
    const busy = refusal('CONFLICT', { reason: 'rollout_busy' });
    const rollback = vi.fn(good).mockRejectedValueOnce(busy).mockRejectedValueOnce(busy);
    const list = pages(many(3));
    const wait = async (ms: number) => void waits.push(ms);
    const { signal } = new AbortController();
    expect(await takeBack({ ...plain, list, rollback, wait, signal })).toMatchObject({
      end: 'finished',
      rolledBack: 3,
    });
    expect(waits).toEqual([10_000, 10_000]);

    const control = new AbortController();
    const refuses = vi.fn(async () => Promise.reject(busy));
    const end = await takeBack({
      ...plain,
      list,
      rollback: refuses,
      wait: async () => control.abort(),
      signal: control.signal,
    });
    expect(end).toMatchObject({ end: 'stopped', done: 0, waiting: false });
    expect(refuses).toHaveBeenCalledTimes(1);
  });

  it('asks before each call who is signed in, and sends none after a stop during that', async () => {
    const list = pages(many(250));
    const { signal } = new AbortController();
    const rollback = vi.fn(good);
    const sameStaff = vi
      .fn(async () => {})
      .mockResolvedValueOnce()
      .mockRejectedValueOnce(refusal('CONFLICT', { reason: 'other_staff' }));
    expect(await takeBack({ ...plain, list, rollback, sameStaff, signal })).toMatchObject({
      end: 'staff',
      done: 100,
    });
    expect(rollback).toHaveBeenCalledTimes(1);

    const control = new AbortController();
    const none = vi.fn(good);
    const end = await takeBack({
      ...plain,
      list,
      rollback: none,
      sameStaff: async () => control.abort(),
      signal: control.signal,
    });
    expect(end).toMatchObject({ end: 'stopped', done: 0 });
    expect(none).not.toHaveBeenCalled();
  });
});

describe('the actions on the real client', () => {
  /** The page on the real client; `fetch` is faked under its link. */
  async function open(answers: Answers) {
    fake.real = true;
    const seen = await renderStaffOverFetch('/upgrades/waves/r1', answersOf(answers), OWNER);
    page = seen;
    await until(() => expect(one('[data-slot="page-title"]')).toBe(NAME));
    await settle();
    return seen;
  }

  it.each(ACTIONS)('$action sends its request and says so', async ({ action, from, to }) => {
    const { sent, staff } = await open({
      'rollouts.get': from,
      [`rollouts.${action}`]: { ...from, ...to },
    });
    await openAsk(action);
    if (action === 'pause') await type(field(dialog(), tx('wavesRun.ask.pause.reason')), 'Why');
    expect(sent(`rollouts/${action}`)).toEqual([]);
    staff.answers['rollouts.get'] = { ...from, ...to };
    await click(confirmButton(action));
    await until(() =>
      expect(one('[data-slot="wave-said"]')).toBe(tx(`wavesRun.said.${action}`, { name: NAME })),
    );
    expect(sent(`rollouts/${action}`)).toEqual([
      {
        method: 'POST',
        path: `rollouts/${action}`,
        input: { rolloutId: 'r1', ...(action === 'pause' ? { reason: 'Why' } : {}) },
      },
    ]);
  });

  it('take back sends the ids and says how many', async () => {
    const { sent } = await open(server(2).answers);
    await askBack('all');
    expect(sent('rollouts/rollback')).toEqual([]);
    await confirmBack();
    await until(() => expect(one('[data-slot="taking-sums"]')).toBe(sums(2, 0)));
    expect(sent('rollouts/rollback')).toEqual([
      {
        method: 'POST',
        path: 'rollouts/rollback',
        input: { rolloutId: 'r1', tenantIds: [idOf(1), idOf(2)] },
      },
    ]);
  });

  it('says a conflict that came over the wire', async () => {
    await open({ 'rollouts.start': refusal('CONFLICT', { reason: 'not_ready' }) });
    await openAsk('start');
    await click(confirmButton('start'));
    await until(() =>
      expect(one('[data-slot="wave-conflict"]')).toBe(tx('wavesRun.issue.not_ready')),
    );
  });
});
