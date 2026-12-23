// TADOS02b: the reader of the worked cases of stops (Q41.1922), switches (Q41.1920 to Q41.1925) and
// permissions (Q41.1940, Q41.1950). It proves that the lists are whole and agree with themselves; it
// computes no `Pausing`, no order of a wake and no refusal. `stop-progress.test.ts`,
// `switches.test.ts` and `permissions.test.ts` run the code against them.
import { describe, expect, it } from 'vitest';
import { PERMISSION_CASES } from './cases/permissions.ts';
import { STOP_CASES } from './cases/stops.ts';
import { SWITCH_CASES } from './cases/switches.ts';
import type { Caller, StopPair, SwitchCase } from './cases/types.ts';

const FIVE = ['google', 'meta', 'microsoft', 'tiktok', 'linkedin'];
const SIX = [...FIVE, 'amazon'];

const names = (cases: readonly { name: string }[]) => cases.map((c) => c.name);

/** A stop of `all` covers the pairs of every platform. */
const covers = (stop: { platform: string }, pair: StopPair) =>
  stop.platform === 'all' || stop.platform === pair.platform;
const tenantsOf = (pairs: readonly StopPair[]) => new Set(pairs.map((p) => p.tenant)).size;

/** KAD34 (9): how long `done` may stand after the structure that saw the campaign paused. */
const PATH_9_SECONDS = 150 * 60;

describe('the worked stops', () => {
  it('are every path of KAD34 but 12, once each', () => {
    const paths = STOP_CASES.map((c) => c.path).filter((p) => p !== null);
    expect(paths).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15]);
  });

  it('have names of their own', () => {
    expect(new Set(names(STOP_CASES)).size).toBe(STOP_CASES.length);
    expect(names(STOP_CASES).filter((n) => n.trim() === '')).toEqual([]);
  });

  it('have several moments where time decides', () => {
    for (const path of [7, 9, 11, 15]) {
      const found = STOP_CASES.find((c) => c.path === path);
      expect(found?.moments.length, `path ${path}`).toBeGreaterThan(1);
    }
  });

  it('show on every path something of ours that can spend', () => {
    const quiet = STOP_CASES.filter(
      (c) => c.path !== null && !c.moments.some((m) => m.pairs.some((p) => p.reallyActive)),
    );
    expect(names(quiet)).toEqual([]);
  });

  it('say done while something can spend on path 9, and there only', () => {
    const found = STOP_CASES.filter((c) =>
      c.moments.some((m) =>
        c.stops.some(
          (stop, i) =>
            m.expect[i]?.done === true && m.pairs.some((p) => p.reallyActive && covers(stop, p)),
        ),
      ),
    );
    expect(found.map((c) => c.path)).toEqual([9]);
  });
});

