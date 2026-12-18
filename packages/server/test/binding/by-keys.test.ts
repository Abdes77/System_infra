// The shared binding by keys (packages/server/src/binding/by-keys.ts) on its own, with a spec that
// is neither the inbox's nor the schedule's: the optional field rule that TINB3's third merge of
// main moved into the shared module (docs/DECISIONS.md, "TINB3 third merge of main"), including an
// optional reference, which no module uses yet, and the unchanged behaviour of required rules.
import type { FieldDef, SchemaView } from '@erp/records';
import { describe, expect, it } from 'vitest';
import {
  type BindingSpec,
  type Bindings,
  parseStored,
  resolveByKeys,
  staleKeysByKeys,
  withoutGoneOptionalByKeys,
} from '../../src/binding/by-keys.ts';

type Key = 'demo_parent' | 'demo_child';

const P = '00000000-0000-4000-8000-0000000';
const PARENT = `${P}00001`;
const CHILD = `${P}00002`;
const OTHER = `${P}00003`;
const NAME = `${P}00011`;
const TAG = `${P}00012`;
const LINK = `${P}00021`;
const OWNER = `${P}00022`;

const SPEC: BindingSpec<Key, 'demo'> = {
  typeKeys: ['demo_parent', 'demo_child'],
  rules: {
    demo_parent: { name: { type: 'text' }, tag: { type: 'choice', optional: true } },
    demo_child: {
      link: { type: 'reference', target: 'demo_parent' },
      owner: { type: 'reference', target: 'demo_parent', optional: true },
    },
  },
  prefix: 'demo',
};
/** The same spec with no optional rule, as the schedule's is. */
const REQUIRED: BindingSpec<Key, 'demo'> = {
  ...SPEC,
  rules: {
    demo_parent: { name: { type: 'text' }, tag: { type: 'choice' } },
    demo_child: {
      link: { type: 'reference', target: 'demo_parent' },
      owner: { type: 'reference', target: 'demo_parent' },
    },
  },
};

const field = (id: string, key: string, type: FieldDef['type'], target?: string): FieldDef =>
  target === undefined ? { id, key, type } : { id, key, type, targetTypeId: target };

const schema = (): SchemaView => ({
  types: [
    {
      id: PARENT,
      key: 'demo_parent',
      storage: 'json',
      fields: [field(NAME, 'name', 'text'), field(TAG, 'tag', 'choice')],
    },
    {
      id: CHILD,
      key: 'demo_child',
      storage: 'json',
      fields: [
        field(LINK, 'link', 'reference', PARENT),
        field(OWNER, 'owner', 'reference', PARENT),
      ],
    },
    { id: OTHER, key: 'demo_other', storage: 'json', fields: [] },
  ],
});
const changed = (change: (s: SchemaView) => void): SchemaView => {
  const s = schema();
  change(s);
  return s;
};
const fieldOf = (s: SchemaView, typeKey: Key, key: string): FieldDef => {
  const f = s.types.find((t) => t.key === typeKey)?.fields.find((x) => x.key === key);
  if (!f) throw new Error(`no field ${typeKey}.${key}`);
  return f;
};
const drop = (s: SchemaView, typeKey: Key, key: string) => {
  const type = s.types.find((t) => t.key === typeKey);
  if (type) type.fields = type.fields.filter((f) => f.key !== key);
};

const FULL: Bindings<Key> = {
  demo_parent: { typeId: PARENT, fields: { name: NAME, tag: TAG } },
  demo_child: { typeId: CHILD, fields: { link: LINK, owner: OWNER } },
};
const WITHOUT_OPTIONAL: Bindings<Key> = {
  demo_parent: { typeId: PARENT, fields: { name: NAME } },
  demo_child: { typeId: CHILD, fields: { link: LINK } },
};

