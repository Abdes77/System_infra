// Which pictures anybody may see (TWS1S08c, packages/server/src/sites/shown-pictures.ts; finding
// TWS1-F1, autobuild/SPEC.md Q45.107, Q45.110): those that the live version names, the one before
// it, or another with a yes that holds and no open flag, twenty versions at most. Then what is kept
// of it and for how long, on a clock only the test moves, and how often the database is asked: every
// reading is counted, with the documents it opened, and none is replaced. Only the 250 ms between two
// readings are real ones. Tenants of this file only; the pictures are ids no row has, unless said.
import { createHash } from 'node:crypto';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { canonicalSite, type SiteDoc } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ObjectStore } from '../../src/adapters/object-store.ts';
import { pictureAddress } from '../../src/sites/addresses.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import {
  approveVersion,
  flagVersion,
  goBack,
  type LiveSite,
  passEveryLook,
  type SiteYesPurpose,
  setRiskCheck,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { mayBeShown } from '../../src/sites/pages.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import {
  SHOWN_PICTURES_BYTES,
  SHOWN_PICTURES_GAP_MS,
  SHOWN_PICTURES_TTL_MS,
  SHOWN_VERSIONS,
  shownPictures,
} from '../../src/sites/shown-pictures.ts';
import { useLocalStore } from '../files/support.ts';
import { inChange } from './seams-support.ts';
import {
  addPicture,
  ask,
  freeName,
  madeAssets,
  putVersion,
  SITES,
  stillClock,
  withPicture,
} from './serve-support.ts';
import { clear, emptySite, person, rowsOf } from './store-support.ts';
import { nameSite, removeSiteNames, setFeatures, tenantSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

/** One reading: when it began, for how many versions it knew the pictures, whose it asked for. */
interface Seen {
  at: number;
  known: number;
  opened: number;
}
const db = vi.hoisted(() => ({
  readings: [] as { at: number; known: number; opened: number }[],
  /** Questions for the row of a picture. */
  rows: 0,
  before: null as (() => Promise<void>) | null,
  after: null as (() => Promise<void>) | null,
}));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  type Tx = Parameters<Parameters<ReturnType<typeof original.getTenantDb>['read']>[0]>[0];
  const watched = (tx: Tx): Tx =>
    new Proxy(tx, {
      get(target, name) {
        const value = Reflect.get(target, name);
        if (name !== 'query') return typeof value === 'function' ? value.bind(target) : value;
        return async (text: string, params: readonly unknown[] = []) => {
          if (text.includes('from tenant.site_images')) db.rows += 1;
          if (!text.includes('jsonb_path_query')) return target.query(text, params);
          const seen = { at: performance.now(), known: (params[2] as string[]).length, opened: 0 };
          db.readings.push(seen);
          await db.before?.();
          const rows = await target.query<{ id: string; pictures: string[] | null }>(text, params);
          seen.opened = rows.filter(({ pictures }) => pictures !== null).length;
          await db.after?.();
          return rows;
        };
      },
    });
  return {
    ...original,
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      // Each call gives a handle of its own, and only that very one may write.
      const handle = original.getTenantDb(...args);
      const read = handle.read.bind(handle);
      return Object.assign(handle, {
        read: <R>(fn: (tx: Tx) => Promise<R>): Promise<R> => read((tx) => fn(watched(tx))),
      });
    },
  };
});
/** What happens while the store is asked for a file. */
const store = vi.hoisted(() => ({ during: null as (() => Promise<void>) | null }));
vi.mock('../../src/adapters/object-store.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/adapters/object-store.ts')>();
  return {
    ...original,
    objectStore: (): ObjectStore | null => {
      const real = original.objectStore();
      return (
        real && {
          ...real,
          read: async (ref) => {
            await store.during?.();
            return real.read(ref);
          },
        }
      );
    },
  };
});
/** The readings since the last question. */
const readings = (): Seen[] => db.readings.splice(0);

