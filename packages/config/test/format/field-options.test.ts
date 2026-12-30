// The field types `multiReference` and `attachment` and the field options `unique`, `onDelete`
// and `autoNumber` in the configuration format (design part 03, 4.8; configuration.md §2.3,
// §3.6, §4.2): accepted, passed on, checked by the schema rule, and absent from every existing
// document.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readTemplate, templateFolders } from '../../../../tools/seed/templates.mjs';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigStack,
  effectiveConfig,
  parseConfigDoc,
  resolveConfig,
  stackIssues,
  toSchemaView,
} from '../../src/index.ts';
import {
  FIXTURES,
  fixture,
  type TemplateFixture,
  type TenantFixture,
} from '../contract/helpers.ts';

const id = (n: string) => `0190f300-0000-7000-8000-${n.padStart(12, '0')}`;
const TEMPLATE = id('f00');
const TYPE = id('100');
const OTHER = id('200');
const name = (en: string) => ({ en });

const recordType = (n: string, key: string) => ({
  id: id(n),
  kind: 'record_type',
  key,
  rev: 1,
  body: { name: name(key), pluralName: name(`${key}s`), storage: 'json' },
});
const field = (n: string, key: string, body: Record<string, unknown>) => ({
  id: id(n),
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, name: name(key), order: Number.parseInt(n, 16), ...body },
});
/** A template of the two types and the given fields, on its own. */
const stackOf = (...fields: unknown[]): ConfigStack => ({
  layers: [
    {
      templateId: TEMPLATE,
      version: 1,
      doc: {
        schemaVersion: 1,
        objects: [recordType('100', 'deal'), recordType('200', 'contact'), ...fields],
      } as ConfigDoc,
    },
  ],
  doc: { schemaVersion: 1, objects: [] },
});
const issuesOf = (...fields: unknown[]) => stackIssues(stackOf(...fields));
const shapeIssues = (...fields: unknown[]) => {
  try {
    parseConfigDoc({ schemaVersion: 1, objects: [recordType('100', 'deal'), ...fields] });
    return [];
  } catch (e) {
    if (!(e instanceof ConfigFormatError)) throw e;
    return e.issues.map((i) => ({ path: i.path, code: i.code }));
  }
};
const at = (n: string, code: string) => ({ path: `objects.${id(n)}`, code });

describe('fieldBodySchema (§2.3)', () => {
  it('accepts the two types and the three options', () => {
    expect(
      shapeIssues(
        field('301', 'contacts', {
          type: 'multiReference',
          targetTypeId: OTHER,
          onDelete: 'block',
        }),
        field('302', 'files', { type: 'attachment' }),
        field('303', 'code', { type: 'text', unique: true }),
        field('304', 'number', { type: 'text', autoNumber: { prefix: 'INV-', digits: 6 } }),
        field('305', 'plain', { type: 'text', autoNumber: {} }),
      ),
    ).toEqual([]);
  });

  it.each([
    ['unique that is no boolean', { type: 'text', unique: 'yes' }],
    ['an unknown onDelete', { type: 'reference', onDelete: 'restrict' }],
    ['an autoNumber with another member', { type: 'text', autoNumber: { start: 5 } }],
    ['a prefix of 21 characters', { type: 'text', autoNumber: { prefix: 'x'.repeat(21) } }],
    ['digits 0', { type: 'text', autoNumber: { digits: 0 } }],
    ['digits 13', { type: 'text', autoNumber: { digits: 13 } }],
    ['digits 2.5', { type: 'text', autoNumber: { digits: 2.5 } }],
    ['autoNumber that is no object', { type: 'text', autoNumber: true }],
    ['an unknown type', { type: 'files' }],
  ])('refuses %s as invalid_shape', (_what, body) => {
    expect(shapeIssues(field('301', 'f', body))).toEqual([at('301', 'invalid_shape')]);
  });
});

