// `sites.*` and `siteImages.add` at the API level (TWS1S09, packages/server/src/procedures/sites.ts;
// autobuild/SPEC.md Q45.103, Q45.111, Q45.115): the whole way of a website from its creation to a yes
// taken back; each refusal with its code; the feature and the grant; who can say yes (a person of the
// tenant in a session of their own, and nobody and nothing else); what a repeated yes writes; the
// limits of an hour; the private link; and a picture from an uploaded file to the website. What the
// store does is in ../sites/store.test.ts and ../sites/yes.test.ts. Workspaces of this file only; the
// look at suspicious websites is the stand-in, the object store a folder, the scan `eicar`.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contract, eachProcedure } from '@erp/api-contract';
import { AUDIT_LOG_SOURCE, getTenantDb, OUTBOX_SOURCE, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { call as callProcedure } from '@orpc/server';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cardOf, runAction } from '../../src/assistant/index.ts';
import { offeredAction } from '../../src/assistant/run.ts';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { FILES_SCAN_JOB, scanUpload } from '../../src/jobs/file-jobs.ts';
import { quotaUsageCache, setQuotaUsage } from '../../src/limits/quota.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { procedures } from '../../src/procedures/index.ts';
import {
  createSiteGate,
  flagVersion,
  openPreview,
  PREVIEW_TTL_MS,
  passEveryLook,
  setRiskCheck,
  siteHostResolver,
  siteImage,
  stopSite,
} from '../../src/sites/index.ts';
import {
  portalApp,
  portalSignIn,
  seedPortalUser,
  type TestSession,
  testApp,
} from '../../src/testing.ts';
import { principalOf } from '../../src/workflows/principal.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { contextOf } from '../assistant/support.ts';
import { supportSession } from '../device/support.ts';
import { contextOf as jobContext } from '../files/jobs-support.ts';
import { bytesOf, sha256Hex, useLocalStore } from '../files/support.ts';
import { gradient, pngBomb, pngOfRaster, quarters } from '../images/files.ts';
import { unique } from '../request-path/support.ts';
import { inChange } from '../sites/seams-support.ts';
import { clear, docOf, emptySite, rowsOf, staff } from '../sites/store-support.ts';
import {
  nameSite,
  platformSql,
  removeSiteNames,
  setFeatures,
  setOverdue,
  tenantSql,
} from '../sites/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { answer, crmWorkspace, ROLE_IDS, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/** How often the platform still tells the names of the websites before it stops answering; null: always. */
const names = vi.hoisted(() => ({ answers: null as number | null }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  return {
    ...original,
    platformApi: (...args: Parameters<typeof original.platformApi>) => {
      const api = original.platformApi(...args);
      return {
        ...api,
        site_domain_list: async (tenantId: string) => {
          if (names.answers !== null) {
            if (names.answers === 0) throw new Error('the platform does not answer');
            names.answers -= 1;
          }
          return api.site_domain_list(tenantId);
        },
      };
    },
  };
});

/** How many adds of a picture still find that another call took it away meanwhile. */
const pictures = vi.hoisted(() => ({ takenAway: 0 }));
vi.mock('../../src/sites/images.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/sites/images.ts')>();
  return {
    ...original,
    addSiteImage: async (...args: Parameters<typeof original.addSiteImage>) => {
      const added = await original.addSiteImage(...args);
      if (pictures.takenAway === 0) return added;
      pictures.takenAway -= 1;
      throw new original.SitePictureError('gone');
    },
  };
});

interface Site {
  id: string;
  name: string;
  status: string;
  freeAddress: string | null;
  mainAddress: string | null;
  rev: number;
  live: { versionId: string; number: number } | null;
  previous: { versionId: string; number: number } | null;
  waitsForStaff: boolean;
  stoppedCode: string | null;
}
interface Saved {
  versionId: string;
  number: number;
  sha256: string;
  notes: unknown[];
}
interface Refusal {
  code: string;
  message?: string;
  data?: { reason?: string; issues?: { path: string; code: string }[] };
}

const run = unique('sp');
const DOMAIN = `${run}.example.test`;
/** An upload needs the feature of attachments besides those of the websites. */
const ALL_ON = { 'sites.core': true, 'sites.edit': true, 'files.attachments': true };

let a: Workspace;
let b: Workspace;
let app: ReturnType<typeof testApp>;

beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', DOMAIN);
  [a, b] = [await crmWorkspace(), await crmWorkspace()];
  for (const ws of [a, b]) {
    await setFeatures(ws.tenantId, ALL_ON);
    await setLimits(ws, { 'sites.max': 1000 });
  }
  app = testApp();
}, 120_000);
afterAll(removeSiteNames);
afterAll(removeSupportStaff);