let t: TestTenant;
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  useLocalStore();
  passEveryLook();
  t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true });
});
afterAll(async () => {
  setRiskCheck(null);
  await removeSiteNames();
  if (t) await purgeTenant(t.tenantId);
});
beforeEach(() => {
  db.before = null;
  db.after = null;
  db.rows = 0;
  store.during = null;
  readings();
});

interface Version {
  versionId: string;
  picture: string;
  doc: SiteDoc;
}
/** A site with what its people do; every version names a picture of its own. */
async function newSite() {
  const siteId = await emptySite(t);
  const tenantDb = getTenantDb(t.tenantId);
  let number = 0;
  const rev = async () => {
    const [row] = await rowsOf<{ rev: string }>(
      t,
      'select rev from tenant.sites where tenant_id = $1::uuid and id = $2::uuid',
      [t.tenantId, siteId],
    );
    return Number(row?.rev);
  };
  return {
    site: { tenantId: t.tenantId, siteId } as LiveSite,
    async version(doc?: SiteDoc): Promise<Version> {
      const picture = newId();
      number += 1;
      const made = doc ?? withPicture(picture);
      return { ...(await putVersion(t, siteId, made, { number, yes: false })), picture, doc: made };
    },
    async yes({ versionId, doc }: Version, purpose: SiteYesPurpose = 'test') {
      const sha256 = createHash('sha256').update(canonicalSite(doc), 'utf8').digest('hex');
      await approveVersion(tenantDb, person(), {
        siteId,
        versionId,
        sha256,
        purpose,
        expectedRev: await rev(),
      });
    },
    back: async () => goBack(tenantDb, person(), { siteId, expectedRev: await rev() }),
    withdraw: ({ versionId }: Version) =>
      withdrawApproval(tenantDb, person(), { siteId, versionId }),
    flag: ({ versionId }: Version) =>
      inChange(t, (tx) => flagVersion(tx, versionId, ['fake_bank'])),
    clear: ({ versionId }: Version) => clear(t, siteId, versionId),
  };
}
type Site = Awaited<ReturnType<typeof newSite>>;

/** What somebody who never asked before is told of the pictures of these versions. */
const toldOf = ({ site }: Site, ...versions: Version[]): Promise<boolean[]> => {
  const mayShow = shownPictures();
  return Promise.all(versions.map(({ picture }) => mayShow(site, picture)));
};

/** Holds what comes by until `go`; `came` resolves when the first is there. */
function barrier() {
  let go = (): void => {};
  let came = (): void => {};
  const open = new Promise<void>((resolve) => {
    go = resolve;
  });
  const there = new Promise<void>((resolve) => {
    came = resolve;
  });
  return {
    wait: () => {
      came();
      return open;
    },
    came: there,
    go: () => go(),
  };
}

