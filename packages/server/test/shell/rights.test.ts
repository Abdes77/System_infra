// `shellOf` over entries of the test and the contexts the request path makes: each kind of right,
// the order of the answer, and the registry's refusal of a key that is taken.
import { closeConnections, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { TenantContext } from '../../src/middleware/context.ts';
import { shellOf } from '../../src/shell/answer.ts';
import {
  registerShellEntries,
  type ShellEntry,
  type ShellRight,
  shellEntries,
} from '../../src/shell/registry.ts';
import { supportSession } from '../device/support.ts';
import { crmWorkspace, ROLE_NAMES, type RoleName, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { contextOf, entry, freshApp, keysOf } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

let ws: Workspace;
const ctx = {} as Record<RoleName, TenantContext>;
/** A support session acting as the admin, who is the billing user. */
let support: TenantContext;

beforeAll(async () => {
  ws = await crmWorkspace();
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.tenant_billing (tenant_id, billing_user_id) values ($1::uuid, $2::uuid)
       on conflict (tenant_id) do update set billing_user_id = excluded.billing_user_id`,
      [ws.tenantId, ws.members.admin.userId],
    ),
  );
  for (const role of ROLE_NAMES) ctx[role] = await contextOf(ws.members[role].session, ws.host);
  const session = await supportSession(freshApp(), ws.members.admin.userId, ws);
  support = await contextOf(session, ws.host);
}, 180_000);

afterAll(removeSupportStaff);

const menuOf = async (c: TenantContext, entries: ShellEntry[]) =>
  keysOf((await shellOf(c, {}, entries))?.menu ?? []);
/** The roles whose member has an entry with this right. */
const rolesWith = async (right: ShellRight) => {
  const held: RoleName[] = [];
  for (const role of ROLE_NAMES) {
    if ((await menuOf(ctx[role], [entry('x', { right })])) === 'x') held.push(role);
  }
  return held;
};

describe('the right of an entry', () => {
  it('without one: every member', async () => {
    for (const role of ROLE_NAMES) expect(await menuOf(ctx[role], [entry('x')]), role).toBe('x');
  });

  it('is never enough without the feature', async () => {
    const off = { ...ctx.admin, features: [] };
    expect(await menuOf(off, [entry('x'), entry('y', { right: 'customize' })])).toBe('');
  });

  it('a grant, and a list that means any of them', async () => {
    expect(await rolesWith('customize')).toEqual(['admin']);
    const only = (grant: 'config.publish' | 'manageMembers') => ({
      ...ctx.viewer,
      grants: { ...ctx.viewer.grants, [grant]: true },
    });
    const any = [entry('x', { right: ['config.edit.pages', 'config.publish'] })];
    expect(await menuOf(only('config.publish'), any)).toBe('x');
    expect(await menuOf(only('manageMembers'), any)).toBe('');
    expect(await rolesWith([])).toEqual([]);
  });

  it('a grant is read from the published configuration, never from the one that is drawn', async () => {
    const drawn = { ...ctx.viewer.config, grants: { ...ctx.admin.grants } };
    const preview = { ...ctx.viewer, config: drawn, drawn };
    expect(await menuOf(preview, [entry('x', { right: 'customize' })])).toBe('');
  });

  it('an action on a record type, held or not', async () => {
    expect(await rolesWith({ type: 'company', action: 'read' })).toEqual([
      'admin',
      'sales',
      'viewer',
    ]);
    expect(await rolesWith({ type: 'company', action: 'create' })).toEqual(['admin', 'sales']);
    // Some of the records are enough: sales updates its own deals only.
    expect(await rolesWith({ type: 'deal', action: 'update' })).toEqual([
      'admin',
      'sales',
      'limited',
    ]);
    expect(await rolesWith({ type: 'deal', action: 'delete' })).toEqual(['admin', 'sales']);
  });

  it('a record type the app does not have: nobody', async () => {
    expect(await rolesWith({ type: 'post', action: 'read' })).toEqual([]);
  });

  it('the billing user, not another member, and not a support session acting as them', async () => {
    expect(await rolesWith('billingUser')).toEqual(['admin']);
    expect(support.user.id).toBe(ws.members.admin.userId);
    expect(support.runtime.billingUserId).toBe(ws.members.admin.userId);
    expect(await menuOf(support, [entry('x', { right: 'billingUser' })])).toBe('');
    // What the member's grants give, the support session has.
    expect(await menuOf(support, [entry('x', { right: 'customize' })])).toBe('x');
  });
});

describe('the answer', () => {
  it('is in order, equal numbers by key, each entry at its own place', async () => {
    const entries = [
      entry('c', { order: 20 }),
      entry('b', { order: 20 }),
      entry('z', { order: 5 }),
      entry('u2', { place: 'user', order: 9 }),
      entry('u1', { place: 'user', order: 10 }),
      entry('s', { place: 'settings' }),
      entry('a', { order: 30 }),
    ];
    const given = keysOf(entries);
    const shell = await shellOf(ctx.viewer, {}, entries);
    expect(keysOf(shell?.menu ?? [])).toBe('z b c a');
    expect(keysOf(shell?.user ?? [])).toBe('u2 u1');
    expect(keysOf(shell?.settings ?? [])).toBe('s');
    expect(keysOf(entries)).toBe(given);
  });

  it('holds no entry of the menu that opens a page of the app', async () => {
    const page = entry('x', { opens: { page: 'dashboard' } });
    expect(await menuOf(ctx.viewer, [page])).toBe('');
  });
});

describe('registerShellEntries', () => {
  it('refuses a key that is taken and a key given twice, and adds nothing of the call', () => {
    const before = keysOf(shellEntries());
    expect(before.split(' ')).toContain('settings');
    expect(() => registerShellEntries(entry('test-new'), entry('settings'))).toThrow(
      'shell entry "settings" is registered twice',
    );
    expect(() => registerShellEntries(entry('test-new'), entry('test-new'))).toThrow(
      'shell entry "test-new" is registered twice',
    );
    expect(keysOf(shellEntries())).toBe(before);
  });

  it('refuses an empty list of features, and adds nothing of the call', () => {
    const before = keysOf(shellEntries());
    expect(() =>
      registerShellEntries(entry('test-new'), entry('test-none', { feature: [] })),
    ).toThrow('shell entry "test-none" names no feature');
    expect(keysOf(shellEntries())).toBe(before);
  });
});