describe('toSchemaView (§3.6)', () => {
  it('passes the three options on, and leaves them out where they are absent', () => {
    const stack = stackOf(
      field('301', 'contacts', {
        type: 'multiReference',
        targetTypeId: OTHER,
        onDelete: 'cascade',
      }),
      field('302', 'code', { type: 'text', unique: true, required: true }),
      field('303', 'number', { type: 'text', autoNumber: { prefix: 'D-', digits: 4 } }),
      field('304', 'files', { type: 'attachment' }),
    );
    const view = toSchemaView(effectiveConfig(stack));
    const deal = view.types.find((t) => t.id === TYPE);
    expect(deal?.fields).toEqual([
      {
        id: id('301'),
        key: 'contacts',
        type: 'multiReference',
        targetTypeId: OTHER,
        onDelete: 'cascade',
      },
      { id: id('302'), key: 'code', type: 'text', required: true, unique: true },
      { id: id('303'), key: 'number', type: 'text', autoNumber: { prefix: 'D-', digits: 4 } },
      { id: id('304'), key: 'files', type: 'attachment' },
    ]);
    expect(stackIssues(stack)).toEqual([]);
  });

  it('resolveConfig carries the options to the client (ResolvedField)', () => {
    const stack = stackOf(
      field('301', 'contacts', { type: 'multiReference', targetTypeId: OTHER, onDelete: 'block' }),
      field('302', 'number', { type: 'text', autoNumber: { digits: 3 }, unique: false }),
      {
        id: id('400'),
        kind: 'role',
        key: 'reader',
        rev: 1,
        body: { name: name('Reader'), grants: {}, rules: { [TYPE]: { read: { allow: true } } } },
      },
    );
    const resolved = resolveConfig({ ...stack, features: [] }, [id('400')], { id: id('900') });
    const deal = resolved.recordTypes.find((t) => t.id === TYPE);
    const byKey = new Map((deal?.fields ?? []).map((f) => [f.key, f]));
    expect(byKey.get('contacts')).toMatchObject({ type: 'multiReference', onDelete: 'block' });
    expect(byKey.get('number')).toMatchObject({ autoNumber: { digits: 3 }, unique: false });
  });
});

describe('stackIssues (§4.2)', () => {
  it('reports invalid_target for a multiReference without a live target', () => {
    expect(issuesOf(field('301', 'a', { type: 'multiReference' }))).toEqual([
      at('301', 'invalid_target'),
    ]);
    expect(
      issuesOf(field('301', 'a', { type: 'multiReference', targetTypeId: id('999') })),
    ).toEqual([at('301', 'invalid_target')]);
    expect(issuesOf(field('301', 'a', { type: 'attachment', targetTypeId: OTHER }))).toEqual([
      at('301', 'invalid_target'),
    ]);
  });

  it.each([
    ['unique on a long text', { type: 'longText', unique: true }],
    ['unique on a multiReference', { type: 'multiReference', targetTypeId: OTHER, unique: true }],
    ['unique with autoNumber', { type: 'text', unique: true, autoNumber: {} }],
    ['autoNumber on a number', { type: 'number', autoNumber: { digits: 4 } }],
    ['a prefix outside the allowed characters', { type: 'text', autoNumber: { prefix: 'Nr#' } }],
    ['onDelete on a text', { type: 'text', onDelete: 'clear' }],
    ['onDelete on an attachment', { type: 'attachment', onDelete: 'cascade' }],
  ])('reports invalid_setting for %s', (_what, body) => {
    expect(issuesOf(field('301', 'a', body))).toEqual([at('301', 'invalid_setting')]);
  });

  it.each([
    ['unique on a reference', { type: 'reference', targetTypeId: OTHER, unique: true }],
    ['onDelete on a reference', { type: 'reference', targetTypeId: OTHER, onDelete: 'block' }],
    [
      'onDelete on a multiReference',
      { type: 'multiReference', targetTypeId: OTHER, onDelete: 'clear' },
    ],
    ['autoNumber on a text', { type: 'text', autoNumber: { prefix: 'A b_c./-9', digits: 12 } }],
  ])('accepts %s', (_what, body) => {
    expect(issuesOf(field('301', 'a', body))).toEqual([]);
  });
});

// ---------- no existing document changes meaning ----------

const fixtureNames = readdirSync(new URL('v1/', FIXTURES))
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));
type Fixture = Partial<TemplateFixture & TenantFixture>;
const load = (n: string) => fixture<Fixture>(n);

function fixtureStack(n: string): ConfigStack {
  const f = load(n);
  if (f.templateId !== undefined) {
    return {
      layers: [{ templateId: f.templateId, version: f.version as number, doc: f.doc as ConfigDoc }],
      doc: { schemaVersion: 1, objects: [] },
    };
  }
  const layers = (f.on ?? []).map((on) => {
    const layer = load(on.replace(/\.json$/, ''));
    return {
      templateId: layer.templateId as string,
      version: layer.version as number,
      doc: layer.doc as ConfigDoc,
    };
  });
  return { layers, doc: f.doc as ConfigDoc };
}

const templateStacks = templateFolders().map((folder: string) => {
  const t = readTemplate(folder);
  return [
    `template ${t.key}`,
    {
      layers: [{ templateId: t.templateId ?? TEMPLATE, version: 1, doc: t.doc }],
      doc: { schemaVersion: 1, objects: [] },
    } as ConfigStack,
  ] as const;
});
const stacks: (readonly [string, ConfigStack])[] = [
  ...fixtureNames.map((n) => [`fixture ${n}`, fixtureStack(n)] as const),
  ...templateStacks,
];

