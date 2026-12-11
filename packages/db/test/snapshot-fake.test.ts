// The fake source's database work (`@erp/db/snapshot-fake`, docs/design/part-38.md §2.3, §4.3;
// TRST1S03): refused in production and against a server that is not local; a bad name refused
// before any SQL (the server named does not even listen); the captures and copies of one caller
// tag invisible to another. No pg_dump here: the captures are empty databases made and marked
// finished directly. Everything made is dropped in `afterAll`.
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { psql } from '../../../tools/db/lib.mjs';
import type { Env } from '../src/env.ts';
import { newId } from '../src/id.ts';
import * as dbIndex from '../src/index.ts';
import {
  copyFakeCapture,
  createFakeCapture,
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
    ]) {
      expect(names).not.toContain(name);
    }
    expect(names).toContain('snapshotTenantDb');
  });
});
