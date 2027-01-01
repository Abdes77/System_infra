// The registry's writes and the gate that opens a database (TS6BS06, finding TS6A-F1;
// docs/design/part-30.md 2.11): `set --state active` and `--accepts-new true` pass only when the
// stored `client` and `admin` credentials log in as safe roles. A slow test: collected only with
// ERP_SLOW_TESTS=1. The scratch database is the platform database and the tenant database of the
// row in one; its own id is set to the row's, and it is reached by a sealed migrator credential.
import { randomBytes } from 'node:crypto';
import { type AddressInfo, connect as connectTo, createServer } from 'node:net';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { main } from '../../../../tools/db/databases.mjs';
import type { Env } from '../../src/env.ts';
import { DATABASE_ROLES, loginProblem, readLogin } from '../../src/hosts/roles.ts';
import { defaultMigrationsDir, filesDigest, readMigrationFiles } from '../../src/migrate.ts';
import { flipToOps, giveBack } from '../../src/ops-reach.ts';
import {
  addDatabase,
  DatabasesError,
  openCredential,
  resealCredentials,
  setCredential,
  setDatabase,
} from '../../src/registry-write.ts';
import { assertSafeDbRoleAt } from '../../src/role-safety.ts';
import { type KeyRings, loadKeyRings, loadSecretKeys, type RingKey } from '../../src/seal.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from '../registry/scratch.ts';

const CASE_MS = 60_000;
const ID = `w${randomBytes(4).toString('hex')}`;
const RING = `k1:${randomBytes(32).toString('base64')}`;
const KEYS = loadSecretKeys({ DATABASE_SECRET_KEYS: RING });
/** The ring of the queue's credential; its key has the same name as the other one's. */
const QUEUE_RING = `k1:${randomBytes(32).toString('base64')}`;
const RINGS = loadKeyRings({
  DATABASE_SECRET_KEYS: RING,
  DATABASE_DISPATCH_SECRET_KEYS: QUEUE_RING,
});
const OTHER_KEYS = loadSecretKeys({
  DATABASE_SECRET_KEYS: `k2:${randomBytes(32).toString('base64')}`,
});

let scratch = '';
let env: Env = {};
let owner: postgres.Sql | undefined;
const sql = (): postgres.Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};

const urlOf = (role: 'client' | 'admin' | 'migrator'): string =>
  platformUrlFor(role, scratch).toString();
/** A URL of `erp_client` with a password that is not its own. */
const wrongPassword = `wrong${randomBytes(9).toString('hex')}`;
const wrongUrl = (): string =>
  platformUrlFor('client', scratch, { name: 'erp_client', password: wrongPassword }).toString();

const store = (role: string, url: string, keys: RingKey[] | KeyRings = RINGS): Promise<string> =>
  setCredential(sql(), { id: ID, role }, url, keys);

const row = async () => {
  const [found] = await sql().unsafe(
    'select state, accepts_new, updated_at from platform.databases where id = $1',
    [ID],
  );
  return found;
};

/** Nothing of `text` is a URL, a password or a key of this file. */
function expectClean(text: string): void {
  const passwords = (['client', 'admin', 'migrator'] as const).map(
    (r) => new URL(urlOf(r)).password,
  );
  const secrets = [...passwords, wrongPassword, RING.slice(3)];
  expect(secrets.filter((secret) => text.includes(secret))).toEqual([]);
  expect(text).not.toMatch(/postgres(ql)?:\/\//);
  expect(text).not.toMatch(/\bv1\.k[12]\./);
}

async function refusal(run: Promise<unknown>): Promise<string> {
  const error = await run.then(
    () => null,
    (e: unknown) => e,
  );
  if (!(error instanceof DatabasesError)) throw new Error('not refused with a DatabasesError');
  expect(error.cause).toBeUndefined();
  expectClean(`${error.stack}\n${inspect(error, { depth: 4 })}\n${JSON.stringify(error)}`);
  return error.message;
}

/** `pnpm db:databases <command> --id <ID> …` in this process, with `stdin` on standard input. */
async function run(command: string, options: string[], stdin = '', more: Env = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    [command, '--id', ID, ...options],
    {
      stdin: [Buffer.from(stdin)],
      stdout: { write: (t: string) => void out.push(t.trimEnd()) },
      stderr: { write: (t: string) => void err.push(t.trimEnd()) },
    },
    { ...env, DATABASE_SECRET_KEYS: RING, DATABASE_DISPATCH_SECRET_KEYS: QUEUE_RING, ...more },
  );
  expectClean([...out, ...err].join('\n'));
  return { code, out, err };
}
const set = (...options: string[]) => run('set', options);

