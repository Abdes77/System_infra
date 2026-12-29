// The files a portal user gets (T20BS05c; docs/design/part-20.md 4.3, part-03.md D14): `portal.files.info`
// and `portal.files.download`, over HTTP on the portal host with the local object store. A file is
// reached only through a record the portal user reads and a field they see; everything else is
// `NOT_FOUND`, and so is a tenant without `files.attachments`. A link is signed for a clean file
// only. The link of the local stand-in is served by the member app alone (docs/DECISIONS.md); a
// bucket's link is the bucket's own. Tenants of this file only.
import type { ConfigObject } from '@erp/config';
import { effectiveConfig, toSchemaView } from '@erp/config';
import { commitVersion, loadConfigInput } from '@erp/config/server';
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { createRecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOCAL_DOWNLOAD_PATH,
  localObjectStore,
  readLocalToken,
} from '../../src/adapters/object-store.ts';
import { tenantDomain } from '../../src/domain.ts';
import { DOWNLOAD_LINK_SECONDS } from '../../src/files/held.ts';
import { portalHostFor } from '../../src/portal/domain.ts';
import { portalApp, portalSignIn, seedPortalUser, testApp } from '../../src/testing.ts';
import { bytesOf, queryOf, useLocalStore, useS3Store } from '../files/support.ts';
import { callAs } from '../isolation/api.ts';
import { overrideFeatures } from '../permissions/support.ts';

const FILES = 'files.attachments';
/** The member who uploaded: a save claims only the files of its own user. */
const clerk = { userId: newId(), staffId: null, requestId: 'portal-files-seed' };
type Body = Record<string, unknown>;
const en = (text: string) => ({ en: text });

const [ACCOUNT, NAME, PAPERS, MORE, SECRET] = [newId(), newId(), newId(), newId(), newId()];
const CUSTOMER = newId();
const entry = (id: string, kind: string, key: string, body: Body) =>
  ({ id, kind, key, rev: 1, body }) as unknown as ConfigObject;
const field = (id: string, key: string, kind = 'attachment') =>
  entry(id, 'field', key, { typeId: ACCOUNT, name: en(key), order: 1, type: kind });
const linked = {
  v: 1,
  root: { op: 'eq', left: { field: 'id' }, right: { var: 'user.portalRecord' } },
};
const objects = [
  entry(ACCOUNT, 'record_type', 'x_account', {
    name: en('Account'),
    pluralName: en('Accounts'),
    storage: 'json',
    labelFieldId: NAME,
  }),
  field(NAME, 'x_name', 'text'),
  field(PAPERS, 'x_papers'),
  field(MORE, 'x_more'),
  field(SECRET, 'x_secret'),
  entry(CUSTOMER, 'role', 'x_customers', {
    name: en('Customers'),
    audience: 'portal',
    grants: {},
    rules: { [ACCOUNT]: { read: { allow: true, when: linked }, fields: { [SECRET]: 'hidden' } } },
  }),
];

interface Company {
  cookie: string;
  account: string;
  /** The file of each field, `paper` with its bytes in the store. */
  paper: string;
  more: string;
  secret: string;
}
interface World {
  tenant: TestTenant;
  host: string;
  ann: Company;
  ben: Company;
}
interface Info {
  files: { id: string; name: string; status: string }[];
}
interface Link {
  url: string;
  expiresAt: string;
}
interface Failure {
  code?: string;
  data?: { reason?: string };
}
const made: string[] = [];
const PAPER = 'the paper of the customer';

const tsql = (t: TestTenant, text: string, more: unknown[] = []) =>
  withConn('migrator', t.target, async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [t.tenantId]);
    await c.query(text, [t.tenantId, ...more]);
    await c.query('commit');
  });

