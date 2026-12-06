// The gallery layer: all fourteen field types, the role `member`, one page and one navigation
// item per page file, and the files named `admin-*` in the group "Admin area".
import { describe, expect, it } from 'vitest';
import { FIELD_TYPE_KEYS } from '../../packages/records/src/contract.ts';
import { ADMIN_GROUP, galleryOps, readPageFiles } from './gallery.mjs';
import { valueFor } from './index.mjs';

const admin = {
  id: 'a',
  key: 'admin',
  kind: 'role',
  body: { name: { en: 'Admin' }, grants: {}, rules: {} },
};
const run = (existing: unknown[] = []) =>
  galleryOps({ existing, template: new Map([['admin', admin]]), pages: readPageFiles() });

describe('seed gallery', () => {
  it('has a field of every type and one page and one navigation item per file', () => {
    const { ops } = run();
    const added = ops
      .filter((o: { op: string }) => o.op === 'add')
      .map((o: { object: Record<string, unknown> }) => o.object);
    const fields = added.filter((o: { kind: string }) => o.kind === 'field');
    expect(fields.map((f: { body: { type: string } }) => f.body.type).sort()).toEqual(
      [...FIELD_TYPE_KEYS].sort(),
    );
    const pages = readPageFiles();
    expect(added.filter((o: { kind: string }) => o.kind === 'page')).toHaveLength(pages.length);
    const nav = added.filter((o: { kind: string }) => o.kind === 'nav_item');
    const group = nav.find((n: { key: string }) => n.key === ADMIN_GROUP.key);
    expect(group.body.roles).toEqual(['a']);
    const notes = nav.find((n: { key: string }) => n.key === 'x_nav_admin_notes');
    expect(notes.body.parentId).toBe(group.id);
    const home = nav.find((n: { key: string }) => n.key === 'x_nav_home');
    expect(home.body.parentId).toBeUndefined();
    expect(added.find((o: { key: string }) => o.key === 'x_member')).toBeDefined();
  });

  it('wants nothing more once its objects exist', () => {
    const first = run();
    const existing = first.ops
      .filter((o: { op: string }) => o.op === 'add')
      .map((o: { object: unknown }) => ({ rev: 1, ...(o.object as object) }));
    const override = first.ops.find((o: { op: string }) => o.op === 'update') as {
      id: string;
      body: unknown;
    };
    existing.push({ id: override.id, kind: 'role', key: 'admin', rev: 1, body: override.body });
    expect(run(existing).ops).toEqual([]);
  });
});

describe('seed values', () => {
  it('makes a value for each field type', () => {
    const ctx = { created: new Map(), ownerId: 'u', labelFieldId: 'f' };
    const type = { key: 'x_item' };
    for (const t of FIELD_TYPE_KEYS) {
      const field = { id: 'f2', key: 'k', type: t, options: [{ id: 'one' }] };
      const v = valueFor(field, type, 0, ctx);
      if (t === 'reference') expect(v).toBeNull();
      else expect(v).not.toBeNull();
    }
  });
});
