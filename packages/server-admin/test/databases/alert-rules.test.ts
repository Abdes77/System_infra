// TS6DS11c: the alerts `database_move_failed` and `database_capacity` (`databases/alert-rules.ts`,
// Q30.62). The platform is a scratch database of this file: a move in a working state in the shared
// one makes the owner tools of other test files refuse. Every case has its own tenant and databases.
import { readFileSync } from 'node:fs';
import type { MoveState } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DATABASE_CAPACITY_RULE,
  DATABASE_MOVE_FAILED_RULE,
  DATABASE_RULES,
  MOVE_ERROR_CODES,
} from '../../src/databases/alert-rules.ts';
import { DATABASE_LAST_OPEN_RULE } from '../../src/fleet/alert-rules.ts';
import { type AlertDeps, type AlertRule, evaluateRules } from '../../src/fleet/alerts.ts';
import en from '../../src/fleet/locales/en.json' with { type: 'json' };
import { alertText } from '../../src/fleet/text.ts';
import {
  createScratchPlatform,
  SCRATCH_TIMEOUT_MS,
  type ScratchPlatform,
} from '../staff-roles/scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());

const NOW = new Date('2026-12-30T12:00:00.000Z');
const MINUTE = 60_000;
const DAY = 86_400_000;
const ADDRESSES = ['one@example.test', 'two@example.test'];

let scratch: ScratchPlatform;
let n = 0;
let from: string;
let to: string;
let sent: string[];
const deps: AlertDeps = {
  env: { ALERT_EMAILS: ADDRESSES.join(',') },
  send: (async ({ to: address }: { to: string }) => {
    sent.push(address);
  }) as unknown as NonNullable<AlertDeps['send']>,
};

const sql = (text: string, params: readonly unknown[] = []) => scratch.admin.query(text, params);
/** As the migrator: the staff role sets only some columns of `platform.databases` (migration 3013). */
const asMigrator = (text: string, params: unknown[]) =>
  withConn('migrator', 'platform', (c) => c.query(text, params), scratch.env);

beforeAll(async () => {
  scratch = createScratchPlatform('dbalerts');
  for (const [name, value] of Object.entries(scratch.env)) vi.stubEnv(name, value);
  await sql(`insert into platform.plans (key, name) values ('dbalerts', '{"en":"c"}'::jsonb)`);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  scratch?.drop();
  vi.resetModules();
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  n += 1;
  sent = [];
  from = await database('from');
  to = await database('to');
});

async function database(name: string, set = {}): Promise<string> {
  const row = { kind: 'shared', max_tenants: 10, max_bytes: 1_000, accepts_new: true, ...set };
  const id = `${name}${n}`;
  await asMigrator(
    `insert into platform.databases (id, region, kind, max_tenants, max_bytes, accepts_new)
     values ($1, $2, $3, $4, $5::bigint, $6)`,
    [id, `region${n}`, row.kind, row.max_tenants, row.max_bytes, row.accepts_new],
  );
  return id;
}

async function tenant(databaseId: string, status = 'active'): Promise<string> {
  const id = newId();
  await sql(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     select $1::uuid, 'c', $2, $3, region, id, 'dbalerts' from platform.databases where id = $4`,
    [id, `c-${id.slice(-20)}`, status, databaseId],
  );
  return id;
}

interface Planted {
  moveId: string;
  tenantId: string;
}

/** A move of a new tenant whose row was written `ageMs` before NOW. */
async function move(
  state: MoveState,
  {
    error = null,
    stats = {},
    ageMs = 0,
  }: { error?: string | null; stats?: object; ageMs?: number },
): Promise<Planted> {
  const tenantId = await tenant(from);
  const moveId = newId();
  await sql(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, state, window_at, reason, error, stats,
        created_at, updated_at)
     values ($1::uuid, $2::uuid, $3, $4, $5, $8::timestamptz, 'a test', $6, $7::text::jsonb,
             $8::timestamptz, $8::timestamptz)`,
    [
      moveId,
      tenantId,
      from,
      to,
      state,
      error,
      JSON.stringify(stats),
      new Date(NOW.getTime() - ageMs).toISOString(),
    ],
  );
  return { moveId, tenantId };
}

