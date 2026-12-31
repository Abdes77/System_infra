// `screens.sharedGet` (step TAS5S11r) through the API, at the point between the reading of the
// share and the answer: `openShared` is the real one, and a test may do something before it or give
// it a record store that fails. The rest of the procedure is in `shared-get.test.ts`.
import type { ScreenDoc } from '@erp/api-contract/screen';
import type { BlockNode } from '@erp/config';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, DEAL, type Member, NAME, type Workspace } from '../procedures/support.ts';
import { auditOf, screenBlock as block, eventsOf, opensOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

/** `before` runs once the row is read and before the cut; `failure` is what the store throws. */
const between = vi.hoisted(() => ({
  before: null as null | (() => Promise<void>),
  failure: null as null | Error,
}));

vi.mock('../../src/share/open.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/share/open.ts')>();
  const openShared: typeof real.openShared = async (ctx, screen, mine) => {
    await between.before?.();
    const { failure } = between;
    if (!failure) return real.openShared(ctx, screen, mine);
    const store = Object.assign(Object.create(ctx.store) as typeof ctx.store, {
      getMany: () => Promise.reject(failure),
    });
    return real.openShared({ ...ctx, store }, screen, mine);
  };
  return { ...real, openShared };
});

let ws: Workspace;
const app = testApp();
beforeAll(async () => {
  ws = await crmWorkspace();
  await overrideFeatures(ws.tenantId, { 'assistant.share': true, 'assistant.screens': true });
}, 120_000);
afterEach(() => {
  between.before = null;
  between.failure = null;
});

const call = async (m: Member, procedure: string, json: unknown) => {
  const res = await app.fetch(
    new Request(`https://${ws.host}/api/rpc/${procedure.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${ws.host}`,
        cookie: m.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ json }),
    }),
  );
  const text = await res.text();
  return { status: res.status, text, data: (JSON.parse(text) as { json: unknown }).json };
};
const share = async (m: Member, ...children: BlockNode[]): Promise<string> => {
  const root = block('text', { text: {} }, { children });
  const screen: ScreenDoc = { format: 1, title: '', root };
  const json = { screen, to: 'link', kind: 'link', commandId: newId() };
  const res = await call(m, 'screens.share', json);
  expect(res.status, res.text).toBe(200);
  return (res.data as { id: string }).id;
};
const list = () => block('list', { typeId: DEAL, columns: [{ field: NAME }] });
/** A part that names a record, so that the cut asks the record store. */
const about = (recordId: string) =>
  block('figure', {
    typeId: DEAL,
    measure: { fn: 'count' },
    filter: { v: 1, root: { op: 'eq', left: { field: 'id' }, right: { value: recordId } } },
  });
/** The actions about the share that the audit log and the events have, oldest first. */
const actionsOf = async (id: string) => (await auditOf(ws.tenantId, id)).map((a) => a.action);
const topicsOf = async (id: string) => (await eventsOf(ws.tenantId, id)).map((e) => e.topic);

describe('screens.sharedGet between the row and the answer', () => {
  it('answers an error of the record store as an error without a word of it', async () => {
    const { admin, sales } = ws.members;
    const recordId = newId();
    const id = await share(admin, list(), about(recordId));
    between.failure = new Error(`quokka: the store is away at ${recordId}`);
    for (const m of [sales, admin]) {
      const res = await call(m, 'screens.sharedGet', { id });
      expect(res.status, res.text).toBe(500);
      expect(res.data).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });
      expect(res.data).not.toHaveProperty('screen');
      for (const no of ['quokka', 'store', recordId, id, 'removed']) {
        expect(res.text).not.toContain(no);
      }
    }
    expect(await opensOf(ws.tenantId, id)).toEqual([]);
    expect(await actionsOf(id)).toEqual(['screen.share']);
    expect(await topicsOf(id)).not.toContain('screen.share_open');
    // It was the store alone: the same request answers once it is back.
    between.failure = null;
    const res = await call(sales, 'screens.sharedGet', { id });
    expect(res.data).toMatchObject({ removed: 1, screen: { format: 1 } });
  });

  it('lets a request in flight answer when the link is taken back, and refuses the next', async () => {
    const { admin, sales } = ws.members;
    const id = await share(admin, list());
    let revoked = 0;
    between.before = async () => {
      between.before = null;
      revoked = (await call(admin, 'screens.sharedRevoke', { id })).status;
    };
    const res = await call(sales, 'screens.sharedGet', { id });
    expect(revoked).toBe(200);
    expect(res.status, res.text).toBe(200);
    expect(res.data).toMatchObject({ mine: false, removed: 0 });
    expect((await opensOf(ws.tenantId, id)).map((o) => o.user_id)).toEqual([sales.userId]);
    expect(await actionsOf(id)).toEqual([
      'screen.share',
      'screen.share_revoke',
      'screen.share_open',
    ]);
    const next = await call(sales, 'screens.sharedGet', { id });
    expect(next.status).toBe(404);
    expect(next.text).toBe((await call(sales, 'screens.sharedGet', { id: newId() })).text);
    expect(await opensOf(ws.tenantId, id)).toHaveLength(1);
  });
});
