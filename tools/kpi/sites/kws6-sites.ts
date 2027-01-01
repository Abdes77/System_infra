// The hand of KWS6 (./kws6.mjs): it makes the websites and switches them off. `node --import tsx
// tools/kpi/sites/kws6-sites.ts`, its environment pointed at the measurement's own database, straight
// and not through the relay. Each line it reads is `{ make: { ways, sites } }`, answered with
// `KWS6_MADE <json>`, or `{ off: true }`, answered with `KWS6_OFF <json>`: when each site was
// switched off, taken before the change, for that is when somebody pressed the button.
import { createInterface } from 'node:readline';
import type { Actor, TestTenant } from '../../../packages/db/src/contract.ts';
import { newId } from '../../../packages/db/src/id.ts';
import { getTenantDb } from '../../../packages/db/src/index.ts';
import { createTestTenant } from '../../../packages/db/src/testing.ts';
import { pauseSite, stopSite } from '../../../packages/server/src/sites/index.ts';
import { loadFixtures } from './server-fixtures.mjs';

const {
  addPicture,
  chooseUnpaid,
  emptySite,
  nameSite,
  platformSql,
  putVersion,
  setFeatures,
  setOverdue,
  withPicture,
} = await loadFixtures();

/** The sites of one tenant. */
const EACH = 5;
/** A page with a picture and without a part that waits for data: one that is kept. */
const PATH = '/om-oss';
const WIDTHS = [480, 960, 1440, 1920] as const;

type Way = 'feature' | 'pause' | 'stop' | 'shut' | 'keep' | 'all';
interface Site {
  site: string;
  way: Way;
  host: string;
  path: string;
  picture: string;
}
interface Group {
  t: TestTenant;
  way: Way;
  sites: Site[];
}

let groups: Group[] = [];
let made = 0;

async function makeGroup(way: Way, count: number): Promise<Group> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true });
  if (way === 'shut') await chooseUnpaid(t.tenantId, 'until_shut');
  if (way === 'keep') await chooseUnpaid(t.tenantId, 'keep');
  const sites: Site[] = [];
  for (let i = 0; i < count; i++) {
    const n = made++;
    const site = await emptySite(t);
    const id = await addPicture(t, site, `picture ${n}`, WIDTHS);
    const doc = { ...withPicture(id), name: `Kws6 ${n}` };
    await putVersion(t, site, doc);
    const host = await nameSite(t.tenantId, site, `k${n}.${process.env.SITES_DOMAIN}`);
    sites.push({ site, way, host, path: PATH, picture: `/_s/i/${id}/${WIDTHS[n % 4]}.webp` });
  }
  return { t, way, sites };
}

async function make({ ways, sites }: { ways: Way[]; sites: number }): Promise<Site[]> {
  groups = [];
  for (const [i, way] of ways.entries()) {
    // The ways share the sites, also when they do not divide them evenly.
    const upTo = (n: number): number => Math.floor((sites * n) / ways.length);
    for (let left = upTo(i + 1) - upTo(i); left > 0; left -= EACH) {
      groups.push(await makeGroup(way, Math.min(EACH, left)));
    }
  }
  return groups.flatMap((group) => group.sites);
}

const someone = (who: Partial<Actor>): Actor => ({
  userId: null,
  staffId: null,
  requestId: `kws6-${newId()}`,
  ...who,
});

/** Switches the sites of a group off; the time of each, by its id. */
async function switchOff({ t, way, sites }: Group): Promise<[string, number][]> {
  const times: [string, number][] = [];
  const all = async (change: Promise<unknown>, at: number): Promise<void> => {
    await change;
    for (const { site } of sites) times.push([site, at]);
  };
  if (way === 'feature') await all(setFeatures(t.tenantId, { 'sites.core': false }), Date.now());
  if (way === 'shut' || way === 'keep') await all(setOverdue(t.tenantId, 31), Date.now());
  if (way === 'pause' || way === 'stop') {
    for (const { site: siteId } of sites) {
      times.push([siteId, Date.now()]);
      if (way === 'pause') {
        await pauseSite(getTenantDb(t.tenantId), someone({ userId: newId() }), { siteId });
      } else {
        const db = getTenantDb(t.tenantId, 'admin');
        await stopSite(db, someone({ staffId: newId() }), { siteId, code: 'fake_bank' });
      }
    }
  }
  return times;
}

async function off(): Promise<Record<string, number>> {
  if (groups.some(({ way }) => way === 'all')) {
    const at = Date.now();
    await platformSql('update platform.site_switch set "on" = false, changed_at = now()');
    return Object.fromEntries(groups.flatMap(({ sites }) => sites.map(({ site }) => [site, at])));
  }
  return Object.fromEntries((await Promise.all(groups.map(switchOff))).flat());
}

for await (const line of createInterface({ input: process.stdin })) {
  const asked = JSON.parse(line) as { make?: { ways: Way[]; sites: number }; off?: true };
  if (asked.make) console.log(`KWS6_MADE ${JSON.stringify(await make(asked.make))}`);
  if (asked.off) console.log(`KWS6_OFF ${JSON.stringify(await off())}`);
}
process.exit(0);
