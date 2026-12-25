// The route functions after platform migration 3610 and tenant migration 3613 (step TINB2S15a;
// autobuild/SPEC.md "Must-close points handed over by TINB", items 3, 4 and 6):
// - `inbox_route_find` answers nothing for a tenant that is closed or whose billing stage is
//   `shut` (`platform_api.billing_stage`), and answers again once the payment is cleared; its
//   signature, answer and grants are those of 3600;
// - `inbox_route_release_channel` releases the tenant's own route only while it names the channel;
// - the index `inbox_messages_command_idx` serves the lookup of `earlierOf`
//   (packages/server/src/inbox/outbound.ts).
import { describe, expect, it } from 'vitest';
import type { DbRole } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, newTenantId, tenantDatabases, withConn } from '../src/testing.ts';
import { inTenant } from './contract/support.ts';

const RUN = newId().replaceAll('-', '').slice(-10);
let seq = 0;
const account = (label: string): string => `${label}-${RUN}-${++seq}`;
const pa = (role: DbRole = 'client') => platformApi(role);
const sql = (text: string, params: unknown[] = [], role: DbRole = 'migrator') =>
  withConn(role, 'platform', (c) => c.query(text, params));
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (days: number): Date => new Date(Date.now() - days * DAY);
/** Every route row of one tenant, as text, to prove nothing changed. */
const routesOf = async (tenantId: string): Promise<string[]> =>
  (
    await sql(
      'select x::text as r from platform.inbox_routes x where x.tenant_id = $1::uuid order by 1',
      [tenantId],
    )
  ).map((r) => String(r.r));
const stageOf = async (tenantId: string): Promise<string> => {
  const [row] = await sql('select stage from platform_api.billing_stage($1::uuid)', [tenantId]);
  return String(row?.stage);
};

