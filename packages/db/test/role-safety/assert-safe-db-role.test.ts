// assertSafeDbRole (docs/contracts/tenancy.md §4.3): the two app roles pass; a superuser, the
// table owner and roles with BYPASSRLS or a privilege on the platform tables are refused.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { assertSafeDbRole, UnsafeDbRoleError } from '../../src/index.ts';
import { LOCAL_SUPERUSER, unsafeDbEnv } from '../../src/testing.ts';

// Undone after the last case, so the file can share its worker with other files
// (UNDOABLE_REASONS of vitest.config.ts).
afterAll(() => {
  vi.unstubAllEnvs();
});

const tag = randomBytes(4).toString('hex');
const PASSWORD = 'scratch_local';
const scratch = { bypass: `scratch_bypass_${tag}`, reader: `scratch_reader_${tag}` };

/** The URLs of the current run with other credentials. */
function urlsFor(user: string, password: string): Record<string, string> {
  return Object.fromEntries(
    Object.entries(unsafeDbEnv('owner')).map(([name, url]) => {
      const u = new URL(url);
      u.username = user;
      u.password = password;
      return [name, u.toString()];
    }),
  );
}
const stub = (env: Record<string, string>) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
};
const reasonOf = (kind: 'client' | 'admin'): Promise<string> =>
  assertSafeDbRole(kind).then(
    () => 'safe',
    (e: unknown) => (e instanceof UnsafeDbRoleError ? e.reason : `other: ${String(e)}`),
  );

/** One statement per call as the local superuser, on the platform database. */
async function asSuperuser(statements: string[]): Promise<void> {
  const url = new URL(unsafeDbEnv('superuser').CLIENT_PLATFORM_DATABASE_URL ?? '');
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    for (const statement of statements) await sql.unsafe(statement);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

describe('assertSafeDbRole', () => {
  beforeAll(async () => {
    await asSuperuser([
      `create role ${scratch.bypass} login bypassrls password '${PASSWORD}'`,
      `grant select on platform.tenants to ${scratch.bypass}`,
      `create role ${scratch.reader} login password '${PASSWORD}'`,
      `grant select on platform.tenants to ${scratch.reader}`,
    ]);
  });
  afterAll(async () => {
    await asSuperuser(
      Object.values(scratch).flatMap((role) => [`drop owned by ${role}`, `drop role ${role}`]),
    );
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each(['client', 'admin'] as const)('passes for erp_%s', async (kind) => {
    expect(await reasonOf(kind)).toBe('safe');
  });

  it.each(['client', 'admin'] as const)('refuses the local superuser as %s', async (kind) => {
    expect(LOCAL_SUPERUSER.name).toBe('local_superuser');
    stub(unsafeDbEnv('superuser'));
    expect(await reasonOf(kind)).toBe('superuser');
  });

  it.each(['client', 'admin'] as const)(
    'refuses the table owner (erp_migrator) as %s',
    async (kind) => {
      stub(unsafeDbEnv('owner'));
      expect(await reasonOf(kind)).toBe('owns-tenant-table');
    },
  );

  it.each(['client', 'admin'] as const)(
    'refuses a role with BYPASSRLS and a platform grant as %s',
    async (kind) => {
      stub(urlsFor(scratch.bypass, PASSWORD));
      expect(await reasonOf(kind)).toBe('bypassrls');
    },
  );

  // The health route calls it per request: a burst must not open connections per request.
  it('calls that arrive while a check runs share it, and the next call checks again', async () => {
    const first = assertSafeDbRole('client');
    expect(assertSafeDbRole('client')).toBe(first);
    const admin = assertSafeDbRole('admin');
    expect(admin).not.toBe(first);
    await Promise.all([first, admin]);
    const later = assertSafeDbRole('client');
    expect(later).not.toBe(first);
    await later;
  });

  it('a running check does not answer for other connections', async () => {
    const safe = reasonOf('client');
    stub(unsafeDbEnv('superuser'));
    const unsafe = reasonOf('client');
    expect(await Promise.all([safe, unsafe])).toEqual(['safe', 'superuser']);
    // A refusal is not remembered either: with the safe connections back, the role passes.
    vi.unstubAllEnvs();
    expect(await reasonOf('client')).toBe('safe');
  });

  it('refuses a client with a privilege on a platform table, but not an admin', async () => {
    stub(urlsFor(scratch.reader, PASSWORD));
    expect(await reasonOf('client')).toBe('platform-privilege');
    expect(await reasonOf('admin')).toBe('safe');
  });
});
