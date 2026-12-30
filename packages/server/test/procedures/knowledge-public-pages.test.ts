// The public pages of a workspace that may keep them (`knowledge.profile`) while the reading
// (`knowledge.crawl`) is switched off, before or after a page was confirmed (TWS11S07): nothing would
// read the page, so none is confirmed and none stands as being read. What the four procedures do
// otherwise is `test/knowledge/public-pages.test.ts`, who may call them
// `test/isolation/knowledge-ways-in.test.ts`.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let app = testApp();
let ws: Workspace;
beforeEach(async () => {
  ws = await crmWorkspace();
});

const call = (path: string, input?: unknown) =>
  answer<Record<string, unknown>>(
    app.as(ws.members.admin.session, ws.host).call(`knowledge.publicPages.${path}`, input),
  );
const outbox = () =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
    const rows = await c.query(
      `select id from tenant.outbox where tenant_id = $1::uuid and topic = 'job.knowledge.crawl'`,
      [ws.tenantId],
    );
    await c.query('commit');
    return rows.length;
  });

/** The keys the workspace has from now on; a new app holds nothing of the state before. */
const features = async (keys: Record<string, boolean>) => {
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `update platform.tenant_overrides set features = features || $2::jsonb
        where tenant_id = $1::uuid`,
      [ws.tenantId, JSON.stringify(keys)],
    ),
  );
  app = testApp();
};
const PAGE = 'https://places.example.org/exempel-tak';

describe('without knowledge.crawl', () => {
  it('confirming is refused and the page stays a proposal, which may still be removed', async () => {
    await grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.profile']);
    const added = await call('add', { url: PAGE });
    expect(added).toMatchObject({ status: 200, data: { state: 'suggested', version: 1 } });
    const page = { id: added.data.id, expectedVersion: 1 };
    // Four times: the refusal costs no reading of the day.
    for (let n = 0; n < 4; n += 1) {
      expect(await call('confirm', page)).toMatchObject({
        status: 422,
        data: { data: { issues: [{ path: 'id', code: 'feature_off' }] } },
      });
    }
    expect((await call('list')).data).toEqual({ pages: [added.data] });
    expect(await outbox()).toBe(0);

    // With the key it is read, and what the pages say stands as ever.
    await features({ 'knowledge.crawl': true });
    expect(await call('confirm', page)).toMatchObject({ status: 200, data: { state: 'reading' } });
    expect(await outbox()).toBe(1);
  });

  it('a page queued before the key went is not said to be read, nor confirmed again', async () => {
    await grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.profile', 'knowledge.crawl']);
    const added = await call('add', { url: PAGE });
    const page = { id: added.data.id, expectedVersion: 1 };
    const confirmed = await call('confirm', page);
    expect(confirmed.data).toMatchObject({ state: 'reading', lastErrorCode: null, version: 2 });

    await features({ 'knowledge.crawl': false });
    const stopped = { state: 'failed', lastErrorCode: 'knowledge_crawl_failed', version: 2 };
    expect((await call('list')).data.pages).toMatchObject([stopped]);
    expect((await call('add', { url: PAGE })).data).toMatchObject(stopped);
    expect((await call('confirm', { ...page, expectedVersion: 2 })).status).toBe(422);
    expect(await outbox()).toBe(1);
    expect(await call('remove', { ...page, expectedVersion: 2 })).toMatchObject({
      status: 200,
      data: { removed: true },
    });
  });
});
