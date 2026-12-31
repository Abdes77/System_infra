// TS6BS11: `pnpm db:create` run in process from nothing to `active` and back, on a platform
// database of this file's own (packages/db/test/hosts/support.ts), with the Neon stand-in and, for
// one case, the platform database of the target `multi`. A slow test: ERP_SLOW_TESTS=1.
import { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CreateStage } from '../../packages/db/src/create.ts';
import {
  databasesLike,
  openScene,
  type Scene,
  superuserUrl,
} from '../../packages/db/test/hosts/support.ts';
import { holdMulti, type MultiHold, newRing } from '../../packages/db/test/migrate/databases.ts';
import { superuserSql } from '../../packages/db/test/registry/scratch.ts';
import { main } from './create.mjs';

const CASE_MS = 120_000;
const WRONG_KEY = 'neon-wrong-key-SECRET2';
const RUNBOOK = 'docs/RUNBOOK.md, "Create a dedicated database"';
const NOT_YET = (id: string) =>
  `it takes no new tenant yet: jobs, the feed's expiry and the nightly copy reach it only with track TS6C (${RUNBOOK}); then: pnpm db:databases set --id ${id} --accepts-new true`;
const NO_PLACING = 'place no tenant on it before that';
const NO_BACKUP = 'role erp_backup does not exist here';
const AGAIN = '; run the same command again to continue';

let s: Scene;
let multi: MultiHold;

beforeAll(async () => {
  s = await openScene('erp_ts6a_dbcreate_');
  multi = await holdMulti();
}, CASE_MS);
afterAll(async () => {
  try {
    if (multi) {
      superuserSql(`drop database if exists "erp_db_${multi.id}" with (force)`);
      await multi.release();
    }
  } finally {
    await s?.close();
  }
}, CASE_MS);

interface Ran {
  code: number;
  out: string[];
  err: string[];
}

/**
 * Runs the command in process; every text it wrote is searched for secrets. `onLine` sees each line
 * of standard output while the command runs.
 */
async function cmd(
  argv: string[],
  env = s.env,
  stdin = '',
  onLine: (line: string) => void = () => {},
): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    {
      stdin: Readable.from([stdin]),
      stdout: {
        write: (t: string) => {
          out.push(t.trimEnd());
          onLine(t.trimEnd());
        },
      },
      stderr: { write: (t: string) => void err.push(t.trimEnd()) },
    },
    env,
  );
  const text = [...out, ...err].join('\n');
  s.expectClean(text);
  expect(text).not.toContain(WRONG_KEY);
  return { code, out, err };
}

const createArgs = (id: string, host: string, region = 'eu', kind = 'dedicated'): string[] => [
  '--id',
  id,
  '--kind',
  kind,
  '--region',
  region,
  '--host',
  host,
];
const removeArgs = (id: string): string[] => ['--remove', id, '--confirm', id];

/** The lines of a whole creation up to `active`, without the time. */
const stageLines = (id: string, host: string): string[] => [
  `${id}: registered`,
  `${id}: empty database at ${host}`,
  `${id}: roles ready`,
  `${id}: credentials stored`,
  `${id}: migrated`,
  `${id}: roles checked`,
];

function expectCreated(ran: Ran, id: string, host: string, before: string[] = []): void {
  expect(ran.err).toEqual([]);
  expect(ran.code).toBe(0);
  const head = [...before, ...stageLines(id, host)];
  expect(ran.out.slice(0, head.length)).toEqual(head);
  expect(ran.out[head.length]).toMatch(new RegExp(`^${id}: active in [0-9]+\\.[0-9] s$`));
  expect(ran.out.slice(head.length + 1)).toEqual([NO_BACKUP, NOT_YET(id), NO_PLACING]);
}

/** Creates through the command and prints the wall time, which must stay under 60 s (KDB4). */
async function timed(label: string, id: string, host: string): Promise<void> {
  const started = performance.now();
  const ran = await cmd(createArgs(id, host));
  const seconds = (performance.now() - started) / 1000;
  console.log(`KDB4 ${label} ${seconds.toFixed(1)}`);
  expectCreated(ran, id, host);
  expect(seconds).toBeLessThan(60);
}

describe('the host local', { timeout: CASE_MS }, () => {
  let id = '';

  it('creates from nothing to active in under 60 s, closed to new tenants', async () => {
    id = s.id();
    await timed('local', id, 'local');
    expect(await s.row(id)).toMatchObject({ state: 'active', accepts_new: false, host: 'local' });
  });

  it('says "active already" for the same command again', async () => {
    expect(await cmd(createArgs(id, 'local'))).toEqual({
      code: 0,
      out: [`${id} is active already`],
      err: [],
    });
  });

  it('refuses to remove a database that is not retired', async () => {
    expect(await cmd(removeArgs(id))).toEqual({
      code: 1,
      out: [],
      err: [`db:create: database ${id} is active; only a retired database is removed`],
    });
    expect(await cmd(['--remove', id, '--confirm', 'other'])).toMatchObject({ code: 1 });
    expect(databasesLike(new RegExp(`^erp_db_${id}$`))).toHaveLength(1);
  });

  it('removes a retired database and says what was removed', async () => {
    await s.retire(id);
    expect(await cmd(removeArgs(id))).toEqual({
      code: 0,
      out: [
        `${id}: the database at local is removed; its credentials and its version record are deleted`,
        `${id}: its row stays retired; the id is not used again`,
      ],
      err: [],
    });
    expect(databasesLike(new RegExp(`^erp_db_${id}$`))).toEqual([]);
    expect(await s.urls(id)).toEqual({});
    // A finished removal is not made twice.
    expect(await cmd(removeArgs(id))).toEqual({
      code: 0,
      out: [
        `${id}: was removed before; its host was asked for nothing`,
        `${id}: its row stays retired; the id is not used again`,
      ],
      err: [],
    });
  });
});

