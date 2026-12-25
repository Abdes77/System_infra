// Finding J-1 of chain F (autobuild/reviews/chain-f/J-open-by-default.md; configuration.md §10.8): a
// template upgrade that takes a tag off a field while a rule of the tenant hides or locks by that
// tag. The tag stays as the tenant's own, the plan lists it as a conflict, and only the choice
// `template` gives it up; a tag no rule of the tenant names goes as the template says.
import { buildAccessPolicy } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { rebaseDraftPatches } from '../src/diff.ts';
import {
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  effectiveConfig,
  planUpgrade,
  rolesOf,
  type UpgradeChoices,
} from '../src/index.ts';

const id = (n: number): string => `0190f1a1-0000-7000-8000-${String(n).padStart(12, '0')}`;
const TEMPLATE = id(1);
const TICKET = id(10);
const SUBJECT = id(20);
const PHONE = id(21);
const COPY = id(22);
const AGENT = id(30);
const OWN = id(31);

type Obj = Record<string, unknown>;
const object = (oid: string, kind: string, key: string, rev: number, body: Obj): ConfigObject =>
  ({ id: oid, kind, key, rev, body }) as unknown as ConfigObject;

/** One version of the template: `subject`, `phone`, and a formula over `subject`. */
function layer(version: number, tags: { subject?: string[]; phone?: string[] }, agent: Obj = {}) {
  const field = (oid: string, key: string, order: number, more: Obj) =>
    object(oid, 'field', key, version, {
      typeId: TICKET,
      type: 'text',
      name: { en: key },
      order,
      ...more,
    });
  const doc: ConfigDoc = {
    schemaVersion: 2,
    objects: [
      object(TICKET, 'record_type', 'ticket', 1, {
        name: { en: 'Ticket' },
        pluralName: { en: 'Tickets' },
        storage: 'json',
      }),
      field(SUBJECT, 'subject', 1, tags.subject ? { tags: tags.subject } : {}),
      field(PHONE, 'phone', 2, tags.phone ? { tags: tags.phone } : {}),
      // Read from `subject`, so it carries that field's tags.
      field(COPY, 'copy', 3, { computed: { formula: 'subject' } }),
      object(AGENT, 'role', 'agent', 1, {
        name: { en: 'Agent' },
        grants: {},
        rules: { [TICKET]: { read: { allow: true }, update: { allow: true } } },
        ...agent,
      }),
    ],
  };
  return { templateId: TEMPLATE, version, doc } satisfies ConfigLayer;
}

const docOf = (...objects: Obj[]): ConfigDoc =>
  ({ schemaVersion: 2, objects }) as unknown as ConfigDoc;
const patch = (oid: string, kind: string, key: string, set: Obj, rev = 1): Obj => ({
  id: oid,
  kind,
  key,
  rev,
  base: { layer: TEMPLATE, rev: 1 },
  patch: { set },
});
const hides = (access = 'hidden') =>
  patch(AGENT, 'role', 'agent', { '/tagRules': { pii: access } });

/** What a role sees of the tickets after the plan: the fields hidden and locked. */
function accessOf(layers: ConfigLayer[], doc: ConfigDoc, roleId = AGENT) {
  const roles = rolesOf(effectiveConfig({ layers, doc }), [roleId]);
  const rule = buildAccessPolicy(roles, { id: id(99) }).types[TICKET];
  return { hidden: [...(rule?.hidden ?? [])], readonly: [...(rule?.readonly ?? [])] };
}

function upgrade(from: ConfigLayer, to: ConfigLayer, doc: ConfigDoc, choices?: UpgradeChoices) {
  const plan = planUpgrade({ layers: [from], doc }, to, choices);
  expect(plan.issues).toEqual([]);
  return { plan, item: plan.items.find((i) => i.id === SUBJECT) };
}

const V1 = layer(1, { subject: ['pii'] });
const V2 = layer(2, {});

