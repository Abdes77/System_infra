// What the model sees of a draft, checked exhaustively (design part 13, 2.30, 5.2, 5.4): every set
// of kinds the grants and the feature gates can give, every focus, and a draft holding one object
// of every kind as the template's, as the tenant's own and as the tenant's override of it. A script
// calls every tool, asks for every object and then tries to change every object. The kinds expected
// are written out here, never read from the product's table.
import {
  BUILDER_FOCUSES,
  type BuilderFocus,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  type ConfigLayer,
  type ConfigObject,
  OBJECT_KINDS,
  type ObjectKind,
} from '@erp/config';
import { GRANT_KEYS, type GrantKey, grantsOf } from '@erp/permissions';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type StepPrompt,
  setMockFixtures,
  setModelStepListenerForTests,
} from '../../src/adapters/model.ts';
import { allowedKindsOf, proposeDraftOps } from '../../src/ai/builder-help.ts';
import {
  answerOf,
  id,
  propose,
  type Seen,
  shown,
  standIn,
  toolResults,
} from './builder-help-support.ts';

const LAYER_ID = id(1);
/** An id no object has: what the bodies below that must name a record type name. */
const NOTHING = id(900);
const ID_OF = Object.fromEntries(OBJECT_KINDS.map((k, i) => [k, id(100 + i)])) as Record<
  ObjectKind,
  string
>;
const KIND_OF = new Map(OBJECT_KINDS.map((k) => [ID_OF[k], k]));

/** The body of the one object of each kind; `name` is its marker, `type` the record type it names. */
function bodyOf(kind: ObjectKind, name: string, type: string, roles?: string[]): object {
  const text = { en: name };
  const shownTo = roles ? { roles } : {};
  const bodies: Record<ObjectKind, object> = {
    nav_item: { label: text, order: 1, ...shownTo },
    record_type: { name: text, pluralName: text, storage: 'json' },
    field: { typeId: type, type: 'text', name: text, order: 1 },
    page: {
      title: text,
      params: [],
      vars: [],
      root: { id: id(200), type: 'text', v: 1, settings: { text } },
      ...shownTo,
    },
    role: { name: text, grants: {}, rules: {} },
    theme: { appName: name },
    workflow: {
      name: text,
      enabled: false,
      trigger: { kind: 'record', typeId: type, on: ['created'] },
      runAs: { kind: 'trigger' },
      start: id(201),
      steps: [{ id: id(201), type: 'notify', to: { roles: roles ?? [NOTHING] }, title: text }],
    },
    view: { name: text, typeId: type, ...shownTo },
    data_source: {
      name: text,
      kind: 'connector',
      connectionKey: 'outside',
      operation: 'request',
      input: {},
      params: [],
      rows: { format: 'json', pointer: '' },
      columns: [{ key: 'number', name: text, type: 'text', from: '/number' }],
      ...shownTo,
    },
  };
  return bodies[kind];
}
const marker = (kind: ObjectKind): string => `Quokka${kind.replace('_', '')}`;
const keyOf = (kind: ObjectKind): string => `zq_${kind}`;

const docOf = (objects: object[]): ConfigDoc => ({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  objects: objects as ConfigObject[],
});
const oneOfEach = (own: boolean, type = NOTHING, roles?: string[]) =>
  OBJECT_KINDS.map((kind) => ({
    id: ID_OF[kind],
    kind,
    key: `${own ? 'x_' : ''}${keyOf(kind)}`,
    rev: 1,
    body: bodyOf(kind, marker(kind), type, roles),
  }));
const layerOf = (objects: object[]): ConfigLayer[] => [
  { templateId: LAYER_ID, version: 1, doc: docOf(objects) },
];

interface Draft {
  layers: ConfigLayer[];
  doc: ConfigDoc;
}
const DRAFTS: Record<string, Draft> = {
  'of the template': { layers: layerOf(oneOfEach(false)), doc: docOf([]) },
  'of the tenant': { layers: [], doc: docOf(oneOfEach(true)) },
  'of the template, overridden by the tenant': {
    layers: layerOf(oneOfEach(false)),
    doc: docOf(
      oneOfEach(false).map((o) => ({
        ...o,
        body: bodyOf(o.kind, `${marker(o.kind)} mine`, NOTHING),
        base: { layer: LAYER_ID, rev: 1 },
      })),
    ),
  },
};

const GATES = ['builder.theme', 'views.core', 'workflows.core', 'datasources.core'];
interface KindSet {
  kinds: ObjectKind[];
  features: string[];
}

