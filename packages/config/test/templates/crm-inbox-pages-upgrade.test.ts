// The pages Inbox, Conversation, Meetings and Meeting and their two menu entries arrive by an
// upgrade (step TUI17S16, QU17.25): a workspace on the CRM version before them that changed a page,
// the order of its menu and a label, and that has a page of its own beside them, keeps all of it.
import { join } from 'node:path';
import {
  applyOps,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigLayer,
  type ConfigObject,
  type DraftOp,
  parseConfigDoc,
  planUpgrade,
  resolveConfig,
  stackIssues,
  type UpgradeCurrent,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);
const P = '0190f200-0000-7000-8000-';
const NEW: Record<string, string> = {
  [`${P}000000003040`]: 'inbox',
  [`${P}000000003041`]: 'conversation',
  [`${P}000000003042`]: 'meetings',
  [`${P}000000003043`]: 'meeting',
  [`${P}000000004040`]: 'nav_inbox',
  [`${P}000000004041`]: 'nav_meetings',
};
const INBOX = `${P}000000003040`;
const DASHBOARD = `${P}000000003001`;
const NAV_TASKS = `${P}000000004008`;
const NAV_NOTES = `${P}000000004009`;
const ADMIN = `${P}000000002001`;
const FEATURES = ['core', 'inbox.core', 'schedule.core'];
const EMPTY: ConfigDoc = { schemaVersion: full.schemaVersion, objects: [] };

const before: ConfigLayer = {
  templateId: crm.id,
  version: 1,
  doc: { ...full, objects: full.objects.filter((o) => !(o.id in NEW)) },
};
const target: ConfigLayer = { templateId: crm.id, version: 2, doc: full };

const bodyOf = (id: string) => {
  const found = full.objects.find((o) => o.id === id);
  if (!found) throw new Error(`crm has no object ${id}`);
  return found.body as Record<string, unknown>;
};
const change = (id: string, over: Record<string, unknown>): DraftOp =>
  ({ op: 'update', id, body: { ...bodyOf(id), ...over } }) as DraftOp;
/** A page of the workspace itself with the leads on it, and its own entry in the menu. */
const own = (key: string): DraftOp[] => [
  {
    op: 'add',
    object: {
      id: '0190f300-0000-7000-8000-000000003040',
      kind: 'page',
      key,
      body: {
        title: { en: 'Inbox' },
        params: [],
        vars: [],
        root: {
          id: '0190f300-0000-7000-8000-000000504001',
          type: 'inboxLeads',
          v: 1,
          settings: { label: { en: 'Our leads' } },
        },
      },
    },
  } as DraftOp,
  {
    op: 'add',
    object: {
      id: '0190f300-0000-7000-8000-000000004040',
      kind: 'nav_item',
      key: 'x_nav_inbox',
      body: {
        label: { en: 'Our inbox' },
        order: 5,
        pageId: '0190f300-0000-7000-8000-000000003040',
      },
    },
  } as DraftOp,
];
const CHANGES: DraftOp[] = [
  change(DASHBOARD, { title: { en: 'Our numbers' } }),
  // Notes above everything, Tasks at the end, and Tasks under another name.
  change(NAV_NOTES, { order: 1 }),
  change(NAV_TASKS, { order: 90, label: { en: 'To do' } }),
];
/** The workspace's own document, stored whole or as differences, as a workspace may have it. */
const docOf = (ops: DraftOp[], patches: boolean): ConfigDoc =>
  applyOps({ owner: 'tenant', layers: [before], base: EMPTY, doc: EMPTY, patches }, ops);

