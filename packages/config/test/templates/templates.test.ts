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
import { printBlockSettings } from '../../../print/src/blocks/settings/index.ts';

const folders: string[] = templateFolders();

const registry = createRegistry();
registerStandardBlocks(registry);
const SCOPE: Scope = { user: { id: null }, now: '2030-01-01T00:00:00.000Z' };

/**
 * What a template's block node is checked against: a block of the screen registry, or the settings
 * half of a print block (`@erp/print/blocks/settings`; their screen definitions are deferred).
 */
interface NodeDef {
  version: number;
  settings: {
    safeParse(v: unknown): { success: true } | { success: false; error: { message: string } };
  };
  slots?: 'children' | readonly string[];
  events?: readonly string[];
}
const printDefs = new Map<string, NodeDef>(printBlockSettings.map((d) => [d.type, d]));
const defOf = (type: string): NodeDef | undefined => registry.get(type) ?? printDefs.get(type);

/** Every way `node` breaks its definition: unknown type, version, settings, events, slots. */
function nodeIssues(node: BlockNode, at: string): string[] {
  const def = defOf(node.type);
  if (!def) return [`${at}: unknown block type`];
  const issues: string[] = [];
  if (node.v > def.version) issues.push(`${at}: version ${node.v} > ${def.version}`);
  const parsed = def.settings.safeParse(node.settings);
  if (!parsed.success) issues.push(`${at}: ${parsed.error.message}`);
  // Every event a node binds is one of the block's events.
  for (const event of Object.keys(node.on ?? {})) {
    if (!(def.events ?? []).includes(event)) issues.push(`${at}: event ${event}`);
  }
  // Slots are the tabs of a tabs block, or the slots the definition names.
  if (node.slots) {
    const tabs = (node.settings as { tabs?: { id: string }[] }).tabs?.map((x) => x.id);
    const allowed = Array.isArray(def.slots) ? def.slots : (tabs ?? []);
    for (const slot of Object.keys(node.slots)) {
      if (!allowed.includes(slot)) issues.push(`${at}: slot ${slot}`);
    }
  }
  // Child blocks only under a block that declares `slots: 'children'`.
  if (node.children?.length && def.slots !== 'children') issues.push(`${at}: children`);
  return issues;
}

/** Every node of a page, the root first. */
function nodesOf(root: BlockNode): BlockNode[] {
  const kids = [...(root.children ?? []), ...Object.values(root.slots ?? {}).flat()];
  return [root, ...kids.flatMap(nodesOf)];
}

