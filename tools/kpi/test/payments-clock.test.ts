// The clock of KWS20 (tools/kpi/payments.mjs, `moveClock`) against the database as it is migrated:
// the measurement moves the times in the rows as a superuser, and since migration 4534 (T12HS03b)
// the guards of a payment and of a refund bind a superuser as well. On a scratch database, because
// the clock moves every row there is. The measurement itself is not run here.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { LOCAL_SUPERUSER, newTenantId } from '../../../packages/db/src/testing.ts';
import { SCRATCH_TIMEOUT_MS, scratchDatabases } from '../../../packages/db/test/dated/scratch.ts';
import { moveClock } from '../payments.mjs';

const HOUR_MS = 3_600_000;
const scratch = scratchDatabases('erp_t12h_clock_');

describe('moveClock', () => {
  let sql: postgres.Sql;
  const tenant = newTenantId();
  const payment = newId();
  const refund = newId();

  beforeAll(async () => {
    const db = await scratch.createMigrated();
    const url = new URL(db.env.MIGRATOR_TENANT_DATABASE_URL as string);
    url.username = LOCAL_SUPERUSER.name;
    url.password = LOCAL_SUPERUSER.password;
    sql = postgres(url.toString(), { max: 1, onnotice: () => {}, types: JSON_TYPES });
    // As the app writes them: a payment starts, then the facts of the provider are set on it.
    await sql`
      insert into tenant.payments
        (tenant_id, id, purpose, reference_id, command_id, amount_minor, currency, lines,
         automatic_tax, success_url, cancel_url, account_id, pay_token_hash, pay_until, state)
      values (${tenant}::uuid, ${payment}::uuid, 'test', 'order-1', ${newId()}::uuid, 1000, 'EUR',
              '[{"name":"A thing","quantity":1,"unitMinor":1000}]'::jsonb, false,
              'https://shop.example.test/thanks', 'https://shop.example.test/cart', 'acct_test',
              ${'a'.repeat(64)}, '2030-01-07T22:00:00Z', 'started')`;
    await sql`
      update tenant.payments
         set received_minor = 1000, received_currency = 'EUR', paid_at = '2030-01-07T09:00:00Z',
             state = 'paid', look_at = '2030-01-08T09:00:00Z', looked_at = '2030-01-07T09:00:00Z'
       where id = ${payment}::uuid`;
    await sql`
      insert into tenant.payment_refunds (tenant_id, id, payment_id, command_id, amount_minor, state)
      values (${tenant}::uuid, ${refund}::uuid, ${payment}::uuid, ${newId()}::uuid, 100, 'asked')`;
  }, SCRATCH_TIMEOUT_MS);
  afterAll(() => sql?.end({ timeout: 5 }));

  /** The times the clock moves, each `ahead` later than it is stored, and what it leaves alone. */
  const times = async (ahead: string) => {
    const [p] = await sql`
      select (created_at + ${ahead}::interval)::text as created, (pay_until + ${ahead}::interval)::text as until,
             (look_at + ${ahead}::interval)::text as look, (looked_at + ${ahead}::interval)::text as looked,
             paid_at::text as paid, state, received_minor::int as received
        from tenant.payments where id = ${payment}::uuid`;
    const [r] = await sql`
      select (created_at + ${ahead}::interval)::text as created, (updated_at + ${ahead}::interval)::text as updated,
             state, amount_minor::int as amount
        from tenant.payment_refunds where id = ${refund}::uuid`;
    return { payment: { ...p }, refund: { ...r } };
  };

  it('makes a payment and its refund older, though their guards bind a superuser', async () => {
    const before = await times('0 hours');
    expect(before.payment.created).toEqual(expect.any(String));
    expect(before.refund.created).toEqual(expect.any(String));

    await moveClock(HOUR_MS, sql);

    expect(await times('1 hour')).toEqual(before);
    expect((await times('0 hours')).payment.created).not.toBe(before.payment.created);
  });

  it('leaves the guards in force for what follows on the connection', async () => {
    await moveClock(HOUR_MS, sql);
    expect(await sql`show session_replication_role`).toEqual([
      { session_replication_role: 'origin' },
    ]);
    const refused = (statement: Promise<unknown>) =>
      statement.then(
        () => 'ok',
        (error: { code?: string }) => error.code,
      );
    expect(
      await refused(sql`update tenant.payments set created_at = created_at - interval '1 hour'
                         where id = ${payment}::uuid`),
    ).toBe('42501');
    expect(
      await refused(sql`update tenant.payment_refunds set created_at = created_at - interval '1 hour'
                         where id = ${refund}::uuid`),
    ).toBe('42501');
  });
});