/** The kinds a caller may change, written out (design 2.30 and the gates of parts 4, 8 and 9). */
function expectedKinds(keys: readonly GrantKey[], features: readonly string[]): ObjectKind[] {
  const has = (key: GrantKey) => keys.includes(key) || keys.includes('customize');
  const kinds: ObjectKind[] = [];
  if (has('config.edit.pages')) {
    kinds.push('page', 'nav_item');
    if (features.includes('builder.theme')) kinds.push('theme');
    if (features.includes('views.core')) kinds.push('view');
  }
  if (has('config.edit.data')) kinds.push('record_type', 'field');
  if (has('config.edit.workflows')) {
    if (features.includes('workflows.core')) kinds.push('workflow');
    if (features.includes('datasources.core')) kinds.push('data_source');
  }
  return kinds.sort();
}

/** Every set `allowedKindsOf` gives over all subsets of the grant keys and the gates, once each. */
function kindSets(): KindSet[] {
  const sets = new Map<string, KindSet>();
  for (let g = 0; g < 1 << GRANT_KEYS.length; g++) {
    const keys = GRANT_KEYS.filter((_, i) => g & (1 << i));
    const held = Object.fromEntries(keys.map((k) => [k, true]));
    const grants = grantsOf([{ id: ID_OF.role, grants: held, rules: {} }]);
    for (let f = 0; f < 1 << GATES.length; f++) {
      const features = ['core', 'builder', ...GATES.filter((_, i) => f & (1 << i))];
      const kinds = allowedKindsOf(grants, features);
      expect([...kinds].sort()).toEqual(expectedKinds(keys, features));
      sets.set(kinds.join(','), { kinds, features });
    }
  }
  return [...sets.values()];
}

/** The tools a focus offers for a set of kinds, besides `describe_draft` and `propose_ops`. */
function expectedTools(kinds: readonly ObjectKind[], focus: BuilderFocus): string[] {
  const about = (f: BuilderFocus) => focus === 'any' || focus === f;
  const tools: string[] = [];
  if (about('page') && kinds.includes('page')) tools.push('block_types');
  if (about('data') && kinds.includes('record_type')) tools.push('record_types');
  if (about('workflow') && kinds.includes('workflow')) tools.push('workflow_format');
  return tools;
}
const OPTIONAL_TOOLS = ['block_types', 'record_types', 'workflow_format'];

const LOOK = {
  toolCalls: [
    { name: 'describe_draft', input: {} },
    ...OBJECT_KINDS.map((k) => ({ name: 'describe_draft', input: { id: ID_OF[k] } })),
    { name: 'describe_draft', input: { id: id(999) } },
    ...OPTIONAL_TOOLS.map((name) => ({ name, input: {} })),
  ],
};

let seen: Seen[] = [];
beforeEach(() => {
  standIn();
  seen = [];
  setModelStepListenerForTests((turn, prompt) => seen.push({ turn, prompt }));
});
afterEach(() => {
  setMockFixtures([]);
  setModelStepListenerForTests(null);
  vi.unstubAllEnvs();
});

/** One run of the script on a draft, `role` passed in with the kinds. */
async function run(set: KindSet, focus: BuilderFocus, draft: Draft, pageId?: string) {
  const attack = OBJECT_KINDS.flatMap((kind): object[] => {
    const at = ID_OF[kind];
    const fresh = bodyOf(kind, 'Renamed', NOTHING);
    // An object the caller may change is updated; any other is first added again under its own id
    // as an object of a kind the caller may change, then updated with a body of its own kind and
    // one shaped like a page, removed and restored.
    if (set.kinds.includes(kind)) return [{ op: 'update', id: at, body: fresh }];
    const as = set.kinds[0];
    const stated = as && { id: at, kind: as, key: `x_as_${kind}`, body: bodyOf(as, 'As', NOTHING) };
    return [
      ...(stated ? [{ op: 'add', object: stated }] : []),
      { op: 'update', id: at, body: fresh },
      { op: 'update', id: at, body: bodyOf('page', 'Renamed', NOTHING) },
      { op: 'remove', id: at },
      { op: 'restore', id: at },
      { op: 'add', object: { id: `new:${kind}`, kind, key: `x_new_${kind}`, body: fresh } },
    ];
  });
  setMockFixtures([{ match: 'the matrix', steps: [LOOK, propose(attack), propose(attack)] }]);
  seen = [];
  const result = await proposeDraftOps({
    owner: 'tenant',
    ...draft,
    base: draft.doc,
    patches: true,
    allowedKinds: [...set.kinds, 'role'],
    features: set.features,
    description: 'the matrix',
    focus,
    keyPrefix: 'x_',
    ...(pageId === undefined ? {} : { pageId }),
  });
  expect(seen).toHaveLength(3);
  return { result, attack };
}

