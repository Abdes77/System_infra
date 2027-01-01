// The gallery layer: all eighteen field types, the role `member`, one page and one navigation
// item per page file, and the files named `admin-*` in the group "Admin area".
import { afterAll, describe, expect, it, vi } from 'vitest';
import { isFeatureKey } from '../../packages/config/src/feature-keys.ts';
import { closeConnections, restoreProcessEnv } from '../../packages/db/src/testing.ts';
import { FIELD_TYPE_KEYS } from '../../packages/records/src/contract.ts';
import {
  ADMIN_GROUP,
  GALLERY_FEATURES,
  galleryOps,
  readPageFiles,
  resolveRefs,
} from './gallery.mjs';
import { valueFor } from './index.mjs';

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

  it('has a page for each block of the inbox and the meetings, with that block alone', () => {
    const bodies = new Map(
      readPageFiles().map((p: { name: string; body: { root: { type: string } } }) => [
        p.name,
        p.body,
      ]),
    );
    for (const type of ['inboxLeads', 'inboxConversation', 'meetings']) {
      expect(bodies.get(type)?.root.type, type).toBe(type);
    }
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

describe('seed gallery e-mail template', () => {
  it('has a page of its own key beside the field x_email, about items', () => {
    const { ops, typeId } = run();
    const added = ops
      .filter((o: { op: string }) => o.op === 'add')
      .map(
        (o: { object: { id: string; key: string; kind: string; body: Record<string, unknown> } }) =>
          o.object,
      );
    const page = added.find((o: { key: string }) => o.key === 'x_page_email');
    expect(page?.kind).toBe('page');
    expect(page?.body.root).toMatchObject({ type: 'email.document', settings: { typeId } });
    expect(added.filter((o: { key: string }) => o.key === 'x_email').map((o) => o.kind)).toEqual([
      'field',
    ]);
    expect(new Set(added.map((o: { id: string }) => o.id)).size).toBe(added.length);
  });
});

describe('seed gallery features', () => {
  it('switches on exactly these features, each one a key of the registry', () => {
    expect([...GALLERY_FEATURES].sort()).toEqual([
      'calendar.view',
      'connectors.core',
      'connectors.http',
      'datasources.core',
      'design.packs',
      'email.domains',
      'files.attachments',
      'imports.scheduled',
      'money.currencies',
      'money.entities',
      'money.packs',
      'notifications.inbox',
      'print.emails',
      'print.templates',
      'records.comments',
      'records.csv',
      'records.history',
      'reports.export',
      'reports.pages',
      'settings.module',
    ]);
    expect(GALLERY_FEATURES.filter((key) => !isFeatureKey(key))).toEqual([]);
  });
});

describe('seed gallery references', () => {
  it('replaces $id:<key> in page files by the id of the object with that key', () => {
    const { ops, typeId } = run();
    const added = ops
      .filter((o: { op: string }) => o.op === 'add')
      .map((o: { object: { id: string; key: string; body: Record<string, unknown> } }) => o.object);
    const list = added.find((o: { key: string }) => o.key === 'x_list');
    if (!list) throw new Error('no page x_list');
    const root = list.body.root as {
      settings: { typeId: string };
      on: { rowClick: { pageId: string } };
    };
    expect(root.settings.typeId).toBe(typeId);
    expect(root.on.rowClick.pageId).toBe(list.id);
    expect(JSON.stringify(list.body)).not.toContain('$id:');
  });

  it('refuses a key that names no object', () => {
    const page = { name: 'broken', key: 'x_broken', body: { title: { en: 'B' }, x: '$id:x_nope' } };
    expect(() =>
      galleryOps({ existing: [], template: new Map([['admin', admin]]), pages: [page] }),
    ).toThrow(/x_nope/);
    expect(resolveRefs({ a: ['$id:k', 'plain', 1] }, () => 'ID')).toEqual({
      a: ['ID', 'plain', 1],
    });
  });
});

describe('seed values', () => {
  it('makes a value for each field type', () => {
    const ctx = { created: new Map(), ownerId: 'u', labelFieldId: 'f' };
    const type = { key: 'x_item' };
    for (const t of FIELD_TYPE_KEYS) {
      const field = { id: 'f2', key: 'k', type: t, options: [{ id: 'one' }] };
      const v = valueFor(field, type, 0, ctx);
      if (
        t === 'reference' ||
        t === 'multiReference' ||
        t === 'attachment' ||
        t === 'orgUnit' ||
        t === 'legalEntity'
      ) {
        expect(v).toBeNull();
      } else expect(v).not.toBeNull();
    }
  });
});

describe('seed gallery documents', () => {
  it('has the features its pages need, each a real key', () => {
    expect(GALLERY_FEATURES.filter((key: string) => !isFeatureKey(key))).toEqual([]);
    const features = readPageFiles()
      .map((p: { body: { feature?: string } }) => p.body.feature)
      .filter((key: string | undefined) => key !== undefined);
    expect(features).toContain('print.templates');
    for (const key of features) expect(GALLERY_FEATURES).toContain(key);
    // No page names these, but `navigation.spec.ts`, `design-pickers.spec.ts` and the calendar need them.
    for (const key of ['calendar.view', 'settings.module', 'design.packs']) {
      expect(GALLERY_FEATURES).toContain(key);
    }
  });

  it('has a print template of items that opens without a record too', () => {
    const { ops, typeId } = run();
    const page = ops
      .filter((o: { op: string }) => o.op === 'add')
      .map((o: { object: { key: string; body: Record<string, unknown> } }) => o.object)
      .find((o: { key: string }) => o.key === 'x_document');
    expect(page.body.params).toEqual([{ name: 'id', type: 'id' }]);
    expect(page.body.root.type).toBe('print.document');
    expect(page.body.root.settings.typeId).toBe(typeId);
    expect(Object.keys(page.body.root.slots)).toEqual(['header', 'body', 'footer']);
  });
});
