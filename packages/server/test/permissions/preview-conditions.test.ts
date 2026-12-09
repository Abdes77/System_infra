// When a request is a preview, and that nothing else is one (T04S03 review; configuration.md
// §8.2, §8.3): `previewOptions` over every header value, feature and grant; over HTTP, another
// value of the header, a user without a `config.*` grant and a tenant without the feature
// `builder` are answered from the published version and may write as without the header; and the
// CSV import, the other way a record is written, is refused in a read-only preview and stores
// its rows only with `live` for a holder of `config.publish`.
import { applyDraftOps, getDraft } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { CONFIG_GRANT_KEYS, GRANT_KEYS, type GrantKey, type Grants } from '@erp/permissions';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_VALUES, previewOptions } from '../../src/context.ts';
import { testApp } from '../../src/testing.ts';
import {
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';
import { type GrantWorkspace, grantWorkspace } from './support.ts';

const actor = { userId: null, staffId: null, requestId: 'preview-conditions-test' };
const grantsWith = (...keys: GrantKey[]): Grants =>
  Object.fromEntries(GRANT_KEYS.map((key) => [key, keys.includes(key)])) as Grants;
const EDIT_KEYS = CONFIG_GRANT_KEYS.filter((key) => key !== 'config.publish');
/** Values of the header that ask for nothing, as a request can carry them. */
const OTHER_VALUES = ['', '0', '2', 'true', 'yes', 'LIVE', 'Live', '1, 1', '1,live'];

describe('previewOptions', () => {
  const builder = ['core', 'builder'];

  it('is a preview only for the header `1` or `live`', () => {
    const publisher = grantsWith('config.publish');
    expect(previewOptions(null, builder, publisher)).toBeNull();
    // Space around a value never reaches the function: HTTP strips it from a header.
    for (const value of [...OTHER_VALUES, ' 1', '1 ', 'live ']) {
      expect(previewOptions(value, builder, publisher), JSON.stringify(value)).toBeNull();
    }
    expect(PREVIEW_HEADER).toBe('x-config-preview');
    expect(PREVIEW_VALUES).toEqual({ readOnly: '1', live: 'live' });
  });

  it('is no preview without the feature `builder` or without a `config.*` grant', () => {
    const everything = grantsWith(...GRANT_KEYS);
    for (const header of ['1', 'live']) {
      expect(previewOptions(header, ['core'], everything), header).toBeNull();
      expect(previewOptions(header, [], everything), header).toBeNull();
      expect(previewOptions(header, builder, grantsWith()), header).toBeNull();
      expect(previewOptions(header, builder, grantsWith('manageMembers')), header).toBeNull();
    }
  });

  it('gives a user who may not publish the pages stack, read-only, also with `live`', () => {
    for (const key of EDIT_KEYS) {
      for (const header of ['1', 'live']) {
        expect(previewOptions(header, builder, grantsWith(key)), `${key} ${header}`).toEqual({
          stack: 'pages',
          readOnly: true,
        });
      }
    }
    // Every grant but `config.publish` is still no publisher.
    expect(previewOptions('live', builder, grantsWith(...EDIT_KEYS, 'manageMembers'))).toEqual({
      stack: 'pages',
      readOnly: true,
    });
  });

  it('gives a holder of `config.publish` the whole draft, writable only with `live`', () => {
    for (const grants of [grantsWith('config.publish'), grantsWith(...GRANT_KEYS)]) {
      expect(previewOptions('1', builder, grants)).toEqual({ stack: 'full', readOnly: true });
      expect(previewOptions('live', builder, grants)).toEqual({ stack: 'full', readOnly: false });
    }
  });
});

interface Row {
  id: string;
  version: number;
}
interface Resolved {
  pages: { id: string }[];
}
type Headers = Record<string, string>;
type Caller = (
  m: Member,
  host: string,
  procedure: string,
  input?: unknown,
  headers?: Headers,
) => Promise<{ status: number; data: unknown }>;

/** Calls through an app made after the features were set (the tenant state is cached per app). */
function callerOf(app: ReturnType<typeof testApp>): Caller {
  return async (m, host, procedure, input, headers = {}) => {
    const res = await app.fetch(
      new Request(`https://${host}/api/rpc/${procedure.split('.').join('/')}`, {
        method: 'POST',
        headers: {
          origin: `https://${host}`,
          cookie: m.session.cookie,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    const text = await res.text();
    return { status: res.status, data: text ? (JSON.parse(text) as { json?: unknown }).json : {} };
  };
}

async function setFeature(tenantId: string, key: string, on: boolean): Promise<void> {
  const patch = JSON.stringify({ [key]: on });
  await withConn('migrator', 'platform', async (c) => {
    await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [key]);
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::jsonb)
       on conflict (tenant_id) do update
         set features = platform.tenant_overrides.features || $2::jsonb`,
      [tenantId, patch],
    );
  });
}

const draftPage = (id: string, key: string) => ({
  op: 'add',
  object: {
    id,
    kind: 'page',
    key,
    body: {
      title: { en: key },
      params: [],
      vars: [],
      root: { id: newId(), type: 'text', v: 1, settings: { text: { en: 'Draft' } } },
    },
  },
});

let g: GrantWorkspace;
/** A tenant whose feature `builder` is off, with an open draft written through the store. */
let off: Workspace;
let call: Caller;
const PAGE = newId();
const OFF_PAGE = newId();

const admin = () => g.ws.members.admin;
const mover = () => g.ws.mover;

async function pagesOf(m: Member, host: string, headers: Headers = {}): Promise<string[]> {
  const res = await call(m, host, 'config.resolved', undefined, headers);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { config: Resolved }).config.pages.map((p) => p.id);
}

async function dealsNamed(m: Member, host: string, name: string): Promise<Row[]> {
  const res = await call(m, host, 'records.list', {
    typeId: DEAL,
    filter: { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: name } } },
  });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return (res.data as { rows: Row[] }).rows;
}

/** Creates a deal with these headers and removes it again; the write must not be refused. */
async function writesDeal(m: Member, host: string, headers: Headers, label: string) {
  const name = `not a preview ${newId()}`;
  const created = await call(
    m,
    host,
    'records.create',
    { typeId: DEAL, values: { [STAGE]: 'lead', [NAME]: name } },
    headers,
  );
  expect(created.status, `${label}: ${JSON.stringify(created.data)}`).toBe(200);
  const row = created.data as Row;
  const removed = await call(m, host, 'records.remove', {
    typeId: DEAL,
    id: row.id,
    expectedVersion: row.version,
  });
  expect(removed.status, label).toBe(200);
}

beforeAll(async () => {
  g = await grantWorkspace();
  await g.discard();
  off = await crmWorkspace();
  await setFeature(g.ws.tenantId, 'records.csv', true);
  await setFeature(off.tenantId, 'builder', false);
  call = callerOf(testApp({ roles: createRoleCache({ ttlMs: 0 }) }));

  const d = await g.draft();
  const applied = await call(admin(), g.ws.host, 'builder.draftApply', {
    expectedRev: d.rev,
    ops: [draftPage(PAGE, 'x_conditions_page')],
  });
  expect(applied.status, JSON.stringify(applied.data)).toBe(200);

  const offDraft = await getDraft(off.db);
  await applyDraftOps(off.db, actor, {
    expectedRev: offDraft?.rev ?? 0,
    ops: [draftPage(OFF_PAGE, 'x_off_page')] as never,
  });
}, 240_000);

afterAll(async () => {
  await g.discard();
});

describe('a request that is not a preview', () => {
  it('is answered from the published version for any other value of the header', async () => {
    // Control: the holder of `config.publish` sees the draft's page with `1` and with `live`.
    for (const value of ['1', 'live']) {
      expect(await pagesOf(admin(), g.ws.host, { [PREVIEW_HEADER]: value }), value).toContain(PAGE);
    }
    expect(await pagesOf(admin(), g.ws.host)).not.toContain(PAGE);
    for (const value of OTHER_VALUES) {
      const headers = { [PREVIEW_HEADER]: value };
      const label = JSON.stringify(value);
      expect(await pagesOf(admin(), g.ws.host, headers), label).not.toContain(PAGE);
      // No preview, so not read-only either.
      await writesDeal(admin(), g.ws.host, headers, label);
    }
  }, 120_000);

  it('is answered from the published version for a user without a `config.*` grant', async () => {
    for (const set of ['none', 'manageMembers'] as const) {
      await setUserRoles(g.ws.db, actor, mover().userId, [g.roleOf[set], ROLE_IDS.sales]);
      for (const value of ['1', 'live']) {
        const headers = { [PREVIEW_HEADER]: value };
        const label = `${set} ${value}`;
        expect(await pagesOf(mover(), g.ws.host, headers), label).not.toContain(PAGE);
        await writesDeal(mover(), g.ws.host, headers, label);
      }
    }
    // Control: with one edit grant the same user gets the draft's page and no write.
    await setUserRoles(g.ws.db, actor, mover().userId, [
      g.roleOf['config.edit.pages'],
      ROLE_IDS.sales,
    ]);
    for (const value of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: value };
      expect(await pagesOf(mover(), g.ws.host, headers), value).toContain(PAGE);
      const refused = await call(
        mover(),
        g.ws.host,
        'records.create',
        { typeId: DEAL, values: { [STAGE]: 'lead', [NAME]: `refused ${value}` } },
        headers,
      );
      expect(refused.status, `${value}: ${JSON.stringify(refused.data)}`).toBe(403);
    }
  }, 120_000);

  it('is answered from the published version for a tenant without the feature `builder`', async () => {
    const draft = await getDraft(off.db);
    expect(draft?.open).toBe(true);
    const owner = off.members.admin;
    // The feature is off: the builder is not there at all.
    expect((await call(owner, off.host, 'builder.draftGet')).status).toBe(404);
    for (const value of ['1', 'live']) {
      const headers = { [PREVIEW_HEADER]: value };
      expect(await pagesOf(owner, off.host, headers), value).not.toContain(OFF_PAGE);
      await writesDeal(owner, off.host, headers, value);
    }
  }, 120_000);
});

describe('the CSV import in a preview', () => {
  const importCsv = (m: Member, name: string, mode: 'create' | 'upsert', headers: Headers) =>
    call(
      m,
      g.ws.host,
      'records.importCsv',
      { typeId: DEAL, mode, dryRun: false, csv: `name,stage\r\n${name},lead\r\n` },
      headers,
    );

  it('is refused in a read-only preview and stores nothing', async () => {
    await setUserRoles(g.ws.db, actor, mover().userId, [
      g.roleOf['config.edit.pages'],
      ROLE_IDS.sales,
    ]);
    const name = `csv-preview-${newId()}`;
    // Without the header the user may import deals (the sales role): a dry run says so.
    const dry = await call(mover(), g.ws.host, 'records.importCsv', {
      typeId: DEAL,
      mode: 'create',
      dryRun: true,
      csv: `name,stage\r\n${name},lead\r\n`,
    });
    expect(dry.status, JSON.stringify(dry.data)).toBe(200);
    expect((dry.data as { created: number; failed: number }).created).toBe(1);

    const refusals: [Member, string][] = [
      [mover(), '1'],
      [mover(), 'live'],
      [admin(), '1'],
    ];
    for (const [m, value] of refusals) {
      for (const mode of ['create', 'upsert'] as const) {
        const res = await importCsv(m, name, mode, { [PREVIEW_HEADER]: value });
        const label = `${m.role} ${value} ${mode}: ${JSON.stringify(res.data)}`;
        expect(res.status, label).toBe(403);
      }
    }
    expect(await dealsNamed(admin(), g.ws.host, name)).toHaveLength(0);
  }, 120_000);

  it('stores its rows with `live` for a holder of `config.publish`', async () => {
    const name = `csv-live-${newId()}`;
    const res = await importCsv(admin(), name, 'create', { [PREVIEW_HEADER]: 'live' });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect((res.data as { created: number; failed: number }).created).toBe(1);
    expect((res.data as { created: number; failed: number }).failed).toBe(0);
    const rows = await dealsNamed(admin(), g.ws.host, name);
    expect(rows).toHaveLength(1);
    for (const row of rows) {
      const removed = await call(admin(), g.ws.host, 'records.remove', {
        typeId: DEAL,
        id: row.id,
        expectedVersion: row.version,
      });
      expect(removed.status).toBe(200);
    }
  }, 120_000);
});
