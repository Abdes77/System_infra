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

describe('a limit that was lowered after pages were listed', () => {
  const limit = async (max: number) => {
    await withConn('migrator', 'platform', (c) =>
      c.query(
        `update platform.tenant_overrides set limits = coalesce(limits, '{}'::jsonb) || $2::jsonb
          where tenant_id = $1::uuid`,
        [ws.tenantId, JSON.stringify({ 'knowledge.public_pages': max })],
      ),
    );
    app = testApp();
  };
  const refused = {
    status: 422,
    data: { data: { issues: [{ path: 'id', code: 'knowledge_public_page_limit' }] } },
  };

  it('confirms no more than it has places for, and at 0 reads none again', async () => {
    await grantFeatures(ws.tenantId, ['knowledge.core', 'knowledge.profile', 'knowledge.crawl']);
    const [a, b, c] = [
      await call('add', { url: `${PAGE}-a` }),
      await call('add', { url: `${PAGE}-b` }),
      await call('add', { url: `${PAGE}-c` }),
    ].map(({ data }) => ({ id: data.id, expectedVersion: 1 }));
    await limit(0);
    expect(await call('confirm', a)).toMatchObject(refused);
    expect(await outbox()).toBe(0);
    await limit(1);
    expect(await call('confirm', a)).toMatchObject({ status: 200, data: { state: 'reading' } });
    expect(await call('confirm', b)).toMatchObject(refused);
    // The reading is over: at 0 a confirmed page is not read again either, and may be removed.
    await withConn('migrator', 'tenant', async (conn) => {
      await conn.query('begin');
      await conn.query(`select set_config('app.tenant_id', $1, true)`, [ws.tenantId]);
      await conn.query(
        `update tenant.knowledge_sources set status = 'ready'
          where tenant_id = $1::uuid and id = $2::uuid`,
        [ws.tenantId, a?.id],
      );
      await conn.query('commit');
    });
    await limit(0);
    expect(await call('confirm', { ...a, expectedVersion: 2 })).toMatchObject(refused);
    expect(await outbox()).toBe(1);
    expect((await call('remove', { ...a, expectedVersion: 2 })).status).toBe(200);
    // Its place is free for another.
    await limit(1);
    expect((await call('confirm', c)).status).toBe(200);
  });
});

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