describe('the host postgres', { timeout: CASE_MS }, () => {
  it('creates with the owner URL on standard input, and removes all but the database', async () => {
    const id = s.id();
    const name = s.empty();
    const argv = [...createArgs(id, 'postgres', 'ca', 'shared'), '--owner-url-stdin'];
    const ran = await cmd(argv, s.env, `${superuserUrl(name)}\n`);
    expect(ran).toMatchObject({ code: 0, err: [] });
    expect(ran.out.slice(0, 6)).toEqual(stageLines(id, 'postgres'));
    // A shared database gets no line about placing.
    expect(ran.out.slice(7)).toEqual([NO_BACKUP, NOT_YET(id)]);

    await s.retire(id);
    const removed = await cmd(removeArgs(id));
    expect(removed).toMatchObject({ code: 0, err: [] });
    expect(removed.out[0]).toBe(
      `${id}: its credentials and its version record are deleted; the database itself is to be removed at its host, where it was made`,
    );
    expect(databasesLike(new RegExp(`^${name}$`))).toEqual([name]);
  });

  it('names the two schemes an owner URL may start with', async () => {
    const id = s.id();
    const argv = [...createArgs(id, 'postgres', 'ca'), '--owner-url-stdin'];
    const ran = await cmd(argv, s.env, 'mysql://owner:made-up@db.example/erp');
    expect(ran).toEqual({
      code: 1,
      out: [],
      err: ['db:create: the owner URL must start with "postgres:" or "postgresql:"'],
    });
    expect(await s.row(id)).toBeUndefined();
  });

  it('needs the URL at first, and resumes without it once the credentials are stored', async () => {
    const id = s.id();
    const name = s.empty();
    const argv = createArgs(id, 'postgres', 'ca');
    const missing = await cmd(argv);
    expect(missing.code).toBe(1);
    expect(missing.err).toEqual([
      'db:create: the owner URL is missing; give --owner-url-stdin and pipe the URL in',
    ]);
    expect(await s.row(id)).toBeUndefined();

    class Stop extends Error {}
    const onStage = (stage: CreateStage) => {
      if (stage === 'credentials') throw new Stop();
    };
    await expect(
      s.create({ id, region: 'ca', host: 'postgres', ownerUrl: superuserUrl(name) }, { onStage }),
    ).rejects.toBeInstanceOf(Stop);

    const resumed = await cmd(argv);
    expectCreated(resumed, id, 'postgres');
    expect(await s.row(id)).toMatchObject({ state: 'active' });
  });

  it('reports a finished run as finished when the registry cannot be asked again', async () => {
    const id = s.id();
    const name = s.empty();
    class Stop extends Error {}
    const onStage = (stage: CreateStage) => {
      if (stage === 'credentials') throw new Stop();
    };
    await expect(
      s.create({ id, host: 'postgres', ownerUrl: superuserUrl(name) }, { onStage }),
    ).rejects.toBeInstanceOf(Stop);

    // From the last stage on, the platform database takes no new connection.
    const connections = (allowed: boolean) =>
      superuserSql(`alter database "${s.platform}" allow_connections ${allowed}`);
    let ran: Ran;
    try {
      ran = await cmd(createArgs(id, 'postgres'), s.env, '', (line) => {
        if (line.startsWith(`${id}: active in`)) connections(false);
      });
    } finally {
      connections(true);
    }
    expect(ran).toMatchObject({ code: 0, err: [] });
    expect(ran.out.slice(-2)).toEqual([NOT_YET(id), NO_PLACING]);
    expect(await s.row(id)).toMatchObject({ state: 'active' });
  });
});

