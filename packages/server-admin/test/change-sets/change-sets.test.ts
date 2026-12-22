// T11ES03 (autobuild/steps/T11E-contract.md sections 6 and 9, design part 11 2.24, Q11.62): change
// sets. Create refuses what `draftOpSchema` refuses with nothing stored; preview reports issues,
// counts, an open draft and a template without a published version and writes nothing; apply
// publishes through the template store, skips an open draft, keeps no draft of a template that
// fails, and answers `already_applied` and `not_found`; the version it published is the target of
// a rollout. The file's own templates, made once; everything written is deleted.
import type { DraftOp } from '@erp/config';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  applyChangeSet,
  ChangeSetNotFoundError,
  countChanges,
  createChangeSet,
  getChangeSet,
  listChangeSets,
  previewChangeSet,
} from '../../src/config/change-sets.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { createRollout } from '../../src/fleet/rollouts/index.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const staff = { userId: null, staffId: newId(), requestId: 't11e-change-sets-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

/** The record type id the templates share, so one change set's field fits each of them. */
const TYPE = newId();
const typeOp = add(TYPE, 'record_type', 'thing', {
  name: { en: 'Thing' },
  pluralName: { en: 'Things' },
  storage: 'json',
});
const fieldOp = (id: string, key: string) =>
  add(id, 'field', key, { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 });

/** `good`: v1 with the type. `drafted`: v1 with the type and an open draft. `bare`: v1 without the type. `empty`: no version. */
const t = { good: '', drafted: '', bare: '', empty: '' };
const changeSetIds: string[] = [];

beforeAll(async () => {
  await withConn('admin', 'platform', async (conn) => {
    const make = async (name: keyof typeof t) =>
      (await createTemplate(conn, staff, { key: `t11e_cs_${name}_${SUFFIX}`, name })).id;
    for (const name of ['good', 'drafted', 'bare'] as const) {
      t[name] = await make(name);
      await saveTemplateDraft(conn, staff, t[name], [
        name === 'bare'
          ? add(newId(), 'record_type', 'other', {
              name: { en: 'Other' },
              pluralName: { en: 'Others' },
              storage: 'json',
            })
          : typeOp,
      ]);
      await publishTemplateVersion(conn, staff, t[name]);
    }
    t.empty = await make('empty');
    await saveTemplateDraft(conn, staff, t.drafted, [fieldOp(newId(), 'note')]);
  });
}, 20_000);

afterAll(async () => {
  const templates = Object.values(t).filter(Boolean);
  const rollouts = (
    await platform<{ id: string }>(
      'select id::text as id from platform.rollouts where template_id = any($1::uuid[])',
      [templates],
    )
  ).map((r) => r.id);
  await platform('delete from platform.rollout_targets where rollout_id = any($1::uuid[])', [
    rollouts,
  ]);
  await platform('delete from platform.rollouts where id = any($1::uuid[])', [rollouts]);
  await platform('delete from platform.change_set_runs where change_set_id = any($1::uuid[])', [
    changeSetIds,
  ]);
  await platform('delete from platform.change_sets where id = any($1::uuid[])', [changeSetIds]);
});

const make = async (ops: unknown[], name = `Change ${SUFFIX}`) => {
  const made = await createChangeSet(staff, { name, ops });
  changeSetIds.push(made.id);
  return made;
};
const countSets = async () =>
  Number(
    (
      await platform<{ n: number }>(
        'select count(*)::int as n from platform.change_sets where created_by = $1::uuid',
        [staff.staffId],
      )
    )[0]?.n,
  );
const issuesOf = async (run: () => Promise<unknown>) => {
  const error = await run().then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ValidationError);
  return (error as ValidationError).issues;
};
/** Versions and staff audit rows of the file's templates, to prove a call wrote nothing. */
const snapshot = async () => ({
  versions: await platform(
    `select template_id::text, version, status, doc::text from platform.template_versions
      where template_id = any($1::uuid[]) order by 1, 2`,
    [Object.values(t)],
  ),
  audit: await platform(
    'select id::text from platform.staff_audit where target = any($1::text[]) order by 1',
    [Object.values(t).map((id) => `template:${id}`)],
  ),
});

