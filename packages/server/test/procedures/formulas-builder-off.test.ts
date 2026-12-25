// `formulas.check` without the feature `builder` (findings TUI05-F1 and TUI05-F2): the caller has
// no way to read the draft (`builder.draftGet` is NOT_FOUND), so a field that stands only in the
// draft is answered byte for byte like a name nothing has. The published version cannot say that
// such a field was hidden once: after a rollback it does not hold the field, and a field made
// again has a new id. With the feature on, the same people read the draft and are answered.
import type { ConfigObject } from '@erp/config';
import { applyDraftOps, getDraft, listVersions, publish, rollback } from '@erp/config/server';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, LIMITED_ROLE, type Workspace } from './support.ts';

const id = (n: number) => `0190f300-0000-7000-8000-0000000b2${String(n).padStart(3, '0')}`;
const EDITOR_ROLE = id(1);
/** Published by the workspace itself; no role reads it. */
const SECRET = id(10);
const LATER = id(11);
/** Calculated from the amount, so hidden from who does not see the amount. */
const DOUBLED = id(12);
const REMADE = id(13);

const field = (fieldId: string, key: string, typeId: string, more: object = {}) => ({
  id: fieldId,
  kind: 'field',
  key,
  body: { typeId, type: 'number', name: { en: key }, order: 900, ...more },
});
const extra = [
  {
    id: EDITOR_ROLE,
    kind: 'role',
    key: 'x_model_editor',
    body: { name: { en: 'Model editor' }, grants: { 'config.edit.data': true }, rules: {} },
  },
  {
    id: SECRET,
    kind: 'record_type',
    key: 'x_secret',
    body: { name: { en: 'Secret' }, pluralName: { en: 'Secrets' }, storage: 'json' },
  },
  {
    ...field(DOUBLED, 'x_doubled', DEAL),
    body: {
      ...field(DOUBLED, 'x_doubled', DEAL).body,
      type: 'money',
      computed: { formula: 'ROUND(amount * 2, 2)' },
    },
  },
].map((o) => ({ ...o, rev: 1 }) as ConfigObject);

const actor = { userId: null, staffId: null, requestId: 'formulas-builder-off-test' };
let ws: Workspace;
let reader: { cookie: string };
let admin: { cookie: string };

const apply = async (ops: unknown[]) =>
  applyDraftOps(ws.db, actor, {
    expectedRev: (await getDraft(ws.db))?.rev ?? 0,
    ops: ops as never,
  });
const current = async () => Math.max(...(await listVersions(ws.db)).map((v) => v.version));

/** The answer to a rule over `name` on deals, by a server that has just read the features. */
async function check(session: { cookie: string }, name: string, builder: boolean) {
  await overrideFeatures(ws.tenantId, { builder });
  const app = testApp({ roles: createRoleCache({ ttlMs: 0 }) });
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/formulas/check`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        json: { typeId: DEAL, formula: `ISBLANK(${name})`, purpose: 'rule' },
      }),
    }),
  );
  return { status: res.status, text: await res.text() };
}

async function expectUnknown(session: { cookie: string }, name: string, builder = false) {
  const nothing = 'q'.repeat(name.length);
  const got = await check(session, name, builder);
  expect(got.status).toBe(200);
  expect(got.text).toContain('unknown_name');
  expect(got.text).toBe((await check(session, nothing, builder)).text.replaceAll(nothing, name));
}

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, { 'records.formulas': true });
  await setUserRoles(ws.db, actor, ws.members.viewer.userId, [EDITOR_ROLE, LIMITED_ROLE]);
  reader = ws.members.viewer.session;
  admin = ws.members.admin.session;
}, 240_000);

describe('formulas.check without the feature builder', () => {
  it('TUI05-F1: a hidden field the draft moved stays unknown after a rollback', async () => {
    const first = await current();
    const { rev } = await apply([{ op: 'add', object: field(LATER, 'x_later', SECRET) }]);
    await publish(ws.db, actor, { baseVersion: first, expectedRev: rev });
    await apply([{ op: 'update', id: LATER, body: field(LATER, 'x_later', DEAL).body }]);
    await expectUnknown(admin, 'x_later');
    await rollback(ws.db, actor, { toVersion: first });
    for (const session of [admin, reader]) await expectUnknown(session, 'x_later');
  });

  it('TUI05-F2: a hidden field made again under a new id stays unknown', async () => {
    await expectUnknown(reader, 'x_doubled');
    await apply([
      { op: 'remove', id: DOUBLED },
      { op: 'add', object: field(REMADE, 'x_doubled', DEAL) },
    ]);
    await expectUnknown(reader, 'x_doubled');
  });

  it('what the published version shows still answers; with the feature, the draft too', async () => {
    expect((await check(reader, 'probability', false)).text).toContain('"ok":true');
    expect((await check(reader, 'x_doubled', true)).text).toContain('"ok":true');
    // What the published version hides stays hidden with it.
    await expectUnknown(reader, 'amount', true);
  });
});