describe('inbox_route_find refuses a closed or shut tenant (item 3)', () => {
  it('keeps the signature, answer, settings and grants of 3600', async () => {
    const rows = await sql(
      `select p.oid::regprocedure::text as name, pg_get_function_result(p.oid) as result,
              p.prosecdef as definer, p.provolatile::text as volatile,
              pg_get_userbyid(p.proowner)::text as owner,
              array_to_string(p.proconfig, ';') as config,
              has_function_privilege('erp_client', p.oid, 'EXECUTE') as client,
              has_function_privilege('erp_admin', p.oid, 'EXECUTE') as admin,
              coalesce((select bool_or(a.grantee = 0) from aclexplode(p.proacl) a), false)
                as public
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'platform_api'
          and p.proname in ('inbox_route_find', 'inbox_route_release_channel')
        order by 1`,
    );
    expect(rows).toEqual([
      {
        name: 'platform_api.inbox_route_find(text,text)',
        result: 'TABLE(tenant_id uuid, channel_id uuid)',
        definer: true,
        volatile: 's',
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      },
      {
        name: 'platform_api.inbox_route_release_channel(uuid,text,text,uuid)',
        result: 'boolean',
        definer: true,
        volatile: 'v',
        owner: 'erp_migrator',
        config: 'search_path=pg_catalog, platform, pg_temp',
        client: true,
        admin: true,
        public: false,
      },
    ]);
  });

  it('answers nothing for a closed tenant, and its route again once it is active', async () => {
    const t = await createTestTenant();
    const [id, chan] = [account('closed'), newId()];
    await pa().inbox_route_claim(t.tenantId, 'test', id, chan);
    expect(await pa().inbox_route_find('test', id)).toEqual({
      tenantId: t.tenantId,
      channelId: chan,
    });

    await sql("update platform.tenants set status = 'closed' where id = $1::uuid", [t.tenantId]);
    expect(await pa().inbox_route_find('test', id)).toBeNull();
    expect(await pa('admin').inbox_route_find('test', id)).toBeNull();
    // The route itself stays; only the lookup refuses it.
    expect(await routesOf(t.tenantId)).toHaveLength(1);

    await sql("update platform.tenants set status = 'active' where id = $1::uuid", [t.tenantId]);
    expect(await pa().inbox_route_find('test', id)).toEqual({
      tenantId: t.tenantId,
      channelId: chan,
    });
  });

  it('answers nothing past the shut date, answers while past due or restricted, and again once the payment is cleared', async () => {
    const [t, other] = [await createTestTenant(), await createTestTenant()];
    const [id, chan, otherId, otherChan] = [account('shut'), newId(), account('ok'), newId()];
    await pa().inbox_route_claim(t.tenantId, 'test', id, chan);
    await pa().inbox_route_claim(other.tenantId, 'test', otherId, otherChan);
    const found = { tenantId: t.tenantId, channelId: chan };

    // Past due (1 day) and restricted (20 days, the default grace being 14): still answered.
    await pa('migrator').billing_set_past_due(t.tenantId, daysAgo(1));
    expect(await stageOf(t.tenantId)).toBe('past_due');
    expect(await pa().inbox_route_find('test', id)).toEqual(found);
    await pa('migrator').billing_set_past_due(t.tenantId, null);
    await pa('migrator').billing_set_past_due(t.tenantId, daysAgo(20));
    expect(await stageOf(t.tenantId)).toBe('restricted');
    expect(await pa().inbox_route_find('test', id)).toEqual(found);

    // Past due beyond the default 30 shut days: the account is unknown.
    await pa('migrator').billing_set_past_due(t.tenantId, null);
    await pa('migrator').billing_set_past_due(t.tenantId, daysAgo(60));
    expect(await stageOf(t.tenantId)).toBe('shut');
    expect(await pa().inbox_route_find('test', id)).toBeNull();
    // Another tenant's route is answered as before.
    expect(await pa().inbox_route_find('test', otherId)).toEqual({
      tenantId: other.tenantId,
      channelId: otherChan,
    });

    // The payment cleared: answered again.
    await pa('migrator').billing_set_past_due(t.tenantId, null);
    expect(await stageOf(t.tenantId)).toBe('ok');
    expect(await pa().inbox_route_find('test', id)).toEqual(found);
  });
});

describe('inbox_route_release_channel (item 4)', () => {
  it("releases the tenant's own route only while it names the channel", async () => {
    const [a, b] = [await createTestTenant(), await createTestTenant()];
    const [mine, theirs] = [account('mine'), account('theirs')];
    const [chanA, chanB] = [newId(), newId()];
    await pa().inbox_route_claim(a.tenantId, 'whatsapp', mine, chanA);
    await pa().inbox_route_claim(b.tenantId, 'whatsapp', theirs, chanB);
    const [beforeA, beforeB] = [await routesOf(a.tenantId), await routesOf(b.tenantId)];

    for (const [tenant, kind, external, channel] of [
      // B's id with A's account and channel; A's id with B's account and channel.
      [b.tenantId, 'whatsapp', mine, chanA],
      [a.tenantId, 'whatsapp', theirs, chanB],
      // A's own account with another channel id, B's channel id, a wrong kind, an unknown account.
      [a.tenantId, 'whatsapp', mine, newId()],
      [a.tenantId, 'whatsapp', mine, chanB],
      [a.tenantId, 'messenger', mine, chanA],
      [a.tenantId, 'whatsapp', account('none'), chanA],
      [newTenantId(), 'whatsapp', mine, chanA],
    ] as const) {
      expect(
        await pa().inbox_route_release_channel(tenant, kind, external, channel),
        `${tenant === a.tenantId ? 'a' : 'b'}/${kind}/${external}/${channel}`,
      ).toBe(false);
    }
    expect(await routesOf(a.tenantId)).toEqual(beforeA);
    expect(await routesOf(b.tenantId)).toEqual(beforeB);

    expect(await pa().inbox_route_release_channel(a.tenantId, 'whatsapp', mine, chanA)).toBe(true);
    expect(await pa().inbox_route_release_channel(a.tenantId, 'whatsapp', mine, chanA)).toBe(false);
    expect(await pa().inbox_route_find('whatsapp', mine)).toBeNull();
    expect(await routesOf(b.tenantId)).toEqual(beforeB);

    // A new claim of the account for another channel survives a release decided on the old one.
    const chanNew = newId();
    await pa().inbox_route_claim(a.tenantId, 'whatsapp', mine, chanNew);
    expect(await pa().inbox_route_release_channel(a.tenantId, 'whatsapp', mine, chanA)).toBe(false);
    expect(await pa().inbox_route_find('whatsapp', mine)).toEqual({
      tenantId: a.tenantId,
      channelId: chanNew,
    });
  });
});

