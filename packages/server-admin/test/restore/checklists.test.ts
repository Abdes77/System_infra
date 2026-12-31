// Checklists in a tenant restore and in the deletion of a company (TPREP1S02; docs/design/part-50.md
// section 4, "Restore and deletion of a company"). The database refuses every change of a published
// version and of a locked checklist, so the two that replace or delete whole tables must get past:
// `tenant_fn.restore_swap` with the version raise behind it, in one change of the admin role as the
// swap makes it, and `tenant_fn.purge_tenant`. The rows are staged as the engine stages them. After
// such a restore a device that still has the versions from before writes over nothing (TPREP1S05).

import type { JsonObject } from '@erp/db';
import {
  commitChange,
  getTenantDb,
  RESTORE_SWAP_SQL,
  restoreStagePut,
  TENANT_TABLES,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { insertSql } from '../../../db/test/contract/support.ts';
import { checklistRow } from '../../../server/src/checklists/access.ts';
import { saveIn } from '../../../server/src/checklists/save.ts';
import { liveVersions, raiseVersions, versionedTables } from '../../src/restore/versions.ts';
import { onTenant, type Query } from './swap-support.ts';

const AT = '2026-12-30T09:00:00Z';
const LOCKED = 'CHECKLIST_LOCKED';
const APPLIED = { kind: 'tenant_restore_run', action: 'tenant.restore.applied' };
/** Our tables that a restore replaces, by name as the engine names them. */
const REPLACED = [
  'checklist_answer_history',
  'checklist_answers',
  'checklist_photos',
  'checklist_reopenings',
  'checklist_reports',
  'checklist_subjects',
  'checklist_template_versions',
  'checklist_templates',
  'checklists',
];
const KEPT = 'preparation_erasures';
const RAISED = ['checklist_answers', 'checklist_templates', 'checklists'];

let t: Awaited<ReturnType<typeof createTestTenant>>;
beforeAll(async () => {
  t = await createTestTenant();
});
afterAll(async () => {
  if (t) await purgeTenant(t.tenantId);
  await closeConnections();
});

const put = async (q: Query, table: string, row: JsonObject): Promise<void> => {
  const { text, params } = insertSql(table, { tenant_id: t.tenantId, ...row });
  await q(text, params);
};
/** An answer of a person to an item. */
const answer = (checklist: string, item: string, value: string, version: number): JsonObject => ({
  checklist_id: checklist,
  item_key: item,
  value,
  answered_by: newId(),
  answered_at: AT,
  version,
});

/** A checklist of the version, locked with a report and a small picture, or open. */
async function checklist(
  q: Query,
  templateVersion: string,
  version: number,
  locked: boolean,
): Promise<string> {
  const id = newId();
  await put(q, 'checklists', {
    id,
    template_version_id: templateVersion,
    title: 'Arrival check',
    version,
    ...(locked && {
      state: 'complete',
      completed_at: AT,
      locked_at: AT,
      locked_by_type: newId(),
      locked_by_id: newId(),
      report_file_id: newId(),
    }),
  });
  await put(q, 'checklist_answers', answer(id, 'keys', 'two', version - 1));
  await put(q, 'checklist_answers', answer(id, 'tyres', 'four millimetres', version));
  await put(q, 'checklist_answer_history', {
    id: newId(),
    checklist_id: id,
    item_key: 'tyres',
    answer_version: version - 1,
    value: 'three millimetres',
    answered_by: newId(),
    answered_at: AT,
    why: 'replaced',
  });
  await put(q, 'checklist_photos', {
    id: newId(),
    checklist_id: id,
    item_key: 'front',
    file_id: newId(),
    small_file_id: locked ? newId() : null,
    position: 0,
    added_by: newId(),
  });
  await put(q, 'checklist_subjects', { type_id: newId(), record_id: newId(), checklist_id: id });
  await put(q, 'checklist_reopenings', {
    id: newId(),
    checklist_id: id,
    checklist_version: version - 1,
    reason: 'The tyres were measured again',
    reopened_by: newId(),
  });
  await put(q, 'checklist_reports', {
    id: newId(),
    checklist_id: id,
    checklist_version: version,
    user_id: newId(),
    perm_version: 1,
    lang: 'en',
    expires_at: '2030-01-01T00:00:00Z',
  });
  return id;
}

/** The tenant's rows of each table, each as its JSON, in the order of their text. */
async function rowsOf(tables: readonly string[]): Promise<Record<string, JsonObject[]>> {
  return onTenant(t.tenantId, async (q) => {
    const out: Record<string, JsonObject[]> = {};
    for (const table of tables) {
      const rows = await q(
        `select to_jsonb(x) as row from tenant.${table} x
          where x.tenant_id = $1::uuid order by (to_jsonb(x) - 'version')::text`,
        [t.tenantId],
      );
      out[table] = rows.map((r) => r.row as JsonObject);
    }
    return out;
  });
}

/** Puts the rows of `point` back as a restore does, and answers what it counted and raised. */
async function swapBack(point: Record<string, JsonObject[]>) {
  const runId = newId();
  for (const table of REPLACED) {
    const rows = point[table] ?? [];
    const columns = Object.keys(rows[0] ?? {});
    await restoreStagePut(t.tenantId, runId, table, 0, columns, JSON.stringify(rows));
  }
  // As `swapChange` does it: the versions in force, the rows, then the raise, all as staff.
  return commitChange(getTenantDb(t.tenantId, 'admin'), {
    actor: { userId: null, staffId: newId(), requestId: runId },
    action: 'test.restore',
    object: { kind: 'test', id: runId },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      const q: Query = (text, params) => tx.query(text, params ?? []);
      const versioned = await versionedTables(q, REPLACED, tx.storage.records);
      expect(versioned).toEqual(RAISED);
      const live = await liveVersions(q, tx.tenantId, versioned, APPLIED);
      const [swapped] = await q(RESTORE_SWAP_SQL, [tx.tenantId, runId, REPLACED, '{}']);
      return {
        counts: swapped?.result as Record<string, { deleted: number; inserted: number }>,
        versions: await raiseVersions(q, tx.tenantId, live),
      };
    },
    audit: () => ({}),
    events: () => [{ topic: 'test.restore', payload: {} }],
  });
}

