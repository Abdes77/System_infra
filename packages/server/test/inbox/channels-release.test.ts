// F-TINB2-1 (TINB2S12, the independent isolation review of TINB2): a channel's create claims its
// account's route before its row is written and gives the claim back when the write fails. The
// give-back must release only the claim that create made: between the claim and the failure, a
// reconcile run may release the route (no row names it yet) and another channel of the tenant
// may claim the account, and that channel's route must stay. The release is
// `inbox_route_release_channel` with the new channel's id (as `remove`, the reconcile run and the
// mailbox proof release since TINB2S15a), never the channel-blind `inbox_route_release`.
import { platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { channelStoreHooks, createChannel } from '../../src/inbox/channels/store.ts';
import { type InboxTenant, inboxTenant, unique } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const actor = { userId: null, staffId: null, requestId: 'inbox-channels-release-test' };
const SECRET = 'f34-test-channel-secret-0b7e5c1d9a';

let t: InboxTenant;
const claimed: { kind: string; externalId: string }[] = [];

beforeAll(async () => {
  t = await inboxTenant('inrel');
}, 120_000);

afterEach(() => {
  channelStoreHooks.beforeWrite = null;
});

afterAll(async () => {
  for (const route of claimed) {
    await platformApi().inbox_route_release(t.tenantId, route.kind, route.externalId);
  }
});

const input = (externalId: string) => ({
  kind: 'test' as const,
  name: 'F-TINB2-1 channel',
  externalId,
  secrets: { secret: SECRET },
});

describe('F-TINB2-1: a failed create gives back only its own claim', () => {
  it("F-TINB2-1: a route claimed meanwhile for another channel of the tenant stays when the create's write fails", async () => {
    const externalId = unique('f34-account-');
    claimed.push({ kind: 'test', externalId });
    const other = newId();
    let own: string | null = null;
    channelStoreHooks.beforeWrite = async (action, channelId) => {
      if (action !== 'create') return;
      own = channelId;
      // Meanwhile: the create's claim was released (a reconcile run found no row for it) and
      // another channel of the same tenant claimed the account.
      expect(
        await platformApi().inbox_route_release_channel(t.tenantId, 'test', externalId, channelId),
      ).toBe(true);
      await platformApi().inbox_route_claim(t.tenantId, 'test', externalId, other);
      throw new Error('the write failed');
    };
    await expect(createChannel(t.db, actor, input(externalId))).rejects.toThrow('the write failed');
    expect(own).not.toBeNull();
    expect(await platformApi().inbox_route_find('test', externalId)).toEqual({
      tenantId: t.tenantId,
      channelId: other,
    });
  });

  it('F-TINB2-1: a failed write still releases the claim it made itself', async () => {
    const externalId = unique('f34-account-');
    claimed.push({ kind: 'test', externalId });
    let seen: { tenantId: string; channelId: string } | null = null;
    channelStoreHooks.beforeWrite = async (action) => {
      if (action !== 'create') return;
      seen = await platformApi().inbox_route_find('test', externalId);
      throw new Error('the write failed');
    };
    await expect(createChannel(t.db, actor, input(externalId))).rejects.toThrow('the write failed');
    expect(seen).toMatchObject({ tenantId: t.tenantId });
    expect(await platformApi().inbox_route_find('test', externalId)).toBeNull();
  });
});
