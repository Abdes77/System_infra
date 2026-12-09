// `deviceMode` (T13AS01, docs/design/part-13.md §2.7): `memory` for a support session, for any
// request with the preview header, and for a tenant whose own setting is `memory`; otherwise
// `device`. The setting is read through the tenant database (`getTenantDb`).
import { commitChange } from '@erp/db';
import { beforeAll, describe, expect, it } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_ROLES_HEADER } from '../../src/context.ts';
import { deviceMode, readDeviceSetting } from '../../src/device/mode.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';

let plain: Workspace;
let memory: Workspace;

type ModeContext = Parameters<typeof deviceMode>[0];
const ctxOf = (
  w: Workspace,
  options: { support?: boolean; headers?: Record<string, string> } = {},
): ModeContext => ({
  db: w.db,
  session: {
    ...(options.support ? { supportStaffId: '0190f300-0000-7000-8000-00000000aaaa' } : {}),
  } as TenantContext['session'],
  headers: new Headers(options.headers ?? {}),
});

beforeAll(async () => {
  plain = await crmWorkspace();
  memory = await crmWorkspace();
  await commitChange(memory.db, {
    actor: { userId: null, staffId: null, requestId: 'device-mode-test' },
    action: 'device.settings_set',
    object: { kind: 'device_settings', id: memory.tenantId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(`insert into tenant.device_settings (tenant_id, mode) values ($1, 'memory')`, [
        tx.tenantId,
      ]);
      return { before: 'device', after: 'memory' };
    },
    audit: (r) => r,
    events: () => [{ topic: 'device.settings_changed', payload: { mode: 'memory' } }],
  });
}, 180_000);

describe('deviceMode', () => {
  it('is device for a plain request of a tenant without a row', async () => {
    expect(await readDeviceSetting(ctxOf(plain))).toBe('device');
    expect(await deviceMode(ctxOf(plain))).toBe('device');
  });

  it('is memory for a support session', async () => {
    expect(await deviceMode(ctxOf(plain, { support: true }))).toBe('memory');
  });

  it('is memory for a request with the preview header, honoured or not', async () => {
    expect(await deviceMode(ctxOf(plain, { headers: { [PREVIEW_HEADER]: '1' } }))).toBe('memory');
    expect(await deviceMode(ctxOf(plain, { headers: { [PREVIEW_HEADER]: '0' } }))).toBe('device');
  });

  it('is memory for a preview with live actions, and for a preview as roles', async () => {
    // Main's second preview value (configuration.md §8.3, merged after T13A): still a preview.
    expect(await deviceMode(ctxOf(plain, { headers: { [PREVIEW_HEADER]: 'live' } }))).toBe(
      'memory',
    );
    const asRoles = {
      [PREVIEW_HEADER]: '1',
      [PREVIEW_ROLES_HEADER]: '0190f300-0000-7000-8000-00000000bbbb',
    };
    expect(await deviceMode(ctxOf(plain, { headers: asRoles }))).toBe('memory');
  });

  it('is memory for a tenant whose setting is memory', async () => {
    expect(await readDeviceSetting(ctxOf(memory))).toBe('memory');
    expect(await deviceMode(ctxOf(memory))).toBe('memory');
  });
});