describe('the pictures of a version', () => {
  it('that is live are shown, with an open flag too: it stays online until staff stop it', async () => {
    const s = await newSite();
    const live = await s.version();
    await s.yes(live, 'go_live');
    expect(await toldOf(s, live)).toEqual([true]);
    await s.flag(live);
    expect(await toldOf(s, live)).toEqual([true]);
  });

  it('with a yes for a test are shown; without a yes, withdrawn or flagged not; cleared again', async () => {
    const s = await newSite();
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    expect(await toldOf(s, live, test)).toEqual([true, false]);
    await s.yes(test);
    expect(await toldOf(s, live, test)).toEqual([true, true]);
    await s.withdraw(test);
    expect(await toldOf(s, live, test)).toEqual([true, false]);
    await s.yes(test);
    expect(await toldOf(s, live, test)).toEqual([true, true]);
    await s.flag(test);
    expect(await toldOf(s, live, test)).toEqual([true, false]);
    await s.clear(test);
    expect(await toldOf(s, live, test)).toEqual([true, true]);
  });

  it('before the live one are shown, after a new yes and after "back"; flagged they are gone', async () => {
    const s = await newSite();
    const [first, second] = [await s.version(), await s.version()];
    await s.yes(first, 'go_live');
    await s.yes(second, 'go_live');
    expect(await toldOf(s, first, second)).toEqual([true, true]);
    await s.back();
    expect(await toldOf(s, first, second)).toEqual([true, true]);
    await s.flag(second);
    expect(await toldOf(s, first, second)).toEqual([true, false]);
  });

  it('beyond the twenty are not: the live one, the one before, then the newest yes', async () => {
    const s = await newSite();
    const all: Version[] = [];
    for (let n = 0; n <= SHOWN_VERSIONS; n += 1) all.push(await s.version());
    const [live, previous, ...others] = all as [Version, Version, ...Version[]];
    await s.yes(previous, 'go_live');
    await s.yes(live, 'go_live');
    // The order of the yes, not of the versions: the last of them got the first.
    for (const version of others.toReversed()) await s.yes(version);
    const oldest = others.at(-1) as Version;
    expect(others).toHaveLength(SHOWN_VERSIONS - 1);
    expect(await toldOf(s, ...all)).toEqual(all.map((version) => version !== oldest));
    // A yes that stands is not written again (TWS1S09), so it stays the oldest.
    await s.yes(oldest);
    expect(await toldOf(s, ...all)).toEqual(all.map((version) => version !== oldest));
    // Taken back and given once more it is a new one, and the twentieth becomes the one too many.
    await s.withdraw(oldest);
    await s.yes(oldest);
    expect(await toldOf(s, ...all)).toEqual(all.map((version) => version !== others.at(-2)));
  });

  it('are the ids that stand in it as a whole, wherever; no other site has them', async () => {
    const [s, sister] = [await newSite(), await newSite()];
    const [deep, key, within, upper] = [newId(), newId(), newId(), newId()];
    const live = await s.version({
      ...withPicture(newId()),
      made: [[{ a: [deep] }], { [key]: 1 }, `see ${within}`, `${upper}\n`, upper.toUpperCase()],
    } as unknown as SiteDoc);
    await s.yes(live, 'go_live');
    const mayShow = shownPictures();
    for (const [id, shown] of [
      [deep, true],
      [key, false],
      [within, false],
      [upper, false],
      [upper.toUpperCase(), false],
      ['', false],
      ["' or true --", false],
    ] as const) {
      expect(await mayShow(s.site, id), id).toBe(shown);
      expect(await mayShow(sister.site, id), id).toBe(false);
    }
  });
});

describe('a yes, and its end', () => {
  it('given right after a reading began counts for whoever asks after it', async () => {
    const s = await newSite();
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    const mayShow = shownPictures({ now: stillClock().now });
    const held = barrier();
    db.after = held.wait;
    const early = mayShow(s.site, test.picture);
    await held.came;
    db.after = null;
    await s.yes(test);
    const late = [mayShow(s.site, test.picture), mayShow(s.site, live.picture)];
    held.go();
    expect(await early).toBe(false);
    expect(await Promise.all(late)).toEqual([true, true]);
    expect(readings()).toHaveLength(2);
    // Kept, and still right.
    expect(await mayShow(s.site, test.picture)).toBe(true);
    expect(readings()).toEqual([]);
  });

  it.each(['withdraw', 'flag'] as const)('%s: gone 20 s after the reading began', async (end) => {
    const s = await newSite();
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    await s.yes(test);
    const { clock, now } = stillClock();
    const mayShow = shownPictures({ now });
    // The reading itself takes 5 s: they count.
    db.after = async () => {
      clock.now += 5_000;
    };
    expect(await mayShow(s.site, test.picture)).toBe(true);
    db.after = null;
    await s[end](test);
    clock.now += SHOWN_PICTURES_TTL_MS - 5_001;
    expect(await mayShow(s.site, test.picture)).toBe(true);
    expect(readings()).toHaveLength(1);
    clock.now += 1;
    expect(await mayShow(s.site, test.picture)).toBe(false);
    expect(await mayShow(s.site, live.picture)).toBe(true);
    expect(readings()).toHaveLength(1);
  });

  it('that comes while the store takes 30 s: the file is not answered', async () => {
    const s = await newSite();
    const { siteId } = s.site;
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    await s.yes(test);
    await addPicture(t, siteId, 'live', [480], live.picture);
    await addPicture(t, siteId, 'test', [480], test.picture);
    const host = await nameSite(t.tenantId, siteId, freeName());
    const { clock, now } = stillClock();
    const app = createSiteApp({ routes: siteRoutes({ assets: () => madeAssets(), now }), now });
    const get = async ({ picture }: Version) => {
      const answer = await ask(app, `https://${host}${pictureAddress(picture, 480)}`);
      return [answer.status, await answer.text()];
    };
    expect(await get(test)).toEqual([200, 'test 480']);
    let slow = 0;
    store.during = async () => {
      slow += 1;
      if (slow === 1) await s.withdraw(test);
      clock.now += 30_000;
    };
    expect(await get(test)).toEqual([404, '404']);
    expect(slow).toBe(1);
    // As slow, but nothing ended meanwhile.
    expect(await get(live)).toEqual([200, 'live 480']);
  });
});