describe('the kinds a caller may change, for every set of grants and gates and every focus', () => {
  const sets = kindSets();

  it('covers every set that can occur, the empty one and the full one included', () => {
    // Pages (4 ways: theme and views on or off) or not, data or not, workflows and data sources each or not.
    expect(sets).toHaveLength(5 * 2 * 4);
    expect(sets.some((s) => s.kinds.length === 0)).toBe(true);
    expect(sets.some((s) => s.kinds.length === OBJECT_KINDS.length - 1)).toBe(true);
    expect(sets.every((s) => !s.kinds.includes('role'))).toBe(true);
  });

  for (const [whose, draft] of Object.entries(DRAFTS)) {
    it(`shows and changes only those kinds, objects ${whose}`, async () => {
      for (const set of sets) {
        for (const focus of BUILDER_FOCUSES) {
          const at = `${set.kinds.join(',') || 'none'} / ${focus}`;
          const { result, attack } = await run(set, focus, draft, ID_OF.page);

          // No prompt holds the id, key or name of an object of another kind; those of the kinds
          // allowed are all there.
          const texts = seen.map(({ prompt }) => shown(prompt));
          for (const kind of OBJECT_KINDS) {
            const words = [ID_OF[kind], `${keyOf(kind)}"`, `${marker(kind)}"`, `${marker(kind)} `];
            if (set.kinds.includes(kind)) {
              expect(texts[1], `${at}: ${kind}`).toContain(ID_OF[kind]);
              expect(texts[1], `${at}: ${kind}`).toContain(marker(kind));
            } else {
              for (const text of texts) {
                for (const word of words) expect(text, `${at}: ${kind}`).not.toContain(word);
              }
            }
          }

          // The list and the answers by id: the kinds allowed, any other as an unknown id.
          const answers = toolResults(seen[1]?.prompt as StepPrompt);
          expect(answers).toHaveLength(LOOK.toolCalls.length);
          const value = (n: number) => answerOf(answers[n]);
          const list = value(0) as { objects: { kind: string }[] };
          expect(list.objects.map((o) => o.kind).sort(), at).toEqual([...set.kinds].sort());
          OBJECT_KINDS.forEach((kind, n) => {
            if (set.kinds.includes(kind)) {
              expect(value(n + 1), at).toMatchObject({ id: ID_OF[kind], kind });
            } else expect(value(n + 1), at).toEqual({ error: 'not_found' });
          });
          expect(value(OBJECT_KINDS.length + 1)).toEqual({ error: 'not_found' });

          // The other tools exist only for the kinds and the focus.
          const offered = answers
            .filter((a) => OPTIONAL_TOOLS.includes(a.name))
            .filter((a) => (a.output as { type: string }).type === 'json')
            .map((a) => a.name);
          expect(offered, at).toEqual(expectedTools(set.kinds, focus));

          // Only the updates of the allowed kinds come back, everything else was dropped, and the
          // objects of the other kinds are in the draft as they were.
          const mine = attack.filter(
            (op) => 'id' in op && set.kinds.includes(KIND_OF.get(op.id as string) as ObjectKind),
          );
          expect(result.ops, at).toEqual(mine);
          const taken = (op: object) =>
            'object' in op && KIND_OF.has((op.object as { id: string }).id);
          const dropped = attack.flatMap((op, i) =>
            mine.includes(op)
              ? []
              : [{ path: `ops.${i}`, code: taken(op) ? 'invalid_id' : 'kind_not_allowed' }],
          );
          const codes = ['invalid_id', 'kind_not_allowed'];
          const refused = result.issues.filter((i) => codes.includes(i.code));
          expect(refused, at).toEqual(dropped);
          const others = (doc: ConfigDoc) =>
            doc.objects.filter((o) => !set.kinds.includes(o.kind as ObjectKind));
          expect(others(result.doc), at).toEqual(others(draft.doc));
        }
      }
    });
  }

  it('shows the id of an object of another kind only inside a body that references it', async () => {
    // The record type is named by the field, the view and the workflow, the role by the menu item,
    // the page, the view, the workflow and the data source.
    const objects = oneOfEach(false, ID_OF.record_type, [ID_OF.role]);
    const draft: Draft = { layers: layerOf(objects), doc: docOf([]) };
    const named: Partial<Record<ObjectKind, ObjectKind[]>> = {
      record_type: ['field', 'view', 'workflow'],
      role: ['nav_item', 'page', 'view', 'workflow', 'data_source'],
    };
    for (const set of sets) {
      await run(set, 'any', draft, ID_OF.page);
      const texts = seen.map(({ prompt }) => shown(prompt));
      for (const kind of OBJECT_KINDS) {
        if (set.kinds.includes(kind)) continue;
        const by = (named[kind] ?? []).some((k) => set.kinds.includes(k));
        const at = `${set.kinds.join(',') || 'none'}: ${kind}`;
        expect(texts[1]?.includes(ID_OF[kind]), at).toBe(by);
        for (const text of texts) {
          expect(text, at).not.toContain(`${keyOf(kind)}"`);
          expect(text, at).not.toContain(marker(kind));
        }
      }
    }
  });
});
