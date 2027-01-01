// Makes the websites of KWS5 and KWS7 by SQL as the migrator: `node --import tsx
// tools/kpi/sites/load-seed.ts <json>` with `{ sites, files }`, its environment pointed at the
// measurement's own database. `files` is the folder of the object store.
//
// What it makes holds together as if people had made it: a company on a plan that has websites; each
// website with a free name, a picture (two in three have one), two versions and a person's yes to each of them for exactly
// its content; live is the second. The documents are the three examples without the parts that show
// the company's data (`contact`, `hours`): a page with one of them is not kept while no loader gives
// that data. Each was looked at by the check a version passes before it is saved.
import { createHash } from 'node:crypto';
import postgres from 'postgres';
import { loadDbEnv } from '../../../packages/db/src/env.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { JSON_TYPES } from '../../../packages/db/src/json-types.ts';
import { createLocalObjectStore } from '../../../packages/server/src/adapters/object-store.ts';
import { EXAMPLE_SITES } from '../../../packages/site/src/examples/index.ts';
import {
  canonicalSite,
  checkSite,
  PARTS,
  SITE_IMAGE_WIDTHS,
  type SiteDoc,
  type SitePage,
} from '../../../packages/site/src/index.ts';
import {
  contactSite,
  DATABASES,
  databaseSites,
  EACH,
  hostOf,
  knownSites,
  nameOf,
  PAGES,
  pathOf,
  subdomainOf,
  tenantOf,
} from './load-plan.mjs';

const PLAN = 'kpi-websites';
const FEATURES = ['core', 'sites.core'];
/** Companies made side by side. */
const AT_ONCE = 4;
/** About what a photo of that width weighs. */
const bytesOf = (width: number): number => Math.round((width * width) / 12);

/** Stand in the text of a document for the name of the website and the id of its picture. */
const NAME = 'the-name-of-the-website';
const PICTURE = newId();

const { sites, files } = JSON.parse(process.argv[2] ?? '{}') as { sites: number; files: string };
const { platformUrl, tenantUrls } = loadDbEnv('migrator');
const platform = postgres(platformUrl, { max: 1, onnotice: () => {}, types: JSON_TYPES });
/** The connections of each tenant database, by its id. */
const tenants = new Map(
  DATABASES.map((id) => {
    const url = tenantUrls[id];
    if (url === undefined) throw new Error(`no address of the database ${id}`);
    const max = id === 'main' ? AT_ONCE : 1;
    return [id, postgres(url, { max, onnotice: () => {}, types: JSON_TYPES })];
  }),
);

const waits = (part: string): boolean =>
  (PARTS.find(({ key }) => key === part)?.data.length ?? 0) > 0;

/** `page` as the page number `n` of a website; a copy gets ids of its own. */
function pageAt(page: SitePage, n: number, copy: boolean): SitePage {
  const key = copy ? `page-${n}` : page.key;
  const sections = page.sections.map((one) => ({ ...one, id: copy ? `${one.id}-${n}` : one.id }));
  return { ...page, key, path: pathOf(n), sections };
}

/** An example as a website of `PAGES` pages, its text with the two stand-ins. */
function templateOf(example: SiteDoc, withData: boolean): string {
  const kept = example.pages.map((page) => ({
    ...page,
    sections: page.sections.filter(({ part }) => withData || !waits(part)),
  }));
  // Other pages lead to one that had nothing else, so it stays, with the text of a full one.
  const full = kept.filter(({ sections }) => sections.length > 2);
  const pages = Array.from({ length: PAGES }, (_, n) => {
    const own = kept[n];
    if (own && own.sections.length > 0) return pageAt(own, n, false);
    const source = full[n % full.length] as SitePage;
    const copied = pageAt(source, n, true);
    return own ? { ...copied, key: own.key } : copied;
  });
  const pictures = EXAMPLE_SITES.flatMap(({ imageIds }) => imageIds);
  const text = pictures.reduce(
    (all, id) => all.replaceAll(JSON.stringify(id), JSON.stringify(PICTURE)),
    canonicalSite({ ...example, name: NAME, pages }),
  );
  const checked = checkSite(JSON.parse(text), {
    features: PARTS.flatMap(({ feature }) => feature ?? []),
    entitlements: [],
    imageIds: new Set([PICTURE]),
  });
  if (!checked.ok) throw new Error(`no website: ${JSON.stringify(checked.problems.slice(0, 5))}`);
  return canonicalSite(checked.doc);
}