describe('createChangeSet', () => {
  it('refuses a bad list, a bad name and a bad op, storing nothing', async () => {
    const before = await countSets();
    const field = fieldOp(newId(), 'code');
    expect(await issuesOf(() => createChangeSet(staff, { name: 'x', ops: [] }))).toEqual([
      { path: 'ops', code: 'out_of_range' },
    ]);
    const many = Array.from({ length: 201 }, (_, i) => fieldOp(newId(), `f${i}`));
    expect(await issuesOf(() => createChangeSet(staff, { name: 'x', ops: many }))).toEqual([
      { path: 'ops', code: 'out_of_range' },
    ]);
    for (const name of ['', 'n'.repeat(201)]) {
      expect(await issuesOf(() => createChangeSet(staff, { name, ops: [field] }))).toEqual([
        { path: 'name', code: 'invalid_shape' },
      ]);
    }
    const unknownOp = { op: 'rename', id: 'x' };
    const noId = {
      op: 'add',
      object: {
        kind: 'field',
        key: 'k',
        body: { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 },
      },
    };
    expect(
      await issuesOf(() => createChangeSet(staff, { name: 'x', ops: [field, unknownOp, noId] })),
    ).toEqual([
      { path: 'ops.1', code: 'invalid_shape' },
      { path: 'ops.2', code: 'invalid_shape' },
    ]);
    expect(await countSets()).toBe(before);
  });

  it('stores the parsed ops, reads, lists newest first and pages', async () => {
    const a = await make([fieldOp(newId(), 'one')], 'n'.repeat(200));
    const b = await make([fieldOp(newId(), 'two')]);
    expect(a.name).toHaveLength(200);
    const got = await getChangeSet(b.id);
    expect(got).toMatchObject({ id: b.id, createdBy: staff.staffId, runs: [] });
    expect(got?.ops).toEqual(b.ops);
    expect(await getChangeSet(newId())).toBeNull();
    const first = await listChangeSets({ limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).not.toBeNull();
    const ids: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await listChangeSets({ cursor, limit: 100 });
      ids.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor;
    } while (cursor && !ids.includes(a.id));
    expect(ids.indexOf(b.id)).toBeLessThan(ids.indexOf(a.id));
    await expect(listChangeSets({ cursor: 'nope' })).rejects.toBeInstanceOf(ValidationError);
    await expect(listChangeSets({ limit: 0 })).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('previewChangeSet', () => {
  it('reports issues, counts, open drafts and missing versions and writes nothing', async () => {
    const changeSet = await make([fieldOp(newId(), 'code')]);
    const before = await snapshot();
    const items = await previewChangeSet(changeSet.id, [t.good, t.bare, t.drafted, t.empty]);
    expect(items.map((i) => i.templateId)).toEqual([t.good, t.bare, t.drafted, t.empty]);
    expect(items[0]).toEqual({
      templateId: t.good,
      ok: true,
      draftOpen: false,
      baseVersion: 1,
      issues: [],
      counts: { added: 1, changed: 0, removed: 0 },
    });
    expect(items[1]).toMatchObject({ ok: false, draftOpen: false, baseVersion: 1 });
    expect(items[1]?.issues.length).toBeGreaterThan(0);
    expect(items[1]?.counts).toEqual({ added: 1, changed: 0, removed: 0 });
    expect(items[2]).toMatchObject({ ok: true, draftOpen: true, baseVersion: 1 });
    expect(items[3]).toMatchObject({
      ok: false,
      baseVersion: null,
      issues: [{ path: 'templateId', code: 'no_published_version' }],
    });
    expect(await snapshot()).toEqual(before);
    await expect(previewChangeSet(newId(), [t.good])).rejects.toBeInstanceOf(
      ChangeSetNotFoundError,
    );
    await expect(previewChangeSet(changeSet.id, [])).rejects.toBeInstanceOf(ValidationError);
  });

  it('counts changed and removed objects by id', () => {
    const obj = (id: string, rev: number, body: unknown, removed = false) =>
      (removed
        ? { id, kind: 'field', key: id, rev, base: { templateId: 'x', version: 1 }, removed }
        : { id, kind: 'field', key: id, rev, body }) as never;
    const before = {
      schemaVersion: 1,
      objects: [obj('a', 1, { x: 1 }), obj('b', 1, { y: 1 }), obj('c', 1, {})],
    };
    const after = {
      schemaVersion: 1,
      objects: [
        obj('a', 1, { x: 1 }),
        obj('b', 2, { y: 2 }),
        obj('c', 2, {}, true),
        obj('d', 1, {}),
      ],
    };
    expect(countChanges(before, after)).toEqual({ added: 1, changed: 1, removed: 1 });
  });
});

describe('applyChangeSet', () => {
  it('publishes, skips an open draft, keeps no draft on failure and records runs', async () => {
    const fieldId = newId();
    const changeSet = await make([fieldOp(fieldId, 'code')]);
    const draftBefore = await platform(
      `select version, doc::text from platform.template_versions
        where template_id = $1::uuid and status = 'draft'`,
      [t.drafted],
    );
    const unknown = newId();
    const results = await applyChangeSet(changeSet.id, [t.good, t.drafted, t.bare, unknown], staff);
    expect(results.map((r) => [r.templateId, r.state, r.code, r.version])).toEqual([
      [t.good, 'applied', null, 2],
      [t.drafted, 'skipped', 'draft_open', null],
      [t.bare, 'failed', 'issues', null],
      [unknown, 'failed', 'not_found', null],
    ]);
    expect(results[2]?.issues.length).toBeGreaterThan(0);

    const published = await platform<{ doc: { objects: { id: string }[] } }>(
      `select doc from platform.template_versions
        where template_id = $1::uuid and version = 2 and status = 'published'`,
      [t.good],
    );
    expect(published[0]?.doc.objects.map((o) => o.id)).toContain(fieldId);
    expect(
      await platform(
        `select version, doc::text from platform.template_versions
          where template_id = $1::uuid and status = 'draft'`,
        [t.drafted],
      ),
    ).toEqual(draftBefore);
    expect(
      await platform(
        `select version from platform.template_versions where template_id = $1::uuid
          and status = 'draft'`,
        [t.bare],
      ),
    ).toEqual([]);

    const got = await getChangeSet(changeSet.id);
    const runs = Object.fromEntries((got?.runs ?? []).map((r) => [r.templateId, r]));
    expect(Object.keys(runs).sort()).toEqual([t.good, t.drafted, t.bare].sort());
    expect(runs[t.good]).toMatchObject({ state: 'applied', version: 2, appliedBy: staff.staffId });
    expect(runs[t.drafted]).toMatchObject({ state: 'skipped', code: 'draft_open' });
    expect(runs[t.bare]).toMatchObject({ state: 'failed', code: 'issues' });
    expect(runs[t.bare]?.issues).toEqual(results[2]?.issues);

    const again = await applyChangeSet(changeSet.id, [t.good], staff);
    expect(again).toEqual([
      { templateId: t.good, state: 'skipped', version: null, code: 'already_applied', issues: [] },
    ]);
    expect((await getChangeSet(changeSet.id))?.runs.find((r) => r.templateId === t.good)).toEqual(
      runs[t.good],
    );

    const rollout = await createRollout(
      { templateId: t.good, version: 2, selector: { tenantIds: [newId()] }, observeMinutes: 0 },
      staff,
    );
    expect(rollout).toMatchObject({ templateId: t.good, targetVersion: 2, state: 'planning' });
  });

  it('never records a failure over an apply that committed after it started', async () => {
    // Another apply's `applied` run is written but not committed: this apply does not see it,
    // fails on `bare`, and its failure upsert waits on that row. After the commit, the run must
    // stay `applied`, or a later apply would publish the change again.
    const changeSet = await make([fieldOp(newId(), 'late')]);
    await platform(
      `insert into platform.change_set_runs (change_set_id, template_id, state, code, applied_by)
       values ($1::uuid, $2::uuid, 'skipped', 'draft_open', $3::uuid)`,
      [changeSet.id, t.bare, staff.staffId],
    );
    const result = await withConn('migrator', 'platform', async (other) => {
      await other.query('begin');
      await other.query(
        `update platform.change_set_runs set state = 'applied', version = 7, code = null
          where change_set_id = $1::uuid and template_id = $2::uuid`,
        [changeSet.id, t.bare],
      );
      const xid = String(
        (await other.query<{ x: string }>('select txid_current()::text as x'))[0]?.x,
      );
      const applying = applyChangeSet(changeSet.id, [t.bare], staff);
      let waiting = false;
      for (let i = 0; i < 100 && !waiting; i++) {
        await new Promise((r) => setTimeout(r, 50));
        waiting =
          (
            await platform(
              'select 1 from pg_locks where not granted and transactionid::text = $1',
              [xid],
            )
          ).length > 0;
      }
      await other.query('commit');
      expect(waiting).toBe(true);
      return applying;
    });
    expect(result).toMatchObject([{ templateId: t.bare, state: 'failed', code: 'issues' }]);
    const run = (await getChangeSet(changeSet.id))?.runs[0];
    expect(run).toMatchObject({ templateId: t.bare, state: 'applied', version: 7, code: null });
  });
});
