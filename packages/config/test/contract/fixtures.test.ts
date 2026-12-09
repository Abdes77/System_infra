// Frozen contract test: docs/contracts/configuration.md §11.5 (R39, K7). Every fixture of every
// format folder opens: its document reads through `parseConfigDoc` (after `migrateConfigDoc`) and
// its stack is sound, a template on its own and a tenant document on the templates it names.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  migrateConfigDoc,
  OBJECT_KINDS,
  parseConfigDoc,
  stackIssues,
} from '../../src/index.ts';
import { FIXTURES, fixture, type TemplateFixture, type TenantFixture } from './helpers.ts';

const folders = readdirSync(FIXTURES).filter((f) => /^v\d+$/.test(f));
const files = folders.flatMap((folder) =>
  readdirSync(new URL(`${folder}/`, FIXTURES))
    .filter((f) => f.endsWith('.json'))
    .map((file) => ({ folder, file, name: file.replace(/\.json$/, '') })),
);
const load = (folder: string, name: string) =>
  fixture<Partial<TemplateFixture & TenantFixture>>(name, folder);

describe('fixtures (§11.5)', () => {
  it('there is a folder for every format version, v1 holds at least eight documents and v2 six', () => {
    expect(folders.sort()).toEqual(
      Array.from({ length: CONFIG_SCHEMA_VERSION }, (_, i) => `v${i + 1}`),
    );
    expect(files.filter((f) => f.folder === 'v1').length).toBeGreaterThanOrEqual(8);
    expect(files.filter((f) => f.folder === 'v2').length).toBeGreaterThanOrEqual(6);
  });

  it.each(files)('$folder/$file opens (§11.5, R39)', ({ folder, name }) => {
    const f = load(folder, name);
    const template = f.templateId !== undefined;
    expect(Object.keys(f).sort()).toEqual(
      template ? ['about', 'doc', 'templateId', 'version'] : ['about', 'doc', 'on'],
    );
    expect(f.doc?.schemaVersion).toBe(Number(folder.slice(1)));
    const copy = structuredClone(f.doc);
    const migrated = migrateConfigDoc(f.doc);
    if (folder === `v${CONFIG_SCHEMA_VERSION}`) expect(migrated).toEqual(copy);
    // An older format is read unchanged: the migrations change only `schemaVersion` (§11.2).
    else expect(migrated).toEqual({ ...copy, schemaVersion: CONFIG_SCHEMA_VERSION });
    expect(migrated.schemaVersion).toBe(CONFIG_SCHEMA_VERSION);
    parseConfigDoc(f.doc);
    expect(f.doc, 'a read never rewrites the stored document (§11.1)').toEqual(copy);
    const layers = (template ? [name] : (f.on ?? [])).map((on) => {
      const layer = load(folder, on.replace(/\.json$/, ''));
      expect(layer.templateId, `${on} is a template fixture of ${folder}`).toBeDefined();
      return {
        templateId: layer.templateId as string,
        version: layer.version as number,
        doc: layer.doc,
      };
    });
    const doc: ConfigDoc = template ? { schemaVersion: 1, objects: [] } : (f.doc as ConfigDoc);
    expect(stackIssues({ layers, doc })).toEqual([]);
  });

  it('the v1 templates hold every kind, with tabs, a drawer, display conditions and nested navigation (K7)', () => {
    const objects = files
      .filter((f) => f.folder === 'v1')
      .flatMap((f) => load('v1', f.name).doc?.objects ?? []);
    expect(new Set(objects.map((o) => o.kind))).toEqual(
      new Set(['record_type', 'field', 'nav_item', 'page', 'role']),
    );
    const text = JSON.stringify(objects);
    for (const part of [
      '"openDrawer"',
      '"setVariable"',
      '"visibleWhen"',
      '"removed":true',
      '"slots"',
    ]) {
      expect(text).toContain(part);
    }
    const nested = load('v1', 'nested-nav-template').doc?.objects ?? [];
    expect(nested.filter((o) => o.kind === 'nav_item' && 'parentId' in o.body).length).toBe(4);
  });

  it("the v2 templates hold every kind, node roles at the root's children and in a slot, openModal and homePageId (§11.5)", () => {
    const templates = files.filter((f) => f.folder === 'v2' && load('v2', f.name).templateId);
    expect(templates.length).toBeGreaterThanOrEqual(2);
    for (const { name } of templates) {
      const objects = load('v2', name).doc?.objects ?? [];
      expect(new Set(objects.map((o) => o.kind)), name).toEqual(new Set(OBJECT_KINDS));
      const pages = objects.flatMap((o) => (o.kind === 'page' ? [o.body.root] : []));
      const childWithRoles = pages.some((root) =>
        (root.children ?? []).some((n) => (n.roles ?? []).length > 0),
      );
      const slotWithRoles = pages.some((root) =>
        Object.values(root.slots ?? {}).some((list) =>
          list.some((n) => (n.roles ?? []).length > 0),
        ),
      );
      expect(childWithRoles && slotWithRoles, `${name}: node roles`).toBe(true);
      const actions = pages.flatMap((root) =>
        [root, ...(root.children ?? []), ...Object.values(root.slots ?? {}).flat()].flatMap((n) =>
          Object.values(n.on ?? {}),
        ),
      );
      expect(
        actions.some((a) => a.do === 'openModal'),
        `${name}: openModal`,
      ).toBe(true);
      const roles = objects.flatMap((o) => (o.kind === 'role' ? [o.body] : []));
      expect(
        roles.some((r) => r.homePageId !== undefined && r.order !== undefined),
        name,
      ).toBe(true);
    }
  });
});
