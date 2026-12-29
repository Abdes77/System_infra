// A regional deployment on the registry (track TS7B, step TS7BS08): the process environment holds
// `APP_REGION=na`, the platform URL and DATABASE_SECRET_KEYS, and no tenant URL at all. One case
// per function: each answers from the registry (docs/design/part-30.md 2.2) or not at all, and
// none asks for the missing `main`; the same functions under `eu` answer as before.
//
// Two databases of this file (`regionScratch`): one is the platform database with `main`, the
// other the North American tenant database `na1`, registered with region `na` the way an operator
// does it (the functions of `pnpm db:databases`). The code under test gets no environment as an
// argument: it reads `process.env`, as a deployment does.
import { randomBytes } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addDatabase,
  checkCredentialUrl,
  setCredential,
  setDatabase,
} from '../../../../tools/db/databases.mjs';
import { configuredDatabaseIds } from '../../src/change-feed.ts';
import { type DbRole, SealError, UnknownDatabaseError } from '../../src/contract.ts';
import { DbEnvError, loadDbEnv } from '../../src/env.ts';
import { dispatchDatabaseIds } from '../../src/queue.ts';
import {
  databaseUrl,
  environmentUrl,
  resetRegistryCaches,
  tenantDatabaseIds,
} from '../../src/registry.ts';
import { loadSecretKeys } from '../../src/seal.ts';
import { endTenantPools, openTenantPool, tenantDbFor } from '../../src/tenant-db.ts';
import { closeConnections, newTenantId } from '../../src/testing.ts';
import { passwordsOf } from '../../src/url-scrub.ts';
import { type RegionScratch, regionScratch, SCRATCH_TIMEOUT_MS } from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const RING = `k1:${randomBytes(32).toString('base64')}`;
const SEALED_ROLES = ['client', 'migrator'] as const;
const NO_MAIN = 'CLIENT_TENANT_DATABASE_URL or TENANT_DATABASE_URL is not set';
const PLAN = 'registry_env_test';

let platform: RegionScratch;
let na1: RegionScratch;
/** Every URL, password and key text of this file; none may appear in an error or a log line. */
const secrets: string[] = [RING.slice(3)];
let warned: string[] = [];

const mainUrl = (db: RegionScratch, role: DbRole): string => {
  const url = loadDbEnv(role, db.env).tenantUrls.main;
  if (!url) throw new Error(`no main URL of ${role} in the scratch environment`);
  return url;
};

/** The variables of a hosting project, and nothing else that names a database or a key. */
function deploy(vars: Record<string, string>): void {
  for (const name of Object.keys(process.env)) {
    if (/DATABASE_(?:URL|SECRET)/.test(name)) vi.stubEnv(name, undefined);
  }
  vi.stubEnv('APP_REGION', undefined);
  const platformUrl = loadDbEnv('client', platform.env).platformUrl;
  for (const [name, value] of Object.entries({ PLATFORM_DATABASE_URL: platformUrl, ...vars })) {
    vi.stubEnv(name, value);
  }
}
const deployNa = (): void => deploy({ APP_REGION: 'na', DATABASE_SECRET_KEYS: RING });
/** The control plane's deployment: `main` and the dispatcher's URL from the environment. */
const deployEu = (): void =>
  deploy({
    APP_REGION: 'eu',
    DATABASE_SECRET_KEYS: RING,
    TENANT_DATABASE_URL: mainUrl(platform, 'client'),
    DISPATCH_TENANT_DATABASE_URL: mainUrl(platform, 'dispatch'),
  });

/** The error `run` throws or rejects with; it names no URL, password or key of this file. */
async function failure(run: () => unknown): Promise<Error> {
  try {
    await run();
  } catch (error) {
    const e = error as Error;
    expectClean(`${e.message}\n${e.stack ?? ''}\n${JSON.stringify(e)}`);
    return e;
  }
  throw new Error('expected an error');
}

