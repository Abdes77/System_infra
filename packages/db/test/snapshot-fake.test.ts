// The fake source's database work (`@erp/db/snapshot-fake`, docs/design/part-38.md §2.3, §4.3;
// TRST1S03): refused in production and against a server that is not local; a bad name refused
// before any SQL (the server named does not even listen); the captures and copies of one caller
// tag invisible to another. No pg_dump here: the captures are empty databases made and marked
// finished directly. Everything made is dropped in `afterAll`.
import dns from 'node:dns';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { psql } from '../../../tools/db/lib.mjs';
import type { Env } from '../src/env.ts';
import { newId } from '../src/id.ts';
import * as dbIndex from '../src/index.ts';
import {
  copyFakeCapture,
  createFakeCapture,
  describeFailure,
  dropFakeDatabases,
  FakeSnapshotError,
  fakeServerPgEnv,
  fakeSnapshotDatabases,
  finishFakeCapture,
  listFakeCaptures,
  listFakeLeftovers,
  listFakeRunCopies,
  openFakeSnapshot,
} from '../src/snapshot-fake.ts';

const MINE = 'db-snapshot-fake-mine';
const OTHER = 'db-snapshot-fake-other';
const HOOK_MS = 60_000;
/** A case that makes `create database ... template` copies, under the load of `pnpm verify`. */
const COPY_CASE_MS = 60_000;
const FUTURE = () => new Date(Date.now() + 86_400_000);

/** The process environment with every connection URL changed by `edit`. */
function envWith(edit: (u: URL) => void, extra: Env = {}): Env {
  const out: Env = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && /_DATABASE_URL(_[A-Z0-9_]+)?$/.test(k) && /^postgres/.test(v)) {
      const u = new URL(v);
      edit(u);
      out[k] = u.toString();
    } else out[k] = v;
  }
  return { ...out, ...extra };
}

async function codeOf(run: () => unknown): Promise<string> {
  try {
    await run();
    return 'accepted';
  } catch (error) {
    return error instanceof FakeSnapshotError ? error.code : `other: ${String(error)}`;
  }
}

async function dropAll(tag: string): Promise<void> {
  await dropFakeDatabases(await listFakeLeftovers({ tag, olderThan: FUTURE() }), { tag });
}

const exists = (name: string): boolean =>
  psql(`select count(*) from pg_database where datname = '${name}'`) === '1';

let capture = '';
const takenAt = new Date(Date.now() - 2_000);

beforeAll(async () => {
  await dropAll(MINE);
  await dropAll(OTHER);
  capture = await createFakeCapture({ tag: MINE, dbTag: 'p', takenAt });
}, HOOK_MS);

// The run copies of this file's tag a case left (a failed or timed-out one): never a capture, which
// a later case needs, and never another tag's database.
afterEach(async () => {
  const copies = (await listFakeRunCopies({ tag: MINE })).map((r) => r.name);
  await dropFakeDatabases(copies, { tag: MINE });
}, HOOK_MS);

afterAll(async () => {
  await dropAll(MINE);
  await dropAll(OTHER);
}, HOOK_MS);

