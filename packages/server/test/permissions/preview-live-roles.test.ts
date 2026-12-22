// configuration.md §8.4 (T12DS06a), the ways round the live roles that `preview-rights.test.ts`
// (the contract) does not take: another held role widened, a role only the draft has, a computed
// field of the draft over a hidden one, a record type removed and drafted again, and a support
// session. Each tried with both values of the preview header; the draft is made by the store.
import type { DraftOp } from '@erp/config';
import { applyDraftOps, discardDraft, getDraft, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import {
  AMOUNT,
  COMPANY,
  crmWorkspace,
  DEAL,
  LIMITED_ROLE,
  NAME,
  STAGE,
  type Workspace,
} from '../procedures/support.ts';

const seed = { userId: null, staffId: null, requestId: 'preview-live-roles' };
const en = (text: string) => ({ en: text });
const allow = { allow: true };
const all = { read: allow, create: allow, update: allow, delete: allow };
const PUBLISHER = newId();
const publisherBody = {
  name: en('Publisher'),
  grants: { 'config.publish': true, 'config.edit.roles': true, 'config.edit.data': true },
  rules: {},
};
const VALUES = ['1', 'live'];

let ws: Workspace;
let app: ReturnType<typeof testApp>;
const member = () => ws.members.limited;

async function call(path: string, input: unknown, preview?: string, cookie?: string) {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${path.split('.').join('/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: cookie ?? member().session.cookie,
        'content-type': 'application/json',
        ...(preview === undefined ? {} : { 'x-config-preview': preview }),
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const body = (await res.json()) as { json?: unknown };
  return { status: res.status, text: JSON.stringify(body.json ?? {}) };
}
async function discard(): Promise<void> {
  const d = await getDraft(ws.db);
  if (d?.open) await discardDraft(ws.db, seed, { expectedRev: d.rev });
}
/** The draft is the published configuration with these operations; with `live` it is published. */
async function draftWith(ops: unknown[], live = false): Promise<void> {
  await discard();
  const d = await getDraft(ws.db);
  const view = await applyDraftOps(ws.db, seed, {
    expectedRev: d?.rev ?? 0,
    ops: ops as DraftOp[],
  });
  if (live) {
    await publish(ws.db, seed, { baseVersion: view.baseVersion, expectedRev: view.rev });
  }
}
const role = (id: string, key: string, body: Record<string, unknown>) => ({
  op: 'add',
  object: { id, kind: 'role', key, body: { name: en(key), grants: {}, rules: {}, ...body } },
});
const publisherWith = (rules: Record<string, unknown>) => ({
  op: 'update',
  id: PUBLISHER,
  body: { ...publisherBody, rules },
});

beforeAll(async () => {
  ws = await crmWorkspace();
  app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  await draftWith([role(PUBLISHER, 'x_publisher', publisherBody)], true);
  // The limited role: deals without their amount; no companies.
  await setUserRoles(ws.db, seed, member().userId, [LIMITED_ROLE, PUBLISHER]);
  const made = await call(
    'records.create',
    {
      typeId: DEAL,
      values: { [NAME]: 'deal', [STAGE]: 'lead', [AMOUNT]: { amount: 77123, currency: 'EUR' } },
    },
    undefined,
    ws.members.admin.session.cookie,
  );
  expect(made.status, made.text).toBe(200);
}, 120_000);

describe('a whole-draft preview within the live roles', () => {
  it('another held role widened, and a role only the draft has, open nothing', async () => {
    const draftOnly = newId();
    await setUserRoles(ws.db, seed, member().userId, [LIMITED_ROLE, PUBLISHER, draftOnly]);
    try {
      for (const op of [
        publisherWith({ [COMPANY]: all, [DEAL]: all }),
        role(draftOnly, 'x_only', { rules: { [COMPANY]: all, [DEAL]: all } }),
      ]) {
        await draftWith([op]);
        for (const value of VALUES) {
          expect((await call('records.list', { typeId: COMPANY }, value)).status).toBe(403);
          const deals = await call('records.list', { typeId: DEAL }, value);
          expect(deals.status).toBe(200);
          expect(deals.text).toContain('deal');
          expect(deals.text).not.toContain('77123');
        }
      }
    } finally {
      await setUserRoles(ws.db, seed, member().userId, [LIMITED_ROLE, PUBLISHER]);
    }
  });

  it('a computed field of the draft over a hidden field is hidden, and a rule on it opens nothing', async () => {
    const spy = newId();
    const field = {
      op: 'add',
      object: {
        id: spy,
        kind: 'field',
        key: 'x_spy',
        body: {
          typeId: DEAL,
          type: 'money',
          name: en('Spy'),
          order: 95,
          computed: { formula: 'amount' },
        },
      },
    };
    await draftWith([field]);
    for (const value of VALUES) {
      expect((await call('config.resolved', undefined, value)).text).not.toContain(spy);
      const deals = await call('records.list', { typeId: DEAL }, value);
      expect(deals.status).toBe(200);
      expect(deals.text).not.toContain('77123');
      const filter = { v: 1, root: { op: 'not', arg: { op: 'empty', arg: { field: spy } } } };
      expect((await call('records.list', { typeId: DEAL, filter }, value)).status).toBe(422);
    }
    // Control: the admin, who sees the amount, sees the new field.
    const cookie = ws.members.admin.session.cookie;
    expect((await call('config.resolved', undefined, '1', cookie)).text).toContain(spy);
  });

  it('a record type the workspace once had is not a new one', async () => {
    const typeId = newId();
    const type = {
      op: 'add',
      object: {
        id: typeId,
        kind: 'record_type',
        key: 'x_once',
        body: { name: en('Once'), pluralName: en('Onces'), storage: 'json' },
      },
    };
    await draftWith([type, publisherWith({ [typeId]: all })]);
    for (const value of VALUES) {
      expect((await call('records.list', { typeId }, value)).status).toBe(200);
    }
    await draftWith([type], true);
    await draftWith([{ op: 'remove', id: typeId }], true);
    await draftWith([type, publisherWith({ [typeId]: all })]);
    for (const value of VALUES) {
      expect((await call('records.list', { typeId }, value)).status).toBe(403);
      expect((await call('records.create', { typeId, values: {} }, value)).status).toBe(403);
      expect((await call('config.resolved', undefined, value)).text).not.toContain('x_once');
    }
  });

  it('a support session previews as the member it entered', async () => {
    await draftWith([publisherWith({ [COMPANY]: all })]);
    const { cookie } = await supportSession(app, member().userId, ws);
    for (const value of VALUES) {
      expect((await call('records.list', { typeId: DEAL }, value, cookie)).status).toBe(200);
      expect((await call('records.list', { typeId: COMPANY }, value, cookie)).status).toBe(403);
    }
    const admin = await supportSession(app, ws.members.admin.userId, ws);
    expect((await call('records.list', { typeId: COMPANY }, '1', admin.cookie)).status).toBe(200);
    await discard();
  });
});
