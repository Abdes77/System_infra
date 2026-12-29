// T07AS02: notification preferences (docs/design/part-07.md section 2.5). Per channel the
// effective setting is the tenant default if it is locked; else the user's row; else the tenant
// default; else the kind's default; a null column falls through. A channel whose feature the
// tenant lacks is off, and push is off without the VAPID keys. The read and write functions
// touch only the rows of the tenant and the user they are given.
import { getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineNotificationKind } from '../../src/notifications/kinds.ts';
import {
  effectiveChannels,
  readDefaults,
  readPrefs,
  readUserSettings,
  writeDefaults,
  writePrefs,
  writeUserSettings,
} from '../../src/notifications/prefs.ts';
import {
  ALL_FEATURES,
  inChange,
  type NotificationTenant,
  notificationTenant,
  rowsOf,
  setVapid,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

/** A kind of this file whose defaults differ from `system.test`'s on every channel. */
const SAMPLE = defineNotificationKind({
  key: 'prefstest.sample',
  feature: 'notifications.inbox',
  defaults: { inbox: false, email: 'digest', push: true },
  titleKey: 'prefstest.sample.title',
});
const OTHER = defineNotificationKind({
  key: 'prefstest.other',
  feature: 'notifications.inbox',
  defaults: { inbox: true, email: 'off', push: false },
  titleKey: 'prefstest.other.title',
});

let t: NotificationTenant;
let other: NotificationTenant;

beforeAll(async () => {
  t = await notificationTenant();
  other = await notificationTenant();
}, 120_000);

afterEach(() => setVapid(false));

const channels = (tenantId: string, userIds: string[], kind: string, features = ALL_FEATURES) =>
  getTenantDb(tenantId).read((tx) => effectiveChannels(tx, userIds, kind, features));

describe('effectiveChannels: rule 2.5', () => {
  it("takes the kind's default when nothing is set", async () => {
    setVapid(true);
    const u = newId();
    const got = await channels(t.tenantId, [u], SAMPLE.key);
    expect(got.get(u)).toEqual({ inbox: false, email: 'digest', push: true });
  });

  it("takes the tenant default over the kind's, the user's row over both, and a null column falls through", async () => {
    setVapid(true);
    const [u1, u2, u3] = [newId(), newId(), newId()];
    await inChange(t.tenantId, async (tx) => {
      // Tenant default: inbox on, email instant; push not set (null).
      await writeDefaults(tx, t.ownerId, [{ kind: OTHER.key, inbox: true, email: 'instant' }]);
      // u1: push off only; u2: email digest and inbox off; u3 has a row of nulls only.
      await writePrefs(tx, u1, [{ kind: OTHER.key, push: true }]);
      await writePrefs(tx, u2, [{ kind: OTHER.key, inbox: false, email: 'digest' }]);
      await writePrefs(tx, u3, [{ kind: OTHER.key, inbox: null, email: null, push: null }]);
    });
    const got = await channels(t.tenantId, [u1, u2, u3, u1], OTHER.key);
    expect(got.size).toBe(3);
    // inbox and email from the tenant default; push from u1's row.
    expect(got.get(u1)).toEqual({ inbox: true, email: 'instant', push: true });
    // the user's row wins over the tenant default; push falls to the kind's default (false).
    expect(got.get(u2)).toEqual({ inbox: false, email: 'digest', push: false });
    // a row of nulls changes nothing.
    expect(got.get(u3)).toEqual({ inbox: true, email: 'instant', push: false });
  });

  it("a locked tenant default wins over the user's row; its null columns fall through to the user's row", async () => {
    setVapid(true);
    const kind = defineNotificationKind({
      key: 'prefstest.locked',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'instant', push: true },
      titleKey: 'prefstest.locked.title',
    });
    const [u1, u2] = [newId(), newId()];
    await inChange(t.tenantId, async (tx) => {
      await writePrefs(tx, u1, [{ kind: kind.key, inbox: true, email: 'digest', push: true }]);
      await writeDefaults(tx, t.ownerId, [
        { kind: kind.key, inbox: false, email: 'off', locked: false },
      ]);
    });
    // Not locked: u1's row wins; u2 has no row and gets the tenant default (push: kind's).
    let got = await channels(t.tenantId, [u1, u2], kind.key);
    expect(got.get(u1)).toEqual({ inbox: true, email: 'digest', push: true });
    expect(got.get(u2)).toEqual({ inbox: false, email: 'off', push: true });

    await inChange(t.tenantId, (tx) =>
      writeDefaults(tx, t.ownerId, [{ kind: kind.key, locked: true }]),
    );
    got = await channels(t.tenantId, [u1, u2], kind.key);
    // Locked: inbox and email from the default for both; push is null there, so u1's row decides.
    expect(got.get(u1)).toEqual({ inbox: false, email: 'off', push: true });
    expect(got.get(u2)).toEqual({ inbox: false, email: 'off', push: true });

    await inChange(t.tenantId, async (tx) => {
      await writePrefs(tx, u1, [{ kind: kind.key, push: false }]);
      await writeDefaults(tx, t.ownerId, [{ kind: kind.key, push: true }]);
    });
    got = await channels(t.tenantId, [u1], kind.key);
    expect(got.get(u1)).toEqual({ inbox: false, email: 'off', push: true });
  });

  it('a channel whose feature the tenant lacks is off, whatever is set', async () => {
    setVapid(true);
    const u = newId();
    await inChange(t.tenantId, (tx) =>
      writePrefs(tx, u, [{ kind: SAMPLE.key, inbox: true, email: 'instant', push: true }]),
    );
    expect((await channels(t.tenantId, [u], SAMPLE.key)).get(u)).toEqual({
      inbox: true,
      email: 'instant',
      push: true,
    });
    expect((await channels(t.tenantId, [u], SAMPLE.key, ['notifications.inbox'])).get(u)).toEqual({
      inbox: true,
      email: 'off',
      push: false,
    });
    expect(
      (
        await channels(t.tenantId, [u], SAMPLE.key, ['notifications.email', 'notifications.push'])
      ).get(u),
    ).toEqual({ inbox: false, email: 'instant', push: true });
  });

  it('push is off without the VAPID keys, and with only some of them', async () => {
    const u = newId();
    await inChange(t.tenantId, (tx) => writePrefs(tx, u, [{ kind: SAMPLE.key, push: true }]));
    expect((await channels(t.tenantId, [u], SAMPLE.key)).get(u)?.push).toBe(false);
    setVapid(true);
    delete process.env.VAPID_SUBJECT;
    expect((await channels(t.tenantId, [u], SAMPLE.key)).get(u)?.push).toBe(false);
    setVapid(true);
    expect((await channels(t.tenantId, [u], SAMPLE.key)).get(u)?.push).toBe(true);
  });

  it('throws for an unknown kind and answers an empty map for no users', async () => {
    await expect(channels(t.tenantId, [newId()], 'prefstest.unknown')).rejects.toThrow(
      /not defined/,
    );
    expect((await channels(t.tenantId, [], SAMPLE.key)).size).toBe(0);
  });

  it("reads only this tenant's defaults and rows", async () => {
    const u = newId();
    await inChange(other.tenantId, async (tx) => {
      await writeDefaults(tx, other.ownerId, [
        { kind: SAMPLE.key, inbox: true, email: 'off', push: false, locked: true },
      ]);
      await writePrefs(tx, u, [{ kind: SAMPLE.key, inbox: true }]);
    });
    setVapid(true);
    // In tenant t the same user id and kind still get the kind's defaults.
    expect((await channels(t.tenantId, [u], SAMPLE.key)).get(u)).toEqual({
      inbox: false,
      email: 'digest',
      push: true,
    });
  });
});