describe('resolveByKeys with optional rules', () => {
  it('binds optional fields that are present and fit, beside the required ones', () => {
    expect(resolveByKeys(SPEC, schema())).toEqual({ bindings: FULL, issues: [] });
  });

  it('leaves a missing, retyped or retargeted optional field unbound, without an issue', () => {
    const s = changed((x) => {
      drop(x, 'demo_parent', 'tag');
      fieldOf(x, 'demo_child', 'owner').targetTypeId = OTHER;
    });
    expect(resolveByKeys(SPEC, s)).toEqual({ bindings: WITHOUT_OPTIONAL, issues: [] });
    const retyped = changed((x) => {
      fieldOf(x, 'demo_parent', 'tag').type = 'text';
      fieldOf(x, 'demo_child', 'owner').type = 'text';
    });
    expect(resolveByKeys(SPEC, retyped)).toEqual({ bindings: WITHOUT_OPTIONAL, issues: [] });
  });

  it('still reports every required field as before: the same cases are issues without `optional`', () => {
    const s = changed((x) => {
      drop(x, 'demo_parent', 'tag');
      fieldOf(x, 'demo_child', 'owner').targetTypeId = OTHER;
    });
    expect(resolveByKeys(REQUIRED, s)).toEqual({
      bindings: null,
      issues: [
        { code: 'demo_field_missing', key: 'demo_parent.tag' },
        { code: 'demo_field_type', key: 'demo_child.owner' },
      ],
    });
    expect(resolveByKeys(REQUIRED, schema())).toEqual({ bindings: FULL, issues: [] });
  });

  it('an optional rule never hides a missing type', () => {
    const s = changed((x) => {
      x.types = x.types.filter((t) => t.key !== 'demo_parent');
    });
    expect(resolveByKeys(SPEC, s)).toEqual({
      bindings: null,
      issues: [{ code: 'demo_type_missing', key: 'demo_parent' }],
    });
  });
});

describe('parseStored with optional rules', () => {
  it('a stored binding without its optional ids, or with a malformed one, is complete; the ids are left out', () => {
    const stored = structuredClone(WITHOUT_OPTIONAL) as unknown as Record<
      string,
      { fields: Record<string, unknown> }
    >;
    stored.demo_child.fields.owner = 'not-an-id';
    stored.demo_child.fields.extra = OTHER;
    expect(parseStored(SPEC, stored)).toEqual({ bindings: WITHOUT_OPTIONAL, missing: [] });
    expect(parseStored(SPEC, FULL)).toEqual({ bindings: FULL, missing: [] });
  });

  it('a missing required id is still missing', () => {
    const stored = structuredClone(FULL);
    delete (stored.demo_child.fields as Record<string, string>).link;
    expect(parseStored(SPEC, stored)?.missing).toEqual(['demo_child.link']);
    expect(parseStored(REQUIRED, WITHOUT_OPTIONAL)?.missing).toEqual([
      'demo_parent.tag',
      'demo_child.owner',
    ]);
  });
});

describe('staleKeysByKeys and withoutGoneOptionalByKeys', () => {
  it('an optional field gone, retyped or retargeted is not stale and is dropped; the input is untouched', () => {
    const s = changed((x) => {
      drop(x, 'demo_parent', 'tag');
      fieldOf(x, 'demo_child', 'owner').targetTypeId = OTHER;
    });
    const before = structuredClone(FULL);
    expect(staleKeysByKeys(SPEC, FULL, s)).toEqual([]);
    expect(withoutGoneOptionalByKeys(SPEC, FULL, s)).toEqual(WITHOUT_OPTIONAL);
    const retyped = changed((x) => {
      fieldOf(x, 'demo_parent', 'tag').type = 'text';
    });
    expect(staleKeysByKeys(SPEC, FULL, retyped)).toEqual([]);
    expect(withoutGoneOptionalByKeys(SPEC, FULL, retyped).demo_parent.fields).toEqual({
      name: NAME,
    });
    expect(FULL).toEqual(before);
  });

  it('keeps fitting optional fields and binding without them', () => {
    expect(withoutGoneOptionalByKeys(SPEC, FULL, schema())).toEqual(FULL);
    expect(withoutGoneOptionalByKeys(SPEC, WITHOUT_OPTIONAL, schema())).toEqual(WITHOUT_OPTIONAL);
  });

  it('a required field gone or retargeted is stale exactly as before, and nothing is dropped without `optional`', () => {
    const s = changed((x) => {
      drop(x, 'demo_parent', 'tag');
      fieldOf(x, 'demo_child', 'owner').targetTypeId = OTHER;
    });
    expect(staleKeysByKeys(REQUIRED, FULL, s)).toEqual(['demo_parent.tag', 'demo_child.owner']);
    expect(withoutGoneOptionalByKeys(REQUIRED, FULL, s)).toEqual(FULL);
    const goneType = changed((x) => {
      x.types = x.types.filter((t) => t.key !== 'demo_child');
    });
    expect(staleKeysByKeys(SPEC, FULL, goneType)).toEqual(['demo_child']);
  });
});