async function build(features: Record<string, boolean>): Promise<World> {
  const tenant = await createTestTenant();
  made.push(tenant.tenantId);
  await overrideFeatures(tenant.tenantId, features);
  const db = getTenantDb(tenant.tenantId);
  await commitVersion(db, clerk, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: { schemaVersion: 2, objects },
  });
  const system = createRecordStore({
    db,
    schema: toSchemaView(effectiveConfig(await loadConfigInput(tenant.tenantId, []))),
    policy: systemPolicy(),
    actor: clerk,
  });
  const host = portalHostFor(tenant.subdomain);
  const fileOf = async (name: string) => {
    const id = newId();
    await tsql(
      tenant,
      `insert into tenant.file_objects
         (tenant_id, id, kind, name, content_type, size, status, uploaded_by)
       values ($1::uuid, $2::uuid, 'attachment', $3, 'text/plain', $4, 'clean', $5::uuid)`,
      [id, name, PAPER.length, clerk.userId],
    );
    return id;
  };
  const company = async (who: string): Promise<Company> => {
    const [paper, more, secret] = [
      await fileOf(`${who}-paper.txt`),
      await fileOf(`${who}-more.txt`),
      await fileOf(`${who}-secret.txt`),
    ];
    await localObjectStore()?.writeOnce({
      tenantId: tenant.tenantId,
      fileId: paper,
      contentType: 'text/plain',
      bytes: bytesOf(PAPER),
    });
    const values = {
      [NAME]: `Company of ${who}`,
      [PAPERS]: [paper],
      [MORE]: [more],
      [SECRET]: [secret],
    };
    const { id } = await system.create(ACCOUNT, { values });
    const email = `${who}@${host}`;
    const record = { typeId: ACCOUNT, id };
    await seedPortalUser({ tenantId: tenant.tenantId, email, record, roleIds: [CUSTOMER] });
    const { cookie } = await portalSignIn(email, host);
    return { cookie, account: id, paper, more, secret };
  };
  return { tenant, host, ann: await company('ann'), ben: await company('ben') };
}

const app = portalApp();
let w: World;
let without: World;
let objectsDir: string;

const call = async <T>(procedure: string, input: Body, of = w, api = app) => {
  const answer = await callAs(api, { host: of.host, cookie: of.ann.cookie }, procedure, input);
  return answer as { status: number; data: T & Failure };
};
const info = (recordId: string, fieldId: string, of = w) =>
  call<Info>('portal.files.info', { typeId: ACCOUNT, recordId, fieldId }, of);
const download = (recordId: string, fieldId: string, fileId: string, of = w, api = app) =>
  call<Link>('portal.files.download', { typeId: ACCOUNT, recordId, fieldId, fileId }, of, api);

