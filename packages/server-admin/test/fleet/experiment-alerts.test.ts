// TAB3S10b: the seven alert rules about tests. Each rule is evaluated through a copy under a code of
// this file only, filtered to the ids planted here: the rules read the whole platform, and the files
// beside this one must neither raise nor resolve these alerts. The clock is in a year no other file
// uses, so the rules with a time window see the rows of this file only. Each case plants its own rows
// and leaves none. The volume of the plans is planted in empty copies of the tables, in a transaction that
// is rolled back.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { watchedUntil } from '@erp/server/experiments';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  deletePlatformTests,
  storedPlatformTest,
} from '../../../server/test/experiments/platform-tests.ts';
import {
  EXPERIMENT_ALERT_STATEMENTS,
  experimentAppliedRule,
  experimentNoneAllowedRule,
  experimentReturnedRule,
  experimentUndoBlockedRule,
  experimentWaitsRule,
  experimentWatchSilentRule,
  experimentWorseRule,
} from '../../src/experiments/alerts.ts';
import { FLEET_RULES } from '../../src/fleet/alert-rules.ts';
import {
  type AlertDeps,
  type AlertRule,
  defineAlertRule,
  evaluateRules,
} from '../../src/fleet/alerts.ts';
import { alertText } from '../../src/fleet/text.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-8);
/** Planted in kind, subject, name, content, reason and limit codes; no alert may hold it. */
const MARK = `mark${SUFFIX}`;
const KIND = `alerts.${MARK}`;
const YEAR = 4100 + (Number.parseInt(SUFFIX.slice(0, 4), 16) % 700);
const NOW = new Date(`${YEAR}-05-07T12:00:00.000Z`);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const ago = (ms: number): string => new Date(NOW.getTime() - ms).toISOString();
const NIL = '00000000-0000-0000-0000-000000000000';

/** Every id an alert of this file may be keyed by. */
const mine = new Set<string>([NIL]);
/**
 * An id before those of the files beside this one: a statement answers the 200 lowest ids, and some of
 * those files keep 200 open tests at a time.
 */
const own = (): string => {
  const id = newId().replace(/^..../, '0000');
  mine.add(id);
  return id;
};
const tenantA = own();
const tenantB = own();

const sql = <T = unknown>(text: string, params: unknown[] = []): Promise<T[]> =>
  withConn('migrator', 'platform', async (c) => (await c.query(text, params)) as T[]);

// ---- planting ----

/** A test that is watched in time, unless `over` says otherwise. */
async function test(over: Parameters<typeof storedPlatformTest>[0] = {}): Promise<string> {
  const id = own();
  const ended = over.state === 'ended';
  await storedPlatformTest({
    id,
    kind: KIND,
    subject: `${MARK}-${id}`,
    name: MARK,
    watchedUntil: ago(-DAY),
    ...(ended ? { endedAt: ago(0), outcome: 'stopped' } : {}),
    ...over,
  });
  return id;
}

const indexed = async (
  tenantId: string,
  state: string,
  extra: { outcome?: string; updatedAt?: string } = {},
): Promise<string> => {
  const id = own();
  await sql(
    `insert into platform.experiment_index (tenant_id, test_id, kind, state, outcome, rev, updated_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, 2, $6::timestamptz)`,
    [tenantId, id, KIND, state, extra.outcome ?? null, extra.updatedAt ?? ago(0)],
  );
  return id;
};

const apply = async (
  testId: string | null,
  extra: { by?: string; undone?: string; refused?: string; at?: string } = {},
): Promise<string> => {
  const id = own();
  const by = extra.by ?? (testId === null ? 'staff' : 'ai');
  await sql(
    `insert into platform.experiment_applies
       (id, test_id, kind, subject, version, before, after, by, staff_id, reason, at,
        undone_at, undone_by, undo_refused_at, undo_code)
     values ($1::uuid, $2::uuid, $3, $4, $5, $6::text::jsonb, $6::text::jsonb, $7, $8::uuid, $4,
             $9::timestamptz, $10::timestamptz, $11, $12::timestamptz, $13)`,
    [
      id,
      testId,
      KIND,
      MARK,
      testId === null ? MARK : 'b',
      JSON.stringify({ ref: MARK }),
      by,
      by === 'staff' ? newId() : null,
      extra.at ?? ago(400 * DAY),
      extra.undone ?? null,
      extra.undone ? 'watch' : null,
      extra.refused ?? null,
      extra.undone || extra.refused ? MARK : null,
    ],
  );
  return id;
};

const event = (testId: string, name: string, at: string) =>
  sql(
    `insert into platform.experiment_events (id, test_id, event, detail, origin, at)
     values ($1::uuid, $2::uuid, $3, $4::text::jsonb, 'watch', $5::timestamptz)`,
    [newId(), testId, name, JSON.stringify({ code: MARK }), at],
  );