describe('how often the database is asked', () => {
  it('for 200 pictures of a page at once: one reading, also for those who come while it runs', async () => {
    const s = await newSite();
    const pictures = Array.from({ length: 200 }, () => newId());
    const live = await s.version({ ...withPicture(newId()), pictures } as unknown as SiteDoc);
    await s.yes(live, 'go_live');
    const mayShow = shownPictures({ now: stillClock().now });
    const held = barrier();
    db.before = held.wait;
    const first = pictures.slice(0, 100).map((id) => mayShow(s.site, id));
    await held.came;
    const second = pictures.slice(100).map((id) => mayShow(s.site, id));
    held.go();
    expect(await Promise.all([...first, ...second])).toEqual(pictures.map(() => true));
    expect(readings()).toHaveLength(1);
  });

  it('for 1,000 made-up ids at once: two readings at most, and no question for a row', async () => {
    const s = await newSite();
    const live = await s.version();
    await s.yes(live, 'go_live');
    const { now } = stillClock();
    const mayShow = shownPictures({ now });
    const all = await Promise.all(Array.from({ length: 1_000 }, () => mayShow(s.site, newId())));
    expect(new Set(all)).toEqual(new Set([false]));
    expect(readings()).toHaveLength(1);
    // Half of them come while the first reading runs.
    const held = barrier();
    db.after = held.wait;
    const early = Array.from({ length: 500 }, () => mayShow(s.site, newId()));
    await held.came;
    const late = Array.from({ length: 500 }, () => mayShow(s.site, newId()));
    held.go();
    expect(new Set(await Promise.all([...early, ...late]))).toEqual(new Set([false]));
    expect(readings()).toHaveLength(2);
    db.after = null;
    // Through the app, which may need longer than the pause to take a thousand requests in.
    const host = await nameSite(t.tenantId, s.site.siteId, freeName());
    const app = createSiteApp({ routes: siteRoutes({ assets: () => madeAssets(), now }), now });
    const began = performance.now();
    const answers = await Promise.all(
      Array.from({ length: 1_000 }, () =>
        ask(app, `https://${host}${pictureAddress(newId(), 480)}`),
      ),
    );
    const pauses = Math.ceil((performance.now() - began) / SHOWN_PICTURES_GAP_MS);
    expect(new Set(answers.map(({ status }) => status))).toEqual(new Set([404]));
    const seen = readings();
    expect(seen.length).toBeLessThanOrEqual(1 + pauses);
    expect(db.rows).toBe(0);
  });

  it('for made-up ids one after another: once each 250 ms, never two at a time', async () => {
    const s = await newSite();
    const live = await s.version();
    await s.yes(live, 'go_live');
    const mayShow = shownPictures({ now: stillClock().now });
    let running = 0;
    let most = 0;
    db.before = async () => {
      running += 1;
      most = Math.max(most, running);
      // One that takes longer than the pause itself.
      if (db.readings.length === 3) await new Promise((resolve) => setTimeout(resolve, 400));
    };
    db.after = async () => {
      running -= 1;
    };
    const ends = Date.now() + 2_000;
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        while (Date.now() < ends) expect(await mayShow(s.site, newId())).toBe(false);
      }),
    );
    const seen = readings();
    expect(most).toBe(1);
    expect(seen.length).toBeGreaterThan(2);
    const gaps = seen.slice(1).map(({ at }, n) => at - (seen[n] as Seen).at);
    // A reading is seen once it has its connection, a few ms after it began.
    for (const gap of gaps) expect(gap).toBeGreaterThan(SHOWN_PICTURES_GAP_MS - 50);
    const span = (seen.at(-1) as Seen).at - (seen[0] as Seen).at;
    expect(span).toBeGreaterThan((seen.length - 1) * SHOWN_PICTURES_GAP_MS - 50);
    // What is known meanwhile waits for nobody.
    expect(await mayShow(s.site, live.picture)).toBe(true);
    expect(readings()).toEqual([]);
  });

  it('a document is opened once: the next reading takes the new ones only', async () => {
    const s = await newSite();
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    const { clock, now } = stillClock();
    const mayShow = shownPictures({ now });
    expect(await mayShow(s.site, live.picture)).toBe(true);
    expect(readings()).toMatchObject([{ known: 0, opened: 1 }]);
    await s.yes(test);
    expect(await mayShow(s.site, test.picture)).toBe(true);
    expect(readings()).toMatchObject([{ known: 1, opened: 1 }]);
    clock.now += 10 * SHOWN_PICTURES_TTL_MS;
    expect(await mayShow(s.site, live.picture)).toBe(true);
    expect(await mayShow(s.site, test.picture)).toBe(true);
    expect(readings()).toMatchObject([{ known: 2, opened: 0 }]);
  });
});

