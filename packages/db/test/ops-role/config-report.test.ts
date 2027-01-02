// `platform_api.tenant_config_report` as migration 1211 made it (T12HS06): the bounds of a report,
// each accepted at its limit and refused one above it, and who counts as the staff side: whoever may
// execute `staff_reach_seen`, never a login because of its name or a membership. Which report
// replaces which for the roles there are is in record.test.ts. Every case runs in one transaction of
// the local superuser that is rolled back: it makes the logins it asks as.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../src/id.ts';
import { JSON_TYPES } from '../../src/json-types.ts';
import { LOCAL_SUPERUSER } from '../../src/local-superuser.ts';
import { createTestTenant, purgeTenant } from '../../src/testing.ts';

const REPORT = `select platform_api.tenant_config_report($1::uuid, $2::int, $3::text::jsonb, $4::text::timestamptz)`;
const AT = '2026-12-01T10:00:00.000Z';
const LOGIN = `erp_t12h_login_${newId().slice(-8)}`;

let sql: postgres.Sql;
let tenant = '';

beforeAll(async () => {
  const url = new URL(process.env.MIGRATOR_PLATFORM_DATABASE_URL ?? '');
  url.username = LOCAL_SUPERUSER.name;
  url.password = LOCAL_SUPERUSER.password;
  sql = postgres(url.toString(), { max: 1, onnotice: () => {}, types: JSON_TYPES });
  tenant = (await createTestTenant()).tenantId;
});
afterAll(async () => {
  await sql.end({ timeout: 5 });
  await purgeTenant(tenant);
});

interface Session {
  /** `ok`, or the message `login` was refused with. */
  report(login: string, version: number, pins?: string, at?: string | null): Promise<string>;
  row(): Promise<{ version: number; by: string; at: string | null } | undefined>;
}

/** Runs `fn` in a transaction that is rolled back, after `setup` as the superuser. */
async function session(setup: string[], fn: (s: Session) => Promise<void>): Promise<void> {
  const done = new Error('rolled back');
  await sql
    .begin(async (tx) => {
      for (const statement of setup) await tx.unsafe(statement);
      await fn({
        async report(login, version, pins = '[]', at = AT) {
          try {
            await tx.savepoint(async (sp) => {
              await sp.unsafe(`set local session authorization ${login}`);
              await sp.unsafe(REPORT, [tenant, version, pins, at]);
              await sp.unsafe('reset session authorization');
            });
            return 'ok';
          } catch (error) {
            return String((error as Error).message);
          }
        },
        async row() {
          const [row] = await tx.unsafe(
            `select published_version as version, reported_by as by, published_at::text as at
               from platform.tenant_config_state where tenant_id = $1::uuid`,
            [tenant],
          );
          return row as { version: number; by: string; at: string | null } | undefined;
        },
      });
      throw done;
    })
    .catch((error: unknown) => {
      if (error !== done) throw error;
    });
}

const REFUSED = 'INVALID_CONFIG_REPORT';

describe('the bounds of a report', () => {
  const pins = (n: number) =>
    JSON.stringify(Array.from({ length: n }, (_, i) => ({ templateId: 't', version: i + 1 })));
  /** Pins of exactly `bytes` bytes as the text of a jsonb, with fewer characters than bytes. */
  const sized = (bytes: number) => {
    const around = '[{"templateId": ""}]'.length;
    return JSON.stringify([{ templateId: `éé${'x'.repeat(bytes - around - 4)}` }]);
  };

  it.each(['erp_client', 'erp_admin'])('as %s: 64 pins, not 65', async (login) => {
    await session([], async (s) => {
      expect(await s.report(login, 1, pins(65))).toBe(REFUSED);
      expect(await s.row()).toBeUndefined();
      expect(await s.report(login, 1, pins(64))).toBe('ok');
      expect(await s.row()).toMatchObject({ version: 1 });
    });
  });

  it('16,384 bytes of pins as text, not one more; bytes, not characters', async () => {
    const [size] = await sql.unsafe('select octet_length($1::text::jsonb::text) as n', [
      sized(16_384),
    ]);
    expect(size?.n).toBe(16_384);
    await session([], async (s) => {
      expect(await s.report('erp_client', 1, sized(16_385))).toBe(REFUSED);
      expect(await s.row()).toBeUndefined();
      expect(await s.report('erp_client', 1, sized(16_384))).toBe('ok');
      expect(await s.row()).toMatchObject({ version: 1 });
    });
  });

  it('a time that is finite, or none', async () => {
    await session([], async (s) => {
      for (const at of ['infinity', '-infinity']) {
        expect(await s.report('erp_admin', 1, '[]', at), at).toBe(REFUSED);
      }
      expect(await s.row()).toBeUndefined();
      expect(await s.report('erp_admin', 1, '[]', null)).toBe('ok');
      expect(await s.row()).toMatchObject({ at: null });
      expect(await s.report('erp_admin', 1, '[]', AT)).toBe('ok');
      expect((await s.row())?.at).toMatch(/^2026-12-01/);
    });
  });

  it('what 1202 refused is refused still: no array, no version, a version below 0', async () => {
    await session([], async (s) => {
      for (const bad of ['{}', 'null', '"[]"', '65']) {
        expect(await s.report('erp_admin', 1, bad), bad).toBe(REFUSED);
      }
      expect(await s.report('erp_admin', -1)).toBe(REFUSED);
      expect(await s.report('erp_admin', null as unknown as number)).toBe(REFUSED);
      expect(await s.report('erp_admin', 0)).toBe('ok');
    });
  });
});

describe('who reports for the staff side', () => {
  /** A login of its own that may execute the function through `grants`. */
  const login = (...grants: string[]) => [
    `create role ${LOGIN} login`,
    ...grants.map((g) => `grant ${g} to ${LOGIN}`),
  ];

  const replacesHigherOnly = (name: string) => async (s: Session) => {
    expect(await s.report('erp_admin', 5)).toBe('ok');
    for (const version of [4, 5]) {
      expect(await s.report(name, version)).toBe('ok');
      expect(await s.row()).toMatchObject({ version: 5, by: 'erp_admin' });
    }
    expect(await s.report(name, 6)).toBe('ok');
    expect(await s.row()).toMatchObject({ version: 6, by: name });
  };

  it('a login that is a member of erp_client replaces a lower version only', async () => {
    await session(login('erp_client'), replacesHigherOnly(LOGIN));
  });

  it('so does one that is a member of erp_admin with the ADMIN option alone, as the maker of a role is', async () => {
    await session(
      login('erp_client').concat(
        `grant erp_admin to ${LOGIN} with admin true, inherit false, set false`,
      ),
      replacesHigherOnly(LOGIN),
    );
  });

  it('erp_admin and erp_ops always replace', async () => {
    // erp_ops holds no right on the function on a hosted or a local database; here it gets it.
    const grant = `grant execute on function platform_api.tenant_config_report(
      uuid, int, jsonb, timestamptz) to erp_ops`;
    for (const name of ['erp_admin', 'erp_ops']) {
      await session([grant], async (s) => {
        expect(await s.report('erp_client', 5)).toBe('ok');
        for (const version of [6, 6, 2]) {
          expect(await s.report(name, version)).toBe('ok');
          expect(await s.row()).toMatchObject({ version, by: name });
        }
      });
    }
  });
});
