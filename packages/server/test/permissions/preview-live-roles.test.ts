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
  objectOf,
  PROBABILITY,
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

  it('a live preview writes no hidden field by a default or a formula, and a rule tells nothing of it', async () => {
    const cookie = ws.members.admin.session.cookie;
    const made = await call(
      'records.create',
      { typeId: DEAL, values: { [NAME]: 'kept', [STAGE]: 'lead', [PROBABILITY]: 30 } },
      undefined,
      cookie,
    );
    const { id, version } = JSON.parse(made.text) as { id: string; version: number };
    const reader = newId();
    const readerBody = {
      grants: publisherBody.grants,
      rules: { [DEAL]: { ...all, fields: { [PROBABILITY]: 'hidden' } } },
    };
    await draftWith([role(reader, 'x_reader', readerBody)], true);
    await setUserRoles(ws.db, seed, member().userId, [reader]);
    const field = objectOf('field', 'probability', DEAL).body;
    const type = objectOf('record_type', 'deal').body;
    const rule = (check: string) => ({ id: newId(), check, message: en('No') });
    const create = { typeId: DEAL, values: { [NAME]: 'new', [STAGE]: 'lead' } };
    const update = { typeId: DEAL, id, expectedVersion: version, values: { [NAME]: 'other' } };
    try {
      await draftWith([
        { op: 'update', id: PROBABILITY, body: { ...field, defaultValue: { formula: '42' } } },
      ]);
      expect((await call('records.create', create, 'live')).status).toBe(403);
      await draftWith([
        { op: 'update', id: PROBABILITY, body: { ...field, computed: { formula: '7' } } },
      ]);
      expect((await call('records.create', create, 'live')).status).toBe(403);
      expect((await call('records.update', update, 'live')).status).toBe(403);
      // The answer is the same whether the rule holds on the hidden value or not.
      for (const check of ['probability > 29', 'probability > 31']) {
        await draftWith([{ op: 'update', id: DEAL, body: { ...type, rules: [rule(check)] } }]);
        expect((await call('records.update', update, 'live')).status).toBe(403);
      }
      const seen = await call('records.get', { typeId: DEAL, id }, undefined, cookie);
      expect(JSON.parse(seen.text)).toMatchObject({ version, values: { [PROBABILITY]: 30 } });
      // Control: a draft without any of these is written as before.
      await draftWith([publisherWith({})]);
      expect((await call('records.create', create, 'live')).status).toBe(200);
    } finally {
      await setUserRoles(ws.db, seed, member().userId, [LIMITED_ROLE, PUBLISHER]);
    }
  });

  it('a live preview copies no hidden value into a field the live roles show', async () => {
    const cookie = ws.members.admin.session.cookie;
    const [reader, shown, spy] = [newId(), newId(), newId()];
    const rules = { [DEAL]: { ...all, fields: { [PROBABILITY]: 'hidden' } } };
    const number = (id: string, key: string, more: Record<string, unknown> = {}) => ({
      op: 'add',
      object: {
        id,
        kind: 'field',
        key,
        body: { typeId: DEAL, type: 'number', name: en(key), order: 96, ...more },
      },
    });
    await draftWith(
      [role(reader, 'x_copier', { grants: publisherBody.grants, rules }), number(shown, 'x_shown')],
      true,
    );
    await setUserRoles(ws.db, seed, member().userId, [reader]);
    const values = { [NAME]: 'copy', [STAGE]: 'lead', [PROBABILITY]: 41 };
    const made = await call('records.create', { typeId: DEAL, values }, undefined, cookie);
    const { id, version } = JSON.parse(made.text) as { id: string; version: number };
    const update = { typeId: DEAL, id, expectedVersion: version, values: { [NAME]: 'copied' } };
    const create = { typeId: DEAL, values: { [NAME]: 'new', [STAGE]: 'lead' } };
    const body = { typeId: DEAL, type: 'number', name: en('x_shown'), order: 96 };
    const formula = { computed: { formula: 'probability' } };
    try {
      for (const op of [
        // Read afterwards without a preview, or as a plain field of the next draft.
        { op: 'update', id: shown, body: { ...body, ...formula } },
        number(spy, 'x_spy_copy', formula),
      ]) {
        await draftWith([op]);
        expect((await call('records.update', update, 'live')).status).toBe(403);
        expect((await call('records.create', create, 'live')).status).toBe(403);
      }
      const seen = await call('records.get', { typeId: DEAL, id });
      expect(JSON.parse(seen.text)).toMatchObject({ version, values: { [NAME]: 'copy' } });
      expect(JSON.parse(seen.text).values).not.toHaveProperty(shown);
      // Control: a formula over what they may see is computed and saved.
      await draftWith([
        { op: 'update', id: shown, body: { ...body, computed: { formula: '6 * 7' } } },
      ]);
      const saved = await call('records.update', update, 'live');
      expect(saved.status, saved.text).toBe(200);
      expect(JSON.parse(saved.text)).toMatchObject({ values: { [shown]: 42 } });
    } finally {
      await setUserRoles(ws.db, seed, member().userId, [LIMITED_ROLE, PUBLISHER]);
      await discard();
    }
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