const touch = (
  testId: string,
  lastAt: string,
  extra: { tenantId?: string; version?: string; code?: string; count?: number } = {},
) =>
  sql(
    `insert into platform.experiment_touches
       (kind, test_id, version, code, day, tenant_id, count, last_at)
     values ($1, $2::uuid, $3, $4, ($6::timestamptz at time zone 'UTC')::date, $5::uuid, $7, $6::timestamptz)`,
    [
      KIND,
      testId,
      extra.version ?? 'a',
      extra.code ?? MARK,
      extra.tenantId ?? null,
      lastAt,
      extra.count ?? 1,
    ],
  );

// ---- evaluating ----

const ADDRESS = `tab3-alerts-${SUFFIX}@example.test`;
const sent: { subject: string; html?: string; text?: string }[] = [];
const deps: AlertDeps = {
  env: { ALERT_EMAILS: ADDRESS },
  send: (async (message: (typeof sent)[number]) => {
    sent.push(message);
  }) as unknown as NonNullable<AlertDeps['send']>,
};

const privateCode = (rule: AlertRule): string => `${rule.code}_t${SUFFIX}`;

/** `rule` under a code of this file, with the conditions about the ids of this file only. */
const isolated = (rule: AlertRule, now: Date = NOW): AlertRule =>
  defineAlertRule({
    ...rule,
    code: privateCode(rule),
    async evaluate(ctx) {
      const conditions = await rule.evaluate({ ...ctx, now });
      return conditions
        .filter((c) => mine.has(c.key.slice(rule.code.length + 1)))
        .map((c) => ({
          ...c,
          key: c.key.replace(rule.code, privateCode(rule)),
          code: c.code ?? rule.code,
        }));
    },
  });

const conditions = async (rule: AlertRule, now: Date = NOW, tenantIds = [tenantA, tenantB]) =>
  (await rule.evaluate({ now, tenantIds })).filter((c) =>
    mine.has(c.key.slice(rule.code.length + 1)),
  );

const keys = (rule: AlertRule, ids: string[]): string[] =>
  ids.map((id) => `${rule.code}:${id}`).sort();

const found = async (rule: AlertRule, now: Date = NOW) =>
  (await conditions(rule, now)).map((c) => c.key).sort();

const open = async (rule: AlertRule): Promise<string[]> =>
  (
    await sql<{ key: string }>(
      'select key from platform.alerts where rule = $1 and resolved_at is null order by key',
      [privateCode(rule)],
    )
  ).map(({ key }) => key.replace(privateCode(rule), rule.code));

/**
 * The whole life of the alerts of `rule`: they open with one email each, a second look sends none,
 * every word is filled, and they resolve when `takeAway` has ended their conditions.
 */
async function lives(
  rule: AlertRule,
  expected: string[],
  takeAway: () => Promise<unknown>,
  now: Date = NOW,
): Promise<void> {
  expect(await found(rule, now)).toEqual(expected);
  for (const c of await conditions(rule, now)) {
    const { title, body } = alertText(c.code ?? rule.code, c.params);
    expect(`${title} ${body}`).not.toContain('{{');
    expect(title).not.toBe(alertText('test_none', {}).title);
    for (const [name, value] of Object.entries(c.params)) {
      if (name !== 'tenantId') expect(`${title} ${body}`).toContain(String(value));
    }
  }
  const run = () => evaluateRules({ rules: [isolated(rule, now)], now, deps });
  sent.length = 0;
  await run();
  expect(await open(rule)).toEqual(expected);
  expect(sent).toHaveLength(expected.length);
  await run();
  expect(sent).toHaveLength(expected.length);
  await takeAway();
  await run();
  expect(await open(rule)).toEqual([]);
}

const setTest = (id: string, set: string, params: unknown[] = []) =>
  sql(`update platform.experiments set ${set} where id = $1::uuid`, [id, ...params]);
const END = `state = 'ended', ended_at = now(), outcome = 'stopped', outcome_code = 'by_staff'`;
const unindex = (ids: string[]) =>
  sql('delete from platform.experiment_index where test_id = any($1::uuid[])', [ids]);
const untouch = (ids: string[]) =>
  sql('delete from platform.experiment_touches where test_id = any($1::uuid[])', [ids]);

/** Ends every test of the platform that a case planted. */
const endAll = () => sql(`update platform.experiments set ${END} where kind = $1`, [KIND]);

afterEach(async () => {
  await sql('delete from platform.experiment_touches where kind = $1', [KIND]);
  await sql('delete from platform.experiment_applies where kind = $1', [KIND]);
  await sql('delete from platform.experiment_events where test_id = any($1::uuid[])', [[...mine]]);
  await sql('delete from platform.experiment_index where kind = $1', [KIND]);
  await deletePlatformTests();
});

afterAll(async () => {
  await sql(
    `delete from platform.alerts
      where rule like $1 or split_part(key, ':', 2) = any($2::text[]) and key like 'experiment%'
        and split_part(key, ':', 2) <> $3`,
    [`experiment%_t${SUFFIX}`, [...mine], NIL],
  );
});

const paramsOf = async (rule: AlertRule, id: string, now: Date = NOW) =>
  (await conditions(rule, now)).find((c) => c.key === `${rule.code}:${id}`)?.params;

