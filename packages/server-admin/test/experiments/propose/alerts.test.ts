// The two alerts about what the AI proposes (TAB4S07a). Their platform rows are shared by the whole
// database, so the file holds the lock of track TAB4, works in months of 2009, and opens its alerts
// under rules of its own name: a fleet tick of another file would resolve those of the real ones.
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EXPERIMENT_AI_MONTH_RULE,
  EXPERIMENT_PROPOSAL_WAITS_RULE,
} from '../../../src/experiments/propose/alerts.ts';
import type { Proposal } from '../../../src/experiments/propose/home.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { FLEET_RULES } from '../../../src/fleet/alert-rules.ts';
import { type AlertRule, evaluateRules } from '../../../src/fleet/alerts.ts';
import en from '../../../src/fleet/locales/en.json' with { type: 'json' };
import { alertText } from '../../../src/fleet/text.ts';
import { holdAiSettings } from './ai-settings-lock.ts';
import { KIND, useStoreKinds, written } from './store-kinds.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const MARK = `mark${SUFFIX}`;
const NOW = new Date('2009-05-07T23:30:00.000Z');
const NOTHING = { opened: 0, updated: 0, resolved: 0, emailed: 0 };
const home = platformHome();

const sql = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

let release: (() => Promise<void>) | undefined;
let undoKinds: (() => void) | undefined;
const codes: string[] = [];
beforeAll(async () => {
  undoKinds = useStoreKinds();
  release = await holdAiSettings();
}, 600_000);
afterAll(async () => {
  await sql('delete from platform.alerts where rule = any($1::text[])', [codes]);
  await release?.();
  undoKinds?.();
});

/** `rule` under a name of this file, for the conditions `mine` takes; and what it has open. */
function ownRule(rule: AlertRule, mine: (key: string) => boolean = () => true) {
  const code = `${rule.code}_${SUFFIX}`;
  codes.push(code);
  const own: AlertRule = {
    ...rule,
    code,
    evaluate: async (ctx) =>
      (await rule.evaluate(ctx))
        .filter((c) => mine(c.key))
        .map((c) => ({ ...c, code: rule.code, key: c.key.replace(rule.code, code) })),
  };
  return {
    // An address is given: an `info` alert writes no mail all the same.
    run: (now: Date) =>
      evaluateRules({ rules: [own], now, deps: { env: { ALERT_EMAILS: `${MARK}@example.test` } } }),
    open: async () =>
      (
        await sql<{ key: string; severity: string; subject_id: string | null; params: unknown }>(
          `select key, severity, subject_id, params from platform.alerts
            where rule = $1 and resolved_at is null order by key`,
          [code],
        )
      ).map((row) => ({ ...row, key: row.key.replace(code, rule.code) })),
  };
}

/** A proposal with the mark in its subject, its version and its reason, as far as `written`. */
async function proposal(): Promise<Proposal> {
  const subject = { kind: KIND, subject: `${MARK}-${newId()}` };
  await home.addDue([subject], NOW);
  const held = await home.begin(subject, newId(), NOW);
  if (typeof held === 'string') throw new Error(held);
  const saved = written({ words: `${MARK} ${newId()}` }, { reason: MARK });
  return (await home.finish(held, saved, NOW)) as Proposal;
}