describe('a version that was agreed to thousands of times', () => {
  it('costs no more than another: a yes is not compared with every later row', async () => {
    const s = await newSite();
    const [live, often] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    await s.yes(often);
    // As people would have left them: all before the yes above, so that one is still the newest.
    await tenantSql(t, 'migrator', [
      [
        `insert into tenant.site_approvals
           (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id, at)
         select v.tenant_id, gen_random_uuid(), v.site_id, v.id, v.sha256, 'yes', 'test',
                gen_random_uuid(), now() - interval '1 day' + n * interval '1 second'
           from tenant.site_versions v, generate_series(1, 12000) n
          where v.tenant_id = $1::uuid and v.id = $2::uuid`,
        [t.tenantId, often.versionId],
      ],
    ]);
    const inTime = async <T>(asked: () => Promise<T>): Promise<T> => {
      const started = performance.now();
      const answer = await asked();
      // What the database gives a statement of the site app; compared one by one it took 12 s.
      expect(performance.now() - started).toBeLessThan(2_000);
      return answer;
    };
    expect(await inTime(() => toldOf(s, live, often))).toEqual([true, true]);
    expect(await inTime(() => mayBeShown(s.site, often.versionId))).toBe(true);
    // One withdrawal ends every yes before it, and the next yes counts again.
    await s.withdraw(often);
    expect(await inTime(() => toldOf(s, live, often))).toEqual([true, false]);
    expect(await inTime(() => mayBeShown(s.site, often.versionId))).toBe(false);
    await s.yes(often);
    expect(await inTime(() => toldOf(s, live, often))).toEqual([true, true]);
    expect(await inTime(() => mayBeShown(s.site, often.versionId))).toBe(true);
  });
});

