// Frozen contract test: docs/contracts/configuration.md §9 (R16). The staff template store on one
// erp_admin connection: create, draft and publish; a published version never changes; publishing
// changes no tenant; every write leaves one platform.staff_audit row and a refused write none.
import type { DraftOp } from '@erp/config';
import { getPublished, listVersions } from '@erp/config/server';
import type { SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  conflict,
  ISO_UTC,
  invalid,
  purgeTenants,
  refuses,
  STAFF,
  staffActor,
  tenantWith,
  traceOf,
} from '../../../config/test/contract/helpers.ts';
import {
  createTemplate,
  getTemplateDraft,
  listTemplateVersions,
  publishTemplateVersion,
  saveTemplateDraft,
} from '../../src/config/index.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const key = () => `t_${newId().replaceAll('-', '').slice(-12)}`;
const empty = { schemaVersion: 2, objects: [] };
const typeBody = (name = 'Thing', table?: string) => ({
  name: { en: name },
  pluralName: { en: 'Things' },
  ...(table ? { storage: 'table', table } : { storage: 'json' }),
});
const addType = (id: string, k = 'thing') =>
  ({ op: 'add', object: { id, kind: 'record_type', key: k, body: typeBody() } }) as DraftOp;
const update = (id: string, body: unknown) => ({ op: 'update', id, body }) as DraftOp;

/** The store on one erp_admin connection, staff writing; `audit` and `rows` read staff_audit. */
function storeOn(conn: SqlRunner) {
  return {
    create: (input: { id?: string; key: string; name: string }) =>
      createTemplate(conn, staffActor, input),
    draft: (templateId: string) => getTemplateDraft(conn, templateId),
    save: (templateId: string, ...ops: DraftOp[]) =>
      saveTemplateDraft(conn, staffActor, templateId, ops),
    publish: (templateId: string) => publishTemplateVersion(conn, staffActor, templateId),
    versions: (templateId: string) => listTemplateVersions(conn, templateId),
    audit: async (templateId: string) =>
      (
        await conn.query(
          `select action, staff_id::text as staff, detail::text from platform.staff_audit
            where target = $1 order by at, id`,
          [`template:${templateId}`],
        )
      ).map((r) => ({ action: r.action, staff: r.staff, detail: JSON.parse(String(r.detail)) })),
    rows: async () =>
      (
        await conn.query(
          `select count(*)::int as n from platform.staff_audit where staff_id = $1`,
          [STAFF],
        )
      )[0]?.n,
    /** A new template with version 1 published: one record type. */
    async published() {
      const t = await createTemplate(conn, staffActor, { key: key(), name: 'Sales' });
      const typeId = newId();
      await saveTemplateDraft(conn, staffActor, t.id, [addType(typeId)]);
      await publishTemplateVersion(conn, staffActor, t.id);
      return { ...t, typeId };
    },
  };
}
const withStore = (fn: (s: ReturnType<typeof storeOn>, conn: SqlRunner) => Promise<void>) => () =>
  withConn('admin', 'platform', (conn) => fn(storeOn(conn), conn));