describe.each(STOP_CASES)('stop: $name', ({ path, stops, moments }) => {
  it('has stops and moments that can be written as rows', () => {
    expect(stops[0]?.at).toBe(0);
    expect(stops.map((s) => s.at)).toEqual(stops.map((s) => s.at).toSorted((a, b) => a - b));
    expect(new Set(stops.map((s) => s.platform)).size).toBe(stops.length);
    expect(stops.filter((s) => ![...SIX, 'all'].includes(s.platform))).toEqual([]);

    expect(moments.length).toBeGreaterThan(0);
    const last = Math.max(...stops.map((s) => s.at));
    let before = -1;
    for (const { at, pairs } of moments) {
      // Every stop stands at every moment, and time goes on.
      expect(at).toBeGreaterThanOrEqual(last);
      expect(at).toBeGreaterThan(before);
      before = at;
      const keys = pairs.map((p) => `${p.tenant} ${p.platform}`);
      expect(new Set(keys).size).toBe(keys.length);
      expect(pairs.filter((p) => !SIX.includes(p.platform))).toEqual([]);
      // Being active and being switched off belong to the tenant, not to one of its pairs.
      const kinds = new Set(pairs.map((p) => `${p.tenant} ${p.active} ${p.switchedOff}`));
      expect(kinds.size).toBe(tenantsOf(pairs));
      for (const p of pairs) {
        if (typeof p.route === 'object') expect(p.route.releasedAt).toBeLessThanOrEqual(at);
      }
    }
  });

  it('has rows as a reading writes them', () => {
    for (const { at, pairs } of moments) {
      for (const { check } of pairs) {
        if (check === null) continue;
        const { readAt, structureAt, openAccounts, campaigns, inFlight, quietSince } = check;
        if (readAt === null) {
          // Only claimed: nothing else is known either.
          expect({ ...check, problem: null }).toEqual({
            readAt: null,
            structureAt: null,
            openAccounts: null,
            campaigns: null,
            inFlight: null,
            quietSince: null,
            keyOff: null,
            problem: null,
          });
          continue;
        }
        expect(readAt).toBeLessThanOrEqual(at);
        // `read_at` is the instant before the reading, which lasts at most 1.5 seconds.
        if (structureAt !== null) expect(structureAt).toBeLessThanOrEqual(readAt + 1.5);
        expect(check.keyOff).not.toBeNull();
        for (const n of [openAccounts, campaigns, inFlight]) {
          expect(Number.isSafeInteger(n) && Number(n) >= 0, String(n)).toBe(true);
        }
        // Quiet: no open account, no campaign, nothing in flight; since that reading or an earlier.
        const quiet = openAccounts === 0 && campaigns === 0 && inFlight === 0;
        expect(quietSince !== null).toBe(quiet);
        if (quietSince !== null) expect(quietSince).toBeLessThanOrEqual(readAt);
      }
    }
  });

  it('has numbers that agree, one Pausing for each stop', () => {
    for (const { at, pairs, expect: expected } of moments) {
      expect(expected.length, `at ${at}`).toBe(stops.length);
      stops.forEach((stop, i) => {
        const e = expected[i];
        if (e === undefined) throw new Error(`no Pausing for the stop of ${stop.platform}`);
        const where = `at ${at}, stop of ${stop.platform}`;
        const covered = pairs.filter((p) => covers(stop, p));
        const { done, ...numbers } = e;
        for (const [key, n] of Object.entries(numbers)) {
          expect(Number.isSafeInteger(n) && n >= 0, `${where}: ${key} ${n}`).toBe(true);
        }
        expect(e.confirmed + e.running + e.notRead, where).toBe(e.toCheck);
        expect(done, where).toBe(e.confirmed === e.toCheck && e.closed === 0);
        expect(e.toCheck, where).toBeLessThanOrEqual(tenantsOf(covered.filter((p) => p.active)));
        expect(e.closed, where).toBeLessThanOrEqual(tenantsOf(covered.filter((p) => !p.active)));
        expect(e.keyOff, where).toBeLessThanOrEqual(e.running + e.notRead);
        // A row that shows a campaign keeps its pair in the set, so none may be missing.
        const campaigns = covered.reduce((sum, p) => sum + (p.check?.campaigns ?? 0), 0);
        expect(e.campaigns, where).toBe(campaigns);
      });
    }
  });

  it('is never done while something of ours can spend', () => {
    for (const { at, pairs, expect: expected } of moments) {
      stops.forEach((stop, i) => {
        if (expected[i]?.done !== true) return;
        const spending = pairs.filter((p) => p.reallyActive && covers(stop, p));
        const where = `at ${at}, stop of ${stop.platform}`;
        if (path !== 9) expect(spending, where).toEqual([]);
        for (const p of spending) {
          // The one exception, and only while the structure that saw it paused is fresh.
          const structureAt = p.check?.structureAt ?? Number.NEGATIVE_INFINITY;
          expect(at - structureAt, where).toBeLessThan(PATH_9_SECONDS);
        }
      });
    }
  });
});