function expectClean(text: string): void {
  expect(text).not.toMatch(/postgre(?:s|sql):\/\//i);
  for (const secret of secrets) expect(text).not.toContain(secret);
}

const databaseOf = async (id: string): Promise<unknown> => {
  const sql = await openTenantPool(id, 'client');
  const [row] = await sql.unsafe('select current_database() as name, session_user as login');
  return row;
};
const nameOf = (db: RegionScratch): string => new URL(mainUrl(db, 'client')).pathname.slice(1);

beforeAll(async () => {
  [platform, na1] = await Promise.all([regionScratch(), regionScratch()]);
  for (const db of [platform, na1]) {
    for (const role of ['client', 'migrator', 'dispatch'] as const) {
      const url = mainUrl(db, role);
      secrets.push(url, ...passwordsOf(url));
    }
  }
  // The database's own id, as `pnpm db:migrate` writes it when it migrates a database as `na1`.
  await na1.sql(
    `insert into hosting.settings (key, value) values ('database_id', 'na1')
     on conflict (key) do update set value = excluded.value`,
  );
  const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: RING });
  const registry = { unsafe: platform.sql };
  await addDatabase(registry, { id: 'na1', region: 'na', kind: 'shared', host: 'local' });
  for (const role of SEALED_ROLES) {
    const url = checkCredentialUrl(mainUrl(na1, role), role);
    await setCredential(registry, { id: 'na1', role }, url, keys);
  }
  await setDatabase(
    registry,
    { id: 'na1', state: 'active', acceptsNew: true },
    { vars: platform.env, keys, secrets: [] },
  );
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  resetRegistryCaches();
  warned = [];
  vi.spyOn(console, 'warn').mockImplementation((line: unknown) => {
    warned.push(String(line));
  });
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await endTenantPools();
  for (const line of warned) expectClean(line);
});

afterAll(async () => {
  resetRegistryCaches();
  await Promise.all([platform?.drop(), na1?.drop()]);
}, SCRATCH_TIMEOUT_MS);

describe('a deployment of na: a platform URL and the keys, no tenant URL', () => {
  beforeEach(deployNa);

  it('environmentUrl names no database, and main is unknown to it', () => {
    for (const role of ['client', 'dispatch'] as const) {
      expect(loadDbEnv(role).tenantUrls, role).toEqual({});
      for (const id of ['main', 'na1', 'NA1', '']) {
        expect(environmentUrl(id, role), `${role} ${id}`).toBeUndefined();
      }
    }
  });

  it('configuredDatabaseIds is empty: the registry is not asked', () => {
    expect(configuredDatabaseIds()).toEqual([]);
  });

  it('tenantDatabaseIds finds na1 by its credential, and never main', async () => {
    expect(await tenantDatabaseIds({ role: 'client', region: 'na' })).toEqual(['na1']);
    expect(warned).toEqual([]);
    expect(await tenantDatabaseIds({ role: 'client', region: 'eu' })).toEqual([]);
    expect(await tenantDatabaseIds()).toEqual(['na1']);
    // `main` is a row of the registry without a credential: left out, with the line that says so.
    const skipped = 'db.registry_skipped {"ids":["main"],"role":"client"}';
    expect(warned).toEqual([skipped, skipped]);
    expect(await tenantDatabaseIds({ role: 'dispatch' })).toEqual([]);
  });

  it('databaseUrl opens the sealed credential of na1; main and the dispatcher have none', async () => {
    expect(await databaseUrl('na1', 'client')).toBe(mainUrl(na1, 'client'));
    for (const [id, role] of [
      ['main', 'client'],
      ['main', 'dispatch'],
      ['na1', 'dispatch'],
    ] as const) {
      const error = await failure(() => databaseUrl(id, role));
      expect(error, `${id} ${role}`).toEqual(new UnknownDatabaseError(id));
    }
  });

  it('dispatchDatabaseIds is empty without a dispatch URL, and names each <ID> of one', () => {
    expect(dispatchDatabaseIds()).toEqual([]);
    vi.stubEnv('DISPATCH_TENANT_DATABASE_URL_NA1', mainUrl(na1, 'dispatch'));
    expect(dispatchDatabaseIds()).toEqual(['na1']);
  });

  it('openTenantPool reads na1 by its sealed credential; an unknown id and main are refused', async () => {
    expect(await databaseOf('na1')).toEqual({ name: nameOf(na1), login: 'erp_client' });
    const unknown = await failure(() => openTenantPool('zz', 'client'));
    expect(unknown).toEqual(new UnknownDatabaseError('zz'));
    // Refused as a database this deployment does not have, never for a missing variable. The
    // class of the refusal is left open: the pool guard of TS7BS12 refuses `main` by its region.
    const main = await failure(() => openTenantPool('main', 'client'));
    expect(main).not.toBeInstanceOf(DbEnvError);
    expect(main.message).toContain('main');
    expect(main.message).not.toContain('TENANT_DATABASE_URL');
  });

  it('a tenant of na is placed on na1 and read there', async () => {
    const id = newTenantId();
    await platform.sql(`insert into platform.plans (key, name) values ($1, 'Registry')`, [PLAN]);
    await platform.sql(
      `insert into platform.tenants (id, name, subdomain, status, region, plan_key)
       values ($1::uuid, 'Registry', $2, 'active', 'na', $3)`,
      [id, `r${id.replaceAll('-', '').slice(-14)}`, PLAN],
    );
    const rows = await tenantDbFor(id, 'client').read((tx) =>
      tx.query<{ name: string }>('select current_database() as name'),
    );
    expect(rows).toEqual([{ name: nameOf(na1) }]);
  });

  it('without the key, or with another one, na1 fails with one error that names the reason only', async () => {
    const other = `k2:${randomBytes(32).toString('base64')}`;
    secrets.push(other.slice(3));
    // Warm first: a credential opened under the right ring is no answer under another.
    expect(await tenantDatabaseIds({ role: 'client', region: 'na' })).toEqual(['na1']);
    for (const ring of [undefined, '', other]) {
      vi.stubEnv('DATABASE_SECRET_KEYS', ring);
      for (const run of [
        () => databaseUrl('na1', 'client'),
        () => openTenantPool('na1', 'client'),
        () => tenantDatabaseIds({ role: 'client', region: 'na' }),
      ]) {
        const error = await failure(run);
        expect(error).toBeInstanceOf(SealError);
        expect(error.message).toBe('the sealed value cannot be opened');
      }
      // What needs no key goes on answering.
      expect(configuredDatabaseIds()).toEqual([]);
      expect(environmentUrl('na1', 'client')).toBeUndefined();
    }
  });
});