describe('the preference rows', () => {
  it('writePrefs keeps members left out, clears with null and touches no other user', async () => {
    const [u1, u2] = [newId(), newId()];
    await inChange(t.tenantId, async (tx) => {
      await writePrefs(tx, u1, [{ kind: SAMPLE.key, inbox: true, email: 'digest' }]);
      await writePrefs(tx, u2, [{ kind: SAMPLE.key, push: false }]);
    });
    await inChange(t.tenantId, (tx) =>
      writePrefs(tx, u1, [
        { kind: SAMPLE.key, email: null, push: true },
        { kind: OTHER.key, inbox: false },
      ]),
    );
    const db = getTenantDb(t.tenantId);
    expect(await db.read((tx) => readPrefs(tx, u1))).toEqual([
      { kind: OTHER.key, inbox: false, email: null, push: null },
      { kind: SAMPLE.key, inbox: true, email: null, push: true },
    ]);
    expect(await db.read((tx) => readPrefs(tx, u2))).toEqual([
      { kind: SAMPLE.key, inbox: null, email: null, push: false },
    ]);
    expect(await getTenantDb(other.tenantId).read((tx) => readPrefs(tx, u1))).toEqual([]);
  });

  it('writePrefs refuses an unknown kind, a duplicate and a value out of range', async () => {
    const u = newId();
    const refused = (rows: Parameters<typeof writePrefs>[2]) =>
      inChange(t.tenantId, (tx) => writePrefs(tx, u, rows)).catch((e: unknown) => e);
    const codes = async (rows: Parameters<typeof writePrefs>[2]) => {
      const e = await refused(rows);
      expect(e).toBeInstanceOf(ValidationError);
      return (e as ValidationError).issues.map((i) => `${i.path}:${i.code}`);
    };
    expect(await codes([{ kind: 'prefstest.nope' }])).toEqual(['0.kind:unknown_kind']);
    expect(await codes([{ kind: SAMPLE.key }, { kind: SAMPLE.key }])).toEqual(['1.kind:duplicate']);
    expect(await codes([{ kind: SAMPLE.key, email: 'weekly' as never }])).toEqual([
      '0.email:invalid',
    ]);
    expect(await codes([{ kind: SAMPLE.key, inbox: 'yes' as never }])).toEqual(['0.inbox:invalid']);
    expect(await getTenantDb(t.tenantId).read((tx) => readPrefs(tx, u))).toEqual([]);
  });

  it('writeDefaults keeps the lock and members left out and records who wrote them', async () => {
    const kind = defineNotificationKind({
      key: 'prefstest.defaults',
      feature: 'notifications.inbox',
      defaults: { inbox: true, email: 'off', push: false },
      titleKey: 'prefstest.defaults.title',
    });
    await inChange(t.tenantId, (tx) =>
      writeDefaults(tx, t.ownerId, [{ kind: kind.key, email: 'digest', locked: true }]),
    );
    await inChange(t.tenantId, (tx) => writeDefaults(tx, null, [{ kind: kind.key, push: true }]));
    const mine = (await getTenantDb(t.tenantId).read((tx) => readDefaults(tx))).find(
      (r) => r.kind === kind.key,
    );
    expect(mine).toEqual({
      kind: kind.key,
      inbox: null,
      email: 'digest',
      push: true,
      locked: true,
    });
    const [row] = await rowsOf<{ updated_by: string | null }>(
      t.tenantId,
      'select updated_by::text as updated_by from tenant.notification_defaults where kind = $1',
      [kind.key],
    );
    expect(row?.updated_by).toBeNull();
    expect(
      (await getTenantDb(other.tenantId).read((tx) => readDefaults(tx))).some(
        (r) => r.kind === kind.key,
      ),
    ).toBe(false);
  });

  it('readUserSettings answers the defaults; writeUserSettings keeps members left out and checks values', async () => {
    const [u1, u2] = [newId(), newId()];
    const db = getTenantDb(t.tenantId);
    expect(await db.read((tx) => readUserSettings(tx, u1))).toEqual({
      digestHour: 7,
      timeZone: 'UTC',
      locale: null,
      lastDigestOn: null,
    });
    await inChange(t.tenantId, (tx) =>
      writeUserSettings(tx, u1, { digestHour: 18, timeZone: 'Europe/Amsterdam' }),
    );
    await inChange(t.tenantId, (tx) => writeUserSettings(tx, u1, { locale: 'nl' }));
    await inChange(t.tenantId, (tx) => writeUserSettings(tx, u2, { digestHour: 0 }));
    expect(await db.read((tx) => readUserSettings(tx, u1))).toEqual({
      digestHour: 18,
      timeZone: 'Europe/Amsterdam',
      locale: 'nl',
      lastDigestOn: null,
    });
    expect((await db.read((tx) => readUserSettings(tx, u2))).digestHour).toBe(0);
    expect(
      (await getTenantDb(other.tenantId).read((tx) => readUserSettings(tx, u1))).digestHour,
    ).toBe(7);
    for (const [bad, path] of [
      [{ digestHour: 24 }, 'digestHour'],
      [{ digestHour: 1.5 }, 'digestHour'],
      [{ timeZone: 'Mars/Olympus' }, 'timeZone'],
      [{ locale: 'not a locale' }, 'locale'],
    ] as const) {
      const e = await inChange(t.tenantId, (tx) => writeUserSettings(tx, u1, bad)).catch(
        (x: unknown) => x,
      );
      expect(e).toBeInstanceOf(ValidationError);
      expect((e as ValidationError).issues.map((i) => i.path)).toEqual([path]);
    }
  });
});
