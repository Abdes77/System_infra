// Keeping a standby in step (tools/standby/sync.mjs, docs/design/part-31.md 2.5) on two private
// clusters set up by `standbyInit`: a range-partitioned parent made on both sides, as a migration
// would, is published by a sync and its rows copied; a part made on the primary appears on the
// standby after a sync, with the primary part's row security, and a part the primary dropped
// disappears; a sequence advanced on the primary is at least as far on the standby after a sync;
// a table that cannot be published stops the sync before the publication changes; a sync with
// nothing to do changes nothing. The dated tables of part 11 keep every row through the owner run of
// their parts on either side, and the change feed of part 6 is not copied.
import postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import { maintainDatedPartsOn } from '../../../packages/db/src/dated-parts.ts';
import { loadStandbyConfig } from '../config.mjs';
import { standbyMigrate } from '../migrate.mjs';
import { waitFor } from '../pg-local.mjs';
import { standbyInit } from '../setup.mjs';
import { publishedTables, standbySync, subscriptionName } from '../sync.mjs';
import { tableDigests } from '../tables.mjs';
import { usePair } from './support.ts';

const CASE_MS = 180_000;
const INIT_MS = 180_000;
const COPY_MS = 120_000;
const pair = usePair();

function config() {
  const p = pair();
  return loadStandbyConfig({ ...p.primaryEnv, ...p.standbyVars });
}

function mainPair() {
  const c = config();
  const p = c.pairs.find((x) => x.name === 'main');
  if (!p) throw new Error('no pair main');
  return { p, clean: c.clean };
}

async function withSql<T>(url: string, run: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, connect_timeout: 5, prepare: false, onnotice: () => {} });
  try {
    return await run(sql);
  } finally {
    await sql.end({ timeout: 1 });
  }
}

/** Runs `text` as erp_migrator (as a migration does) on `side`. */
async function asMigrator(side: 'a' | 'b', text: string) {
  return pair()[side].query('erp', `set role erp_migrator; ${text}; reset role`);
}

async function digestOf(side: 'a' | 'b', table: string) {
  return withSql(pair()[side].url('erp', 'replicator'), (sql) => tableDigests(sql, [table]));
}

async function partsOf(side: 'a' | 'b') {
  const rows = await pair()[side].query(
    'erp',
    `select c.relname as name, pg_get_expr(c.relpartbound, c.oid) as bound,
            c.relrowsecurity as rls, c.relforcerowsecurity as force,
            (select count(*)::int from pg_policy p where p.polrelid = c.oid) as policies
       from pg_inherits i join pg_class c on c.oid = i.inhrelid
      where i.inhparent = 'synth.events'::regclass order by 1`,
  );
  return rows.map((r) => ({ ...r }));
}

async function sequenceValue(side: 'a' | 'b', name: string): Promise<bigint> {
  const [row] = await pair()[side].query(
    'erp',
    `select coalesce(last_value, 0)::text as v from pg_sequences
      where schemaname || '.' || sequencename = '${name}'`,
  );
  return BigInt(row?.v ?? '-1');
}

beforeAll(async () => {
  const { p, clean } = mainPair();
  await standbyInit({ pairs: [p], clean }, { log: () => {}, timeoutMs: COPY_MS });
  const migration = `
    create schema synth;
    create table synth.events (
      tenant_id uuid not null,
      id bigint generated always as identity,
      at timestamptz not null,
      note text,
      primary key (tenant_id, id, at)
    ) partition by range (at);
    create table synth.events_2026_01 partition of synth.events
      for values from ('2026-01-01 00:00+00') to ('2026-02-01 00:00+00');
    create sequence synth.tickets`;
  await Promise.all([asMigrator('a', migration), asMigrator('b', migration)]);
  await asMigrator(
    'a',
    `insert into synth.events (tenant_id, at, note)
       select gen_random_uuid(), timestamptz '2026-01-01 00:00+00' + i * interval '1 hour', 'n' || i
         from generate_series(1, 30) i`,
  );
}, INIT_MS);