describe('the rules about tests', () => {
  it('stand in the list of the fleet tick, each with its statement', () => {
    const codes = FLEET_RULES.map((r) => r.code).filter((c) =>
      Object.hasOwn(EXPERIMENT_ALERT_STATEMENTS, c),
    );
    expect(codes).toEqual(Object.keys(EXPERIMENT_ALERT_STATEMENTS));
    expect(codes.some((c) => c.startsWith('experiment_figures'))).toBe(false);
  });

  it('put nothing of a test but ids, times and counts into an alert or an email', async () => {
    const waits = await test({ state: 'waits', winner: 'b', watchedUntil: ago(HOUR) });
    const watched = await test({ state: 'watching', winner: 'b', watchFrom: ago(DAY) });
    await apply(watched, { refused: ago(HOUR) });
    await event(watched, 'worse', ago(HOUR));
    await touch(watched, ago(MINUTE));
    const returned = await test({ state: 'ended', outcome: 'returned', outcomeCode: MARK });
    const alone = await apply(null, { refused: ago(HOUR) });
    const rules = FLEET_RULES.filter((r) => Object.hasOwn(EXPERIMENT_ALERT_STATEMENTS, r.code));
    const run = () => evaluateRules({ rules: rules.map((r) => isolated(r)), now: NOW, deps });
    sent.length = 0;
    await run();
    const rows = await sql<{ key: string }>(
      `select key, code, params::text as params, subject_id from platform.alerts
        where rule like $1 and resolved_at is null`,
      [`experiment%_t${SUFFIX}`],
    );
    expect(rows.map(({ key }) => key.replace(`_t${SUFFIX}`, '')).sort()).toEqual(
      [
        `experiment_waits:${waits}`,
        `experiment_applied:${watched}`,
        `experiment_returned:${returned}`,
        `experiment_worse:${watched}`,
        `experiment_undo_blocked:${watched}`,
        `experiment_undo_blocked:${alone}`,
        `experiment_none_allowed:${watched}`,
        `experiment_watch_silent:${waits}`,
      ].sort(),
    );
    expect(JSON.stringify(rows)).not.toContain(MARK);
    expect(sent).toHaveLength(rows.length);
    for (const id of [waits, watched, returned, alone]) expect(JSON.stringify(sent)).toContain(id);
    expect(JSON.stringify(sent)).not.toContain(MARK);
    await endAll();
    await sql('delete from platform.experiment_applies where kind = $1', [KIND]);
    await untouch([watched]);
    await setTest(returned, `outcome = 'stopped'`);
    await run();
    for (const rule of rules) expect(await open(rule), rule.code).toEqual([]);
  });

  it('look at one tenant when asked to, and always at the platform', async () => {
    const platform = await test({ state: 'waits', winner: 'b' });
    const [waitsA, waitsB] = [await indexed(tenantA, 'waits'), await indexed(tenantB, 'waits')];
    const [usedA, usedB] = [await indexed(tenantA, 'watching'), await indexed(tenantB, 'watching')];
    const back = { outcome: 'returned' };
    const [backA, backB] = [
      await indexed(tenantA, 'ended', back),
      await indexed(tenantB, 'ended', back),
    ];
    for (const [tenantId, id] of [
      [tenantA, usedA],
      [tenantB, usedB],
    ] as const) {
      await touch(id, ago(MINUTE), { tenantId });
      for (const code of ['engine.worse', 'engine.undo_blocked'])
        await touch(id, ago(MINUTE), { tenantId, version: 'b', code });
    }
    await touch(platform, ago(MINUTE));
    const asked = async (rule: AlertRule, tenantIds: string[]) =>
      (await conditions(rule, NOW, tenantIds)).map((c) => c.key).sort();
    const told: [AlertRule, string[], string[]][] = [
      [experimentWaitsRule, [platform, waitsA], [platform, waitsB]],
      [experimentAppliedRule, [usedA], [usedB]],
      [experimentReturnedRule, [backA], [backB]],
      [experimentWorseRule, [usedA], [usedB]],
      [experimentUndoBlockedRule, [usedA], [usedB]],
      [experimentNoneAllowedRule, [platform, usedA], [platform, usedB]],
    ];
    for (const [rule, ofA, ofB] of told) {
      expect(await asked(rule, [tenantA]), rule.code).toEqual(keys(rule, ofA));
      expect(await asked(rule, [tenantB]), rule.code).toEqual(keys(rule, ofB));
      // Without a restriction, as the fleet tick asks.
      const all = (await rule.evaluate({ now: NOW })).map((c) => c.key);
      expect(all, rule.code).toEqual(expect.arrayContaining(keys(rule, [...ofA, ...ofB])));
    }
  });
});