describe('existing documents', () => {
  it('include the fixtures and the crm template', () => {
    expect(fixtureNames.length).toBeGreaterThanOrEqual(8);
    expect(templateStacks.some(([n]) => n === 'template crm')).toBe(true);
    const fields = stacks.flatMap(([, s]) => toSchemaView(effectiveConfig(s)).types);
    expect(fields.flatMap((t) => t.fields).length).toBeGreaterThan(20);
  });

  // The delete rules a document sets on purpose: the CRM template's inbox types (step TINBS02,
  // design part 36, 4.2 and 13 L1). Every other field of every document has none.
  const DELETE_RULES: Record<string, Record<string, string>> = {
    'template crm': {
      '0190f200-0000-7000-8000-000000036111': 'block',
      '0190f200-0000-7000-8000-000000036201': 'cascade',
      // A quote line goes with its quote (step T10DS01, design part 10, 4.5).
      '0190f200-0000-7000-8000-000000011701': 'cascade',
      // An invoice's lines and tax rows go with it (step T15IS01b, design part 15, 3.2).
      '01a2a4c9-29a5-77a3-8120-f82fc5ea5637': 'cascade',
      '01a2a4c9-29a5-77b2-9337-ab8500da4e12': 'cascade',
      // The lines of a purchase order and of a goods receipt go with it (step T17OS04).
      '01a2c54f-6f86-7489-99ad-b52f55f80799': 'cascade',
      '01a2c54f-6f88-7446-8e66-b7c7fdcc0568': 'cascade',
      // An order that a goods receipt names is not deleted; a line of a draft receipt goes with the
      // order line it names (T17OS04).
      '01a2c54f-6f87-732a-a28d-bb0e360c9970': 'block',
      '01a2c54f-6f88-7448-ae70-cd2c52ace044': 'cascade',
    },
  };
  // The number patterns a document sets on purpose: the CRM quote's number (step T10DS01)
  // the invoice's (T15IS01b), and those of the purchase order and the goods receipt (T17OS04).
  // Every other field of every document has none.
  const AUTO_NUMBERS: Record<string, Record<string, unknown>> = {
    'template crm': {
      '0190f200-0000-7000-8000-000000011601': { pattern: 'Q-{YYYY}-{seq:4}' },
      // An invoice's number, taken when it is posted (step T15IS01b).
      '01a2a4c9-29a4-74a5-9104-b8db567a1f06': {
        pattern: 'INV-{FY}-{seq:6}',
        perFieldId: '01a2a4c9-29a4-74a8-8c4a-e8acf8545d5a',
        dateFieldId: '01a2a4c9-29a5-777e-b7a1-f03194161b72',
        at: 'post',
      },
      '01a2c54f-6f86-7478-a4eb-de3b1077b151': {
        pattern: 'PO-{FY}-{seq:6}',
        perFieldId: '01a2c54f-6f86-747a-b922-e80eca4dec36',
        dateFieldId: '01a2c54f-6f86-747c-8df0-33a40b3b5c33',
        at: 'post',
      },
      '01a2c54f-6f87-7327-bf91-e41327e909bd': {
        pattern: 'GR-{FY}-{seq:6}',
        perFieldId: '01a2c54f-6f87-7329-89de-5e497455a94f',
        dateFieldId: '01a2c54f-6f87-732c-914d-44be43ccadfa',
        at: 'post',
      },
    },
  };

  // The unique fields a document sets on purpose: the CRM product's code (step T15IS01a).
  // Every other field of every document has none.
  const UNIQUES: Record<string, string[]> = {
    'template crm': ['01a2a1e7-59bb-74c1-8970-95e2edf5a47b'],
  };

  // The fields of a newer type a document has on purpose: the CRM template's message
  // attachments (step TINB2S08b, autobuild/SPEC.md QINB.29). Every other field of every document
  // has none.
  const NEWER_TYPES: Record<string, Record<string, string>> = {
    'template crm': { '0190f200-0000-7000-8000-000000036215': 'attachment' },
  };

  it.each(stacks)(
    '%s: no issue, and no field carries a new option it does not set on purpose',
    (n, stack) => {
      expect(stackIssues(stack)).toEqual([]);
      const fields = toSchemaView(effectiveConfig(stack)).types.flatMap((t) => t.fields);
      const uniques = fields.filter((f) => f.unique !== undefined);
      expect(uniques.map((f) => [f.id, f.unique])).toEqual(
        (UNIQUES[n] ?? []).map((id) => [id, true]),
      );
      const newer = Object.fromEntries(
        fields
          .filter((f) => ['multiReference', 'attachment'].includes(f.type))
          .map((f) => [f.id, f.type]),
      );
      expect(newer).toEqual(NEWER_TYPES[n] ?? {});
      const numbers = Object.fromEntries(
        fields.filter((f) => f.autoNumber !== undefined).map((f) => [f.id, f.autoNumber]),
      );
      expect(numbers).toEqual(AUTO_NUMBERS[n] ?? {});
      const rules = Object.fromEntries(
        fields.filter((f) => f.onDelete !== undefined).map((f) => [f.id, f.onDelete]),
      );
      expect(rules).toEqual(DELETE_RULES[n] ?? {});
    },
  );
});