/** What the app gets for a statement on the tenant's rows: the refusal, or `ok`; never kept. */
async function asApp(text: string, params: unknown[]): Promise<string> {
  const failed = new Error('undo');
  try {
    await commitChange(getTenantDb(t.tenantId), {
      actor: { userId: newId(), staffId: null, requestId: newId() },
      action: 'test.checklist',
      object: { kind: 'test', id: newId() },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        await tx.query(text, params);
        throw failed;
      },
      audit: () => ({}),
      events: () => [{ topic: 'test.checklist', payload: {} }],
    });
  } catch (error) {
    return error === failed ? 'ok' : (error as Error).message;
  }
  throw new Error('the change was kept');
}

describe('a published version and a locked checklist', () => {
  let published = '';
  let locked = '';
  let open = '';

  it('a restore puts them back past their triggers, with a version above all there were', async () => {
    const template = newId();
    published = newId();
    await onTenant(t.tenantId, async (q) => {
      await put(q, 'checklist_templates', {
        id: template,
        name: { en: 'Arrival check' },
        live_version_id: published,
      });
      await put(q, 'checklist_template_versions', {
        id: published,
        template_id: template,
        number: 1,
        doc: { format: 1, sections: [] },
        sha256: 'a1'.repeat(32),
        published_at: AT,
      });
      locked = await checklist(q, published, 5, true);
      open = await checklist(q, published, 3, false);
    });
    const point = await rowsOf(REPLACED);

    // Since the point: an answer more on the open one, whose number is the greatest of the company;
    // another checklist, locked too; a draft of the template; an erasure.
    await onTenant(t.tenantId, async (q) => {
      await q('update tenant.checklists set version = 9 where id = $1::uuid', [open]);
      await put(q, 'checklist_answers', answer(open, 'lights', 'both', 9));
      await checklist(q, published, 7, true);
      await put(q, 'checklist_template_versions', {
        id: newId(),
        template_id: template,
        doc: { format: 1, sections: [] },
      });
      await put(q, KEPT, { kind: 'checklist', key: newId(), at: AT });
    });
    const kept = await rowsOf([KEPT]);

    const { counts, versions } = await swapBack(point);

    expect(counts.checklists).toEqual({ deleted: 3, inserted: 2 });
    expect(counts.checklist_answers).toEqual({ deleted: 7, inserted: 4 });
    expect(counts.checklist_template_versions).toEqual({ deleted: 2, inserted: 1 });
    // One above the greatest live before the swap, also where that row is gone.
    expect(versions).toEqual({ checklist_answers: 10, checklist_templates: 2, checklists: 10 });
    const after = await rowsOf(REPLACED);
    for (const table of REPLACED) {
      const given = versions[table];
      const expected = (point[table] ?? []).map((row) =>
        given === undefined ? row : { ...row, version: given },
      );
      expect([table, after[table]]).toEqual([table, expected]);
    }
    // The history keeps the numbers its answers had, and what was erased stays on record.
    expect(after.checklist_answer_history?.map((r) => r.answer_version).sort()).toEqual([2, 4]);
    expect(after.checklist_reopenings?.map((r) => r.checklist_version).sort()).toEqual([2, 4]);
    expect(await rowsOf([KEPT])).toEqual(kept);
  });

  it('are as closed after it as before', async () => {
    const answers = 'update tenant.checklist_answers set note = $2 where checklist_id = $1::uuid';
    expect(await asApp(answers, [locked, 'x'])).toBe(LOCKED);
    expect(await asApp('delete from tenant.checklists where id = $1::uuid', [locked])).toBe(LOCKED);
    expect(
      await asApp('delete from tenant.checklist_template_versions where id = $1::uuid', [
        published,
      ]),
    ).toBe('CHECKLIST_VERSION_PUBLISHED');
    expect(await asApp(answers, [open, 'x'])).toBe('ok');
  });

  it('a device from before it writes over no answer, whatever it saw', async () => {
    const [owner, other, third] = [newId(), newId(), newId()];
    const [template, version, id] = [newId(), newId(), newId()];
    const check = (key: string) => ({
      ...{ key, kind: 'check', label: { en: key }, help: null, required: true },
    });
    const items = ['since', 'changed', 'unseen'].map(check);
    await onTenant(t.tenantId, async (q) => {
      await put(q, 'checklist_templates', {
        ...{ id: template, name: { en: 'Return check' }, live_version_id: version },
      });
      await put(q, 'checklist_template_versions', {
        ...{ id: version, template_id: template, number: 1, sha256: 'b2'.repeat(32) },
        doc: { format: 1, sections: [{ key: 'all', label: { en: 'All' }, items }] },
        published_at: AT,
      });
      await put(q, 'checklists', { id, template_version_id: version, title: 'Return check' });
    });
    /** One answer saved as `checklists.save` saves it; the point's version and the outcome. */
    const save = async (userId: string, itemKey: string, base: number | null, note: string) => {
      const actor = { userId, staffId: null, requestId: newId() };
      const answer = { itemKey, base, state: 'ok' as const, value: null, note };
      const { items: saved } = await commitChange(getTenantDb(t.tenantId), {
        actor,
        action: 'test.save',
        object: { kind: 'test', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async (tx) => {
          const row = await checklistRow(tx, id, true);
          if (row === null) throw new Error('no such checklist');
          return saveIn(
            { tx, features: [] },
            {
              ...{ checklist: row, from: { userId } },
              save: { answers: [{ ...answer, answeredAt: new Date(AT) }], photos: [] },
            },
          );
        },
        audit: () => ({}),
        events: () => [{ topic: 'test.save', payload: {} }],
      });
      return { version: Number(saved[0]?.version), outcome: saved[0]?.outcome };
    };
    const now = async () => {
      const { checklist_answers: rows } = await rowsOf(['checklist_answers']);
      const own = (rows ?? []).filter((row) => row.checklist_id === id);
      return Object.fromEntries(
        own.map(({ item_key: key, note, rival }) => [
          String(key),
          [note, (rival as JsonObject | null)?.note ?? null],
        ]),
      );
    };

    const seen = await save(owner, 'changed', null, 'before');
    await save(owner, 'unseen', null, 'never seen');
    const point = await rowsOf(REPLACED);
    const gone = await save(other, 'since', null, 'after the point');
    const changed = await save(other, 'changed', seen.version, 'changed after it');
    expect([gone.outcome, changed.outcome]).toEqual(['stored', 'stored']);
    await swapBack(point);
    expect(await now()).toEqual({ changed: ['before', null], unseen: ['never seen', null] });

    // The answer is gone, somebody else gives one, and the device saves again with what it saw.
    expect((await save(owner, 'since', null, 'given again')).outcome).toBe('stored');
    expect((await save(other, 'since', gone.version, 'from the device')).outcome).toBe('rival');
    // The answer is as it was, but no number from before the restore is its own.
    expect((await save(other, 'changed', seen.version, 'once more')).outcome).toBe('rival');
    const late = await save(third, 'changed', changed.version, 'by a third');
    expect(late.outcome).toBe('kept_in_history');
    // A device that never saw an answer.
    expect((await save(other, 'unseen', null, 'the first, it thinks')).outcome).toBe('rival');
    expect(await now()).toEqual({
      since: ['given again', 'from the device'],
      changed: ['before', 'once more'],
      unseen: ['never seen', 'the first, it thinks'],
    });
  });

  it('go with the company, and nothing of it is left', async () => {
    const ours = [...REPLACED, KEPT];
    // Every table of ours is looked at.
    expect(
      Object.keys(TENANT_TABLES)
        .filter((name) => /^(checklist|preparation)/.test(name))
        .sort(),
    ).toEqual([...ours].sort());
    const before = await rowsOf(ours);
    for (const table of ours) expect(before[table]?.length, table).toBeGreaterThan(0);
    await purgeTenant(t.tenantId);
    expect(await rowsOf(ours)).toEqual(Object.fromEntries(ours.map((name) => [name, []])));
  });
});