describe('experiment_waits', () => {
  const rule = experimentWaitsRule;

  it('tells of a test that waits, of the platform and of a tenant, until it waits no more', async () => {
    const platform = await test({ state: 'waits', winner: 'b' });
    const tenants = await indexed(tenantA, 'waits');
    expect(await conditions(rule)).toEqual(
      expect.arrayContaining([
        { key: `${rule.code}:${platform}`, subjectId: null, params: { test: platform } },
        {
          key: `${rule.code}:${tenants}`,
          subjectId: null,
          params: { test: tenants, tenantId: tenantA },
        },
      ]),
    );
    await lives(rule, keys(rule, [platform, tenants]), async () => {
      // Staff decided; the tenant was deleted, and its rows with it.
      await setTest(platform, `state = 'watching'`);
      await unindex([tenants]);
    });
  });

  it('says nothing of a test in any other state', async () => {
    await test({ state: 'draft', startedAt: null, intakeUntil: null });
    await test({ state: 'running' });
    await test({ state: 'watching', winner: 'b' });
    await test({ state: 'ended', winner: 'b' });
    for (const state of ['draft', 'running', 'watching', 'ended']) await indexed(tenantA, state);
    expect(await found(rule)).toEqual([]);
  });
});

describe('experiment_applied', () => {
  const rule = experimentAppliedRule;

  it('tells of what the AI or a kind put into use, and of any watched test of a tenant', async () => {
    const byAi = await test({ state: 'watching', winner: 'b' });
    await apply(byAi);
    const byKind = await test({ state: 'watching', winner: 'b', watchedBy: 'kind' });
    await apply(byKind, { by: 'kind' });
    const tenants = await indexed(tenantA, 'watching');
    expect(await paramsOf(rule, byAi)).toEqual({ test: byAi });
    expect(await paramsOf(rule, tenants)).toEqual({ test: tenants, tenantId: tenantA });
    await lives(rule, keys(rule, [byAi, byKind, tenants]), async () => {
      await setTest(byAi, END);
      await setTest(byKind, END);
      await sql(
        `update platform.experiment_index set state = 'ended', outcome = 'applied'
          where test_id = $1::uuid`,
        [tenants],
      );
    });
  });

  it('says who takes back a winner that turns worse: the watch, and staff only what they applied', () => {
    const { body } = alertText(rule.code, { test: NIL });
    expect(body).toContain('so does a winner that turns worse, unless staff put it into use');
  });

  it('says nothing of an apply by staff, of an undone one, and of a test that is not watched', async () => {
    await apply(await test({ state: 'watching', winner: 'b' }), { by: 'staff' });
    await apply(await test({ state: 'watching', winner: 'b' }), { undone: ago(HOUR) });
    await test({ state: 'watching', winner: 'b' });
    // The watch is over and the winner stays in use: the apply stands for ever, the alert does not.
    await apply(await test({ state: 'ended', outcome: 'applied', winner: 'b' }));
    for (const state of ['running', 'waits', 'ended']) await indexed(tenantA, state);
    expect(await found(rule)).toEqual([]);
  });
});

describe('experiment_returned', () => {
  const rule = experimentReturnedRule;
  const returned = { state: 'ended', outcome: 'returned', winner: 'b' } as const;

  it('tells of a return for 7 days and not a millisecond longer', async () => {
    const edge = await test({ ...returned, endedAt: ago(7 * DAY) });
    await test({ ...returned, endedAt: ago(7 * DAY + 1) });
    const of = { outcome: 'returned' };
    const tenants = await indexed(tenantA, 'ended', { ...of, updatedAt: ago(7 * DAY) });
    await indexed(tenantA, 'ended', { ...of, updatedAt: ago(7 * DAY + 1) });
    expect(await paramsOf(rule, edge)).toEqual({ test: edge, at: ago(7 * DAY) });
    expect(await paramsOf(rule, tenants)).toEqual({
      test: tenants,
      tenantId: tenantA,
      at: ago(7 * DAY),
    });
    expect(await found(rule, new Date(NOW.getTime() + 1))).toEqual([]);
    await lives(rule, keys(rule, [edge, tenants]), async () => {
      await setTest(edge, `ended_at = $2::timestamptz`, [ago(8 * DAY)]);
      await unindex([tenants]);
    });
  });

  it('says nothing of any other end, a stop by staff among them', async () => {
    await test({ state: 'ended', outcome: 'stopped', outcomeCode: 'by_staff', winner: 'b' });
    for (const outcome of ['applied', 'no_better', 'undecided', 'declined', 'stopped'] as const) {
      await test({ state: 'ended', outcome });
      await indexed(tenantA, 'ended', { outcome });
    }
    // The return is wanted and not done yet.
    await test({ state: 'watching', winner: 'b', returnWanted: MARK });
    expect(await found(rule)).toEqual([]);
  });
});

