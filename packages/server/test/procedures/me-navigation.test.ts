// `me.get` answers the navigation in force for the member (owner, 17 and 18 December 2026;
// autobuild/designs/vanyre/BRIEF.md section 6), from the settings `shell.navigation.*` of the
// module settings registry: nothing without the feature `settings.module`; the side menu on both
// device classes by default; the workspace's choice for every member; a member's own choice
// before the workspace's, for that member and device class only; an invalid choice is refused
// and changes nothing; a member without `customize` cannot change any of it; another workspace
// with the feature sees nothing of it.
import { closeConnections } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures } from '../inbox/support.ts';
import { answer, crmWorkspace, type Workspace } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

type Mode = 'side' | 'bottom' | 'both';
interface Me {
  navigation?: { desktop: Mode; mobile: Mode };
}
interface Written {
  version: number;
  changed: boolean;
  code?: string;
}

const app = testApp();
/** `settings.module` granted. */
let ws: Workspace;
/** No `settings.module`. */
let plain: Workspace;
/** `settings.module` granted, nothing stored: another tenant. */
let other: Workspace;
/** The stored version of each setting this file wrote. */
const versions = new Map<string, number>();

const call = <T = unknown>(path: string, input?: unknown, w: Workspace = ws, as?: TestSession) =>
  answer<T>(app.as(as ?? w.members.admin.session, w.host).call(path, input));
const navigationOf = async (as: TestSession, w: Workspace = ws) => {
  const res = await call<Me>('me.get', undefined, w, as);
  expect(res.status).toBe(200);
  return res.data.navigation;
};
/** Stores a value of module `shell` as the admin and keeps its new version. */
const set = async (key: string, value: unknown, as?: TestSession) => {
  const res = await call<Written>(
    'settings.module.set',
    { module: 'shell', key, value, expectedVersion: versions.get(key) ?? null },
    ws,
    as,
  );
  if (res.status === 200) versions.set(key, res.data.version);
  return res;
};

beforeAll(async () => {
  [ws, plain, other] = await Promise.all([crmWorkspace(), crmWorkspace(), crmWorkspace()]);
  // The runtime of a tenant is cached by the request path: the key is set before any call.
  await grantFeatures(ws.tenantId, ['settings.module']);
  await grantFeatures(other.tenantId, ['settings.module']);
}, 180_000);

afterAll(async () => {
  // Leave the workspace as it was found: its own values removed.
  for (const [key, expectedVersion] of versions) {
    await call('settings.module.reset', { module: 'shell', key, expectedVersion });
  }
});

describe('me.get navigation', () => {
  it('is absent for a tenant without the feature settings.module', async () => {
    expect(await navigationOf(plain.members.admin.session, plain)).toBeUndefined();
    expect(await navigationOf(plain.members.viewer.session, plain)).toBeUndefined();
  });

  it('is the side menu on both device classes while nothing is stored', async () => {
    for (const member of [ws.members.admin, ws.members.sales, ws.members.viewer]) {
      expect(await navigationOf(member.session), member.role).toEqual({
        desktop: 'side',
        mobile: 'side',
      });
    }
  });

  it("answers the workspace's choice, per device class, to every member", async () => {
    expect((await set('navigation.mobile', 'bottom')).status).toBe(200);
    for (const member of [ws.members.admin, ws.members.sales, ws.members.viewer]) {
      expect(await navigationOf(member.session), member.role).toEqual({
        desktop: 'side',
        mobile: 'bottom',
      });
    }
    expect((await set('navigation.desktop', 'both')).status).toBe(200);
    expect(await navigationOf(ws.members.viewer.session)).toEqual({
      desktop: 'both',
      mobile: 'bottom',
    });
  });

  it("leaves another workspace's navigation as it was, an entry for its user too", async () => {
    // An entry naming a user of the other workspace is only text here: it gives that user nothing.
    const foreign = [{ user: other.members.sales.userId, desktop: 'bottom', mobile: 'both' }];
    expect((await set('navigation.members', foreign)).status).toBe(200);
    for (const member of [other.members.admin, other.members.sales]) {
      expect(await navigationOf(member.session, other), member.role).toEqual({
        desktop: 'side',
        mobile: 'side',
      });
    }
    expect((await set('navigation.members', [])).status).toBe(200);
  });

  it("puts a member's own choice first, for that member and device class only", async () => {
    const own = [{ user: ws.members.sales.userId, desktop: 'bottom', mobile: null }];
    expect((await set('navigation.members', own)).status).toBe(200);
    // Desktop is the member's own; mobile (null) stays the workspace's.
    expect(await navigationOf(ws.members.sales.session)).toEqual({
      desktop: 'bottom',
      mobile: 'bottom',
    });
    for (const member of [ws.members.admin, ws.members.viewer]) {
      expect(await navigationOf(member.session), member.role).toEqual({
        desktop: 'both',
        mobile: 'bottom',
      });
    }
    // Removing the member's row gives the workspace's choice back.
    expect((await set('navigation.members', [])).status).toBe(200);
    expect(await navigationOf(ws.members.sales.session)).toEqual({
      desktop: 'both',
      mobile: 'bottom',
    });
  });

  it('refuses a choice that is not side, bottom or both, and a member listed twice', async () => {
    const before = await navigationOf(ws.members.viewer.session);
    expect((await set('navigation.desktop', 'none')).status).toBe(422);
    expect((await set('navigation.mobile', '')).status).toBe(422);
    const user = ws.members.sales.userId;
    const twice = [
      { user, desktop: 'side', mobile: null },
      { user, desktop: 'bottom', mobile: null },
    ];
    expect((await set('navigation.members', twice)).status).toBe(422);
    expect(
      (await set('navigation.members', [{ user, desktop: 'none', mobile: null }])).status,
    ).toBe(422);
    expect(await navigationOf(ws.members.viewer.session)).toEqual(before);
    expect(await navigationOf(ws.members.sales.session)).toEqual(before);
  });

  it('lets no member without customize change the navigation, their own included', async () => {
    const before = await navigationOf(ws.members.sales.session);
    for (const member of [ws.members.sales, ws.members.viewer, ws.members.limited]) {
      const own = [{ user: member.userId, desktop: 'bottom', mobile: 'bottom' }];
      expect((await set('navigation.members', own, member.session)).status, member.role).toBe(403);
      expect((await set('navigation.desktop', 'bottom', member.session)).status, member.role).toBe(
        403,
      );
    }
    expect(await navigationOf(ws.members.sales.session)).toEqual(before);
  });
});