/** Whether a passed gate is remembered: what staff need to open the database. */
const checked = async (): Promise<boolean> =>
  (await sql().unsafe('select 1 from platform.database_checks where database_id = $1', [ID]))
    .length === 1;

/** Safe credentials of both app roles, and the row in `state` as an operator's SQL leaves it. */
async function prepare(state = 'preparing'): Promise<void> {
  await store('client', urlOf('client'));
  await store('admin', urlOf('admin'));
  await put(state);
}
const put = (state: string) =>
  sql().unsafe('update platform.databases set state = $2 where id = $1', [ID, state]);

/**
 * A client URL of the same database through a port of this file; `first` runs while the gate waits
 * for its first connection there, so between its look and its update.
 */
async function during(first: () => Promise<unknown>, role: 'client' | 'admin' = 'client') {
  const url = new URL(urlOf(role));
  const target = { host: url.hostname, port: Number(url.port || '5432') };
  let ran: Promise<unknown> | undefined;
  const server = createServer((socket) => {
    socket.on('error', () => {});
    ran ??= first();
    ran.then(
      () => {
        const up = connectTo(target);
        up.on('error', () => socket.destroy());
        socket.pipe(up).pipe(socket);
      },
      () => socket.destroy(),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  return {
    url: url.toString(),
    close: async () => {
      server.close();
      await ran;
      expect(ran).toBeDefined();
    },
  };
}

/** Both ways of opening are refused with `sentence`, and the row stays as it was. */
async function expectRefused(sentence: string): Promise<void> {
  const before = await row();
  for (const options of [
    ['--state', 'active'],
    ['--accepts-new', 'true'],
  ]) {
    expect(await set(...options)).toEqual({ code: 1, out: [], err: [`db:databases: ${sentence}`] });
  }
  const secrets: string[] = [];
  const ctx = { vars: env, ...RINGS, secrets };
  expect(await refusal(setDatabase(sql(), { id: ID, state: 'active' }, ctx))).toBe(sentence);
  expect(await row()).toEqual(before);
  expect(before).toMatchObject({ state: 'preparing', accepts_new: false });
}

beforeAll(async () => {
  scratch = await createScratch('erp_ts6a_regwrite_');
  env = envFor(scratch);
  owner = postgres(urlOf('migrator'), { max: 1, onnotice: () => {} });
  await addDatabase(owner, { id: ID, kind: 'dedicated', region: 'eu', host: 'local' });
  await owner.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [ID]);
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await sql().unsafe('delete from platform.database_credentials where database_id = $1', [ID]);
  await sql().unsafe('delete from platform.tenants where database_id = $1', [ID]);
  await sql().unsafe(
    `update platform.databases set state = 'preparing', accepts_new = false where id = $1`,
    [ID],
  );
  await store('migrator', urlOf('migrator'));
});

describe('a database is opened only when its stored client and admin credentials are safe', () => {
  it(
    'opens it with safe ones',
    async () => {
      await store('client', urlOf('client'));
      await store('admin', urlOf('admin'));
      const updated = { code: 0, out: [`database ${ID} updated`], err: [] };
      expect(await set('--state', 'active')).toEqual(updated);
      expect(await row()).toMatchObject({ state: 'active', accepts_new: false });
      expect(await set('--accepts-new', 'true')).toEqual(updated);
      expect(await row()).toMatchObject({ state: 'active', accepts_new: true });
    },
    CASE_MS,
  );

  it(
    'refuses a client or an admin credential that logs in as erp_migrator',
    async () => {
      await store('client', urlOf('migrator'));
      await store('admin', urlOf('admin'));
      await expectRefused(
        `the client credential of ${ID} logs in as a role that is not safe (owns-tenant-table)`,
      );
      await store('client', urlOf('client'));
      await store('admin', urlOf('migrator'));
      await expectRefused(
        `the admin credential of ${ID} logs in as a role that is not safe (owns-tenant-table)`,
      );
    },
    CASE_MS,
  );

  it(
    'refuses the credential of another app role where no schema "platform" or "staff" tells them apart',
    async () => {
      // A dedicated database has neither schema. The scratch database is the platform
      // database too, so the credentials name `erp_multi_b`, which holds tenant data only.
      const tenantOnly = (role: 'client' | 'admin'): string =>
        platformUrlFor(role, 'erp_multi_b').toString();
      await expect(assertSafeDbRoleAt('client', [tenantOnly('admin')])).resolves.toBeUndefined();
      await store('client', tenantOnly('admin'));
      await store('admin', tenantOnly('admin'));
      await expectRefused(
        `the client credential of ${ID} logs in as a role that is not safe (not erp_client)`,
      );
      await store('client', tenantOnly('client'));
      await store('admin', tenantOnly('client'));
      await expectRefused(
        `the admin credential of ${ID} logs in as a role that is not safe (not erp_admin)`,
      );
    },
    CASE_MS,
  );

  it(
    'refuses a database whose sessions all start without the guard triggers, and opens it after the reset',
    async () => {
      await store('client', urlOf('client'));
      await store('admin', urlOf('admin'));
      superuserSql(`alter database ${scratch} set session_replication_role = 'replica'`);
      try {
        await expectRefused(
          `the client credential of ${ID} logs in as a role that is not safe (replica-mode)`,
        );
      } finally {
        superuserSql(`alter database ${scratch} reset session_replication_role`);
      }
      expect((await set('--state', 'active')).code).toBe(0);
    },
    CASE_MS,
  );

  it(
    'refuses the admin credential of a database in state B whose erp_admin still holds a right',
    async () => {
      await store('client', urlOf('client'));
      await store('admin', urlOf('admin'));
      await flipToOps(sql(), ID);
      await sql().unsafe('grant usage on schema tenant to erp_admin');
      try {
        await expectRefused(
          `the admin credential of ${ID} logs in as a role that is not safe (tenant-privilege)`,
        );
      } finally {
        await giveBack(sql(), ID);
      }
    },
    CASE_MS,
  );

  it(
    'refuses a client credential whose server cannot be reached',
    async () => {
      const url = platformUrlFor('client', scratch);
      url.port = '1';
      await store('client', url.toString());
      await expectRefused(`the client credential of ${ID} could not be checked`);
    },
    CASE_MS,
  );

  it(
    'refuses a client credential whose password is wrong',
    async () => {
      await store('client', wrongUrl());
      await store('admin', urlOf('admin'));
      await expectRefused(`the client credential of ${ID} could not be checked`);
    },
    CASE_MS,
  );

  it(
    'refuses a client credential sealed under a key it does not have',
    async () => {
      await store('client', urlOf('client'), OTHER_KEYS);
      await store('admin', urlOf('admin'));
      await expectRefused(`the client credential of ${ID} does not open with the keys`);
    },
    CASE_MS,
  );

  it(
    'closes a database whatever its credentials are',
    async () => {
      await store('client', wrongUrl());
      expect(await set('--accepts-new', 'false')).toMatchObject({ code: 0 });
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });
      expect(await row()).toMatchObject({ state: 'disabled' });
    },
    CASE_MS,
  );
});

