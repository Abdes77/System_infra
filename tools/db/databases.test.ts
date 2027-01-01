// TS6AS08: `pnpm db:databases` (docs/design/part-30.md 2.11). The command line parser and the
// functions run in-process; the child process (`tsx tools/db/databases.mjs`) runs once for each
// of `add`, `list` and `set-credential`. Registry rows live in a platform database of this file's
// own, a copy of the run's scratch template made in `beforeAll` and dropped in `afterAll` (these
// cases change registry rows other files read). Keys, passwords and ids are made at run time.
import { spawnSync } from 'node:child_process';
import { randomBytes, randomInt } from 'node:crypto';
import { Readable } from 'node:stream';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../packages/db/src/env.ts';
import { newId } from '../../packages/db/src/id.ts';
import {
  credentialAad,
  loadRoleKeys,
  loadSecretKeys,
  openSecret,
  type RingKey,
  sealSecret,
} from '../../packages/db/src/seal.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from '../../packages/db/test/registry/scratch.ts';
import { main, parseDatabasesArgs } from './databases.mjs';

// This file shares its worker's modules: it puts back what it changes (vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const SCRATCH_PREFIX = 'erp_ts6a_dbcmd_';
const run = `c${randomBytes(4).toString('hex')}`;
const id = (suffix: string): string => `${run}${suffix}`;
const ring = (kid: string): string => `${kid}:${randomBytes(32).toString('base64')}`;

type Sql = ReturnType<typeof postgres>;

let scratch = '';
let env: Env = {};
let owner: Sql | undefined;
const K1 = ring('k1');
const K2 = ring('k2');
/** The ring of the queue's credential (TS6BS14d); its key is called like the other ring's. */
const Q1 = ring('k1');
const QUEUE = 'DATABASE_DISPATCH_SECRET_KEYS';

const sql = (): Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};

interface Ran {
  code: number;
  out: string[];
  err: string[];
}

/**
 * Runs the command in-process with `stdin` as its standard input, `keys` as the key ring and
 * `queue` as that of the `dispatch` credentials.
 */
async function cmd(argv: string[], stdin = '', keys = K1, queue?: string): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    {
      stdin: Readable.from([stdin]),
      stdout: { write: (t: string) => void out.push(t.trimEnd()) },
      stderr: { write: (t: string) => void err.push(t.trimEnd()) },
    },
    { ...env, DATABASE_SECRET_KEYS: keys, [QUEUE]: queue },
  );
  return { code, out, err };
}