describe('refusals', () => {
  it('in production', async () => {
    for (const env of [
      envWith(() => {}, { APP_ENV: 'production' }),
      envWith(() => {}, { VERCEL_ENV: 'production' }),
    ]) {
      expect(await codeOf(() => fakeSnapshotDatabases(env))).toBe('source_unavailable');
      expect(await codeOf(() => listFakeCaptures({ tag: MINE, env }))).toBe('source_unavailable');
      expect(await codeOf(() => fakeServerPgEnv('erp_test', env))).toBe('source_unavailable');
      expect(await codeOf(() => dropFakeDatabases([capture], { tag: MINE, env }))).toBe(
        'source_unavailable',
      );
    }
    expect(exists(capture)).toBe(true);
  });

  it('with a URL not on localhost', async () => {
    const env = envWith((u) => {
      u.hostname = 'db.example.com';
    });
    expect(await codeOf(() => fakeSnapshotDatabases(env))).toBe('source_unavailable');
    expect(await codeOf(() => listFakeCaptures({ tag: MINE, env }))).toBe('source_unavailable');
    expect(
      await codeOf(() => openFakeSnapshot({ tag: MINE, runId: newId(), captures: [capture], env })),
    ).toBe('source_unavailable');
    // One remote URL among local ones is enough.
    const one: Env = { ...process.env };
    const key = Object.keys(one).find((k) => k.startsWith('ADMIN_TENANT_DATABASE_URL'));
    const u = new URL(one[key as string] as string);
    u.hostname = '10.1.2.3';
    one[key as string] = u.toString();
    expect(await codeOf(() => fakeSnapshotDatabases(one))).toBe('source_unavailable');
    // The local forms are taken.
    for (const host of ['127.0.0.1', '[::1]', 'LOCALHOST']) {
      const local = envWith((x) => {
        x.hostname = host;
      });
      expect(await codeOf(() => fakeSnapshotDatabases(local)), host).toBe('accepted');
    }
  });

  it('a bad name before any SQL', async () => {
    // Nothing listens on port 1: any statement would fail with a connection error instead.
    const env = envWith((u) => {
      u.port = '1';
    });
    const bad = [
      'erp_test',
      'postgres',
      'erp_rstcap_1_p',
      'erp_rstcap_1700000000000_x',
      'erp_rstcap_1700000000000_p; drop database erp_test',
      'erp_rstrun_ABCDEF000000_p',
      'erp_rstrun_abcdef000000_p"',
      '',
    ];
    for (const name of bad) {
      expect(await codeOf(() => dropFakeDatabases([name], { tag: MINE, env })), name).toBe(
        'source_failed',
      );
      expect(
        await codeOf(() => openFakeSnapshot({ tag: MINE, runId: newId(), captures: [name], env })),
        name,
      ).toBe('source_failed');
      expect(
        await codeOf(() => copyFakeCapture({ tag: MINE, from: name, takenAt, env })),
        name,
      ).toBe('source_failed');
      expect(await codeOf(() => finishFakeCapture(name, { tag: MINE, env })), name).toBe(
        'source_failed',
      );
    }
    for (const dbTag of ['x', 'p;', 't_', 't_A', "t_a'"]) {
      expect(await codeOf(() => createFakeCapture({ tag: MINE, dbTag, takenAt, env })), dbTag).toBe(
        'source_failed',
      );
    }
    for (const tag of ['', 'a b', "a'b", '-x', 'x'.repeat(49)]) {
      expect(await codeOf(() => listFakeCaptures({ tag, env })), tag).toBe('source_failed');
    }
    expect(
      await codeOf(() => openFakeSnapshot({ tag: MINE, runId: 'run', captures: [capture], env })),
    ).toBe('source_failed');
    expect(await codeOf(() => fakeServerPgEnv('postgres', env))).toBe('source_failed');
    // The same calls with good names reach the server: a connection error, also `source_failed`,
    // whose message is the driver's.
    let message = '';
    try {
      await dropFakeDatabases([capture], { tag: MINE, env });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/ECONNREFUSED|connect/i);
    expect(message).not.toMatch(/postgres(ql)?:\/\/|local_superuser_pw/);
  });
});

/** A connect error of Node's as `net` makes it: `connect <code> <address>:<port>`. */
function connectError(code: string, address: string, port = 1): Error {
  return Object.assign(new Error(`connect ${code} ${address}:${port}`), {
    code,
    errno: -111,
    syscall: 'connect',
    address,
    port,
  });
}

/** No URL, no password of the local superuser or of a configured URL. */
function expectNoSecret(text: string): void {
  expect(text).not.toMatch(/postgres(ql)?:\/\/|local_superuser_pw|erp_admin_local/);
}