describe('experiment_worse', () => {
  const rule = experimentWorseRule;

  it('says what may have been noted: a winner that does worse, or a split nobody can judge', () => {
    // `warn` of `nextMove` has the code `worse:<goal>` or `broken_split`; the alert holds neither.
    const { body } = alertText(rule.code, { test: NIL, at: ago(HOUR) });
    expect(body).toContain('does worse than the previous version');
    expect(body).toContain('not shared out as planned');
  });

  const watching = { state: 'watching', winner: 'b', watchFrom: ago(3 * DAY) } as const;
  const worseOf = { tenantId: tenantA, version: 'b', code: 'engine.worse' };

  it('tells of a winner of the platform that was noted since its watch began', async () => {
    const worse = await test(watching);
    await event(worse, 'worse', ago(3 * DAY));
    expect(await paramsOf(rule, worse)).toEqual({ test: worse, at: ago(3 * DAY) });
    // A second note is no second alert: it moves the time.
    await event(worse, 'worse', ago(HOUR));
    expect(await conditions(rule)).toEqual([
      { key: `${rule.code}:${worse}`, subjectId: null, params: { test: worse, at: ago(HOUR) } },
    ]);
    await lives(rule, keys(rule, [worse]), () => setTest(worse, END));
  });

  it('says nothing of a note before the watch, of another event, and after the watch', async () => {
    const earlier = await test(watching);
    await event(earlier, 'worse', ago(3 * DAY + 1));
    await event(earlier, 'off', ago(DAY));
    await event(await test({ ...watching, state: 'ended' }), 'worse', ago(DAY));
    expect(await found(rule)).toEqual([]);
  });

  it('tells of the winner of a tenant for 24 hours after its watch told it', async () => {
    const tenants = await indexed(tenantA, 'watching');
    await touch(tenants, ago(DAY), worseOf);
    await touch(await indexed(tenantA, 'watching'), ago(DAY + 1), worseOf);
    // A limit that refuses the winner is no figure that turned worse.
    await touch(await indexed(tenantA, 'watching'), ago(MINUTE), { ...worseOf, code: MARK });
    expect(await paramsOf(rule, tenants)).toEqual({
      test: tenants,
      tenantId: tenantA,
      at: ago(DAY),
    });
    // Told again on the next day: the same alert, with the later time.
    await touch(tenants, ago(MINUTE), worseOf);
    expect(await paramsOf(rule, tenants)).toMatchObject({ at: ago(MINUTE) });
    await lives(rule, keys(rule, [tenants]), () => untouch([tenants]));
  });
});

describe('experiment_undo_blocked', () => {
  const rule = experimentUndoBlockedRule;
  const ended = { state: 'ended', outcome: 'stopped', endedAt: ago(DAY) } as const;
  const blocked = { ...ended, outcomeCode: 'undo_blocked' } as const;

  it('tells for 7 days of an undo that was refused, however old the apply is', async () => {
    const edge = await test(blocked);
    await apply(edge, { refused: ago(7 * DAY), at: ago(400 * DAY) });
    await apply(await test(blocked), { refused: ago(7 * DAY + 1) });
    // Never refused.
    await apply(await test({ state: 'watching', winner: 'b' }));
    expect(await conditions(rule)).toEqual([
      { key: `${rule.code}:${edge}`, subjectId: null, params: { test: edge, at: ago(7 * DAY) } },
    ]);
    // The undo worked after all.
    await lives(rule, keys(rule, [edge]), () =>
      sql(
        `update platform.experiment_applies set undone_at = now(), undone_by = 'watch'
          where test_id = $1::uuid`,
        [edge],
      ),
    );
  });

  it('names the apply when it belongs to no test', async () => {
    const alone = await apply(null, { refused: ago(DAY) });
    expect(await conditions(rule)).toEqual([
      {
        key: `${rule.code}:${alone}`,
        subjectId: null,
        code: `${rule.code}_no_test`,
        params: { apply: alone, at: ago(DAY) },
      },
    ]);
    await lives(rule, keys(rule, [alone]), () =>
      sql('delete from platform.experiment_applies where id = $1::uuid', [alone]),
    );
  });

  it('tells of one of a tenant too, whose watch counts it for version `a`, and of nothing else', async () => {
    const id = await indexed(tenantA, 'ended', { outcome: 'stopped' });
    await touch(id, ago(MINUTE), { tenantId: tenantA, version: 'a', code: 'engine.undo_blocked' });
    expect(await paramsOf(rule, id)).toEqual({ test: id, tenantId: tenantA, at: ago(MINUTE) });
    // Version `a` refused by a limit would be an act that nobody could do.
    expect(await found(experimentNoneAllowedRule)).toEqual([]);
    await lives(rule, keys(rule, [id]), () => untouch([id]));
  });

  it('tells of a winner that was not put into use, because something else is in use by now', async () => {
    const changed = await test({ ...ended, outcomeCode: 'changed_since', endedAt: ago(7 * DAY) });
    await test({ ...ended, outcomeCode: 'changed_since', endedAt: ago(7 * DAY + 1) });
    await test({ ...ended, outcomeCode: 'by_staff' });
    expect(await paramsOf(rule, changed)).toEqual({ test: changed, at: ago(7 * DAY) });
    await lives(rule, keys(rule, [changed]), () =>
      setTest(changed, `ended_at = $2::timestamptz`, [ago(8 * DAY)]),
    );
  });

  it('tells once of a test for which both hold', async () => {
    const both = await test({ ...ended, outcomeCode: 'changed_since' });
    await apply(both, { refused: ago(HOUR) });
    expect((await conditions(rule)).map((c) => c.params)).toEqual([{ test: both, at: ago(HOUR) }]);
    // The refusal is too old, the end is not: the alert goes on, by the other reason.
    await sql(
      `update platform.experiment_applies set undo_refused_at = $2::timestamptz
        where test_id = $1::uuid`,
      [both, ago(8 * DAY)],
    );
    expect((await conditions(rule)).map((c) => c.params)).toEqual([{ test: both, at: ago(DAY) }]);
  });

  it('tells for 7 days of an undo that the watch of a tenant told', async () => {
    const told = { tenantId: tenantA, version: 'b', code: 'engine.undo_blocked' };
    const tenants = await indexed(tenantA, 'ended', { outcome: 'stopped' });
    await touch(tenants, ago(7 * DAY), told);
    await touch(own(), ago(7 * DAY + 1), told);
    await touch(own(), ago(MINUTE), { ...told, code: 'engine.worse' });
    expect(await paramsOf(rule, tenants)).toEqual({
      test: tenants,
      tenantId: tenantA,
      at: ago(7 * DAY),
    });
    await lives(rule, keys(rule, [tenants]), () => untouch([tenants]));
  });
});