const conditionsOf = (rule: AlertRule) => rule.evaluate({ now: NOW, databaseIds: [from, to] });
/** The code shown of the only move of the case; null without an alert. */
async function codeNow(): Promise<unknown> {
  const found = await conditionsOf(DATABASE_MOVE_FAILED_RULE);
  expect(found.length).toBeLessThanOrEqual(1);
  return found[0]?.params.code ?? null;
}
const evaluate = (rule: AlertRule) =>
  evaluateRules({ rules: [rule], now: NOW, databaseIds: [from, to], deps });
const open = async (rule: AlertRule): Promise<string[]> =>
  (
    await sql(
      `select key from platform.alerts
        where rule = $1 and resolved_at is null and subject_id = any($2::text[]) order by key`,
      [rule.code, [from, to]],
    )
  ).map((row) => String(row.key));

function expectText(rule: AlertRule, params: Record<string, string | number>): string {
  const { title, body } = alertText(rule.code, params);
  expect(`${title} ${body}`).not.toContain('{{');
  for (const value of Object.values(params)) expect(`${title} ${body}`).toContain(String(value));
  return body;
}

it('have the codes, severities, subjects and intervals', () => {
  expect(DATABASE_RULES.map((r) => [r.code, r.severity, r.subjectKind, r.everySeconds])).toEqual([
    ['database_move_failed', 'critical', 'database', 300],
    ['database_capacity', 'warning', 'database', 3600],
  ]);
});

