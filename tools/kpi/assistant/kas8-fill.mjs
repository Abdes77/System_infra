// The tables of KAS8: many tenants and many turns, made with `generate_series` in the database itself, as
// its superuser, then `vacuum analyze`, so that the plans are those of a database that has lived.
//
// Every id is worked out from its number, so the parts can be filled beside each other. Turns belong to
// the last day, as real ones do (the clean-up deletes older ones); five make a conversation, and each has
// its question and its answer; every fifth has made a change.
import { psql, psqlAsync } from '../../db/lib.mjs';

export const FULL = { tenants: 5_000, turns: 1_000_000, ofOne: 50_000, ofUser: 200, due: 5_000 };
/** Of the turns that are due, those that nobody ended: the clean-up has to end them one by one. */
export const LEFT_ALONE = 50;
/** The users of a tenant that was made here. */
const USERS = 4;
/** How many connections fill at once. */
const PARTS = 4;

const idOf = (kind, n) => `md5('${kind}' || (${n}))::uuid`;
const DIGEST = "repeat('d', 64)";

/**
 * The rows of turns number `from` to `to` as `x`: `k`, tenant `t`, user `u`, when it was made and what
 * became of it. `due` ones are past their day.
 */
const turnsFrom = (from, to, tenant, user, due = false) => `(
  select k, ${tenant} as t, ${user} as u,
         ${idOf('conversation', '(k / 5)')} as c, (k % 5) as nth,
         now() - ${due ? "interval '25 hours'" : "random() * interval '23 hours'"} as made,
         case when k % 25 = 0 then 'cancelled' when k % 33 = 0 then 'stopped' else 'done' end as state
    from generate_series(${from}::bigint, ${to}::bigint) k) x`;

const insertTurns = (rows) => `insert into tenant.assistant_turns
    (tenant_id, id, user_id, conversation_id, state, text, access_digest, grounds, steps, tool_calls,
     tokens, attempts, created_at, updated_at, expires_at)
  select x.t, ${idOf('turn', 'x.k')}, x.u, x.c, x.state, '', ${DIGEST},
         jsonb_build_object(${idOf('type', '1')}, jsonb_build_array(${idOf('record', 'x.k')})),
         3, 4, 12000, 1, x.made, x.made + interval '9 seconds', x.made + interval '24 hours'
    from ${rows}`;

const insertRest = (rows) => [
  `insert into tenant.ai_conversations
     (tenant_id, id, user_id, title, access_digest, message_count, created_at, updated_at, expires_at)
   select x.t, x.c, (array_agg(x.u))[1], 'What is there', ${DIGEST}, 10, min(x.made), max(x.made),
          now() + interval '30 days'
     from ${rows} group by x.t, x.c`,
  `insert into tenant.ai_messages (tenant_id, conversation_id, seq, id, role, parts, stopped, created_at)
   select x.t, x.c, x.nth * 2 + side, case side when 1 then ${idOf('turn', 'x.k')}
            else ${idOf('answer', 'x.k')} end,
          case side when 1 then 'user' else 'assistant' end,
          '[{"kind": "text", "text": "What is there, and how much of it is mine?"}]',
          case side when 2 then 'done' end, x.made
     from ${rows} cross join generate_series(1, 2) side`,
  `insert into tenant.ai_proposals
     (tenant_id, id, conversation_id, message_seq, user_id, kind, type_id, record_id, "values",
      command_id, state, decided_by, created_at, decided_at, expires_at, turn_id, turn_key)
   select x.t, ${idOf('proposal', 'x.k')}, x.c, x.nth * 2 + 2, x.u, 'create', ${idOf('type', '1')},
          ${idOf('record', 'x.k')}, '{}', ${idOf('command', 'x.k')}, 'confirmed', 'user', x.made,
          x.made, x.made + interval '1 day', ${idOf('turn', 'x.k')},
          md5(x.k::text) || md5(x.k::text)
     from ${rows} where x.k % 5 = 0`,
];

/**
 * What the seed gave its workspace, once more for each other tenant (`n`) and for each user of one (`m`,
 * who belongs to the tenant that the turns below give them): what a request reads before and beside its
 * turn. With one row each those tables would be read whole, and nobody would see a missing index.
 */
const OF_TENANT = {
  'hosting.tenants': ['tenant_id'],
  'auth.organization': ['id', 'slug'],
  'platform.tenant_domains': ['tenant_id', 'hostname'],
  'platform.tenant_overrides': ['tenant_id'],
  'tenant.config_state': ['tenant_id'],
  'tenant.storage_state': ['tenant_id'],
  // Without the objects of the workspace: 5,000 times those are what no request reads here.
  'tenant.config_versions': ['tenant_id', 'doc'],
};
const OF_USER = {
  'auth."user"': { id: idOf('user', 'm'), email: "'kpi-' || m || '@example.test'" },
  'auth.member': {
    id: idOf('member', 'm'),
    organization_id: 'tenant',
    user_id: idOf('user', 'm'),
  },
  'auth.session': {
    id: idOf('session', 'm'),
    token: "'kpi-' || m",
    tenant_id: 'tenant',
    user_id: idOf('user', 'm'),
  },
  'tenant.user_roles': { tenant_id: 'tenant', user_id: idOf('user', 'm') },
};
const copiesOf = (table, own, set, from) => {
  const other = Object.entries(set).map(([column, value]) => `'${column}', ${value}`);
  return `insert into ${table}
   select p.* from (select * from ${table} where ${own} limit 1) r cross join ${from}
     cross join lateral jsonb_populate_record(null::${table},
       to_jsonb(r) || jsonb_build_object(${other.join(', ')})) p`;
};

