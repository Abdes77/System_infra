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
  it('there is a folder for every format version, and v1 holds at least eight documents', () => {
    expect(folders.sort()).toEqual(
      Array.from({ length: CONFIG_SCHEMA_VERSION }, (_, i) => `v${i + 1}`),
    );
    expect(files.filter((f) => f.folder === 'v1').length).toBeGreaterThanOrEqual(8);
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
    expect(new Set(objects.map((o) => o.kind))).toEqual(new Set(OBJECT_KINDS));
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
});
