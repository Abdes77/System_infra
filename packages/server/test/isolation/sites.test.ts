// K1, the websites (track TWS1, docs/design/part-45.md; autobuild/SPEC.md Q45.106, Q45.114). A's
// hostname leads to A's site and to nothing of B: also with B's ids written wherever A can write
// them (a name for B's site, a site with the id of B's site, pointers and decisions that name B's
// rows), with both asked through one gate, whose kept answers must not mix, and with a preview name
// sent (`x-tenant`, `__tenant`), which counts for nothing here. What a visit led to (step S05) is
// written, withdrawn, erased and forgotten in its own tenant only. Every function of the store and
// every private link (step S07), called in A with B's ids, finds nothing and changes nothing of B.
// The site app (step S08a1), one process with one memory for all, never gives a byte of the other;
// nor do its files, tickets, maps and private links (step S08a2). What shows a picture to everybody
// is a yes of its own site and tenant (step S08c). What staff chose for a company that does not pay
// holds for that company alone (step S08d). A visitor of A's website is nobody at B's, and what staff
// marked for A's own domains frees nobody at B's (track TWS3, step TWS3S04). An answer given at A's
// website, its ticket, its cookie and its version count for nothing at B's (step TWS3S05).
// What A's visitor takes back is taken from A's rows alone, also where B has the same ids (TWS3S06).
// What becomes of somebody after A's website is written in A alone, whatever ids of B it names, and
// an outcome of A marks A's visit and A's day only (TWS3S10). A person A is asked to forget is forgotten
// in A alone, also where B has the same record, visitor and site (TWS3S11). The plans
// of the platform are on its owner's site alone (TWS15S03).
// Tenants of this file only.
import { FEATURE_KEYS } from '@erp/config';
import { getTenantDb, platformApi, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { type SiteDoc, siteCss, VISITOR_COOKIE } from '@erp/site';
import { EXAMPLE_SITES, STAFF_EXAMPLE } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listDomainsOn,
  removeDomainOn,
  requestDomainOn,
  verifyDomainOn,
} from '../../src/custom-domains.ts';
import type { SafePicture } from '../../src/images/safe.ts';
import { registerServerJobs } from '../../src/index.ts';
import { hostnameOf, previewAllowed, previewTenantOf } from '../../src/middleware/host.ts';
import { contentHash, pictureAddress, styleAddress } from '../../src/sites/addresses.ts';
import { takeBack } from '../../src/sites/consent/back.ts';
import { readVisitor, visitorUnderLock } from '../../src/sites/consent/visitors.ts';
import { doorKeys } from '../../src/sites/door/keys.ts';
import { readTicket } from '../../src/sites/door/ticket.ts';
import {
  addSiteImage,
  dropStoredPicture,
  putSitePicture,
  siteImage,
  siteImageIds,
} from '../../src/sites/images.ts';
import {
  approveVersion,
  asksHere,
  changeSiteOutcome,
  claimSiteSubdomain,
  createSite,
  createSiteApp,
  createSiteGate,
  eraseSitePerson,
  flagVersion,
  giveFeedback,
  goBack,
  type LiveSite,
  listSites,
  listVersions,
  makePreview,
  openPreview,
  PREVIEW_PATH,
  passEveryLook,
  pauseSite,
  readSite,
  recordSiteOutcome,
  recordSiteStep,
  registerSiteLoader,
  registerSites,
  releaseSiteSubdomain,
  renameSite,
  resolveSiteHost,
  resumeSite,
  SITE_RUNTIME_TTL_MS,
  type SiteGate,
  saveVersion,
  setRiskCheck,
  siteDomainRules,
  siteDomainsOn,
  siteHostResolver,
  standingOf,
  stopSite,
  visitorToken,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { SITES_FORGET_JOB } from '../../src/sites/jobs.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { fakeVisitors } from '../../src/sites/testing.ts';
import { SITES_VISIT_OUTCOME_JOB } from '../../src/sites/visits/jobs.ts';
import { visitRoutes } from '../../src/sites/visits/route.ts';
import { isActiveSiteAddress } from '../../src/tenant-payments/seams.ts';
import { bytesOf, useLocalStore } from '../files/support.ts';
import {
  Browser,
  consentsAt,
  newStand,
  tracesAt,
  visitorsAt,
} from '../sites/consent/answers-support.ts';
import { busyVisitor, placesOf } from '../sites/consent/back-support.ts';
import {
  addVisitor,
  chooseDirect,
  dropVisitor,
  newToken,
  removeDirectChoices,
  requestWith,
} from '../sites/consent/support.ts';
import { inChange, outcome, outcomeById, outcomesOf } from '../sites/seams-support.ts';
import {
  addPicture,
  ask,
  headersOf,
  linkTo,
  madeAssets,
  openDoorDeps,
  putVersion,
  stillClock,
  ticketFor,
  withPicture,
} from '../sites/serve-support.ts';
import { docOf, emptySite, person, rowsOf, save, staff } from '../sites/store-support.ts';
import {
  chooseUnpaid,
  decisionStatement,
  liveStatement,
  type MadeSite,
  makeSite,
  nameSite,
  platformSql,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  siteStatement,
  tenantSql,
  versionStatement,
} from '../sites/support.ts';
import { visitsIn } from '../sites/visits/fold-support.ts';
import { paymentOf, record, stepOf, stepsIn } from '../sites/visits/steps-support.ts';

const run = newId().replaceAll('-', '').slice(-10);
const free = (label: string): string => `${label}.sites${run}.example.test`;
const own = (label: string): string => `${label}.si${run}.example.test`;

interface Side extends MadeSite {
  t: TestTenant;
  free: string;
  own: string;
}
let a: Side;
let b: Side;

async function side(label: string): Promise<Side> {
  const t = await createTestTenant();
  await setFeatures(t.tenantId, { 'sites.core': true, 'sites.domains': true });
  const site = await makeSite(t);
  const names = { free: free(label), own: own(label) };
  await nameSite(t.tenantId, site.siteId, names.free);
  await nameSite(t.tenantId, site.siteId, names.own, 'custom');
  return { t, ...site, ...names };
}
beforeAll(async () => {
  [a, b] = await Promise.all([side('a'), side('b')]);
});
afterAll(async () => {
  await removeSiteNames();
  for (const s of [a, b]) if (s) await purgeTenant(s.t.tenantId);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const newGate = (): SiteGate => createSiteGate({ resolver: siteHostResolver() });
const idsOf = (site: LiveSite) => ({
  tenantId: site.tenantId,
  siteId: site.siteId,
  versionId: site.versionId,
  approvalId: site.approvalId,
});
const expected = (s: Side) => ({
  tenantId: s.t.tenantId,
  siteId: s.siteId,
  versionId: s.versionId,
  approvalId: s.approvalId,
});
async function liveIds(gate: SiteGate, host: string) {
  const got = await gate.live(host);
  return got.answer === 'open' ? idsOf(got.site) : got;
}
/** Nothing of B in an answer. */
const nothingOfB = (value: unknown): void => {
  const text = JSON.stringify(value, (_k, v) => (v instanceof Set ? [...v] : v));
  for (const id of [b.t.tenantId, b.siteId, b.versionId, b.approvalId, b.free, b.own]) {
    expect(text).not.toContain(id);
  }
};
/** The refusal of the triggers of the yes and of row security. */
const refused = (p: Promise<unknown>) => expect(p).rejects.toMatchObject({ code: '42501' });

describe("K1: a hostname leads to its own tenant's site only", () => {
  it('through one gate, both ways and again from what is kept', async () => {
    const gate = newGate();
    for (let round = 0; round < 2; round += 1) {
      for (const s of [a, b]) {
        for (const host of [s.free, s.own]) {
          expect(await liveIds(gate, host), host).toEqual(expected(s));
        }
      }
    }
    nothingOfB(await gate.open(a.free));
    nothingOfB(await resolveSiteHost(a.own));
    expect(await isActiveSiteAddress(a.t.tenantId, b.own)).toBe(false);
    expect(await isActiveSiteAddress(b.t.tenantId, b.own)).toBe(true);
  });

  it('a preview name sent with the request changes nothing', async () => {
    vi.stubEnv('APP_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', '');
    for (const [host, answer] of [
      [a.free, expected(a)],
      [a.own, expected(a)],
      [free('nobody'), { answer: 'unknown' }],
    ] as const) {
      const request = new Request(`https://${host}/?__tenant=${b.t.subdomain}`, {
        headers: { 'x-tenant': b.t.subdomain, host: b.free, 'x-forwarded-host': b.free },
      });
      // The member API would take it: it is allowed here and names B.
      expect(previewAllowed()).toBe(true);
      expect(previewTenantOf(request)).toBe(b.t.subdomain);
      expect(await liveIds(newGate(), hostnameOf(request)), host).toEqual(answer);
    }
    expect(await liveIds(newGate(), `${a.free}?__tenant=${b.t.subdomain}`)).toEqual({
      answer: 'unknown',
    });
  });

  it("a name A asks for B's site leads to no site; B's names A cannot have", async () => {
    const host = await nameSite(a.t.tenantId, b.siteId, own('stolen'), 'custom');
    const gate = newGate();
    // B's own answer is kept first, under the same site id.
    expect(await liveIds(gate, b.free)).toEqual(expected(b));
    expect(await gate.live(host)).toEqual({ answer: 'unknown' });
    expect(await gate.open(host)).toEqual({ answer: 'unknown' });
    for (const name of [b.free, b.own]) {
      await expect(
        platformApi().site_domain_request(a.t.tenantId, a.siteId, name, 'custom'),
      ).rejects.toMatchObject({ code: 'HOSTNAME_TAKEN' });
      await expect(platformApi().site_domain_deactivate(a.t.tenantId, name)).rejects.toMatchObject({
        code: 'DOMAIN_NOT_FOUND',
      });
    }

    // A site of A with the very id of B's site: each keeps its own.
    const twin = { versionId: newId(), approvalId: newId() };
    await tenantSql(a.t, 'client', [
      siteStatement(a.t.tenantId, b.siteId),
      versionStatement(a.t.tenantId, b.siteId, twin.versionId),
      decisionStatement(a.t.tenantId, b.siteId, twin.versionId, twin.approvalId),
      liveStatement(a.t.tenantId, b.siteId, twin.approvalId),
    ]);
    const shared = newGate();
    for (let round = 0; round < 2; round += 1) {
      expect(await liveIds(shared, b.free)).toEqual(expected(b));
      expect(await liveIds(shared, host)).toEqual({
        tenantId: a.t.tenantId,
        siteId: b.siteId,
        ...twin,
      });
    }
  });

  it("B's ids in A's rows are refused, and planted past the triggers they show nothing", async () => {
    const id = a.t.tenantId;
    // A's role: the pointer, a decision about B's version, a row of B.
    await refused(tenantSql(a.t, 'client', [liveStatement(id, a.siteId, b.approvalId)]));
    await refused(
      tenantSql(a.t, 'client', [decisionStatement(id, a.siteId, b.versionId, newId())]),
    );
    await refused(
      tenantSql(a.t, 'client', [
        decisionStatement(b.t.tenantId, b.siteId, b.versionId, newId(), 'feedback'),
      ]),
    );
    expect(await liveIds(newGate(), a.free)).toEqual(expected(a));

    await tenantSql(a.t, 'migrator', [liveStatement(id, a.siteId, b.approvalId)]);
    const got = await newGate().live(a.free);
    expect(got).toEqual({ answer: 'off', why: 'no_version' });
    nothingOfB(await newGate().open(a.free));
    // A yes and a version of A under B's ids: A's own rows, never B's.
    const version = versionStatement(id, a.siteId, b.versionId, 2);
    const yes = decisionStatement(id, a.siteId, b.versionId, b.approvalId);
    await tenantSql(a.t, 'migrator', [version, yes]);
    expect(await liveIds(newGate(), a.free)).toEqual({
      tenantId: id,
      siteId: a.siteId,
      versionId: b.versionId,
      approvalId: b.approvalId,
    });
    // A withdrawal in A of what is B's id takes nothing off B, and the other way round.
    await tenantSql(a.t, 'migrator', [
      decisionStatement(id, a.siteId, b.versionId, newId(), 'withdrawn'),
    ]);
    expect(await newGate().live(a.free)).toEqual({ answer: 'off', why: 'no_version' });
    expect(await liveIds(newGate(), b.free)).toEqual(expected(b));
    await tenantSql(a.t, 'migrator', [liveStatement(id, a.siteId, a.approvalId)]);
    expect(await liveIds(newGate(), a.free)).toEqual(expected(a));
  });
});

describe("K1: a website's names are changed by their own tenant only", () => {
  const actor = { userId: null, staffId: null, requestId: `k1-site-${run}` };
  const rowsOf = (s: Side) =>
    platformSql(
      `select hostname, site_id, kind, status, requested_at, checked_at, failing_since
         from platform.site_domains where tenant_id = $1::uuid order by hostname`,
      [s.t.tenantId],
    );
  afterAll(async () => {
    await platformSql('delete from platform.site_domains where tenant_id = any($1::uuid[])', [
      [a.t.tenantId, b.t.tenantId],
    ]);
  });

  /** Nothing of A in a list B reads. */
  const nothingOfA = (value: unknown): void => {
    const text = JSON.stringify(value);
    for (const id of [a.t.tenantId, a.siteId, a.free, a.own]) expect(text).not.toContain(id);
  };

  it("B cannot request, verify or remove A's website name, with its own site or A's id", async () => {
    const pending = await nameSite(a.t.tenantId, a.siteId, own('wait'), 'custom', 'pending');
    vi.stubEnv('HOSTING_MOCK_VERIFIED', pending);
    vi.stubEnv('SITES_DOMAIN', `free${run}.example.test`);
    const mine = await claimSiteSubdomain(a.t.tenantId, b.siteId, 'Alpha');
    const before = await rowsOf(a);
    for (const siteId of [b.siteId, a.siteId]) {
      const surface = siteDomainsOn(siteId);
      for (const name of [pending, a.own]) {
        await expect(requestDomainOn(surface, b.t.tenantId, actor, name)).rejects.toMatchObject({
          code: 'HOSTNAME_TAKEN',
        });
        expect(await verifyDomainOn(surface, b.t.tenantId, actor, name)).toBeNull();
        expect(await removeDomainOn(surface, b.t.tenantId, actor, name)).toBe(false);
      }
      nothingOfA(await listDomainsOn(surface, b.t.tenantId));
    }
    await releaseSiteSubdomain(b.t.tenantId, b.siteId);
    await releaseSiteSubdomain(b.t.tenantId, a.siteId);
    // Under A's site ids B claims for itself: another name, and A keeps its own.
    const theirs = await claimSiteSubdomain(b.t.tenantId, a.siteId, 'Alpha');
    expect(theirs).not.toBe(mine);
    await releaseSiteSubdomain(b.t.tenantId, a.siteId);
    expect(await rowsOf(a)).toEqual(before);
  });

  it("the job run for A leaves B's names alone", async () => {
    const dueA = await nameSite(a.t.tenantId, a.siteId, own('due-a'), 'custom', 'pending');
    const dueB = await nameSite(b.t.tenantId, b.siteId, own('due-b'), 'custom', 'pending');
    await platformSql(
      `update platform.site_domains set requested_at = now() - interval '8 days'
        where hostname = any($1::text[])`,
      [[dueA, dueB]],
    );
    vi.stubEnv('HOSTING_MOCK_VERIFIED', dueB);
    const before = await rowsOf(b);
    const asked: string[] = [];
    const [rules] = siteDomainRules({
      hosting: {
        check: async (hostname) => {
          asked.push(hostname);
          return { verified: false };
        },
        remove: async (hostname) => {
          asked.push(hostname);
        },
      },
    });
    expect(await rules?.(a.t.tenantId, new Date())).toEqual([]);
    expect((await rowsOf(a)).map((r) => r.hostname)).not.toContain(dueA);
    expect(await rowsOf(b)).toEqual(before);
    expect(asked).toContain(dueA);
    expect(asked.filter((h) => h === dueB || h === b.own)).toEqual([]);
  });
});

describe("K1: what a visit led to is its own tenant's", () => {
  const visitors = fakeVisitors();
  afterAll(async () => {
    visitors.restore();
    resetJobs();
    await closeJobsHarness();
  });

  /** Everything two rows of two tenants can share: the site's id, visitor, source, record, lead. */
  const same = {
    siteId: newId(),
    visitorId: newId(),
    sourceId: newId(),
    typeId: newId(),
    recordId: newId(),
    landingUrl: 'https://www.example.test/offer?utm_source=paper&gclid=Click987',
    consent: 'granted' as const,
  };
  beforeAll(async () => {
    await visitors.add(same.siteId, same.visitorId);
    for (const s of [a, b]) await makeSite(s.t, { siteId: same.siteId });
  });
  const recordFor = (s: Side, over = {}) =>
    inChange(s.t, (tx) =>
      recordSiteOutcome(tx, { ...outcome({ ...s, ...same }), ...same, ...over }),
    );

  it("the withdrawal, the erasure and the job for A leave B's rows alone, with the very same ids", async () => {
    const theirs = await recordFor(b);
    const booking = await recordFor(b, { via: 'booking', kind: 'booking', recordId: newId() });
    const lead = { typeId: same.typeId, recordId: same.recordId };
    await inChange(b.t, (tx) => changeSiteOutcome(tx, booking.id, { lead }));
    const before = await outcomesOf(b.t);
    expect(before).toHaveLength(2);

    // One source for both tenants: two rows, not a repeat that hands A the id of B's.
    const mine = await recordFor(a);
    expect(mine).toMatchObject({ repeated: false });
    expect(mine.id).not.toBe(theirs.id);
    expect(await outcomeById(a.t, mine.id)).toMatchObject({ consent: 'granted' });
    const { siteId, visitorId } = same;
    for (const all of [false, true]) {
      await visitors.takeBack(getTenantDb(a.t.tenantId), { siteId, visitorId, all });
      expect(await outcomesOf(b.t)).toEqual(before);
    }
    expect(await outcomeById(a.t, mine.id)).toMatchObject({ consent: 'denied', visitor_id: null });

    // The job first: the erasure takes the record's ids as well.
    registerServerJobs();
    await setFeatures(a.t.tenantId, { core: true });
    await inChange(a.t, (tx) =>
      writeEvent(tx, {
        topic: 'record.deleted',
        payload: { ...lead, id: same.recordId, version: 2 },
      }),
    );
    const ran = await runJobsUntilIdle({ tenantIds: [a.t.tenantId] });
    expect(ran.filter((r) => r.job === SITES_FORGET_JOB).map((r) => r.outcome)).toEqual(['done']);
    expect(await outcomeById(a.t, mine.id)).toMatchObject({
      record_id: null,
      lead_record_id: null,
    });
    expect(await outcomesOf(b.t)).toEqual(before);

    const again = await recordFor(a, { sourceId: newId() });
    await inChange(a.t, (tx) => eraseSitePerson(tx, same.typeId, same.recordId));
    expect(await outcomeById(a.t, again.id)).toMatchObject({ record_id: null, landing: null });
    expect(await outcomesOf(b.t)).toEqual(before);
  });

  it("A cannot change B's outcome, nor record one for B's site", async () => {
    const theirs = await recordFor(b, { sourceId: newId() });
    const before = await outcomesOf(b.t);
    await expect(
      inChange(a.t, (tx) => changeSiteOutcome(tx, theirs.id, { takenBack: true })),
    ).rejects.toMatchObject({ code: 'no_outcome' });
    const only = await makeSite(b.t);
    const count = (await outcomesOf(a.t)).length;
    await expect(
      recordFor(a, { siteId: only.siteId, sourceId: newId(), visitorId: null }),
    ).rejects.toMatchObject({ code: '23503' });
    expect(await outcomesOf(a.t)).toHaveLength(count);
    expect(await outcomesOf(b.t)).toEqual(before);
  });
});

describe("K1: a site's pictures are its own", () => {
  /** Stands in for what `safePicture` made: the store asks nothing of the bytes. */
  const picture: SafePicture = {
    sha256: 'c'.repeat(64),
    width: 480,
    height: 320,
    files: [{ width: 480, bytes: bytesOf('a picture of Example Plumbing') }],
  };
  const ref = (s: Side, siteId = s.siteId) => ({ tenantId: s.t.tenantId, siteId, host: s.free });
  const put = (s: Side, siteId = s.siteId) =>
    putSitePicture(getTenantDb(s.t.tenantId), siteId, picture);
  const add = async (s: Side, siteId = s.siteId) => {
    const stored = await put(s, siteId);
    const added = await inChange(s.t, (tx) =>
      addSiteImage(tx, siteId, stored, { source: 'upload', url: null }),
    );
    return { ...added, stored };
  };
  const idsAt = (s: Side, siteId: string) =>
    getTenantDb(s.t.tenantId).read((tx) => siteImageIds(tx, siteId));

  it("B's picture, and that of another site of A, is nothing at A's site", async () => {
    useLocalStore();
    const other = await makeSite(a.t);
    const theirs = await add(b);
    const elsewhere = await add(a, other.siteId);
    for (const id of [theirs.id, elsewhere.id]) {
      expect(await siteImage(ref(a), id, 480)).toBeNull();
    }
    expect((await siteImage(ref(b), theirs.id, 480))?.width).toBe(480);
    expect((await siteImage(ref(a, other.siteId), elsewhere.id, 480))?.width).toBe(480);
    // A's tenant with B's site and picture, and the other way round.
    expect(await siteImage(ref(a, b.siteId), theirs.id, 480)).toBeNull();
    expect(await siteImage(ref(b, a.siteId), theirs.id, 480)).toBeNull();
    expect(await idsAt(a, a.siteId)).toEqual(new Set());
    expect(await idsAt(a, b.siteId)).toEqual(new Set());
    expect(await idsAt(a, other.siteId)).toEqual(new Set([elsewhere.id]));

    // The same content at another site is a picture of its own, never the other's id.
    const mine = await add(a);
    expect(mine.repeated).toBe(false);
    expect([theirs.id, elsewhere.id]).not.toContain(mine.id);
  });

  it("A cannot add to B's site, take B's picture, or drop its files", async () => {
    useLocalStore();
    const only = await makeSite(b.t);
    const theirs = await add(b, only.siteId);
    await expect(add(a, only.siteId)).rejects.toMatchObject({ code: '23503' });
    const known = await put(b, only.siteId);
    expect(known.existing).toBe(theirs.id);
    await expect(
      inChange(a.t, (tx) => addSiteImage(tx, only.siteId, known, { source: 'upload', url: null })),
    ).rejects.toMatchObject({ code: 'gone' });
    await dropStoredPicture(a.t.tenantId, theirs.stored);
    expect((await siteImage(ref(b, only.siteId), theirs.id, 480))?.width).toBe(480);
  });
});

describe('K1: a site is changed by its own tenant only', () => {
  beforeAll(() => {
    passEveryLook();
  });
  afterAll(() => {
    setRiskCheck(null);
  });

  /** Everything B has of its websites, and what was written about it. */
  const everythingOf = async (s: Side) => {
    const read = (table: string) =>
      rowsOf(
        s.t,
        `select to_jsonb(x) as row from tenant.${table} x where tenant_id = $1::uuid order by 1`,
        [s.t.tenantId],
      );
    return {
      sites: await read('sites'),
      versions: await read('site_versions'),
      approvals: await read('site_approvals'),
      flags: await read('site_flags'),
      previews: await read('site_previews'),
      images: await read('site_images'),
      audit: [await read('audit_log'), await read('audit_log_v2')],
      outbox: [(await read('outbox')).length, (await read('outbox_v2')).length],
      names: await platformSql(
        'select hostname, site_id from platform.site_domains where tenant_id = $1::uuid order by 1',
        [s.t.tenantId],
      ),
    };
  };

  it("every function of the store, in A with B's ids, finds nothing", async () => {
    const siteId = await emptySite(b.t);
    const version = await save(b.t, siteId, 'of B');
    const next = await save(b.t, siteId, 'of B, second');
    const { versionId, sha256 } = version;
    const yes = { siteId, versionId, sha256, purpose: 'go_live', expectedRev: 1 } as const;
    await approveVersion(getTenantDb(b.t.tenantId), person(), yes);
    const second = { ...yes, versionId: next.versionId, sha256: next.sha256, expectedRev: 2 };
    await approveVersion(getTenantDb(b.t.tenantId), person(), second);
    const { token } = await makePreview(getTenantDb(b.t.tenantId), person(), {
      siteId,
      versionId,
    });

    const db = getTenantDb(a.t.tenantId);
    const mine = await emptySite(a.t);
    const own = await save(a.t, mine, 'of A');
    const doc = docOf('of A');
    const before = await everythingOf(b);
    const calls: [string, () => Promise<unknown>][] = [
      [
        'save',
        () => saveVersion(db, person(), { siteId, doc, origin: 'person', basedOn: null }, []),
      ],
      ['approve', () => approveVersion(db, person(), { ...yes, expectedRev: 3 })],
      ['approve, own site', () => approveVersion(db, person(), { ...yes, siteId: mine })],
      [
        'approve, own version',
        () => approveVersion(db, person(), { ...yes, ...own, expectedRev: 3 }),
      ],
      ['test', () => approveVersion(db, person(), { ...yes, siteId: mine, purpose: 'test' })],
      ['withdraw', () => withdrawApproval(db, person(), { siteId, versionId })],
      ['withdraw, own site', () => withdrawApproval(db, person(), { siteId: mine, versionId })],
      ['feedback', () => giveFeedback(db, person(), { siteId, versionId, text: 'x' })],
      [
        'feedback, own site',
        () => giveFeedback(db, person(), { siteId: mine, versionId, text: 'x' }),
      ],
      ['pause', () => pauseSite(db, person(), { siteId })],
      ['resume', () => resumeSite(db, person(), { siteId })],
      ['back', () => goBack(db, person(), { siteId, expectedRev: 3 })],
      ['rename', () => renameSite(db, person(), { siteId, name: 'Taken' })],
      ['stop', () => stopSite(getTenantDb(a.t.tenantId, 'admin'), staff(), { siteId, code: 'x' })],
      ['flag', () => inChange(a.t, (tx) => flagVersion(tx, versionId, ['fake_bank']))],
      ['preview', () => makePreview(db, person(), { siteId, versionId })],
      ['preview, own site', () => makePreview(db, person(), { siteId: mine, versionId })],
      ['read', () => readSite(db, siteId)],
      ['versions', () => listVersions(db, siteId)],
    ];
    for (const [what, call] of calls) {
      await expect(call(), what).rejects.toMatchObject({ code: 'NOT_FOUND' });
    }
    // A's list is A's rows (one of them was planted above with the id of B's site) and no other.
    const listed = (await listSites(db)).map((site) => site.id);
    const rows = await rowsOf<{ id: string }>(
      a.t,
      'select id::text as id from tenant.sites where tenant_id = $1::uuid',
      [a.t.tenantId],
    );
    expect([...listed].sort()).toEqual(rows.map((row) => row.id).sort());
    expect(listed).toContain(mine);
    expect(listed).not.toContain(siteId);
    nothingOfB([await readSite(db, mine), await listVersions(db, mine)]);
    for (const id of [siteId, mine]) {
      expect(
        await openPreview({ tenantId: a.t.tenantId, siteId: id, host: a.free }, token),
      ).toBeNull();
    }

    // B's version as what A's is based on is not written down; B's sites do not count in A.
    const based = await saveVersion(
      db,
      person(),
      { siteId: mine, doc, origin: 'person', basedOn: versionId },
      [],
    );
    nothingOfB(based);
    const [stored] = await rowsOf(
      a.t,
      'select to_jsonb(x) as row from tenant.site_versions x where tenant_id = $1::uuid and id = $2::uuid',
      [a.t.tenantId, based.versionId],
    );
    expect(JSON.stringify(stored)).not.toContain(versionId);
    const count = (
      await rowsOf(a.t, 'select 1 from tenant.sites where tenant_id = $1::uuid', [a.t.tenantId])
    ).length;
    vi.stubEnv('SITES_DOMAIN', `st${run}.example.test`);
    const input = { name: 'Example Joinery', wanted: 'joinery' };
    const made = await createSite(db, person(), input, { 'sites.max': count + 1 });
    await expect(createSite(db, person(), input, { 'sites.max': count + 1 })).rejects.toMatchObject(
      { code: 'site_limit' },
    );
    await releaseSiteSubdomain(a.t.tenantId, made.siteId);

    expect(await everythingOf(b)).toEqual(before);
    expect(
      (await openPreview({ tenantId: b.t.tenantId, siteId, host: b.free }, token))?.versionId,
    ).toBe(versionId);
  });

  it("a picture of B in A's document is refused like one that is not there", async () => {
    useLocalStore();
    const stored = await putSitePicture(getTenantDb(b.t.tenantId), b.siteId, {
      sha256: 'd'.repeat(64),
      width: 480,
      height: 320,
      files: [{ width: 480, bytes: bytesOf('a picture of B') }],
    });
    const { id } = await inChange(b.t, (tx) =>
      addSiteImage(tx, b.siteId, stored, { source: 'upload', url: null }),
    );
    const example = EXAMPLE_SITES.find((site) => site.imageIds.length > 0);
    const withPicture = (imageId: string) =>
      JSON.parse(
        (example?.imageIds ?? []).reduce(
          (text, word) => text.replaceAll(`"${word}"`, `"${imageId}"`),
          JSON.stringify(example?.doc),
        ),
      );
    const siteId = await emptySite(a.t);
    const problems = async (imageId: string) => {
      const input = { siteId, doc: withPicture(imageId), origin: 'person', basedOn: null } as const;
      const refused = saveVersion(getTenantDb(a.t.tenantId), person(), input, FEATURE_KEYS);
      return refused.then(
        () => 'saved',
        (e: { issues: unknown }) => e.issues,
      );
    };
    const found = await problems(id);
    expect(found).toContainEqual(expect.objectContaining({ code: 'image_unknown' }));
    expect(found).toEqual(await problems(newId()));
  });
});

describe('K1: the site app answers each host with its own site only (S08a1)', () => {
  // A private link is made after the look.
  beforeAll(passEveryLook);
  afterAll(() => setRiskCheck(null));

  it('two tenants with sites alike, 500 mixed requests at once: no byte of the other', async () => {
    // Everything alike but the tenant: the ids of site and version, the paths, the keys of the pages.
    const ids = { siteId: newId(), versionId: newId() };
    const labels = { a: 'Alpha Example', b: 'Beta Example' } as const;
    // The stand-in for the profile of TWS4, which two parts read.
    registerSiteLoader('profile.current', {
      live: false,
      // Slow on purpose, so that pages of both are being made at the same time.
      async load(site) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        return { phone: site.tenantId === a.t.tenantId ? '+46 8 111 11 11' : '+46 8 222 22 22' };
      },
    });
    const sideOf = async (s: Side, name: string) => {
      const doc = { ...docOf(1), name };
      await tenantSql(s.t, 'client', [siteStatement(s.t.tenantId, ids.siteId)]);
      await putVersion(s.t, ids.siteId, doc, { versionId: ids.versionId });
      const host = free(`k1${name.slice(0, 1).toLowerCase()}`);
      await nameSite(s.t.tenantId, ids.siteId, host);
      return { host, name, doc, tenantId: s.t.tenantId };
    };
    const [first, second] = await Promise.all([sideOf(a, labels.a), sideOf(b, labels.b)]);
    const app = createSiteApp({
      routes: [
        {
          method: 'GET',
          path: '/_s/who',
          needs: 'live',
          feature: null,
          handle: async (_request, site) => new Response(`${site.tenantId} ${site.host}`),
        },
      ],
    });
    const paths = [
      ...first.doc.pages.flatMap(({ path }) => [path, `/sv${path === '/' ? '' : path}`]),
      '/legal/',
      '/nothing',
      '/_s/who',
    ];
    const tags = new Map<string, string>();
    const answers = await Promise.all(
      Array.from({ length: 500 }, async (_, n) => {
        const [mine, other] = n % 2 === 0 ? [first, second] : [second, first];
        const path = paths[Math.floor(n / 2) % paths.length] as string;
        // The other's names, sent along.
        const headers = { 'x-forwarded-host': other.host, 'x-tenant': other.tenantId };
        const answer = await ask(app, `https://${mine.host}${path}?__tenant=${other.tenantId}`, {
          headers,
        });
        return { mine, other, path, answer, text: await answer.text() };
      }),
    );
    let pages = 0;
    let phones = 0;
    for (const { mine, other, path, answer, text } of answers) {
      const all = `${text} ${JSON.stringify(headersOf(answer))}`.replaceAll(
        `__tenant=${other.tenantId}`,
        '',
      );
      for (const word of [other.name, other.host, other.tenantId]) {
        expect(all, path).not.toContain(word);
      }
      expect(all, path).not.toContain(mine === first ? '222 22 22' : '111 11 11');
      if (all.includes(mine === first ? '111 11 11' : '222 22 22')) phones += 1;
      if (path === '/_s/who') expect(text).toBe(`${mine.tenantId} ${mine.host}`);
      const etag = answer.headers.get('etag');
      if (answer.status !== 200 || etag === null) continue;
      pages += 1;
      expect(text, path).toContain(mine.name);
      expect(tags.get(etag) ?? mine.host, path).toBe(mine.host);
      tags.set(etag, mine.host);
    }
    expect(pages).toBeGreaterThan(400);
    expect(phones).toBeGreaterThan(50);
    expect(tags.size).toBe(first.doc.pages.length * 2 * 2);
    // The tag of the other's page is nothing a visitor of this one holds.
    for (const [etag, host] of tags) {
      const elsewhere = host === first.host ? second.host : first.host;
      const headers = { 'if-none-match': etag };
      expect((await ask(app, `https://${elsewhere}/legal`, { headers })).status).toBe(200);
    }
  });

  it("the files, tickets, maps and private links of sites alike: never the other's (S08a2)", async () => {
    // Alike but for the tenant: the ids of site, version and picture, and the design.
    const ids = { siteId: newId(), versionId: newId(), picture: newId() };
    useLocalStore();
    const sideOf = async (s: Side, name: string) => {
      const { t } = s;
      const doc = { ...withPicture(ids.picture), name };
      await tenantSql(t, 'client', [siteStatement(t.tenantId, ids.siteId)]);
      await putVersion(t, ids.siteId, doc, { versionId: ids.versionId });
      await addPicture(t, ids.siteId, name, [480], ids.picture);
      const host = free(`k2${name.slice(0, 1).toLowerCase()}`);
      await nameSite(t.tenantId, ids.siteId, host);
      return { host, name, tenantId: t.tenantId, token: await linkTo(t, ids.versionId) };
    };
    const [first, second] = [await sideOf(a, 'Alpha Example'), await sideOf(b, 'Beta Example')];
    const app = createSiteApp({
      routes: siteRoutes({ assets: () => madeAssets(), door: openDoorDeps() }),
    });
    const design = withPicture(ids.picture).design;
    const style = styleAddress(ids.versionId, contentHash(siteCss(design)));
    const picture = pictureAddress(ids.picture, 480);
    const tickets: { host: string; ticket: string }[] = [];
    await Promise.all(
      Array.from({ length: 20 }, async (_, n) => {
        const [mine, other] = n % 2 === 0 ? [first, second] : [second, first];
        const get = async (path: string, status = 200) => {
          const answer = await ask(app, `https://${mine.host}${path}`, {
            headers: { 'x-forwarded-host': other.host, 'x-tenant': other.tenantId },
          });
          const text = await answer.text();
          expect(answer.status, path).toBe(status);
          const all = `${text} ${JSON.stringify(headersOf(answer))}`;
          for (const word of [other.name, other.host, other.tenantId, other.token]) {
            expect(all.includes(word), `${path}: ${word}`).toBe(false);
          }
          return text;
        };
        expect(await get(picture)).toBe(`${mine.name} 480`);
        expect(await get(style)).toBe(siteCss(design));
        expect(await get('/robots.txt')).toContain(mine.host);
        expect(await get('/sitemap.xml')).toContain(`https://${mine.host}/kontakt`);
        tickets.push({ host: mine.host, ...JSON.parse(await get(ticketFor(ids.versionId))) });
        const link = `${PREVIEW_PATH}${mine.token}`;
        expect(await get(link)).toContain(mine.name);
        expect(await get(`${link}${picture}`)).toBe(`${mine.name} 480`);
        for (const below of ['', '/kontakt', picture, style]) {
          await get(`${PREVIEW_PATH}${other.token}${below}`, 404);
        }
      }),
    );
    // A ticket opens its own site only, though both have the same id.
    const { env } = openDoorDeps();
    const keys = doorKeys(env);
    expect(tickets).toHaveLength(20);
    for (const { host, ticket } of tickets) {
      for (const side of [first, second]) {
        const at = { tenantId: side.tenantId, siteId: ids.siteId, host: side.host };
        const read = keys && readTicket(keys, at, 'made', ticket, Date.now());
        expect(read !== null, `${host} at ${side.host}`).toBe(host === side.host);
      }
    }
  });
});

describe('K1: a picture is shown by the yes of its own site only (S08c)', () => {
  it("named with a yes in one tenant and by a draft in the other, and by a sister site: never the other's", async () => {
    // Alike but for the tenant: the ids of site, version and picture. A says yes, B does not.
    const ids = { siteId: newId(), versionId: newId(), picture: newId() };
    useLocalStore();
    const sideOf = async (s: Side, name: string, yes: boolean) => {
      const { t } = s;
      const doc = withPicture(ids.picture);
      await tenantSql(t, 'client', [siteStatement(t.tenantId, ids.siteId)]);
      // What is live names no picture; the version of the same id in both does.
      await putVersion(t, ids.siteId, docOf(name), { number: 1 });
      await putVersion(t, ids.siteId, doc, {
        versionId: ids.versionId,
        number: 2,
        yes,
        live: false,
      });
      await addPicture(t, ids.siteId, name, [480], ids.picture);
      const host = free(`k3${name.slice(0, 1).toLowerCase()}`);
      await nameSite(t.tenantId, ids.siteId, host);
      return { host, t };
    };
    const [agreed, drafted] = [await sideOf(a, 'Alpha', true), await sideOf(b, 'Beta', false)];
    // Another site of A, which only names the picture of the first, and one of its own.
    const sister = { siteId: newId(), picture: newId(), host: free('k3s') };
    await tenantSql(a.t, 'client', [siteStatement(a.t.tenantId, sister.siteId)]);
    const both = { ...withPicture(sister.picture), named: [ids.picture] };
    await putVersion(a.t, sister.siteId, both as ReturnType<typeof withPicture>);
    await addPicture(a.t, sister.siteId, 'Sister', [480], sister.picture);
    await nameSite(a.t.tenantId, sister.siteId, sister.host);

    const cases = [
      [agreed.host, ids.picture, 'Alpha 480'],
      [drafted.host, ids.picture, null],
      [sister.host, sister.picture, 'Sister 480'],
      // Named there with a yes, but no picture of that site; and the other way round.
      [sister.host, ids.picture, null],
      [agreed.host, sister.picture, null],
      [drafted.host, sister.picture, null],
    ] as const;
    const newApp = () => createSiteApp({ routes: siteRoutes({ assets: () => madeAssets() }) });
    const asks = async (
      app: ReturnType<typeof newApp>,
      [host, id, text]: (typeof cases)[number],
    ) => {
      const answer = await ask(app, `https://${host}${pictureAddress(id, 480)}`);
      const got = [answer.status, await answer.text()];
      expect(got, `${id} at ${host}`).toEqual(text === null ? [404, '404'] : [200, text]);
    };
    // In turn, either way round, so that each finds what another left in the memory.
    for (const order of [cases, cases.toReversed()]) {
      const app = newApp();
      for (const one of [...order, ...order]) await asks(app, one);
    }
    // At once, in one process.
    const app = newApp();
    await Promise.all(Array.from({ length: 20 }, () => cases.map((one) => asks(app, one))).flat());
    // B's yes shows B's picture, and nothing of A.
    const [yes] = await rowsOf<{ sha256: string }>(
      b.t,
      'select sha256 from tenant.site_versions where tenant_id = $1::uuid and id = $2::uuid',
      [b.t.tenantId, ids.versionId],
    );
    await tenantSql(b.t, 'client', [
      decisionStatement(b.t.tenantId, ids.siteId, ids.versionId, newId(), 'yes', { ...yes }),
    ]);
    await asks(app, [drafted.host, ids.picture, 'Beta 480'] as never);
    await asks(app, cases[0]);
  });
});

describe("K1: what staff chose for one company's sites is not another's (S08d)", () => {
  it('two that do not pay, with sites alike, one kept online: the other is always the plain 404', async () => {
    // Alike but for the tenant: the plan, the ids of site and version, the paths.
    const ids = { siteId: newId(), versionId: newId() };
    const sideOf = async (name: string) => {
      const t = await createTestTenant();
      await setFeatures(t.tenantId, { 'sites.core': true });
      await tenantSql(t, 'client', [siteStatement(t.tenantId, ids.siteId)]);
      await putVersion(t, ids.siteId, { ...docOf(1), name }, { versionId: ids.versionId });
      await setOverdue(t.tenantId, 31);
      const host = free(`k4${name.slice(0, 1).toLowerCase()}`);
      await nameSite(t.tenantId, ids.siteId, host);
      return { t, name, host };
    };
    const [first, second] = [await sideOf('Alpha Example'), await sideOf('Beta Example')];
    const { clock, now } = stillClock();
    const app = createSiteApp({
      routes: [
        {
          method: 'POST',
          path: '/_s/send',
          needs: 'live',
          feature: null,
          handle: async () => new Response('sent'),
        },
      ],
      now,
    });
    const paths = ['/', '/legal', '/robots.txt', '/sitemap.xml'];
    const asks = async (kept: typeof first, gone: typeof first): Promise<void> => {
      for (const path of paths) {
        const shown = await ask(app, `https://${kept.host}${path}`, {
          headers: { 'x-forwarded-host': gone.host, 'x-tenant': gone.t.tenantId },
        });
        expect(shown.status, `${path} at ${kept.name}`).toBe(200);
        expect(await shown.text()).not.toContain(gone.name);
        const off = await ask(app, `https://${gone.host}${path}?__tenant=${kept.t.tenantId}`, {
          headers: { 'x-forwarded-host': kept.host, 'x-tenant': kept.t.tenantId },
        });
        expect([off.status, await off.text()], `${path} at ${gone.name}`).toEqual([404, '404']);
      }
      const post = (host: string) => ask(app, `https://${host}/_s/send`, { method: 'POST' });
      expect([(await post(kept.host)).status, (await post(gone.host)).status]).toEqual([403, 404]);
    };
    try {
      for (const [kept, gone] of [
        [first, second],
        // The choices changed round, in the same process.
        [second, first],
      ] as const) {
        await chooseUnpaid(kept.t.tenantId, 'keep');
        await chooseUnpaid(gone.t.tenantId, 'until_shut');
        clock.now += SITE_RUNTIME_TTL_MS;
        // At once, with nothing kept, then in turn.
        await Promise.all(Array.from({ length: 25 }, () => asks(kept, gone)));
        for (let n = 0; n < 3; n += 1) await asks(kept, gone);
      }
    } finally {
      await removeUnpaidChoices();
      for (const { t } of [first, second]) await purgeTenant(t.tenantId);
    }
  });
});

describe("K1: a website's visitor is its own tenant's (TWS3S04)", () => {
  const siteId = newId();
  const refOf = (s: Side, host = s.free) => ({ tenantId: s.t.tenantId, siteId, host });
  beforeAll(async () => {
    for (const s of [a, b]) await makeSite(s.t, { siteId });
  });
  afterAll(removeDirectChoices);

  it("A's cookie is nobody at B's site of the same id, both ways, also from what is kept", async () => {
    const mine = await addVisitor(a.t, siteId);
    const request = requestWith(mine.token);
    for (let round = 0; round < 2; round += 1) {
      expect(await readVisitor(request, refOf(a))).toMatchObject({ id: mine.id });
      expect(await readVisitor(request, refOf(b))).toBeNull();
      expect(await standingOf(request, refOf(b))).toEqual({ state: 'gone' });
    }
    // The same token and the same id in B, with another answer: each keeps its own.
    await addVisitor(b.t, siteId, { ...mine, marketing: false });
    for (let round = 0; round < 2; round += 1) {
      expect(await readVisitor(request, refOf(a))).toMatchObject({ marketing: true });
      expect(await readVisitor(request, refOf(b))).toMatchObject({ marketing: false });
    }
    await dropVisitor(b.t, mine.id);
    expect(await standingOf(request, refOf(b))).toEqual({ state: 'gone' });
    expect(await standingOf(request, refOf(a))).toMatchObject({ state: 'known' });
  });

  it("a trace in A with B's visitor is that of nobody", async () => {
    const theirs = await addVisitor(b.t, siteId);
    const trace = { visitorId: theirs.id, landingUrl: '/a', consent: 'granted' as const };
    expect(await inChange(a.t, (tx) => visitorUnderLock(tx, siteId, trace))).toEqual({
      visitorId: null,
      landingUrl: null,
      consent: 'denied',
    });
    expect(await inChange(b.t, (tx) => visitorUnderLock(tx, siteId, trace))).toEqual(trace);
  });

  it('one command gives two tenants two tokens', () => {
    vi.stubEnv('SITES_SIGNING_KEY', `k1-${run}-0123456789abcdef0123456789`);
    const command = newId();
    expect(visitorToken(refOf(a), command)).not.toBe(visitorToken(refOf(b), command));
  });

  it("what staff marked for A's own domains frees nobody at B's", async () => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
    await chooseDirect(a.t.tenantId, true);
    const request = requestWith(null, {
      'x-vercel-ip-country': 'US',
      'x-tenant': a.t.tenantId,
      'x-forwarded-host': a.own,
    });
    for (let round = 0; round < 2; round += 1) {
      expect(await asksHere(request, refOf(a, a.own))).toBe(false);
      expect(await asksHere(request, refOf(b, b.own))).toBe(true);
    }
  });
});

describe("K1: an answer counts at its own tenant's website only (TWS3S05)", () => {
  const ids = { siteId: newId(), versionId: newId() };
  const YES = { what: 'all', language: 'en' };
  /** The same site, version and page in both; B has one more version of its own. */
  const open = async (s: Side, label: string) => {
    await setFeatures(s.t.tenantId, { 'sites.tracking': true });
    await tenantSql(s.t, 'client', [siteStatement(s.t.tenantId, ids.siteId)]);
    const version = await putVersion(s.t, ids.siteId, docOf(label), { versionId: ids.versionId });
    const host = await nameSite(s.t.tenantId, ids.siteId, free(label));
    return { t: s.t, siteId: ids.siteId, ...version, host };
  };
  let mine: Awaited<ReturnType<typeof open>>;
  let theirs: Awaited<ReturnType<typeof open>>;
  beforeAll(async () => {
    mine = await open(a, 'k5a');
    theirs = await open(b, 'k5b');
  });
  // Each time: this file takes back what a case stubbed.
  beforeEach(() => {
    vi.stubEnv('SITES_SIGNING_KEY', `k1-${run}-0123456789abcdef0123456789`);
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  });
  const rows = async (at: typeof mine) => [
    await visitorsAt(at),
    await consentsAt(at),
    await tracesAt(at),
  ];

  it("A's ticket opens nothing at B's site of the same id, and A's cookie is nobody there", async () => {
    const stand = newStand();
    const browser = new Browser(stand, mine);
    const ticket = browser.ticket('consent');
    const stranger = new Browser(stand, theirs);
    const before = await rows(theirs);
    const refused = await stranger.deliver(stranger.request(YES, { ticket }));
    expect(refused.headers.get('x-door')).toBe('confirm');
    // It is still good where it belongs.
    expect((await browser.send(YES, { ticket })).status).toBe(200);
    expect(browser.token).toBeDefined();
    // The cookie of A's visitor at B: a visitor who is gone, so the refusal, and A keeps its own.
    const own = await rows(mine);
    for (const [name, value] of browser.cookies) stranger.cookies.set(name, value);
    const answer = await stranger.send(YES);
    expect(await answer.json()).toEqual({ do: 'quiet' });
    expect(stranger.token).toBeUndefined();
    expect(await rows(theirs)).toEqual(before);
    expect(await rows(mine)).toEqual(own);
    expect(await (await stranger.get('/_s/c')).text()).toContain('You have refused');
  });

  it("the host decides: A's names in the headers, and A's version in the place, are nothing", async () => {
    const extra = await putVersion(mine.t, mine.siteId, docOf('k5 extra'), {
      number: 2,
      live: false,
    });
    const stand = newStand();
    const before = [await rows(mine), await rows(theirs)];
    const stranger = new Browser(stand, theirs);
    const wrong = await stranger.send(YES, { place: { versionId: extra.versionId } });
    expect(wrong.status).toBe(400);
    expect([await rows(mine), await rows(theirs)]).toEqual(before);
    const headers = { 'x-tenant': mine.t.tenantId, 'x-forwarded-host': mine.host };
    expect(await (await stranger.send(YES, { headers })).json()).toEqual({ do: 'track' });
    expect(await rows(mine)).toEqual(before[0]);
    const [visitor] = (await visitorsAt(theirs)).slice(-1);
    // Nothing of either visitor is in the other's rows.
    expect(JSON.stringify(await rows(mine))).not.toContain(visitor?.id);
    expect(JSON.stringify(await rows(theirs))).not.toContain(mine.t.tenantId);
  });

  it('two sites alike in one process: each shows its own page, from what is kept too', async () => {
    const stand = newStand();
    for (let round = 0; round < 2; round += 1) {
      const shown = await Promise.all(
        [mine, theirs].map(async (at) => (await new Browser(stand, at).get('/_s/c')).text()),
      );
      expect(shown[0]).toContain('Example Consulting k5a');
      expect(shown[0]).not.toContain('k5b');
      expect(shown[1]).toContain('Example Consulting k5b');
      expect(shown[1]).not.toContain('k5a');
    }
  });
});

it('K1: a person is forgotten in A alone, with the same record, visitor and site in B (TWS3S11)', async () => {
  const ids = { siteId: newId(), versionId: newId(), visitorId: newId() };
  const lead = { typeId: newId(), recordId: newId() };
  registerSites();
  const open = async (s: Side) => {
    await tenantSql(s.t, 'client', [siteStatement(s.t.tenantId, ids.siteId)]);
    const version = await putVersion(s.t, ids.siteId, docOf('k11'), { versionId: ids.versionId });
    const at = { t: s.t, siteId: ids.siteId, ...version };
    const made = await busyVisitor(at, { id: ids.visitorId });
    await inChange(s.t, (tx) => changeSiteOutcome(tx, made.booking, { lead }));
    return at;
  };
  const [mine, theirs] = [await open(a), await open(b)];
  const rows = async (at: typeof mine) => [
    await placesOf(at, ids.visitorId),
    await placesOf(at, lead.recordId),
    await visitorsAt(at),
    await consentsAt(at),
    await outcomesOf(at.t),
  ];
  const before = await rows(theirs);
  expect(before[1]).toEqual(['site_outcomes.lead_record_id']);
  await inChange(mine.t, (tx) => eraseSitePerson(tx, lead.typeId, lead.recordId));
  expect(await placesOf(mine, ids.visitorId)).toEqual(['site_consents.visitor_id']);
  expect(await placesOf(mine, lead.recordId)).toEqual([]);
  expect(await consentsAt(mine)).toMatchObject([{ basis: 'on_request' }]);
  expect(await rows(theirs)).toEqual(before);
});

describe("K1: a withdrawal reaches its own tenant's visitor only (TWS3S06)", () => {
  const ids = { siteId: newId(), versionId: newId(), visitorId: newId() };
  const NO = { what: 'none', language: 'en' };
  /** Site, version, visitor and even the cookie are the same in both. */
  const token = newToken();
  const open = async (s: Side, label: string) => {
    await setFeatures(s.t.tenantId, { 'sites.tracking': true });
    await tenantSql(s.t, 'client', [siteStatement(s.t.tenantId, ids.siteId)]);
    const version = await putVersion(s.t, ids.siteId, docOf(label), { versionId: ids.versionId });
    const host = await nameSite(s.t.tenantId, ids.siteId, free(label));
    const at = { t: s.t, siteId: ids.siteId, ...version, host };
    await busyVisitor(at, { id: ids.visitorId, token });
    return at;
  };
  let mine: Awaited<ReturnType<typeof open>>;
  let theirs: Awaited<ReturnType<typeof open>>;
  beforeAll(async () => {
    mine = await open(a, 'k6a');
    theirs = await open(b, 'k6b');
  });
  beforeEach(() => {
    vi.stubEnv('SITES_SIGNING_KEY', `k1-${run}-0123456789abcdef0123456789`);
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  });
  const rows = async (at: typeof mine) => [
    await placesOf(at, ids.visitorId),
    await visitorsAt(at),
    await consentsAt(at),
    (await outcomesOf(at.t)).filter(({ site_id }) => site_id === ids.siteId),
    await tracesAt(at),
  ];

  it("A's visitor takes back at A, and B's of the same id, site and cookie is as before", async () => {
    const before = await rows(theirs);
    expect(before[0]).toContain('site_outcomes.visitor_id');
    const ref = { ...mine, tenantId: mine.t.tenantId };
    const other = { ...theirs, tenantId: theirs.t.tenantId };
    const request = requestWith(token);
    expect((await readVisitor(request, ref))?.id).toBe(ids.visitorId);
    expect((await readVisitor(request, other))?.id).toBe(ids.visitorId);
    const browser = new Browser(newStand(), mine);
    browser.cookies.set(VISITOR_COOKIE, token);
    const headers = { 'x-tenant': theirs.t.tenantId, 'x-forwarded-host': theirs.host };
    expect(await (await browser.send(NO, { headers })).json()).toEqual({ do: 'quiet' });
    expect(await placesOf(mine, ids.visitorId)).toEqual(['site_consents.visitor_id']);
    expect(await rows(theirs)).toEqual(before);
    // What this process remembers of the two is apart as well.
    expect(await readVisitor(request, ref)).toBeNull();
    expect((await readVisitor(request, other))?.id).toBe(ids.visitorId);
  });

  it("A's change with B's visitor finds nobody, and A's ticket takes nobody back at B's", async () => {
    const stand = newStand();
    const stranger = new Browser(stand, theirs);
    await stranger.send({ what: 'all', language: 'en' });
    const [made] = (await visitorsAt(theirs)).slice(-1);
    const before = await rows(theirs);
    for (const visitorId of [ids.visitorId, made?.id ?? '']) {
      for (const all of [true, false]) {
        const who = { siteId: ids.siteId, visitorId, all };
        expect(await inChange(mine.t, (tx) => takeBack(tx, who))).toBe(false);
      }
    }
    // The ticket of B's yes, used at A for a refusal: A has no such ticket.
    const ticket = new Browser(stand, theirs).ticket('consent');
    const lost = new Browser(stand, theirs);
    await lost.deliver(lost.request({ what: 'all', language: 'en' }, { ticket }));
    const after = await rows(theirs);
    const here = new Browser(stand, mine);
    const refused = await here.deliver(here.request(NO, { ticket }));
    expect(refused.headers.get('x-door')).toBe('confirm');
    expect(await rows(theirs)).toEqual(after);
    expect((after[1] as unknown[]).length).toBe((before[1] as unknown[]).length + 1);
  });
});

describe("K1: a page view is written at its own tenant's website only (TWS3S07)", () => {
  const ids = { siteId: newId(), versionId: newId(), visitorId: newId() };
  /** Site, version, visitor and cookie are the same in both. */
  const token = newToken();
  const open = async (s: Side, label: string) => {
    await setFeatures(s.t.tenantId, { 'sites.tracking': true });
    await tenantSql(s.t, 'client', [siteStatement(s.t.tenantId, ids.siteId)]);
    const version = await putVersion(s.t, ids.siteId, docOf(label), { versionId: ids.versionId });
    const host = await nameSite(s.t.tenantId, ids.siteId, free(label));
    return { t: s.t, siteId: ids.siteId, ...version, host };
  };
  let mine: Awaited<ReturnType<typeof open>>;
  let theirs: Awaited<ReturnType<typeof open>>;
  beforeAll(async () => {
    mine = await open(a, 'k7a');
    theirs = await open(b, 'k7b');
  });
  beforeEach(() => {
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  });
  const rows = (at: typeof mine) =>
    rowsOf<{ visitor_id: string }>(
      at.t,
      `select visitor_id::text from tenant.site_beacons
        where tenant_id = $1::uuid and site_id = $2::uuid`,
      [at.t.tenantId, ids.siteId],
    );
  const tell = (at: typeof mine, cookie: string) => {
    const app = createSiteApp({
      routes: visitRoutes(),
      // A gate of its own: what the cases before kept of these companies does not count.
      now: Date.now,
      reportError: (error) => {
        throw error;
      },
    });
    const body = String(new URLSearchParams({ v: ids.versionId, p: 'home', e: 'view' }));
    const headers = {
      'content-type': 'application/x-www-form-urlencoded',
      origin: `https://${at.host}`,
      cookie: `${VISITOR_COOKIE}=${cookie}`,
      'x-tenant': a.t.tenantId,
      'x-forwarded-host': mine.host,
    };
    return ask(app, `https://${at.host}/_s/v`, { method: 'POST', headers, body });
  };

  it("A's cookie writes nothing at B's site of the same id, and B's row is B's alone", async () => {
    await addVisitor(a.t, ids.siteId, { id: ids.visitorId, token });
    const stranger = await tell(theirs, token);
    expect(stranger.status).toBe(204);
    expect(stranger.headers.getSetCookie().join()).toContain('.none.no');
    expect([await rows(mine), await rows(theirs)]).toEqual([[], []]);
    // The same id and cookie in B: each writes into its own company.
    await addVisitor(b.t, ids.siteId, { id: ids.visitorId, token });
    expect((await tell(theirs, token)).status).toBe(204);
    expect([await rows(mine), await rows(theirs)]).toEqual([[], [{ visitor_id: ids.visitorId }]]);
  });
});

describe("K1: what becomes of somebody after the website is its own tenant's (TWS3S10)", () => {
  /** Site, visitor, source and subject are the same in both. */
  const ids = { siteId: newId(), visitorId: newId(), sourceId: newId(), subjectId: newId() };
  const signup = stepOf({ ...ids });
  const open = async (s: Side) => {
    await setFeatures(s.t.tenantId, { core: true, 'sites.tracking': true });
    const made = await makeSite(s.t, { siteId: ids.siteId });
    const at = { t: s.t, ...made };
    await busyVisitor(at, { id: ids.visitorId });
    return at;
  };
  let mine: Awaited<ReturnType<typeof open>>;
  let theirs: Awaited<ReturnType<typeof open>>;
  beforeAll(async () => {
    mine = await open(a);
    theirs = await open(b);
  });
  afterAll(async () => {
    resetJobs();
    await closeJobsHarness();
  });
  const rows = async (at: typeof mine) => [await stepsIn(at.t), await visitsIn(at)];

  it("A's signup and payment are A's, with the very same ids in B; and A has none of B's", async () => {
    const before = await rows(theirs);
    // B's signup is none in A: a payment there has nothing to stand on, and B's is no repeat of A's.
    expect(await record(theirs.t, signup)).toMatchObject({ state: 'recorded' });
    const payment = paymentOf(ids.subjectId);
    expect(await record(mine.t, payment)).toEqual({ state: 'signup_missing', id: null });
    expect(await stepsIn(mine.t)).toEqual([]);
    const after = await rows(theirs);
    expect(after).not.toEqual(before);

    expect(await record(mine.t, signup)).toMatchObject({ state: 'recorded' });
    expect(await record(mine.t, payment)).toMatchObject({ state: 'recorded' });
    const visitIds = (await visitsIn(mine)).map(({ id }) => id);
    for (const row of await stepsIn(mine.t)) {
      expect(row.visitor_id).toBe(ids.visitorId);
      expect(visitIds).toContain(row.visit_id);
    }
    expect(await rows(theirs)).toEqual(after);
  });

  it("A can name neither B's website nor B's visitor", async () => {
    const only = await makeSite(b.t);
    const stranger = await addVisitor(b.t, ids.siteId);
    const before = [await rows(mine), await rows(theirs)];
    const atTheirs = stepOf({ siteId: only.siteId, visitorId: stranger.id });
    await expect(inChange(mine.t, (tx) => recordSiteStep(tx, atTheirs))).rejects.toThrow(
      'siteId is no website of this tenant',
    );
    expect([await rows(mine), await rows(theirs)]).toEqual(before);
    const withTheirs = stepOf({ siteId: ids.siteId, visitorId: stranger.id });
    await record(mine.t, withTheirs);
    expect(await stepsIn(mine.t, withTheirs.subjectId)).toMatchObject([
      { site_id: ids.siteId, visitor_id: null, visit_id: null },
    ]);
    expect(await rows(theirs)).toEqual(before[1]);
  });

  it("A's outcome marks and counts in A, and A's withdrawal leaves B's steps", async () => {
    const sums = (at: typeof mine) =>
      rowsOf(
        at.t,
        `select day::text, n::int from tenant.site_days
          where tenant_id = $1::uuid and site_id = $2::uuid and kind = 'outcome'`,
        [at.t.tenantId, ids.siteId],
      );
    const before = await rows(theirs);
    registerServerJobs();
    const over = {
      visitorId: ids.visitorId,
      consent: 'granted',
      at: '2026-12-30T10:10:00Z',
    } as const;
    await inChange(mine.t, (tx) => recordSiteOutcome(tx, outcome(mine, over)));
    const ran = await runJobsUntilIdle({ tenantIds: [mine.t.tenantId] });
    const mineRan = ran.filter((one) => one.job === SITES_VISIT_OUTCOME_JOB);
    expect(mineRan.length).toBeGreaterThan(0);
    expect(new Set(mineRan.map(({ tenantId }) => tenantId))).toEqual(new Set([mine.t.tenantId]));
    expect((await visitsIn(mine)).map(({ outcome: kind }) => kind)).toContain('lead');
    expect(await sums(mine)).toContainEqual({ day: '2026-12-30', n: 1 });
    expect([await rows(theirs), await sums(theirs)]).toEqual([before, []]);

    const who = { siteId: ids.siteId, visitorId: ids.visitorId, all: true };
    expect(await inChange(mine.t, (tx) => takeBack(tx, who))).toBe(true);
    for (const row of await stepsIn(mine.t)) expect(row.visitor_id).toBeNull();
    expect(await rows(theirs)).toEqual(before);
    expect((await stepsIn(theirs.t))[0]).toMatchObject({ visitor_id: ids.visitorId });
  });
});

describe('K1: the plans of the platform are on the site of its owner alone (TWS15S03)', () => {
  // A private link is made after the look.
  beforeAll(() => {
    registerSites();
    passEveryLook();
  });
  afterAll(() => setRiskCheck(null));

  it('a company without `staff` whose version names them shows nothing of them, live and in a preview', async () => {
    vi.stubEnv('APP_DOMAIN', `k5${run}.example.test`);
    const key = `k5${run}`;
    const ids = { siteId: newId(), versionId: newId() };
    const doc = structuredClone(STAFF_EXAMPLE.doc) as SiteDoc;
    for (const { sections } of doc.pages) {
      for (const { part, content } of sections) {
        if (part === 'plans')
          Object.assign(content as object, { items: [{ plan: key, offer: null }] });
      }
    }
    await platformSql(
      `insert into platform.plans (key, name, public, description)
       values ($1, 'Example Plan', true, '{"en":"For the owner of the platform"}')`,
      [key],
    );
    // The same ids, document and features but one: nothing else can tell them apart.
    const sideOf = async (label: string, staff: boolean) => {
      const t = await createTestTenant();
      await setFeatures(t.tenantId, { 'sites.core': true, 'sites.plans': true, staff });
      await tenantSql(t, 'client', [siteStatement(t.tenantId, ids.siteId)]);
      await putVersion(t, ids.siteId, doc, { versionId: ids.versionId });
      const host = await nameSite(t.tenantId, ids.siteId, free(label));
      return { t, host, staff, link: `${PREVIEW_PATH}${await linkTo(t, ids.versionId)}` };
    };
    const sides = [await sideOf('plans-a', false), await sideOf('plans-b', true)];
    const app = createSiteApp({ routes: siteRoutes({ assets: () => madeAssets() }) });
    try {
      await Promise.all(
        Array.from({ length: 24 }, async (_, n) => {
          const { host, link, staff } = sides[n % 2] as (typeof sides)[number];
          for (const path of ['/plans', '/', `${link}/plans`, link]) {
            const answer = await ask(app, `https://${host}${path}`);
            expect(answer.status, path).toBe(200);
            const html = await answer.text();
            for (const word of ['part-plans', 'Example Plan', `app.k5${run}.example.test/signup`]) {
              expect(html.includes(word), `${word} at ${host}${path}`).toBe(staff);
            }
          }
        }),
      );
      // Nor can it be saved there.
      const [other] = sides as [(typeof sides)[number], unknown];
      await expect(
        saveVersion(
          getTenantDb(other.t.tenantId),
          person(),
          { siteId: ids.siteId, doc, origin: 'person', basedOn: null },
          ['sites.core', 'sites.plans'],
        ),
      ).rejects.toMatchObject({
        issues: [{ code: 'entitlement_missing' }, { code: 'entitlement_missing' }],
      });
    } finally {
      for (const { t } of sides) await purgeTenant(t.tenantId);
      await platformSql('delete from platform.plans where key = $1', [key]);
    }
  });
});
