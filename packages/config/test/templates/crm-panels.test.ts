// The block with a record's panels on the pages of the CRM template (step TIP14S04, Q48.1403):
// the detail pages of company, contact and deal hold it once, directly after the detail block, and
// no other page does. A tenant that changed such a page keeps its change at the upgrade that brings
// the block: a change stored as a patch is merged and the block arrives, a change stored as a whole
// body is kept as it is, without the block (docs/contracts/configuration.md 10.2, row 4).
import { join } from 'node:path';
import {
  applyOps,
  type BlockNode,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  type ConfigStack,
  diffBody,
  effectiveConfig,
  nodesOf,
  type PageBody,
  type PatchEntry,
  parseConfigDoc,
  planUpgrade,
  stackIssues,
  type UpgradePlan,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';

const P = '0190f200-0000-7000-8000-';
const PAGES = [
  { key: 'company_detail', node: `${P}000000500506`, on: 'customer', typeId: `${P}000000000101` },
  { key: 'contact_detail', node: `${P}000000500906`, on: 'person', typeId: `${P}000000000102` },
  { key: 'deal_detail', node: `${P}000000500d05`, on: 'sale', typeId: `${P}000000000103` },
];
const KEYS = PAGES.map((p) => p.key);
const isPanels = (node: BlockNode) => node.type === 'module_panels';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const full = parseConfigDoc(crm.doc);

const bodyOf = (o: ConfigObject | undefined) => structuredClone(o?.body) as PageBody;
const pageOf = (doc: ConfigDoc, key: string): ConfigObject => {
  const found = doc.objects.find((o) => o.kind === 'page' && o.key === key);
  if (!found) throw new Error(`no page ${key}`);
  return found;
};
/** The blocks of the first tab, of a body that may be changed. */
const detailsOf = (body: PageBody): BlockNode[] => {
  const slot = body.root.slots?.details;
  if (!slot) throw new Error('no slot "details"');
  return slot;
};

type Edit = (body: PageBody) => void;
/** The body after an edit; the one given is not changed. */
function edited(body: PageBody, ...edits: Edit[]): PageBody {
  const next = structuredClone(body);
  for (const edit of edits) edit(next);
  return next;
}
const withoutPanels: Edit = (body) => {
  const slot = detailsOf(body);
  slot.splice(0, slot.length, ...slot.filter((n) => !isPanels(n)));
};

/** A template version: the given pages with another body and a greater `rev` (configuration.md 6.6). */
function nextLayer(layer: ConfigLayer, bodies: Record<string, PageBody>): ConfigLayer {
  const objects = layer.doc.objects.map((o) =>
    o.kind === 'page' && bodies[o.key] ? { ...o, rev: o.rev + 1, body: bodies[o.key] } : o,
  ) as ConfigObject[];
  return { ...layer, version: layer.version + 1, doc: { ...layer.doc, objects } };
}

/** Version 1: the template before the block. */
const v1: ConfigLayer = {
  templateId: crm.id,
  version: 1,
  doc: {
    ...full,
    objects: full.objects.map((o) =>
      o.kind === 'page' && KEYS.includes(o.key)
        ? ({ ...o, body: edited(bodyOf(o), withoutPanels) } as ConfigObject)
        : o,
    ),
  },
};
/** Version 2: the template as it is, with the block. */
const v2 = nextLayer(v1, Object.fromEntries(KEYS.map((k) => [k, bodyOf(pageOf(full, k))])));

const COMPANY = pageOf(full, 'company_detail').id;
const v1Body = bodyOf(pageOf(v1.doc, 'company_detail'));
const v2Body = bodyOf(pageOf(v2.doc, 'company_detail'));

const docOf = (entry: ConfigObject | PatchEntry): ConfigDoc =>
  ({ schemaVersion: full.schemaVersion, objects: [entry] }) as ConfigDoc;
/** The tenant's change as storage 2 keeps it. */
function asPatch(want: PageBody): ConfigDoc {
  const patch = diffBody('page', v1Body, want);
  if (!patch) throw new Error('the edit changes nothing');
  const { id, kind, key, rev } = pageOf(v1.doc, 'company_detail');
  return docOf({ id, kind, key, rev: 1, base: { layer: crm.id, rev }, patch });
}
/** The tenant's change as storage 1 keeps it. */
function asBody(want: PageBody): ConfigDoc {
  const page = pageOf(v1.doc, 'company_detail');
  return docOf({
    ...page,
    rev: 1,
    base: { layer: crm.id, rev: page.rev },
    body: want,
  } as ConfigObject);
}

const liveBody = (stack: ConfigStack, id = COMPANY) =>
  effectiveConfig(stack).objects.find((o) => o.id === id)?.body as PageBody;
const changes = (plan: UpgradePlan) => plan.items.map((i) => [i.kind, i.key, i.change]);

// ---------- what a company changes ----------

const fewerFields: Edit = (body) => {
  const settings = detailsOf(body)[0]?.settings as { sections: { fields: string[] }[] };
  settings.sections[0]?.fields.splice(1, 1);
};
const otherTabName: Edit = (body) => {
  const settings = body.root.settings as { tabs: { label: Record<string, string> }[] };
  if (settings.tabs[0]) settings.tabs[0].label = { en: 'Our facts' };
};
const noDetail: Edit = (body) => {
  const slot = detailsOf(body);
  slot.splice(
    slot.findIndex((n) => n.type === 'detail'),
    1,
  );
};
const hiddenPanel: Edit = (body) => {
  const panels = detailsOf(body).find(isPanels);
  if (panels) panels.settings = { ...(panels.settings as object), hidden: ['assets'] };
};

// ---------- the template ----------

describe('the block with panels in the CRM template', () => {
  it.each(PAGES)('$key holds one, directly after the detail block', ({ key, node, on, typeId }) => {
    const body = bodyOf(pageOf(full, key));
    expect(nodesOf(body.root).filter(isPanels)).toHaveLength(1);
    const slot = detailsOf(body);
    expect(slot.map((n) => n.type)).toEqual(['detail', 'module_panels', 'timeline']);
    const detail = slot[0]?.settings as { typeId: string; recordId: unknown };
    expect(detail.typeId).toBe(typeId);
    expect(slot[1]).toStrictEqual({
      id: node,
      type: 'module_panels',
      v: 1,
      settings: { on, typeId, recordId: detail.recordId },
    });
  });

  it('no other object of the template holds one', () => {
    const holders = full.objects.filter((o) => JSON.stringify(o).includes('"module_panels"'));
    expect(holders.map((o) => o.key).sort()).toEqual(KEYS);
  });
});

// ---------- the upgrade ----------

describe('the CRM upgrade that brings the block', () => {
  it('changes the three pages and nothing else for a company that changed nothing', () => {
    const stack = { layers: [v1], doc: { schemaVersion: full.schemaVersion, objects: [] } };
    expect(stackIssues(stack)).toEqual([]);
    const plan = planUpgrade(stack, v2);
    expect(plan.issues).toEqual([]);
    expect(changes(plan)).toEqual(KEYS.map((key) => ['page', key, 'changed']));
  });

  it.each([
    { name: 'a field taken out of the detail', edit: fewerFields },
    { name: 'another tab name', edit: otherTabName },
    { name: 'the detail block taken away', edit: noDetail },
  ])('$name, stored as a patch: the change stays and the block arrives', ({ edit }) => {
    const stack = { layers: [v1], doc: asPatch(edited(v1Body, edit)) };
    expect(stackIssues(stack)).toEqual([]);
    expect(liveBody(stack)).toEqual(edited(v1Body, edit));

    const plan = planUpgrade(stack, v2);
    expect(plan.issues).toEqual([]);
    expect(changes(plan)).toEqual([
      ['page', 'company_detail', 'merged'],
      ['page', 'contact_detail', 'changed'],
      ['page', 'deal_detail', 'changed'],
    ]);
    // No conflict: the template changed nothing the company changed.
    const units = plan.items[0]?.units ?? [];
    expect(units.length).toBeGreaterThan(0);
    for (const unit of units) expect(unit, unit.unit).toMatchObject({ status: 'tenant' });

    const after = { layers: [v2], doc: plan.doc };
    expect(stackIssues(after)).toEqual([]);
    // The company's own change made to the new page: nothing of either side is missing.
    expect(liveBody(after)).toEqual(edited(v2Body, edit));
    expect(detailsOf(liveBody(after)).filter(isPanels)).toHaveLength(1);
  });

  it('a change stored as a whole body is kept, and the block is not there', () => {
    const mine = edited(v1Body, otherTabName);
    const plan = planUpgrade({ layers: [v1], doc: asBody(mine) }, v2);
    expect(plan.issues).toEqual([]);
    expect(changes(plan)).toEqual([
      ['page', 'company_detail', 'kept'],
      ['page', 'contact_detail', 'changed'],
      ['page', 'deal_detail', 'changed'],
    ]);
    expect(plan.items[0]?.reason).toBe('overridden');
    const after = { layers: [v2], doc: plan.doc };
    expect(stackIssues(after)).toEqual([]);
    expect(liveBody(after)).toEqual(mine);
    expect(nodesOf(liveBody(after).root).filter(isPanels)).toEqual([]);
    const contact = liveBody(after, pageOf(full, 'contact_detail').id);
    expect(nodesOf(contact.root).filter(isPanels)).toHaveLength(1);
  });

  it.each([
    { name: 'removes the block', edit: withoutPanels, blocks: 0 },
    { name: 'hides a panel in it', edit: hiddenPanel, blocks: 1 },
  ])('a company that then $name keeps that at the next upgrade', ({ edit, blocks }) => {
    const first = planUpgrade({ layers: [v1], doc: asPatch(edited(v1Body, otherTabName)) }, v2);
    // As the builder saves it: the whole new body, stored as a patch against version 2.
    const doc = applyOps(
      { owner: 'tenant', layers: [v2], base: first.doc, doc: first.doc, patches: true },
      [{ op: 'update', id: COMPANY, body: edited(v2Body, otherTabName, edit) }],
    );
    const [entry] = doc.objects as (ConfigObject | PatchEntry)[];
    expect(entry).toMatchObject({
      patch: diffBody('page', v2Body, edited(v2Body, otherTabName, edit)),
      base: { layer: crm.id, rev: pageOf(v2.doc, 'company_detail').rev },
    });
    expect(entry).not.toHaveProperty('body');

    // Version 3 changes the same page elsewhere, so the company's page is in the plan again.
    const v3Body = edited(v2Body, (body) => {
      body.title = { en: 'Company file' };
    });
    const v3 = nextLayer(v2, { company_detail: v3Body });
    const plan = planUpgrade({ layers: [v2], doc }, v3);
    expect(plan.issues).toEqual([]);
    expect(changes(plan)).toEqual([['page', 'company_detail', 'merged']]);
    const after = { layers: [v3], doc: plan.doc };
    expect(stackIssues(after)).toEqual([]);
    expect(liveBody(after)).toEqual(edited(v3Body, otherTabName, edit));
    expect(nodesOf(liveBody(after).root).filter(isPanels)).toHaveLength(blocks);
  });
});