const refusal = (argv: string[]): string => {
  try {
    parseDatabasesArgs(argv);
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error('expected a refusal');
};

/** A plan of the scratch database for the tenant rows (the template holds none). */
const plan = async (): Promise<string> => {
  await sql().unsafe(
    `insert into platform.plans (key, name) values ($1, 'Test') on conflict do nothing`,
    [id('plan')],
  );
  return id('plan');
};

/** A closed region of this file's own database that serves itself: `first` and seven letters. */
async function madeUpRegion(first: string): Promise<string> {
  const letters = Array.from({ length: 7 }, () => String.fromCharCode(97 + randomInt(26)));
  const region = `${first}${letters.join('')}`;
  await sql().unsafe(
    'insert into platform.regions (id, serving_region, open) values ($1, $1, false)',
    [region],
  );
  return region;
}

const row = async (databaseId: string) =>
  (
    await sql().unsafe(
      `select state, accepts_new, kind, host, region, max_tenants, max_bytes::text as max_bytes,
              provider_ref, note from platform.databases where id = $1`,
      [databaseId],
    )
  )[0];

const sealedOf = async (databaseId: string, role: string) =>
  (
    await sql().unsafe(
      `select sealed, key_id from platform.database_credentials where database_id = $1 and role = $2`,
      [databaseId, role],
    )
  )[0] as { sealed: string; key_id: string } | undefined;

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  env = envFor(scratch);
  owner = postgres(platformUrlFor('migrator', scratch).toString(), { max: 1, onnotice: () => {} });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

describe('the command line', () => {
  it('reads every command with its options', () => {
    expect(parseDatabasesArgs(['list'])).toEqual({ command: 'list', target: undefined });
    expect(
      parseDatabasesArgs([
        'add',
        '--id',
        'b',
        '--kind',
        'dedicated',
        '--region',
        'eu',
        '--host',
        'neon',
        '--note',
        'for acme',
        '--target',
        'multi',
      ]),
    ).toEqual({
      command: 'add',
      target: 'multi',
      id: 'b',
      kind: 'dedicated',
      region: 'eu',
      host: 'neon',
      note: 'for acme',
    });
    expect(
      parseDatabasesArgs([
        'set',
        '--id',
        'b',
        '--accepts-new',
        'false',
        '--state',
        'draining',
        '--max-tenants',
        '10',
        '--max-bytes',
        '9223372036854775807',
        '--host',
        'local',
        '--provider-ref',
        '{"project":"p1"}',
      ]),
    ).toMatchObject({
      command: 'set',
      id: 'b',
      acceptsNew: false,
      state: 'draining',
      maxTenants: '10',
      maxBytes: '9223372036854775807',
      host: 'local',
      providerRef: { project: 'p1' },
    });
    expect(parseDatabasesArgs(['set-credential', '--id', 'b', '--role', 'client'])).toMatchObject({
      command: 'set-credential',
      id: 'b',
      role: 'client',
    });
    expect(parseDatabasesArgs(['reseal'])).toEqual({ command: 'reseal', target: undefined });
  });

  it('refuses an unknown command or option, a missing or stray argument', () => {
    expect(refusal([])).toMatch(/^usage:/);
    expect(refusal(['frobnicate'])).toMatch(/^unknown command/);
    expect(refusal(['list', '--frob'])).toMatch(/not valid/);
    expect(refusal(['list', 'extra'])).toMatch(/unexpected extra argument/);
    expect(refusal(['list', '--id', 'a'])).toBe('list does not take --id');
    expect(refusal(['reseal', '--id', 'a'])).toBe('reseal does not take --id');
    expect(refusal(['add', '--id', 'b', '--kind', 'shared', '--region', 'eu'])).toBe(
      'add needs --host',
    );
    expect(refusal(['set'])).toBe('set needs --id');
    expect(refusal(['set', '--id', 'b'])).toBe('set needs at least one option besides --id');
    expect(refusal(['set', '--id', 'b', '--role', 'client'])).toBe('set does not take --role');
    expect(refusal(['set-credential', '--id', 'b'])).toBe('set-credential needs --role');
  });

  it('refuses a bad id, kind, state, host, region, role, number or JSON', () => {
    const add = (over: string[]) => [
      'add',
      '--id',
      'b',
      '--kind',
      'shared',
      '--region',
      'eu',
      '--host',
      'local',
      ...over,
    ];
    for (const bad of ['B', '1b', 'b-c', 'b c', 'a'.repeat(32), 'ö']) {
      expect(refusal(['set', '--id', bad, '--state', 'active'])).toMatch(/^--id must be/);
    }
    expect(
      parseDatabasesArgs(['set', '--id', 'a'.repeat(31), '--state', 'active']).id,
    ).toHaveLength(31);
    expect(
      refusal(['add', '--id', 'b', '--kind', 'big', '--region', 'eu', '--host', 'local']),
    ).toBe('--kind must be one of shared, dedicated, restore');
    expect(
      refusal(['add', '--id', 'b', '--kind', 'shared', '--region', 'EU', '--host', 'local']),
    ).toMatch(/^--region must be/);
    expect(
      refusal(['add', '--id', 'b', '--kind', 'shared', '--region', 'eu', '--host', 'aws']),
    ).toBe('--host must be one of neon, postgres, local');
    expect(refusal(['set', '--id', 'b', '--state', 'open'])).toMatch(/^--state must be one of/);
    expect(refusal(['set', '--id', 'b', '--accepts-new', 'yes'])).toBe(
      '--accepts-new must be true or false',
    );
    for (const bad of ['0', '-1', '1.5', 'x', '', '2147483648']) {
      expect(refusal(['set', '--id', 'b', `--max-tenants=${bad}`])).toMatch(
        /^--max-tenants is not/,
      );
    }
    expect(refusal(['set', '--id', 'b', '--max-bytes', '9223372036854775808'])).toMatch(
      /^--max-bytes is not/,
    );
    expect(refusal(['set', '--id', 'b', '--provider-ref', '{nope'])).toBe(
      '--provider-ref is not valid JSON',
    );
    for (const bad of ['[]', '3', 'null', '"s"']) {
      expect(refusal(['set', '--id', 'b', '--provider-ref', bad])).toBe(
        '--provider-ref must be a JSON object',
      );
    }
    expect(refusal(['set-credential', '--id', 'b', '--role', 'Client'])).toMatch(/^--role must be/);
    expect(refusal(['set-credential', '--id', 'b', '--role', 'c'])).toMatch(/^--role must be/);
    expect(refusal(add(['--note']))).toMatch(/not valid/);
  });

  it('refuses a database URL as an argument without repeating it', () => {
    const marker = `marker${randomBytes(6).toString('hex')}`;
    for (const url of [
      `postgres://erp_client:${marker}@db.example.test:5432/x`,
      `postgresql://erp_client@db.example.test/x`,
    ]) {
      for (const argv of [
        ['set-credential', '--id', 'b', '--role', 'client', url],
        ['set-credential', '--id', 'b', '--role', 'client', '--url', url],
        ['set-credential', '--id', 'b', '--role', 'client', `--url=${url}`],
        [
          'add',
          '--id',
          'b',
          '--kind',
          'shared',
          '--region',
          'eu',
          '--host',
          'local',
          '--note',
          url,
        ],
      ]) {
        const message = refusal(argv);
        expect(message).toMatch(/standard input/);
        expect(message).not.toContain(marker);
        expect(message).not.toContain('example.test');
      }
    }
  });

  it('refuses a --note that holds a user and a password without a scheme, and takes a mail address', () => {
    const marker = `marker${randomBytes(6).toString('hex')}`;
    const note = (text: string) =>
      `add --id b --kind shared --region eu --host local --note`.split(' ').concat(text);
    for (const text of [
      `erp_client:${marker}@db.example.test/x`,
      `moved from erp_client:${marker}@db.example.test:5432/x today`,
      `erp_client:a"${marker}/b@db.example.test`,
      `:${marker}@db.example.test`,
      `erp_client:@${marker}@db.example.test/x`,
    ]) {
      expect(refusal(note(text)), text).toBe(
        'a database URL was given as an argument; set-credential reads it from standard input',
      );
      expect(refusal([...note('x').slice(0, -2), `--note=${text}`])).toMatch(/standard input/);
    }
    for (const text of [
      'ask anna@example.test',
      'for acme; contact: anna@example.test, from 10:30 on',
      'Anna <anna@example.test>: https://example.test/a',
    ]) {
      expect(parseDatabasesArgs(note(text))).toMatchObject({ note: text });
    }
  });
});

describe('add, list and set', () => {
  const A = id('a');

  it('registers a database as preparing and not accepting, and lists it (child process)', async () => {
    const child = spawnSync(
      'node_modules/.bin/tsx',
      [
        'tools/db/databases.mjs',
        'add',
        '--id',
        A,
        '--kind',
        'shared',
        '--region',
        'eu',
        '--host',
        'local',
        '--note',
        'first',
      ],
      { cwd: process.cwd(), encoding: 'utf8', env: { ...process.env, ...env } },
    );
    expect(child.status).toBe(0);
    expect(child.stdout).toContain(`database ${A} registered`);
    expect(await row(A)).toMatchObject({
      state: 'preparing',
      accepts_new: false,
      kind: 'shared',
      host: 'local',
      region: 'eu',
      note: 'first',
    });
    const listed = spawnSync('node_modules/.bin/tsx', ['tools/db/databases.mjs', 'list'], {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    expect(listed.status).toBe(0);
    const lines = listed.stdout.trim().split('\n');
    expect(lines.some((l) => l.startsWith('main '))).toBe(true);
    expect(lines.find((l) => l.startsWith(`${A} `))).toBe(
      `${A} kind=shared host=local region=eu state=preparing accepting=no max_tenants=2000 max_bytes=1099511627776 credentials=-`,
    );
    expect(listed.stdout).not.toMatch(/postgres(ql)?:\/\//);
  }, 60_000);

  it('refuses a second add of the same id with one sentence', async () => {
    const r = await cmd([
      'add',
      '--id',
      A,
      '--kind',
      'shared',
      '--region',
      'eu',
      '--host',
      'local',
    ]);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([`db:databases: database ${A} is already registered`]);
  });

  it('never places a tenant on a preparing database', async () => {
    const region = await madeUpRegion('z');
    const own = id('r');
    expect(
      (await cmd(['add', '--id', own, '--kind', 'shared', '--region', region, '--host', 'local']))
        .code,
    ).toBe(0);
    const tenantId = newId();
    const insert = sql().unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'Placement', $2, 'active', null, $3, $4)`,
      [tenantId, `p${tenantId.replaceAll('-', '').slice(-20)}`, own, await plan()],
    );
    await expect(insert).rejects.toMatchObject({ message: 'NO_DATABASE' });
  });

  it('changes limits, host and provider reference and sets updated_at', async () => {
    // In use already: closing it to new tenants needs no gate, while coming into service does.
    await sql().unsafe(`update platform.databases set state = 'active' where id = $1`, [A]);
    const before = (
      await sql().unsafe(
        `select extract(epoch from updated_at)::float8 as t from platform.databases where id = $1`,
        [A],
      )
    )[0];
    const r = await cmd([
      'set',
      '--id',
      A,
      '--max-tenants',
      '7',
      '--max-bytes',
      '123456789012',
      '--host',
      'neon',
      '--provider-ref',
      '{"project":"p1"}',
      '--state',
      'draining',
    ]);
    expect(r.err).toEqual([]);
    expect(r).toMatchObject({ code: 0, out: [`database ${A} updated`] });
    expect(await row(A)).toMatchObject({
      max_tenants: 7,
      max_bytes: '123456789012',
      host: 'neon',
      provider_ref: { project: 'p1' },
      state: 'draining',
      accepts_new: false,
    });
    const after = (
      await sql().unsafe(
        `select extract(epoch from updated_at)::float8 as t from platform.databases where id = $1`,
        [A],
      )
    )[0];
    expect(Number(after?.t)).toBeGreaterThan(Number(before?.t));
    expect((await cmd(['set', '--id', id('missing'), '--max-tenants', '3'])).err[0]).toBe(
      `db:databases: no database ${id('missing')} in the registry`,
    );
  });

  it('reports DATABASE_IN_USE as a plain sentence', async () => {
    const used = id('u');
    const region = await madeUpRegion('y');
    await cmd(['add', '--id', used, '--kind', 'shared', '--region', region, '--host', 'local']);
    // Opened by the owner (the gate of `set` needs a migrated database), so the placement trigger
    // puts the tenant there.
    await sql().unsafe(
      `update platform.databases set state = 'active', accepts_new = true where id = $1`,
      [used],
    );
    const tenantId = newId();
    await sql().unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'In use', $2, 'active', null, $3, $4)`,
      [tenantId, `p${tenantId.replaceAll('-', '').slice(-20)}`, used, await plan()],
    );
    for (const state of ['disabled', 'retired']) {
      const r = await cmd(['set', '--id', used, '--state', state]);
      expect(r.code).toBe(1);
      expect(r.err).toEqual([
        `db:databases: database ${used} still serves tenants, so it cannot be disabled or retired`,
      ]);
    }
    expect((await row(used))?.state).toBe('active');
  });

  it('marks a retired row in the list', async () => {
    await cmd(['set', '--id', A, '--state', 'retired']);
    const r = await cmd(['list']);
    expect(r.out.find((l) => l.startsWith(`${A} `))).toMatch(/state=retired .*\(retired\)$/);
  });

  it('shows beside the state that a database was given up as lost, and when', async () => {
    const lost = id('lost');
    await cmd(['add', '--id', lost, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    await cmd(['set', '--id', lost, '--state', 'disabled']);
    const line = async () =>
      (await cmd(['list'])).out.find((l) => l.startsWith(`${lost} `))?.split(' accepting=')[0];
    expect(await line()).toBe(`${lost} kind=shared host=local region=eu state=disabled`);
    await sql().unsafe(
      `update platform.databases set lost_at = '2027-01-01T10:00:00Z' where id = $1`,
      [lost],
    );
    expect(await line()).toBe(
      `${lost} kind=shared host=local region=eu state=disabled lost=2027-01-01T10:00:00.000Z`,
    );
  });
});

describe('the gate of --accepts-new true and --state active', () => {
  const G = id('g');
  const S = id('s');
  const tenantEnv = (databaseId: string): Env => ({
    [`TENANT_DATABASE_URL_${databaseId.toUpperCase()}`]: platformUrlFor(
      'migrator',
      scratch,
    ).toString(),
  });

  async function gated(databaseId: string, argv: string[], extra: Env = {}): Promise<Ran> {
    const saved = env;
    env = { ...env, ...extra };
    try {
      return await cmd(['set', '--id', databaseId, ...argv]);
    } finally {
      env = saved;
    }
  }

  it('refuses a database without its own id or with another one, accepts it once it matches', async () => {
    await cmd(['add', '--id', G, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    const extra = tenantEnv(G);
    // The scratch database says it is `main`.
    const other = await gated(G, ['--accepts-new', 'true'], extra);
    expect(other.code).toBe(1);
    expect(other.err).toEqual([
      `db:databases: the database reached for ${G} says it is main; migrate it under its own id first`,
    ]);
    // No row at all.
    const saved = (
      await sql().unsafe(`delete from hosting.settings where key = 'database_id' returning *`)
    )[0];
    try {
      const none = await gated(G, ['--state', 'active'], extra);
      expect(none.err).toEqual([
        `db:databases: database ${G} holds no id of its own yet; migrate it with its environment URL first`,
      ]);
      await sql().unsafe(`insert into hosting.settings (key, value) values ('database_id', $1)`, [
        G,
      ]);
      // Own id matches, one tenant migration pending.
      const migration = (
        await sql().unsafe(
          `delete from meta.schema_migrations
            where kind = 'tenant'
              and name = (select max(name) from meta.schema_migrations where kind = 'tenant')
           returning *`,
        )
      )[0];
      try {
        const pending = await gated(G, ['--accepts-new', 'true'], extra);
        expect(pending.err).toEqual([
          `db:databases: database ${G} has 1 pending tenant migration(s); migrate it with its environment URL first`,
        ]);
        expect(await row(G)).toMatchObject({ state: 'preparing', accepts_new: false });
      } finally {
        await sql().unsafe(
          `insert into meta.schema_migrations select * from json_populate_record(null::meta.schema_migrations, $1::text::json)`,
          [JSON.stringify(migration)],
        );
      }
      const ok = await gated(G, ['--state', 'active', '--accepts-new', 'true'], extra);
      expect(ok).toMatchObject({ code: 0, out: [`database ${G} updated`] });
      expect(await row(G)).toMatchObject({ state: 'active', accepts_new: true });
    } finally {
      await sql().unsafe(`delete from hosting.settings where key = 'database_id'`);
      await sql().unsafe(`insert into hosting.settings (key, value) values ('database_id', $1)`, [
        String(saved?.value),
      ]);
    }
  }, 60_000);

  it('does not gate closing a database, and refuses one with no way to reach it', async () => {
    expect((await cmd(['set', '--id', G, '--accepts-new', 'false'])).code).toBe(0);
    expect((await cmd(['set', '--id', G, '--state', 'draining'])).code).toBe(0);
    await cmd(['add', '--id', S, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    const r = await cmd(['set', '--id', S, '--state', 'active']);
    expect(r.err).toEqual([
      `db:databases: database ${S} has no environment URL and no migrator credential, so it cannot be checked`,
    ]);
  });

  it('reaches a database by its sealed migrator credential', async () => {
    const url = platformUrlFor('migrator', scratch).toString();
    expect((await cmd(['set-credential', '--id', S, '--role', 'migrator'], url)).code).toBe(0);
    const wrong = await cmd(['set', '--id', S, '--accepts-new', 'true']);
    expect(wrong.err).toEqual([
      `db:databases: the database reached for ${S} says it is main; migrate it under its own id first`,
    ]);
    // The sealed credential opens only with the keys that sealed it.
    const other = await cmd(['set', '--id', S, '--accepts-new', 'true'], '', ring('k9'));
    expect(other.err).toEqual([
      `db:databases: the migrator credential of ${S} does not open with the keys`,
    ]);
    const saved = (
      await sql().unsafe(
        `update hosting.settings set value = $1 where key = 'database_id' returning *`,
        [S],
      )
    )[0];
    try {
      expect(await cmd(['set', '--id', S, '--accepts-new', 'true'])).toMatchObject({ code: 0 });
      expect(await row(S)).toMatchObject({ accepts_new: true });
    } finally {
      await sql().unsafe(`update hosting.settings set value = 'main' where key = 'database_id'`);
      expect(saved).toBeDefined();
    }
  }, 60_000);
});

describe('set-credential', () => {
  const C = id('c');
  const clientUrl = (): string => platformUrlFor('client', scratch).toString();

  it('seals the URL from standard input under the first key (child process)', async () => {
    await cmd(['add', '--id', C, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    const child = spawnSync(
      'node_modules/.bin/tsx',
      ['tools/db/databases.mjs', 'set-credential', '--id', C, '--role', 'client'],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        input: `${clientUrl()}\n`,
        env: { ...process.env, ...env, DATABASE_SECRET_KEYS: K1 },
      },
    );
    expect(child.status).toBe(0);
    expect(child.stdout.trim()).toBe(`credential of ${C} for role client sealed with key k1`);
    expect(child.stdout + child.stderr).not.toMatch(/postgres(ql)?:\/\//);
    const stored = await sealedOf(C, 'client');
    expect(stored?.key_id).toBe('k1');
    expect(stored?.sealed.startsWith('v1.k1.')).toBe(true);
    expect(stored?.sealed).not.toContain('erp_client');
    expect(
      openSecret(
        stored?.sealed ?? '',
        credentialAad(C, 'client'),
        loadSecretKeys({ DATABASE_SECRET_KEYS: K1 }),
      ),
    ).toBe(clientUrl());
  }, 60_000);

  it('replaces the credential of the same role and lists role names only', async () => {
    const again = await cmd(['set-credential', '--id', C, '--role', 'client'], clientUrl(), K2);
    expect(again.out).toEqual([`credential of ${C} for role client sealed with key k2`]);
    expect((await sealedOf(C, 'client'))?.key_id).toBe('k2');
    await cmd(
      ['set-credential', '--id', C, '--role', 'admin'],
      platformUrlFor('admin', scratch).toString(),
    );
    const line = (await cmd(['list'])).out.find((l) => l.startsWith(`${C} `));
    expect(line?.endsWith('credentials=admin,client')).toBe(true);
    expect(line).not.toMatch(/postgres|erp_/);
  });

  it('refuses a URL whose user is not erp_<role>, a bad URL, an empty input and an unknown database', async () => {
    const marker = `marker${randomBytes(6).toString('hex')}`;
    const wrongUser = `postgres://erp_admin:${marker}@db.example.test/x`;
    for (const [input, expected] of [
      [wrongUser, 'the user of the URL is not erp_client'],
      [`postgres://db.example.test/x`, 'the user of the URL is not erp_client'],
      [
        `mysql://erp_client:${marker}@db.example.test/x`,
        'standard input does not hold a postgres:// or postgresql:// URL',
      ],
      [
        `postgres://erp_client:${marker}@/`,
        'standard input does not hold a postgres:// or postgresql:// URL',
      ],
      [
        `postgres://erp_client:${marker}@db.example.test/x extra`,
        'standard input does not hold a postgres:// or postgresql:// URL',
      ],
      [
        `postgres://erp_client:${marker}@db.example.test/x`,
        'the URL must have sslmode=verify-full, because its server is not this machine',
      ],
      [
        `postgres://erp_client:${marker}@db.example.test/x?sslmode=verify-full&sslmode=require`,
        'the URL must have sslmode=verify-full, because its server is not this machine',
      ],
      [
        `postgres://erp_client:${marker}@db.example.test/x?sslmode=verify-full&user=erp_admin`,
        'the URL may have no parameter but sslmode, channel_binding and connect_timeout, each once',
      ],
      [`${marker}`, 'standard input does not hold a postgres:// or postgresql:// URL'],
      ['  \n', 'standard input is empty; pipe the URL in'],
    ] as const) {
      const r = await cmd(['set-credential', '--id', C, '--role', 'client'], input);
      expect(r.code).toBe(1);
      expect(r.err).toEqual([`db:databases: ${expected}`]);
    }
    const missing = await cmd(
      ['set-credential', '--id', id('nope'), '--role', 'client'],
      `postgres://erp_client:${marker}@db.example.test/x?sslmode=verify-full`,
    );
    expect(missing.err).toEqual([`db:databases: no database ${id('nope')} in the registry`]);
    const noKeys = await cmd(['set-credential', '--id', C, '--role', 'client'], clientUrl(), '');
    expect(noKeys.err).toEqual(['db:databases: DATABASE_SECRET_KEYS is not set']);
  });
});

describe('set-credential --role dispatch', () => {
  const HOST = 'ep-made-up-a1b2c3d4.eu-central-1.aws.neon.tech';
  const PASSWORD = 'hidden-dispatch-SECRET';
  const hosted = `postgres://erp_dispatch:${PASSWORD}@${HOST}/erp?sslmode=verify-full`;
  const D = id('disp');
  const argv = ['set-credential', '--id', D, '--role', 'dispatch'];

  afterAll(() => sql()`delete from platform.database_credentials where database_id = ${D}`);

  it('stores the URL of a hosted server under the ring of the queue, and nothing without that ring', async () => {
    await cmd(['add', '--id', D, '--kind', 'dedicated', '--region', 'eu', '--host', 'neon']);
    for (const state of ['preparing', 'disabled', 'active']) {
      await sql()`update platform.databases set state = ${state} where id = ${D}`;
      const ran = await cmd(argv, hosted);
      expect(ran).toEqual({ code: 1, out: [], err: [`db:databases: ${QUEUE} is not set`] });
      expect(await sealedOf(D, 'dispatch')).toBeUndefined();
    }
    await sql()`update platform.databases set state = 'preparing' where id = ${D}`;
    // The other ring is not asked for; neither is the new one for another role (every case above).
    expect(await cmd(argv, hosted, '', Q1)).toEqual({
      code: 0,
      out: [`credential of ${D} for role dispatch sealed with key k1`],
      err: [],
    });
    const { sealed = '' } = (await sealedOf(D, 'dispatch')) ?? {};
    const aad = credentialAad(D, 'dispatch');
    expect(openSecret(sealed, aad, loadRoleKeys('dispatch', { [QUEUE]: Q1 }))).toBe(hosted);
    expect(() => openSecret(sealed, aad, loadSecretKeys({ DATABASE_SECRET_KEYS: K1 }))).toThrow();
  });

  it('refuses a malformed ring, and in every command a key that stands in both', async () => {
    const before = await sealedOf(D, 'dispatch');
    expect((await cmd(argv, hosted, K1, 'k1:broken')).err).toEqual([
      `db:databases: ${QUEUE} entry 1 is not the base64 of exactly 32 bytes`,
    ]);
    // Under another name, and behind a key of its own.
    const shared = `${Q1},k5:${K1.slice(3)}`;
    for (const args of [
      argv,
      ['set-credential', '--id', D, '--role', 'client'],
      ['reseal'],
      ['set', '--id', D, '--state', 'active'],
    ]) {
      const ran = await cmd(args, hosted, K1, shared);
      expect(ran).toEqual({
        code: 1,
        out: [],
        err: [
          `db:databases: a key stands in both DATABASE_SECRET_KEYS and ${QUEUE}; make a new one for ${QUEUE}`,
        ],
      });
    }
    expect(await sealedOf(D, 'dispatch')).toEqual(before);
  });
});

describe('reseal of both rings', () => {
  const [R, S] = [id('ra'), id('rb')];
  const dispatchUrl = 'postgres://erp_dispatch:hidden-SECRET@localhost/none';
  /** Rows of the case alone: the others' are put aside. */
  const seal = async (db: string, role: string, ring: RingKey[], url = dispatchUrl) =>
    sql().unsafe(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, $2, $3, $4)
       on conflict (database_id, role) do update
         set sealed = excluded.sealed, key_id = excluded.key_id`,
      [db, role, sealSecret(url, credentialAad(db, role), ring), ring[0]?.kid ?? ''],
    );
  const shared = (text: string) => loadSecretKeys({ DATABASE_SECRET_KEYS: text });
  const own = (text: string) => loadRoleKeys('dispatch', { [QUEUE]: text });
  const opens = async (db: string, role: string, ring: RingKey[]): Promise<boolean> => {
    try {
      openSecret((await sealedOf(db, role))?.sealed ?? '', credentialAad(db, role), ring);
      return true;
    } catch {
      return false;
    }
  };
  let aside: Record<string, unknown>[] = [];

  beforeAll(async () => {
    aside = await sql()`delete from platform.database_credentials returning *`;
    await sql()`insert into platform.databases (id, region, kind, host, state)
                select unnest(${[R, S]}::text[]), 'eu', 'shared', 'local', 'disabled'`;
  });
  beforeEach(async () => {
    await sql()`delete from platform.database_credentials`;
    await seal(R, 'client', shared(K1));
  });
  afterAll(async () => {
    await sql()`delete from platform.database_credentials`;
    await sql()`delete from platform.databases where id = any(${[R, S]})`;
    for (const { database_id, role, sealed, key_id } of aside) {
      await sql()`insert into platform.database_credentials (database_id, role, sealed, key_id)
                  values (${String(database_id)}, ${String(role)}, ${String(sealed)}, ${String(key_id)})`;
    }
  });
  /** The lines without the one about creations under way. */
  const reseal = async (keys: string, queue?: string): Promise<Ran> => {
    const ran = await cmd(['reseal'], '', keys, queue);
    return { ...ran, out: ran.out.filter((line) => !line.startsWith('still being created')) };
  };

  it('moves a row from before there were two rings, also when both start with a key called k1', async () => {
    await seal(R, 'dispatch', shared(K1));
    await seal(S, 'dispatch', own(Q1));
    expect(await opens(R, 'dispatch', own(Q1))).toBe(false);
    expect(await reseal(K1, Q1)).toEqual({
      code: 0,
      out: [
        'already under key k1: 1 row(s)',
        'dispatch: resealed from key k1 of DATABASE_SECRET_KEYS: 1 row(s)',
        `dispatch: already under key k1 of ${QUEUE}: 1 row(s)`,
      ],
      err: [],
    });
    expect(await opens(R, 'dispatch', own(Q1))).toBe(true);
    expect(await opens(R, 'dispatch', shared(K1))).toBe(false);
    expect(await opens(R, 'client', shared(K1))).toBe(true);
    expect((await reseal(K1, Q1)).out).toEqual([
      'already under key k1: 1 row(s)',
      `dispatch: already under key k1 of ${QUEUE}: 2 row(s)`,
    ]);
  });

  it('rotates each ring alone', async () => {
    await seal(R, 'dispatch', own(Q1));
    const next = ring('k2');
    expect((await reseal(K1, `${next},${Q1}`)).out).toEqual([
      'already under key k1: 1 row(s)',
      `dispatch: resealed from key k1 of ${QUEUE}: 1 row(s)`,
      `dispatch: already under key k2 of ${QUEUE}: 0 row(s)`,
    ]);
    expect(await sealedOf(R, 'dispatch')).toMatchObject({ key_id: 'k2' });
    expect(await opens(R, 'dispatch', own(next))).toBe(true);
    expect((await reseal(`${K2},${K1}`, next)).out).toEqual([
      'resealed from key k1: 1 row(s)',
      'already under key k2: 0 row(s)',
      `dispatch: already under key k2 of ${QUEUE}: 1 row(s)`,
    ]);
  });

  it('does the other roles without the ring of the queue, or with a dispatch row that opens with neither', async () => {
    await seal(R, 'dispatch', shared(K1));
    await seal(S, 'dispatch', own(ring('k1')));
    const rows = async () => [await sealedOf(R, 'dispatch'), await sealedOf(S, 'dispatch')];
    const before = await rows();
    for (const [queue, message] of [
      [undefined, `${QUEUE} is not set; the dispatch credentials of ${R}, ${S} stay as they are`],
      ['k1:broken', `${QUEUE} entry 1 is not the base64 of exactly 32 bytes`],
      [
        Q1,
        `the dispatch credentials of ${S} open neither with ${QUEUE} nor with DATABASE_SECRET_KEYS; no dispatch credential was changed`,
      ],
    ] as const) {
      await seal(R, 'client', shared(K1));
      expect(await reseal(`${K2},${K1}`, queue)).toEqual({
        code: 1,
        out: ['resealed from key k1: 1 row(s)', 'already under key k2: 0 row(s)'],
        err: [`db:databases: ${message}`],
      });
      expect(await opens(R, 'client', shared(K2))).toBe(true);
      expect(await rows()).toEqual(before);
    }
  });

  it('does the queue’s ring also when a row of the other one does not open', async () => {
    await seal(R, 'client', shared(ring('k1')));
    await seal(R, 'dispatch', shared(K1));
    const ran = await reseal(K1, Q1);
    // Its key has the name of the first one, and still it is not called done.
    expect(ran.err).toEqual([
      `db:databases: the credential of ${R} for role client does not open with the keys; nothing was changed`,
    ]);
    expect(ran.code).toBe(1);
    expect(await opens(R, 'dispatch', own(Q1))).toBe(true);
  });
});

describe('reseal', () => {
  const X = id('x');
  const Y = id('y');
  const both = `${K2},${K1}`;
  const preparingLine = async (): Promise<string> => {
    const rows =
      await sql()`select id from platform.databases where state = 'preparing' order by id`;
    const ids = rows.map((r) => String(r.id)).join(', ');
    return `still being created: ${ids}; a creation that is running stores its credentials under the key it began with, so run reseal again before the old key goes out`;
  };

  it('re-encrypts with the first key, counts by key id and leaves the rest alone', async () => {
    for (const db of [X, Y]) {
      await cmd(['add', '--id', db, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    }
    const url = (role: string): string => platformUrlFor(role as 'client', scratch).toString();
    // Two rows under k1; k2 comes in front of it; a third row is sealed under k2 at once.
    await cmd(['set-credential', '--id', X, '--role', 'client'], url('client'), K1);
    await cmd(['set-credential', '--id', X, '--role', 'admin'], url('admin'), K1);
    await cmd(['set-credential', '--id', Y, '--role', 'client'], url('client'), both);
    const kids = (
      await sql().unsafe(
        `select split_part(sealed, '.', 2) as kid from platform.database_credentials`,
      )
    ).map((x) => String(x.kid));
    const old = kids.filter((k) => k === 'k1').length;
    const current = kids.filter((k) => k === 'k2').length;
    expect(old).toBeGreaterThanOrEqual(2);
    const underWay = await preparingLine();
    const r = await cmd(['reseal'], '', both);
    expect(r.code).toBe(0);
    expect(r.out).toEqual([
      `resealed from key k1: ${old} row(s)`,
      `already under key k2: ${current} row(s)`,
      underWay,
    ]);
    const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: K2 });
    for (const [db, role] of [
      [X, 'client'],
      [X, 'admin'],
      [Y, 'client'],
    ] as const) {
      const stored = await sealedOf(db, role);
      expect(stored?.key_id).toBe('k2');
      expect(openSecret(stored?.sealed ?? '', credentialAad(db, role), keys)).toBe(url(role));
    }
    // A second run changes nothing.
    const again = await cmd(['reseal'], '', both);
    expect(again.out).toEqual([`already under key k2: ${old + current} row(s)`, underWay]);
    expect(again.err).toEqual([]);
  });

  it('names the databases whose creation is under way, and says to run it again', async () => {
    const line = await preparingLine();
    expect(line).toMatch(new RegExp(`\\b${X}, ${Y}\\b`));
    expect((await cmd(['reseal'], '', both)).out.at(-1)).toBe(line);
    // Without one there is nothing to say.
    const preparing = await sql()`select id from platform.databases where state = 'preparing'`;
    await sql()`update platform.databases set state = 'disabled' where state = 'preparing'`;
    try {
      const { code, out } = await cmd(['reseal'], '', both);
      expect([code, out.length, out[0]?.startsWith('already under key k2: ')]).toEqual([
        0,
        1,
        true,
      ]);
    } finally {
      await sql()`update platform.databases set state = 'preparing'
                   where id = any(${preparing.map((r) => String(r.id))})`;
    }
  });

  it('is all or nothing: a value that does not open stops it with every row as it was', async () => {
    const Z = id('z');
    await cmd(['add', '--id', Z, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    await cmd(
      ['set-credential', '--id', Y, '--role', 'admin'],
      platformUrlFor('admin', scratch).toString(),
      K1,
    );
    await cmd(
      ['set-credential', '--id', Z, '--role', 'client'],
      platformUrlFor('client', scratch).toString(),
      K1,
    );
    await sql().unsafe(
      `update platform.database_credentials set sealed = 'v1.k1.broken', key_id = 'k1'
        where database_id = $1`,
      [Z],
    );
    const before = await sql().unsafe(
      `select database_id, role, sealed, key_id from platform.database_credentials order by 1, 2`,
    );
    const r = await cmd(['reseal'], '', both);
    expect(r.code).toBe(1);
    expect(r.err).toEqual([
      `db:databases: the credential of ${Z} for role client does not open with the keys; nothing was changed`,
    ]);
    const after = await sql().unsafe(
      `select database_id, role, sealed, key_id from platform.database_credentials order by 1, 2`,
    );
    expect(after.map((x) => ({ ...x }))).toEqual(before.map((x) => ({ ...x })));
    // Sealed under a key no longer in the list does not open either.
    const removed = await cmd(['reseal'], '', ring('k7'));
    expect(removed.code).toBe(1);
  });
});

describe('sleep', () => {
  const ids = ['s1', 's2', 's3', 's4', 's5', 's6'].map(id);
  const [D1, D2] = ids as [string, string];
  const setCursor = (name: string, value: unknown) =>
    sql().unsafe('select platform_api.job_cursor_set($1, $2)', [name, JSON.stringify(value)]);
  /** The switch as the processes read it (`readSleepSwitch`). */
  const word = async () => {
    const [r] = await sql().unsafe(`select platform_api.job_cursor_get('jobs.sleep') as c`);
    return r?.c ? JSON.parse(String(r.c)) : null;
  };
  /** The column `sleep` of a database in the list. */
  const column = async (databaseId: string) =>
    (await cmd(['list'])).out
      .find((l) => l.startsWith(`${databaseId} `))
      ?.match(/ sleep=(.*)$/)?.[1];

  beforeAll(async () => {
    for (const one of ids) {
      await cmd(['add', '--id', one, '--kind', 'dedicated', '--region', 'eu', '--host', 'local']);
    }
  });

  it('sleep-command: takes on or off and an id, nothing else', async () => {
    expect(parseDatabasesArgs(['sleep', 'on'])).toEqual({
      command: 'sleep',
      target: undefined,
      word: 'on',
    });
    expect(parseDatabasesArgs(['sleep', 'off', '--id', 'b', '--target', 'multi'])).toEqual({
      command: 'sleep',
      target: 'multi',
      word: 'off',
      id: 'b',
    });
    for (const argv of [['sleep'], ['sleep', 'maybe'], ['sleep', '--id', 'b']]) {
      expect(refusal(argv)).toBe('sleep needs on or off');
    }
    expect(refusal(['sleep', 'on', 'off'])).toMatch(/^unexpected extra argument/);
    expect(refusal(['sleep', 'on', '--state', 'active'])).toBe('sleep does not take --state');
  });

  it('sleep-command: off for everybody until switched on; one id more or less, twice the same, and an unknown id', async () => {
    expect(await word()).toBeNull();
    expect([await column(D1), await column('main')]).toEqual(['off', undefined]);

    const on = await cmd(['sleep', 'on']);
    expect(on.code).toBe(0);
    expect(on.out[0]).toBe('sleeping is on for all dedicated databases');
    expect(on.out).toHaveLength(2);
    expect(on.out[1]).toMatch(/^reminder: the alert rules must know sleep.*TS6CS10/);
    expect(await word()).toEqual({ all: 'on', off: [] });
    expect(await column(D1)).toBe('on');

    for (let twice = 0; twice < 2; twice++) {
      expect((await cmd(['sleep', 'off', '--id', D1])).out).toEqual([
        `sleeping is off for database ${D1}`,
      ]);
      expect(await word()).toEqual({ all: 'on', off: [D1] });
    }
    expect([await column(D1), await column(D2)]).toEqual(['off', 'on']);

    // The word for all leaves the one that is kept awake alone, also off and on again.
    expect((await cmd(['sleep', 'off'])).out).toEqual(['sleeping is off for all databases']);
    expect(await word()).toEqual({ all: 'off', off: [D1] });
    expect(await column(D2)).toBe('off');
    expect((await cmd(['sleep', 'on', '--id', D2])).out).toEqual([
      `sleeping is on for database ${D2}, but still off for all`,
    ]);
    expect((await cmd(['sleep', 'on'])).out[0]).toBe(
      `sleeping is on for all dedicated databases; kept awake: ${D1}`,
    );
    expect(await word()).toEqual({ all: 'on', off: [D1] });

    for (let twice = 0; twice < 2; twice++) {
      expect((await cmd(['sleep', 'on', '--id', D1])).out).toEqual([
        `sleeping is on for database ${D1}`,
      ]);
      expect(await word()).toEqual({ all: 'on', off: [] });
    }
    const unknown = await cmd(['sleep', 'off', '--id', id('nope')]);
    expect([unknown.code, unknown.out]).toEqual([1, []]);
    expect(unknown.err).toEqual([`db:databases: no database ${id('nope')} in the registry`]);
    expect(await word()).toEqual({ all: 'on', off: [] });
  });

  it('sleep-command: operators at the same time lose nothing', async () => {
    await cmd(['sleep', 'on']);
    const ran = await Promise.all(ids.map((one) => cmd(['sleep', 'off', '--id', one])));
    expect(ran.map((r) => r.code)).toEqual(ids.map(() => 0));
    expect((await word()).off.sort()).toEqual([...ids].sort());
    await Promise.all(ids.map((one) => cmd(['sleep', 'on', '--id', one])));
    expect(await word()).toEqual({ all: 'on', off: [] });
  });

  it('sleep-command: the list says until when a database is asleep, by the note of the client worker', async () => {
    await cmd(['sleep', 'on']);
    const now = Date.now();
    const touched = await sql().unsafe(
      `update platform.databases set touched_at = now() where id = $1 returning touched_at`,
      [D1],
    );
    const note = {
      worker: 'w',
      since: now - 60_000,
      until: now + 600_000,
      touchedAt: new Date(touched[0]?.touched_at).getTime(),
      reason: 'due',
      idleSince: now - 660_000,
      openFailures: 0,
    };
    await setCursor(`jobs.sleep:staff:${D1}`, note);
    expect(await column(D1)).toBe('on');
    await setCursor(`jobs.sleep:worker:${D1}`, note);
    expect(await column(D1)).toBe(`asleep until ${new Date(note.until).toISOString()}`);
    expect(await column(D2)).toBe('on');
    // Over, or switched off: the note says nothing any more.
    await setCursor(`jobs.sleep:worker:${D1}`, { ...note, until: now - 1 });
    expect(await column(D1)).toBe('on');
    await setCursor(`jobs.sleep:worker:${D1}`, note);
    await cmd(['sleep', 'off', '--id', D1]);
    expect(await column(D1)).toBe('off');
  });
});