describe('experiment_none_allowed', () => {
  const rule = experimentNoneAllowedRule;

  it('tells of a test that runs, for which nothing was given out', async () => {
    const running = await test({ state: 'running' });
    await touch(running, ago(HOUR), { count: 2 });
    await touch(running, ago(MINUTE), { code: `${MARK}2`, count: 3 });
    // One alert, whatever number of limits refused.
    expect(await conditions(rule)).toEqual([
      {
        key: `${rule.code}:${running}`,
        subjectId: null,
        params: { test: running, count: 5, at: ago(MINUTE) },
      },
    ]);
    await lives(rule, keys(rule, [running]), () => untouch([running]));
  });

  it('tells of a watched test of a tenant, whose winner stands in', async () => {
    const watched = await indexed(tenantA, 'watching');
    await touch(watched, ago(MINUTE), { tenantId: tenantA });
    const [condition] = await conditions(rule);
    expect(condition?.params).toEqual({
      test: watched,
      tenantId: tenantA,
      count: 1,
      at: ago(MINUTE),
    });
    // The tables cannot tell this case from the one before: one text says both.
    const { body } = alertText(rule.code, condition?.params ?? {});
    expect(body).toContain('nothing was given out');
    expect(body).toContain('the winner stands in');
    expect(body).toContain('Change the list of limits');
    await lives(rule, keys(rule, [watched]), () => untouch([watched]));
  });

  it('tells of an act without a test, by the id it was counted under', async () => {
    await touch(tenantB, ago(MINUTE), { tenantId: tenantB });
    await touch(NIL, ago(MINUTE));
    expect(await paramsOf(rule, tenantB)).toMatchObject({ test: tenantB, tenantId: tenantB });
    expect(await paramsOf(rule, NIL)).toEqual({ test: NIL, count: 1, at: ago(MINUTE) });
    await lives(rule, keys(rule, [tenantB, NIL]), () => untouch([tenantB, NIL]));
  });

  it('says nothing after an hour, of a challenger, and of what the engine told', async () => {
    await touch(own(), ago(HOUR + 1));
    await touch(own(), ago(MINUTE), { version: 'b' });
    for (const code of ['engine.worse', 'engine.undo_blocked', 'engine.other'])
      await touch(own(), ago(MINUTE), { code, tenantId: tenantA });
    expect(await found(rule)).toEqual([]);
  });
});

describe('experiment_watch_silent', () => {
  const rule = experimentWatchSilentRule;
  const after = (minutes: number) => new Date(NOW.getTime() + minutes * MINUTE);

  it('tells of an open test whose confirmation ran out, in every open state', async () => {
    const past = { winner: 'b', watchedUntil: ago(1) } as const;
    const silent = [
      await test({ ...past, state: 'running', winner: null }),
      await test({ ...past, state: 'waits' }),
      await test({ ...past, state: 'watching' }),
    ];
    // Confirmed up to this very moment.
    await test({ state: 'running', watchedUntil: ago(0) });
    expect(await paramsOf(rule, silent[0] as string)).toEqual({ test: silent[0], at: ago(1) });
    await lives(rule, keys(rule, silent), () =>
      sql(
        `update platform.experiments set watched_until = $2::timestamptz
          where id = any($1::uuid[])`,
        [silent, watchedUntil('platform', NOW)],
      ),
    );
  });

  it('gives a test that was never confirmed 5 minutes from its start', async () => {
    const startedAt = ago(5 * MINUTE + 1);
    const never = await test({ state: 'running', watchedUntil: null, startedAt });
    await test({ state: 'running', watchedUntil: null, startedAt: ago(5 * MINUTE) });
    expect(await conditions(rule)).toEqual([
      { key: `${rule.code}:${never}`, subjectId: null, params: { test: never, at: startedAt } },
    ]);
    await lives(rule, keys(rule, [never]), () => setTest(never, END));
  });

  it('is what staff hear of a winner that a limit stops at the apply: not at 59 minutes, at 61', async () => {
    // Confirmed last at NOW: from then on the tick cannot get past it.
    const until = watchedUntil('platform', NOW);
    const stuck = await test({ state: 'running', watchedUntil: until });
    expect(await found(rule, after(59))).toEqual([]);
    expect(await found(rule, after(60))).toEqual([]);
    expect(await paramsOf(rule, stuck, after(61))).toEqual({ test: stuck, at: until });
    const { body } = alertText(rule.code, { test: stuck, at: String(until) });
    expect(body).toContain('the watch does not run');
    expect(body).toContain('cannot get past this one test');
    expect(body).toContain('everybody has the old version');
    await lives(rule, keys(rule, [stuck]), () => setTest(stuck, END), after(61));
  });

  it('says nothing of a draft, an ended test, one its kind watches, or a tenant', async () => {
    const old = { watchedUntil: ago(HOUR) };
    await test({ state: 'draft', startedAt: null, intakeUntil: null, watchedUntil: null });
    await test({ ...old, state: 'ended' });
    await test({ ...old, state: 'running', watchedBy: 'kind' });
    await indexed(tenantA, 'running', { updatedAt: ago(30 * DAY) });
    expect(await found(rule)).toEqual([]);
  });
});

