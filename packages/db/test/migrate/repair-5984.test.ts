// `pnpm db:repair-5984` (TUI08S06): the statements of migration 5984 once more, for the rows a server
// of the version before it stores after the migration. The rows are written by that code's statements
// on the platform pool (`authDb`), whose driver makes the fault, in a database of this file's own.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { authDb } from '../../src/index.ts';
import { repair5984, repair5984ExitCode, repair5984Target } from '../../src/repair-5984.ts';
import { newTenantId as uuid } from '../../src/testing.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from '../dated/scratch.ts';

const repo = join(import.meta.dirname, '..', '..', '..', '..');
const dbs = scratchDatabases('erp_repair5984_');
const GUARDS = {
  'email.external': 0,
  'ai.tokens_month': 200_000,
  'storage.bytes': 1_073_741_824,
  'rate.key': 60,
};
let db: ScratchDb;

const run = (text: string, params: unknown[] = []) =>
  authDb('migrator', db.env).query(text, params);
/** `plans.save` and `trials.offers.save` before the repair. */
const oldPlan = (key: string, json: string) =>
  run('insert into platform.plans (key, name, description) values ($1, $1, $2::jsonb)', [
    key,
    json,
  ]);
const oldOffer = (code: string, json: string) =>
  run(
    `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required, created_by, limits)
     values ($1::uuid, 'campaign', $2, 'standard', 14, false, $1::uuid, $3::jsonb)`,
    [uuid(), code, json],
  );
const typeOf = async () =>
  Object.fromEntries(
    (
      await run(`select key as name, jsonb_typeof(description) as type from platform.plans
         union all select code, jsonb_typeof(limits) from platform.trial_offers`)
    ).map((r) => [r.name, r.type]),
  );
const command = (...args: string[]) => {
  const r = spawnSync('pnpm', ['--silent', 'db:repair-5984', ...args], {
    cwd: repo,
    env: { ...process.env, ...db.env },
    encoding: 'utf8',
    timeout: 60_000,
  });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

beforeAll(async () => {
  db = await dbs.createMigrated();
  await run(
    `insert into platform.plans (key, name) values ('standard', 'S') on conflict do nothing`,
  );
}, SCRATCH_TIMEOUT_MS);

describe('pnpm db:repair-5984', () => {
  it('repairs what an old server stored after 5984, and the second time nothing', async () => {
    const secret = 'For-small-teams';
    await oldPlan('filled', JSON.stringify({ en: secret }));
    await oldPlan('empty', JSON.stringify({}));
    await oldPlan('text', secret);
    await oldOffer('some-limits', JSON.stringify({ 'email.external': 25 }));
    const before = await typeOf();
    expect(before).toMatchObject({
      filled: 'string',
      empty: 'string',
      text: 'string',
      'some-limits': 'string',
    });
    const first = command();
    expect(first.out).toContain(`${db.name}: repaired 2 plan(s) and 1 offer(s)`);
    expect(first.out).toContain('plans: 0 string(s) left that hold an object, 1 other(s)');
    expect(first.out).toContain('offers: 0 string(s) left that hold an object, 0 other(s)');
    expect(first.out).not.toContain(secret);
    expect(first.out).not.toContain('postgres://');
    expect(first.status).toBe(0);
    const after = { ...before, filled: 'object', empty: 'object', 'some-limits': 'object' };
    expect(await typeOf()).toEqual(after);
    const [offer] = await run(
      `select limits from platform.trial_offers where code = 'some-limits'`,
    );
    expect(offer?.limits).toEqual({ ...GUARDS, 'email.external': 25 });
    const second = command();
    expect(second.out).toContain(`${db.name}: repaired 0 plan(s) and 0 offer(s)`);
    expect(second.status).toBe(0);
    expect(await typeOf()).toEqual(after);
  }, 60_000);

  it('waits no longer than its lock timeout for a row somebody holds, and tries again', async () => {
    await oldPlan('held', JSON.stringify({ en: 'x' }));
    const other = db.connect();
    let free = () => {};
    const released = new Promise<void>((resolve) => {
      free = resolve;
    });
    let locked = () => {};
    const ready = new Promise<void>((resolve) => {
      locked = resolve;
    });
    const holding = other.begin(async (tx) => {
      await tx.unsafe(`select 1 from platform.plans where key = 'held' for update`);
      locked();
      await released;
    });
    await ready;
    const lines: string[] = [];
    const result = await repair5984({
      env: db.env,
      lockTimeoutMs: 50,
      retryPauseMs: 10,
      retries: 100,
      log: (line) => {
        lines.push(line);
        if (line.includes('retrying')) free();
      },
    });
    await holding;
    expect(lines[0]).toContain('lock timeout');
    expect(result).toMatchObject({ state: 'ran', repaired: { plans: 1, offers: 0 } });
    expect((result as { retries: number }).retries).toBeGreaterThan(0);
  });

  it('fails while a string that holds an object is left', () => {
    const none = { objects: 0, other: 3 };
    const one = { objects: 1, other: 0 };
    const code = (plans: typeof none, offers: typeof none) =>
      repair5984ExitCode({
        state: 'ran',
        repaired: { plans: 0, offers: 0 },
        left: { plans, offers },
        retries: 0,
      });
    expect([code(none, none), code(one, none), code(none, one)]).toEqual([0, 1, 1]);
  });

  it('does nothing on a standby, before 5984 was applied, or when the applied file was another', async () => {
    await oldPlan('waiting', JSON.stringify({ en: 'x' }));
    const lines: string[] = [];
    const quiet = { env: db.env, log: (line: string) => lines.push(line) };
    await run(`update standby.state set role = 'standby' where id = 1`);
    expect(await repair5984(quiet)).toEqual({ state: 'standby' });
    await run(`update standby.state set role = 'none' where id = 1`);
    expect(lines.pop()).toContain('is a standby; nothing was done');

    const name = '5984_trial_limits_repair.sql';
    const [row] = await run('select checksum from meta.schema_migrations where name = $1', [name]);
    await run(`update meta.schema_migrations set checksum = 'other' where name = $1`, [name]);
    await expect(repair5984(quiet)).rejects.toThrow('its file has changed since');
    await run('delete from meta.schema_migrations where name = $1', [name]);
    const early = command();
    expect(early.out).toContain(`${name} is not applied to ${db.name}; nothing was done`);
    expect(early.status).toBe(1);
    expect((await typeOf()).waiting).toBe('string');
    await run(
      `insert into meta.schema_migrations (kind, name, checksum) values ('platform', $1, $2)`,
      [name, row?.checksum],
    );
  }, 60_000);

  it('takes a target and nothing else', () => {
    expect(repair5984Target([])).toBeUndefined();
    expect(repair5984Target(['--target', 'dev'])).toBe('dev');
    expect(repair5984Target(['--target=dev'])).toBe('dev');
    for (const args of [
      ['x.sql'],
      ['--file', 'x.sql'],
      ['--target', 'dev', 'x.sql'],
      ['--extra=platform=x.sql'],
    ]) {
      expect(() => repair5984Target(args)).toThrow('no argument but --target');
    }
  });
});