describe('a reading that fails', () => {
  it('rejects for all who wait, is never a "no", and the next one works', async () => {
    const s = await newSite();
    const [live, test] = [await s.version(), await s.version()];
    await s.yes(live, 'go_live');
    const { clock, now } = stillClock();
    const mayShow = shownPictures({ now });
    const fails = async () => {
      throw new Error('no answer');
    };
    db.before = fails;
    const all = await Promise.allSettled(
      [live, test, live].map(({ picture }) => mayShow(s.site, picture)),
    );
    expect(all.map((one) => one.status === 'rejected' && String(one.reason))).toEqual(
      all.map(() => 'Error: no answer'),
    );
    expect(readings()).toHaveLength(1);
    // Whoever came while a failing one ran gets the next, which works.
    const held = barrier();
    db.before = async () => {
      await held.wait();
      throw new Error('no answer');
    };
    const early = mayShow(s.site, live.picture).catch(String);
    await held.came;
    const late = mayShow(s.site, live.picture);
    db.before = null;
    held.go();
    expect(await early).toBe('Error: no answer');
    expect(await late).toBe(true);
    // One that fails takes nothing away from what is kept, and adds no time to it.
    db.before = fails;
    clock.now += SHOWN_PICTURES_TTL_MS - 1;
    await expect(mayShow(s.site, test.picture)).rejects.toThrow('no answer');
    expect(await mayShow(s.site, live.picture)).toBe(true);
    clock.now += 1;
    await expect(mayShow(s.site, live.picture)).rejects.toThrow('no answer');
    db.before = null;
    expect(await mayShow(s.site, live.picture)).toBe(true);
    expect(await mayShow(s.site, test.picture)).toBe(false);
  });
});

describe('the memory', () => {
  it('is full: what was not asked for the longest goes, and every answer stays right', async () => {
    const sites: { s: Site; live: Version }[] = [];
    for (let n = 0; n < 3; n += 1) {
      const s = await newSite();
      const live = await s.version();
      await s.yes(live, 'go_live');
      sites.push({ s, live });
    }
    const [a, b, c] = sites as [(typeof sites)[0], (typeof sites)[0], (typeof sites)[0]];
    // An entry is one id, its key (81 letters) and what every entry costs: 462 bytes.
    const mayShow = shownPictures({ now: stillClock().now, maxBytes: 1_000 });
    const asked = async ({ s, live }: (typeof sites)[0]) => {
      expect(await mayShow(s.site, live.picture)).toBe(true);
      return readings().map(({ opened }) => opened);
    };
    expect([await asked(a), await asked(b)]).toEqual([[1], [1]]);
    expect([await asked(a), await asked(c)]).toEqual([[], [1]]);
    expect([await asked(a), await asked(c)]).toEqual([[], []]);
    expect(await asked(b)).toEqual([1]);
    // Too small for one: whoever waits gets the reading itself.
    const none = shownPictures({ now: stillClock().now, maxBytes: 400 });
    expect(await Promise.all([a, b].map(({ s, live }) => none(s.site, live.picture)))).toEqual([
      true,
      true,
    ]);
    expect(await none(a.s.site, b.live.picture)).toBe(false);
  });

  it('a document of 400,000 bytes full of pictures: inside 2 s; twenty of them are kept', async () => {
    const s = await newSite();
    const full = (): { pictures: string[]; doc: SiteDoc } => {
      const pictures = Array.from({ length: 4_900 }, () => newId());
      const made = pictures.map((image) => ({ image, width: 1920, height: 1080 }));
      const doc = { ...withPicture(newId()), made } as unknown as SiteDoc;
      return { pictures, doc };
    };
    const first = full();
    const size = JSON.stringify(first.doc).length;
    expect(size).toBeGreaterThan(370_000);
    expect(size).toBeLessThanOrEqual(400_000);
    await s.yes(await s.version(first.doc), 'go_live');
    const mayShow = shownPictures({ now: stillClock().now });
    const started = performance.now();
    expect(await mayShow(s.site, first.pictures.at(-1) ?? '')).toBe(true);
    expect(performance.now() - started).toBeLessThan(2_000);
    const docs = [first];
    while (docs.length < SHOWN_VERSIONS) {
      const next = full();
      await s.yes(await s.version(next.doc));
      docs.push(next);
    }
    readings();
    for (const { pictures } of docs.toReversed()) {
      expect(await mayShow(s.site, pictures[0] ?? '')).toBe(true);
    }
    expect(readings()).toMatchObject([{ known: 1, opened: SHOWN_VERSIONS - 1 }]);
    expect(SHOWN_VERSIONS * 4_901 * 100).toBeLessThan(SHOWN_PICTURES_BYTES);
  });
});