describe('standbySync', () => {
  it(
    'publishes a new partitioned parent and copies the rows it holds',
    async () => {
      const { p, clean } = mainPair();
      const lines: string[] = [];
      const result = await standbySync(p, { log: (l: string) => lines.push(l), clean });
      expect(result).toEqual({
        partsCreated: [],
        partsDropped: [],
        tablesAdded: ['synth.events'],
        sequencesSet: ['synth.events_id_seq'],
      });
      expect(lines).toEqual([
        'standby sync main: 0 part(s) created, 0 dropped, 1 table(s) added, 1 sequence(s) set',
      ]);
      expect(await withSql(p.primaryUrl, (sql) => publishedTables(sql))).toContain('synth.events');
      const want = await digestOf('a', 'synth.events');
      expect(want['synth.events']?.rows).toBe(30);
      await waitFor(
        async () => JSON.stringify(await digestOf('b', 'synth.events')) === JSON.stringify(want),
        { timeoutMs: COPY_MS, label: 'the rows of synth.events on the standby' },
      );
      expect(await sequenceValue('b', 'synth.events_id_seq')).toBe(30n);
    },
    CASE_MS,
  );

  it(
    'makes a part the primary made, with its row security, and drops one the primary dropped',
    async () => {
      const { p, clean } = mainPair();
      await asMigrator(
        'a',
        `create table synth.events_2026_02 partition of synth.events
           for values from ('2026-02-01 00:00+00') to ('2026-03-01 00:00+00');
         alter table synth.events_2026_02 enable row level security;
         alter table synth.events_2026_02 force row level security;
         create policy only_one on synth.events_2026_02 for all to public
           using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)`,
      );
      const created = await standbySync(p, { clean });
      expect(created.partsCreated).toEqual(['synth.events_2026_02']);
      expect(created.partsDropped).toEqual([]);
      expect(created.tablesAdded).toEqual([]);
      expect(await partsOf('b')).toEqual(await partsOf('a'));
      const [policy] = await pair().b.query(
        'erp',
        `select polname, pg_get_expr(polqual, polrelid) as qual from pg_policy
          where polrelid = 'synth.events_2026_02'::regclass`,
      );
      expect(policy?.polname).toBe('only_one');
      expect(policy?.qual).toMatch(/app\.tenant_id/);

      // A row of the new part streams into it.
      await asMigrator(
        'a',
        `insert into synth.events (tenant_id, at, note)
           values (gen_random_uuid(), '2026-02-10 00:00+00', 'feb')`,
      );
      await waitFor(
        async () =>
          (await pair().b.query('erp', "select 1 from synth.events_2026_02 where note = 'feb'"))
            .length === 1,
        { timeoutMs: COPY_MS, label: 'the February row on the standby' },
      );

      await asMigrator('a', 'drop table synth.events_2026_01');
      const dropped = await standbySync(p, { clean });
      expect(dropped.partsCreated).toEqual([]);
      expect(dropped.partsDropped).toEqual(['synth.events_2026_01']);
      expect((await partsOf('b')).map((r) => r.name)).toEqual(['events_2026_02']);
      // The hash parts of tenant.records_v2 are left alone.
      const [v2] = await pair().b.query(
        'erp',
        "select count(*)::int as n from pg_inherits where inhparent = 'tenant.records_v2'::regclass",
      );
      expect(v2?.n).toBe(32);
    },
    CASE_MS,
  );

  it(
    'sets a sequence the primary advanced, and only when the primary is further',
    async () => {
      const { p, clean } = mainPair();
      await pair().a.query('erp', "select setval('synth.tickets', 5000)");
      await pair().b.query('erp', "select setval('synth.events_id_seq', 900)");
      const result = await standbySync(p, { clean });
      expect(result.sequencesSet).toEqual(['synth.tickets']);
      expect(await sequenceValue('b', 'synth.tickets')).toBeGreaterThanOrEqual(5000n);
      expect(await sequenceValue('b', 'synth.events_id_seq')).toBe(900n);
    },
    CASE_MS,
  );

  it(
    'stops before the publication changes when a table cannot be published, and changes nothing with nothing to do',
    async () => {
      const { p, clean } = mainPair();
      await asMigrator('a', 'create table synth.keyless (v text)');
      const before = await withSql(p.primaryUrl, (sql) => publishedTables(sql));
      try {
        await expect(standbySync(p, { clean })).rejects.toThrow(/synth\.keyless: no primary key/);
        expect(await withSql(p.primaryUrl, (sql) => publishedTables(sql))).toEqual(before);
      } finally {
        await asMigrator('a', 'drop table synth.keyless');
      }
      expect(await standbySync(p, { clean })).toEqual({
        partsCreated: [],
        partsDropped: [],
        tablesAdded: [],
        sequencesSet: [],
      });
      const [sub] = await pair().b.query(
        'erp',
        `select subenabled from pg_subscription where subname = '${subscriptionName('main')}'`,
      );
      expect(sub?.subenabled).toBe(true);
    },
    CASE_MS,
  );

  it(
    "refuses a standby URL whose database is not this pair's standby, dropping nothing (review)",
    async () => {
      const { p, clean } = mainPair();
      const before = await partsOf('b');
      await asMigrator(
        'a',
        `create table synth.events_2026_03 partition of synth.events
           for values from ('2026-03-01 00:00+00') to ('2026-04-01 00:00+00');
         drop table synth.events_2026_02`,
      );
      await pair().b.query('erp', "update standby.state set role = 'none', pair = null");
      try {
        await expect(standbySync(p, { clean })).rejects.toThrow(/is not this pair's standby/);
        // It still has its subscription: not a standby before its first init, so never skipped.
        await expect(standbySync(p, { clean, skipNotSetUp: true })).rejects.toThrow(
          /is not this pair's standby/,
        );
        expect(await partsOf('b')).toEqual(before);
      } finally {
        await pair().b.query('erp', "update standby.state set role = 'standby', pair = 'main'");
      }
      const result = await standbySync(p, { clean });
      expect(result.partsCreated).toEqual(['synth.events_2026_03']);
      expect(result.partsDropped).toEqual(['synth.events_2026_02']);
    },
    CASE_MS,
  );
});

describe('the dated tables of part 11, which have a default part (merge of main)', () => {
  /** A day the owner run of part 11 makes a part for, far enough from today for no other row. */
  const DAY = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const PART = `tenant_time.outbox_v2_d${DAY.replaceAll('-', '')}`;
  const REST = 'tenant_time.outbox_v2_default';
  const TABLE = 'tenant.outbox_v2';

  /** The topics of the rows of `outbox_v2` by the part they lie in, read past row security. */
  async function rowsByPart(side: 'a' | 'b') {
    const rows = await pair()[side].query(
      'erp',
      `select tableoid::regclass::text as part, array_agg(topic order by topic) as topics
         from ${TABLE} group by 1 order by 1`,
    );
    return Object.fromEntries(rows.map((r) => [r.part, r.topics]));
  }
  const copied = async (label: string) => {
    await waitFor(
      async () =>
        JSON.stringify(await digestOf('b', TABLE)) === JSON.stringify(await digestOf('a', TABLE)),
      { timeoutMs: 20_000, label },
    );
  };
  /** Rows of that day on the primary, one per topic. */
  const insert = (topics: string[]) =>
    pair().a.query(
      'erp',
      `insert into ${TABLE} (tenant_id, id, topic, payload)
         select gen_random_uuid(),
                (substr(tenant_fn.uuid7_floor('${DAY} 12:00+00')::text, 1, 24)
                 || substr(md5(t), 1, 12))::uuid, t, '{}'
           from unnest(array['${topics.join("','")}']) t`,
    );
  /** The owner run as `pnpm db:migrate` and `pnpm db:parts` make it. */
  const ownerRun = (side: 'a' | 'b') =>
    withSql(pair()[side].url('erp', 'migrator'), (sql) => maintainDatedPartsOn(sql));
  const forced = async (side: 'a' | 'b') =>
    (
      await pair()[side].query(
        'erp',
        `select bool_and(relrowsecurity and relforcerowsecurity) as all from pg_class
          where oid in ('${TABLE}'::regclass, '${PART}'::regclass, '${REST}'::regclass)`,
      )
    )[0]?.all;

  it(
    'takes the rows of a part the primary made out of the default part, and none is lost',
    async () => {
      const { p, clean } = mainPair();
      await Promise.all([
        asMigrator('a', `drop table ${PART}`),
        asMigrator('b', `drop table ${PART}`),
      ]);
      await insert(['one', 'two']);
      await copied('the rows in the default part');
      expect(await rowsByPart('b')).toEqual({ [REST]: ['one', 'two'] });
      expect((await ownerRun('a')).map((x) => x.action)).toEqual(['created', 'moved']);
      await copied('the rows the primary moved');
      const result = await standbySync(p, { clean });
      expect(result.partsCreated).toEqual([PART]);
      expect(await rowsByPart('a')).toEqual({ [PART]: ['one', 'two'] });
      expect(await rowsByPart('b')).toEqual({ [PART]: ['one', 'two'] });
      expect([await forced('a'), await forced('b')]).toEqual([true, true]);
      await insert(['three']);
      await copied('a row of the new part');
      expect(await rowsByPart('b')).toEqual({ [PART]: ['one', 'three', 'two'] });
    },
    CASE_MS,
  );

  it(
    'keeps a part whose rows the primary still has in its default part, and drops an expired one',
    async () => {
      const { p, clean } = mainPair();
      // The primary drops the part (expired) with its rows: it goes here too.
      await asMigrator('a', `drop table ${PART}`);
      expect((await standbySync(p, { clean })).partsDropped).toEqual([PART]);
      expect(await rowsByPart('b')).toEqual({});

      // The standby was migrated first and has the part; the primary does not have it yet.
      await insert(['four', 'five']);
      await copied('the new rows in the default part');
      await ownerRun('b');
      const lines: string[] = [];
      const kept = await standbySync(p, { clean, log: (l: string) => lines.push(l) });
      expect(kept.partsDropped).toEqual([]);
      expect(lines[0]).toContain(`kept ${PART}: the primary lacks the part`);
      // Without the address of the primary as the standby reaches it, the part is kept as well.
      const { sourceUrl: _, ...blind } = p;
      expect((await standbySync(blind, { clean })).partsDropped).toEqual([]);
      expect(await rowsByPart('b')).toEqual({ [PART]: ['five', 'four'] });

      // The primary makes it too: the moved rows arrive again, and both sides are alike.
      await ownerRun('a');
      await insert(['six']);
      await copied('the rows the primary moved');
      const same = await standbySync(p, { clean });
      expect([same.partsCreated, same.partsDropped]).toEqual([[], []]);
      expect(await rowsByPart('b')).toEqual({ [PART]: ['five', 'four', 'six'] });
      expect(await rowsByPart('a')).toEqual(await rowsByPart('b'));
    },
    CASE_MS,
  );
});

describe('the change feed of part 6 (merge of main)', () => {
  it(
    'is not copied, because a truncate of one part is not sent; its epoch is copied',
    async () => {
      const listed = await withSql(mainPair().p.primaryUrl, (sql) => publishedTables(sql));
      expect(listed).toContain('tenant.change_feed_epoch');
      expect(listed.filter((t) => t === 'tenant.change_log' || t.startsWith('feed.'))).toEqual([]);
      // Nor are the stored totals of part 32, which follow the change log.
      expect(listed.filter((t) => t.startsWith('tenant.totals_'))).toEqual([]);
      // What `feed.expire()` does, on a copied table: the standby keeps the rows.
      const { a, b } = pair();
      const count = async (side: typeof a) =>
        (await side.query('erp', 'select count(*)::int as n from synth.events'))[0]?.n;
      const march = async (note: string) => {
        await asMigrator(
          'a',
          `insert into synth.events (tenant_id, at, note)
             values (gen_random_uuid(), '2026-03-20 00:00+00', '${note}')`,
        );
        await waitFor(
          async () =>
            (await b.query('erp', `select 1 from synth.events where note = '${note}'`))[0],
          { timeoutMs: COPY_MS, label: `the row "${note}"` },
        );
      };
      await march('before');
      await asMigrator('a', 'truncate synth.events_2026_03');
      await march('after');
      expect([await count(a), await count(b)]).toEqual([1, 2]);
    },
    CASE_MS,
  );
});

describe('standby:migrate before the first standby:init (TS7AS10)', () => {
  const fresh = usePair();

  it(
    'migrates the new standby and skips its sync; standbySync alone still refuses it',
    async () => {
      const p = fresh();
      const env = { ...p.primaryEnv, ...p.standbyVars };
      const c = loadStandbyConfig(env);
      const [only] = c.pairs;
      await expect(standbySync(only, { clean: c.clean })).rejects.toThrow(
        /is not this pair's standby \(standby.state is none\); run pnpm standby:init/,
      );
      const skipped = await standbySync(only, { clean: c.clean, skipNotSetUp: true });
      expect(skipped).toEqual({
        skipped: 'not-set-up',
        partsCreated: [],
        partsDropped: [],
        tablesAdded: [],
        sequencesSet: [],
      });
      const lines: string[] = [];
      expect(await standbyMigrate({ env, log: (l: string) => lines.push(l) })).toBe(0);
      expect(lines.findIndex((l) => l.includes('migrating the standbys first'))).toBeLessThan(
        lines.findIndex((l) => l.includes('migrating the primaries')),
      );
      expect(lines.at(-1)).toBe(
        'standby:migrate: ok, standbys and primaries migrated (main); not set up yet: main, run pnpm standby:init',
      );
      const [state] = await p.b.query('erp', 'select role from standby.state');
      expect(state.role).toBe('none');
      await standbyInit(c, { log: () => {}, timeoutMs: INIT_MS });
      lines.length = 0;
      expect(await standbyMigrate({ env, log: (l: string) => lines.push(l) })).toBe(0);
      expect(lines.at(-1)).toBe(
        'standby:migrate: ok, standbys and primaries migrated and in step (main)',
      );
    },
    CASE_MS,
  );
});