describe('every way into service passes the gate', () => {
  it(
    'asks the gate for draining too, from preparing, disabled and retired',
    async () => {
      for (const state of ['preparing', 'disabled', 'retired']) {
        await prepare(state);
        await store('client', wrongUrl());
        const before = await row();
        expect(await set('--state', 'draining'), state).toEqual({
          code: 1,
          out: [],
          err: [`db:databases: the client credential of ${ID} could not be checked`],
        });
        expect(await row(), state).toEqual(before);
        await store('client', urlOf('client'));
        expect(await set('--state', 'draining'), state).toMatchObject({ code: 0 });
        expect(await row(), state).toMatchObject({ state: 'draining' });
        expect(await checked(), state).toBe(true);
      }
    },
    CASE_MS,
  );

  it(
    'takes every step out of service without a look: missing, unopened and unreachable credentials, behind, unchecked',
    async () => {
      const [file] = await sql().unsafe(
        `delete from meta.schema_migrations where (kind, name) =
           (select kind, max(name) from meta.schema_migrations where kind = 'tenant' group by kind)
         returning *`,
      );
      try {
        for (const credentials of ['missing', 'unopened', 'unreachable']) {
          await sql().unsafe('delete from platform.database_credentials where database_id = $1', [
            ID,
          ]);
          if (credentials === 'unopened') {
            for (const role of ['client', 'admin', 'migrator'] as const) {
              await store(role, urlOf(role), OTHER_KEYS);
            }
          } else if (credentials === 'unreachable') {
            const url = platformUrlFor('migrator', scratch);
            url.port = '1';
            await store('migrator', url.toString());
            await store('client', wrongUrl());
          }
          expect(await checked()).toBe(false);
          await sql().unsafe(
            `update platform.databases set state = 'active', accepts_new = true where id = $1`,
            [ID],
          );
          const steps = [
            ['--accepts-new', 'false'],
            ['--state', 'draining'],
            ['--state', 'disabled'],
            ['--state', 'retired'],
          ];
          for (const step of steps) {
            expect(await set(...step), `${credentials} ${step.join(' ')}`).toMatchObject({
              code: 0,
            });
          }
          expect(await row()).toMatchObject({ state: 'retired', accepts_new: false });
          for (const [from, to] of [
            ['active', 'disabled'],
            ['active', 'retired'],
            ['active', 'preparing'],
            ['draining', 'retired'],
            ['draining', 'preparing'],
            ['preparing', 'disabled'],
            ['preparing', 'retired'],
          ]) {
            await put(from as string);
            expect(await set('--state', to as string), `${from} to ${to}`).toMatchObject({
              code: 0,
            });
            expect(await row()).toMatchObject({ state: to });
          }
        }
      } finally {
        await sql().unsafe(
          `insert into meta.schema_migrations
           select * from json_populate_record(null::meta.schema_migrations, $1::text::json)`,
          [JSON.stringify(file)],
        );
      }
    },
    CASE_MS,
  );

  it(
    'keeps a database that serves tenants out of preparing, and names the way that is left',
    async () => {
      await sql().unsafe(
        `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict do nothing`,
      );
      await put('active');
      await sql().unsafe(
        `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
         values (gen_random_uuid(), 'Served', 'regwrite-served', 'active', null, $1, 'testing')`,
        [ID],
      );
      expect(await set('--state', 'preparing')).toEqual({
        code: 1,
        out: [],
        err: [
          `db:databases: database ${ID} still serves tenants, so it cannot be set to preparing; ` +
            'if a release cannot reach it, store its migrator credential again with set-credential',
        ],
      });
      expect(await row()).toMatchObject({ state: 'active' });
      expect(await set('--state', 'draining')).toMatchObject({ code: 0 });
    },
    CASE_MS,
  );

  it(
    'refuses a state that was changed between the look and the update',
    async () => {
      await prepare('disabled');
      const gate = await during(() => put('retired'));
      await store('client', gate.url);
      const refused = await set('--state', 'active');
      await gate.close();
      expect(refused.err).toEqual([
        `db:databases: the state of database ${ID} was changed during the run`,
      ]);
      expect(await row()).toMatchObject({ state: 'retired', accepts_new: false });
      expect(await checked()).toBe(false);
    },
    CASE_MS,
  );

  it(
    'refuses a credential that was changed between the look and the update',
    async () => {
      await prepare('disabled');
      // The admin credential is the last one looked at, so nothing but the update sees the change.
      const gate = await during(() => store('client', wrongUrl()), 'admin');
      await store('admin', gate.url);
      const refused = await set('--state', 'active');
      await gate.close();
      expect(refused.err).toEqual([
        `db:databases: a credential of database ${ID} was changed during the run`,
      ]);
      expect(await row()).toMatchObject({ state: 'disabled', accepts_new: false });
      expect(await checked()).toBe(false);
    },
    CASE_MS,
  );

  it(
    'remembers no passed gate for credentials it did not look at, when the change only closes by then',
    async () => {
      await prepare('disabled');
      // Opened by somebody else meanwhile, and another client credential stored since.
      const gate = await during(async () => {
        await put('active');
        await store('client', wrongUrl());
      }, 'admin');
      await store('admin', gate.url);
      const closed = await set('--state', 'draining');
      await gate.close();
      expect(closed).toMatchObject({ code: 0, err: [] });
      expect(await row()).toMatchObject({ state: 'draining' });
      expect(await checked()).toBe(false);
    },
    CASE_MS,
  );

  it(
    'holds no lock on the row while it logs in, so no sign-up waits for it',
    async () => {
      await prepare('active');
      const free: unknown[] = [];
      // The lock `platform.tenants_place` takes for a new tenant.
      const gate = await during(async () => {
        free.push(
          ...(await sql().unsafe(
            'select id from platform.databases where id = $1 for share nowait',
            [ID],
          )),
        );
      });
      await store('client', gate.url);
      const opened = await set('--accepts-new', 'true');
      await gate.close();
      expect(opened).toMatchObject({ code: 0, err: [] });
      expect(free).toEqual([{ id: ID }]);
    },
    CASE_MS,
  );
});

