// F-08 (docs/security/findings.json): a state-changing call whose `origin` names another hostname
// than the request's is refused with 403 before anything runs; the same call with its own origin
// or without an origin succeeds. The admin app is tested in
// packages/server-admin/test/security/F-07-08-09-admin-api.test.ts.
import { withConn } from '@erp/db/testing';
import { testRecordTable } from '@erp/records/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { answer, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';

let ws: Workspace;
const app = testApp();

beforeAll(async () => {
  ws = await crmWorkspace();
});

const counts = () =>
  withConn('admin', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select (select count(*) from tenant.audit_log)::int as audit,
              (select count(*) from tenant.outbox)::int as outbox,
              (select count(*) from ${testRecordTable()} where type_id = $1::uuid)::int as records`,
      [DEAL],
    );
    await c.query('rollback');
    return rows[0];
  });

function create(origin: string | null, method = 'POST'): Promise<Response> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    cookie: ws.members.admin.session.cookie,
  };
  if (origin !== null) headers.origin = origin;
  return app.fetch(
    new Request(`https://${ws.host}/api/rpc/records/create`, {
      method,
      headers,
      body: JSON.stringify({
        json: { typeId: DEAL, values: { [NAME]: 'F-08 deal', [STAGE]: 'lead' } },
      }),
    }),
  );
}

const sibling = (): string => `https://b.${ws.host.split('.').slice(1).join('.')}`;

describe('F-08: calls started from another hostname are refused', () => {
  it('F-08: a signed-in POST with the origin of a sibling host answers 403 and writes no record, audit or outbox row', async () => {
    const before = await counts();
    for (const origin of [sibling(), `${sibling()}:3000`, 'null', 'not a url']) {
      const res = await create(origin);
      expect([origin, res.status]).toEqual([origin, 403]);
      expect(((await res.json()) as { json: { code: string } }).json.code).toBe('FORBIDDEN');
    }
    expect(await counts()).toEqual(before);
  });

  it('F-08: the same call with its own origin (any port) and with no origin succeeds', async () => {
    const before = await counts();
    expect((await create(`https://${ws.host}`)).status).toBe(200);
    expect((await create(`http://${ws.host}:3000`)).status).toBe(200);
    expect((await create(null)).status).toBe(200);
    const after = await counts();
    expect(after?.records).toBe((before?.records ?? 0) + 3);
  });

  it('F-08: a PUT with a foreign origin is refused too; a GET with one is not', async () => {
    expect((await create(sibling(), 'PUT')).status).toBe(403);
    const res = await app.fetch(
      new Request(`https://${ws.host}/api/health`, { headers: { origin: sibling() } }),
    );
    expect(res.status).toBe(200);
  });

  it('F-08: the test client, which sends its own origin, still works', async () => {
    const res = await answer(app.as(ws.members.admin.session, ws.host).call('me.get'));
    expect(res.status).toBe(200);
  });
});
