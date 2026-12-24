// The thirteen inner print blocks for the builder: registered from their settings halves, labelled
// for the settings form, and each drawn as one line that names nothing a person may not see.
import { readFileSync } from 'node:fs';
import type { BlockNode, ResolvedRecordType } from '@erp/config';
import { printBlockSettings } from '@erp/print/blocks/settings';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { BlockBoundary, BlockRuntimeContext, createRegistry, settingsJsonSchema } from '../../src';
import { registerTemplateParts, summary } from '../../src/template-parts';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { documentRuntime } from '../document/helpers.tsx';

const catalog = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as Record<
  string,
  unknown
>;
const registry = createRegistry();
registerTemplateParts(registry);

const id = (n: number) => `0190a2c4-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const ITEM = id(1);
const LINE = id(2);
const AMOUNT = id(3);
const CUSTOMER = id(4);
const NAME = id(5);
/** A field the person does not see: it is in no type of theirs. */
const SECRET = id(9);

const TYPES = [
  {
    id: ITEM,
    name: { en: 'Item' },
    fields: [
      { id: AMOUNT, name: { en: 'Amount', de: 'Betrag' } },
      { id: CUSTOMER, name: { en: 'Customer' } },
      { id: NAME, name: { en: 'Name' } },
    ],
  },
  { id: LINE, name: { en: 'Order line' }, fields: [] },
] as unknown as ResolvedRecordType[];

const line = (type: string, settings: unknown, types = TYPES) =>
  summary(type, settings, types, 'en');

describe('the registered parts', () => {
  it('are the thirteen inner blocks, each with the settings of its half', () => {
    const halves = printBlockSettings.filter(
      (h) => h.type !== 'print.document' && h.type !== 'email.document',
    );
    expect(halves).toHaveLength(13);
    expect(registry.list().map((d) => d.type)).toEqual(halves.map((h) => h.type).sort());
    for (const half of halves) {
      const def = registry.get(half.type);
      expect(def?.settings).toBe(half.settings);
      expect([def?.version, def?.feature, def?.slots]).toEqual([
        half.version,
        half.feature,
        half.slots,
      ]);
    }
  });

  it('load one component lazily', async () => {
    for (const def of registry.list()) {
      expect(typeof (await def.component()).default).toBe('function');
    }
  });

  it('are labelled for the settings form, every setting with a catalog text', () => {
    const lookup = (key: string) => {
      const [ns, path] = key.split(':') as [string, string];
      let at: unknown = catalog[ns];
      const parts = path.split('.');
      for (const [i, part] of parts.entries()) {
        const here = at as Record<string, unknown> | undefined;
        const rest = parts.slice(i).join('.');
        if (here && Object.hasOwn(here, rest)) return here[rest];
        at = here?.[part];
      }
      return at;
    };
    type Schema = { properties?: Record<string, Schema>; [key: string]: unknown };
    const walk = (schema: Schema, path: string) => {
      for (const [name, prop] of Object.entries(schema.properties ?? {})) {
        expect(prop.title, `${path}.${name}`).toEqual(expect.any(String));
        expect(lookup(prop['x-label'] as string), `${path}.${name}`).toEqual(expect.any(String));
        walk(prop, `${path}.${name}`);
      }
      for (const key of ['items', 'anyOf', 'oneOf']) {
        for (const sub of [schema[key] ?? []].flat() as Schema[]) walk(sub, path);
      }
    };
    for (const def of registry.list()) walk(settingsJsonSchema(def), def.type);
  });
});

describe('the line of each part', () => {
  let view: Mounted;
  // The catalog is loaded by the contract helpers' i18n, which the lines read.
  beforeAll(() => {
    mount().unmount();
  });

  it('names what each prints', () => {
    expect(line('print.text', { text: { en: 'Sheet: {= x_title }\nsecond' } })).toBe(
      'Text: Sheet: … second',
    );
    expect(line('print.field', { fieldId: AMOUNT })).toBe('Field: Amount');
    expect(line('print.field', { via: [CUSTOMER], fieldId: NAME })).toBe('Field: Customer / Name');
    expect(line('print.value', { formula: 'x_amount * 2', label: { en: 'Twice' } })).toBe(
      'Value: Twice',
    );
    expect(line('print.value', { formula: 'x_amount * 2' })).toBe('Value');
    expect(line('print.fields', { fields: [{ fieldId: AMOUNT }, { fieldId: NAME }] })).toBe(
      'Fields: Amount, Name',
    );
    expect(line('print.lines', { typeId: LINE, columns: [] })).toBe('Lines: Order line');
    expect(
      line('print.totals', {
        rows: [{ fieldId: AMOUNT, label: { en: 'Sum' } }, { fieldId: NAME }, { formula: '1' }],
      }),
    ).toBe('Totals: Sum, Name');
    expect(line('print.image', { source: { kind: 'logo' } })).toBe('Image: Logo');
    expect(line('print.image', { source: { kind: 'field', fieldId: NAME, index: 0 } })).toBe(
      'Image: Name',
    );
    expect(line('print.barcode', { format: 'qr', source: { fieldId: NAME } })).toBe(
      'Barcode: QR code, Name',
    );
    expect(line('print.barcode', { format: 'code128', source: { text: 'AB 1' } })).toBe(
      'Barcode: Code 128, AB 1',
    );
    expect(line('print.barcode', { format: 'qr', source: { formula: 'x_title' } })).toBe(
      'Barcode: QR code',
    );
    expect(line('print.columns', { widths: [1, 2] })).toBe('Columns: 1 : 2');
    expect(line('print.divider', {})).toBe('Divider');
    expect(line('print.spacer', { mm: 10 })).toBe('Spacer: 10 mm');
    expect(line('print.pageBreak', {})).toBe('Page break');
    expect(line('print.pageNumber', { text: { en: 'Page {page}' } })).toBe(
      'Page number: Page {page}',
    );
    expect(line('print.pageNumber', {})).toBe('Page number');
  });

  it('speaks the language asked for, keeps signs as they are and cuts a long text', () => {
    expect(summary('print.field', { fieldId: AMOUNT }, TYPES, 'de')).toBe('Field: Betrag');
    expect(line('print.text', { text: { en: 'A & <B>' } })).toBe('Text: A & <B>');
    expect([...line('print.text', { text: { en: 'x'.repeat(500) } })]).toHaveLength(87);
  });

  it('gives only the name for what the person cannot see, whatever label the template has', () => {
    const none: [string, unknown][] = [
      ['print.field', { fieldId: SECRET, label: { en: 'Cost price' } }],
      ['print.field', { via: [SECRET], fieldId: NAME }],
      ['print.fields', { fields: [{ fieldId: SECRET }] }],
      ['print.lines', { typeId: SECRET }],
      ['print.totals', { rows: [{ fieldId: SECRET, label: { en: 'Cost price' } }] }],
      ['print.image', { source: { kind: 'field', fieldId: SECRET, index: 0 } }],
      ['print.barcode', { format: 'qr', source: { fieldId: SECRET } }],
    ];
    for (const [type, settings] of none) {
      expect(line(type, settings), type).not.toMatch(/:|Cost|0190/);
    }
    // Beside a seen field the hidden one is not counted.
    expect(line('print.fields', { fields: [{ fieldId: SECRET }, { fieldId: AMOUNT }] })).toBe(
      'Fields: Amount',
    );
  });

  describe('on the canvas', () => {
    beforeEach(() => {
      view = mount();
    });
    afterEach(() => view.unmount());

    const draw = async (
      type: string,
      settings: unknown,
      slots?: Record<string, React.ReactNode>,
    ) => {
      await registry.get(type)?.component();
      const rt = documentRuntime({ printing: false });
      rt.runtime.features = [...rt.runtime.features, 'print.templates'];
      const scope = rt.runtime.usePageScope();
      rt.runtime.usePageScope = () => ({ ...scope, recordTypes: TYPES });
      const block = { id: id(20), type, v: 1, settings } as BlockNode;
      await view.render(
        <BlockRuntimeContext.Provider value={rt.runtime}>
          <BlockBoundary registry={registry} node={block} {...(slots ? { slots } : {})} />
        </BlockRuntimeContext.Provider>,
      );
    };

    it('is one line', async () => {
      await draw('print.field', { fieldId: AMOUNT });
      expect(view.host.querySelector('[data-slot="template-part"]')?.textContent).toBe(
        'Field: Amount',
      );
      expect(view.host.querySelectorAll('p')).toHaveLength(1);
    });

    it('draws the hidden field by its name alone', async () => {
      await draw('print.field', { fieldId: SECRET, label: { en: 'Cost price' } });
      expect(view.host.textContent).toBe('Field');
      expect(view.host.innerHTML).not.toContain(SECRET);
    });

    it('keeps the columns of a column block, as wide as they are set', async () => {
      await draw(
        'print.columns',
        { widths: [1, 2] },
        { c1: <i>one</i>, c2: <i>two</i>, c3: <i>three</i> },
      );
      expect(view.host.textContent).toBe('Columns: 1 : 2onetwo');
      const columns = [
        ...view.host.querySelectorAll<HTMLElement>('[data-slot="template-part"] div > div'),
      ];
      expect(columns.map((c) => c.style.flex)).toEqual(['1 1 0px', '2 1 0px']);
    });
  });
});