// The lookup of `earlierOf` (packages/server/src/inbox/outbound.ts), as it is sent there.
const EARLIER_OF = `select m.message_id, m.state,
            (l.command_id is null
              or (l.actor_user_id is not distinct from $3::uuid
                  and l.actor_staff_id is not distinct from $4::uuid)) as same_actor
       from tenant.inbox_messages m
       left join tenant.command_log l
         on l.tenant_id = m.tenant_id and l.command_id = m.command_id
      where m.tenant_id = $1::uuid and m.command_id = $2::uuid and m.direction = 'out'
      order by m.created_at limit 1`;
const FILL = 5000;

describe('the command_id index of tenant.inbox_messages (item 6)', () => {
  it('exists in every tenant database, partial on outbound messages', async () => {
    for (const { id, target } of tenantDatabases()) {
      const rows = await withConn('migrator', target, (c) =>
        c.query<{ def: string; valid: boolean }>(
          `select pg_get_indexdef(i.indexrelid) as def, i.indisvalid as valid
             from pg_index i join pg_class c on c.oid = i.indexrelid
             join pg_namespace n on n.oid = c.relnamespace
            where n.nspname = 'tenant' and c.relname = 'inbox_messages_command_idx'`,
        ),
      );
      expect(rows, id).toHaveLength(1);
      expect(rows[0]?.valid, id).toBe(true);
      expect(rows[0]?.def.replace(/^.* USING /, ''), id).toBe(
        "btree (tenant_id, command_id) WHERE (direction = 'out'::text)",
      );
    }
  });

  it('serves the lookup of earlierOf on a filled table', async () => {
    const tenant = newTenantId();
    const ids = (n: number) => Array.from({ length: n }, () => newId());
    const [messages, types, conversations, commands] = [ids(FILL), ids(1), ids(50), ids(FILL)];
    const channel = newId();
    const target = commands[FILL - 3] as string;
    for (const { id, target: db } of tenantDatabases()) {
      // In one transaction that is rolled back: the rows and their statistics leave nothing.
      const plan = await inTenant('migrator', db, tenant, async (c) => {
        await c.query(
          `insert into tenant.inbox_messages
             (tenant_id, message_id, type_id, conversation_id, channel_id, direction, state,
              command_id)
           select $1::uuid, m, $3::uuid, ($4::uuid[])[1 + (n % 50)], $5::uuid,
                  case when n % 2 = 0 then 'out' else 'in' end,
                  case when n % 2 = 0 then 'queued' else 'stored' end, k
             from unnest($2::uuid[], $6::uuid[]) with ordinality as x(m, k, n)`,
          [tenant, messages, types[0], conversations, channel, commands],
        );
        await c.query('analyze tenant.inbox_messages');
        return c.query<{ plan: unknown }>(`explain (format json) ${EARLIER_OF}`, [
          tenant,
          target,
          null,
          null,
        ]);
      });
      const text = JSON.stringify(plan);
      expect(text, id).toContain('"Index Name":"inbox_messages_command_idx"');
    }
  });
});