describe('what the gate asks a stored credential', () => {
  /** The database `erp_multi_b` holds tenant data only, so no schema tells the app roles apart. */
  const tenantOnly = (role: 'client' | 'admin'): string =>
    platformUrlFor(role, 'erp_multi_b').toString();

  it(
    'refuses a client credential whose query makes the driver log in as another role',
    async () => {
      const url = new URL(tenantOnly('admin'));
      url.username = 'erp_client';
      url.searchParams.set('user', 'erp_admin');
      await store('client', url.toString());
      await store('admin', tenantOnly('admin'));
      await expectRefused(
        `the client credential of ${ID} logs in as a role that is not safe (not erp_client)`,
      );
    },
    CASE_MS,
  );

  it(
    'refuses any other parameter in the query of a stored credential',
    async () => {
      for (const query of ['application_name=x', 'sslmode=disable&sslmode=disable']) {
        await store('client', `${urlOf('client')}?${query}`);
        await store('admin', urlOf('admin'));
        await expectRefused(
          `the client credential of ${ID} may have no parameter but sslmode, channel_binding and connect_timeout, each once`,
        );
      }
      await store('client', `${urlOf('client')}?sslmode=disable`);
      expect(await set('--state', 'active')).toMatchObject({ code: 0 });
    },
    CASE_MS,
  );

  it(
    'refuses a stored credential of another machine without sslmode=verify-full, and does not connect',
    async () => {
      const url = platformUrlFor('client', scratch);
      url.hostname = 'db.example.test';
      for (const query of ['', '?sslmode=require', '?sslmode=verify-full&sslmode=require']) {
        await store('client', `${url}${query}`);
        await expectRefused(
          `the client credential of ${ID} must have sslmode=verify-full, because its server is not this machine`,
        );
      }
    },
    CASE_MS,
  );

  it(
    'refuses a stored credential that is no URL for the check but one of two servers for the driver',
    async () => {
      const url = platformUrlFor('client', scratch);
      const server = `${url.hostname}:${url.port || '5432'}`;
      await store('client', urlOf('client').replace(/@[^/]+/, `@${server},${server}`));
      await store('admin', urlOf('admin'));
      await expectRefused(`the client credential of ${ID} could not be checked`);
    },
    CASE_MS,
  );

  describe('a second database that says the same id', () => {
    let twin = '';
    beforeAll(async () => {
      twin = await createScratch('erp_ts6a_regtwin_');
      const there = postgres(platformUrlFor('migrator', twin).toString(), { max: 1 });
      await there.unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [ID]);
      await there.end({ timeout: 5 });
    }, SCRATCH_TIMEOUT_MS);
    afterAll(() => dropScratch(twin), SCRATCH_TIMEOUT_MS);
    const twinUrl = (role: 'client' | 'admin') => platformUrlFor(role, twin).toString();

    it(
      'refuses to open with a client credential that reaches it',
      async () => {
        await store('client', twinUrl('client'));
        await store('admin', urlOf('admin'));
        await expectRefused(
          `the client credential of ${ID} reaches another database than its migrator credential`,
        );
        await store('client', urlOf('client'));
        await store('admin', twinUrl('admin'));
        await expectRefused(
          `the admin credential of ${ID} reaches another database than its migrator credential`,
        );
        await store('admin', urlOf('admin'));
        const dispatch = new URL(process.env.DISPATCH_TENANT_DATABASE_URL ?? '');
        dispatch.pathname = `/${twin}`;
        await store('dispatch', dispatch.toString());
        await expectRefused(
          `the dispatch credential of ${ID} reaches another database than its migrator credential`,
        );
        dispatch.pathname = `/${scratch}`;
        await store('dispatch', dispatch.toString());
        expect(await set('--state', 'active')).toMatchObject({ code: 0 });
      },
      CASE_MS,
    );

    it(
      'set-credential looks at one that replaces a credential of a database in use',
      async () => {
        await prepare('active');
        const kept = () => openCredential(sql(), { id: ID, role: 'client' }, KEYS);
        const replace = (role: string, url: string) => run('set-credential', ['--role', role], url);
        for (const state of ['active', 'draining']) {
          await put(state);
          expect(await replace('client', twinUrl('client'))).toEqual({
            code: 1,
            out: [],
            err: [
              `db:databases: the client credential of ${ID} reaches another database than its migrator credential`,
            ],
          });
          expect((await replace('client', wrongUrl())).err).toEqual([
            `db:databases: the client credential of ${ID} could not be checked`,
          ]);
          expect(await kept()).toBe(urlOf('client'));
        }
        // The migrator's is told by the own id of the database: the others are compared with it.
        const main = postgres(platformUrlFor('migrator', twin).toString(), { max: 1 });
        await main.unsafe(`update hosting.settings set value = 'main' where key = 'database_id'`);
        await main.end({ timeout: 5 });
        expect(
          (await replace('migrator', platformUrlFor('migrator', twin).toString())).err,
        ).toEqual([
          `db:databases: the database reached for ${ID} says it is main; migrate it under its own id first`,
        ]);
        // One whose migrator credential is gone gets that back first: nothing else is needed for it.
        await sql().unsafe(
          `delete from platform.database_credentials where database_id = $1 and role = 'migrator'`,
          [ID],
        );
        expect((await replace('client', urlOf('client'))).err).toEqual([
          `db:databases: database ${ID} has no environment URL and no migrator credential, so it cannot be checked`,
        ]);
        expect(await replace('migrator', urlOf('migrator'))).toMatchObject({ code: 0 });
        expect(await replace('client', urlOf('client'))).toMatchObject({ code: 0 });
        // A database that serves nobody takes any: the gate looks when it is opened.
        await put('disabled');
        expect(await replace('client', twinUrl('client'))).toMatchObject({ code: 0 });
      },
      CASE_MS,
    );

    it(
      'set-credential refuses when another credential was changed during the look',
      async () => {
        await prepare('active');
        const gate = await during(() => put('draining'));
        expect(await run('set-credential', ['--role', 'client'], gate.url)).toMatchObject({
          code: 0,
        });
        await gate.close();
        await prepare('active');
        const other = await during(() => store('migrator', wrongUrl()));
        expect(await run('set-credential', ['--role', 'client'], other.url)).toMatchObject({
          code: 1,
          err: [`db:databases: a credential of database ${ID} was changed during the run`],
        });
        await other.close();
      },
      CASE_MS,
    );
  });

  describe('attributes and memberships', () => {
    const name = `ts6b_login_${randomBytes(4).toString('hex')}`;
    const password = randomBytes(12).toString('hex');
    beforeAll(() => {
      superuserSql(`create role "${name}_group" nologin bypassrls`);
      superuserSql(`create role "${name}" login password '${password}'`);
      superuserSql(`grant "${name}_group" to "${name}"`);
      superuserSql(`create role "${name}_maker" login createrole password '${password}'`);
    });
    afterAll(() => {
      for (const role of [name, `${name}_maker`, `${name}_group`])
        superuserSql(`drop role if exists "${role}"`);
    });
    const problemOf = async (user: string, line = {}): Promise<string | null> => {
      const url = platformUrlFor('client', 'postgres', { name: user, password });
      const conn = postgres(url.toString(), { max: 1 });
      try {
        return loginProblem(await readLogin(conn), { bypassRls: false, memberOf: [], ...line });
      } finally {
        await conn.end({ timeout: 5 });
      }
    };

    it('reports a login role that is a member of a group with BYPASSRLS', async () => {
      expect(await problemOf(name)).toBe('member');
      expect(await problemOf(name, { memberOf: [`${name}_group`] })).toBeNull();
      expect(await problemOf(name, { bypassRls: true })).toBe('attribute');
      expect(await problemOf(`${name}_maker`)).toBe('attribute');
    });

    it(
      'is asked for both app roles before a database is opened',
      async () => {
        await prepare();
        // No `erp_*` role is altered here, so the line it is compared with is.
        for (const role of ['client', 'admin']) {
          const roles = DATABASE_ROLES.map((line) =>
            line.credential === role ? { ...line, bypassRls: true } : line,
          );
          const ctx = { vars: env, ...RINGS, secrets: [], roles };
          expect(await refusal(setDatabase(sql(), { id: ID, state: 'active' }, ctx))).toBe(
            `the ${role} credential of ${ID} logs in as a role with an attribute it must not have`,
          );
        }
        expect(await row()).toMatchObject({ state: 'preparing' });
      },
      CASE_MS,
    );
  });
});

