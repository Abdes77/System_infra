// The way back of the public pages (TWS11S07, item 6b): `pnpm knowledge:drop-public-pages` says what
// it would do, and does it with `--apply`: no row of the kind `public_page` is left, in every state a
// row can have, the values it gave the profile are gone, the website and its facts stay, and so does a fact a person edited.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { closeConnections, restoreProcessEnv, withConn } from '../../../packages/db/src/testing.ts';
import { countPublicPages } from '../../../packages/server/src/knowledge/public-pages.ts';
import { seedTenant } from '../../../packages/server/src/testing.ts';
import { main, parseDropArgs, USAGE } from '../drop-public-pages.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const HOST = 'places.example.org';
let a: string;
let b: string;
let none: string;

const sql = <R = Record<string, unknown>>(
  tenantId: string,
  text: string,
  params: unknown[] = [],
): Promise<R[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    const rows = (await c.query(text, [tenantId, ...params])) as R[];
    await c.query('commit');
    return rows;
  });

/** A source with a page row and two facts, one of them edited. */
async function seedSource(
  tenantId: string,
  kind: 'website' | 'public_page',
  url: string,
  set: string,
): Promise<void> {
  const id = newId();
  await sql(
    tenantId,
    `insert into tenant.knowledge_sources (tenant_id, id, kind, url, host)
     values ($1::uuid, $2::uuid, $3, $4, $5)`,
    [id, kind, url, new URL(url).host],
  );
  await sql(
    tenantId,
    `update tenant.knowledge_sources set ${set} where id = $2::uuid and tenant_id = $1::uuid`,
    [id],
  );
  await sql(
    tenantId,
    `insert into tenant.knowledge_crawl_pages (tenant_id, source_id, url_hash, url, state)
     values ($1::uuid, $2::uuid, repeat('a', 64), $3, 'read')`,
    [id, url],
  );
  for (const edited of [false, true]) {
    await sql(
      tenantId,
      `insert into tenant.knowledge_items (tenant_id, id, source_id, origin, category, title,
         content, quote, page_url, key, edited_by)
       values ($1::uuid, $3::uuid, $2::uuid, $4, 'services', $5, 'x', 'x', $6, $3::text,
         case when $7::boolean then $3::uuid end)`,
      [
        id,
        newId(),
        kind === 'website' ? 'website' : 'public',
        `${kind} ${edited ? 'edited' : 'read'}`,
        url,
        edited,
      ],
    );
  }
}

/** A profile with a value read at a confirmed public page, one of the website and a person's. */
const seedProfile = (tenantId: string) => {
  const field = (value: unknown, from: string, url: string | null) => ({
    value,
    from,
    url,
    at: '2026-12-01T08:00:00.000Z',
  });
  const fields = {
    phone: field('+46 8 465 00 43', 'public', `https://${HOST}/p2`),
    email: field('hej@exempeltak.example.com', 'website', 'https://exempeltak.example.com/'),
    legalName: field('Exempel Tak AB', 'person', null),
  };
  return sql(
    tenantId,
    `insert into tenant.knowledge_profile (tenant_id, fields) values ($1::uuid, $2::jsonb)`,
    [JSON.stringify(fields)],
  );
};

const seedAll = async (tenantId: string) => {
  await seedProfile(tenantId);
  await seedSource(tenantId, 'website', 'https://exempeltak.example.com/', `status = 'ready'`);
  const states = [
    `status = 'idle', found_by = 'website'`,
    `status = 'queued', confirmed_at = now(), version = 7`,
    `status = 'ready', confirmed_at = now()`,
    `status = 'idle', declined_at = now()`,
  ];
  for (const [n, set] of states.entries()) {
    await seedSource(tenantId, 'public_page', `https://${HOST}/p${n}`, set);
  }
};