const plain = EXAMPLE_SITES.map(({ doc }) => templateOf(doc, false));
const craftsman = EXAMPLE_SITES.find(({ key }) => key === 'craftsman');
if (!craftsman) throw new Error('no example named craftsman');
const waiting = templateOf(craftsman.doc, true);

/** The text of a version and its hash. The text is the canonical one, so the hash is of it. */
function version(template: string, name: string, picture: string): { doc: string; sha256: string } {
  const doc = template.replaceAll(NAME, name).replaceAll(PICTURE, picture);
  return { doc, sha256: createHash('sha256').update(doc, 'utf8').digest('hex') };
}
for (const template of [...plain, waiting]) {
  const { doc } = version(template, nameOf(1), newId());
  if (canonicalSite(JSON.parse(doc)) !== doc) throw new Error('the text is not the canonical one');
}

const store = createLocalObjectStore(files);
const photos = SITE_IMAGE_WIDTHS.map((width) => {
  const bytes = new Uint8Array(bytesOf(width));
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * i + width) % 251;
  return { width, bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
});

interface Company {
  id: string;
  subdomain: string;
  database: string;
  sites: { id: string; n: number }[];
}

async function makePlatform(companies: Company[]): Promise<void> {
  await platform.begin(async (tx) => {
    await tx.unsafe('insert into platform.plans (key, name) values ($1, $1)', [PLAN]);
    await tx.unsafe(
      `insert into platform.plan_features (plan_key, feature_key)
       select $1, unnest($2::text[])`,
      [PLAN, FEATURES],
    );
    await tx.unsafe(
      `insert into platform.databases (id, region)
       select unnest($1::text[]), (select region from platform.databases where id = 'main')`,
      [DATABASES.filter((id) => id !== 'main')],
    );
    const ids = companies.map(({ id }) => id);
    await tx.unsafe(
      `insert into platform.tenants (id, name, subdomain, region, database_id, plan_key)
       select t.id, 'Load ' || t.subdomain, t.subdomain, d.region, t.database, $4
         from unnest($1::uuid[], $2::text[], $3::text[]) t (id, subdomain, database)
         join platform.databases d on d.id = t.database`,
      [
        ids,
        companies.map(({ subdomain }) => subdomain),
        companies.map(({ database }) => database),
        PLAN,
      ],
    );
    await tx.unsafe(
      `insert into platform.tenant_domains (hostname, tenant_id, kind, status, verified_at)
       select subdomain || '.localhost', id, 'subdomain', 'active', now()
         from platform.tenants where id = any($1::uuid[])`,
      [ids],
    );
    await tx.unsafe(
      'insert into platform.tenant_billing (tenant_id) select unnest($1::uuid[]) on conflict do nothing',
      [ids],
    );
    const all = companies.flatMap((one) =>
      one.sites.map(({ id, n }) => ({ id: one.id, site: id, n })),
    );
    await tx.unsafe(
      `insert into platform.site_domains (hostname, tenant_id, site_id, kind, status, verified_at)
       select t.hostname, t.tenant, t.site, 'subdomain', 'active', now()
         from unnest($1::text[], $2::uuid[], $3::uuid[]) t (hostname, tenant, site)`,
      [all.map(({ n }) => hostOf(n)), all.map(({ id }) => id), all.map(({ site }) => site)],
    );
    // A trigger may move a company to another database: the trial would then measure nothing.
    const [moved] = await tx.unsafe(
      `select count(*)::int as count from platform.tenants p
         join unnest($1::uuid[], $2::text[]) t (id, database) on t.id = p.id
        where p.database_id <> t.database`,
      [ids, companies.map(({ database }) => database)],
    );
    if (moved?.count !== 0) throw new Error(`${moved?.count} companies are on another database`);
  });
}