describe('what the gate compares the migrations with', () => {
  const FILES = readMigrationFiles(defaultMigrationsDir, 'tenant');
  const LATEST = FILES.at(-1)?.name as string;
  const PEER = `${ID}p`;

  afterAll(async () => {
    await sql().unsafe('delete from platform.database_versions where database_id = $1', [PEER]);
    await sql().unsafe('delete from platform.databases where id = $1', [PEER]);
  });

  it(
    'refuses to open from a checkout that is not the one of the running release',
    async () => {
      await prepare('disabled');
      await addDatabase(sql(), { id: PEER, kind: 'shared', region: 'eu', host: 'local' });
      const peer = async (state: string, applied: number, latest: string, sha: string) => {
        await sql().unsafe('update platform.databases set state = $2 where id = $1', [PEER, state]);
        await sql().unsafe(
          `insert into platform.database_versions (database_id, applied, latest, files_sha256)
           values ($1, $2, $3, $4) on conflict (database_id) do update
             set applied = excluded.applied, latest = excluded.latest,
                 files_sha256 = excluded.files_sha256`,
          [PEER, applied, latest, sha],
        );
      };
      const before = await row();
      const n = FILES.length;
      for (const state of ['active', 'draining', 'preparing']) {
        for (const [applied, latest] of [
          [n + 1, '9999_newer.sql'],
          [n, '9999_newer.sql'],
          [n, LATEST],
        ] as const) {
          await peer(state, applied, latest, 'other');
          for (const change of [
            ['--state', 'active'],
            ['--accepts-new', 'true'],
          ]) {
            expect(await set(...change), `${state} ${applied} ${latest}`).toEqual({
              code: 1,
              out: [],
              err: [
                `db:databases: database ${PEER} has more or other tenant migrations than this checkout; ` +
                  'use the checkout of the running release',
              ],
            });
          }
          expect(await row()).toEqual(before);
        }
      }
      // One behind this checkout, the same files, and one that is not in use hold nothing back.
      const open = async () => {
        expect(await set('--state', 'active')).toMatchObject({ code: 0, err: [] });
        await put('disabled');
      };
      await peer('active', n - 1, '9999_newer.sql', 'other');
      await open();
      await peer('active', n, LATEST, filesDigest(FILES));
      await open();
      for (const state of ['disabled', 'retired']) {
        await peer(state, n + 1, '9999_newer.sql', 'other');
        await open();
      }
    },
    CASE_MS,
  );

  it(
    'refuses a database whose file has another checksum',
    async () => {
      await prepare('disabled');
      const write = (from: string, to: string) =>
        sql().unsafe(
          `update meta.schema_migrations set checksum = $2
            where kind = 'tenant' and name = $1 and checksum = $3`,
          [LATEST, to, from],
        );
      const own = FILES.at(-1)?.checksum as string;
      expect((await write(own, 'other')).count).toBe(1);
      try {
        expect((await set('--state', 'active')).err).toEqual([
          `db:databases: database ${ID} has 1 tenant migration(s) with another text than this checkout`,
        ]);
        expect(await row()).toMatchObject({ state: 'disabled' });
      } finally {
        await write('other', own);
      }
    },
    CASE_MS,
  );
});