const COMMANDS = ['stop', 'start', 'seal', 'unseal', 'close-breaker', 'exposure', 'set-switch'];
/** The value a person saw, by command (Q41.1920, Q41.1923, Q41.1924). */
const SEEN: Partial<Record<SwitchCase['command'], string[]>> = {
  start: ['stoppedAt'],
  unseal: ['sealedAt'],
  'close-breaker': ['breakerUntil', 'seenAt'],
  exposure: ['fromUsdCents'],
  'set-switch': ['offAt'],
};
const COLUMNS: Record<SwitchCase['command'], string[]> = {
  stop: ['stopped_at', 'stopped_by', 'reason'],
  start: ['stopped_at', 'stopped_by', 'reason'],
  seal: ['sealed_at'],
  unseal: ['sealed_at'],
  'close-breaker': ['breaker_until', 'breaker_reason'],
  exposure: ['exposure_max_usd_cents'],
  'set-switch': ['leads_off_at', 'events_off_at', 'public_off_at', 'results_off_at'],
};
/** The row a call names; the ceiling has the row `all`. */
const target = (c: SwitchCase) => (c.command === 'exposure' ? 'all' : String(c.input.platform));
/** Tenants a wake for this row can reach: active, with a live route there. */
const reachable = (c: SwitchCase) =>
  c.before.tenants
    .filter(
      (t) =>
        t.active &&
        t.routes.some(
          (r) => r.kind === 'live' && (target(c) === 'all' || r.platform === target(c)),
        ),
    )
    .map((t) => t.tenant)
    .toSorted();
const reasonsOf = (command: string) =>
  SWITCH_CASES.filter((c) => c.command === command).flatMap((c) => c.expect.refusal?.reason ?? []);

describe('the worked switches', () => {
  it('have names of their own', () => {
    expect(new Set(names(SWITCH_CASES)).size).toBe(SWITCH_CASES.length);
    expect(names(SWITCH_CASES).filter((n) => n.trim() === '')).toEqual([]);
  });

  it.each(COMMANDS)('have %s once and twice, on one platform and on all, by both ways', (name) => {
    const found = new Set(
      SWITCH_CASES.filter((c) => c.command === name && c.expect.answer !== null).map(
        (c) =>
          `${c.via}, ${target(c) === 'all' ? 'all' : 'one'}, ${c.expect.answer?.changed ? 'once' : 'twice'}`,
      ),
    );
    const scopes = name === 'exposure' ? ['all'] : ['one', 'all'];
    const wanted = ['command', 'procedure'].flatMap((via) =>
      scopes.flatMap((scope) => ['once', 'twice'].map((time) => `${via}, ${scope}, ${time}`)),
    );
    expect(wanted.filter((w) => !found.has(w))).toEqual([]);
  });

  it.each(COMMANDS)('have %s killed before and after the commit', (name) => {
    const killed = SWITCH_CASES.filter((c) => c.command === name).map((c) => c.killed);
    expect(killed).toContain('before_commit');
    expect(killed).toContain('after_commit');
  });

  it('refuse an old value of each thing a person saw', () => {
    for (const command of Object.keys(SEEN)) expect(reasonsOf(command), command).toContain('stale');
    const stale = SWITCH_CASES.filter((c) => c.expect.refusal?.reason === 'stale');
    // A breaker is named by two values: each of them alone can be the old one.
    const breakers = stale.filter((c) => c.command === 'close-breaker');
    const rowOf = (c: SwitchCase) => c.before.platforms.find((p) => p.platform === target(c));
    expect(breakers.some((c) => rowOf(c)?.updated_at === c.input.seenAt)).toBe(true);
    expect(breakers.some((c) => rowOf(c)?.updated_at !== c.input.seenAt)).toBe(true);
  });

  it('refuse amazon by every procedure that takes a platform', () => {
    const refused = SWITCH_CASES.filter((c) => c.via === 'procedure' && target(c) === 'amazon');
    expect(new Set(refused.map((c) => c.command))).toEqual(
      new Set(COMMANDS.filter((c) => c !== 'exposure')),
    );
    for (const c of refused) {
      expect(c.expect.refusal, c.name).toEqual({ code: 'VALIDATION', reason: 'platform' });
    }
  });

  it('refuse a seal over live routes and a large ceiling', () => {
    expect(reasonsOf('seal')).toContain('still_running');
    expect(reasonsOf('exposure')).toContain('large_change');
    const sealed = SWITCH_CASES.filter((c) => c.command === 'seal' && c.expect.answer?.changed);
    expect(sealed.some((c) => c.input.whileRunning === true)).toBe(true);
    expect(sealed.some((c) => c.input.whileRunning !== true)).toBe(true);
  });

  it('turn each of the four smaller switches', () => {
    const what = SWITCH_CASES.filter((c) => c.command === 'set-switch').map((c) => c.input.what);
    expect(new Set(what)).toEqual(new Set(['leads', 'events', 'public', 'results']));
  });
});