describe('experiment_proposal_waits', () => {
  it('opens for each waiting proposal, stays one, and resolves when it waits no more', async () => {
    const [one, two, never] = [await proposal(), await proposal(), await proposal()];
    const ids = [one.id, two.id, never.id];
    const { run, open } = ownRule(EXPERIMENT_PROPOSAL_WAITS_RULE, (key) =>
      ids.some((id) => key.endsWith(id)),
    );
    expect(await run(NOW)).toEqual(NOTHING);

    const wait = async (row: Proposal, since: Date) =>
      (await home.move(
        row.id,
        row.rev,
        { state: 'waits', testId: newId(), testRev: 1 },
        since,
      )) as Proposal;
    // The day is one of UTC.
    const first = await wait(one, NOW);
    const second = await wait(two, new Date(NOW.getTime() + 3_600_000));
    const alert = (id: string, day: string) => ({
      key: `experiment_proposal_waits:${id}`,
      severity: 'info',
      subject_id: null,
      params: { proposalId: id, day },
    });
    const both = [alert(one.id, '2009-05-07'), alert(two.id, '2009-05-08')].sort((a, b) =>
      a.key < b.key ? -1 : 1,
    );
    expect(await run(NOW)).toEqual({ ...NOTHING, opened: 2 });
    expect(await open()).toEqual(both);
    expect(await run(new Date(NOW.getTime() + 86_400_000))).toEqual({ ...NOTHING, updated: 2 });
    expect(await open()).toEqual(both);

    await home.move(first.id, first.rev, { state: 'declined', decidedBy: newId() }, NOW);
    expect(await run(NOW)).toEqual({ ...NOTHING, updated: 1, resolved: 1 });
    expect(await open()).toEqual([alert(two.id, '2009-05-08')]);
    await home.move(second.id, second.rev, { state: 'started' }, NOW);
    expect(await run(NOW)).toEqual({ ...NOTHING, resolved: 1 });
    // Nothing of what was proposed is in any of the rows.
    expect(
      await sql('select 1 from platform.alerts a where a::text like $1', [`%${MARK}%`]),
    ).toEqual([]);
  });
});

describe('experiment_ai_month', () => {
  const spend = (month: string, microUsd: number) =>
    sql(
      `insert into platform.experiment_ai_use (month, kind, scope, calls, cost_micro_usd)
       values ($1, $2, 'platform', 1, $3::bigint)
       on conflict (month, kind) do update set cost_micro_usd = excluded.cost_micro_usd`,
      [month, `month.k${SUFFIX}`, microUsd],
    );

  it('opens while the month has no room for one more dollar, stays one, and resolves', async () => {
    const { run, open } = ownRule(EXPERIMENT_AI_MONTH_RULE);
    const last = new Date('2009-07-31T23:59:59.000Z');
    // 50 dollars a month: with 49 used the last question still fits.
    await spend('2009-07', 49_000_000);
    expect(await run(last)).toEqual(NOTHING);
    await spend('2009-07', 49_000_001);
    expect(await run(last)).toEqual({ ...NOTHING, opened: 1 });
    expect(await open()).toEqual([
      {
        key: 'experiment_ai_month:2009-07',
        severity: 'info',
        subject_id: null,
        params: { month: '2009-07' },
      },
    ]);
    expect(await run(last)).toEqual({ ...NOTHING, updated: 1 });
    // The next month has its own amount.
    expect(await run(new Date(last.getTime() + 1_000))).toEqual({ ...NOTHING, resolved: 1 });
    expect(await open()).toEqual([]);

    // A greater amount makes room in the same month.
    expect(await run(last)).toEqual({ ...NOTHING, opened: 1 });
    await sql('update platform.experiment_ai_settings set month_most_micro_usd = 60000000');
    expect(await run(last)).toEqual({ ...NOTHING, resolved: 1 });
  });
});

it('both are rules of the fleet, with a text for the staff that names only their params', () => {
  for (const rule of [EXPERIMENT_PROPOSAL_WAITS_RULE, EXPERIMENT_AI_MONTH_RULE]) {
    expect(FLEET_RULES).toContain(rule);
    expect(Object.keys(en.alerts)).toContain(rule.code);
    expect(rule).toMatchObject({ severity: 'info', subjectKind: 'platform' });
  }
  const id = newId();
  const waits = alertText('experiment_proposal_waits', { proposalId: id, day: '2009-05-07' });
  expect(waits.body).toContain(id);
  expect(waits.body).toContain('2009-05-07');
  const month = alertText('experiment_ai_month', { month: '2009-07' });
  expect(month.title).toContain('2009-07');
  for (const { title, body } of [waits, month]) {
    expect(`${title} ${body}`).not.toMatch(/\{\{|no description/);
  }
});
