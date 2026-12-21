// F11 release order (docs/design/part-05.md section 3.5, Q5.3, step T05S02): the code on main,
// unchanged, against the database of migrations 0500 to 0502. K4's rehearsal builds old and new
// code from the same tree, so it cannot prove this; this file replays the statements the old code
// sends, as erp_client:
// - main's thirteen-column session insert (the row the callers of migration 0123 write: the
//   library's sign-in and the redeem route with its hand-off) is still taken;
// - the library's refresh, `expires_at` raised to 30 days from now, still works through
//   `auth_session_update` on a row whose new columns are null;
// - `handoff_create` then `handoff_redeem` work as before, and the session of the redeem route
//   is still taken once;
// - a hand-off written by the new `signin_handoff_create` redeems through the old pair, which
//   ignores the new columns.
// Fixtures are written as erp_migrator; every id comes from newId().
import { createHash } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { createTestTenant, withConn } from '../src/testing.ts';

type Row = Record<string, unknown>;

const DAY = 86_400_000;
const at = (ms: number): string => new Date(Date.now() + ms).toISOString();
const time = (v: unknown): number =>
  v instanceof Date ? v.getTime() : new Date(String(v)).getTime();
const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));

/** `platform_api.<name>(...)` as erp_client: the rows, jsonb rows unwrapped. */
async function call(name: string, casts: string[], args: unknown[]): Promise<Row[]> {
  const params = casts.map((t, i) => `$${i + 1}::${t}`).join(', ');
  const rows = await sql(`select * from platform_api.${name}(${params})`, args, 'client');
  return rows.map((r) => {
    const value = r[name];
    return value !== null && typeof value === 'object' && !(value instanceof Date)
      ? (value as Row)
      : r;
  });
}
const refusal = (name: string, casts: string[], args: unknown[]): Promise<string> =>
  call(name, casts, args).then(
    () => 'resolved',
    (e: { message?: string }) => String(e.message ?? e),
  );

/** The thirteen columns main's callers of `auth_session_insert` write (migration 0123). */
const MAIN_COLUMNS = [
  'id',
  'expires_at',
  'token',
  'created_at',
  'updated_at',
  'ip_address',
  'user_agent',
  'user_id',
  'active_organization_id',
  'tenant_id',
  'support_staff_id',
  'handoff_id',
  'host',
];
/** The six columns of migration 0500, null on every row old code writes. */
const NEW_COLUMNS = [
  'methods',
  'authenticated_at',
  'remember',
  'idle_seconds',
  'absolute_expires_at',
  'pending',
];

const mainRow = (userId: string, tenantId: string, handoffId: string | null = null): Row => ({
  id: newId(),
  expires_at: at(30 * DAY),
  token: `ro-${newId()}`,
  created_at: at(0),
  updated_at: at(0),
  ip_address: '203.0.113.7',
  user_agent: 'release-order',
  user_id: userId,
  active_organization_id: tenantId,
  tenant_id: tenantId,
  support_staff_id: null,
  handoff_id: handoffId,
  host: 'ro.erp.test',
});

describe('old code against the new database (release order, Q5.3)', () => {
  let userId: string;
  let tenantId: string;
  beforeAll(async () => {
    userId = newId();
    await sql(`insert into auth."user" (id, name, email) values ($1::uuid, 'ro', $2)`, [
      userId,
      `ro.${newId().slice(-12)}@example.test`,
    ]);
    ({ tenantId } = await createTestTenant());
  });

  it("main's thirteen-column session insert still works, and leaves the new columns null", async () => {
    const row = mainRow(userId, tenantId);
    expect(Object.keys(row)).toEqual(MAIN_COLUMNS);
    const [stored] = await call('auth_session_insert', ['jsonb'], [JSON.stringify(row)]);
    expect([stored?.id, stored?.token, stored?.tenant_id, stored?.host]).toEqual([
      row.id,
      row.token,
      tenantId,
      'ro.erp.test',
    ]);
    for (const column of NEW_COLUMNS) expect(stored?.[column], column).toBeNull();
  });

  it('raising expires_at by 30 days works through auth_session_update on a row whose new columns are null', async () => {
    const row = { ...mainRow(userId, tenantId), expires_at: at(DAY) };
    await call('auth_session_insert', ['jsonb'], [JSON.stringify(row)]);
    // The library's refresh: 30 days from now, as main's code sends it.
    const refreshed = at(30 * DAY);
    const [updated] = await call(
      'auth_session_update',
      ['text', 'jsonb'],
      [row.token, JSON.stringify({ expires_at: refreshed, updated_at: at(0) })],
    );
    expect(time(updated?.expires_at)).toBe(time(refreshed));
    for (const column of NEW_COLUMNS) expect(updated?.[column], column).toBeNull();
  });

  it('handoff_create then handoff_redeem work as before, and the redeem route’s session is taken once', async () => {
    const [ticket] = await call('handoff_create', ['uuid', 'uuid'], [userId, tenantId]);
    const [redeemed] = await call('handoff_redeem', ['text'], [sha256(String(ticket?.token))]);
    expect(redeemed).toEqual({
      id: ticket?.id,
      kind: 'self',
      user_id: userId,
      tenant_id: tenantId,
      staff_id: null,
    });
    expect(await call('handoff_redeem', ['text'], [sha256(String(ticket?.token))])).toEqual([]);
    const row = mainRow(userId, tenantId, String(redeemed?.id));
    const [stored] = await call('auth_session_insert', ['jsonb'], [JSON.stringify(row)]);
    expect(stored?.handoff_id).toBe(redeemed?.id);
    expect(
      await refusal(
        'auth_session_insert',
        ['jsonb'],
        [JSON.stringify(mainRow(userId, tenantId, String(redeemed?.id)))],
      ),
    ).toBe('AUTH_HANDOFF_MISMATCH');
  });

  it('a row written by signin_handoff_create redeems through the old pair', async () => {
    const [ticket] = await call(
      'signin_handoff_create',
      ['uuid', 'uuid', 'text[]', 'timestamptz', 'boolean'],
      [userId, tenantId, '{passkey}', at(-60_000), true],
    );
    const [redeemed] = await call('handoff_redeem', ['text'], [sha256(String(ticket?.token))]);
    expect(redeemed).toEqual({
      id: ticket?.id,
      kind: 'self',
      user_id: userId,
      tenant_id: tenantId,
      staff_id: null,
    });
    // Old code writes its thirteen columns; the carried sign-in is simply not read.
    const row = mainRow(userId, tenantId, String(redeemed?.id));
    const [stored] = await call('auth_session_insert', ['jsonb'], [JSON.stringify(row)]);
    expect(stored?.handoff_id).toBe(redeemed?.id);
    for (const column of NEW_COLUMNS) expect(stored?.[column], column).toBeNull();
  });
});