describe('the host neon, against the stand-in', { timeout: CASE_MS }, () => {
  it('creates in under 60 s, answers "already", and removes the project', async () => {
    const id = s.id();
    await timed('neon', id, 'neon');
    expect(s.neon.projects()).toHaveLength(1);
    expect((await cmd(createArgs(id, 'neon'))).out).toEqual([`${id} is active already`]);

    await s.retire(id);
    const removed = await cmd(removeArgs(id));
    expect(removed.err).toEqual([]);
    expect(removed.out[0]).toBe(
      `${id}: the database at neon is removed; its credentials and its version record are deleted`,
    );
    expect(s.neon.projects()).toEqual([]);
  });

  it('takes --project-gone as the word that a project was deleted by hand', async () => {
    const id = s.id();
    class Stop extends Error {}
    const onStage = (stage: CreateStage) => {
      if (stage === 'host') throw new Stop();
    };
    await expect(s.create({ id, host: 'neon' }, { onStage })).rejects.toBeInstanceOf(Stop);
    await s.retire(id);
    const projectId = s.neon.projects()[0]?.id ?? '';
    await fetch(`${s.neon.apiUrl}/projects/${projectId}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${s.env.NEON_API_KEY}` },
    });
    const refused = await cmd(removeArgs(id));
    expect([refused.code, refused.out, refused.err.length]).toEqual([1, [], 1]);
    expect(refused.err[0]).toMatch(new RegExp(` with --project-gone ${projectId}$`));
    expect(await s.row(id)).toMatchObject({ provider_ref: { projectId } });
    expect(await cmd([...removeArgs(id), '--project-gone', projectId])).toEqual({
      code: 0,
      out: [
        `${id}: warning: project ${projectId} is taken as gone on the word of the operator (--project-gone)`,
        `${id}: its credentials and its version record are deleted; neon holds no database of it`,
        `${id}: its row stays retired; the id is not used again`,
      ],
      err: [],
    });
  });

  it('refuses a wrong key with one line that says to run again', async () => {
    const id = s.id();
    const ran = await cmd(createArgs(id, 'neon'), { ...s.env, NEON_API_KEY: WRONG_KEY });
    expect(ran.code).toBe(1);
    expect(ran.out).toEqual([`${id}: registered`]);
    expect(ran.err).toHaveLength(1);
    expect(ran.err[0]).toMatch(/^db:create: .*HTTP status 401/);
    expect(ran.err[0]?.endsWith(AGAIN)).toBe(true);
    expect(await s.row(id)).toMatchObject({ state: 'preparing' });
  });

  it('refuses a missing key, the region ca and a missing key ring, leaving no row', async () => {
    const id = s.id();
    const env = (name: string) => {
      const out = { ...s.env };
      delete out[name];
      return out;
    };
    const cases: [string[], Record<string, string | undefined>, RegExp][] = [
      [createArgs(id, 'neon'), env('NEON_API_KEY'), /^db:create: NEON_API_KEY is not set$/],
      [createArgs(id, 'neon', 'ca'), s.env, /^db:create: Neon has no region for ca/],
      [
        createArgs(id, 'local'),
        env('DATABASE_SECRET_KEYS'),
        /^db:create: DATABASE_SECRET_KEYS is not set$/,
      ],
    ];
    for (const [argv, vars, message] of cases) {
      const ran = await cmd(argv, vars);
      expect([ran.code, ran.out, ran.err.length]).toEqual([1, [], 1]);
      expect(ran.err[0]).toMatch(message);
    }
    expect(await s.row(id)).toBeUndefined();
  });
});

describe('a standby', { timeout: CASE_MS }, () => {
  it('configured in the caller environment: one line, no row, also beside a target', async () => {
    const id = s.id();
    const env = { ...s.env, STANDBY_URLS: 'postgres://u:hidden-SECRET@h/d' };
    for (const argv of [
      createArgs(id, 'local'),
      [...createArgs(id, 'local'), '--target', 'multi'],
    ]) {
      const ran = await cmd(argv, env);
      expect([ran.code, ran.out, ran.err.length]).toEqual([1, [], 1]);
      expect(ran.err[0]).toMatch(/^db:create: a standby is configured \(STANDBY_URLS\)/);
      expect(ran.err[0]).not.toContain('hidden-SECRET');
    }
    expect(await s.row(id)).toBeUndefined();
    expect(await multi.sql`select id from platform.databases where id = ${id}`).toHaveLength(0);
  });

  it('marks the platform database primary: warns before the first stage, then active', async () => {
    const id = s.id();
    await s.sql`update standby.state set role = 'primary' where id = 1`;
    let ran: Ran;
    try {
      ran = await cmd(createArgs(id, 'local'));
    } finally {
      await s.sql`update standby.state set role = 'none' where id = 1`;
    }
    expectCreated(ran, id, 'local', [
      `${id}: warning: the platform database is the primary of a standby: if the GitHub secret STANDBY_URLS is set, every release stops once this database exists, until track TS7C; ${RUNBOOK}`,
    ]);
  });
});

describe('a target', { timeout: CASE_MS }, () => {
  it('creates in the platform database of multi with the key of the caller only', async () => {
    const { id } = multi;
    const ring = newRing();
    const queueRing = newRing();
    const ran = await cmd([...createArgs(id, 'local'), '--target', 'multi'], {
      DATABASE_SECRET_KEYS: ring.text,
      DATABASE_DISPATCH_SECRET_KEYS: queueRing.text,
    });
    for (const { text } of [ring, queueRing]) {
      expect(ran.out.join('\n')).not.toContain(text.slice(text.indexOf(':') + 1));
    }
    expectCreated(ran, id, 'local');
    const [row] =
      await multi.sql`select state, accepts_new from platform.databases where id = ${id}`;
    expect({ ...row }).toEqual({ state: 'active', accepts_new: false });
    expect(await s.row(id)).toBeUndefined();
  });
});