describe('a tag a rule of the tenant hides by, taken off by a template upgrade', () => {
  it('stays until a person decides, and the plan shows the conflict', () => {
    const doc = docOf(hides());
    expect(accessOf([V1], doc).hidden.sort()).toEqual([SUBJECT, COPY]);
    const { plan, item } = upgrade(V1, V2, doc);
    expect(accessOf([V2], plan.doc)).toEqual(accessOf([V1], doc));
    expect(item).toMatchObject({
      change: 'merged',
      units: [{ unit: '/tags', status: 'both', take: 'tenant', base: ['pii'], tenant: ['pii'] }],
    });
    expect(plan.doc.objects.find((o) => o.id === SUBJECT)).toEqual({
      id: SUBJECT,
      kind: 'field',
      key: 'subject',
      rev: 1,
      base: { layer: TEMPLATE, rev: 2 },
      patch: { set: { '/tags': ['pii'] } },
    });
  });

  it('goes with the choice `template`, and any other choice is refused', () => {
    const doc = docOf(hides());
    const { plan, item } = upgrade(V1, V2, doc, { [SUBJECT]: { '/tags': 'template' } });
    expect(accessOf([V2], plan.doc).hidden).toEqual([]);
    expect(item?.units).toMatchObject([{ unit: '/tags', take: 'template' }]);
    expect(plan.doc.objects.map((o) => o.id)).toEqual([AGENT]);
    for (const bad of [
      { [SUBJECT]: { '/tags': 'drop' } },
      { [SUBJECT]: { '/name/en': 'template' } },
      { [SUBJECT]: { '/tags': 'template', '/order': 'template' } },
      { [PHONE]: { '/tags': 'template' } },
    ] as UpgradeChoices[]) {
      expect(() => planUpgrade({ layers: [V1], doc }, V2, bad)).toThrow(/choices|invalid/);
    }
  });

  it('a renamed tag: the new one comes and the old one stays', () => {
    const { plan } = upgrade(V1, layer(2, { subject: ['personal'] }), docOf(hides()));
    expect(accessOf([V2], plan.doc).hidden).toContain(SUBJECT);
    const live = effectiveConfig({ layers: [layer(2, { subject: ['personal'] })], doc: plan.doc });
    expect(live.objects.find((o) => o.id === SUBJECT)?.body).toMatchObject({
      tags: ['personal', 'pii'],
    });
  });

  it.each([
    ['a lock', docOf(hides('readonly')), AGENT, 'readonly'],
    [
      'the tags of one type rule',
      docOf(patch(AGENT, 'role', 'agent', { [`/rules/${TICKET}/tags`]: { pii: 'hidden' } })),
      AGENT,
      'hidden',
    ],
    [
      'a role of the tenant alone',
      docOf({
        id: OWN,
        kind: 'role',
        key: 'x_own',
        rev: 1,
        body: {
          name: { en: 'Own' },
          grants: {},
          rules: { [TICKET]: { read: { allow: true }, update: { allow: true } } },
          tagRules: { pii: 'hidden' },
        },
      }),
      OWN,
      'hidden',
    ],
  ] as const)('holds for %s', (_name, doc, roleId, member) => {
    const { plan } = upgrade(V1, V2, doc);
    expect(accessOf([V1], doc, roleId)[member]).toContain(SUBJECT);
    expect(accessOf([V2], plan.doc, roleId)).toEqual(accessOf([V1], doc, roleId));
  });

  it('joins a patch the tenant has on the field, and leaves its other changes', () => {
    const renamed = patch(SUBJECT, 'field', 'subject', { '/name/en': 'Topic' }, 4);
    const doc = docOf(renamed, hides());
    const { plan, item } = upgrade(V1, V2, doc);
    expect(item?.units?.map((u) => [u.unit, u.take])).toEqual([
      ['/name/en', 'tenant'],
      ['/tags', 'tenant'],
    ]);
    expect(plan.doc.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      rev: 5,
      patch: { set: { '/name/en': 'Topic', '/tags': ['pii'] } },
    });
    const given = upgrade(V1, V2, doc, { [SUBJECT]: { '/tags': 'template' } }).plan;
    expect(given.doc.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      patch: { set: { '/name/en': 'Topic' } },
    });
    expect(accessOf([V2], given.doc).hidden).toEqual([]);
  });

  it('stays at the next upgrade too', () => {
    const { plan } = upgrade(V1, V2, docOf(hides()));
    const next = upgrade(V2, layer(3, { phone: ['x'] }), plan.doc).plan;
    expect(accessOf([layer(3, { phone: ['x'] })], next.doc).hidden).toContain(SUBJECT);
  });
});

