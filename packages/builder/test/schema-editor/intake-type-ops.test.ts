// `setupOps` of packages/server/src/intake-setup/ops.ts makes types, fields and options for imported
// data by the rules of this editor. Both sides read the expected operations of one file, and neither
// writes it: here they are made with the editor's own functions, one call after the other. When a
// rule of the editor changes on purpose, change `setupOps` and the file with it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyOps,
  type ConfigDoc,
  type ConfigLayer,
  DEFAULT_CONFIG_LIMITS,
  type DraftOp,
  effectiveConfig,
  type FieldBody,
  type FieldOption,
  type LiveObject,
  type LocalizedText,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import {
  addFieldOps,
  addTypeOps,
  draftOf,
  emptyDraft,
  freeKey,
  slug,
  type TypeView,
  typesOf,
  updateFieldOps,
} from '../../src/schema-editor/model.ts';

type Ref = { typeId: string } | { newType: string };
interface Option {
  key: string;
  label: string;
}
interface Item {
  key: string;
  kind: 'type' | 'field' | 'options';
  label: string;
  objectId: string;
  optionIds?: Record<string, string>;
  choice: 'create' | 'map';
  mapTo?: string;
}
interface Case {
  name: string;
  layer: { id: string; doc: ConfigDoc };
  doc: ConfigDoc;
  wishes: {
    language: string;
    types: { key: string; pluralLabel: string }[];
    fields: {
      key: string;
      owner: Ref;
      type: FieldBody['type'];
      options?: Option[];
      target?: Ref;
    }[];
    options: { key: string; typeId: string; fieldId: string; options: Option[] }[];
  };
  items: Item[];
}
// `pnpm test` runs from the repository root.
const FILE = join(process.cwd(), 'packages/server/test/intake-setup/type-ops.expected.json');
const { names, keys, cases, several } = JSON.parse(readFileSync(FILE, 'utf8')) as {
  names: { label: string; slug: string }[];
  keys: { base: string; id: string; taken: string[]; key: string }[];
  cases: (Case & { ops: DraftOp[] })[];
  several: (Case & { objects: LiveObject[] })[];
};

const found = <T>(x: T | undefined, what: string): T => x ?? expect.fail(`no ${what}`);

/** A person working through the items in the editor: each call sees what the ones before it did. */
class Editor {
  readonly ops: DraftOp[] = [];
  private doc: ConfigDoc;
  private readonly layers: ConfigLayer[];

  constructor(private readonly c: Case) {
    this.doc = c.doc;
    this.layers = [{ templateId: c.layer.id, version: 1, doc: c.layer.doc }];
    for (const item of c.items) this.send(this.opsOf(item));
  }

  get objects(): LiveObject[] {
    return effectiveConfig({ layers: this.layers, doc: this.doc }).objects;
  }

  private send(ops: DraftOp[]): void {
    this.ops.push(...ops);
    const { c, layers, doc } = this;
    this.doc = applyOps(
      { owner: 'tenant', patches: true, layers, base: c.doc, doc, limits: DEFAULT_CONFIG_LIMITS },
      ops,
    );
  }

  private text(label: string): LocalizedText {
    return { en: label, [this.c.wishes.language]: label };
  }

  /** The key without its prefix, as the form of the editor holds it. */
  private shortKey(item: Item, taken: string[]): string {
    return freeKey(`x_${slug(item.label)}`, item.objectId, new Set(taken)).slice(2);
  }

  private type(id: string): TypeView {
    const own = new Set(this.doc.objects.map((o) => o.id));
    return found(
      typesOf(this.objects, own).find((t) => t.id === id),
      `type ${id}`,
    );
  }

  private typeId(ref: Ref): string {
    if ('typeId' in ref) return ref.typeId;
    return found(
      this.c.items.find((i) => i.key === `type:${ref.newType}`),
      `item of ${ref.newType}`,
    ).objectId;
  }

  private options(item: Item, wished: Option[] = []): FieldOption[] {
    return wished.map(({ key, label }) => ({
      id: found(item.optionIds?.[key], `id of ${key}`),
      label: this.text(label),
    }));
  }

  /** Adds the options the field does not have yet, after its own. */
  private extend(typeId: string, fieldId: string, options: FieldOption[]): DraftOp[] {
    const type = this.type(typeId);
    const field = found(
      type.fields.find((f) => f.id === fieldId),
      `field ${fieldId}`,
    );
    const draft = draftOf(field.key, field.body);
    const has = new Set(draft.options.map((o) => o.id));
    const all = [...draft.options, ...options.filter((o) => !has.has(o.id))];
    return updateFieldOps(type, field, { ...draft, options: all });
  }

  private opsOf(item: Item): DraftOp[] {
    const { types, fields, options } = this.c.wishes;
    if (item.kind === 'type') {
      const wish = found(
        types.find((t) => `type:${t.key}` === item.key),
        item.key,
      );
      const roles = this.objects.filter((o) => o.kind === 'role');
      const taken = this.objects.flatMap((o) => (o.kind === 'record_type' ? [o.key] : []));
      return addTypeOps(
        {
          id: item.objectId,
          shortKey: this.shortKey(item, taken),
          name: this.text(item.label),
          pluralName: this.text(wish.pluralLabel),
        },
        roles,
      );
    }
    if (item.kind === 'options') {
      const wish = found(
        options.find((o) => `options:${o.key}` === item.key),
        item.key,
      );
      return this.extend(wish.typeId, wish.fieldId, this.options(item, wish.options));
    }
    const wish = found(
      fields.find(({ key, owner }) => {
        const of = 'typeId' in owner ? owner.typeId : `new:${owner.newType}`;
        return `field:${of}:${key}` === item.key;
      }),
      item.key,
    );
    const typeId = this.typeId(wish.owner);
    const wished = this.options(item, wish.options);
    if (item.choice === 'map') return this.extend(typeId, found(item.mapTo, 'mapTo'), wished);
    const type = this.type(typeId);
    const taken = type.fields.map((f) => f.key);
    return addFieldOps(type, item.objectId, {
      ...emptyDraft(wish.type),
      shortKey: this.shortKey(item, taken),
      name: this.text(item.label),
      options: wished,
      targetTypeId: wish.target ? this.typeId(wish.target) : '',
    });
  }
}

describe('the expected operations of an import set-up', () => {
  it('hold the keys the editor makes', () => {
    for (const { label, slug: expected } of names) expect(slug(label), label).toBe(expected);
    for (const { base, id, taken, key } of keys)
      expect(freeKey(base, id, new Set(taken))).toBe(key);
  });

  it.each(cases)('are those of the editor: $name', (c) => {
    expect(new Editor(c).ops).toEqual(c.ops);
  });

  it.each(several)('lead to the same configuration: $name', (c) => {
    expect(new Editor(c).objects).toEqual(c.objects);
  });
});
