// The feed subject of a module's settings (TUP5S05a, docs/design/part-47.md section 8): a change of
// a setting of the module `personal` is a row of the change feed for every member of the tenant,
// so open browsers read the configuration again; other modules' settings add no row, and what
// writes nothing tells nobody anything.
import { newId } from '@erp/db/id';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PERSONAL_MODULE, PERSONAL_PAGES, PERSONAL_SHARE } from '../../src/personal/settings.ts';
import { registerModuleSettings } from '../../src/settings-module/registry.ts';
import { resetTenantValue, setTenantValue } from '../../src/settings-module/store.ts';
import { unregisterModuleSettings } from '../../src/testing.ts';
import {
  actorOf,
  asMigrator,
  eventsOf,
  failure,
  fixtureModule,
  freshTenant,
  moduleName,
} from '../settings-module/fixtures.ts';

const OTHER = moduleName('feed');
beforeAll(() => registerModuleSettings(fixtureModule(OTHER)));
afterAll(() => {
  unregisterModuleSettings(OTHER);
});

type Tenant = Awaited<ReturnType<typeof freshTenant>>;
/** What the change feed holds for the tenant, oldest first. */
const feedOf = ({ tenantId }: Tenant) =>
  asMigrator<{ subject: string | null; user_id: string | null; record_id: string | null }>(
    tenantId,
    `select subject, user_id, record_id from tenant.change_log
      where tenant_id = $1::uuid order by id`,
    [tenantId],
  );
const EVERY_MEMBER = { subject: 'personal', user_id: null, record_id: null };

const set = (
  t: Tenant,
  key: string,
  value: unknown,
  expectedVersion: number | null,
  module = PERSONAL_MODULE,
) => setTenantValue(t.db, actorOf(), { module, key, value, expectedVersion });
const reset = (t: Tenant, key: string, expectedVersion: number, module = PERSONAL_MODULE) =>
  resetTenantValue(t.db, actorOf(), { module, key, expectedVersion });

describe('the feed subject of the settings', () => {
  it('settings feed: a setting of the personal layer that is set tells the subject personal', async () => {
    const t = await freshTenant();
    await set(t, PERSONAL_PAGES, false, null);
    expect(await feedOf(t)).toEqual([EVERY_MEMBER]);
    await set(t, PERSONAL_SHARE, 'users', null);
    expect(await feedOf(t)).toEqual([EVERY_MEMBER, EVERY_MEMBER]);
    // The event itself is as before: neither the value nor the subject is in its payload.
    expect((await eventsOf(t.tenantId, PERSONAL_MODULE)).map((e) => e.payload)).toEqual([
      { module: PERSONAL_MODULE, key: PERSONAL_PAGES, version: 1 },
      { module: PERSONAL_MODULE, key: PERSONAL_SHARE, version: 1 },
    ]);
  });

  it('settings feed: a reset tells it too', async () => {
    const t = await freshTenant();
    await set(t, PERSONAL_PAGES, false, null);
    expect(await reset(t, PERSONAL_PAGES, 1)).toEqual({ removed: true });
    expect(await feedOf(t)).toEqual([EVERY_MEMBER, EVERY_MEMBER]);
  });

  it('settings feed: the row names no user, also when a member made the change', async () => {
    const t = await freshTenant();
    const actor = actorOf(newId());
    const change = { module: PERSONAL_MODULE, key: PERSONAL_PAGES };
    await setTenantValue(t.db, actor, { ...change, value: false, expectedVersion: null });
    await resetTenantValue(t.db, actor, { ...change, expectedVersion: 1 });
    const rows = await feedOf(t);
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.user_id)).toEqual([null, null]);
  });

  it('settings feed: another module adds no row, set or reset', async () => {
    const t = await freshTenant();
    await set(t, 'reply.tone', 'formal', null, OTHER);
    await reset(t, 'reply.tone', 1, OTHER);
    // Both changed something: their events are there, without a subject.
    expect(await eventsOf(t.tenantId, OTHER)).toHaveLength(2);
    expect(await feedOf(t)).toEqual([]);
  });

  it('settings feed: what writes nothing adds no row: the same value, a second reset, a stale version', async () => {
    const t = await freshTenant();
    await set(t, PERSONAL_PAGES, false, null);
    expect(await set(t, PERSONAL_PAGES, false, 1)).toEqual({ version: 1, changed: false });
    expect(await feedOf(t)).toHaveLength(1);
    await failure(set(t, PERSONAL_PAGES, true, 9));
    expect(await feedOf(t)).toHaveLength(1);
    await reset(t, PERSONAL_PAGES, 1);
    expect(await reset(t, PERSONAL_PAGES, 2)).toEqual({ removed: false });
    expect(await feedOf(t)).toHaveLength(2);
  });
});
