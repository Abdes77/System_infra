// The staff contract of `recordTypeMoves` (docs/design/part-33.md 4.2).
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import {
  contractToJson,
  permissionProblems,
  recordTypeMoveItemSchema,
  recordTypeMoveSettingsInputSchema,
  recordTypeMoveStateSchema,
  recordTypeMovesContract,
} from '../src/index.ts';

const inputOf = (procedure: unknown): z.ZodType =>
  (procedure as { '~orpc': { inputSchema: z.ZodType } })['~orpc'].inputSchema;
const listInput = inputOf(recordTypeMovesContract.list);

describe('staff contract of recordTypeMoves', () => {
  it('names the permission of design 4.2 on each of the seven procedures', () => {
    const metas = Object.fromEntries(
      contractToJson(recordTypeMovesContract).procedures.map((p) => [p.path, p.meta]),
    );
    const read = { feature: 'admin.core', permission: 'recordTypeMoves.read' };
    const manage = { feature: 'admin.core', permission: 'recordTypeMoves.manage' };
    expect(metas).toEqual({
      list: read,
      settings: read,
      settingsSet: manage,
      prepare: manage,
      confirm: manage,
      cancel: manage,
      retry: manage,
    });
  });

  it('permissionProblems finds nothing', () => {
    expect(permissionProblems(recordTypeMovesContract)).toEqual([]);
  });

  it('limit takes 1 to 200 and refuses the rest', () => {
    for (const limit of [1, 200]) {
      expect(listInput.safeParse({ limit }).success, String(limit)).toBe(true);
    }
    expect(listInput.safeParse({}).success).toBe(true);
    for (const limit of [0, 201, 1.5, '50']) {
      expect(listInput.safeParse({ limit }).success, JSON.stringify(limit)).toBe(false);
    }
  });

  it('states takes known states only and no empty list', () => {
    const all = recordTypeMoveStateSchema.options;
    expect(all).toEqual([
      'requested',
      'flagged',
      'planned',
      'created',
      'copying',
      'ready',
      'switching',
      'moved',
      'failed',
      'cancelled',
      'reverting',
      'reverted',
    ]);
    expect(listInput.safeParse({ states: all }).success).toBe(true);
    expect(listInput.safeParse({ states: ['failed'] }).success).toBe(true);
    expect(listInput.safeParse({ states: [] }).success).toBe(false);
    expect(listInput.safeParse({ states: ['done'] }).success).toBe(false);
    expect(listInput.safeParse({ states: [...all, 'moved'] }).success).toBe(false);
  });

  it('the settings input keeps the bounds of design 3.1', () => {
    const good = { autoSwitch: false, quietFrom: 2, quietTo: 5, maxTablesPerDatabase: 200 };
    const takes = (input: unknown) => recordTypeMoveSettingsInputSchema.safeParse(input).success;
    expect(takes(good)).toBe(true);
    expect(takes({ ...good, quietFrom: 7, quietTo: 7 })).toBe(true);
    for (const name of ['quietFrom', 'quietTo'] as const) {
      expect(takes({ ...good, [name]: 0 }), name).toBe(true);
      expect(takes({ ...good, [name]: 23 }), name).toBe(true);
      expect(takes({ ...good, [name]: -1 }), name).toBe(false);
      expect(takes({ ...good, [name]: 24 }), name).toBe(false);
      expect(takes({ ...good, [name]: 1.5 }), name).toBe(false);
    }
    expect(takes({ ...good, maxTablesPerDatabase: 1 })).toBe(true);
    expect(takes({ ...good, maxTablesPerDatabase: 1000 })).toBe(true);
    expect(takes({ ...good, maxTablesPerDatabase: 0 })).toBe(false);
    expect(takes({ ...good, maxTablesPerDatabase: 1001 })).toBe(false);
    expect(takes({ ...good, maxTablesPerDatabase: 1.5 })).toBe(false);
    for (const name of Object.keys(good)) {
      const missing: Record<string, unknown> = { ...good };
      delete missing[name];
      expect(takes(missing), `without ${name}`).toBe(false);
    }
  });

  it('an item with every nullable member null parses', () => {
    const item = {
      tenantId: 'tenant',
      tenantName: 'Tenant',
      typeId: 'type',
      typeKey: null,
      state: 'requested',
      liveCount: null,
      countedAt: null,
      copied: 0,
      total: 0,
      ddlPending: false,
      lastError: null,
      windowMs: null,
      movedAt: null,
      cleanedAt: null,
      requestedAt: null,
      confirmedAt: null,
      cancelRequestedAt: null,
      retryRequestedAt: null,
      updatedAt: '2026-12-22T00:00:00.000Z',
    };
    expect(recordTypeMoveItemSchema.parse(item)).toEqual(item);
  });
});