describe.each([
  ['whole objects', false],
  ['differences', true],
])('the CRM upgrade that brings the pages of the inbox and the meetings, over %s', (_, patches) => {
  const current: UpgradeCurrent = {
    layers: [before],
    doc: docOf([...CHANGES, ...own('x_inbox')], patches),
  };
  const plan = planUpgrade(current, target);
  const after = { layers: [target], doc: plan.doc };

  it('adds the four pages and the two entries and touches nothing else', () => {
    expect(stackIssues(current)).toEqual([]);
    expect(plan.issues).toEqual([]);
    expect(Object.fromEntries(plan.items.map((i) => [i.id, i.key]))).toEqual(NEW);
    expect(plan.items.every((i) => i.change === 'added')).toBe(true);
    // Not one object of the workspace is written anew.
    expect(plan.doc).toEqual(current.doc);
    expect(stackIssues(after)).toEqual([]);
  });

  it('keeps the changed page, order and label, with the new ones beside them', () => {
    const seen = resolveConfig({ ...after, features: FEATURES }, [ADMIN], {
      id: '0190f1aa-0000-7000-8000-000000000001',
    });
    const page = (id: string) => seen.pages.find((p) => p.id === id);
    expect(page(DASHBOARD)?.title).toEqual({ en: 'Our numbers' });
    for (const [id, key] of Object.entries(NEW).filter(([, k]) => !k.startsWith('nav_'))) {
      expect(page(id)?.key).toBe(key);
    }
    expect(seen.navigation.map((i) => i.label.en)).toEqual([
      'Notes',
      'Today',
      'Our inbox',
      'Dashboard',
      'Inbox',
      'Sales',
      'Meetings',
      'To do',
      'Settings',
    ]);
    // The workspace's own page stays as it is, and its entry leads there.
    const mine = page('0190f300-0000-7000-8000-000000003040');
    expect(mine).toMatchObject({
      key: 'x_inbox',
      root: { settings: { label: { en: 'Our leads' } } },
    });
    expect(page(INBOX)?.root.settings).toEqual({});
  });
});

describe('a menu entry the workspace removed', () => {
  it.each([
    ['whole objects', false],
    ['differences', true],
  ])('stays away in the upgrade, over %s', (_, patches) => {
    const doc = docOf([{ op: 'remove', id: NAV_NOTES } as DraftOp], patches);
    const plan = planUpgrade({ layers: [before], doc }, target);
    expect(plan.issues).toEqual([]);
    expect(plan.doc).toEqual(doc);
    const labels = (features: string[]) =>
      resolveConfig({ layers: [target], doc: plan.doc, features }, [ADMIN], {
        id: '0190f1aa-0000-7000-8000-000000000001',
      }).navigation.map((i) => i.label.en);
    expect(labels(FEATURES)).toEqual([
      'Today',
      'Dashboard',
      'Inbox',
      'Sales',
      'Tasks',
      'Meetings',
      'Settings',
    ]);
    // Without the features the menu is what it was before the upgrade.
    expect(labels(['core'])).toEqual(['Today', 'Dashboard', 'Sales', 'Tasks', 'Settings']);
  });
});

describe('a page of the workspace under the key of a new one', () => {
  it('cannot be made: a key without "x_" is the template’s', () => {
    for (const key of ['inbox', 'meetings']) {
      let error: unknown;
      try {
        docOf(own(key), false);
      } catch (e) {
        error = e;
      }
      expect(error, key).toBeInstanceOf(ConfigFormatError);
      expect((error as ConfigFormatError).issues.map((i) => i.code)).toEqual(['reserved_key']);
    }
  });

  it('is refused by the plan where a document has one all the same, and not overwritten', () => {
    const doc = docOf(own('x_inbox'), false);
    const objects = doc.objects.map((o) =>
      o.key === 'x_inbox' ? ({ ...o, key: 'inbox' } as ConfigObject) : o,
    );
    const plan = planUpgrade({ layers: [before], doc: { ...doc, objects } }, target);
    // An upgrade with an issue is not applied, and names the page.
    expect(plan.issues.map((i) => i.code)).toContain('duplicate_key');
    expect(plan.doc.objects).toEqual(objects);
  });
});
