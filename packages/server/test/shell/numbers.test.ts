// The small numbers of `me.shell`, through `me.get` itself: the registry answers its own entries
// and those of the test. The product's own one with a number is `notifications`.
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { KnownCounts, ShellEntry } from '../../src/shell/registry.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { crmWorkspace, type RoleName, type Workspace } from '../procedures/support.ts';
import { entry, freshApp, keysOf, meOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const extra = vi.hoisted(() => ({
  entries: [] as ShellEntry[],
  /** An entry of the product that is left out. */
  without: null as string | null,
}));
vi.mock('../../src/shell/registry.ts', async (importActual) => {
  const actual = await importActual<typeof import('../../src/shell/registry.ts')>();
  return {
    ...actual,
    shellEntries: () => [
      ...actual.shellEntries().filter(({ key }) => key !== extra.without),
      ...extra.entries,
    ],
  };
});

/** The statements on the tenant's data while `on`, as `request-path/access-attributes.test.ts`. */
const probe = vi.hoisted(() => ({ on: false, sent: [] as string[] }));
vi.mock('@erp/db', async (importActual) => {
  const actual = await importActual<typeof import('@erp/db')>();
  return {
    ...actual,
    getTenantDb: (tenantId: string, role?: never) => {
      const db = actual.getTenantDb(tenantId, role);
      if (!probe.on) return db;
      const read: typeof db.read = (fn) =>
        db.read((tx) =>
          fn({
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: (text: string, params?: unknown[]) => {
              probe.sent.push(text.replace(/\s+/g, ' ').trim());
              return tx.query(text, params as never);
            },
          } as unknown as typeof tx),
        );
      return { tenantId: db.tenantId, read } as typeof db;
    },
  };
});

let ws: Workspace;
const me = (role: RoleName) => meOf(ws.members[role].session, ws.host);
/** An entry with the number `count` gives. */
const counted = (
  key: string,
  count: NonNullable<ShellEntry['number']>['count'],
  over: Partial<ShellEntry> = {},
) => entry(key, { number: { textKey: `test:${key}.waiting`, count }, ...over });

beforeAll(async () => {
  ws = await crmWorkspace();
}, 180_000);

afterEach(() => {
  extra.entries = [];
  extra.without = null;
  vi.restoreAllMocks();
});

describe('me.get shell numbers', () => {
  it('answers the count, 100 at most, and none for 0', async () => {
    extra.entries = [
      counted('many', () => 101, { order: 40 }),
      counted('hundred', async () => 100, { order: 30 }),
      counted('one', () => 1, { order: 20 }),
      counted('nothing', () => 0, { order: 10 }),
    ];
    const { shell } = await me('viewer');
    expect(shell?.numbers).toEqual([
      { key: 'one', count: 1, textKey: 'test:one.waiting' },
      { key: 'hundred', count: 100, textKey: 'test:hundred.waiting' },
      { key: 'many', count: 100, textKey: 'test:many.waiting' },
    ]);
    expect(keysOf(shell?.menu ?? [])).toBe('nothing one hundred many');
  });

  it('leaves out a count that fails or is no number, logs the failure and answers the rest', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    extra.entries = [
      counted('throws', () => {
        throw new Error('no table');
      }),
      counted('rejects', () => Promise.reject(new Error('no connection'))),
      counted('nan', () => Number.NaN),
      counted('works', () => 7),
    ];
    const { shell } = await me('viewer');
    expect(shell?.numbers).toEqual([{ key: 'works', count: 7, textKey: 'test:works.waiting' }]);
    // The entries themselves stay.
    expect(keysOf(shell?.menu ?? [])).toBe('nan rejects throws works');
    const logged = warn.mock.calls.filter(([event]) => event === 'shell.number.count_failed');
    expect(logged.map(([, data]) => data)).toEqual(
      expect.arrayContaining([
        { tenantId: ws.tenantId, key: 'throws', error: 'no table' },
        { tenantId: ws.tenantId, key: 'rejects', error: 'no connection' },
      ]),
    );
    expect(logged).toHaveLength(2);
  });

  it("names the page of the company's app, and gives none for a page the member does not have", async () => {
    const count = vi.fn(() => 3);
    // The page `workspace` of the CRM template is the admin's only.
    extra.entries = [
      counted('dashboard', count, { opens: { page: 'dashboard' }, order: 10 }),
      counted('workspace', count, { opens: { page: 'workspace' }, order: 20 }),
      counted('unknown', count, { opens: { page: 'no_such_page' }, order: 30 }),
    ];
    const admin = (await me('admin')).shell;
    expect(admin?.numbers.map((n) => [n.key, typeof n.pageId])).toEqual([
      ['dashboard', 'string'],
      ['workspace', 'string'],
    ]);
    expect(count).toHaveBeenCalledTimes(2);
    const viewer = (await me('viewer')).shell;
    expect(viewer?.numbers).toEqual([admin?.numbers[0]]);
    // Nothing is counted for a page the member does not have.
    expect(count).toHaveBeenCalledTimes(3);
    expect(keysOf(admin?.menu ?? [])).toBe('settings');
  });

  it('gives none, and counts nothing, for an entry the member does not have', async () => {
    const count = vi.fn(() => 3);
    extra.entries = [
      counted('grant', count, { right: 'customize' }),
      counted('feature', count, { feature: 'ai.chat' }),
    ];
    await overrideFeatures(ws.tenantId, { 'ai.chat': false });
    expect((await me('viewer')).shell?.numbers).toEqual([]);
    expect(count).not.toHaveBeenCalled();
  });

  it('hands the counts that were read anyway to the entry', async () => {
    const seen: KnownCounts[] = [];
    extra.entries = [
      counted('x', (_ctx, known) => {
        seen.push(known);
        return known.inboxUnread ?? 0;
      }),
    ];
    const both = (on: boolean) => ({ 'notifications.inbox': on, 'workflows.approvals': on });
    await overrideFeatures(ws.tenantId, both(false));
    expect((await me('viewer')).shell?.numbers).toEqual([]);
    expect(seen).toEqual([{}]);

    await overrideFeatures(ws.tenantId, both(true));
    const { session } = ws.members.viewer;
    const made = await freshApp().as(session, ws.host).call('notifications.test');
    expect(made.status, JSON.stringify(made.data)).toBe(200);
    const answer = await me('viewer');
    expect(answer.inbox?.unread).toBe(1);
    expect(answer.approvals).toEqual({ open: 0 });
    expect(seen[1]).toEqual({ inboxUnread: 1, approvalsOpen: 0 });
    expect(answer.shell?.numbers).toEqual([
      { key: 'x', count: 1, textKey: 'test:x.waiting' },
      { key: 'notifications', count: 1, textKey: 'notifications:unread' },
    ]);
  });

  it('draws the unread notifications at their entry without a statement of its own', async () => {
    await overrideFeatures(ws.tenantId, {
      'notifications.inbox': true,
      'workflows.approvals': false,
    });
    const { session } = ws.members.sales;
    /** `me.get` as a new process answers it, and what it sent. */
    const counted = async () => {
      const app = freshApp();
      // What only the first request of a process reads is read before.
      await meOf(session, ws.host, app);
      probe.sent = [];
      probe.on = true;
      try {
        const { shell } = await meOf(session, ws.host, app);
        return { shell, sent: probe.sent };
      } finally {
        probe.on = false;
      }
    };
    expect((await me('sales')).shell?.numbers).toEqual([]);
    expect((await freshApp().as(session, ws.host).call('notifications.test')).status).toBe(200);
    const drawn = await counted();
    expect(drawn.shell?.numbers).toEqual([
      { key: 'notifications', count: 1, textKey: 'notifications:unread' },
    ]);
    extra.without = 'notifications';
    const before = await counted();
    expect(before.shell?.numbers).toEqual([]);
    expect(drawn.sent).toEqual(before.sent);
    // The count is among them, once: the comparison saw what it is about.
    expect(drawn.sent.filter((text) => text.includes('tenant.notifications'))).toHaveLength(1);
  });
});