describe('the text of a connection failure', () => {
  it('names the inner errors of an AggregateError with an empty message', () => {
    // As Node raises it when a dual-stack (IPv6 and IPv4) connect fails on every address.
    const aggregate = Object.assign(
      new AggregateError([
        connectError('ECONNREFUSED', '::1'),
        connectError('ECONNREFUSED', '127.0.0.1'),
      ]),
      { code: 'ECONNREFUSED' },
    );
    expect(aggregate.message).toBe('');
    const text = describeFailure(aggregate);
    expect(text).toMatch(/ECONNREFUSED/);
    expect(text).toMatch(/connect/i);
    expect(text).toContain('127.0.0.1:1');
    expectNoSecret(text);
    // Without a code of its own, the inner errors still name it.
    const bare = new AggregateError([connectError('ECONNREFUSED', '127.0.0.1')], '');
    expect(describeFailure(bare)).toMatch(/connect ECONNREFUSED/);
  });

  it('names the code of an error with only a code', () => {
    const error = Object.assign(new Error(''), { code: 'ECONNREFUSED' });
    expect(describeFailure(error)).toBe('ECONNREFUSED');
    expect(describeFailure({ code: 'ECONNREFUSED' })).toBe('ECONNREFUSED');
  });

  it('names the cause of an error without a message', () => {
    const error = new Error('', { cause: connectError('ECONNREFUSED', '127.0.0.1', 5432) });
    const text = describeFailure(error);
    expect(text).toMatch(/connect ECONNREFUSED 127\.0\.0\.1:5432/);
    expectNoSecret(text);
    // A cause that is an empty AggregateError: its inner errors.
    const deep = new Error('', {
      cause: new AggregateError([connectError('ECONNREFUSED', '::1')], ''),
    });
    expect(describeFailure(deep)).toMatch(/ECONNREFUSED/);
  });

  it('never names a URL or a password, and is never empty', () => {
    const url = 'postgres://local_superuser:local_superuser_pw@localhost:1/postgres';
    for (const error of [
      new Error(`could not reach ${url}`),
      new AggregateError([new Error(`connect ECONNREFUSED via ${url}`)], ''),
      new Error('', { cause: `password local_superuser_pw refused` }),
      Object.assign(new Error(''), { code: '', errors: [] }),
      new AggregateError([], ''),
      '',
      null,
      undefined,
    ]) {
      const text = describeFailure(error);
      expect(text.length).toBeGreaterThan(0);
      expectNoSecret(text);
    }
    // A cycle ends.
    const a = new Error('') as Error & { cause?: unknown };
    a.cause = a;
    expect(describeFailure(a).length).toBeGreaterThan(0);
  });

  it(
    'names the connection error when localhost answers on IPv6 and IPv4 (as on CI)',
    async () => {
      // CI's `localhost` resolves to `::1` and `127.0.0.1`: Node tries both and fails with an
      // AggregateError whose message is empty. Here `localhost` is made to resolve the same way.
      const lookup = dns.lookup;
      const dual = ((host: string, options: unknown, callback: unknown) => {
        const cb = (typeof options === 'function' ? options : callback) as (
          ...args: unknown[]
        ) => void;
        const opts = (typeof options === 'object' && options !== null ? options : {}) as {
          all?: boolean;
        };
        if (host !== 'localhost')
          return (lookup as (...args: unknown[]) => void)(host, options, callback);
        const answers = [
          { address: '::1', family: 6 },
          { address: '127.0.0.1', family: 4 },
        ];
        if (opts.all) cb(null, answers);
        else cb(null, '::1', 6);
      }) as typeof dns.lookup;
      const env = envWith((u) => {
        u.hostname = 'localhost';
        u.port = '1';
      });
      let error: unknown;
      dns.lookup = dual;
      try {
        await dropFakeDatabases([capture], { tag: MINE, env });
      } catch (e) {
        error = e;
      } finally {
        dns.lookup = lookup;
      }
      expect(error).toBeInstanceOf(FakeSnapshotError);
      const cause = (error as Error).cause as { message?: unknown; errors?: unknown };
      expect(cause?.message).toBe('');
      expect(Array.isArray(cause?.errors)).toBe(true);
      const message = (error as Error).message;
      expect(message).toMatch(/ECONNREFUSED|connect/i);
      expectNoSecret(message);
      expect(exists(capture)).toBe(true);
    },
    COPY_CASE_MS,
  );
});