describe('the deployment of eu answers as before', () => {
  it('main comes from the environment in every function, na1 through its credential', async () => {
    deployEu();
    const url = mainUrl(platform, 'client');
    expect(environmentUrl('main', 'client')).toBe(url);
    expect(environmentUrl('main', 'dispatch')).toBe(mainUrl(platform, 'dispatch'));
    expect(environmentUrl('na1', 'client')).toBeUndefined();
    expect(configuredDatabaseIds()).toEqual(['main']);
    expect(dispatchDatabaseIds()).toEqual(['main']);
    expect(await databaseUrl('main', 'client')).toBe(url);
    expect(await databaseOf('main')).toEqual({ name: nameOf(platform), login: 'erp_client' });
    expect(await tenantDatabaseIds({ role: 'client', region: 'eu' })).toEqual(['main']);
    expect(await tenantDatabaseIds({ role: 'client' })).toEqual(['main', 'na1']);
    expect(warned).toEqual([]);
    // The dispatcher's too since track TS6C, with the credential of its own: `na1` has none here.
    expect(await tenantDatabaseIds({ role: 'dispatch' })).toEqual(['main']);
    expect(warned).toEqual(['db.registry_skipped {"ids":["na1"],"role":"dispatch"}']);
  });

  it('without TENANT_DATABASE_URL each function names the missing variable, as before', async () => {
    for (const region of ['eu', '', undefined]) {
      deployEu();
      vi.stubEnv('APP_REGION', region);
      vi.stubEnv('TENANT_DATABASE_URL', undefined);
      vi.stubEnv('DISPATCH_TENANT_DATABASE_URL', undefined);
      for (const run of [
        () => environmentUrl('na1', 'client'),
        () => configuredDatabaseIds(),
        () => tenantDatabaseIds({ role: 'client' }),
        () => databaseUrl('na1', 'client'),
        () => openTenantPool('main', 'client'),
      ]) {
        expect(await failure(run)).toEqual(new DbEnvError(NO_MAIN));
      }
      expect(await failure(() => environmentUrl('main', 'dispatch'))).toEqual(
        new DbEnvError('DISPATCH_TENANT_DATABASE_URL is not set'),
      );
      expect(dispatchDatabaseIds()).toEqual([]);
    }
  });
});