beforeEach(() => {
  names.answers = null;
  pictures.takenAway = 0;
  useLocalStore();
  vi.stubEnv('SITES_DOMAIN', DOMAIN);
  passEveryLook();
});
afterEach(() => {
  setRiskCheck(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const setLimits = (ws: Workspace, limits: Record<string, number>) =>
  platformSql(
    `insert into platform.tenant_overrides (tenant_id, limits) values ($1::uuid, $2::jsonb)
     on conflict (tenant_id) do update set limits = $2::jsonb`,
    [ws.tenantId, JSON.stringify(limits)],
  );

const target = (ws: Workspace) => ({ tenantId: ws.tenantId, target: 'tenant' as const });
const as =
  (session: Pick<TestSession, 'cookie'>, ws = a, headers: Record<string, string> = {}) =>
  async <T = Refusal>(procedure: string, input?: unknown) => {
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/rpc/${procedure.replaceAll('.', '/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${ws.host}`,
          cookie: session.cookie,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(input === undefined ? {} : { json: input }),
      }),
    );
    const body = (await res.json()) as { json: T };
    return { status: res.status, data: body.json };
  };
const call = <T = Refusal>(procedure: string, input?: unknown, ws = a) =>
  answer<T>(app.as(ws.members.admin.session, ws.host).call(procedure, input));
async function ok<T = Site>(procedure: string, input?: unknown, ws = a): Promise<T> {
  const got = await call<T>(procedure, input, ws);
  expect(got.status, `${procedure} ${JSON.stringify(got.data)}`).toBe(200);
  return got.data;
}
/** The code of a refusal with its reason or its issues. */
const refusal = ({ data }: { data: unknown }) => {
  const { code, data: more } = data as Refusal;
  return [code, more?.reason ?? more?.issues?.map((i) => [i.path, i.code])].filter((x) => x);
};
const conflict = (reason: string) => ['CONFLICT', reason];
const invalid = (path: string, code: string) => ['VALIDATION', [[path, code]]];

const make = (ws = a) => ok('sites.create', { name: `Example ${unique('')}` }, ws);
const save = (siteId: string, n: number | string, ws = a) =>
  ok<Saved>('sites.saveVersion', { siteId, doc: docOf(n), basedOn: null }, ws);
const yes = (siteId: string, v: Saved, expectedRev = 1, purpose = 'go_live') => ({
  siteId,
  versionId: v.versionId,
  sha256: v.sha256,
  purpose,
  expectedRev,
});

/** Everything the site's changes left: its decisions, its audit rows, its events. */
async function left(siteId: string, ws = a) {
  const read = (sql: string) =>
    rowsOf<{ row: unknown }>(target(ws), sql, [ws.tenantId, siteId]).then((rows) =>
      rows.map((r) => r.row),
    );
  return {
    decisions: await read(
      `select to_jsonb(x) as row from tenant.site_approvals x
        where tenant_id = $1::uuid and site_id = $2::uuid order by at`,
    ),
    audit: await read(
      `select jsonb_build_object('action', action, 'user', actor_user_id, 'detail', detail) as row
         from ${AUDIT_LOG_SOURCE} a
        where tenant_id = $1::uuid and object_kind = 'site' and object_id = $2::text order by id`,
    ),
    events: await read(
      `select jsonb_build_object('topic', topic, 'payload', payload) as row
         from ${OUTBOX_SOURCE} o
        where tenant_id = $1::uuid and payload->>'siteId' = $2::text order by id`,
    ),
  };
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('a website from its creation to a yes taken back', () => {
  it('created, saved, looked at, agreed to, paused, resumed, back, withdrawn; the audit holds ids only', async () => {
    const name = `Smith & Sons ${unique('')}`;
    const made = await ok('sites.create', { name, address: 'Smith Plumbing' });
    expect(made).toEqual({
      id: expect.stringMatching(ID),
      name,
      status: 'new',
      freeAddress: `smith-plumbing.${DOMAIN}`,
      mainAddress: `smith-plumbing.${DOMAIN}`,
      rev: 1,
      live: null,
      previous: null,
      waitsForStaff: false,
      stoppedCode: null,
    });
    const siteId = made.id;
    const one = await save(siteId, 1);
    expect(one).toEqual({
      versionId: expect.stringMatching(ID),
      number: 1,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      notes: expect.any(Array),
    });
    const two = await ok<Saved>('sites.saveVersion', {
      siteId,
      doc: docOf(2),
      basedOn: one.versionId,
    });
    expect(two.number).toBe(2);

    const link = await ok<{ url: string; expiresAt: string }>('sites.previewLink', {
      siteId,
      versionId: one.versionId,
    });
    expect(link.url).toMatch(new RegExp(`^https://smith-plumbing\\.${DOMAIN}/`));

    const live = (v: Saved) => ({ versionId: v.versionId, number: v.number });
    expect(await ok('sites.approve', yes(siteId, one))).toEqual({
      ...made,
      status: 'live',
      rev: 2,
      live: live(one),
    });
    const second = await ok('sites.approve', yes(siteId, two, 2));
    expect(second).toMatchObject({ rev: 3, live: live(two), previous: live(one) });
    const said = 'A warmer title, please';
    expect(await ok('sites.feedback', { siteId, versionId: two.versionId, text: said })).toEqual(
      second,
    );
    expect(await ok('sites.pause', { siteId })).toMatchObject({ status: 'paused', rev: 4 });
    expect(await ok('sites.resume', { siteId })).toMatchObject({ status: 'live', rev: 5 });
    expect(await ok('sites.back', { siteId, expectedRev: 5 })).toMatchObject({
      rev: 6,
      live: live(one),
      previous: live(two),
    });
    const last = await ok('sites.withdraw', { siteId, versionId: two.versionId });
    expect(last).toMatchObject({ status: 'live', rev: 7, live: live(one), previous: null });
    const renamed = await ok('sites.rename', { siteId, name: 'Smith Plumbing' });
    expect(renamed).toEqual({ ...last, name: 'Smith Plumbing', rev: 8 });
    expect(await ok('sites.get', { siteId })).toEqual(renamed);
    const { sites } = await ok<{ sites: Site[] }>('sites.list');
    const { live: _l, previous: _p, waitsForStaff: _w, stoppedCode: _s, ...listed } = renamed;
    expect(sites.find((s) => s.id === siteId)).toEqual(listed);

    const { audit, events, decisions } = await left(siteId);
    expect(audit.map((row) => (row as { action: string }).action)).toEqual([
      'site.create',
      'site.version.save',
      'site.version.save',
      'site.preview.make',
      'site.approve',
      'site.approve',
      'site.feedback',
      'site.pause',
      'site.resume',
      'site.back',
      'site.withdraw',
      'site.rename',
    ]);
    const admin = a.members.admin.userId;
    expect(new Set(audit.map((row) => (row as { user: string }).user))).toEqual(new Set([admin]));
    const details = audit.map((row) => (row as { detail: unknown }).detail);
    const written = JSON.stringify([details, events]);
    for (const word of [said, 'Smith', 'smith', 'Example Consulting', link.url.split('/').at(-1)]) {
      expect(written).not.toContain(word);
    }
    for (const row of decisions) expect(row).toMatchObject({ user_id: admin });
  });

  it('the versions: 20 at a time, who agreed, whether one waits; never the document', async () => {
    const { id: siteId } = await make();
    const saved: Saved[] = [];
    for (let n = 1; n <= 21; n += 1) saved.push(await save(siteId, n));
    const last = saved[20] as Saved;
    await ok('sites.approve', yes(siteId, last, 1, 'test'));
    await inChange(target(a), (tx) => flagVersion(tx, last.versionId, ['bad_link']));
    interface Page {
      versions: Record<string, unknown>[];
      nextCursor: number | null;
    }
    const first = await ok<Page>('sites.versions', { siteId });
    expect(first.versions.map((v) => v.number)).toEqual(
      Array.from({ length: 20 }, (_, i) => 21 - i),
    );
    expect(first.versions[0]).toEqual({
      id: last.versionId,
      number: 21,
      origin: 'person',
      sha256: last.sha256,
      createdAt: expect.stringMatching(/^\d{4}-.*Z$/),
      approvals: [
        {
          purpose: 'test',
          at: expect.stringMatching(/^\d{4}-.*Z$/),
          userId: a.members.admin.userId,
        },
      ],
      flagged: true,
    });
    expect(JSON.stringify(first)).not.toContain('Example Consulting');
    expect(first.nextCursor).toBe(2);
    const rest = await ok<Page>('sites.versions', { siteId, cursor: first.nextCursor });
    expect(rest.versions.map((v) => v.id)).toEqual([saved[0]?.versionId]);
    expect(rest.nextCursor).toBeNull();
    expect(await ok('sites.get', { siteId })).toMatchObject({ waitsForStaff: true });
  });

  /** What visitors are led to, as the site app has it: a gate that kept nothing. */
  async function ledTo(freeAddress: string | null): Promise<string> {
    const gate = createSiteGate({ resolver: siteHostResolver() });
    const got = await gate.open(freeAddress ?? '');
    return got.answer === 'open' ? got.site.mainHost : JSON.stringify(got);
  }

  it('the main address is the own name verified first, while the workspace has own names', async () => {
    const { id: siteId, freeAddress } = await make(b);
    const main = async () => {
      app = testApp();
      const site = await ok('sites.get', { siteId }, b);
      expect(site.freeAddress).toBe(freeAddress);
      expect(site.mainAddress).toBe(await ledTo(freeAddress));
      const { sites } = await ok<{ sites: Site[] }>('sites.list', undefined, b);
      expect(sites.find((one) => one.id === siteId)?.mainAddress).toBe(site.mainAddress);
      return site.mainAddress;
    };
    // `www` is asked for first and verified last; a pending name leads nobody.
    const www = await nameSite(b.tenantId, siteId, `www.${DOMAIN}`, 'custom', 'pending');
    await setFeatures(b.tenantId, { 'sites.domains': true });
    expect(await main()).toBe(freeAddress);
    const shop = await nameSite(b.tenantId, siteId, `shop.${DOMAIN}`, 'custom');
    expect(await main()).toBe(shop);
    await platformApi().site_domain_activate(b.tenantId, www);
    expect(await main()).toBe(shop);
    await platformApi().site_domain_deactivate(b.tenantId, shop);
    expect(await main()).toBe(www);
    await setFeatures(b.tenantId, { 'sites.domains': false });
    expect(await main()).toBe(freeAddress);
  });

  it('the state of the bill: a read-only policy moves no address, an offer without own names does', async () => {
    const poor = await crmWorkspace();
    await setFeatures(poor.tenantId, { ...ALL_ON, 'sites.domains': true });
    const { id: siteId, freeAddress } = await make(poor);
    const own = await nameSite(poor.tenantId, siteId, `own.${DOMAIN}`, 'custom');
    const policy = `${run}-only-core`;
    const offers = [newId(), newId()] as const;
    await platformSql(
      'insert into platform.billing_policy (key, name, readonly_features) values ($1, $1, $2)',
      [policy, ['core']],
    );
    const setPolicy = (key: string | null) =>
      platformSql(
        'update platform.tenant_overrides set billing_policy = $2 where tenant_id = $1::uuid',
        [poor.tenantId, key],
      );
    try {
      await setPolicy(policy);
      await setOverdue(poor.tenantId, 15);
      app = testApp();
      expect(await ledTo(freeAddress)).toBe(own);
      expect(await ok('sites.get', { siteId }, poor)).toMatchObject({
        freeAddress,
        mainAddress: own,
      });
      // Without the feature itself it is the free one, for both.
      await setFeatures(poor.tenantId, { 'sites.domains': false });
      app = testApp();
      expect(await ledTo(freeAddress)).toBe(freeAddress);
      expect(await ok('sites.get', { siteId }, poor)).toMatchObject({ mainAddress: freeAddress });
      await setOverdue(poor.tenantId, null);
      await setFeatures(poor.tenantId, { 'sites.domains': true });
      app = testApp();
      expect(await ledTo(freeAddress)).toBe(own);
      // A trial whose offer leaves own names out, and such an offer without an end: the free one too.
      for (const [offerId, days] of [
        [offers[0], 10],
        [offers[1], null],
      ] as const) {
        await platformSql(
          `insert into platform.trial_offers (id, scope, code, plan_key, days, card_required,
             features_off, limits, created_by)
           select $1::uuid, 'campaign', $2, t.plan_key, $6::int, false, $3, '{}'::jsonb, $4::uuid
             from platform.tenants t where t.id = $5::uuid`,
          [offerId, `${policy}-${days}`, ['sites.domains'], newId(), poor.tenantId, days],
        );
        await platformSql(
          `update platform.tenant_billing
              set trial_ends_at = now() + $3::int * interval '1 day', trial_offer_id = $2::uuid
            where tenant_id = $1::uuid`,
          [poor.tenantId, offerId, days],
        );
        app = testApp();
        expect(await ledTo(freeAddress)).toBe(freeAddress);
        expect(await ok('sites.get', { siteId }, poor)).toMatchObject({ mainAddress: freeAddress });
      }
    } finally {
      await platformSql(
        `update platform.tenant_billing set trial_offer_id = null, trial_ends_at = null
          where trial_offer_id = any($1::uuid[])`,
        [offers],
      );
      await platformSql('delete from platform.trial_offers where id = any($1::uuid[])', [offers]);
      await setPolicy(null);
      await platformSql('delete from platform.billing_policy where key = $1', [policy]);
      app = testApp();
    }
  });
});

describe('the feature, the grant and the input', () => {
  const paths: { path: string; feature: string }[] = [];
  eachProcedure(contract, (path, procedure) => {
    const name = path.join('.');
    const { meta } = (procedure as unknown as { '~orpc': { meta: { feature: string } } })['~orpc'];
    // `sites.entries.*` has the same cases in ./site-entries.test.ts (TWS8S04n).
    if (/^(sites|siteImages)\.(?!entries\.)/.test(name))
      paths.push({ path: name, feature: meta.feature });
  });
  const ids = { siteId: newId(), versionId: newId(), fileId: newId() };
  /** A valid input of every procedure, about a site that is not there. */
  const input: Record<string, Record<string, unknown> | undefined> = {
    'sites.list': undefined,
    'sites.get': { siteId: ids.siteId },
    'sites.versions': { siteId: ids.siteId },
    'sites.create': { name: 'Example' },
    'sites.rename': { siteId: ids.siteId, name: 'Example' },
    'sites.previewLink': { siteId: ids.siteId, versionId: ids.versionId },
    'sites.endPreviewLinks': { siteId: ids.siteId, versionId: ids.versionId },
    'sites.approve': {
      siteId: ids.siteId,
      versionId: ids.versionId,
      sha256: 'a'.repeat(64),
      purpose: 'go_live',
      expectedRev: 1,
    },
    'sites.withdraw': { siteId: ids.siteId, versionId: ids.versionId },
    'sites.feedback': { siteId: ids.siteId, versionId: ids.versionId, text: 'x' },
    'sites.pause': { siteId: ids.siteId },
    'sites.resume': { siteId: ids.siteId },
    'sites.back': { siteId: ids.siteId, expectedRev: 1 },
    'sites.saveVersion': { siteId: ids.siteId, doc: docOf(1), basedOn: null },
    'siteImages.add': { siteId: ids.siteId, fileId: ids.fileId },
  };

  it('this file knows every procedure', () => {
    expect(paths.map((p) => p.path).sort()).toEqual(Object.keys(input).sort());
  });

  it('a site that is not there: NOT_FOUND', async () => {
    for (const { path } of paths) {
      if (path === 'sites.list' || path === 'sites.create') continue;
      const got = await call(path, input[path]);
      expect([path, got.status, got.data.code]).toEqual([path, 404, 'NOT_FOUND']);
    }
  });

  it('each names a feature that is off: NOT_FOUND', async () => {
    const plain = await crmWorkspace();
    const refusedAll = async (feature: string) => {
      app = testApp();
      for (const { path } of paths.filter((p) => p.feature === feature)) {
        const got = await call(path, input[path], plain);
        expect([path, got.status, got.data.code]).toEqual([path, 404, 'NOT_FOUND']);
      }
    };
    await refusedAll('sites.core');
    await setFeatures(plain.tenantId, { 'sites.core': true });
    await refusedAll('sites.edit');
    expect(await ok('sites.list', undefined, plain)).toEqual({ sites: [] });
    expect(new Set(paths.map((p) => p.feature))).toEqual(new Set(['sites.core', 'sites.edit']));
  }, 60_000);

  it('a member without `customize`, and nobody signed in', async () => {
    for (const { path } of paths) {
      for (const role of ['viewer', 'sales'] as const) {
        const got = await as(a.members[role].session)(path, input[path]);
        expect([path, role, got.status]).toEqual([path, role, 403]);
      }
      const nobody = await app.as(null, a.host).call(path, input[path]);
      expect([path, nobody.status]).toEqual([path, 401]);
    }
  });

  it('an id that is no UUID in lower case is a bad request', async () => {
    for (const { path } of paths) {
      for (const member of ['siteId', 'versionId', 'fileId', 'basedOn'] as const) {
        const given = input[path];
        if (!given || !Object.hasOwn(given, member)) continue;
        for (const bad of [newId().toUpperCase(), 'x', `${newId()} `, '']) {
          const got = await call(path, { ...given, [member]: bad });
          expect([path, member, bad, got.status]).toEqual([path, member, bad, 400]);
        }
      }
    }
  });

  it('a workspace that does not pay may still look, pause and take back, and nothing else', async () => {
    const poor = await crmWorkspace();
    await setFeatures(poor.tenantId, ALL_ON);
    const { id: siteId } = await make(poor);
    const [one, two] = [await save(siteId, 1, poor), await save(siteId, 2, poor)];
    await ok('sites.approve', yes(siteId, one), poor);
    await ok('sites.approve', yes(siteId, two, 1 + 1, 'test'), poor);
    const ending = ['sites.get', 'sites.pause', 'sites.withdraw', 'sites.endPreviewLinks'];
    for (const [days, code] of [
      [15, 'TENANT_READ_ONLY'],
      [31, 'TENANT_LOCKED'],
    ] as const) {
      await setOverdue(poor.tenantId, days);
      app = testApp();
      for (const { path } of paths) {
        const got = await call(path, input[path], poor);
        const reads = ['sites.list', 'sites.versions'].includes(path) && days === 15;
        if (ending.includes(path) || reads) expect([200, 404], path).toContain(got.status);
        else expect([path, got.data.code]).toEqual([path, code]);
      }
    }
    expect(await ok('sites.pause', { siteId }, poor)).toMatchObject({ status: 'paused' });
    await ok('sites.withdraw', { siteId, versionId: two.versionId }, poor);
    expect(await ok('sites.get', { siteId }, poor)).toMatchObject({ status: 'paused' });
    const { decisions } = await left(siteId, poor);
    expect(decisions.at(-1)).toMatchObject({ decision: 'withdrawn', version_id: two.versionId });
    app = testApp();
  }, 60_000);
});

describe('what is refused, and with which code', () => {
  it('creating: a bad name, and more sites than the workspace may have', async () => {
    for (const [name, code] of [
      ['', 'required'],
      ['   ', 'required'],
      ['x'.repeat(1000), 'too_long'],
    ] as const) {
      const got = await call('sites.create', { name });
      expect(got.status).toBe(422);
      expect(refusal(got)).toEqual(invalid('name', code));
    }
    const small = await crmWorkspace();
    await setFeatures(small.tenantId, ALL_ON);
    for (let n = 0; n < 3; n += 1) await make(small);
    const got = await call('sites.create', { name: 'Fourth' }, small);
    expect(got.status).toBe(422);
    expect(refusal(got)).toEqual(invalid('', 'site_limit'));
    expect((await ok<{ sites: Site[] }>('sites.list', undefined, small)).sites).toHaveLength(3);
  }, 60_000);

  it('creating without SITES_DOMAIN is our error: logged, answered as one, and naming nothing', async () => {
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const count = async () => (await ok<{ sites: Site[] }>('sites.list')).sites.length;
    const before = await count();
    vi.stubEnv('SITES_DOMAIN', '');
    const got = await call('sites.create', { name: 'Example' });
    expect(got.status).toBe(500);
    expect(got.data.code).toBe('INTERNAL_SERVER_ERROR');
    expect(JSON.stringify(got.data)).not.toMatch(/SITES|DOMAIN|sites:/);
    expect(said.mock.calls.flat().join(' ')).toContain('SITES_DOMAIN is not set');
    said.mockRestore();
    vi.stubEnv('SITES_DOMAIN', DOMAIN);
    expect(await count()).toBe(before);
  });

  it('a yes: the site changed, other content, nobody looks yet, it waits for staff', async () => {
    const { id: siteId } = await make();
    const [one, two] = [await save(siteId, 1), await save(siteId, 2)];
    const say = (v: Saved, over: Record<string, unknown> = {}) =>
      call('sites.approve', { ...yes(siteId, v), ...over });
    const changed = await say(one, { expectedRev: 7 });
    expect(changed.status).toBe(409);
    expect(refusal(changed)).toEqual(conflict('site_changed'));
    expect(refusal(await say(one, { sha256: two.sha256 }))).toEqual(conflict('site_other_content'));
    setRiskCheck(null);
    expect(refusal(await say(one))).toEqual(conflict('site_check_missing'));
    setRiskCheck(() => ['fake_bank']);
    expect(refusal(await say(one))).toEqual(conflict('site_waits_for_staff'));
    passEveryLook();
    expect(refusal(await say(one))).toEqual(conflict('site_waits_for_staff'));
    expect(refusal(await call('sites.previewLink', { siteId, versionId: one.versionId }))).toEqual(
      conflict('site_waits_for_staff'),
    );
    await clear(target(a), siteId, one.versionId);
    await ok('sites.approve', yes(siteId, one));
  });

  it('the live version cannot be withdrawn, nothing before it is no way back, nothing is no site to resume', async () => {
    const { id: siteId } = await make();
    expect(refusal(await call('sites.resume', { siteId }))).toEqual(conflict('site_no_version'));
    const v = await save(siteId, 1);
    await ok('sites.approve', yes(siteId, v));
    expect(refusal(await call('sites.withdraw', { siteId, versionId: v.versionId }))).toEqual(
      conflict('site_version_live'),
    );
    expect(refusal(await call('sites.back', { siteId, expectedRev: 2 }))).toEqual(
      conflict('site_no_previous'),
    );
    expect(refusal(await call('sites.back', { siteId, expectedRev: 1 }))).toEqual(
      conflict('site_changed'),
    );
  });

  it('a site staff stopped: every way online is refused, and its reason is a code', async () => {
    const { id: siteId } = await make();
    const v = await save(siteId, 1);
    await ok('sites.approve', yes(siteId, v));
    await stopSite(getTenantDb(a.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    expect(await ok('sites.get', { siteId })).toMatchObject({
      status: 'stopped',
      stoppedCode: 'fake_bank',
    });
    const { rev } = await ok('sites.get', { siteId });
    for (const [path, input] of [
      ['sites.approve', yes(siteId, v, rev)],
      ['sites.resume', { siteId }],
      ['sites.back', { siteId, expectedRev: rev }],
      ['sites.previewLink', { siteId, versionId: v.versionId }],
    ] as const) {
      expect([path, ...refusal(await call(path, input))]).toEqual([
        path,
        ...conflict('site_stopped'),
      ]);
    }
  });

  it('a document: every problem with its path under `doc`', async () => {
    const { id: siteId } = await make();
    const bad = { ...docOf(1), name: '', pages: 'none' };
    const got = await call('sites.saveVersion', { siteId, doc: bad, basedOn: null });
    expect(got.status).toBe(422);
    const issues = got.data.data?.issues ?? [];
    expect(issues.length).toBeGreaterThan(0);
    for (const { path } of issues) expect(path).toMatch(/^doc(\.|$)/);
    expect(issues.map((i) => i.path)).toContain('doc.pages');
    expect((await ok<{ versions: unknown[] }>('sites.versions', { siteId })).versions).toEqual([]);
    const text = await call('sites.feedback', {
      siteId,
      versionId: (await save(siteId, 1)).versionId,
      text: ' ',
    });
    expect(refusal(text)).toEqual(invalid('text', 'required'));
  });

  it("the ids of another site and of another company: NOT_FOUND, and nothing of the other's changes", async () => {
    const [mine, sister, theirs] = [await make(), await make(), await make(b)];
    const own = await save(mine.id, 1);
    for (const [other, ws] of [
      [sister, a],
      [theirs, b],
    ] as const) {
      const v = await save(other.id, 1, ws);
      const before = await left(other.id, ws);
      const versionCalls: [string, Record<string, unknown>][] = [
        ['sites.previewLink', {}],
        ['sites.endPreviewLinks', {}],
        ['sites.approve', { sha256: v.sha256, purpose: 'test', expectedRev: 1 }],
        ['sites.feedback', { text: 'x' }],
        ['sites.withdraw', {}],
      ];
      for (const [path, more] of versionCalls) {
        const got = await call(path, { siteId: mine.id, versionId: v.versionId, ...more });
        expect([path, got.status]).toEqual([path, 404]);
        expect(JSON.stringify(got.data)).not.toContain(v.versionId);
      }
      if (ws === b) {
        for (const [path, more] of versionCalls) {
          const got = await call(path, { siteId: other.id, versionId: own.versionId, ...more });
          expect([path, got.status]).toEqual([path, 404]);
        }
      }
      expect(await left(other.id, ws)).toEqual(before);
    }
    const listed = await ok<{ sites: Site[] }>('sites.list');
    expect(JSON.stringify(listed)).not.toContain(theirs.id);
  });
});

describe('who says yes: a person of the workspace, in a session of their own', () => {
  /** A site with two versions agreed to, the second live, and a third that waits for a yes. */
  async function prepared() {
    const { id: siteId } = await make();
    const [one, two, three] = [await save(siteId, 1), await save(siteId, 2), await save(siteId, 3)];
    await ok('sites.approve', yes(siteId, one));
    const { rev } = await ok('sites.approve', yes(siteId, two, 2));
    return { siteId, three, rev, before: await left(siteId) };
  }
  type Prepared = Awaited<ReturnType<typeof prepared>>;
  const approvals = ({ siteId, three, rev }: Prepared) => [
    yes(siteId, three, rev),
    yes(siteId, three, rev, 'test'),
  ];
  const nothing = async (site: Prepared) => expect(await left(site.siteId)).toEqual(site.before);

  it('support staff in a session of an admin, and the preview of a role: no yes, no back, no resume, no private link', async () => {
    const site = await prepared();
    const { siteId, rev } = site;
    const support = await supportSession(app, a.members.admin.userId, a);
    const { session } = a.members.admin;
    const callers = [
      ['support', as(support)],
      ['preview, live', as(session, a, { [PREVIEW_HEADER]: PREVIEW_VALUES.live })],
      ['preview', as(session, a, { [PREVIEW_HEADER]: PREVIEW_VALUES.readOnly })],
    ] as const;
    for (const [who, asked] of callers) {
      for (const input of approvals(site)) {
        const got = await asked('sites.approve', input);
        expect([who, got.status, got.data.code]).toEqual([who, 403, 'FORBIDDEN']);
      }
      const back = await asked('sites.back', { siteId, expectedRev: rev });
      expect([who, back.status]).toEqual([who, 403]);
      // A link would go on after the session, for whoever has it.
      const link = { siteId, versionId: site.three.versionId };
      const made = await asked('sites.previewLink', link);
      expect([who, made.status, made.data.code]).toEqual([who, 403, 'FORBIDDEN']);
      // What they said would read as the word of the member.
      const word = { ...link, text: 'Shorter' };
      const said = await asked('sites.feedback', word);
      expect([who, said.status, said.data.code]).toEqual([who, 403, 'FORBIDDEN']);
      // It does not even say whether the site is there.
      for (const [path, input] of [
        ['sites.approve', approvals(site)[0]],
        ['sites.previewLink', link],
        ['sites.feedback', word],
      ] as const) {
        const none = await asked(path, { ...input, siteId: newId() });
        expect([who, path, none.status]).toEqual([who, path, 403]);
      }
    }
    await nothing(site);
    await ok('sites.pause', { siteId });
    for (const [who, asked] of callers) {
      expect([who, (await asked('sites.resume', { siteId })).status]).toEqual([who, 403]);
    }
    expect(await ok('sites.get', { siteId })).toMatchObject({ status: 'paused' });
    // What only ends something support may do.
    const paused = await as(support)('sites.pause', { siteId });
    expect(paused.status).toBe(200);
    const ended = await as(support)('sites.endPreviewLinks', {
      siteId,
      versionId: site.three.versionId,
    });
    expect([ended.status, ended.data]).toEqual([200, { ended: 0 }]);
    // The admin whose session it was can.
    expect(await ok('sites.resume', { siteId })).toMatchObject({ status: 'live' });
    await ok('sites.previewLink', { siteId, versionId: site.three.versionId });
    await ok('sites.approve', yes(siteId, site.three, rev + 2));
  });

  it('a member without the grant', async () => {
    const site = await prepared();
    for (const role of ['viewer', 'sales', 'limited'] as const) {
      for (const input of approvals(site)) {
        const got = await as(a.members[role].session)('sites.approve', input);
        expect([role, got.status]).toEqual([role, 403]);
      }
    }
    await nothing(site);
  });

  it('an API key, also of a role with the grant', async () => {
    const site = await prepared();
    await setFeatures(a.tenantId, { 'api.keys': true });
    app = testApp();
    const { key } = await keyFor(a, ROLE_IDS.admin);
    expect((await v1(app, a.host, key, 'publicApi/self')).status).toBe(200);
    for (const input of approvals(site)) {
      expect((await v1(app, a.host, key, 'sites/approve', input)).status).toBe(404);
      const rpc = await app.fetch(
        new Request(`https://${a.host}/api/rpc/sites/approve`, {
          method: 'POST',
          headers: {
            origin: `https://${a.host}`,
            authorization: `Bearer ${key}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      expect(rpc.status).toBe(401);
    }
    await nothing(site);
  });

  it('a user of the portal', async () => {
    const site = await prepared();
    const email = `${unique('po')}@example.test`;
    await seedPortalUser({ tenantId: a.tenantId, email, status: 'active' });
    const host = portalHostFor(a.host.split('.')[0] as string);
    const { cookie } = await portalSignIn(email, host);
    const portal = portalApp();
    for (const input of approvals(site)) {
      const at = (where: string, to: { fetch(r: Request): Promise<Response> }) =>
        to.fetch(
          new Request(`https://${where}/api/rpc/sites/approve`, {
            method: 'POST',
            headers: { origin: `https://${where}`, cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ json: input }),
          }),
        );
      expect((await at(host, portal)).status).toBe(404);
      expect((await at(a.host, app)).status).toBe(401);
    }
    await nothing(site);
  });

  it('a step of a workflow, as a person or as a role, and a job', async () => {
    const site = await prepared();
    const admin = await contextOf(a.members.admin.session, a.host);
    const db = getTenantDb(a.tenantId);
    const { userId } = a.members.admin;
    const steps = await Promise.all([
      principalOf(db, { kind: 'user', userId, roleId: null }, `wf:${newId()}:${newId()}`),
      principalOf(
        db,
        { kind: 'role', userId: null, roleId: ROLE_IDS.admin },
        `wf:${newId()}:${newId()}`,
      ),
    ]);
    const job = { userId: null, staffId: null, requestId: `job:${newId()}` };
    for (const input of approvals(site)) {
      for (const { actor, store, policy } of steps) {
        // What a run has: rights and an actor, and no session.
        const { user: _u, session: _s, ...rest } = admin;
        const context = { ...rest, actor, store, policy } as unknown as TenantContext;
        await expect(callProcedure(procedures.sites.approve, input, { context })).rejects.toThrow(
          'without a tenant, member, session or access',
        );
      }
      // Not even in the context of a session: who acts is no person.
      for (const actor of [job, steps[1]?.actor ?? job]) {
        await expect(
          callProcedure(procedures.sites.approve, input, { context: { ...admin, actor } }),
        ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      }
    }
    await nothing(site);
  });

  it('the assistant: neither the yes nor a private link is an action, whatever the user confirms', async () => {
    const site = await prepared();
    const { siteId, three } = site;
    const admin = await contextOf(a.members.admin.session, a.host);
    for (const [path, input] of [
      ['sites.approve', approvals(site)[0]],
      ['sites.previewLink', { siteId, versionId: three.versionId }],
    ] as const) {
      expect(offeredAction(path)).toBeNull();
      expect(await cardOf(admin, path, input)).toEqual({ kind: 'hidden' });
      expect(await runAction(admin, path, input, 'confirmed')).toEqual({
        ok: false,
        code: 'NOT_FOUND',
      });
    }
    await nothing(site);
    // What it may prepare names the site and the version on its card.
    const { name } = await ok('sites.get', { siteId });
    const card = await cardOf(admin, 'sites.feedback', {
      siteId,
      versionId: three.versionId,
      text: 'Shorter',
    });
    expect(card).toMatchObject({
      kind: 'card',
      rows: [
        { labelKey: 'assistant:card.site', value: name },
        { labelKey: 'assistant:card.siteVersion', value: 3 },
        { labelKey: 'assistant:card.createdAt' },
        { labelKey: 'assistant:card.text', value: 'Shorter' },
      ],
    });
  });

  it('no other product file calls the yes of the store', () => {
    const root = join(import.meta.dirname, '../../../..');
    const naming: string[] = [];
    const look = (dir: string): void => {
      for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
        const path = `${dir}/${entry.name}`;
        if (entry.isDirectory()) {
          if (!['node_modules', 'test', 'e2e', 'dist', '.next', '.vercel'].includes(entry.name)) {
            look(path);
          }
        } else if (/\.(ts|tsx|mjs|js)$/.test(entry.name)) {
          if (/\bapproveVersion\b/.test(readFileSync(join(root, path), 'utf8'))) naming.push(path);
        }
      }
    };
    look('packages');
    look('apps');
    expect(naming.sort()).toEqual([
      'packages/server/src/procedures/sites.ts',
      'packages/server/src/sites/index.ts',
      'packages/server/src/sites/store.ts',
    ]);
  });
});

describe('a yes or a withdrawal that changes nothing', () => {
  it('answers the site and writes nothing, also two at once', async () => {
    const { id: siteId } = await make();
    const [one, two] = [await save(siteId, 1), await save(siteId, 2)];
    const live = await ok('sites.approve', yes(siteId, one));
    let before = await left(siteId);
    const again = await Promise.all([
      ok('sites.approve', yes(siteId, one, 2)),
      ok('sites.approve', yes(siteId, one, 2)),
      ok('sites.withdraw', { siteId, versionId: two.versionId }),
    ]);
    expect(again).toEqual([live, live, live]);
    expect(await left(siteId)).toEqual(before);

    await Promise.all([0, 1].map(() => ok('sites.approve', yes(siteId, two, 2, 'test'))));
    const after = await left(siteId);
    expect(after.decisions).toHaveLength(before.decisions.length + 1);
    expect(after.audit).toHaveLength(before.audit.length + 1);
    expect(after.events).toHaveLength(before.events.length + 1);

    before = after;
    const input = { siteId, versionId: two.versionId };
    await Promise.all([0, 1].map(() => ok('sites.withdraw', input)));
    const last = await left(siteId);
    expect(last.decisions).toHaveLength(before.decisions.length + 1);
    expect(last.audit).toHaveLength(before.audit.length + 1);
  });

  it('30 of each for a site and hour, then VALIDATION at the site', async () => {
    const { id: siteId } = await make();
    const v = await save(siteId, 1);
    const id = { siteId, versionId: v.versionId };
    for (let n = 0; n < 30; n += 1) {
      await ok('sites.approve', yes(siteId, v, 1, 'test'));
      await ok('sites.withdraw', id);
    }
    const before = await left(siteId);
    expect(before.decisions).toHaveLength(60);
    const got = await call('sites.approve', yes(siteId, v, 1, 'test'));
    expect(got.status).toBe(422);
    expect(refusal(got)).toEqual(invalid('siteId', 'rate_limited'));
    // Nothing to take back: no place is needed.
    await ok('sites.withdraw', id);
    expect(await left(siteId)).toEqual(before);
    // The yeses are more than an hour old, the withdrawals not: a yes, and no 31st withdrawal.
    await tenantSql(target(a), 'migrator', [
      [
        `update tenant.site_approvals set at = at - interval '61 minutes'
          where tenant_id = $1::uuid and site_id = $2::uuid and decision = 'yes'`,
        [a.tenantId, siteId],
      ],
    ]);
    await ok('sites.approve', yes(siteId, v, 1, 'test'));
    const agreed = await left(siteId);
    const back = await call('sites.withdraw', id);
    expect(back.status).toBe(422);
    expect(refusal(back)).toEqual(invalid('siteId', 'rate_limited'));
    expect(await left(siteId)).toEqual(agreed);
  }, 60_000);

  it('a pause of a paused site and a resume of a live one', async () => {
    const { id: siteId } = await make();
    await ok('sites.approve', yes(siteId, await save(siteId, 1)));
    for (const path of ['sites.resume', 'sites.pause', 'sites.resume']) {
      if (path === 'sites.pause' || (await ok('sites.get', { siteId })).status === 'paused') {
        await ok(path, { siteId });
      }
      const [site, before] = [await ok('sites.get', { siteId }), await left(siteId)];
      expect(await ok(path, { siteId })).toEqual(site);
      expect(await Promise.all([0, 1].map(() => ok(path, { siteId })))).toEqual([site, site]);
      expect(await left(siteId)).toEqual(before);
    }
  });
});

describe('while the platform does not tell the names of the websites', () => {
  it('no change is made whose answer fails', async () => {
    const { id: siteId } = await make();
    const [one, two, three] = [await save(siteId, 1), await save(siteId, 2), await save(siteId, 3)];
    await ok('sites.approve', yes(siteId, one));
    await ok('sites.approve', yes(siteId, two, 2));
    const before = [await ok('sites.get', { siteId }), await left(siteId)];
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    names.answers = 0;
    for (const [path, input] of [
      ['sites.rename', { name: 'Other' }],
      ['sites.previewLink', { versionId: one.versionId }],
      ['sites.approve', yes(siteId, three, 3)],
      ['sites.feedback', { versionId: one.versionId, text: 'x' }],
      ['sites.withdraw', { versionId: one.versionId }],
      ['sites.back', { expectedRev: 3 }],
      ['sites.pause', {}],
    ] as const) {
      expect([path, (await call(path, { siteId, ...input })).status]).toEqual([path, 500]);
    }
    names.answers = null;
    said.mockRestore();
    expect([await ok('sites.get', { siteId }), await left(siteId)]).toEqual(before);
  });

  it('a new website is answered with what its creation knows', async () => {
    const count = async () => (await ok<{ sites: Site[] }>('sites.list')).sites.length;
    const before = await count();
    // Asked once, for the free address.
    names.answers = 1;
    const made = await call<Site>('sites.create', { name: `Example ${unique('')}` });
    expect(made.status).toBe(200);
    names.answers = null;
    expect(await ok('sites.get', { siteId: made.data.id })).toEqual(made.data);
    expect(await count()).toBe(before + 1);
  });
});

describe('a private link', () => {
  it('opens exactly this version for seven days; the address is in the answer and nowhere else', async () => {
    const { id: siteId, freeAddress } = await make();
    const v = await save(siteId, 1);
    const since = Date.now();
    const link = await ok<{ url: string; expiresAt: string }>('sites.previewLink', {
      siteId,
      versionId: v.versionId,
    });
    const expires = Date.parse(link.expiresAt) - PREVIEW_TTL_MS;
    expect(Math.abs(expires - since)).toBeLessThan(10_000);
    const { host, pathname } = new URL(link.url);
    expect(host).toBe(freeAddress);
    const token = pathname.split('/').at(-1) as string;
    const opened = await openPreview({ tenantId: a.tenantId, siteId, host }, token);
    expect(opened).toMatchObject({ versionId: v.versionId });
    expect(JSON.stringify(await left(siteId))).not.toContain(token);
    const stored = await rowsOf(
      target(a),
      'select to_jsonb(x) as row from tenant.site_previews x where tenant_id = $1::uuid and version_id = $2::uuid',
      [a.tenantId, v.versionId],
    );
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);
  });

  it('20 of a site at most; the company ends those of a version, and has places again', async () => {
    const { id: siteId } = await make();
    const v = await save(siteId, 1);
    const input = { siteId, versionId: v.versionId };
    const links: string[] = [];
    for (let n = 0; n < 20; n += 1) {
      links.push((await ok<{ url: string }>('sites.previewLink', input)).url);
    }
    const before = await left(siteId);
    const more = await call('sites.previewLink', input);
    expect([more.status, ...refusal(more)]).toEqual([422, ...invalid('versionId', 'too_many')]);
    expect(await left(siteId)).toEqual(before);
    expect(await ok('sites.endPreviewLinks', input)).toEqual({ ended: 20 });
    for (const url of links) {
      const { host, pathname } = new URL(url);
      const token = pathname.split('/').at(-1) as string;
      expect(await openPreview({ tenantId: a.tenantId, siteId, host }, token)).toBeNull();
    }
    const after = await left(siteId);
    expect(await ok('sites.endPreviewLinks', input)).toEqual({ ended: 0 });
    expect(await left(siteId)).toEqual(after);
    await ok('sites.previewLink', input);
  }, 60_000);

  it('a site without a free address: our error, and no link is made; a version that is not there stays that', async () => {
    const siteId = await emptySite(target(a));
    const v = await save(siteId, 1);
    const before = await left(siteId);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const got = await call('sites.previewLink', { siteId, versionId: v.versionId });
    said.mockRestore();
    expect([got.status, got.data.code]).toEqual([500, 'INTERNAL_SERVER_ERROR']);
    expect((await call('sites.previewLink', { siteId, versionId: newId() })).status).toBe(404);
    expect(await left(siteId)).toEqual(before);
    const links = await rowsOf(
      target(a),
      'select 1 from tenant.site_previews where tenant_id = $1::uuid and version_id = $2::uuid',
      [a.tenantId, v.versionId],
    );
    expect(links).toEqual([]);
  });
});

describe('siteImages.add', () => {
  /** Uploads as the product does: the start, the bytes to the link, the end, and the scan. */
  async function upload(
    bytes: Uint8Array,
    { name = 'team.png', type = 'image/png', scan = true, session = a.members.admin.session } = {},
  ): Promise<string> {
    const me = app.as(session, a.host);
    const started = await me.call('files.uploadStart', {
      name,
      size: bytes.byteLength,
      contentType: type,
      sha256: sha256Hex(bytes),
    });
    expect(started.status, JSON.stringify(started.data)).toBe(200);
    const { fileId, upload: link } = started.data as {
      fileId: string;
      upload: { url: string; method: string; headers: Record<string, string> };
    };
    const put = await app.fetch(
      new Request(new URL(link.url, `https://${a.host}`), {
        method: link.method,
        headers: link.headers,
        body: Buffer.from(bytes),
      }),
    );
    expect(put.status).toBe(200);
    const done = await me.call('files.uploadComplete', { fileId });
    expect(done.status, JSON.stringify(done.data)).toBe(200);
    if (scan) {
      const db = getTenantDb(a.tenantId);
      await scanUpload(jobContext(FILES_SCAN_JOB, db, { fileId }));
    }
    return fileId;
  }
  const png = (width = 64, height = 48) => pngOfRaster(quarters(width, height));
  /** The objects of the store in a folder; each has a file with its facts beside it. */
  const filesOf = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.endsWith('.json'))
      .map((entry) => join(entry.parentPath, entry.name))
      .sort();
  const imagesOf = (siteId: string) =>
    rowsOf<{ id: string; sizes: { fileId: string; bytes: number }[] }>(
      target(a),
      'select id::text as id, sizes from tenant.site_images where tenant_id = $1::uuid and site_id = $2::uuid',
      [a.tenantId, siteId],
    );
  const setFile = (fileId: string, set: string) =>
    tenantSql(target(a), 'migrator', [
      [
        `update tenant.file_objects set ${set} where tenant_id = $1::uuid and id = $2::uuid`,
        [a.tenantId, fileId],
      ],
    ]);

  it('takes a scanned upload; the same picture again is the same one, and leaves no file', async () => {
    const dir = useLocalStore();
    const { id: siteId } = await make();
    const fileId = await upload(png());
    const added = await ok<{ imageId: string; width: number; height: number }>('siteImages.add', {
      siteId,
      fileId,
    });
    expect(added).toEqual({ imageId: expect.stringMatching(ID), width: 64, height: 48 });
    const [stored] = await imagesOf(siteId);
    expect(stored?.id).toBe(added.imageId);
    const smallest = await siteImage({ tenantId: a.tenantId, siteId }, added.imageId, 480);
    expect(smallest).not.toBeNull();
    const files = filesOf(dir);
    const before = await left(siteId);
    // The same bytes under another upload, and the same upload again: nothing is added or written.
    const twice = await upload(png());
    expect(await ok('siteImages.add', { siteId, fileId: twice })).toEqual(added);
    expect(await ok('siteImages.add', { siteId, fileId })).toEqual(added);
    expect(filesOf(dir)).toHaveLength(files.length + 1);
    expect(await imagesOf(siteId)).toHaveLength(1);
    expect(await left(siteId)).toEqual(before);
    const { audit, events } = before;
    expect(audit.slice(1)).toEqual([
      {
        action: 'site.image.add',
        user: a.members.admin.userId,
        detail: { imageId: added.imageId },
      },
    ]);
    expect(events.slice(1)).toEqual([
      { topic: 'site.image.added', payload: { siteId, imageId: added.imageId } },
    ]);
    expect(JSON.stringify([audit, events])).not.toContain('team');
  });

  it('two at once of one picture: one image, and only its files', async () => {
    const dir = useLocalStore();
    const { id: siteId } = await make();
    const uploads = [await upload(png(80, 60)), await upload(png(80, 60))];
    const answers = await Promise.all(
      uploads.map((fileId) => ok<{ imageId: string }>('siteImages.add', { siteId, fileId })),
    );
    expect(answers[0]).toEqual(answers[1]);
    const images = await imagesOf(siteId);
    expect(images).toHaveLength(1);
    expect(filesOf(dir)).toHaveLength(uploads.length + (images[0]?.sizes.length ?? 0));
    const { audit, events } = await left(siteId);
    // The creation and one picture.
    expect([audit.length, events.length]).toEqual([2, 2]);
  });

  it('taken away by another call: once it is added again, twice is CONFLICT site_image_gone', async () => {
    const dir = useLocalStore();
    const { id: siteId } = await make();
    const fileId = await upload(png(90, 60));
    const before = [filesOf(dir), await left(siteId)];

    pictures.takenAway = 2;
    const refused = await call('siteImages.add', { siteId, fileId });
    expect([refused.status, refusal(refused)]).toEqual([409, conflict('site_image_gone')]);
    expect(await imagesOf(siteId)).toEqual([]);
    expect([filesOf(dir), await left(siteId)]).toEqual(before);

    pictures.takenAway = 1;
    const { imageId } = await ok<{ imageId: string }>('siteImages.add', { siteId, fileId });
    expect(pictures.takenAway).toBe(0);
    const [image, ...more] = await imagesOf(siteId);
    expect([image?.id, more]).toEqual([imageId, []]);
    expect(filesOf(dir)).toHaveLength(1 + (image?.sizes.length ?? 0));
  });

  it('any other file is not there: unscanned, refused, held, removed, of a colleague, of another kind', async () => {
    const { id: siteId } = await make();
    const add = async (fileId: string) => (await call('siteImages.add', { siteId, fileId })).status;
    expect(await add(await upload(png(), { scan: false }))).toBe(404);
    const infected = await upload(
      bytesOf('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
      { name: 'note.txt', type: 'text/plain' },
    );
    expect(await add(infected)).toBe(404);
    // The colleague's upload: neither for the admin, nor by the colleague, who lacks the grant.
    const { session } = a.members.sales;
    const theirs = await upload(png(), { session });
    expect(await add(theirs)).toBe(404);
    expect((await as(session)('siteImages.add', { siteId, fileId: theirs })).status).toBe(403);

    const fileId = await upload(png());
    for (const set of [
      'record_id = gen_random_uuid()',
      'attached_at = now()',
      'deleted_at = now()',
      `kind = 'intake_file'`,
      `status = 'failed'`,
    ]) {
      const column = set.split(' ')[0] as string;
      const back = {
        kind: `'attachment'`,
        status: `'clean'`,
      }[column];
      await setFile(fileId, set);
      expect([set, await add(fileId)]).toEqual([set, 404]);
      await setFile(fileId, `${column} = ${back ?? 'null'}`);
    }
    expect(await imagesOf(siteId)).toEqual([]);
    expect(await add(fileId)).toBe(200);
  });

  it('what is no picture, or too large a one: VALIDATION at the file, and nothing is stored', async () => {
    const dir = useLocalStore();
    const { id: siteId } = await make();
    const cases: [string, Uint8Array, { name: string; type: string } | undefined][] = [
      ['picture_kind', bytesOf('only words'), { name: 'a.txt', type: 'text/plain' }],
      ['picture_bytes', Buffer.concat([png(), Buffer.alloc(10_485_760)]), undefined],
      ['picture_broken', png().subarray(0, 200), undefined],
      ['picture_pixels', pngBomb(1), undefined],
    ];
    for (const [code, bytes, more] of cases) {
      const fileId = await upload(bytes, more);
      const before = filesOf(dir);
      const got = await call('siteImages.add', { siteId, fileId });
      const [name, issues] = refusal(got);
      expect([code, got.status, name]).toEqual([code, 422, 'VALIDATION']);
      if (code !== 'picture_pixels') expect(issues).toEqual([['fileId', code]]);
      else expect(issues).toEqual([['fileId', expect.stringMatching(/^picture_/)]]);
      expect(filesOf(dir)).toEqual(before);
    }
    expect(await imagesOf(siteId)).toEqual([]);
  }, 60_000);

  it('no room left: QUOTA_EXCEEDED for the bytes of all its sizes, and nothing is stored', async () => {
    const dir = useLocalStore();
    const { id: siteId } = await make();
    const small = await upload(png(100, 100));
    const large = await upload(pngOfRaster(gradient(900, 600)));
    await ok('siteImages.add', { siteId, fileId: small });
    const [image] = await imagesOf(siteId);
    const bytes = (image?.sizes ?? []).reduce((sum, size) => sum + size.bytes, 0);
    const limit = 1_000_000;
    let used = limit - bytes;
    const day = new Date().toISOString().slice(0, 10);
    const kept = setQuotaUsage(
      quotaUsageCache({
        ttlMs: 0,
        read: async () => [
          { metric: 'storage_bytes', latest: used, latestDay: day, monthSum: used },
        ],
      }),
    );
    try {
      await setLimits(a, { 'sites.max': 1000, 'limits.enforce': 1, 'storage.bytes': limit });
      app = testApp();
      const before = filesOf(dir);
      const got = await call('siteImages.add', { siteId, fileId: large });
      expect(got.status).toBe(402);
      expect(got.data).toMatchObject({
        code: 'QUOTA_EXCEEDED',
        data: { key: 'storage.bytes', used, limit },
      });
      expect(filesOf(dir)).toEqual(before);
      expect(await imagesOf(siteId)).toHaveLength(1);
      // Exactly as much as fits: another site takes the small one; a byte more used, and it does not.
      const { id: second } = await make();
      await ok('siteImages.add', { siteId: second, fileId: small });
      used += 1;
      const { id: third } = await make();
      expect((await call('siteImages.add', { siteId: third, fileId: small })).status).toBe(402);
      // A picture the site has needs no room, and one byte is left; with none the request path
      // refuses every procedure that carries this quota.
      used = limit - 1;
      const again = await ok('siteImages.add', { siteId, fileId: small });
      expect(again).toMatchObject({ imageId: image?.id });
      used = limit;
      expect((await call('siteImages.add', { siteId, fileId: small })).status).toBe(402);
    } finally {
      setQuotaUsage(kept);
      await setLimits(a, { 'sites.max': 1000 });
      app = testApp();
    }
  });

  it('without an object store: CONFLICT files_not_configured, as the uploads', async () => {
    const { id: siteId } = await make();
    const fileId = await upload(png());
    vi.stubEnv('FILES_DIR', '');
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('APP_ENV', 'production');
    // Only the handler: the rest of the process answers in production what it is set up for.
    const context = await inTest(() => contextOf(a.members.admin.session, a.host));
    await expect(
      callProcedure(procedures.siteImages.add, { siteId, fileId }, { context }),
    ).rejects.toMatchObject({ code: 'CONFLICT', data: { reason: 'files_not_configured' } });
  });
});

/** Runs with the environment of a test, inside a case that has set the one of production. */
async function inTest<T>(run: () => Promise<T>): Promise<T> {
  const kept = { NODE_ENV: process.env.NODE_ENV ?? '', APP_ENV: process.env.APP_ENV ?? '' };
  vi.stubEnv('NODE_ENV', 'test');
  vi.stubEnv('APP_ENV', 'test');
  try {
    return await run();
  } finally {
    vi.stubEnv('NODE_ENV', kept.NODE_ENV);
    vi.stubEnv('APP_ENV', kept.APP_ENV);
  }
}