describe('database_move_failed', () => {
  it('names a failed move for 7 days, with its key, its params and one mail per address', async () => {
    const { moveId, tenantId } = await move('failed', { error: 'columns_differ', ageMs: 7 * DAY });
    const params = { moveId, tenantId, fromId: from, toId: to, code: 'columns_differ' };
    expect(await conditionsOf(DATABASE_MOVE_FAILED_RULE)).toEqual([
      { key: `database_move_failed:${moveId}`, subjectId: from, params },
    ]);
    expectText(DATABASE_MOVE_FAILED_RULE, params);
    await evaluate(DATABASE_MOVE_FAILED_RULE);
    await evaluate(DATABASE_MOVE_FAILED_RULE);
    expect(sent.sort()).toEqual(ADDRESSES);
    expect(await open(DATABASE_MOVE_FAILED_RULE)).toEqual([`database_move_failed:${moveId}`]);

    await sql(
      `update platform.tenant_moves set updated_at = updated_at - interval '1 ms' where id = $1`,
      [moveId],
    );
    await evaluate(DATABASE_MOVE_FAILED_RULE);
    expect(await open(DATABASE_MOVE_FAILED_RULE)).toEqual([]);
  });

  it('is over for a failed move once its tenant has a later one', async () => {
    const { tenantId } = await move('failed', { error: 'columns_differ', ageMs: DAY });
    expect(await codeNow()).toBe('columns_differ');
    await sql(
      `insert into platform.tenant_moves
         (id, tenant_id, from_database_id, to_database_id, window_at, reason, created_at)
       values ($1::uuid, $2::uuid, $3, $4, now(), 'a test', $5::timestamptz)`,
      [newId(), tenantId, from, to, NOW.toISOString()],
    );
    expect(await codeNow()).toBeNull();
  });

  it.each<[string, string]>([
    ['window_missed', 'window_missed'],
    ['notice_missing', 'notice_missing'],
    ['archive_run_open', 'archive_run_open'],
    // Several codes: the first one known. An SQLSTATE and the code of a hook are no code of the list.
    ['a_hook, not_hosted, own_id_differs', 'not_hosted'],
    ['23505', 'other'],
  ])('names an open move with the error %s, as %s, however fresh', async (error, code) => {
    await move('ready', { error });
    expect(await codeNow()).toBe(code);
  });

  it('is silent about an open move that goes on, and about one that ended', async () => {
    for (const state of ['scheduled', 'copying', 'ready', 'cleaning', 'done', 'aborted'] as const) {
      await move(state, { ageMs: 30 * DAY });
    }
    await move('done', { error: 'unexpected' });
    // What a move ends with that is given up because its tenant was closed.
    await move('aborted', { error: 'tenant_closed' });
    await move('switched', { stats: { sourceMoved: true, queueRebuilt: true }, ageMs: DAY });
    expect(await conditionsOf(DATABASE_MOVE_FAILED_RULE)).toEqual([]);
  });

  it.each<[MoveState, object]>([
    ['read_only', {}],
    ['verifying', {}],
    ['switching', {}],
    ['switched', {}],
    ['switched', { sourceMoved: true }],
    ['switched', { queueRebuilt: true }],
  ])('names a runner that is gone in %s with %j after 5 minutes', async (state, stats) => {
    const { moveId } = await move(state, { stats, ageMs: 5 * MINUTE });
    expect(await codeNow()).toBeNull();
    const older = (error: string | null) =>
      sql(
        `update platform.tenant_moves set error = $2, updated_at = $3::timestamptz where id = $1`,
        [moveId, error, new Date(NOW.getTime() - 5 * MINUTE - 1).toISOString()],
      );
    await older(null);
    expect(await codeNow()).toBe('runner_gone');
    await older('connection_lost');
    expect(await codeNow()).toBe('runner_gone');
    // Nothing but a person ends these.
    for (const code of ['route_differs', 'not_hosted']) {
      await older(code);
      expect(await codeNow()).toBe(code);
    }
  });

  it('is over when the move has a new time, is cancelled or goes on', async () => {
    const { moveId } = await move('ready', { error: 'window_missed' });
    const key = `database_move_failed:${moveId}`;
    const after = async (set: string) => {
      await sql(`update platform.tenant_moves set ${set} where id = $1`, [moveId]);
      await evaluate(DATABASE_MOVE_FAILED_RULE);
      return open(DATABASE_MOVE_FAILED_RULE);
    };
    expect(await after(`error = 'window_missed'`)).toEqual([key]);
    // As `rescheduleTenantMove` stores it.
    expect(await after(`error = null, window_at = now()`)).toEqual([]);
    expect(await after(`error = 'verify_failed'`)).toEqual([key]);
    expect(await after(`error = null, state = 'aborted'`)).toEqual([]);
    const gone = `state = 'switching', updated_at = timestamptz '${NOW.toISOString()}'`;
    expect(await after(`${gone} - interval '6 minutes'`)).toEqual([key]);
    expect(await after(gone)).toEqual([]);
  });

  it('says for each kind of code what to do', () => {
    const id = newId();
    const body = expectText(DATABASE_MOVE_FAILED_RULE, {
      moveId: id,
      tenantId: newId(),
      fromId: 'a',
      toId: 'b',
      code: 'runner_gone',
    });
    const about = (code: string) => {
      const start = body.indexOf(code, body.indexOf('list --open'));
      expect(start, code).toBeGreaterThan(0);
      return body.slice(start);
    };
    expect(about('runner_gone:')).toMatch(/^[^:]*:[^:]*cannot save.*pnpm db:move run --id/);
    expect(about('route_differs, not_hosted:')).toMatch(/^[^:]*:[^:]*A person has to look/);
    expect(about('window_missed, notice_missing:')).toMatch(/^[^:]*:[^:]*needs a new time/);
    expect(about('lives_here, tenant_unknown, state_differs, own_id_differs:')).toMatch(
      /^[^:]*:[^:]*Nothing was deleted, and a person has to look/,
    );
    const named = [
      ...en.alerts.database_move_failed.body.matchAll(/\. ([a-z_]+(?:, [a-z_]+)*):(?= )/g),
    ].flatMap(([, codes]) => (codes?.trim() ?? '').split(', '));
    expect(named.length).toBeGreaterThan(10);
    for (const code of named) expect(MOVE_ERROR_CODES).toContain(code);
  });

  it('knows the codes of the checks, of the purge and of the watch', () => {
    const read = (path: string) =>
      readFileSync(new URL(`../../../../${path}`, import.meta.url), 'utf8');
    const listed = (path: string, start: string, end: string): string[] => {
      const text = read(path);
      const at = text.indexOf(start);
      expect(at, path).toBeGreaterThan(-1);
      const codes = [...text.slice(at, text.indexOf(end, at)).matchAll(/'([a-z_]+)'/g)];
      expect(codes.length, path).toBeGreaterThan(3);
      return codes.map(([, code]) => String(code));
    };
    const codes = [
      ...listed('packages/db/src/copy/preflight.ts', 'export type RefusalCode', ';'),
      ...listed('packages/db/src/copy/purge.ts', 'export type MoveSafetyCode', ';'),
      ...listed('tools/db/move-watch.mjs', 'const NEEDS_PERSON', ']'),
    ];
    // What the runner puts itself off with, and gives a window up for.
    for (const file of ['move', 'window', 'switch', 'clean']) {
      const text = read(`packages/db/src/copy/${file}.ts`);
      for (const [, code] of text.matchAll(/(?:later\(move,|new WindowError\()\s*'([a-z_]+)'/g)) {
        codes.push(String(code));
      }
    }
    expect(codes.filter((code) => !MOVE_ERROR_CODES.includes(code))).toEqual([]);
  });
});

describe('database_capacity', () => {
  const set = (text: string) =>
    asMigrator(`update platform.databases set ${text} where id = $1`, [from]);

  it('names a closed shared database from 90 % of its tenants on, by its key and params', async () => {
    for (let i = 0; i < 9; i++) await tenant(from);
    await tenant(from, 'closed');
    await set('accepts_new = false, max_tenants = 11');
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([]);
    await set('max_tenants = 10');
    const params = { databaseId: from, tenants: 9, limit: 10 };
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([
      { key: `database_capacity:${from}`, subjectId: from, params },
    ]);
    expectText(DATABASE_CAPACITY_RULE, params);
    await evaluate(DATABASE_CAPACITY_RULE);
    await evaluate(DATABASE_CAPACITY_RULE);
    expect(sent.sort()).toEqual(ADDRESSES);
    expect(await open(DATABASE_CAPACITY_RULE)).toEqual([`database_capacity:${from}`]);
    await set('max_tenants = 11');
    await evaluate(DATABASE_CAPACITY_RULE);
    expect(await open(DATABASE_CAPACITY_RULE)).toEqual([]);
  });

  it('and from 90 % of its bytes on', async () => {
    await set('accepts_new = false, size_bytes = 899');
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([]);
    await set('size_bytes = 900');
    expect((await conditionsOf(DATABASE_CAPACITY_RULE)).map((c) => c.params)).toEqual([
      { databaseId: from, tenants: 0, limit: 10 },
    ]);
  });

  it('leaves an open one to `database_last_open`, and a dedicated or resting one alone', async () => {
    await set('size_bytes = 1000');
    await sql('update platform.databases set accepts_new = false where id = $1', [to]);
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([]);
    expect(await conditionsOf(DATABASE_LAST_OPEN_RULE)).toHaveLength(1);
    await set('accepts_new = false');
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toHaveLength(1);
    expect(await conditionsOf(DATABASE_LAST_OPEN_RULE)).toEqual([]);
    await set(`state = 'preparing'`);
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([]);
    await set(`state = 'active', kind = 'dedicated'`);
    expect(await conditionsOf(DATABASE_CAPACITY_RULE)).toEqual([]);
  });
});