describe('what a passed gate leaves behind for staff', () => {
  const open = async () => {
    await prepare();
    expect(await set('--state', 'active')).toMatchObject({ code: 0 });
    expect(await checked()).toBe(true);
  };

  it(
    'stays while the database is closed, and ends when it is set to preparing or retired',
    async () => {
      await open();
      for (const state of ['draining', 'disabled']) {
        expect(await set('--state', state)).toMatchObject({ code: 0 });
        expect(await checked(), state).toBe(true);
      }
      for (const state of ['preparing', 'retired']) {
        await open();
        expect(await set('--state', state)).toMatchObject({ code: 0 });
        expect(await checked(), state).toBe(false);
      }
      // A creation that is given up, also when its row was let in for new tenants before.
      await prepare();
      expect(await set('--accepts-new', 'true')).toMatchObject({ code: 0 });
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });
      expect(await checked()).toBe(false);
    },
    CASE_MS,
  );

  it(
    'ends when another client, admin or migrator credential is stored; the gate brings it back',
    async () => {
      for (const role of ['client', 'admin', 'migrator'] as const) {
        await open();
        const stored = await run('set-credential', ['--role', role], urlOf(role));
        expect(stored).toMatchObject({ code: 0 });
        expect(await checked(), role).toBe(false);
        expect(await row()).toMatchObject({ state: 'active' });
        expect(await set('--state', 'active')).toMatchObject({ code: 0 });
        expect(await checked(), role).toBe(true);
      }
      await resealCredentials(sql(), [...OTHER_KEYS, ...KEYS]);
      expect(await checked()).toBe(true);
    },
    CASE_MS,
  );
});

