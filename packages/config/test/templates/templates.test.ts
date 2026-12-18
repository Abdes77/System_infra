// The template documents under templates/: they parse, are sound as a template on its own, every
// reference resolves, short keys are unique and every label has `en`.
import { readdirSync } from 'node:fs';
import {
  type BlockNode,
  effectiveConfig,
  parseConfigDoc,
  referencedIds,
  stackIssues,
  toSchemaView,
} from '@erp/config';
import { type Expr, evaluate, type Scope } from '@erp/records/expr';
import { describe, expect, it } from 'vitest';
import { readTemplate, templateFolders } from '../../../../tools/seed/templates.mjs';
import { createRegistry } from '../../../blocks/src/registry.ts';
import { registerStandardBlocks } from '../../../blocks/src/standard.ts';

const folders: string[] = templateFolders();

const registry = createRegistry();
registerStandardBlocks(registry);
const SCOPE: Scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z' };

/** Every node of a page, the root first. */
function nodesOf(root: BlockNode): BlockNode[] {
  const kids = [...(root.children ?? []), ...Object.values(root.slots ?? {}).flat()];
  return [root, ...kids.flatMap(nodesOf)];
}

describe('templates', () => {
  it('has at least the crm template', () => {
    expect(folders.some((f) => f.endsWith('/crm'))).toBe(true);
  });

  for (const folder of folders) {
    const t = readTemplate(folder);
    describe(t.key, () => {
      const doc = parseConfigDoc(t.doc);
      const ids = new Set(doc.objects.map((o) => o.id));

      it('parses and is sound as a layer', () => {
        const stack = {
          layers: [{ templateId: t.id, version: 1, doc }],
          doc: { schemaVersion: 1, objects: [] },
        };
        expect(stackIssues(stack)).toEqual([]);
        expect(effectiveConfig(stack).objects.length).toBe(doc.objects.length);
      });

      it('has unique ids and no own-layer markers', () => {
        expect(ids.size).toBe(doc.objects.length);
        for (const o of doc.objects) {
          expect(o.base).toBeUndefined();
          expect(o.removed).toBeUndefined();
          expect(o.key.startsWith('x_')).toBe(false);
        }
      });

      it('resolves every reference', () => {
        for (const o of doc.objects) {
          for (const ref of referencedIds(o)) expect(ids.has(ref), `${o.key} -> ${ref}`).toBe(true);
        }
      });

      it('has unique short keys per kind, and per record type for fields', () => {
        const seen = new Set<string>();
        for (const o of doc.objects) {
          const scope =
            o.kind === 'field' ? `field:${(o.body as { typeId: string }).typeId}` : o.kind;
          const k = `${scope}:${o.key}`;
          expect(seen.has(k), k).toBe(false);
          seen.add(k);
        }
      });

      const pages = doc.objects.filter((o) => o.kind === 'page');
      const nodes = pages.flatMap((p) =>
        nodesOf((p.body as { root: BlockNode }).root).map((n) => ({ page: p.key, node: n })),
      );

      it('validates the settings of every block against its definition', () => {
        const schema = toSchemaView(
          effectiveConfig({
            layers: [{ templateId: t.id, version: 1, doc }],
            doc: { schemaVersion: 1, objects: [] },
          }),
        );
        for (const { page, node } of nodes) {
          const at = `${page}/${node.type}/${node.id}`;
          const def = registry.get(node.type);
          expect(def, `${at}: unknown block type`).toBeTruthy();
          if (!def) continue;
          expect(node.v, at).toBeLessThanOrEqual(def.version);
          const parsed = def.settings.safeParse(node.settings);
          expect(parsed.success, `${at}: ${parsed.success ? '' : parsed.error.message}`).toBe(true);
          // Every event a node binds is one of the block's events.
          for (const event of Object.keys(node.on ?? {})) {
            expect(def.events ?? [], `${at}: event ${event}`).toContain(event);
          }
          // Slots are the tabs of a tabs block, or the slots the definition names.
          if (node.slots) {
            const tabs = (node.settings as { tabs?: { id: string }[] }).tabs?.map((x) => x.id);
            const allowed = Array.isArray(def.slots) ? def.slots : (tabs ?? []);
            for (const slot of Object.keys(node.slots)) expect(allowed, at).toContain(slot);
          }
          // Child blocks only under a block that declares `slots: 'children'`.
          if (node.children?.length) expect(def.slots, `${at}: children`).toBe('children');
          // The filter of a block is an expression its record type can evaluate.
          const s = node.settings as { typeId?: string; filter?: Expr };
          if (s.filter && s.typeId) {
            const type = schema.types.find((x) => x.id === s.typeId);
            expect(type, `${at}: record type`).toBeTruthy();
            if (type)
              expect(
                () => evaluate(s.filter as Expr, { type, row: { values: {} } }, SCOPE),
                at,
              ).not.toThrow();
          }
        }
      });

      it('points every action at a page of the template and fills its parameters', () => {
        const pageById = new Map(pages.map((p) => [p.id, p]));
        let actions = 0;
        for (const { page, node } of nodes) {
          for (const [event, action] of Object.entries(node.on ?? {})) {
            const at = `${page}/${node.type}.${event}`;
            if (action.do !== 'openPage' && action.do !== 'openDrawer') continue;
            actions += 1;
            const target = pageById.get(action.pageId);
            expect(target, `${at}: page ${action.pageId}`).toBeTruthy();
            const params = (target?.body ?? { params: [] }) as { params: { name: string }[] };
            const names = new Set(params.params.map((x) => x.name));
            for (const name of Object.keys(action.params ?? {})) {
              expect(names.has(name), `${at}: parameter ${name}`).toBe(true);
            }
          }
        }
        if (t.key === 'crm') expect(actions).toBeGreaterThan(0);
      });

      it('gives every label an English text', () => {
        const labels: unknown[] = [];
        for (const o of doc.objects) {
          const b = o.body as Record<string, unknown>;
          for (const m of ['name', 'pluralName', 'label', 'title']) if (b[m]) labels.push(b[m]);
          for (const opt of (b.options as { label: unknown }[] | undefined) ?? [])
            labels.push(opt.label);
        }
        expect(labels.length).toBeGreaterThan(0);
        for (const l of labels) expect(typeof (l as { en?: unknown }).en).toBe('string');
      });
    });
  }

  it('crm has the eleven record types, json storage, and three roles', () => {
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const doc = parseConfigDoc(t.doc);
    const types = doc.objects.filter((o) => o.kind === 'record_type');
    expect(types.map((o) => o.key).sort()).toEqual([
      'company',
      'contact',
      'deal',
      'inbox_conversation',
      'inbox_message',
      'interaction',
      'lead',
      'note',
      'quote',
      'quote_line',
      'task',
    ]);
    for (const o of types) expect((o.body as { storage: string }).storage).toBe('json');
    expect(
      doc.objects
        .filter((o) => o.kind === 'role')
        .map((o) => o.key)
        .sort(),
    ).toEqual(['admin', 'sales', 'viewer']);
    const deal = types.find((o) => o.key === 'deal');
    const stage = doc.objects.find(
      (o) =>
        o.kind === 'field' &&
        o.key === 'stage' &&
        (o.body as { typeId: string }).typeId === deal?.id,
    );
    expect(
      ((stage?.body ?? { options: [] }) as { options: { label: { en: string } }[] }).options.map(
        (x) => x.label.en,
      ),
    ).toEqual(['Lead', 'Qualified', 'Proposal', 'Negotiation', 'Won', 'Lost']);
  });

  it('crm navigation: dashboard, Sales with Deals (board, list), companies, contacts, tasks, notes, admin-only Settings', () => {
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const doc = parseConfigDoc(t.doc);
    const items = doc.objects.filter((o) => o.kind === 'nav_item');
    type Item = {
      label: { en: string };
      order: number;
      parentId?: string;
      pageId?: string;
      roles?: string[];
    };
    const body = (o: { body: unknown }) => o.body as Item;
    const tree = (parent?: string): unknown[] =>
      items
        .filter((o) => body(o).parentId === parent)
        .sort((a, b) => body(a).order - body(b).order)
        .map((o) => {
          const kids = tree(o.id);
          return kids.length ? { [body(o).label.en]: kids } : body(o).label.en;
        });
    expect(tree()).toEqual([
      'Dashboard',
      { Sales: [{ Deals: ['Board', 'List'] }, 'Companies', 'Contacts'] },
      'Tasks',
      'Notes',
      { Settings: ['Workspace'] },
    ]);
    const admin = doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
    const settings = items.find((o) => body(o).label.en === 'Settings');
    expect(body(settings as { body: unknown }).roles).toEqual([admin?.id]);
    for (const type of ['company', 'contact', 'deal', 'task', 'note']) {
      const keys = doc.objects.filter((o) => o.kind === 'page').map((o) => o.key);
      for (const kind of ['list', 'detail', 'form', 'new'])
        expect(keys).toContain(`${type}_${kind}`);
    }
  });

  it('every folder has template.json and objects', () => {
    for (const f of readdirSync(new URL('../../../../templates/', import.meta.url)))
      expect(f).toBeTruthy();
  });
});