describe.each(SWITCH_CASES)('switch: $name', (c) => {
  const { answer, refusal, columns, wakes, audit } = c.expect;

  it('has input and rows that can stand together', () => {
    const rows = c.before.platforms.map((p) => p.platform);
    expect(new Set(rows).size).toBe(rows.length);
    expect(rows.filter((p) => ![...SIX, 'all'].includes(p))).toEqual([]);
    const tenants = c.before.tenants.map((t) => t.tenant);
    expect(new Set(tenants).size).toBe(tenants.length);
    expect(typeof c.input.reason).toBe('string');
    // A person hands back what the page showed; a command has seen no page.
    const seen = Object.keys(c.input).filter((k) => Object.values(SEEN).flat().includes(k));
    const named = c.command === 'set-switch' && c.input.off === true ? [] : SEEN[c.command];
    expect(seen.toSorted()).toEqual(c.via === 'command' ? [] : (named ?? []).toSorted());
    if (c.command === 'exposure') expect(c.input).not.toHaveProperty('platform');
    else expect([...SIX, 'all']).toContain(c.input.platform);
  });

  it('has an answer, a refusal or a kill, and only one of them', () => {
    const outcomes = [answer !== null, refusal !== null, c.killed !== null];
    expect(outcomes.filter(Boolean)).toHaveLength(1);
  });

  it('writes nothing when it is refused or killed before the commit', () => {
    if (refusal === null && c.killed !== 'before_commit') {
      expect(audit).not.toBeNull();
      return;
    }
    expect({ columns, wakes, audit }).toEqual({ columns: [], wakes: [], audit: null });
  });

  it('writes the columns of its command in the row it names, and updated_at with them', () => {
    expect(columns.length > 0).toBe(answer?.changed === true || c.killed === 'after_commit');
    if (columns.length === 0) return;
    expect(new Set(columns.map((x) => x.platform))).toEqual(new Set([target(c)]));
    expect(columns).toContainEqual({ platform: target(c), column: 'updated_at', value: 'NOW' });
    const own = columns.map((x) => x.column).filter((x) => x !== 'updated_at');
    expect(own.filter((x) => !COLUMNS[c.command].includes(x))).toEqual([]);
    expect(own).toEqual(
      c.command === 'set-switch' ? [`${c.input.what}_off_at`] : COLUMNS[c.command],
    );
  });

  it('changes a value that was another before', () => {
    const row = c.before.platforms.find((p) => p.platform === target(c)) as
      | Record<string, unknown>
      | undefined;
    for (const { column, value } of columns) expect(value, column).not.toBe(row?.[column] ?? null);
  });

  it('wakes whom it can reach, all or nobody, and audits their number', () => {
    expect(new Set(wakes).size).toBe(wakes.length);
    if (wakes.length > 0) expect(wakes.toSorted()).toEqual(reachable(c));
    const written = refusal === null && c.killed !== 'before_commit';
    // A stop wakes also when it stood already; the others wake when they ended something.
    const opens = ['start', 'unseal', 'close-breaker'].includes(c.command) && columns.length > 0;
    if (written && (c.command === 'stop' || opens)) expect(wakes.toSorted()).toEqual(reachable(c));
    else expect(wakes).toEqual([]);
    if (audit !== null) {
      expect(audit).toEqual({ target: target(c), reason: c.input.reason, woken: wakes.length });
    }
    if (answer?.tenants !== undefined) expect(answer.tenants).toBe(wakes.length);
    const told = ['stop', 'start', 'seal', 'unseal'].includes(c.command);
    if (answer !== null) expect(answer.tenants !== undefined).toBe(told);
  });

  it('refuses with a code and a reason that belong together', () => {
    if (refusal === null) return;
    expect(c.via === 'command' && refusal.code === 'VALIDATION').toBe(false);
    if (refusal.code === 'CONFLICT') {
      expect(['stale', 'still_running', 'large_change']).toContain(refusal.reason);
    } else expect(c.input).toHaveProperty(refusal.reason);
    // `still_running` alone has a number: the live routes there, of tenants of every state.
    const live = c.before.tenants
      .flatMap((t) => t.routes)
      .filter((r) => r.kind === 'live' && (target(c) === 'all' || r.platform === target(c)));
    expect(refusal.count).toBe(refusal.reason === 'still_running' ? live.length : undefined);
  });
});