/** The rows of one company in its own database, all in one transaction. */
async function makeCompany(company: Company): Promise<{ [host: string]: string }> {
  const { id, database, sites: own } = company;
  const db = tenants.get(database);
  if (!db) throw new Error(`no database ${database}`);
  const user = newId();
  const rows = own.map(({ id: site, n }) => {
    const template = n === contactSite(sites) ? waiting : (plain[n % plain.length] as string);
    const picture = newId();
    const before = version(template, `Before ${n}`, picture);
    const live = version(template, nameOf(n), picture);
    const sizes = photos.map(({ width, bytes, sha256 }) => ({
      width,
      fileId: newId(),
      bytes: bytes.length,
      sha256,
    }));
    const shows = template.includes(PICTURE);
    const ids = [newId(), newId(), newId(), newId()] as const;
    return { site, n, picture, shows, sizes, before, live, ids };
  });
  // Only the pictures of websites that are asked for again and again have files.
  const pictures: { [host: string]: string } = {};
  const asked = rows.filter(({ shows, n }) => shows && n < knownSites(sites));
  for (const { n, picture, sizes } of asked) {
    for (const [i, { bytes }] of photos.entries()) {
      const { fileId } = sizes[i] as (typeof sizes)[number];
      await store.write({ tenantId: id, fileId, contentType: 'image/webp', bytes });
    }
    pictures[hostOf(n)] = `/_s/i/${picture}/960.webp`;
  }
  const versions = rows.flatMap(({ site, before, live, ids }) => [
    { site, number: 1, id: ids[0], yes: ids[1], ...before },
    { site, number: 2, id: ids[2], yes: ids[3], ...live },
  ]);
  await db.begin(async (tx) => {
    await tx.unsafe("select set_config('app.tenant_id', $1, true)", [id]);
    await tx.unsafe(
      `insert into tenant.sites (tenant_id, id, name, status, live_approval_id, previous_approval_id)
       select $1::uuid, t.id, t.name, 'live', t.live, t.previous
         from unnest($2::uuid[], $3::text[], $4::uuid[], $5::uuid[]) t (id, name, live, previous)`,
      [
        id,
        rows.map(({ site }) => site),
        rows.map(({ n }) => nameOf(n)),
        rows.map(({ ids }) => ids[3]),
        rows.map(({ ids }) => ids[1]),
      ],
    );
    for (const { site, number, id: versionId, yes, doc, sha256 } of versions) {
      await tx.unsafe(
        `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
         values ($1::uuid, $2::uuid, $3::uuid, $4, 'person', $5::jsonb, $6)`,
        [id, versionId, site, number, doc, sha256],
      );
      await tx.unsafe(
        `insert into tenant.site_approvals
           (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id, at)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 'yes', 'go_live', $6::uuid,
                 now() - (3 - $7::int) * '1 day'::interval)`,
        [id, yes, site, versionId, sha256, user, number],
      );
    }
    for (const { site, picture, sizes } of rows.filter(({ shows }) => shows)) {
      const widest = sizes.at(-1) as (typeof sizes)[number];
      await tx.unsafe(
        `insert into tenant.site_images
           (tenant_id, id, site_id, sha256, width, height, sizes, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::jsonb, 'upload')`,
        [
          id,
          picture,
          site,
          widest.sha256,
          widest.width,
          Math.round((widest.width * 2) / 3),
          JSON.stringify(sizes),
        ],
      );
    }
  });
  return pictures;
}

try {
  const companies = new Map<number, Company>();
  const add = (n: number, database: string): void => {
    const tenant = tenantOf(n);
    const company = companies.get(tenant) ?? {
      id: newId(),
      subdomain: subdomainOf(tenant),
      database,
      sites: [],
    };
    company.sites.push({ id: newId(), n });
    companies.set(tenant, company);
  };
  for (let n = 0; n < sites; n += 1) add(n, 'main');
  add(contactSite(sites), 'main');
  for (const { n, database } of databaseSites(sites)) add(n, database);
  if (companies.size !== sites / EACH + 1 + databaseSites(sites).length / EACH) {
    throw new Error('two databases share a company');
  }

  const left = [...companies.values()];
  await makePlatform(left);
  const pictures = {};
  const maker = async (): Promise<void> => {
    for (let one = left.pop(); one !== undefined; one = left.pop()) {
      Object.assign(pictures, await makeCompany(one));
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, maker));

  // As a database that has been running for a while: the planner knows the tables, and nobody writes
  // or cleans up behind the readings.
  for (const db of tenants.values()) await db.unsafe('vacuum analyze');
  const [counted] = await platform.unsafe(
    `select (select count(*)::int from platform.tenants) as tenants,
            (select count(*)::int from platform.site_domains) as sites,
            pg_size_pretty(pg_database_size(current_database())) as size`,
  );
  console.log(JSON.stringify({ ...counted, pages: (counted?.sites as number) * PAGES, pictures }));
} finally {
  await platform.end({ timeout: 5 });
  for (const db of tenants.values()) await db.end({ timeout: 5 });
}
