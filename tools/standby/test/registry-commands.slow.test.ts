// The standby commands over the registry (TS7CS04, docs/design/part-31.md 2.13, Q31.31) on two
// private clusters: `main` of the environment with the platform in it, and `b`, a database only the
// registry leads to (`addRegistryPair`). One story, in this order: the logins, init, the watcher and
// its rows, a database without a standby, a stopped copy, wrong credentials, the commands without the
// options, then a switch made by hand with its cleanup and rebuild the other way round, and the
// retirement. Nothing a command prints may hold a URL or a password.
import { randomBytes } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { replaceCredential } from '../../../packages/db/src/registry-write.ts';
import {
  listStandbyRows,
  openCredentials,
  setStandbyCredential,
} from '../../../packages/db/src/standby-registry.ts';
import { setCredential, setDatabase } from '../../db/databases.mjs';
import { runCleanup } from '../cleanup.mjs';
import { waitFor } from '../pg-local.mjs';
import { commandConfig } from '../registry.mjs';
import { runCheck } from '../roles.mjs';
import { runInit } from '../setup.mjs';
import { runStatus } from '../status.mjs';
import { runResume, runWatch } from '../watch.mjs';
import {
  addRegistryPair,
  captureOutput,
  leaksOf,
  onDatabase,
  PAIR_START_MS,
  usePair,
} from './support.ts';

const CASE_MS = 120_000;
const SLOT = 'erp_standby_b';
/** Every role's password starts with it, so one look at what was printed finds each of them. */
const MARKER = `Mk${randomBytes(6).toString('hex')}`;
const pair = usePair({
  passwords: Object.fromEntries(
    ['migrator', 'client', 'admin', 'dispatch', 'replicator', 'backup'].map((role) => [
      role,
      `${MARKER}${role}`,
    ]),
  ),
});
let fixture: Awaited<ReturnType<typeof addRegistryPair>>;

beforeAll(async () => {
  fixture = await addRegistryPair(pair(), 'b');
}, PAIR_START_MS);

type Command = (options: { argv: string[]; env: typeof fixture.env }) => Promise<number>;
/** Runs a command as its command line does; what it printed is searched for URLs and passwords. */
async function run(command: Command, ...argv: string[]) {
  const { value: code, text } = await captureOutput(() => command({ argv, env: fixture.env }));
  expect(leaksOf(text, MARKER)).toEqual([]);
  return { code, text, lines: text.trim().split('\n') };
}
const events = (r: { lines: string[] }) => r.lines.map((l) => JSON.parse(l));

const platform = <T>(work: Parameters<typeof onDatabase<T>>[1]) =>
  onDatabase(pair().a.url('erp', 'migrator'), work);
const rowOf = async (id: string) =>
  (await platform((sql) => listStandbyRows(sql))).find((r) => r.id === id);
const setState = (state: string) =>
  platform(
    (sql) => sql`update platform.database_standbys set state = ${state}
                         where database_id = 'b'`,
  );

/** What stands in `erp_b` on `side` of a copy: its role, its publication, its slots, who may enter. */
async function sideOf(side: 'a' | 'b') {
  const [row] = await pair()[side].query(
    fixture.db,
    `select (select role from standby.state) as role,
            (select changed_at::text from standby.state) as changed,
            (select count(*)::int from pg_publication) as publications,
            (select count(*)::int from pg_replication_slots where database = current_database()) as slots,
            has_database_privilege('erp_client', current_database(), 'CONNECT') as open`,
  );
  return row;
}

