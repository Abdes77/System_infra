// T07CS02a: the kinds of timeline entry, `logActivity` and the text of an entry. A kind is defined
// once; an entry's data holds identifiers, numbers and booleans only, so no field value enters
// the timeline; the row is written in the caller's own change.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_DATA_MAX_BYTES,
  activityKinds,
  defineActivityKind,
  getActivityKind,
  logActivity,
} from '../../src/activity/log.ts';
import { activityText, fillActivityText } from '../../src/activity/text.ts';
import { commentsTenant, inChange, rowsOf } from './support.ts';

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

const def = (key: string) => ({
  key,
  feature: 'records.comments' as const,
  textKey: 'actor.unknown',
});

describe('the timeline entries', () => {
  it('activity: defines a kind', () => {
    const kind = defineActivityKind(def('test.defines'));
    expect(kind).toEqual({
      key: 'test.defines',
      feature: 'records.comments',
      textKey: 'actor.unknown',
    });
    expect(Object.isFrozen(kind)).toBe(true);
    expect(getActivityKind('test.defines')).toBe(kind);
    expect(getActivityKind('test.nothing')).toBeUndefined();
    expect(activityKinds().map((k) => k.key)).toContain('test.defines');
    defineActivityKind(def('test.defines_second'));
    const keys = activityKinds().map((k) => k.key);
    expect(keys.indexOf('test.defines')).toBeLessThan(keys.indexOf('test.defines_second'));
    expect(() => defineActivityKind(def('Test.Bad'))).toThrow();
    expect(() => defineActivityKind(def(`t${'a'.repeat(60)}`))).toThrow();
  });

  it('activity: a kind defined twice throws', () => {
    defineActivityKind(def('test.twice'));
    expect(() => defineActivityKind(def('test.twice'))).toThrow(/twice/);
  });

  it('activity: an undefined kind throws', async () => {
    const t = await commentsTenant();
    await expect(
      inChange(t.tenantId, (tx) =>
        logActivity(tx, { typeId: newId(), recordId: newId(), kind: 'test.never_defined' }),
      ),
    ).rejects.toThrow(/not defined/);
    const rows = await rowsOf(t.tenantId, 'select 1 from tenant.activity');
    expect(rows).toHaveLength(0);
  });

  it('activity: data with a field value throws', async () => {
    defineActivityKind(def('test.data'));
    const t = await commentsTenant();
    const log = (data: unknown, ids = { typeId: newId(), recordId: newId() }) =>
      inChange(t.tenantId, (tx) =>
        logActivity(tx, { ...ids, kind: 'test.data', data: data as never }),
      );
    await expect(log({ name: 'Ada Lovelace' })).rejects.toThrow();
    await expect(log({ nested: { id: newId() } })).rejects.toThrow();
    await expect(log({ ids: Array.from({ length: 101 }, () => newId()) })).rejects.toThrow();
    await expect(log({ ids: [newId(), 'a text'] })).rejects.toThrow();
    await expect(log({ n: Number.POSITIVE_INFINITY })).rejects.toThrow();
    await expect(log({ n: null })).rejects.toThrow();
    await expect(log(['x'])).rejects.toThrow();
    // A member name is an identifier, so free text cannot ride in a name either.
    await expect(log({ 'Ada Lovelace': 1 })).rejects.toThrow(/member name/);
    await expect(log({ 'ada@example.test': true })).rejects.toThrow(/member name/);
    // Only a plain object: a Date or a Map would be stored as something else.
    await expect(log(new Date())).rejects.toThrow(/plain object/);
    await expect(log(new Map([['n', 1]]))).rejects.toThrow(/plain object/);
    await expect(log({}, { typeId: 'nope', recordId: newId() })).rejects.toThrow();
    await expect(log({}, { typeId: newId(), recordId: 'nope' })).rejects.toThrow();
    await expect(
      inChange(t.tenantId, (tx) =>
        logActivity(tx, {
          typeId: newId(),
          recordId: newId(),
          kind: 'test.data',
          actorUserId: 'x',
        }),
      ),
    ).rejects.toThrow();
    expect(await rowsOf(t.tenantId, 'select 1 from tenant.activity')).toHaveLength(0);
  });

  it('activity: data over 2000 bytes throws', async () => {
    defineActivityKind(def('test.big'));
    const t = await commentsTenant();
    const big: Record<string, number> = {};
    for (let i = 0; i < 200; i += 1) big[`count_${i}`] = i;
    expect(JSON.stringify(big).length).toBeGreaterThan(ACTIVITY_DATA_MAX_BYTES);
    await expect(
      inChange(t.tenantId, (tx) =>
        logActivity(tx, { typeId: newId(), recordId: newId(), kind: 'test.big', data: big }),
      ),
    ).rejects.toThrow(/2000/);
    // Under the limit as JSON text but over it as the stored jsonb text: also refused, not a check violation.
    const edge: Record<string, number> = {};
    for (let i = 0; i < 190; i += 1) edge[`c${String(i).padStart(3, '0')}`] = 1;
    expect(JSON.stringify(edge).length).toBeLessThan(ACTIVITY_DATA_MAX_BYTES);
    await expect(
      inChange(t.tenantId, (tx) =>
        logActivity(tx, { typeId: newId(), recordId: newId(), kind: 'test.big', data: edge }),
      ),
    ).rejects.toThrow(/2000/);
    expect(await rowsOf(t.tenantId, 'select 1 from tenant.activity')).toHaveLength(0);
  });

  it("activity: a row is written in the caller's change", async () => {
    defineActivityKind(def('test.row'));
    const t = await commentsTenant();
    const typeId = newId();
    const recordId = newId();
    const approval = newId();
    await inChange(t.tenantId, async (tx) => {
      await logActivity(tx, {
        typeId,
        recordId,
        kind: 'test.row',
        actorUserId: t.ownerId,
        data: { approvalId: approval, count: 3, ok: true, ids: [newId()] },
      });
    });
    await inChange(t.tenantId, (tx) => logActivity(tx, { typeId, recordId, kind: 'test.row' }));
    const rows = await rowsOf<{
      tenant_id: string;
      id: string;
      kind: string;
      actor_user_id: string | null;
      data: Record<string, unknown>;
    }>(
      t.tenantId,
      'select tenant_id, id, kind, actor_user_id, data from tenant.activity where type_id = $1::uuid and record_id = $2::uuid order by at, id',
      [typeId, recordId],
    );
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      tenant_id: t.tenantId,
      kind: 'test.row',
      actor_user_id: t.ownerId,
      data: { approvalId: approval, count: 3, ok: true },
    });
    expect(rows[1]).toMatchObject({ actor_user_id: null, data: {} });
    expect(rows[0]?.id).not.toBe(rows[1]?.id);

    // A change that fails after logging leaves no row: the entry belongs to the caller's change.
    const other = newId();
    await expect(
      inChange(t.tenantId, async (tx) => {
        await logActivity(tx, { typeId, recordId: other, kind: 'test.row' });
        throw new Error('the change fails');
      }),
    ).rejects.toThrow('the change fails');
    expect(
      await rowsOf(t.tenantId, 'select 1 from tenant.activity where record_id = $1::uuid', [other]),
    ).toHaveLength(0);
  });

  it('activity: text fills actor and counts', () => {
    expect(activityText('actor.unknown', 'en')).toBe('Someone');
    expect(activityText('actor.unknown', 'sv-SE')).toBe('Someone');
    expect(() => activityText('test.no_such_text', 'en')).toThrow();
    expect(activityText('actor.unknown', 'en', { actor: 'Ada' })).toBe('Someone');
    const text = '{actor} approved {count} of {total} lines {other}';
    expect(fillActivityText(text, { actor: 'Ada', count: 2, total: 0 })).toBe(
      'Ada approved 2 of 0 lines {other}',
    );
    expect(fillActivityText(text)).toBe(text);
    expect(fillActivityText('{constructor}', {})).toBe('{constructor}');
  });
});
