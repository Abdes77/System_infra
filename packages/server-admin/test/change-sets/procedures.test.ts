// T11ES04 (autobuild/steps/T11E-contract.md sections 6 and 7, design part 11 4.5, Q11.62): the five
// `changeSets.*` procedures through the staff API. `create` refuses an op `draftOpSchema` refuses
// with 400 and stores nothing, and a name out of range with 422; `list` pages newest first and
// refuses a cursor it did not write; `get` gives the change set with its runs; `preview` reports
// counts and issues and writes nothing; `apply` publishes a new version, then answers
// `already_applied`; malformed ids and template lists answer `VALIDATION` before any lookup, an
// unknown change set `NOT_FOUND`. Two templates of this file's own, made once; everything written
// is deleted.
import type { DraftOp } from '@erp/config';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { StaffAuditEntry } from '../../src/audit.ts';
import {
  createTemplate,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/template-store.ts';
import { adminTestApp } from '../../src/testing.ts';

const SUFFIX = newId().replaceAll('-', '').slice(-10);
const maker = { userId: null, staffId: newId(), requestId: 't11e-change-set-procedures-test' };

const add = (id: string, kind: string, key: string, body: unknown) =>
  ({ op: 'add', object: { id, kind, key, body } }) as DraftOp;
const platform = <R extends Record<string, unknown>>(text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query<R>(text, params));

const TYPE = newId();
const fieldOp = (key: string) =>
  add(newId(), 'field', key, { typeId: TYPE, name: { en: 'Code' }, type: 'text', order: 10 });
/** `good`: v1 with the record type. `bare`: v1 without it, so a field on it is an issue. */
const t = { good: '', bare: '' };

const written: StaffAuditEntry[] = [];
/** The audit rows: the app writes a row again after a success with the same id, which keeps one. */
const rows = (entries: StaffAuditEntry[]) =>
  [...new Map(entries.map((e) => [e.id, e])).values()].map((e) => [e.procedure, e.target]);
const app = adminTestApp({
  session: { staffId: maker.staffId, roleKey: 'owner', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});
type Answer = { status: number; data: Record<string, unknown> };
const call = async (path: string, input: unknown): Promise<Answer> =>
  (await app.call(path, input)) as Answer;
const ok = async (path: string, input: unknown) => {
  const res = await call(path, input);
  expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};
const invalid = (path: string, code: string) => ({
  status: 422,
  data: { code: 'VALIDATION', data: { issues: [{ path, code }] } },
});

const mine = async () =>
  (
    await platform<{ id: string }>(
      'select id::text as id from platform.change_sets where created_by = $1::uuid',
      [maker.staffId],
    )
  ).map((r) => r.id);

beforeAll(async () => {
  await withConn('admin', 'platform', async (conn: SqlRunner) => {
    for (const name of ['good', 'bare'] as const) {
      t[name] = (await createTemplate(conn, maker, { key: `t11e_csp_${name}_${SUFFIX}`, name })).id;
      await saveTemplateDraft(conn, maker, t[name], [
        name === 'good'
          ? add(TYPE, 'record_type', 'thing', {
              name: { en: 'Thing' },
              pluralName: { en: 'Things' },
              storage: 'json',
            })
          : add(newId(), 'record_type', 'other', {
              name: { en: 'Other' },
              pluralName: { en: 'Others' },
              storage: 'json',
            }),
      ]);
      await publishTemplateVersion(conn, maker, t[name]);
    }
  });
}, 20_000);

afterAll(async () => {
  const ids = await mine();
  await platform('delete from platform.change_set_runs where change_set_id = any($1::uuid[])', [
    ids,
  ]);
  await platform('delete from platform.change_sets where id = any($1::uuid[])', [ids]);
});

describe('changeSets procedures', () => {
  it('create: a bad op is 400 and stores nothing; a name out of range is 422; a good one is stored', async () => {
    const good = fieldOp('code');
    const bad = await call('changeSets.create', {
      name: `Bad ${SUFFIX}`,
      ops: [good, { op: 'add', object: { id: newId(), kind: 'nope', key: 'k', body: {} } }],
    });
    expect(bad.status).toBe(400);
    expect((await call('changeSets.create', { name: 'n', ops: [] })).status).toBe(400);
    expect(await call('changeSets.create', { name: '', ops: [good] })).toMatchObject(
      invalid('name', 'invalid_shape'),
    );
    expect(await call('changeSets.create', { name: 'n'.repeat(201), ops: [good] })).toMatchObject(
      invalid('name', 'invalid_shape'),
    );
    expect(await mine()).toEqual([]);
    expect(written).toEqual([]);

    const made = await ok('changeSets.create', { name: `Code ${SUFFIX}`, ops: [good] });
    expect(made).toMatchObject({
      name: `Code ${SUFFIX}`,
      ops: [good],
      createdBy: maker.staffId,
      createdAt: expect.any(String),
    });
    expect(await mine()).toEqual([made.id]);
    expect(rows(written)).toEqual([['changeSets.create', `changeSet:${made.id}`]]);
  });

  it('list pages newest first and refuses a cursor it did not write', async () => {
    for (const n of [1, 2])
      await ok('changeSets.create', { name: `More ${n}`, ops: [fieldOp(`m${n}`)] });
    const ids = await mine();
    expect(ids).toHaveLength(3);
    const seen: { id: string; createdAt: string }[] = [];
    let cursor: string | null | undefined;
    for (let n = 0; n < 50; n++) {
      const page = await ok('changeSets.list', { limit: 2, ...(cursor ? { cursor } : {}) });
      const items = page.items as { id: string; createdAt: string }[];
      expect(items.length).toBeLessThanOrEqual(2);
      seen.push(...items);
      cursor = page.nextCursor as string | null;
      if (!cursor || ids.every((id) => seen.some((s) => s.id === id))) break;
    }
    for (const id of ids)
      expect(
        seen.some((s) => s.id === id),
        id,
      ).toBe(true);
    const times = seen.map((s) => s.createdAt);
    expect(times).toEqual([...times].sort().reverse());
    expect(new Set(seen.map((s) => s.id)).size).toBe(seen.length);
    for (const bad of ['%%%', Buffer.from('{"c":"x","i":"y"}').toString('base64url')]) {
      expect(await call('changeSets.list', { cursor: bad })).toMatchObject(
        invalid('cursor', 'invalid_cursor'),
      );
    }
  });

  it('get, preview and apply; malformed ids and lists are 422, an unknown change set 404', async () => {
    const made = await ok('changeSets.create', { name: `Apply ${SUFFIX}`, ops: [fieldOp('note')] });
    const changeSetId = String(made.id);
    expect(await ok('changeSets.get', { changeSetId })).toMatchObject({
      id: changeSetId,
      runs: [],
    });

    const preview = await ok('changeSets.preview', { changeSetId, templateIds: [t.good, t.bare] });
    expect(preview.results).toEqual([
      {
        templateId: t.good,
        ok: true,
        draftOpen: false,
        baseVersion: 1,
        issues: [],
        counts: { added: 1, changed: 0, removed: 0 },
      },
      expect.objectContaining({ templateId: t.bare, ok: false, draftOpen: false, baseVersion: 1 }),
    ]);
    expect(((preview.results as { issues: unknown[] }[])[1]?.issues ?? []).length).toBeGreaterThan(
      0,
    );
    // The preview wrote nothing: no run, no new version.
    expect((await ok('changeSets.get', { changeSetId })).runs).toEqual([]);

    const before = written.length;
    const applied = await ok('changeSets.apply', { changeSetId, templateIds: [t.good] });
    expect(applied).toEqual({ results: [{ templateId: t.good, state: 'applied', version: 2 }] });
    expect(rows(written.slice(before))).toEqual([['changeSets.apply', `changeSet:${changeSetId}`]]);
    const again = await ok('changeSets.apply', { changeSetId, templateIds: [t.good] });
    expect(again).toEqual({
      results: [{ templateId: t.good, state: 'skipped', code: 'already_applied' }],
    });
    const got = await ok('changeSets.get', { changeSetId });
    expect(got.runs).toEqual([
      {
        templateId: t.good,
        state: 'applied',
        version: 2,
        code: null,
        issues: [],
        appliedBy: maker.staffId,
        appliedAt: expect.any(String),
      },
    ]);

    for (const path of ['changeSets.get', 'changeSets.preview', 'changeSets.apply']) {
      const extra = path === 'changeSets.get' ? {} : { templateIds: [t.good] };
      expect(await call(path, { changeSetId: 'nope', ...extra }), path).toMatchObject(
        invalid('changeSetId', 'invalid_id'),
      );
      expect(await call(path, { changeSetId: newId(), ...extra }), path).toMatchObject({
        status: 404,
        data: { code: 'NOT_FOUND' },
      });
    }
    for (const path of ['changeSets.preview', 'changeSets.apply']) {
      expect(await call(path, { changeSetId, templateIds: [] }), path).toMatchObject(
        invalid('templateIds', 'out_of_range'),
      );
      expect(await call(path, { changeSetId, templateIds: ['x'] }), path).toMatchObject(
        invalid('templateIds.0', 'invalid_id'),
      );
      expect((await call(path, { changeSetId, templateIds: Array(51).fill(t.good) })).status).toBe(
        400,
      );
    }
  });
});