const CALLERS: Caller[] = [
  'owner',
  'support',
  'only advertising.read',
  'only advertising.manage',
  'only advertising.money',
  'no permission',
  'no session',
  'no second factor',
];

describe('the worked permissions', () => {
  it('are the thirteen procedures of Q41.1940, five that read and eight that change', () => {
    const paths = (changes: boolean) =>
      PERMISSION_CASES.filter((c) => c.changes === changes)
        .map((c) => c.procedure)
        .toSorted();
    expect(paths(false)).toEqual([
      'advertising.alarms.list',
      'advertising.changes.all',
      'advertising.overview.summary',
      'advertising.overview.tenants',
      'advertising.platforms.list',
    ]);
    expect(paths(true)).toEqual([
      'advertising.exposure.set',
      'advertising.overview.switch',
      'advertising.platforms.closeBreaker',
      'advertising.platforms.seal',
      'advertising.platforms.setFacts',
      'advertising.platforms.setSwitch',
      'advertising.platforms.start',
      'advertising.platforms.stop',
    ]);
  });

  it('need money for the seal, the breaker and the ceiling', () => {
    const money = PERMISSION_CASES.filter((c) => c.permission === 'advertising.money');
    expect(money.map((c) => c.procedure).toSorted()).toEqual([
      'advertising.exposure.set',
      'advertising.platforms.closeBreaker',
      'advertising.platforms.seal',
    ]);
  });
});

describe.each(PERMISSION_CASES)('$procedure', ({ permission, changes, answers }) => {
  it('has an answer for all eight callers', () => {
    expect(Object.keys(answers).toSorted()).toEqual(CALLERS.toSorted());
  });

  it('asks for read exactly when it changes nothing', () => {
    expect(permission === 'advertising.read').toBe(!changes);
  });

  it('lets in the owner, support to read, and the role with its one permission', () => {
    const passing = CALLERS.filter((caller) => answers[caller] === 'passes');
    expect(passing).toEqual(
      CALLERS.filter(
        (caller) =>
          caller === 'owner' ||
          (caller === 'support' && !changes) ||
          caller === `only ${permission}`,
      ),
    );
  });

  it('answers UNAUTHENTICATED before it looks at a permission', () => {
    const unknown = CALLERS.filter((caller) => answers[caller] === 'UNAUTHENTICATED');
    expect(unknown).toEqual(['no session', 'no second factor']);
  });
});