/**
 * 20,000 tests of the platform and as many of tenants, and 10,000 touches. The ended tests are those of many
 * years; of the open ones there is one for each thing that is tested, so they stay few.
 */
const VOLUME: readonly string[] = [
  `insert into platform.experiments
     (id, kind, subject, name, delivery, watched_by, state, versions, stages, goals, min_days,
      max_days, origin, started_at, intake_until, watched_until, ended_at, outcome, outcome_code)
   select gen_random_uuid(), 'volume.kind', 's' || n, 'n', 'drawn', 'engine',
          case when n % 500 = 0 then 'running' when n % 500 = 1 then 'waits'
               when n % 500 = 2 then 'watching' else 'ended' end,
          '[{"key":"a"},{"key":"b"}]', '[{"no":1}]', '[{}]', 14, 60, 'kind',
          t - interval '30 days', t,
          t + interval '1 hour',
          case when n % 500 > 2 then t end,
          case when n % 500 > 2 then case when n % 7 = 0 then 'returned' else 'stopped' end end,
          case when n % 500 > 2 and n % 9 = 0 then 'changed_since' end
     from (select n, $1::timestamptz - n * interval '1 day' as t from generate_series(1, 20000) n) g`,
  `insert into platform.experiment_applies
     (id, test_id, kind, subject, version, before, after, by, reason, at, undo_refused_at, undo_code)
   select gen_random_uuid(), e.id, e.kind, e.subject, 'b', '{}', '{}', 'ai', 'r', e.started_at,
          case when e.subject like '%3' then e.started_at end,
          case when e.subject like '%3' then 'c' end
     from platform.experiments e where e.kind = 'volume.kind'`,
  `insert into platform.experiment_events (id, test_id, event, detail, origin, at)
   select gen_random_uuid(), e.id, case when n = 1 then 'worse' else 'stage' end, '{}', 'watch',
          e.started_at
     from platform.experiments e cross join generate_series(1, 5) n where e.kind = 'volume.kind'`,
  `insert into platform.experiment_index (tenant_id, test_id, kind, state, outcome, rev, updated_at)
   select gen_random_uuid(), gen_random_uuid(), 'volume.kind',
          case when n % 500 = 0 then 'waits' when n % 500 = 1 then 'watching' else 'ended' end,
          case when n % 500 > 1 then 'returned' end, 2, $1::timestamptz - n * interval '1 day'
     from generate_series(1, 20000) n`,
  `insert into platform.experiment_touches
     (kind, test_id, version, code, day, tenant_id, count, last_at)
   select 'volume.kind', gen_random_uuid(), 'a',
          case when n % 10 = 0 then 'engine.worse' when n % 10 = 1 then 'engine.undo_blocked'
               else 'c' end,
          (t at time zone 'UTC')::date, gen_random_uuid(), 1, t
     from (select n, $1::timestamptz - n * interval '1 hour' as t
             from generate_series(1, 10000) n) g`,
];

const statementOf = (code: string) => {
  const statement = EXPERIMENT_ALERT_STATEMENTS[code];
  if (!statement) throw new Error(`no rule ${code}`);
  return statement;
};

/** The indexes by which the statement of each rule finds its rows. */
const INDEXES: Record<string, string[]> = {
  experiment_waits: ['experiments_open_idx', 'experiment_index_open_idx'],
  experiment_applied: ['experiments_open_idx', 'experiment_index_open_idx'],
  experiment_returned: ['experiments_ended_idx', 'experiment_index_list_idx'],
  experiment_worse: [
    'experiments_open_idx',
    'experiment_events_test_idx',
    'experiment_touches_last_idx',
  ],
  experiment_undo_blocked: [
    'experiment_applies_refused_idx',
    'experiments_ended_idx',
    'experiment_touches_last_idx',
  ],
  experiment_none_allowed: ['experiment_touches_last_idx'],
  experiment_watch_silent: ['experiments_open_idx'],
};
/** These hold the open tests alone, so a statement may read them from one end to the other. */
const OF_OPEN_TESTS = ['experiments_open_idx', 'experiment_index_open_idx'];
const TABLES = [
  ...['experiments', 'experiment_applies', 'experiment_events', 'experiment_index'],
  'experiment_touches',
];