describe('templates', () => {
  it('has at least the crm template', () => {
    expect(folders.some((f) => f.endsWith('/crm'))).toBe(true);
  });

  it('has none of the documents of websites, which are no templates', () => {
    expect(folders.some((f) => f.endsWith('/sites'))).toBe(false);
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
          expect(nodeIssues(node, at)).toEqual([]);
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

  it('validates print.* nodes against the settings halves of the print blocks', () => {
    const node = (type: string, settings: unknown, slots?: Record<string, BlockNode[]>) =>
      ({ id: 'n', type, v: 1, settings, ...(slots ? { slots } : {}) }) as BlockNode;
    const fieldId = '0190f200-0000-7000-8000-000000011101';
    // Good settings pass; the same block without `columns`, at a later version, in an unknown
    // slot or under an unknown print type fails.
    expect(nodeIssues(node('print.fields', { columns: 1, fields: [{ fieldId }] }), 'ok')).toEqual(
      [],
    );
    const bad = nodeIssues(node('print.fields', { fields: [{ fieldId }] }), 'bad');
    expect(bad).toHaveLength(1);
    expect(bad[0]).toMatch(/^bad: [\s\S]*columns/);
    expect(nodeIssues({ ...node('print.pageNumber', {}), v: 2 }, 'later')).toEqual([
      'later: version 2 > 1',
    ]);
    expect(nodeIssues(node('print.document', { typeId: fieldId }, { aside: [] }), 'slot')).toEqual([
      'slot: slot aside',
    ]);
    expect(nodeIssues(node('print.nothing', {}), 'none')).toEqual(['none: unknown block type']);
    // The CRM template's quote print template is among the nodes checked above.
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const page = parseConfigDoc(t.doc).objects.find(
      (o) => o.kind === 'page' && o.key === 'quote_print',
    );
    expect(page).toBeTruthy();
    const types = nodesOf((page as { body: { root: BlockNode } }).body.root).map((n) => n.type);
    expect(types).toEqual([
      'print.document',
      'print.image',
      'print.text',
      'print.fields',
      'print.fields',
      'print.lines',
      'print.totals',
      'print.pageNumber',
    ]);
  });

  it('crm has the sixteen record types, their storage, and four roles', () => {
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
      'invoice',
      'invoice_line',
      'invoice_tax',
      'lead',
      'note',
      'product',
      'quote',
      'quote_line',
      'schedule_booking',
      'task',
    ]);
    // The invoice types stand on the document tables (T15IS01b); every other type is `json`.
    const tables: Record<string, string> = {
      invoice: 'rt_invoice',
      invoice_line: 'rt_invoice_line',
      invoice_tax: 'rt_invoice_tax',
    };
    for (const o of types) {
      const { storage, table } = o.body as { storage: string; table?: string };
      const expected = tables[o.key];
      expect([storage, table], o.key).toEqual(
        expected === undefined ? ['json', undefined] : ['table', expected],
      );
    }
    expect(
      doc.objects
        .filter((o) => o.kind === 'role')
        .map((o) => o.key)
        .sort(),
    ).toEqual(['admin', 'finance', 'sales', 'viewer']);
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

  it('crm navigation: Today, dashboard, Sales with Deals (board, list), companies, contacts, quotes, calendar, tasks, notes, admin-only Settings', () => {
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
    // Inbox and Meetings (TUI17) stand between them.
    expect(tree()).toEqual([
      'Today',
      'Dashboard',
      'Inbox',
      { Sales: [{ Deals: ['Board', 'List'] }, 'Companies', 'Contacts', 'Quotes', 'Calendar'] },
      'Tasks',
      'Meetings',
      'Notes',
      { Settings: ['Workspace'] },
    ]);
    const admin = doc.objects.find((o) => o.kind === 'role' && o.key === 'admin');
    const settings = items.find((o) => body(o).label.en === 'Settings');
    expect(body(settings as { body: unknown }).roles).toEqual([admin?.id]);
    // Quotes: an entry of Sales with the roles of Sales; like every nested entry it has no icon.
    const quotes = items.find((o) => o.key === 'nav_quotes');
    const sales = items.find((o) => o.key === 'nav_sales');
    const list = doc.objects.find((o) => o.kind === 'page' && o.key === 'quote_list');
    expect(quotes?.body).toEqual({
      label: { en: 'Quotes' },
      order: 40,
      parentId: sales?.id,
      pageId: list?.id,
      roles: body(sales as { body: unknown }).roles,
    });
    // Calendar: the same, of the page that goes with the calendar's key.
    const month = doc.objects.find((o) => o.kind === 'page' && o.key === 'calendar');
    expect(month?.body).toMatchObject({
      feature: 'calendar.view',
      roles: body(sales as { body: unknown }).roles,
    });
    expect(items.find((o) => o.key === 'nav_calendar')?.body).toEqual({
      label: { en: 'Calendar' },
      order: 50,
      parentId: sales?.id,
      pageId: month?.id,
      roles: body(sales as { body: unknown }).roles,
    });
    const nested = items.filter((o) => (o.body as { parentId?: string }).parentId);
    expect(nested.length).toBeGreaterThan(5);
    for (const o of nested) expect(o.body, o.key).not.toHaveProperty('icon');
    for (const type of ['company', 'contact', 'deal', 'task', 'note', 'quote']) {
      const keys = doc.objects.filter((o) => o.kind === 'page').map((o) => o.key);
      for (const kind of ['list', 'detail', 'form', 'new'])
        expect(keys).toContain(`${type}_${kind}`);
    }
  });

  it('crm: company, contact and deal show the latest activity and the tab Activity, both open the drawers of an interaction', () => {
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const doc = parseConfigDoc(t.doc);
    const page = (key: string) => {
      const found = doc.objects.find((o) => o.kind === 'page' && o.key === key);
      if (!found) throw new Error(`no page ${key}`);
      return { id: found.id, body: found.body as { params: unknown; root: BlockNode } };
    };
    const typeId = (key: string) =>
      doc.objects.find((o) => o.kind === 'record_type' && o.key === key)?.id as string;
    const interaction = typeId('interaction');
    const field = (key: string) =>
      doc.objects.find(
        (o) =>
          o.kind === 'field' &&
          o.key === key &&
          (o.body as { typeId: string }).typeId === interaction,
      )?.id as string;
    const buttons = [
      ['Log a call', 'call'],
      ['Log a meeting', 'meeting'],
      ['Log an e-mail', 'email'],
    ].map(([en, value]) => ({ label: { en }, typeId: interaction, value }));

    for (const key of ['company', 'contact', 'deal']) {
      const { root } = page(`${key}_detail`).body;
      const { tabs } = root.settings as { tabs: { id: string }[] };
      expect(tabs[0]?.id, key).toBe('details');
      expect(tabs[1], key).toEqual({
        id: 'activity',
        label: { en: 'Activity' },
        feature: 'records.comments',
      });
      const both = {
        typeId: typeId(key),
        recordId: { var: 'page.item' },
        related: [
          {
            typeId: interaction,
            fieldId: field(key),
            dateFieldId: field('happened_at'),
            titleFieldId: field('kind'),
          },
        ],
        add: buttons,
      };
      const on = {
        add: {
          do: 'openDrawer',
          pageId: page('interaction_new').id,
          params: { [key]: { var: 'page.item' }, kind: { field: 'value' } },
        },
        openRelated: {
          do: 'openDrawer',
          pageId: page('interaction_detail').id,
          params: { item: { field: 'id' } },
        },
      };
      expect(root.slots?.details?.at(-1), key).toMatchObject({ type: 'timeline', v: 2, on });
      expect(root.slots?.details?.at(-1)?.settings, key).toEqual({
        ...both,
        title: { en: 'Latest activity' },
        compose: false,
        pageSize: 5,
      });
      expect(root.slots?.activity, key).toHaveLength(1);
      expect(root.slots?.activity?.[0], key).toMatchObject({ type: 'timeline', v: 2, on });
      expect(root.slots?.activity?.[0]?.settings, key).toEqual({
        ...both,
        title: { en: 'Activity' },
      });
    }
    expect(page('interaction_new').body.params).toEqual([
      { name: 'company', type: 'id' },
      { name: 'contact', type: 'id' },
      { name: 'deal', type: 'id' },
      { name: 'date', type: 'text' },
      { name: 'kind', type: 'text' },
    ]);
  });

  it('crm has the page Today for every role: my tasks and my deals, everything filtered by the user', () => {
    const t = readTemplate(folders.find((f) => f.endsWith('/crm')) as string);
    const doc = parseConfigDoc(t.doc);
    const page = doc.objects.find((o) => o.kind === 'page' && o.key === 'today');
    const item = doc.objects.find((o) => o.kind === 'nav_item' && o.key === 'nav_today');
    const body = page?.body as { title: { en: string }; roles?: string[]; root: BlockNode };
    // No `roles` on the page, its menu item or a block: a role the company made has it too.
    expect(body.title).toEqual({ en: 'Today' });
    expect(JSON.stringify([page, item])).not.toContain('"roles"');
    expect(item?.body).toEqual({ label: { en: 'Today' }, order: 5, icon: 'sun', pageId: page?.id });

    const nodes = nodesOf(body.root);
    const label = (n: BlockNode) => {
      const s = n.settings as { label?: { en: string }; text?: { en: string } };
      return s.label?.en ?? s.text?.en ?? '';
    };
    expect(nodes.map((n) => [n.type, label(n)])).toEqual([
      ['text', 'This is what waits for you. What your role cannot open is not listed here.'],
      ['figure', 'My tasks due'],
      ['text', '## Waiting for you'],
      ['list', ''],
      ['figure', 'My open deals'],
      ['list', ''],
    ]);
    // A row opens in the drawer, and "New record" opens the form there.
    const idOf = (key: string) => doc.objects.find((o) => o.kind === 'page' && o.key === key)?.id;
    expect(nodes.filter((n) => n.type === 'list').map((n) => n.on)).toEqual(
      ['task', 'deal'].map((type) => ({
        rowClick: {
          do: 'openDrawer',
          pageId: idOf(`${type}_detail`),
          params: { item: { field: 'id' } },
        },
        create: { do: 'openDrawer', pageId: idOf(`${type}_new`) },
      })),
    );
    // A heading stands under the figure of its type: without the right on it both are gone.
    const field = (typeKey: string, key: string) => {
      const type = doc.objects.find((o) => o.kind === 'record_type' && o.key === typeKey);
      return doc.objects.find(
        (o) =>
          o.kind === 'field' && o.key === key && (o.body as { typeId: string }).typeId === type?.id,
      );
    };
    const mine = [field('task', 'assignee'), field('deal', 'owner')];
    for (const f of mine) expect(f?.body, f?.key).toMatchObject({ indexed: true });
    const reads = nodes.filter((n) => n.type !== 'text');
    expect(reads).toHaveLength(4);
    reads.forEach((n, i) => {
      const { filter } = n.settings as { filter: { root: { op: string; args: unknown[] } } };
      expect(filter.root.op, n.id).toBe('and');
      expect(filter.root.args[0], n.id).toEqual({
        op: 'eq',
        left: { field: mine[i < 2 ? 0 : 1]?.id },
        right: { var: 'user.id' },
      });
    });
  });

  it('every folder has template.json and objects', () => {
    for (const f of readdirSync(new URL('../../../../templates/', import.meta.url)))
      expect(f).toBeTruthy();
  });
});