describe('a dispatch credential stored after the gate', () => {
  const dispatchUrl = (database?: string): string => {
    const url = new URL(process.env.DISPATCH_TENANT_DATABASE_URL ?? '');
    if (database !== undefined) url.pathname = `/${database}`;
    return url.toString();
  };
  /** Staff open the database: SQL as erp_admin, which the guards of 3012 and 3014 judge. */
  const staffOpen = async () => {
    const admin = postgres(urlOf('admin'), { max: 1, onnotice: () => {} });
    try {
      await admin.unsafe(`update platform.databases set state = 'active' where id = $1`, [ID]);
    } finally {
      await admin.end({ timeout: 5 });
    }
  };

  it(
    'ends the passed gate of a disabled database, so staff cannot open it on the queue of another one',
    async () => {
      await prepare();
      expect(await set('--state', 'active')).toMatchObject({ code: 0 });
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });
      expect(await checked()).toBe(true);
      // Another database's: nobody looks at a credential of a database that serves nobody.
      expect(await run('set-credential', ['--role', 'dispatch'], dispatchUrl())).toMatchObject({
        code: 0,
      });
      expect(await checked()).toBe(false);
      await expect(staffOpen()).rejects.toThrow('DATABASE_NOT_CHECKED');
      expect(await set('--state', 'active')).toEqual({
        code: 1,
        out: [],
        err: [
          `db:databases: the dispatch credential of ${ID} reaches another database than its migrator credential`,
        ],
      });
      expect(await row()).toMatchObject({ state: 'disabled' });
    },
    CASE_MS,
  );

  it(
    'dispatch-own-ring: the gate opens it with its own ring, and without that ring the database does not come into service',
    async () => {
      const NAME = 'DATABASE_DISPATCH_SECRET_KEYS';
      const other = `k1:${randomBytes(32).toString('base64')}`;
      const open = (more: Env = {}) => run('set', ['--state', 'active'], '', more);
      const refusedBy = async (message: string, more: Env = {}) => {
        const before = await row();
        expect(await open(more)).toEqual({ code: 1, out: [], err: [`db:databases: ${message}`] });
        expect(await row()).toEqual(before);
        expect(await checked()).toBe(false);
      };
      const credential = `the dispatch credential of ${ID}`;
      await prepare();
      // Without such a row the ring is not asked for.
      expect(await open({ [NAME]: undefined })).toMatchObject({ code: 0 });
      expect(
        await run('set-credential', ['--role', 'client'], urlOf('client'), { [NAME]: undefined }),
      ).toMatchObject({ code: 0 });
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });

      await store('dispatch', dispatchUrl(scratch));
      await refusedBy(`${credential} cannot be opened: ${NAME} is not set`, { [NAME]: undefined });
      await refusedBy(
        `${credential} cannot be opened: ${NAME} entry 1 is not the base64 of exactly 32 bytes`,
        { [NAME]: 'k1:broken' },
      );
      await refusedBy(`${credential} does not open with the keys of ${NAME}`, { [NAME]: other });
      // Sealed before there were two rings.
      await store('dispatch', dispatchUrl(scratch), { keys: KEYS, dispatchKeys: () => KEYS });
      await refusedBy(`${credential} does not open with the keys of ${NAME}`);
      const wrong = new URL(dispatchUrl(scratch));
      wrong.password = wrongPassword;
      await store('dispatch', wrong.toString());
      await refusedBy(`${credential} could not be checked`);
      await store('dispatch', dispatchUrl(scratch));
      expect(await open()).toMatchObject({ code: 0, err: [] });
      expect(await row()).toMatchObject({ state: 'active' });
      // Every way out of service asks for nothing.
      expect(await run('set', ['--state', 'disabled'], '', { [NAME]: undefined })).toMatchObject({
        code: 0,
      });
    },
    CASE_MS,
  );

  it(
    'leaves a database in use open, and the gate brings the mark back; one for the copy ends nothing',
    async () => {
      await prepare();
      expect(await set('--state', 'active')).toMatchObject({ code: 0 });
      const own = dispatchUrl(scratch);
      expect(await run('set-credential', ['--role', 'dispatch'], own)).toMatchObject({ code: 0 });
      expect(await row()).toMatchObject({ state: 'active' });
      expect(await checked()).toBe(false);
      expect(await set('--state', 'active')).toMatchObject({ code: 0 });
      expect(await checked()).toBe(true);
      expect(await set('--state', 'disabled')).toMatchObject({ code: 0 });
      const backup = new URL(own);
      backup.username = 'erp_backup';
      expect(await run('set-credential', ['--role', 'backup'], backup.toString())).toMatchObject({
        code: 0,
      });
      expect(await checked()).toBe(true);
      await staffOpen();
      expect(await row()).toMatchObject({ state: 'active' });
    },
    CASE_MS,
  );
});