/**
 * Empty copies of the tables with the indexes the migrations made, under the same names, in the temporary
 * schema of the transaction. The tables themselves are shared by every test file: what those leave and
 * roll back stays in the indexes as empty pages, which the planner counts, so a small index of open tests
 * can look dearer than the whole table. In a copy the plan hangs on the statement, the indexes and the rows
 * of the case alone.
 */
async function copyTables(c: { query(text: string, params?: unknown[]): Promise<unknown[]> }) {
  for (const table of TABLES) {
    await c.query(
      `create temp table ${table} (like platform.${table} including all excluding indexes) on commit drop`,
    );
    const indexes = (await c.query(
      `select indexdef from pg_indexes where schemaname = 'platform' and tablename = $1`,
      [table],
    )) as { indexdef: string }[];
    expect(indexes.length, table).toBeGreaterThan(0);
    for (const { indexdef } of indexes) {
      expect(indexdef).toContain(` ON platform.${table} `);
      await c.query(indexdef.replace(' ON platform.', ' ON pg_temp.'));
    }
  }
}
/** The same statement over the copies. */
const overCopies = (text: string): string => text.replaceAll('platform.', 'pg_temp.');

interface PlanNode {
  'Node Type': string;
  'Index Name'?: string;
  'Index Cond'?: string;
  'Relation Name'?: string;
  Plans?: PlanNode[];
}
const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** What of a plan reads a whole table: row by row, or by an index that is asked for nothing. */
const wholeReads = (nodes: readonly PlanNode[]): string[] =>
  nodes.flatMap((node) => {
    const { 'Node Type': type, 'Index Name': index } = node;
    if (type === 'Seq Scan') return [`${type} on ${node['Relation Name']}`];
    const isAsked = index === undefined || node['Index Cond'] !== undefined;
    return isAsked || OF_OPEN_TESTS.includes(index) ? [] : [`${type} using ${index}`];
  });

describe('the statements of the rules', () => {
  it('use an index over 20,000 tests and 10,000 touches, and read no table whole', async () => {
    const base = new Date(`${YEAR}-01-01T00:00:00.000Z`);
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await copyTables(c);
        for (const text of VOLUME)
          await c.query(overCopies(text), text.includes('$1') ? [base.toISOString()] : []);
        for (const table of TABLES) await c.query(`analyze pg_temp.${table}`);
        expect(Object.keys(INDEXES)).toEqual(Object.keys(EXPERIMENT_ALERT_STATEMENTS));
        // By the planner as it stands: no way is closed to it.
        for (const [code, indexes] of Object.entries(INDEXES)) {
          const { text, values } = statementOf(code)({ now: base });
          const [row] = await c.query<{ 'QUERY PLAN': [{ Plan: PlanNode }] }>(
            `explain (format json) ${overCopies(text)}`,
            values,
          );
          const nodes = nodesOf(
            (row as { 'QUERY PLAN': [{ Plan: PlanNode }] })['QUERY PLAN'][0].Plan,
          );
          expect(wholeReads(nodes), code).toEqual([]);
          const used = nodes.flatMap((node) => node['Index Name'] ?? []);
          expect(used, code).toEqual(expect.arrayContaining(indexes));
        }
      } finally {
        await c.query('rollback');
      }
    });
  }, 60_000);

  it('answer 200 rows at most, those with the lowest ids', async () => {
    await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      try {
        await c.query(
          `insert into platform.experiment_index (tenant_id, test_id, kind, state, rev, updated_at)
           select gen_random_uuid(), gen_random_uuid(), 'volume.kind', s.state, 2, $1::timestamptz
             from generate_series(1, 250), (values ('waits'), ('watching')) s(state)`,
          [NOW.toISOString()],
        );
        await c.query(
          `insert into platform.experiment_touches
             (kind, test_id, version, code, day, tenant_id, count, last_at)
           select 'volume.kind', gen_random_uuid(), 'a', c.code, $1::date, gen_random_uuid(), 1,
                  $2::timestamptz
             from generate_series(1, 250),
                  (values ('c'), ('engine.worse'), ('engine.undo_blocked')) c(code)`,
          [NOW.toISOString().slice(0, 10), NOW.toISOString()],
        );
        const lowest = async (from: string) =>
          (
            await c.query<{ id: string }>(
              `select test_id::text as id from ${from} order by test_id limit 200`,
            )
          ).map(({ id }) => id);
        const answers = async (code: string) => {
          const { text, values } = statementOf(code)({ now: NOW });
          return (await c.query<{ id: string }>(text, values)).map(({ id }) => id);
        };
        const touched = (code: string) =>
          `platform.experiment_touches where kind = 'volume.kind' and code = '${code}'`;
        for (const [code, from] of [
          ['experiment_worse', touched('engine.worse')],
          ['experiment_undo_blocked', touched('engine.undo_blocked')],
          ['experiment_none_allowed', touched('c')],
        ] as const)
          expect(await answers(code), code).toEqual(await lowest(from));
        for (const code of ['experiment_waits', 'experiment_applied']) {
          const ids = await answers(code);
          expect(ids, code).toHaveLength(200);
          expect(ids, code).toEqual(ids.toSorted());
        }
      } finally {
        await c.query('rollback');
      }
    });
  });
});