/** The tables above for `more` tenants, those of `platform.tenants` with the number 1 to `more`. */
function insertTenants(own, user, more) {
  const tenants = `generate_series(1, ${more}) n`;
  const users = `(select m, ${idOf('tenant', `m % ${more} + 1`)} as tenant
                    from generate_series(0, ${more * USERS - 1}) m) u`;
  const texts = {
    slug: "'kpi-' || n",
    hostname: "'kpi-' || n || '.erp.test'",
    doc: "'{}'::jsonb",
  };
  return [
    ...Object.entries(OF_TENANT).map(([table, columns]) => {
      const set = columns.map((column) => [column, texts[column] ?? idOf('tenant', 'n')]);
      return copiesOf(table, `${columns[0]} = ${own}`, Object.fromEntries(set), tenants);
    }),
    ...Object.entries(OF_USER).map(([table, set]) =>
      copiesOf(table, `${'user_id' in set ? 'user_id' : 'id'} = ${user}`, set, users),
    ),
  ];
}

/**
 * Fills the database `name` beside its workspace `world`: `ofUser` turns of the user whose switch is on,
 * `ofOne` of the other one, and the rest of `turns` spread over the other tenants. The first `due` of
 * them belong to one tenant and are past their day, one of them `poisoned`: a change of it was saved
 * and nobody was told.
 */
export async function fill(name, world, size = FULL) {
  const { tenants, turns, ofOne, ofUser, due } = size;
  const at = { db: name };
  const own = `'${world.tenantId}'::uuid`;
  const user = (who) => `'${world.users[who].userId}'::uuid`;
  // Beside the workspaces the migrations and the seed have made.
  const more = Math.max(0, tenants - Number(psql('select count(*) from platform.tenants', at)));
  psql(
    `insert into platform.tenants
     select (jsonb_populate_record(t, jsonb_build_object('id', ${idOf('tenant', 'n')},
              'subdomain', 'kpi-' || n, 'name', 'Tenant ' || n))).*
       from platform.tenants t cross join generate_series(1, ${more}) n where t.id = ${own}`,
    at,
  );
  psql(insertTenants(own, user('on'), more), at);
  const rest = `${idOf('tenant', `(k / 5) % ${more} + 1`)}`;
  const restUser = idOf('user', `(k / 5) % ${more * USERS}`);
  const dueTenant = idOf('tenant', '1');
  const pieces = [
    { from: 0, count: due, of: [dueTenant, idOf('user', '1'), true] },
    { from: due, count: ofUser, of: [own, user('on')] },
    { from: due + ofUser, count: ofOne, of: [own, user('off')] },
  ];
  const first = due + ofUser + ofOne;
  // Whole conversations: a part begins at a turn whose number five divides.
  const each = Math.ceil((turns - first) / PARTS / 5) * 5;
  for (let from = first; from < turns; from += each) {
    pieces.push({ from, count: Math.min(each, turns - from), of: [rest, restUser] });
  }
  const jobs = pieces.map(({ from, count, of: [tenant, who, isDue] }) => {
    // Random times: one table of them for all four kinds of rows.
    const rows = turnsFrom(from, from + count - 1, tenant, who, isDue);
    return psqlAsync(
      [
        `create temp table made as select * from ${rows}`,
        insertTurns('made x'),
        ...insertRest('made x'),
      ],
      at,
    );
  });
  await Promise.all(jobs);
  const poisoned = psql(`select ${idOf('turn', '3')}`, at);
  psql(
    [
      `update tenant.assistant_turns t set state = 'working', conversation_id = null
         from generate_series(1, ${Math.min(due, LEFT_ALONE * 5)}, 5) k
        where t.tenant_id = ${dueTenant} and t.id = ${idOf('turn', 'k + 2')}`,
      // The oldest: it stands first in every batch.
      `update tenant.assistant_turns set expires_at = expires_at - interval '1 hour'
        where tenant_id = ${dueTenant} and id = '${poisoned}'`,
      `insert into tenant.ai_proposals (tenant_id, id, user_id, kind, type_id, record_id, "values",
          command_id, state, decided_by, expires_at, turn_id, turn_key)
       select ${dueTenant}, gen_random_uuid(), ${idOf('user', '1')}, 'create', gen_random_uuid(),
              gen_random_uuid(), '{}', gen_random_uuid(), 'confirmed', 'switch', now(), '${poisoned}',
              ${DIGEST}`,
    ],
    at,
  );
  await psqlAsync('vacuum (analyze)', at);
  const count = (sql) => Number(psql(sql, at));
  return {
    dueTenant: psql(`select ${dueTenant}`, at),
    poisoned,
    // The least of them: each is read for a request.
    tenants: Math.min(
      ...['platform.tenants', ...Object.keys(OF_TENANT), 'auth.member'].map((table) =>
        count(`select count(*) from ${table}`),
      ),
    ),
    withTurns: count('select count(distinct tenant_id) from tenant.assistant_turns'),
    turns: count('select count(*) from tenant.assistant_turns'),
    ofOne: count(`select count(*) from tenant.assistant_turns where user_id = ${user('off')}`),
    due: count(
      `select count(*) from tenant.assistant_turns
        where tenant_id = ${dueTenant} and expires_at <= now()`,
    ),
    // What the planner believes, and whether it was counted after the last row.
    believed: count(`select reltuples::bigint from pg_class
                      where oid = 'tenant.assistant_turns'::regclass`),
    changedSince: count(`select n_mod_since_analyze from pg_stat_user_tables
                          where relid = 'tenant.assistant_turns'::regclass`),
  };
}