describe('openCredential', () => {
  it('answers the stored URL, and null without a row', async () => {
    expect(await store('client', urlOf('client'))).toBe('k1');
    expect(await openCredential(sql(), { id: ID, role: 'client' }, KEYS)).toBe(urlOf('client'));
    expect(await openCredential(sql(), { id: ID, role: 'admin' }, KEYS)).toBeNull();
    expect(await openCredential(sql(), { id: ID, role: 'admin' }, [])).toBeNull();
  });

  it('names the id and the role of a row that does not open, or when no key is set', async () => {
    await store('client', urlOf('client'), OTHER_KEYS);
    const open = (keys: RingKey[]) => openCredential(sql(), { id: ID, role: 'client' }, keys);
    expect(await refusal(open(KEYS))).toBe(
      `the client credential of ${ID} does not open with the keys`,
    );
    expect(await refusal(open([]))).toBe(
      `the client credential of ${ID} cannot be opened: DATABASE_SECRET_KEYS is not set`,
    );
  });

  it('reads and writes inside a transaction of the caller', async () => {
    const stop = new Error('stop');
    const run = sql().begin(async (tx) => {
      await setCredential(tx, { id: ID, role: 'client' }, urlOf('client'), KEYS);
      expect(await openCredential(tx, { id: ID, role: 'client' }, KEYS)).toBe(urlOf('client'));
      throw stop;
    });
    await expect(run).rejects.toBe(stop);
    expect(await openCredential(sql(), { id: ID, role: 'client' }, KEYS)).toBeNull();
  });
});
