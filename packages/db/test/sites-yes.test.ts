// The yes of a website, kept by the database (migrations 4502, 4503, 4504, 4508, 4509; step TWS1S02;
// autobuild/SPEC.md Q45.103; docs/design/part-45.md section 4): what the triggers refuse to somebody
// who holds the app's role (`erp_client`), by insert and by update of `tenant.sites`, one after the
// other and two at once, and what staff (`erp_admin`) may do. Every refusal is SQLSTATE 42501 with one
// stable word. Rows that no app role may write (a planted time, a hash that is not the version's) are
// written as `erp_migrator`, whom the triggers let through.
import { afterAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { newTenantId, purgeTenant, tenantDatabases, withConn } from '../src/testing.ts';
import { insertSql } from './contract/support.ts';
import { type HeldConn, heldConn } from './held-conn.ts';

const NO_YES = '42501:SITE_NO_YES';
const STOPPED = '42501:SITE_STOPPED';
const FLAGGED = '42501:SITE_FLAGGED';
const FIXED = '42501:SITE_ROW_FIXED';
const STAFF_ONLY = '42501:SITE_STAFF_ONLY';
const PERSON_ONLY = '42501:SITE_PERSON_ONLY';
const VERSION_LIVE = '42501:SITE_VERSION_LIVE';
const ROUNDS = 50;
const SHA = 'a'.repeat(64);
const OTHER_SHA = 'b'.repeat(64);

type Role = 'client' | 'admin' | 'migrator';

const tenants: string[] = [];
const newTenant = (): string => {
  const tenant = newTenantId();
  tenants.push(tenant);
  return tenant;
};
afterAll(async () => {
  for (const tenant of tenants) await purgeTenant(tenant);
});

/** `ok`, or the SQLSTATE and message of what refused it. */
const outcome = (p: Promise<unknown>): Promise<string> =>
  p.then(
    () => 'ok',
    (e: { code?: string; message?: string }) => `${e.code}:${e.message}`,
  );
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

describe.each(tenantDatabases())('database $id', ({ target }) => {
  type Work = (c: SqlRunner) => Promise<unknown>;

  const begin = async (c: SqlRunner, tenant: string, isolation = 'read committed') => {
    await c.query(`begin isolation level ${isolation}`);
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant]);
  };
  /** One transaction on `c`: committed, or rolled back and its refusal answered. */
  const tx = async (c: SqlRunner, tenant: string, work: Work): Promise<string> => {
    await begin(c, tenant);
    const got = await outcome(work(c));
    if (got !== 'ok') {
      await c.query('rollback');
      return got;
    }
    return outcome(c.query('commit'));
  };
  // One connection per role for the single steps; the pairs "two at once" open their own.
  const held: Record<Role, HeldConn> = {
    client: heldConn('client', target),
    admin: heldConn('admin', target),
    migrator: heldConn('migrator', target),
  };
  /** One transaction as `role`. */
  const as = (role: Role, tenant: string, work: Work): Promise<string> =>
    held[role].run((c) => tx(c, tenant, work));
  const must = async (role: Role, tenant: string, work: Work): Promise<void> => {
    expect(await as(role, tenant, work)).toBe('ok');
  };
  const read = <R extends Record<string, unknown>>(tenant: string, text: string, p: unknown[]) =>
    held.client.run(async (c) => {
      await begin(c, tenant);
      const rows = await c.query<R>(text, p);
      await c.query('rollback');
      return rows;
    });

  const add =
    (table: string, row: JsonObject): Work =>
    (c) => {
      const { text, params } = insertSql(table, row);
      return c.query(text, params);
    };
  const setSite =
    (site: string, set: string, params: unknown[] = []): Work =>
    async (c) => {
      const rows = await c.query(
        `update tenant.sites set ${set}, rev = rev + 1 where id = $1::uuid returning id`,
        [site, ...params],
      );
      expect(rows).toHaveLength(1);
    };
  const point = (site: string, approval: string): Work =>
    setSite(site, 'live_approval_id = $2::uuid', [approval]);
  const goLive = (site: string, approval: string): Work =>
    setSite(site, `live_approval_id = $2::uuid, status = 'live'`, [approval]);
  const stop = (site: string): Work =>
    setSite(site, `status = 'stopped', stopped_code = 'fake_bank'`);

  interface Site {
    tenant: string;
    id: string;
    versions: number;
  }
  const newSite = async (tenant = newTenant()): Promise<Site> => {
    const site = { tenant, id: newId(), versions: 0 };
    await must(
      'client',
      tenant,
      add('sites', { tenant_id: tenant, id: site.id, name: 'Example Plumbing' }),
    );
    return site;
  };
  const versionRow = (site: Site, over: JsonObject = {}): JsonObject & { id: string } => {
    site.versions += 1;
    return {
      tenant_id: site.tenant,
      id: newId(),
      site_id: site.id,
      number: site.versions,
      origin: 'person',
      doc: { format: 1, name: 'Example Plumbing' },
      sha256: SHA,
      ...over,
    };
  };
  const newVersion = async (site: Site): Promise<string> => {
    const row = versionRow(site);
    await must('client', site.tenant, add('site_versions', row));
    return row.id;
  };
  type Decision = 'yes' | 'feedback' | 'withdrawn' | 'staff_cleared';
  const decisionRow = (
    site: Site,
    version: string,
    decision: Decision,
    over: JsonObject = {},
  ): JsonObject & { id: string } => ({
    tenant_id: site.tenant,
    id: newId(),
    site_id: site.id,
    version_id: version,
    decision,
    user_id: newId(),
    ...(decision === 'yes' ? { purpose: 'go_live', sha256: SHA } : {}),
    ...(decision === 'feedback' ? { feedback: 'Please show the opening hours first.' } : {}),
    ...over,
  });
  /** Writes a decision (staff clear, everyone else is the app) and answers its id. */
  const decide = async (
    site: Site,
    version: string,
    decision: Decision,
    over: JsonObject = {},
    role: Role = decision === 'staff_cleared' ? 'admin' : 'client',
  ): Promise<string> => {
    const row = decisionRow(site, version, decision, over);
    await must(role, site.tenant, add('site_approvals', row));
    return row.id;
  };
  const flagRow = (site: Site, version: string, over: JsonObject = {}): JsonObject => ({
    tenant_id: site.tenant,
    id: newId(),
    site_id: site.id,
    version_id: version,
    codes: ['asks_card_number'],
    source: 'nightly',
    ...over,
  });
  const flag = (site: Site, version: string, over: JsonObject = {}, role: Role = 'client') =>
    must(role, site.tenant, add('site_flags', flagRow(site, version, over)));
  /** A site with one version and a yes for it. */
  const agreed = async (tenant?: string) => {
    const site = await newSite(tenant);
    const version = await newVersion(site);
    const yes = await decide(site, version, 'yes');
    return { site, version, yes };
  };
  const siteNow = async (site: Site) =>
    (
      await read<{ status: string; live: string | null; previous: string | null }>(
        site.tenant,
        `select status, live_approval_id::text as live, previous_approval_id::text as previous
           from tenant.sites where id = $1::uuid`,
        [site.id],
      )
    )[0];

  /** The ways a pointer can be written; `do nothing` meets the trigger before insert alone. */
  const upsert = (site: Site, column: string, approval: string, then: string): Work => {
    return (c) =>
      c.query(
        `insert into tenant.sites (tenant_id, id, name, ${column})
         values ($1::uuid, $2::uuid, 'Example Plumbing', $3::uuid)
         on conflict (tenant_id, id) do ${then}`,
        [site.tenant, site.id, approval],
      );
  };
  const ways: [string, (site: Site, approval: string) => Work][] = [
    ['update of the live pointer', (s, a) => point(s.id, a)],
    ['update that also goes live', (s, a) => goLive(s.id, a)],
    [
      'update of the previous pointer',
      (s, a) => setSite(s.id, 'previous_approval_id = $2::uuid', [a]),
    ],
    ['insert with the live pointer', (s, a) => upsert(s, 'live_approval_id', a, 'nothing')],
    ['insert with the previous pointer', (s, a) => upsert(s, 'previous_approval_id', a, 'nothing')],
    [
      'on conflict do update of the live pointer',
      (s, a) =>
        upsert(s, 'live_approval_id', a, 'update set live_approval_id = excluded.live_approval_id'),
    ],
    [
      'on conflict do update after a clean insert',
      (s, a) => (c) =>
        c.query(
          `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'x')
           on conflict (tenant_id, id) do update set live_approval_id = $3::uuid`,
          [s.tenant, s.id, a],
        ),
    ],
  ];
  /** What each way answers for the approval, as `role`. */
  const tryAll = async (site: Site, approval: string, role: Role = 'client') => {
    const got: Record<string, string> = {};
    for (const [name, way] of ways) {
      got[name] = await held[role].run(async (c) => {
        await begin(c, site.tenant);
        const answer = await outcome(way(site, approval)(c));
        await c.query('rollback');
        return answer;
      });
    }
    return got;
  };
  const all = (word: string) => Object.fromEntries(ways.map(([name]) => [name, word]));

  describe('a pointer names a valid yes', () => {
    it('is taken in every way when the yes is valid and to going live, from the company alone', async () => {
      const { site, version, yes } = await agreed();
      expect(await tryAll(site, yes)).toEqual(all('ok'));
      const test = await decide(site, version, 'yes', { purpose: 'test' });
      expect(await tryAll(site, test)).toEqual(all(NO_YES));
      for (const approval of [yes, test]) {
        const word = approval === yes ? PERSON_ONLY : NO_YES;
        expect(await tryAll(site, approval, 'admin')).toEqual(all(word));
      }
      expect(await siteNow(site)).toEqual({ status: 'new', live: null, previous: null });
      await must('client', site.tenant, goLive(site.id, yes));
      expect(await siteNow(site)).toEqual({ status: 'live', live: yes, previous: null });
    });

    // [what the pointer names, how it comes about, the word]
    const refused: [string, () => Promise<{ site: Site; approval: string }>, string][] = [
      [
        'no approval at all',
        async () => ({ site: (await agreed()).site, approval: newId() }),
        NO_YES,
      ],
      [
        'the version instead of an approval',
        async () => {
          const { site, version } = await agreed();
          return { site, approval: version };
        },
        NO_YES,
      ],
      [
        'a yes of another site of the tenant',
        async () => {
          const { site } = await agreed();
          return { site, approval: (await agreed(site.tenant)).yes };
        },
        NO_YES,
      ],
      [
        'a yes of another tenant',
        async () => ({ site: (await agreed()).site, approval: (await agreed()).yes }),
        NO_YES,
      ],
      [
        'a yes whose version is of another site',
        async () => {
          const { site } = await agreed();
          const other = await agreed(site.tenant);
          const approval = await decide(site, other.version, 'yes', {}, 'migrator');
          return { site, approval };
        },
        NO_YES,
      ],
      [
        'a feedback',
        async () => {
          const { site, version } = await agreed();
          return { site, approval: await decide(site, version, 'feedback') };
        },
        NO_YES,
      ],
      [
        'a withdrawal',
        async () => {
          const { site, version } = await agreed();
          return { site, approval: await decide(site, version, 'withdrawn') };
        },
        NO_YES,
      ],
      [
        'a clearing by staff',
        async () => {
          const { site, version } = await agreed();
          return { site, approval: await decide(site, version, 'staff_cleared') };
        },
        NO_YES,
      ],
      [
        'a yes for another content than the version has',
        async () => {
          const { site, version } = await agreed();
          const over = { sha256: OTHER_SHA };
          return { site, approval: await decide(site, version, 'yes', over, 'migrator') };
        },
        NO_YES,
      ],
      [
        'a yes that was withdrawn',
        async () => {
          const { site, version, yes } = await agreed();
          await decide(site, version, 'withdrawn');
          return { site, approval: yes };
        },
        NO_YES,
      ],
      [
        'a yes withdrawn with a forged early time',
        async () => {
          const { site, version, yes } = await agreed();
          await decide(site, version, 'withdrawn', { at: '2001-01-01T00:00:00Z' });
          return { site, approval: yes };
        },
        NO_YES,
      ],
      [
        'a yes sent with a time in the future, then withdrawn',
        async () => {
          const { site, version } = await agreed();
          const yes = await decide(site, version, 'yes', { at: '2099-01-01T00:00:00Z' });
          await decide(site, version, 'withdrawn');
          return { site, approval: yes };
        },
        NO_YES,
      ],
      [
        'a yes an hour ahead (planted), then withdrawn',
        async () => {
          const { site, version } = await agreed();
          const at = new Date(Date.now() + 3_600_000).toISOString();
          const yes = await decide(site, version, 'yes', { at }, 'migrator');
          await decide(site, version, 'withdrawn');
          return { site, approval: yes };
        },
        NO_YES,
      ],
      [
        'a yes withdrawn at the same microsecond (planted)',
        async () => {
          const { site, version } = await agreed();
          const at = '2026-01-01T00:00:00.000001Z';
          const yes = await decide(site, version, 'yes', { at }, 'migrator');
          await decide(site, version, 'withdrawn', { at }, 'migrator');
          return { site, approval: yes };
        },
        NO_YES,
      ],
      [
        'a yes for a flagged version',
        async () => {
          const { site, version, yes } = await agreed();
          await flag(site, version);
          return { site, approval: yes };
        },
        FLAGGED,
      ],
      [
        'a new yes for a version that is still flagged',
        async () => {
          const { site, version } = await agreed();
          await flag(site, version);
          return { site, approval: await decide(site, version, 'yes') };
        },
        FLAGGED,
      ],
      [
        'a yes for a version flagged again after it was cleared',
        async () => {
          const { site, version, yes } = await agreed();
          await flag(site, version);
          await decide(site, version, 'staff_cleared');
          await flag(site, version, { at: '2001-01-01T00:00:00Z' });
          return { site, approval: yes };
        },
        FLAGGED,
      ],
      [
        'a yes for a version flagged an hour ahead (planted), cleared and flagged again',
        async () => {
          const { site, version, yes } = await agreed();
          const at = new Date(Date.now() + 3_600_000).toISOString();
          await flag(site, version, { at }, 'migrator');
          await decide(site, version, 'staff_cleared');
          await flag(site, version);
          return { site, approval: yes };
        },
        FLAGGED,
      ],
      [
        'a yes for a version cleared at the microsecond of the flag (planted)',
        async () => {
          const { site, version, yes } = await agreed();
          const at = '2026-01-01T00:00:00.000001Z';
          await flag(site, version, { at }, 'migrator');
          await decide(site, version, 'staff_cleared', { at }, 'migrator');
          return { site, approval: yes };
        },
        FLAGGED,
      ],
      [
        'a yes for a version when only another one was cleared',
        async () => {
          const { site, version, yes } = await agreed();
          await flag(site, version);
          await decide(site, await newVersion(site), 'staff_cleared');
          return { site, approval: yes };
        },
        FLAGGED,
      ],
    ];
    it.each(refused)('is refused: %s', async (_what, make, word) => {
      const { site, approval } = await make();
      expect(await tryAll(site, approval)).toEqual(all(word));
      // Staff get no way round it either.
      expect(await tryAll(site, approval, 'admin')).toEqual(all(word));
      expect(await siteNow(site)).toEqual({ status: 'new', live: null, previous: null });
    });

    it('is taken again after a new yes, and after staff cleared every flag', async () => {
      const { site, version } = await agreed();
      await decide(site, version, 'withdrawn');
      const again = await decide(site, version, 'yes');
      expect(await tryAll(site, again)).toEqual(all('ok'));
      const at = new Date(Date.now() + 3_600_000).toISOString();
      await flag(site, version);
      await flag(site, version, { at }, 'migrator');
      expect(await tryAll(site, again)).toEqual(all(FLAGGED));
      await decide(site, version, 'staff_cleared');
      expect(await tryAll(site, again)).toEqual(all('ok'));
    });

    it('is refused for a new site: an insert cannot bring its own yes', async () => {
      const { site, yes } = await agreed();
      const fresh = (over: JsonObject) =>
        as(
          'client',
          site.tenant,
          add('sites', { tenant_id: site.tenant, id: newId(), name: 'Example', ...over }),
        );
      expect(await fresh({ live_approval_id: yes })).toBe(NO_YES);
      expect(await fresh({ live_approval_id: yes, status: 'live' })).toBe(NO_YES);
      expect(await fresh({ previous_approval_id: yes })).toBe(NO_YES);
      expect(
        await fresh({ live_approval_id: yes, status: 'stopped', stopped_code: 'fake_bank' }),
      ).toBe(STOPPED);
      // Without a pointer `live` breaks the check of the table.
      expect(await fresh({ status: 'live' })).toMatch(/^23514:/);
    });

    it('is asked about again when a paused site becomes live, not when it stays live', async () => {
      const { site, version, yes } = await agreed();
      const status = (to: string) =>
        as('client', site.tenant, setSite(site.id, 'status = $2', [to]));
      await must('client', site.tenant, goLive(site.id, yes));
      expect(await status('paused')).toBe('ok');
      expect(await status('live')).toBe('ok');
      await flag(site, version);
      // Flagged while online: it stays online, and a rename works.
      expect(await as('client', site.tenant, setSite(site.id, `name = 'Renamed'`))).toBe('ok');
      expect(await siteNow(site)).toMatchObject({ status: 'live', live: yes });
      expect(await status('paused')).toBe('ok');
      expect(await status('live')).toBe(FLAGGED);
      await decide(site, version, 'staff_cleared');
      expect(await status('live')).toBe('ok');
      // `new` with a pointer set before: the change to `live` asks too.
      const other = await agreed();
      await must('client', other.site.tenant, point(other.site.id, other.yes));
      await flag(other.site, other.version);
      const go = setSite(other.site.id, `status = 'live'`);
      expect(await as('client', other.site.tenant, go)).toBe(FLAGGED);
    });
  });

  describe('a stopped site', () => {
    it('takes no pointer in any way, from nobody, and only staff end or change the stop', async () => {
      const { site, yes } = await agreed();
      await must('admin', site.tenant, stop(site.id));
      const got = await tryAll(site, yes);
      // An insert that meets the row and does nothing writes nothing.
      const none = ['insert with the live pointer', 'insert with the previous pointer'];
      for (const name of none) delete got[name];
      const want = all(STOPPED);
      for (const name of none) delete want[name];
      expect(got).toEqual(want);
      const change = (role: Role, set: string) => as(role, site.tenant, setSite(site.id, set));
      const free = `stopped_code = null, status =`;
      expect(await change('client', `${free} 'paused'`)).toBe(STAFF_ONLY);
      expect(await change('client', `${free} 'new'`)).toBe(STAFF_ONLY);
      expect(await change('client', `stopped_code = 'other'`)).toBe(STAFF_ONLY);
      expect(await change('client', `${free} 'live', live_approval_id = '${yes}'`)).toBe(STOPPED);
      expect(await change('admin', `${free} 'live', live_approval_id = '${yes}'`)).toBe(STOPPED);
      expect(await change('client', `name = 'Renamed'`)).toBe('ok');
      expect(await change('admin', `stopped_code = 'other'`)).toBe('ok');
      expect(await change('admin', `${free} 'paused'`)).toBe('ok');
      expect(await as('client', site.tenant, goLive(site.id, yes))).toBe('ok');
      // One that was live ends its stop in the pause and in no other state.
      await must('admin', site.tenant, stop(site.id));
      expect(await change('admin', `${free} 'new'`)).toBe(PERSON_ONLY);
      expect(await change('admin', `${free} 'new', live_approval_id = null`)).toBe(PERSON_ONLY);
      expect(await change('admin', `${free} 'live'`)).toBe(PERSON_ONLY);
      expect(await siteNow(site)).toMatchObject({ status: 'stopped', live: yes });
      // Nor is it made one that never was: nobody empties the live pointer, in no state.
      for (const role of ['client', 'admin'] as const) {
        expect(await change(role, 'live_approval_id = null'), role).toBe(FIXED);
      }
      expect(await change('admin', `${free} 'paused', live_approval_id = null`)).toBe(FIXED);
      await must('admin', site.tenant, setSite(site.id, `${free} 'paused'`));
      const emptied = `status = 'stopped', stopped_code = 'fake_bank', live_approval_id = null`;
      expect(await change('admin', emptied)).toBe(FIXED);
      expect(await change('admin', 'live_approval_id = null')).toBe(FIXED);
      // One that never was ends it as `new` too.
      const other = await agreed();
      await must('admin', other.site.tenant, stop(other.site.id));
      await must('admin', other.site.tenant, setSite(other.site.id, `${free} 'new'`));
    });

    it('goes back online by a person of the company, after the stop, with a yes that holds', async () => {
      const { site, version, yes } = await agreed();
      await must('client', site.tenant, goLive(site.id, yes));
      await must('admin', site.tenant, stop(site.id));
      await flag(site, version);
      const live = setSite(site.id, `status = 'live', stopped_code = null`);
      expect(await as('client', site.tenant, live)).toBe(STAFF_ONLY);
      expect(await as('admin', site.tenant, live)).toBe(FLAGGED);
      await decide(site, version, 'staff_cleared');
      expect(await as('client', site.tenant, live)).toBe(STAFF_ONLY);
      expect(await as('admin', site.tenant, live)).toBe(PERSON_ONLY);
      // Nor in two steps, out of the pause.
      await must('admin', site.tenant, setSite(site.id, `status = 'paused', stopped_code = null`));
      expect(await as('admin', site.tenant, live)).toBe(PERSON_ONLY);
      expect(await as('client', site.tenant, live)).toBe('ok');
      await must('admin', site.tenant, setSite(site.id, `name = 'Renamed'`));
    });
  });

  describe('a decision', () => {
    it('is refused when it is not one of the role: staff never say yes, nobody else clears', async () => {
      const { site, version } = await agreed();
      const say = (role: Role, decision: Decision, over: JsonObject = {}) =>
        as(role, site.tenant, add('site_approvals', decisionRow(site, version, decision, over)));
      expect(await say('admin', 'yes')).toBe(NO_YES);
      expect(await say('admin', 'yes', { purpose: 'test' })).toBe(NO_YES);
      expect(await say('client', 'staff_cleared')).toBe(STAFF_ONLY);
      expect(await say('admin', 'staff_cleared')).toBe('ok');
      expect(await say('client', 'yes', { sha256: OTHER_SHA })).toBe(NO_YES);
      expect(await say('client', 'yes', { sha256: null })).toBe(NO_YES);
      expect(await say('client', 'yes')).toBe('ok');
    });

    it('and a flag are refused for a version or a site that is not there', async () => {
      const { site, version } = await agreed();
      const sameTenant = await agreed(site.tenant);
      const stranger = await agreed();
      const rows: JsonObject[] = [
        { version_id: newId() },
        { version_id: sameTenant.version },
        { site_id: sameTenant.site.id },
        { site_id: newId() },
        { site_id: null },
        { version_id: null },
        { site_id: stranger.site.id, version_id: stranger.version },
        { tenant_id: stranger.site.tenant },
        {
          tenant_id: stranger.site.tenant,
          site_id: stranger.site.id,
          version_id: stranger.version,
        },
      ];
      for (const over of rows) {
        const what = JSON.stringify(over);
        for (const decision of ['yes', 'feedback', 'withdrawn'] as const) {
          const row = decisionRow(site, version, decision, over);
          expect(await as('client', site.tenant, add('site_approvals', row)), what).toBe(NO_YES);
        }
        const row = flagRow(site, version, over);
        expect(await as('client', site.tenant, add('site_flags', row)), what).toBe(NO_YES);
      }
    });

    it('to withdraw the live version is refused, whatever the status and by whom', async () => {
      const { site, version, yes } = await agreed();
      const withdraw = (role: Role) =>
        as(role, site.tenant, add('site_approvals', decisionRow(site, version, 'withdrawn')));
      // A second yes for the same version: the version counts, not the row the pointer names.
      await decide(site, version, 'yes');
      await must('client', site.tenant, goLive(site.id, yes));
      expect(await withdraw('client')).toBe(VERSION_LIVE);
      expect(await withdraw('admin')).toBe(VERSION_LIVE);
      await must('client', site.tenant, setSite(site.id, `status = 'paused'`));
      expect(await withdraw('client')).toBe(VERSION_LIVE);
      await must('admin', site.tenant, stop(site.id));
      expect(await withdraw('client')).toBe(VERSION_LIVE);
      // The same version once another one is live: the earlier yes no longer brings it back.
      await must('admin', site.tenant, setSite(site.id, `status = 'paused', stopped_code = null`));
      const next = await decide(site, await newVersion(site), 'yes');
      await must(
        'client',
        site.tenant,
        setSite(site.id, 'live_approval_id = $2::uuid, previous_approval_id = $3::uuid', [
          next,
          yes,
        ]),
      );
      expect(await withdraw('client')).toBe('ok');
      expect(await as('client', site.tenant, point(site.id, yes))).toBe(NO_YES);
    });

    it('and a flag get their time from the database, later than every one before', async () => {
      const { site, version } = await agreed();
      const planted = new Date(Date.now() + 3_600_000).toISOString();
      const early = '2001-01-01T00:00:00Z';
      const late = '2099-01-01T00:00:00Z';
      const started = Date.now();
      await decide(site, version, 'feedback', { at: early });
      await flag(site, version, { at: late });
      await decide(site, version, 'yes', { at: late });
      await flag(site, version, { at: planted }, 'migrator');
      await decide(site, version, 'withdrawn', { at: early });
      await flag(site, version, { at: early });
      await decide(site, version, 'staff_cleared', { at: early });
      const rows = await read<{ what: string; ms: string }>(
        site.tenant,
        `select what, (extract(epoch from at) * 1000000)::bigint::text as ms from (
           select decision as what, at from tenant.site_approvals where site_id = $1::uuid
           union all select 'flag', at from tenant.site_flags where site_id = $1::uuid) x
          order by at`,
        [site.id],
      );
      expect(rows.map((r) => r.what)).toEqual([
        'yes',
        'feedback',
        'flag',
        'yes',
        'flag',
        'withdrawn',
        'flag',
        'staff_cleared',
      ]);
      const micros = rows.map((r) => BigInt(r.ms));
      // None of the sent times was kept.
      expect(Number((micros[3] as bigint) / 1000n)).toBeLessThan(started + 600_000);
      const hourAhead = micros[4] as bigint;
      expect(micros.slice(5)).toEqual([hourAhead + 1n, hourAhead + 2n, hourAhead + 3n]);
    });
  });

  it('a version, an approval, a flag and a site are never changed or deleted by an app role', async () => {
    const { site, version, yes } = await agreed();
    await flag(site, version);
    const other = await newVersion(site);
    const where = (id: string) => `where id = '${id}'`;
    const attempts: [string, string][] = [
      [`update tenant.site_versions set doc = '{"format":1}' ${where(version)}`, FIXED],
      [`update tenant.site_versions set sha256 = '${OTHER_SHA}' ${where(other)}`, FIXED],
      [`update tenant.site_versions set based_on = null ${where(other)}`, FIXED],
      [`update tenant.site_versions set site_id = gen_random_uuid() ${where(other)}`, FIXED],
      [`delete from tenant.site_versions ${where(version)}`, FIXED],
      [`delete from tenant.site_versions where site_id = '${site.id}'`, FIXED],
      [`update tenant.site_approvals set version_id = '${other}' ${where(yes)}`, FIXED],
      [`update tenant.site_approvals set at = now() ${where(yes)}`, FIXED],
      [`delete from tenant.site_approvals ${where(yes)}`, FIXED],
      [`update tenant.site_flags set codes = '{none}' where version_id = '${version}'`, FIXED],
      [`delete from tenant.site_flags where version_id = '${version}'`, FIXED],
      [`update tenant.sites set id = gen_random_uuid() ${where(site.id)}`, FIXED],
      [`update tenant.sites set tenant_id = gen_random_uuid() ${where(site.id)}`, FIXED],
      [`delete from tenant.sites ${where(site.id)}`, FIXED],
      [
        `insert into tenant.site_versions select * from tenant.site_versions ${where(version)}
           on conflict (tenant_id, id) do update set doc = '{"format":2}'`,
        FIXED,
      ],
      [
        `insert into tenant.site_approvals select * from tenant.site_approvals ${where(yes)}
           on conflict (tenant_id, id) do update set version_id = '${other}'`,
        FIXED,
      ],
    ];
    for (const [text, word] of attempts) {
      for (const role of ['client', 'admin'] as const) {
        // Staff cannot insert a yes at all.
        const want =
          role === 'admin' && text.startsWith('insert into tenant.site_app') ? NO_YES : word;
        expect(await as(role, site.tenant, (c) => c.query(text)), `${role}: ${text}`).toBe(want);
      }
    }
    // A version nobody decided about or flagged may go.
    const gone = `delete from tenant.site_versions ${where(other)}`;
    expect(await as('client', site.tenant, (c) => c.query(gone))).toBe('ok');
    const flagged = await newVersion(site);
    await flag(site, flagged);
    const evidence = `delete from tenant.site_versions ${where(flagged)}`;
    expect(await as('client', site.tenant, (c) => c.query(evidence))).toBe(FIXED);
  });

  it('a version that a running private link names is not deleted, one whose links are over is', async () => {
    const site = await newSite();
    const version = await newVersion(site);
    const link = (over: JsonObject) =>
      add('site_previews', {
        tenant_id: site.tenant,
        token_hash: `${newId()}${newId()}`.replaceAll('-', ''),
        version_id: version,
        ...over,
      });
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    const gone = `delete from tenant.site_versions where id = '${version}'`;
    const remove = (role: Role) => as(role, site.tenant, (c) => c.query(gone));
    await must('client', site.tenant, link({ expires_at: inDays(-1) }));
    await must('client', site.tenant, link({ expires_at: inDays(1) }));
    expect(await remove('client')).toBe(FIXED);
    expect(await remove('admin')).toBe(FIXED);
    // A link that is being made holds the version, as the store takes it: the deletion waits for it.
    const other = await newVersion(site);
    const making = heldConn('client', target);
    try {
      await making.run(async (c) => {
        await begin(c, site.tenant);
        await c.query('select 1 from tenant.site_versions where id = $1::uuid for key share', [
          other,
        ]);
        await link({ version_id: other, expires_at: inDays(1) })(c);
        const waits = as('client', site.tenant, (d) =>
          d.query(`delete from tenant.site_versions where id = '${other}'`),
        );
        await pause(100);
        await c.query('commit');
        expect(await waits).toBe(FIXED);
      });
    } finally {
      making.close();
    }
    await must('client', site.tenant, (c) =>
      c.query(`delete from tenant.site_previews where expires_at > now() and version_id = $1`, [
        version,
      ]),
    );
    expect(await remove('client')).toBe('ok');
  });

  it('the triggers cannot be switched off by an app role, and run as the role that writes', async () => {
    const tables = ['sites', 'site_versions', 'site_approvals', 'site_flags'];
    for (const role of ['client', 'admin'] as const) {
      for (const table of tables) {
        const off = `alter table tenant.${table} disable trigger all`;
        expect(await as(role, newTenantId(), (c) => c.query(off)), table).toMatch(/^42501:/);
      }
      const replica = `set session_replication_role = 'replica'`;
      expect(await as(role, newTenantId(), (c) => c.query(replica))).toMatch(/^42501:/);
    }
    const rows = await withConn('migrator', target, (c) =>
      c.query(
        `select c.relname::text as name, p.prosecdef as definer, t.tgenabled::text as enabled
           from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_proc p on p.oid = t.tgfoid
          where not t.tgisinternal and c.relnamespace = 'tenant'::regnamespace
            and c.relname = any ($1::text[]) order by 1`,
        [`{${tables.join(',')}}`],
      ),
    );
    expect(rows).toEqual(
      [...tables].sort().map((name) => ({ name, definer: false, enabled: 'O' })),
    );
  });

  describe('in one transaction', () => {
    it('a savepoint or one statement that does both leaves no version without its yes', async () => {
      const { site, version, yes } = await agreed();
      const got = await as('client', site.tenant, async (c) => {
        await c.query('savepoint a');
        await add('site_approvals', decisionRow(site, version, 'withdrawn'))(c);
        expect(await outcome(point(site.id, yes)(c))).toBe(NO_YES);
        await c.query('rollback to savepoint a');
        await point(site.id, yes)(c);
        await c.query('savepoint b');
        expect(
          await outcome(add('site_approvals', decisionRow(site, version, 'withdrawn'))(c)),
        ).toBe(VERSION_LIVE);
        await c.query('rollback to savepoint b');
      });
      expect(got).toBe('ok');

      const two = await agreed();
      const both = `
        with w as (insert into tenant.site_approvals
                     (tenant_id, id, site_id, version_id, decision)
                   values ($1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, 'withdrawn') returning 1)
        update tenant.sites set live_approval_id = $4::uuid
         where id = $2::uuid and (select count(*) from w) = 1`;
      const swapped = `
        with p as (update tenant.sites set live_approval_id = $4::uuid
                    where id = $2::uuid returning 1)
        insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
        select $1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, 'withdrawn' from p`;
      const params = [two.site.tenant, two.site.id, two.version, two.yes];
      const run = (text: string) => as('client', two.site.tenant, (c) => c.query(text, params));
      expect(await run(both)).toBe(NO_YES);
      expect(await run(swapped)).toBe(VERSION_LIVE);
    });

    it('of a stricter isolation level, whose snapshot is old, nothing of it is taken', async () => {
      for (const isolation of ['repeatable read', 'serializable']) {
        const { site, version, yes } = await agreed();
        const unused = await newVersion(site);
        const works: [Work, string][] = [
          [point(site.id, yes), NO_YES],
          [add('site_approvals', decisionRow(site, version, 'yes')), NO_YES],
          [add('site_flags', flagRow(site, version)), NO_YES],
          [(c) => c.query('delete from tenant.site_versions where id = $1::uuid', [unused]), FIXED],
        ];
        for (const [work, word] of works) {
          const got = await withConn('client', target, async (c) => {
            await begin(c, site.tenant, isolation);
            // The snapshot is taken here; what is committed next is not seen.
            await c.query('select count(*) from tenant.site_flags');
            await flag(site, version);
            const answer = await outcome(work(c));
            await c.query('rollback');
            return answer;
          });
          expect(got, isolation).toBe(word);
        }
      }
    });
  });

  describe('two at once', () => {
    /**
     * `first` runs and stays open, `second` starts and waits for it, then `first` commits: the
     * outcome of `second`.
     */
    const overlap = (
      tenant: string,
      first: Work,
      second: Work,
      roles: [Role, Role] = ['client', 'client'],
    ): Promise<string> =>
      withConn(roles[0], target, (a) =>
        withConn(roles[1], target, async (b) => {
          await begin(a, tenant);
          await first(a);
          let ended = false;
          const later = tx(b, tenant, second).finally(() => {
            ended = true;
          });
          await pause(150);
          expect(ended, 'the second waits for the first').toBe(false);
          await a.query('commit');
          return later;
        }),
      );

    it('the first one decides: a pointer, a withdrawal, a flag, a stop, a deletion', async () => {
      const withdraw = (s: Site, v: string) =>
        add('site_approvals', decisionRow(s, v, 'withdrawn'));
      const x = await agreed();
      const t = x.site.tenant;
      expect(await overlap(t, withdraw(x.site, x.version), point(x.site.id, x.yes))).toBe(NO_YES);

      const y = await agreed(t);
      expect(await overlap(t, point(y.site.id, y.yes), withdraw(y.site, y.version))).toBe(
        VERSION_LIVE,
      );

      const z = await agreed(t);
      const zFlag = add('site_flags', flagRow(z.site, z.version));
      expect(await overlap(t, zFlag, point(z.site.id, z.yes))).toBe(FLAGGED);

      const u = await agreed(t);
      const uFlag = add('site_flags', flagRow(u.site, u.version));
      expect(await overlap(t, goLive(u.site.id, u.yes), uFlag)).toBe('ok');
      expect(await siteNow(u.site)).toMatchObject({ status: 'live', live: u.yes });

      const v = await agreed(t);
      expect(await overlap(t, stop(v.site.id), goLive(v.site.id, v.yes), ['admin', 'client'])).toBe(
        STOPPED,
      );

      const w = await agreed(t);
      const unused = await newVersion(w.site);
      const yesFor = add('site_approvals', decisionRow(w.site, unused, 'yes'));
      const remove: Work = (c) =>
        c.query('delete from tenant.site_versions where id = $1::uuid', [unused]);
      expect(await overlap(t, yesFor, remove)).toBe(FIXED);
    });

    it('a yes for a version that is being deleted is refused at once, without a deadlock', async () => {
      const site = await newSite();
      const version = await newVersion(site);
      await withConn('client', target, async (a) => {
        await begin(a, site.tenant);
        await a.query('delete from tenant.site_versions where id = $1::uuid', [version]);
        const row = decisionRow(site, version, 'yes');
        expect(await as('client', site.tenant, add('site_approvals', row))).toBe(NO_YES);
        await a.query('commit');
      });
    });

    it('two people who each save a version and then flag or decide do not block each other', async () => {
      const site = await newSite();
      const kinds: ((version: string) => Work)[] = [
        (version) => add('site_flags', flagRow(site, version)),
        (version) => add('site_approvals', decisionRow(site, version, 'yes')),
      ];
      for (const then of kinds) {
        await withConn('client', target, (a) =>
          withConn('client', target, async (b) => {
            const [mine, theirs] = [versionRow(site), versionRow(site)];
            await begin(a, site.tenant);
            await begin(b, site.tenant);
            // Each holds the key share of the site that its version's foreign key took.
            await add('site_versions', mine)(a);
            await add('site_versions', theirs)(b);
            const finish = async (c: SqlRunner, version: string) => [
              await outcome(then(version)(c)),
              await outcome(c.query('commit')),
            ];
            expect(await Promise.all([finish(a, mine.id), finish(b, theirs.id)])).toEqual([
              ['ok', 'ok'],
              ['ok', 'ok'],
            ]);
          }),
        );
      }
    });

    /** `ROUNDS` races on two open connections; each side starts first in turn. */
    const race = async (
      roles: [Role, Role],
      round: (
        run: (left: Work, right: Work) => Promise<[string, string]>,
        tenant: string,
      ) => Promise<void>,
    ): Promise<void> => {
      const tenant = newTenant();
      await withConn(roles[0], target, (a) =>
        withConn(roles[1], target, async (b) => {
          for (let i = 0; i < ROUNDS; i++) {
            await round((left, right) => {
              const lead = (i % 5) - 2;
              return Promise.all([
                pause(Math.max(0, -lead)).then(() => tx(a, tenant, left)),
                pause(Math.max(0, lead)).then(() => tx(b, tenant, right)),
              ]);
            }, tenant);
          }
        }),
      );
    };

    it(`the pointer against the withdrawal of its yes: exactly one succeeds, ${ROUNDS} times`, async () => {
      await race(['client', 'client'], async (run, tenant) => {
        const { site, version, yes } = await agreed(tenant);
        const got = await run(
          goLive(site.id, yes),
          add('site_approvals', decisionRow(site, version, 'withdrawn')),
        );
        expect([`ok,${VERSION_LIVE}`, `${NO_YES},ok`]).toContain(got.join());
        const live = got[0] === 'ok' ? yes : null;
        expect((await siteNow(site))?.live).toBe(live);
      });
    }, 60_000);

    it(`the pointer against a flag: the flag is always taken, ${ROUNDS} times`, async () => {
      await race(['client', 'client'], async (run, tenant) => {
        const { site, version, yes } = await agreed(tenant);
        const got = await run(goLive(site.id, yes), add('site_flags', flagRow(site, version)));
        expect(['ok,ok', `${FLAGGED},ok`]).toContain(got.join());
        expect((await siteNow(site))?.live).toBe(got[0] === 'ok' ? yes : null);
      });
    }, 60_000);

    it(`the pointer against a stop: the site ends stopped, ${ROUNDS} times`, async () => {
      await race(['client', 'admin'], async (run, tenant) => {
        const { site, yes } = await agreed(tenant);
        const got = await run(goLive(site.id, yes), stop(site.id));
        expect(['ok,ok', `${STOPPED},ok`]).toContain(got.join());
        expect(await siteNow(site)).toMatchObject({
          status: 'stopped',
          live: got[0] === 'ok' ? yes : null,
        });
      });
    }, 60_000);

    it(`the deletion of a version against a yes for it: exactly one succeeds, ${ROUNDS} times`, async () => {
      await race(['client', 'client'], async (run, tenant) => {
        const site = await newSite(tenant);
        const version = await newVersion(site);
        const got = await run(
          (c) => c.query('delete from tenant.site_versions where id = $1::uuid', [version]),
          add('site_approvals', decisionRow(site, version, 'yes')),
        );
        expect([`ok,${NO_YES}`, `${FIXED},ok`]).toContain(got.join());
        const left = await read(
          tenant,
          'select 1 as n from tenant.site_versions where id = $1::uuid',
          [version],
        );
        expect(left).toHaveLength(got[0] === 'ok' ? 0 : 1);
      });
    }, 60_000);
  });
});
