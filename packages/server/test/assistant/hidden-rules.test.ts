// The rules on hidden fields and on publishing hold behind the assistant's door as over HTTP
// (docs/contracts/permissions.md 3.10 and 5.7, configuration.md 7.14): a field whose default reads
// a hidden field is hidden too, a confirmed publish is refused for the same reasons, and the access
// a handler reads again (`freshAccess`) still says that the answer goes to a model.
import type { ConfigObject } from '@erp/config';
import { newId } from '@erp/db/id';
import { createRoleCache, setUserRoles } from '@erp/permissions/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { cardOf, runAction } from '../../src/assistant/index.ts';
import type { RequestContext } from '../../src/middleware/context.ts';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { AMOUNT, crmWorkspace, DEAL, NAME, STAGE, type Workspace } from '../procedures/support.ts';
import { contextOf, overHttp, stubRouter } from './support.ts';

const [COPY, BUILDER] = [newId(), newId()];
const allow = { allow: true };
const extra = [
  {
    id: COPY,
    kind: 'field',
    key: 'x_copy',
    rev: 1,
    body: {
      typeId: DEAL,
      name: { en: 'Copy' },
      type: 'money',
      order: 95,
      defaultValue: { formula: 'amount' },
    },
  },
  {
    id: BUILDER,
    kind: 'role',
    key: 'x_builder',
    rev: 1,
    body: {
      name: { en: 'Builder' },
      grants: { 'config.edit.data': true, 'config.publish': true },
      rules: {
        [DEAL]: { read: allow, create: allow, update: allow, fields: { [AMOUNT]: 'hidden' } },
      },
    },
  },
] as ConfigObject[];
const roles = createRoleCache({ ttlMs: 0 });
const app = testApp({ roles });

let ws: Workspace;
let deal: { id: string; version: number };
const as = (who: 'admin' | 'limited') =>
  contextOf(ws.members[who].session, ws.host, undefined, roles);

beforeAll(async () => {
  ws = await crmWorkspace('standard', extra);
  await overrideFeatures(ws.tenantId, { 'records.formulas': true });
  const actor = { userId: null, staffId: null, requestId: 'assistant-hidden-rules' };
  await setUserRoles(ws.db, actor, ws.members.limited.userId, [BUILDER]);
  const amount = { amount: 123_400, currency: 'EUR' };
  const { store } = await as('admin');
  deal = await store.create(DEAL, {
    values: { [NAME]: 'Acme', [STAGE]: 'lead', [AMOUNT]: amount },
  });
}, 180_000);

describe('a field whose default reads a hidden one', () => {
  it('is in no answer the assistant gets for who does not see that field', async () => {
    const input = { typeId: DEAL, id: deal.id };
    const seen = await runAction(await as('admin'), 'records.get', input, 'none');
    expect(JSON.stringify(seen)).toContain(COPY);
    expect(JSON.stringify(seen)).toContain('123400');
    const cut = await runAction(await as('limited'), 'records.get', input, 'none');
    expect(cut).toMatchObject({ ok: true, output: { id: deal.id } });
    expect(JSON.stringify(cut)).not.toContain(COPY);
    expect(JSON.stringify(cut)).not.toContain('123400');
  });

  it('ends the card that names it', async () => {
    const save = (fieldId: string, value: unknown) => ({
      typeId: DEAL,
      id: deal.id,
      expectedVersion: deal.version,
      values: { [fieldId]: value },
    });
    const own = save(COPY, { amount: 1, currency: 'EUR' });
    expect((await cardOf(await as('admin'), 'records.update', own)).kind).toBe('card');
    expect(await cardOf(await as('limited'), 'records.update', own)).toEqual({ kind: 'hidden' });
    const name = save(NAME, 'Acme AB');
    expect((await cardOf(await as('limited'), 'records.update', name)).kind).toBe('card');
  });
});

describe('a confirmed publish', () => {
  it('is refused for a formula over a hidden field, as over HTTP', async () => {
    const id = newId();
    const { session } = ws.members.limited;
    const http = (path: string, input?: unknown) => overHttp(app, session, ws.host, path, input);
    const draftOf = async () => {
      const got = await http('builder.draftGet');
      if (!got.ok) throw new Error(got.code);
      return (got.output as { draft: { rev: number; baseVersion: number } }).draft;
    };
    const body = {
      typeId: DEAL,
      name: { en: 'Try' },
      type: 'money',
      order: 96,
      defaultValue: { formula: 'amount' },
    };
    const applied = await http('builder.draftApply', {
      expectedRev: (await draftOf()).rev,
      ops: [{ op: 'add', object: { id, kind: 'field', key: 'x_try', body } }],
    });
    expect(applied.ok, JSON.stringify(applied)).toBe(true);
    const draft = await draftOf();
    const input = { baseVersion: draft.baseVersion, expectedRev: draft.rev };
    const refused = await runAction(await as('limited'), 'builder.publish', input, 'confirmed');
    expect(refused).toMatchObject({
      ok: false,
      code: 'VALIDATION',
      issues: [{ path: `objects.${id}`, code: 'invalid_formula' }],
    });
    expect(await http('builder.publish', input)).toEqual(refused);
    expect((await draftOf()).baseVersion).toBe(draft.baseVersion);
  });
});

describe('the access read again by a handler', () => {
  it('still says that the answer goes to a model', async () => {
    let first: RequestContext | undefined;
    const router = stubRouter((_, context) => {
      first = context;
    });
    const ctx = await as('admin');
    const input = { typeId: DEAL, id: deal.id };
    await runAction(ctx, 'records.get', input, 'none', { router });
    expect(first?.toModel).toBe(true);
    const again = await first?.freshAccess?.();
    expect(again?.toModel).toBe(true);
    expect(again?.tenant?.id).toBe(ws.tenantId);
    // The request itself is no model's.
    expect(ctx.toModel).toBeUndefined();
    expect((await ctx.freshAccess?.())?.toModel).toBeUndefined();
  });
});