const left = async (tenantId: string) => {
  const [sources, pages, facts, profile] = await Promise.all([
    sql<{ kind: string; n: number }>(
      tenantId,
      `select kind, count(*)::int as n from tenant.knowledge_sources
        where tenant_id = $1::uuid group by kind order by kind`,
    ),
    sql<{ n: number }>(
      tenantId,
      'select count(*)::int as n from tenant.knowledge_crawl_pages where tenant_id = $1::uuid',
    ),
    sql<{ title: string; n: number }>(
      tenantId,
      `select title, count(*)::int as n from tenant.knowledge_items
        where tenant_id = $1::uuid and archived_at is null group by title order by title`,
    ),
    sql<{ name: string }>(
      tenantId,
      `select jsonb_object_keys(fields) as name from tenant.knowledge_profile
        where tenant_id = $1::uuid order by name`,
    ),
  ]);
  return {
    sources: Object.fromEntries(sources.map(({ kind, n }) => [kind, n])),
    pages: pages[0]?.n,
    facts: Object.fromEntries(facts.map(({ title, n }) => [title, n])),
    profile: profile.map(({ name }) => name),
  };
};
const BEFORE = {
  sources: { public_page: 4, website: 1 },
  pages: 5,
  facts: { 'public_page edited': 4, 'public_page read': 4, 'website edited': 1, 'website read': 1 },
  profile: ['email', 'legalName', 'phone'],
};
const AFTER = {
  sources: { website: 1 },
  pages: 1,
  facts: { 'public_page edited': 4, 'website edited': 1, 'website read': 1 },
  profile: ['email', 'legalName'],
};

async function command(...argv: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(argv, {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    // The test database holds the tenants of all other files too.
    tenants: async () => [a, none, b],
  });
  return { code, out, err };
}

beforeAll(async () => {
  const tenants = await Promise.all(
    ['kda', 'kdb', 'kdn'].map((name) =>
      seedTenant({
        subdomain: `${name}${newId().slice(-10)}`,
        plan: 'standard',
        users: [`${name}@knowledge.test`],
      }),
    ),
  );
  [a, b, none] = tenants.map(({ tenantId }) => tenantId) as [string, string, string];
  await Promise.all([seedAll(a), seedAll(b)]);
});

describe('pnpm knowledge:drop-public-pages', () => {
  it('reads its command line, and refuses what it does not know before it opens a database', async () => {
    const id = newId();
    expect(parseDropArgs(['--', '--tenant', id.toUpperCase(), '--apply'])).toEqual({
      target: undefined,
      tenantId: id,
      apply: true,
    });
    for (const argv of [
      ['--tenant', 'x'],
      ['--aply'],
      ['apply'],
      ['--tenant'],
      ['--target', 'no'],
    ]) {
      expect(await command(...argv)).toEqual({
        code: 1,
        out: [USAGE],
        err: ['knowledge:drop-public-pages: usage'],
      });
    }
  });

  it('without --apply it says what it would do and changes nothing', async () => {
    expect(await command()).toEqual({
      code: 0,
      out: [
        `tenant ${a}: 4 public page(s) to delete`,
        `tenant ${b}: 4 public page(s) to delete`,
        'knowledge:drop-public-pages: 8 public page(s) of 2 tenant(s) to delete; nothing was changed, --apply does it',
      ],
      err: [],
    });
    expect(await left(a)).toEqual(BEFORE);
    expect(await left(b)).toEqual(BEFORE);
  });

  it('with --tenant only that one, then all: the website and the edited facts stay', async () => {
    const one = await command('--tenant', a, '--apply');
    expect(one).toMatchObject({ code: 0, err: [] });
    expect(one.out[0]).toBe(`tenant ${a}: 4 public page(s) deleted, 4 fact(s) archived`);
    expect(await left(a)).toEqual(AFTER);
    expect(await left(b)).toEqual(BEFORE);

    const all = await command('--apply');
    expect(all).toMatchObject({ code: 0, err: [] });
    expect(all.out).toHaveLength(2);
    expect(await left(b)).toEqual(AFTER);
    for (const id of [a, b]) expect(await countPublicPages(getTenantDb(id))).toBe(0);
    // Nothing printed names an address.
    expect([...one.out, ...all.out].join()).not.toContain('example');
    // The greatest version that went is in the audit log, for a tenant restore.
    const [row] = await sql<{ v: number }>(
      b,
      `select max((detail ->> 'version')::int) as v from tenant.audit_log
        where tenant_id = $1::uuid and action = 'knowledge.source.remove'`,
    );
    expect(row?.v).toBe(7);
    expect((await command('--apply')).out).toEqual([
      'knowledge:drop-public-pages: 0 public page(s) of 0 tenant(s) deleted',
    ]);
  });

  it('goes on past a tenant it cannot read, and says so with exit code 1', async () => {
    await seedSource(b, 'public_page', `https://${HOST}/late`, `status = 'idle'`);
    const err: string[] = [];
    const code = await main(['--apply'], {
      out: () => {},
      err: (line) => err.push(line),
      tenants: async () => [newId(), b],
    });
    expect(code).toBe(1);
    expect(err).toHaveLength(1);
    expect(await left(b)).toMatchObject({ sources: { website: 1 } });
  });
});