beforeAll(async () => {
  objectsDir = useLocalStore();
  [w, without] = await Promise.all([build({ [FILES]: true }), build({ [FILES]: false })]);
  vi.unstubAllEnvs();
}, 60_000);
beforeEach(() => {
  useLocalStore();
  vi.stubEnv('FILES_DIR', objectsDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  for (const id of made) await purgeTenant(id);
});

describe('a file the portal user sees', () => {
  it('info names it, and download signs a 60-second link to its bytes', async () => {
    const { ann } = w;
    const listed = await info(ann.account, PAPERS);
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect(listed.data.files).toMatchObject([
      { id: ann.paper, name: 'ann-paper.txt', status: 'clean' },
    ]);
    const before = Date.now();
    const link = await download(ann.account, PAPERS, ann.paper);
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    const left = Date.parse(link.data.expiresAt) - before;
    expect(left).toBeGreaterThan((DOWNLOAD_LINK_SECONDS - 2) * 1000);
    expect(left).toBeLessThanOrEqual((DOWNLOAD_LINK_SECONDS + 1) * 1000 + Date.now() - before);
    const { url } = link.data;
    expect(url.startsWith(LOCAL_DOWNLOAD_PATH)).toBe(true);
    expect(readLocalToken(url.slice(LOCAL_DOWNLOAD_PATH.length), 'download')).toMatchObject({
      tenantId: w.tenant.tenantId,
      fileId: ann.paper,
      contentType: 'application/octet-stream',
    });
    // The stand-in's link opens on the workspace host, and a portal host has no such route.
    const member = `https://${w.tenant.subdomain}.${tenantDomain()}`;
    const got = await testApp().fetch(new Request(new URL(url, member)));
    expect([got.status, await got.text()]).toEqual([200, PAPER]);
    const onPortal = await app.fetch(new Request(new URL(url, `https://${w.host}`)));
    expect(onPortal.status).toBe(404);
  });

  it('with a bucket the link is the bucket’s own, for the tenant’s object', async () => {
    useS3Store('erp-files-portal');
    const link = await download(w.ann.account, PAPERS, w.ann.paper);
    expect(link.status, JSON.stringify(link.data)).toBe(200);
    const url = new URL(link.data.url);
    expect(url.protocol).toBe('https:');
    expect(url.host).toContain('erp-files-portal');
    expect(url.pathname).toContain(w.tenant.tenantId);
    expect(url.pathname).toContain(w.ann.paper);
    expect(queryOf(link.data.url)['X-Amz-Expires']).toBe(String(DOWNLOAD_LINK_SECONDS));
  });
});

describe('NOT_FOUND', () => {
  it('for a hidden field, another company’s record and a file of another field, as for what never was', async () => {
    const { ann, ben } = w;
    const none = await info(newId(), PAPERS);
    expect([none.status, none.data.code]).toEqual([404, 'NOT_FOUND']);
    for (const [what, recordId, fieldId] of [
      ['a hidden field', ann.account, SECRET],
      ["another company's record", ben.account, PAPERS],
      ['a field that holds no files', ann.account, NAME],
      ['a field that never was', ann.account, newId()],
    ] as const) {
      expect(await info(recordId, fieldId), what).toEqual(none);
    }
    for (const [what, recordId, fieldId, fileId] of [
      ['a file of a hidden field', ann.account, SECRET, ann.secret],
      ['a hidden file through a field they see', ann.account, PAPERS, ann.secret],
      ['a file of another field', ann.account, PAPERS, ann.more],
      ["another company's record", ben.account, PAPERS, ben.paper],
      ["another company's file through their own record", ann.account, PAPERS, ben.paper],
      ['a file that never was', ann.account, PAPERS, newId()],
    ] as const) {
      expect(await download(recordId, fieldId, fileId), what).toEqual(none);
    }
    // The control: the other field gives its own file.
    expect((await download(ann.account, MORE, ann.more)).status).toBe(200);
  });

  it('for a tenant without files.attachments, whose records still answer', async () => {
    const { ann } = without;
    const none = { status: 404, code: 'NOT_FOUND' };
    for (const res of [
      await info(ann.account, PAPERS, without),
      await download(ann.account, PAPERS, ann.paper, without),
    ]) {
      expect({ status: res.status, code: res.data.code }).toEqual(none);
    }
    const record = { typeId: ACCOUNT, id: ann.account };
    expect((await call('portal.records.get', record, without)).status).toBe(200);
  });
});

describe('CONFLICT', () => {
  it('file_not_ready while the scan runs, file_blocked for what it refused or what is deleted', async () => {
    const { ann, tenant } = w;
    const set = (sql: string) =>
      tsql(tenant, `update tenant.file_objects set ${sql} where tenant_id = $1 and id = $2::uuid`, [
        ann.more,
      ]);
    for (const [sql, reason] of [
      [`status = 'scanning'`, 'file_not_ready'],
      [`status = 'infected'`, 'file_blocked'],
      [`status = 'failed'`, 'file_blocked'],
      [`status = 'clean', deleted_at = now()`, 'file_blocked'],
    ] as const) {
      await set(sql);
      const res = await download(ann.account, MORE, ann.more);
      expect([res.status, res.data.code], sql).toEqual([409, 'CONFLICT']);
      expect(res.data.data, sql).toEqual({ reason });
    }
    await set('deleted_at = null');
    expect((await download(ann.account, MORE, ann.more)).status).toBe(200);
  });

  it('files_not_configured without a bucket in production: the portal starts and info still answers', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('FILES_S3_BUCKET', '');
    const started = portalApp();
    const res = await download(w.ann.account, PAPERS, w.ann.paper, w, started);
    expect([res.status, res.data.code]).toEqual([409, 'CONFLICT']);
    expect(res.data.data).toEqual({ reason: 'files_not_configured' });
    expect((await info(w.ann.account, PAPERS)).status).toBe(200);
    // Still nothing but NOT_FOUND for a file they may not see.
    expect((await download(w.ben.account, PAPERS, w.ben.paper, w, started)).status).toBe(404);
  });
});