describe('caller tags', () => {
  it(
    "keep another tag's captures and copies invisible",
    async () => {
      // Unfinished: not offered for open, but left over for a sweep.
      expect((await listFakeCaptures({ tag: MINE })).map((c) => c.name)).not.toContain(capture);
      expect(await listFakeLeftovers({ tag: MINE, olderThan: FUTURE() })).toContain(capture);
      await finishFakeCapture(capture, { tag: MINE });
      const mine = await listFakeCaptures({ tag: MINE });
      expect(mine.map((c) => c.name)).toEqual([capture]);
      expect(mine[0]?.takenAt.getTime()).toBe(takenAt.getTime());
      expect(mine[0]?.dbTag).toBe('p');

      expect(await listFakeCaptures({ tag: OTHER })).toEqual([]);
      expect(await listFakeLeftovers({ tag: OTHER, olderThan: FUTURE() })).toEqual([]);
      expect(await codeOf(() => finishFakeCapture(capture, { tag: OTHER }))).toBe('source_failed');
      expect(
        await codeOf(() => openFakeSnapshot({ tag: OTHER, runId: newId(), captures: [capture] })),
      ).toBe('source_unavailable');
      expect(
        await codeOf(() => copyFakeCapture({ tag: OTHER, from: capture, takenAt: new Date() })),
      ).toBe('source_failed');
      expect(await codeOf(() => dropFakeDatabases([capture], { tag: OTHER }))).toBe(
        'source_failed',
      );
      expect(exists(capture)).toBe(true);

      // A run copy is the tag's too; open is repeatable.
      const runId = newId();
      const [copy] = await openFakeSnapshot({ tag: MINE, runId, captures: [capture] });
      expect(copy?.database).toBe(`erp_rstrun_${runId.replaceAll('-', '').slice(-12)}_p`);
      expect(copy?.capture).toBe(capture);
      expect(await openFakeSnapshot({ tag: MINE, runId, captures: [capture] })).toEqual([copy]);
      const runs = await listFakeRunCopies({ tag: MINE });
      expect(runs.map((r) => [r.name, r.from])).toEqual([[copy?.database, capture]]);
      expect(await listFakeRunCopies({ tag: OTHER })).toEqual([]);
      expect(await codeOf(() => dropFakeDatabases([copy?.database ?? ''], { tag: OTHER }))).toBe(
        'source_failed',
      );

      // A second capture from the first, its own name and moment.
      const later = new Date(takenAt.getTime() + 1_000);
      const second = await copyFakeCapture({ tag: MINE, from: capture, takenAt: later });
      expect((await listFakeCaptures({ tag: MINE })).map((c) => c.name)).toEqual([capture, second]);

      expect(await dropFakeDatabases([copy?.database ?? '', second], { tag: MINE })).toBe(2);
      // Dropping again is a no-op.
      expect(await dropFakeDatabases([second], { tag: MINE })).toBe(0);
      expect(exists(second)).toBe(false);
    },
    COPY_CASE_MS,
  );

  it(
    'leaves PUBLIC no right to create temporary objects in any copy it makes',
    async () => {
      const mayMake = (name: string) =>
        psql(`select pg_catalog.has_database_privilege('public', '${name}', 'TEMPORARY')`);
      await finishFakeCapture(capture, { tag: MINE });
      const copied = await copyFakeCapture({
        tag: MINE,
        from: capture,
        takenAt: new Date(takenAt.getTime() + 1_000),
      });
      const [run] = await openFakeSnapshot({ tag: MINE, runId: newId(), captures: [copied] });
      expect([capture, copied, String(run?.database)].map(mayMake)).toEqual(['f', 'f', 'f']);
      // PostgreSQL gives the right on a new database, whatever its template says.
      const plain = `erp_rstplain_${newId().slice(-12)}`;
      await dropFakeDatabases([String(run?.database)], { tag: MINE });
      psql(`create database ${plain} template ${copied}`);
      try {
        expect(mayMake(plain)).toBe('t');
      } finally {
        psql(`drop database ${plain}`);
      }
      await dropFakeDatabases([copied], { tag: MINE });
    },
    COPY_CASE_MS,
  );

  it('a capture of a database no configured URL names is invisible', async () => {
    const env = envWith((u) => {
      u.pathname = '/erp_dev';
    });
    expect(await listFakeCaptures({ tag: MINE, env })).toEqual([]);
    expect(await listFakeLeftovers({ tag: MINE, olderThan: FUTURE(), env })).toEqual([]);
  });
});

describe('the package entry', () => {
  it('exports nothing of snapshot-fake from @erp/db', () => {
    const names = Object.keys(dbIndex);
    for (const name of [
      'createFakeCapture',
      'openFakeSnapshot',
      'dropFakeDatabases',
      'listFakeCaptures',
      'fakeServerPgEnv',
      'FakeSnapshotError',
      'fakeSnapshotDatabases',
      'describeFailure',
    ]) {
      expect(names).not.toContain(name);
    }
    expect(names).toContain('snapshotTenantDb');
  });
});
