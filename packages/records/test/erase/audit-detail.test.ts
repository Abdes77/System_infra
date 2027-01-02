// What the audit view and its export give out of a record that was emptied (step T12IS03j):
// `auditDetailsFor` over the audit rows as they are stored, those of the erasure itself and the older
// ones once the later walk over the log has put the mark into them. An erased value is empty on both
// sides, as in the history (docs/contracts/records.md §6.13), and nobody gets the stored mark.
import { AUDIT_LOG_SOURCE, type JsonObject } from '@erp/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type AccessPolicy, auditDetailsFor, type FieldChanges } from '../../src/index.ts';
import { ERASED } from '../../src/store/erase.ts';
import { markAudit } from './marks.ts';
import { actor, byId, idOf, idsOf, STORES, type World, worlds } from './support.ts';

const { world, purge } = worlds();
afterAll(purge);

const allow = { allow: true };
const NONE = [null, null];

interface Stored {
  action: string;
  detail: JsonObject;
}
const changesOf = (detail: unknown) => (detail as { changes: FieldChanges }).changes;

describe.each(STORES)('%s storage', (store) => {
  let w: World;
  beforeAll(async () => {
    w = await world(store);
  });
  const person = (name: string, more: Record<string, unknown> = {}) =>
    w.create({ text: name, email: `${name.toLowerCase()}@erase.example.test`, ...more });
  const hiding = (...keys: string[]): AccessPolicy => {
    const all = { read: allow, create: allow, update: allow, delete: allow };
    return {
      types: {
        [w.type.id]: { ...all, readonly: [], hidden: idsOf(w.type, ...keys) },
        // What is calculated from the town is seen by who may read the town.
        [w.town.id]: { ...all, hidden: [] },
      },
    };
  };
  /** The audit rows of the record's own writes as they are stored, oldest first. */
  const storedOf = (id: string): Promise<Stored[]> =>
    w.db.read((tx) =>
      tx.query<Stored & Record<string, unknown>>(
        `select a.action, a.detail from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.object_kind = 'record' and a.object_id = $2
          order by (a.detail ->> 'version')::int`,
        [w.db.tenantId, id],
      ),
    );
  const shown = (id: string, rows: readonly Stored[], policy: AccessPolicy = hiding()) =>
    auditDetailsFor(
      { db: w.db, schema: w.schema, policy, actor },
      rows.map(({ detail }) => ({ objectKind: 'record', objectId: id, detail })),
    );

  it('shows an erased value as empty on both sides, in the row of the erasure and in the older ones', async () => {
    const id = await person('Paulaqx', { long_text: 'a story', number: 7 });
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { text: 'Paulaqx B', number: 8 }),
    });
    await w.erase({ id, fieldIds: idsOf(w.type, 'text', 'email', 'long_text') });
    const fresh = await storedOf(id);
    // The mark is there, so the answer without it is no accident.
    const erased = changesOf(fresh[2]?.detail);
    expect(Object.keys(erased).length).toBeGreaterThanOrEqual(3);
    for (const change of Object.values(erased)) expect(change).toEqual([ERASED, ERASED]);
    const [, , erasure] = await shown(id, fresh);
    expect(erasure).toEqual({
      ...fresh[2]?.detail,
      changes: Object.fromEntries(Object.keys(erased).map((field) => [field, NONE])),
    });

    const gone = Object.keys(erased);
    expect(await markAudit(w.tenant, id, gone)).toBe(3);
    const marked = await storedOf(id);
    expect(JSON.stringify(marked)).toContain('$erased');
    const details = await shown(id, marked);
    expect(JSON.stringify(details)).not.toMatch(/\$erased|Paulaqx|a story/i);
    marked.forEach(({ detail }, at) => {
      // Every other field and every other member is what is stored.
      const changes = Object.entries(changesOf(detail)).map(([field, change]) => [
        field,
        gone.includes(field) ? NONE : change,
      ]);
      expect(details[at]).toEqual({ ...detail, changes: Object.fromEntries(changes) });
    });
    expect(changesOf(details[1])[idOf(w.type, 'number')]).toEqual([7, 8]);
  });

  it('keeps a hidden field hidden: the answer is the one from before the mark', async () => {
    const id = await person('Renateqx', { long_text: 'first', number: 1 });
    const policy = hiding('long_text', 'text');
    const before = await shown(id, await storedOf(id), policy);
    await markAudit(w.tenant, id, idsOf(w.type, 'long_text', 'text'));
    const rows = await storedOf(id);
    expect(JSON.stringify(rows)).toContain('$erased');
    expect(JSON.stringify(await shown(id, rows, policy))).toBe(JSON.stringify(before));

    await w.erase({ id, fieldIds: idsOf(w.type, 'long_text', 'number') });
    const [, erasure] = await shown(id, await storedOf(id), policy);
    expect(changesOf(erasure)).toEqual({ [idOf(w.type, 'number')]: NONE });
  });

  it('gives a row without a mark exactly as it is stored', async () => {
    const id = await person('Sabineqx', {
      money: { amount: 5, currency: 'EUR' },
      multi_choice: ['other'],
      // A text somebody typed is no mark.
      long_text: '{"$erased":true}',
    });
    await w.storeOf().update(w.type.id, id, {
      expectedVersion: 1,
      values: byId(w.type, { text: 'Sabine', number: 3 }),
    });
    const rows = await storedOf(id);
    expect(rows.map((r) => r.action)).toEqual(['record.create', 'record.update']);
    expect(JSON.stringify(await shown(id, rows))).toBe(
      JSON.stringify(rows.map(({ detail }) => detail)),
    );
  });
});