describe('the standby commands over the registry', () => {
  it('check: the roles of both pairs, and the logins of a standby that is still open', {
    timeout: CASE_MS,
  }, async () => {
    const r = await run(runCheck, '--registry');
    expect(r).toMatchObject({ code: 0, lines: ['standby:check ok main', 'standby:check ok b'] });
  });

  it('check: a login that reaches another database is an item', { timeout: CASE_MS }, async () => {
    const { b } = pair();
    const put = (url: string) =>
      platform((sql) => setStandbyCredential(sql, { id: 'b', role: 'admin' }, url, fixture.keys));
    await put(b.url('erp', 'admin'));
    try {
      const r = await run(runCheck, '--region', 'eu');
      expect(r.code).toBe(1);
      expect(r.lines).toEqual([
        'standby:check ok main',
        'b standby erp_admin: its credential reaches the database main',
      ]);
    } finally {
      await put(b.url(fixture.db, 'admin'));
    }
  });

  it('the gate takes a replicator, and a migrator that may end sessions, only of a database with a standby (finding TS7C-merge-2 M5)', {
    timeout: CASE_MS,
  }, async () => {
    const { a } = pair();
    const gate = { vars: fixture.env, keys: fixture.keys, secrets: [] };
    const pass = () => platform((sql) => setDatabase(sql, { id: 'b', acceptsNew: true }, gate));
    const replace = (role: string) =>
      platform((sql) => replaceCredential(sql, { id: 'b', role }, a.url(fixture.db, role), gate));
    const none = 'while the database has no standby';
    const [row] = await platform(
      (sql) => sql`delete from platform.database_standbys where database_id = 'b' returning *`,
    );
    try {
      await expect(pass()).rejects.toThrow(
        `the replicator credential of b logs in as a role with an attribute it must not have ${none}`,
      );
      await expect(replace('replicator')).rejects.toThrow(none);
      await expect(replace('migrator')).rejects.toThrow(
        `the migrator credential of b logs in as a role that is a member of a role it must not be in ${none}`,
      );
      // The other roles of the same server are what they were.
      await replace('client');
    } finally {
      await platform((sql) => sql`insert into platform.database_standbys ${sql(row as object)}`);
    }
    for (const role of ['replicator', 'migrator']) await replace(role);
    // A standby that was given up leaves both behind, so its row counts on.
    for (const state of ['retired', 'copying']) {
      await setState(state);
      await pass();
    }
    await platform((sql) => sql`update platform.databases set accepts_new = false where id = 'b'`);
  });

  it('init: both pairs stream, and their rows say so', { timeout: CASE_MS }, async () => {
    expect(await rowOf('main')).toBeUndefined();
    const r = await run(runInit, '--registry');
    expect(r.code, r.text).toBe(0);
    const fresh = { state: 'streaming', lagSeconds: 0, error: null, checkedAt: expect.any(Date) };
    expect(await rowOf('main')).toMatchObject({ ...fresh, host: 'local', region: 'environment' });
    expect(await rowOf('b')).toMatchObject({ ...fresh, host: 'local', region: 'eu-second' });
    expect(await sideOf('b')).toMatchObject({ role: 'standby', open: false });
  });

  it('watch --once and status over both, the rows written', { timeout: CASE_MS }, async () => {
    const before = await rowOf('b');
    await platform((sql) => sql`update platform.database_standbys set error = 'old'`);
    const watched = await run(runWatch, '--once', '--interval', '1', '--registry');
    expect(watched.code, watched.text).toBe(0);
    const [status] = events(watched);
    expect(status).toMatchObject({ event: 'standby.status', healthy: true, unprotected: [] });
    expect(status.pairs.map((p: { name: string }) => p.name)).toEqual(['main', 'b']);
    for (const id of ['main', 'b']) {
      expect(await rowOf(id)).toMatchObject({ state: 'streaming', error: null });
    }
    expect((await rowOf('b'))?.checkedAt?.getTime()).toBeGreaterThan(
      before?.checkedAt?.getTime() as number,
    );

    const r = await run(runStatus, '--registry');
    expect(r.code, r.text).toBe(0);
    expect(r.lines).toEqual([
      expect.stringMatching(/^main: streaming, /),
      expect.stringMatching(/^b: streaming, /),
      'standby:status: every pair streams within 60 s',
    ]);
  });

  it('a third database without a standby: named, and no heartbeat', {
    timeout: CASE_MS,
  }, async () => {
    await platform(
      (sql) => sql`insert into platform.databases (id, region, state) values ('c', 'na', 'active')`,
    );
    try {
      const r = await run(runStatus, '--registry');
      expect(r.code).toBe(1);
      expect(r.lines.slice(2)).toEqual([
        'c: no standby',
        'standby:status: every pair streams within 60 s; 1 without a standby',
      ]);
      const json = await run(runStatus, '--registry', '--json');
      expect(json.code).toBe(1);
      expect(JSON.parse(json.text)).toMatchObject({ healthy: false, unprotected: ['c'] });
      const watched = await run(runWatch, '--once', '--interval', '1', '--registry');
      expect(watched.code).toBe(1);
      expect(events(watched)[0]).toMatchObject({ heartbeat: 'withheld', unprotected: ['c'] });
      // Another region's: this one is whole, and that one has no standby to show.
      expect((await run(runStatus, '--region', 'eu')).code).toBe(0);
      const na = await run(runStatus, '--region', 'na');
      expect(na.code).toBe(1);
      expect(na.text).toContain('has a standby (these have one: eu)');
      // The watcher alone goes on with a region that lost its last pair.
      const empty = await commandConfig(fixture.env, { region: 'na', emptyRegion: true });
      expect(empty).toMatchObject({ pairs: [], unprotected: ['c'] });
    } finally {
      await platform((sql) => sql`delete from platform.databases where id = 'c'`);
    }
  });

  it('resume: a stopped copy of the registry goes on', { timeout: CASE_MS }, async () => {
    await pair().b.query(fixture.db, `alter subscription ${SLOT} disable`);
    const stopped = await run(runWatch, '--once', '--interval', '1', '--registry');
    expect(stopped.code).toBe(1);
    expect(events(stopped)).toContainEqual({
      event: 'standby.broken',
      pair: 'b',
      state: 'disabled',
    });
    expect(await rowOf('b')).toMatchObject({ state: 'disabled', error: null });
    const r = await run(runResume, '--registry', '--names', 'b');
    expect(r.code, r.text).toBe(0);
    expect(r.lines.at(-1)).toContain('standby:resume b: the subscription is enabled');
    await waitFor(
      async () => (await run(runWatch, '--once', '--interval', '1', '--registry')).code === 0,
      { timeoutMs: 60_000, label: 'the copy to stream again' },
    );
    expect(await rowOf('b')).toMatchObject({ state: 'streaming' });
  });

  it('check: a closed standby proves a right password and shows a wrong one', {
    timeout: CASE_MS,
  }, async () => {
    const { b } = pair();
    const put = (role: string, url: string) =>
      platform((sql) => setStandbyCredential(sql, { id: 'b', role }, url, fixture.keys));
    const right = b.url(fixture.db, 'client');
    expect((await run(runCheck, '--registry')).code).toBe(0);
    const wrong = new URL(right);
    wrong.password = 'Wrong0password';
    try {
      await put('client', wrong.toString());
      const noDatabase = b.url('erp_none', 'admin');
      await put('admin', noDatabase);
      const r = await run(runCheck, '--registry');
      expect(r.code).toBe(1);
      expect(r.lines).toEqual([
        'standby:check ok main',
        expect.stringMatching(/^b standby erp_client: its credential does not log in \(password/),
        expect.stringMatching(/^b standby erp_admin: .*database "erp_none" does not exist/),
      ]);
      expect(leaksOf(r.text, 'Wrong0password')).toEqual([]);
      // The closed standby refuses these two as it refuses the right ones: the URL tells them apart.
      await put('client', b.url(fixture.db, 'admin'));
      await put('admin', b.url('erp', 'admin'));
      expect((await run(runCheck, '--registry')).lines.slice(1)).toEqual([
        'b standby erp_client: its credential logs in as another role',
        'b standby erp_admin: its credential names another database than that of erp_migrator',
      ]);
      // Missing or not opening is an item as well, and holds up no other command.
      await platform(async (sql) => {
        await sql`update platform.standby_credentials set sealed = 'x' where role = 'client'`;
        await sql`delete from platform.standby_credentials where role = 'admin'`;
      });
      expect((await run(runCheck, '--registry')).lines.slice(1)).toEqual([
        'b standby erp_client: the standby credential of b for role client does not open with the keys',
        'b standby erp_admin: its credential is missing',
      ]);
      expect((await run(runStatus, '--registry')).code).toBe(0);
    } finally {
      await put('client', right);
      await put('admin', b.url(fixture.db, 'admin'));
    }
  });

  it('without the options every command sees the environment only', {
    timeout: CASE_MS,
  }, async () => {
    const before = await platform((sql) => listStandbyRows(sql));
    const status = await run(runStatus);
    expect(status.code).toBe(0);
    expect(status.lines).toHaveLength(2);
    expect(status.lines[0]).toMatch(/^main: streaming/);
    expect(await run(runCheck)).toMatchObject({ code: 0, lines: ['standby:check ok main'] });
    const watched = await run(runWatch, '--once', '--interval', '1');
    expect(watched.code).toBe(0);
    expect(events(watched)[0].pairs).toHaveLength(1);
    expect(events(watched)[0]).not.toHaveProperty('unprotected');
    expect((await run(runInit)).lines).toContain(
      'standby:init main: already a standby with its subscription; nothing changed',
    );
    for (const command of [runInit, runResume]) {
      const r = await run(command, '--names', 'b');
      expect(r.code).toBe(1);
      expect(r.text).toContain('the pairs are main)');
    }
    const cleanup = await run(runCleanup, '--old-primary', 'b');
    expect(cleanup.text).toContain('names no pair of this environment (the pairs are main)');
    // No row was written either.
    expect(await platform((sql) => listStandbyRows(sql))).toEqual(before);
  });

  it('cleanup --old-primary: refused without a switch and the wrong way round', {
    timeout: CASE_MS,
  }, async () => {
    const none = await run(runCleanup, '--registry', '--old-primary', 'b');
    expect(none.code).toBe(1);
    expect(none.text).toContain('has not been opened as the primary of this pair');

    // The switch by hand: B is detached and opened as the primary; the slot and the publication stay.
    await pair().b.query(
      fixture.db,
      `alter subscription ${SLOT} disable; alter subscription ${SLOT} set (slot_name = none);
       drop subscription ${SLOT};
       update standby.state set role = 'primary', pair = 'b', changed_at = now();
       grant connect on database ${fixture.db} to public`,
    );
    await setState('switched');
    const [a, b] = [await sideOf('a'), await sideOf('b')];
    expect(a).toMatchObject({ role: 'primary', publications: 1, slots: 1, open: true });
    // The credentials are not changed over yet: the standby's still reach the new primary.
    const wrong = await run(runCleanup, '--registry', '--old-primary', 'b');
    expect(wrong.code).toBe(1);
    expect(wrong.text).toContain('is the live primary');
    expect(await sideOf('a')).toEqual(a);
    expect(await sideOf('b')).toEqual(b);
  });

  it('cleanup --old-primary: the side the standby credentials reach, not the new primary', {
    timeout: CASE_MS,
  }, async () => {
    const { a, b } = pair();
    await platform(async (sql) => {
      for (const role of ['migrator', 'replicator', 'client', 'admin'] as const) {
        await setCredential(sql, { id: 'b', role }, b.url(fixture.db, role), fixture.keys);
        const old = a.url(fixture.db, role);
        await setStandbyCredential(sql, { id: 'b', role }, old, fixture.keys);
      }
    });
    const live = await sideOf('b');
    // A switched side protects nothing, and it is not given up before it is cleaned.
    expect((await run(runStatus, '--registry')).lines).toContain('b: no standby');
    const retire = await run(runCleanup, '--registry', '--retire', 'b', '--confirm', 'b');
    expect(retire.code).toBe(1);
    expect(retire.text).toContain('is its old primary since a switch: clean it up first');

    const r = await run(runCleanup, '--registry', '--old-primary', 'b');
    expect(r.code, r.text).toBe(0);
    expect(await sideOf('a')).toMatchObject({
      role: 'standby',
      publications: 0,
      slots: 0,
      open: false,
    });
    expect(await sideOf('b')).toEqual(live);
    expect((await rowOf('b'))?.state).toBe('switched');
    const again = await run(runCleanup, '--registry', '--old-primary', 'b');
    expect(again.code).toBe(0);
    expect(again.text).toContain('nothing changed');
  });

  it('init --rebuild takes a switched side back to streaming, the other way round', {
    timeout: CASE_MS,
  }, async () => {
    const plain = await run(runInit, '--registry', '--names', 'b');
    expect(plain.code).toBe(1);
    expect(plain.text).toContain('the pairs are main)');
    const r = await run(runInit, '--registry', '--names', 'b', '--rebuild');
    expect(r.code, r.text).toBe(0);
    expect(await rowOf('b')).toMatchObject({ state: 'streaming', lagSeconds: 0, error: null });
    expect(await sideOf('b')).toMatchObject({ role: 'primary', publications: 1, slots: 1 });
    expect((await run(runCheck, '--registry')).code).toBe(0);
  });

  it('cleanup --retire gives up a standby that streams and whose credentials do not open', {
    timeout: CASE_MS,
  }, async () => {
    const env = await run(runCleanup, '--registry', '--retire', 'main', '--confirm', 'main');
    expect(env.code).toBe(1);
    expect(env.text).toContain('comes from STANDBY_URLS, not from the registry');
    expect((await run(runCleanup, '--registry', '--retire', 'b', '--confirm', 'x')).code).toBe(2);
    // An id is no pair name: `status` prints `c_1: no standby`, the pair is `c-1`.
    await platform(async (sql) => {
      await sql`insert into platform.databases (id, region, state) values ('c_1', 'eu', 'active')`;
      await sql`insert into platform.database_standbys (database_id, host, region, state)
                values ('c_1', 'local', 'eu-second', 'streaming')`;
    });
    const id = await run(runCleanup, '--registry', '--retire', 'c_1', '--confirm', 'c_1');
    expect(id.code).toBe(1);
    expect(id.text).toContain('--retire names no standby of the registry (they are b, c-1)');
    await platform(async (sql) => {
      await sql`delete from platform.database_standbys where database_id = 'c_1'`;
      await sql`delete from platform.databases where id = 'c_1'`;
    });
    expect(await sideOf('b')).toMatchObject({ role: 'primary', publications: 1, slots: 1 });

    await platform(async (sql) => {
      await sql`update platform.standby_credentials set sealed = 'x' where database_id = 'b'`;
      await sql`update platform.database_standbys set provider_ref = '{"project":"p1"}'
                 where database_id = 'b'`;
    });
    // What a first copy that never finished leaves behind.
    await pair().b.query(
      fixture.db,
      `select pg_create_logical_replication_slot('pg_1_sync_2_3', 'pgoutput')`,
    );
    const r = await run(runCleanup, '--registry', '--retire', 'b', '--confirm', 'b');
    expect(r.code, r.text).toBe(0);
    expect(r.text).toContain('publication dropped, slot dropped, 4 sealed credential(s) deleted');
    const retired = { role: 'none', publications: 0, slots: 0, open: true };
    expect(await sideOf('b')).toMatchObject(retired);
    expect(await rowOf('b')).toMatchObject({ state: 'retired', providerRef: { project: 'p1' } });
    const left = await platform((sql) =>
      openCredentials(sql, 'b', fixture.keys, 'standby_credentials'),
    );
    expect(left.size).toBe(0);

    const status = await run(runStatus, '--registry');
    expect(status.code).toBe(1);
    expect(status.lines).toContain('b: no standby');
    const again = await run(runCleanup, '--registry', '--retire', 'b', '--confirm', 'b');
    expect(again.code).toBe(0);
    expect(again.text).toContain('was retired already; nothing changed');
    expect(await sideOf('b')).toMatchObject(retired);
  });
});