describe('what goes as the template says', () => {
  it('a tag no rule of the tenant names', () => {
    const { plan, item } = upgrade(V1, V2, docOf(patch(AGENT, 'role', 'agent', { '/order': 3 })));
    expect(item).toMatchObject({ change: 'changed' });
    expect(plan.doc.objects.map((o) => o.id)).toEqual([AGENT]);
  });

  it('of two lost tags only the one a rule of the tenant names is kept', () => {
    const from = layer(1, { subject: ['pii', 'vip'], phone: ['vip'] });
    const { plan } = upgrade(from, V2, docOf(hides()));
    expect(plan.doc.objects.map((o) => o.id).sort()).toEqual([SUBJECT, AGENT].sort());
    expect(plan.doc.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      patch: { set: { '/tags': ['pii'] } },
    });
  });

  it('a tag whose rule staff gives up at the same upgrade', () => {
    // The template sets the same unit, so the upgrade asks; the template's rules name no `pii`.
    const to = layer(2, {}, { tagRules: { other: 'hidden' } });
    const doc = docOf(hides());
    expect(upgrade(V1, to, doc).plan.doc.objects.map((o) => o.id)).toContain(SUBJECT);
    const units = upgrade(V1, to, doc).plan.items.find((i) => i.id === AGENT);
    const given = {
      [AGENT]: Object.fromEntries((units?.units ?? []).map((u) => [u.unit, 'template'])),
    };
    const { plan } = upgrade(V1, to, doc, given as unknown as UpgradeChoices);
    expect(plan.doc.objects.map((o) => o.id)).not.toContain(SUBJECT);
  });

  it("a tag that only the template's own role names", () => {
    const rule = { tagRules: { pii: 'hidden' } };
    const doc = docOf(patch(AGENT, 'role', 'agent', { '/order': 3 }));
    const { plan } = upgrade(layer(1, { subject: ['pii'] }, rule), layer(2, {}, rule), doc);
    expect(plan.doc.objects.map((o) => o.id)).toEqual([AGENT]);
  });

  it('a field whose tags the tenant changed itself keeps them, whatever the rule', () => {
    const mine = patch(SUBJECT, 'field', 'subject', { '/tags': ['other'] });
    const { plan } = upgrade(V1, V2, docOf(mine, hides()));
    expect(plan.doc.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      patch: { set: { '/tags': ['other'] } },
    });
  });
});

describe('an open draft over the upgrade', () => {
  const doc = docOf(hides());
  const draftOf = (draft: ConfigDoc, choices?: UpgradeChoices) => {
    const plan = planUpgrade({ layers: [V1], doc, draft }, V2, choices);
    return { draft: plan.draft as ConfigDoc, plan };
  };

  it('keeps the tag where the draft changed something else of the field', () => {
    const renamed = patch(SUBJECT, 'field', 'subject', { '/name/en': 'Topic' });
    const { draft } = draftOf(docOf(renamed, hides()));
    expect(accessOf([V2], draft).hidden).toContain(SUBJECT);
    expect(draft.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      patch: { set: { '/name/en': 'Topic', '/tags': ['pii'] } },
    });
  });

  it('keeps it where the draft touched nothing, and drops it with the choice', () => {
    expect(accessOf([V2], draftOf(docOf(hides())).draft).hidden).toContain(SUBJECT);
    const given = draftOf(docOf(hides()), { [SUBJECT]: { '/tags': 'template' } });
    expect(given.draft.objects.map((o) => o.id)).toEqual([AGENT]);
  });

  it('leaves the tags the draft says itself', () => {
    const mine = patch(SUBJECT, 'field', 'subject', { '/tags': ['other'] });
    const { draft } = draftOf(docOf(mine, hides()));
    expect(draft.objects.find((o) => o.id === SUBJECT)).toMatchObject({
      patch: { set: { '/tags': ['other'] } },
    });
  });

  it('a draft that gave the published patch of the field back keeps the tag', () => {
    const published = docOf(patch(SUBJECT, 'field', 'subject', { '/name/en': 'Topic' }), hides());
    const upgraded = planUpgrade({ layers: [V1], doc: published }, V2).doc;
    const draft = docOf(hides());
    const moved = rebaseDraftPatches(published, draft, draft, [V1], [V2], upgraded);
    expect(accessOf([V2], moved).hidden).toContain(SUBJECT);
  });
});