describe('the template store (§9)', () => {
  afterAll(() => purgeTenants());

  it(
    'createTemplate writes the row and no version, one audit row; bad input writes nothing (§9.4, §9.3)',
    withStore(async (s) => {
      const k = key();
      const t = await s.create({ key: k, name: 'Sales' });
      expect(t).toEqual({ id: expect.stringMatching(UUID), key: k, name: 'Sales' });
      const given = newId();
      expect(await s.create({ id: given, key: key(), name: 'B' })).toMatchObject({ id: given });
      expect(await s.versions(t.id)).toEqual([]);
      const created = {
        action: 'template.create',
        staff: STAFF,
        detail: { key: k, name: 'Sales' },
      };
      expect(await s.audit(t.id)).toEqual([created]);
      const before = await s.rows();
      await refuses(() => s.create({ key: 'Sales', name: 'S' }), invalid(['key', 'invalid_key']));
      await refuses(() => s.create({ key: k, name: 'S' }), invalid(['key', 'duplicate_key']));
      await refuses(() => s.create({ key: key(), name: '' }), invalid(['name', 'invalid_shape']));
      await refuses(
        () => s.create({ key: '1x', name: 'x'.repeat(201) }),
        invalid(['key', 'invalid_key'], ['name', 'invalid_shape']),
      );
      expect(await s.rows()).toBe(before);
    }),
  );

  it(
    'each function refuses an unknown template (§9.4)',
    withStore(async (s) => {
      const unknown = newId();
      const notFound = invalid(['templateId', 'not_found']);
      await refuses(() => s.draft(unknown), notFound);
      await refuses(() => s.save(unknown, addType(newId())), notFound);
      await refuses(() => s.publish(unknown), notFound);
      await refuses(() => s.versions(unknown), notFound);
    }),
  );

  it(
    'a draft starts from the newest published version; save and publish, one audit row each (§9.1, §9.4, §6.6, R16)',
    withStore(async (s) => {
      const t = await s.create({ key: key(), name: 'Sales' });
      const fresh = { templateId: t.id, version: 1, baseVersion: null, open: false, doc: empty };
      expect(await s.draft(t.id)).toEqual({ ...fresh, issues: [] });
      const typeId = newId();
      const d1 = await s.save(t.id, addType(typeId));
      const object = { id: typeId, kind: 'record_type', key: 'thing', rev: 1, body: typeBody() };
      expect(d1).toEqual({
        ...fresh,
        open: true,
        doc: { ...empty, objects: [object] },
        issues: [],
      });
      expect(await s.draft(t.id)).toEqual(d1);
      const before = await s.rows();
      await refuses(
        () => s.save(t.id, addType(newId(), 'x_mine')),
        invalid(['ops.0', 'reserved_key']),
      );
      expect(await s.rows()).toBe(before);
      const v1 = await s.publish(t.id);
      const published = { publishedAt: expect.stringMatching(ISO_UTC), publishedBy: STAFF };
      expect(v1).toEqual({ templateId: t.id, version: 1, status: 'published', ...published });
      await refuses(() => s.publish(t.id), conflict('no_draft'));
      expect(await s.draft(t.id)).toEqual({ ...d1, version: 2, baseVersion: 1, open: false });
      const d2 = await s.save(t.id, update(typeId, typeBody('Item')));
      expect(d2.doc.objects).toEqual([{ ...object, rev: 2, body: typeBody('Item') }]);
      const draftRow = { templateId: t.id, version: 2, status: 'draft' };
      expect(await s.versions(t.id)).toEqual([
        { ...draftRow, publishedAt: null, publishedBy: null },
        v1,
      ]);
      const audit = (action: string, detail: unknown) => ({ action, staff: STAFF, detail });
      expect(await s.audit(t.id)).toEqual([
        audit('template.create', { key: t.key, name: 'Sales' }),
        audit('template.draft.save', { version: 1, ops: [{ op: 'add', id: typeId }] }),
        audit('template.publish', { version: 1 }),
        audit('template.draft.save', { version: 2, ops: [{ op: 'update', id: typeId }] }),
      ]);
    }),
  );

  it(
    'a published version never changes (§9.1, R16)',
    withStore(async (s, conn) => {
      const t = await s.published();
      const where = `where template_id = $1 and version = 1`;
      const stored = async () =>
        (await conn.query(`select doc::text from platform.template_versions ${where}`, [t.id]))[0]
          ?.doc;
      const before = await stored();
      await s.save(t.id, { op: 'remove', id: t.typeId });
      expect(await stored()).toBe(before);
      for (const text of [
        `update platform.template_versions set doc = '{}' ${where}`,
        `delete from platform.template_versions ${where}`,
      ]) {
        const code = await conn.query(text, [t.id]).then(
          () => 'changed',
          (e: { code?: string }) => e.code,
        );
        expect(code, text).toBe('23001');
      }
      expect(await stored()).toBe(before);
    }),
  );

  it(
    'publish is refused while the draft has issues, and writes nothing then (§9.4, §4.5)',
    withStore(async (s) => {
      const t = await s.published();
      const navId = newId();
      const lost = { label: { en: 'Lost' }, order: 1, pageId: newId() };
      const nav = { op: 'add', object: { id: navId, kind: 'nav_item', key: 'lost', body: lost } };
      await s.save(t.id, nav as DraftOp, update(t.typeId, typeBody('Thing', 'rt_sample')));
      const issues: [string, string][] = [
        [`objects.${navId}`, 'missing_ref'],
        [`objects.${t.typeId}`, 'storage_changed'],
      ];
      issues.sort((a, b) => (a[0] < b[0] ? -1 : 1));
      const draft = await s.draft(t.id);
      expect(draft.issues.map(({ path, code }) => [path, code])).toEqual(issues);
      const before = await s.rows();
      await refuses(() => s.publish(t.id), invalid(...issues));
      expect(await s.rows()).toBe(before);
      expect((await s.versions(t.id))[0]).toMatchObject({ version: 2, status: 'draft' });
    }),
  );

  it(
    'publishing a template version changes no tenant (§9.2, R16)',
    withStore(async (s) => {
      const t = await s.published();
      const tenant = await tenantWith(empty, [{ templateId: t.id, version: 1 }]);
      const published = await getPublished(tenant.db);
      const trace = await traceOf(tenant);
      await s.save(t.id, update(t.typeId, typeBody('Item')));
      await s.publish(t.id);
      expect(await getPublished(tenant.db)).toEqual(published);
      expect(await listVersions(tenant.db)).toHaveLength(1);
      expect(await traceOf(tenant)).toEqual(trace);
    }),
  );
});
