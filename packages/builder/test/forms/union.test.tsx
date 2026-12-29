// The widget of a union whose branches one member tells apart (`report.params`, `print.image`):
// every kind is set by hand, a change of kind keeps what both have, stored settings open as they are.
import {
  type AnyBlockDefinition,
  createRegistry,
  defineBlock,
  registerStandardBlocks,
  settingsJsonSchema,
} from '@erp/blocks';
import { registerTemplateParts } from '@erp/blocks/template-parts';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { SettingsForm } from '../../src';
import { TypeScopeProvider } from '../../src/forms/context.tsx';
import { defaultValueOf, type Schema, unionOf, widgetOf } from '../../src/forms/schema.ts';
import {
  button,
  byLabel,
  click,
  labels,
  lookups,
  type Mounted,
  mount,
  OTHER_TYPE,
  STATUS,
  setValue,
  TITLE,
  TYPE,
} from './helpers.tsx';

type Settings = Record<string, unknown>;

const registry = createRegistry();
registerStandardBlocks(registry);
registerTemplateParts(registry);
const params = registry.get('report.params') as AnyBlockDefinition;
const image = registry.get('print.image') as AnyBlockDefinition;
const barcode = registry.get('print.barcode') as AnyBlockDefinition;

/** A block of the test's own: only its settings schema matters to the form. */
const block = (settings: z.ZodType): AnyBlockDefinition =>
  defineBlock({
    type: 'demo',
    version: 1,
    feature: params.feature,
    settings,
    migrate: (s) => s as never,
    component: async () => ({ default: () => null }),
  });

let view: Mounted;
afterEach(() => view?.unmount());

/** The form with its state held by a parent; `last` is what it handed on, `changes` how often. */
async function show(def: AnyBlockDefinition, initial: Settings, template?: string) {
  const seen: { value: Settings; valid: boolean }[] = [];
  function Harness() {
    const [value, setState] = useState(initial);
    return (
      <SettingsForm
        def={def}
        value={value}
        lookups={lookups}
        onChange={(v, { valid }) => {
          seen.push({ value: v, valid });
          setState(v);
        }}
      />
    );
  }
  view = mount();
  await view.render(
    <TypeScopeProvider value={template}>
      <Harness />
    </TypeScopeProvider>,
  );
  return {
    host: view.host,
    seen,
    last: () => seen.at(-1),
    item: () => (seen.at(-1)?.value.items as Settings[] | undefined)?.[0],
    set: (label: string, value: string) => setValue(byLabel(view.host, label), value),
  };
}

const optionsOf = (label: string) =>
  [...(byLabel(view.host, label) as HTMLSelectElement).options].map((o) => o.textContent);
const fallback = () => view.host.querySelector('[data-slot="unsupported-schema"]');
const PERIOD = { kind: 'period', fromVar: 'from', toVar: 'to', initial: 'thisMonth' };

describe('report.params', () => {
  it('sets an item of each kind by hand, from a new one', async () => {
    const f = await show(params, { items: [] });
    await click(button(f.host, 'Add'));
    expect(fallback()).toBeNull();
    expect(optionsOf('Kind')).toEqual(['Period', 'Record', 'Choice', 'Person', 'Text', 'Number']);
    expect(f.item()).toEqual({ kind: 'period', fromVar: '', toVar: '', initial: 'thisMonth' });

    expect(optionsOf('Initial period')).toContain('Last 12 months');
    await f.set('From variable', 'from');
    await f.set('To variable', 'to');
    await f.set('Initial period', 'lastYear');
    expect(f.item()).toEqual({ ...PERIOD, initial: 'lastYear' });
    expect(f.last()?.valid).toBe(true);

    await f.set('Kind', 'record');
    await f.set('Variable', 'customer');
    await f.set('Record type', OTHER_TYPE);
    expect(f.item()).toEqual({ kind: 'record', var: 'customer', typeId: OTHER_TYPE });
    expect(f.last()?.valid).toBe(true);

    await f.set('Kind', 'choice');
    await f.set('Record type', TYPE);
    await f.set('Field', STATUS);
    await f.set('Variable', 'status');
    expect(f.item()).toEqual({ kind: 'choice', var: 'status', typeId: TYPE, fieldId: STATUS });
    expect(f.last()?.valid).toBe(true);

    for (const kind of ['user', 'text', 'number']) {
      await f.set('Kind', kind);
      await f.set('Variable', `the_${kind}`);
      expect(f.item()).toEqual({ kind, var: `the_${kind}` });
      expect(f.last()?.valid).toBe(true);
    }
  });

  it('shows the fields of the chosen kind only, and the kind once', async () => {
    const f = await show(params, { items: [PERIOD] });
    // Without the list's own name and the language of the label's row.
    const of = () => labels(f.host).filter((l) => l !== 'Parameters' && l !== 'en');
    expect(of()).toEqual(['Kind', 'From variable', 'To variable', 'Label', 'Initial period']);
    await f.set('Kind', 'user');
    expect(of()).toEqual(['Kind', 'Variable', 'Label']);
  });

  it('keeps the members both kinds have, and drops the others', async () => {
    const label = { en: 'State', de: 'Status' };
    const f = await show(params, {
      items: [{ kind: 'choice', var: 'status', typeId: TYPE, fieldId: STATUS, label }],
    });
    await f.set('Kind', 'record');
    expect(f.item()).toEqual({ kind: 'record', var: 'status', typeId: TYPE, label });
    await f.set('Kind', 'text');
    expect(f.item()).toEqual({ kind: 'text', var: 'status', label });
    // Text and number are one branch.
    await f.set('Kind', 'number');
    expect(f.item()).toEqual({ kind: 'number', var: 'status', label });
    await f.set('Kind', 'period');
    expect(f.item()).toEqual({
      kind: 'period',
      fromVar: '',
      toVar: '',
      initial: 'thisMonth',
      label,
    });
    expect(f.last()?.valid).toBe(false);
  });

  it('changes one item and leaves its neighbours', async () => {
    const text = { kind: 'text', var: 'q' };
    const f = await show(params, { items: [text, PERIOD] });
    const kinds = [...f.host.querySelectorAll('label')].filter((l) => l.textContent === 'Kind');
    expect(kinds).toHaveLength(2);
    await setValue(f.host.querySelector(`[id="${kinds[0]?.htmlFor}"]`), 'user');
    expect(f.last()?.value.items).toEqual([{ kind: 'user', var: 'q' }, PERIOD]);
  });

  it('opens stored settings unchanged', async () => {
    const items = [
      { ...PERIOD, label: { en: 'When' } },
      { kind: 'record', var: 'customer', typeId: OTHER_TYPE },
      { kind: 'choice', var: 'status', typeId: TYPE, fieldId: STATUS },
      { kind: 'user', var: 'who' },
      { kind: 'text', var: 'q' },
      { kind: 'number', var: 'n' },
    ];
    const f = await show(params, { items });
    expect(f.seen).toEqual([]);
    const kinds = [...f.host.querySelectorAll('label')]
      .filter((l) => l.textContent === 'Kind')
      .map((l) => (f.host.querySelector(`[id="${l.htmlFor}"]`) as HTMLSelectElement).value);
    expect(kinds).toEqual(items.map((i) => i.kind));
    expect((byLabel(f.host, 'Field') as HTMLSelectElement).value).toBe(STATUS);
    expect(f.host.querySelector('[data-slot="field-errors"]')).toBeNull();
  });

  it('keeps a stored kind it does not know visible, and what stands beside it', async () => {
    const f = await show(params, { items: [{ kind: 'colour', var: 'c' }] });
    expect(f.seen).toEqual([]);
    expect(optionsOf('Kind')[0]).toBe('colour (not found)');
    const kind = byLabel(f.host, 'Kind') as HTMLSelectElement;
    expect(kind.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(kind.getAttribute('aria-describedby') ?? '')).not.toBeNull();
    await f.set('Kind', 'text');
    expect(f.item()).toEqual({ kind: 'text', var: 'c' });
    expect(optionsOf('Kind')).toHaveLength(6);
  });

  it('shows the error of a member beside it', async () => {
    const f = await show(params, { items: [{ kind: 'text', var: 'q' }] });
    await f.set('Variable', '1 no');
    const row = byLabel(f.host, 'Variable')?.closest('[data-slot="settings-row"]');
    expect(row?.querySelector('[data-slot="field-errors"]')).not.toBeNull();
    expect(f.last()?.valid).toBe(false);
  });
});

describe('print.image', () => {
  it('sets the logo and an attachment field', async () => {
    const f = await show(image, { source: { kind: 'logo' }, widthMm: 40 }, TYPE);
    expect(fallback()).toBeNull();
    expect(labels(f.host).slice(0, 2)).toEqual(['Image', 'Image']);
    expect(optionsOf('Image')).toEqual(['Logo', 'Image of the record']);
    await f.set('Image', 'field');
    expect(f.last()?.value).toEqual({
      source: { kind: 'field', fieldId: '', index: 0 },
      widthMm: 40,
    });
    await f.set('Which file (0 is the first)', '2');
    // The union names no record type: the fields are those of the template around the form.
    await f.set('Attachment field', TITLE);
    expect(f.last()).toEqual({
      value: { source: { kind: 'field', fieldId: TITLE, index: 2 }, widthMm: 40 },
      valid: true,
    });
    await f.set('Image', 'logo');
    expect(f.last()).toEqual({ value: { source: { kind: 'logo' }, widthMm: 40 }, valid: true });
  });

  it('opens a stored field unchanged', async () => {
    const f = await show(image, { source: { kind: 'field', fieldId: TITLE, index: 1 } }, TYPE);
    expect(f.seen).toEqual([]);
    expect((byLabel(f.host, 'Attachment field') as HTMLSelectElement).value).toBe(TITLE);
    expect((byLabel(f.host, 'Which file (0 is the first)') as HTMLInputElement).value).toBe('1');
  });
});

describe('print.barcode', () => {
  it('keeps the operand editor', async () => {
    const f = await show(barcode, { format: 'qr', source: { text: 'hello' } });
    expect(f.host.querySelectorAll('[data-slot="operand-editor"]')).toHaveLength(1);
    expect(fallback()).toBeNull();
    expect(optionsOf('Kind')).toEqual(['Field', 'Formula', 'Text']);
    await f.set('Kind', 'formula');
    expect(f.last()?.value.source).toEqual({ formula: '' });
  });
});

describe('which unions get the widget', () => {
  const source = (schema: z.ZodType) =>
    (settingsJsonSchema(block(z.object({ s: schema }))) as { properties: { s: Schema } }).properties
      .s;
  const a = z.object({ kind: z.literal('a'), n: z.number() });

  it('an optional one can be left out again', async () => {
    const b = z.object({ kind: z.literal('b'), n: z.string() });
    const f = await show(block(z.object({ s: z.union([a, b]).optional() })), {});
    expect(optionsOf('kind')).toEqual(['None', 'a', 'b']);
    await f.set('kind', 'a');
    expect(f.last()).toEqual({ value: { s: { kind: 'a', n: 0 } }, valid: true });
    // A number does not become a text: a member of another widget starts anew.
    await f.set('kind', 'b');
    expect(f.last()).toEqual({ value: { s: { kind: 'b', n: '' } }, valid: true });
    await f.set('kind', '');
    expect(f.last()).toEqual({ value: {}, valid: true });
  });

  it('finds the naming member wherever it stands, and starts with the first kind', () => {
    const schema = source(
      z.union([
        z.object({ same: z.literal('x'), does: z.literal('go') }),
        z.object({ same: z.literal('x'), does: z.enum(['stop', 'wait']) }),
      ]),
    );
    expect(widgetOf(schema)).toBe('union');
    expect(unionOf(schema)).toMatchObject({
      by: 'does',
      kinds: [{ kind: 'go' }, { kind: 'stop' }, { kind: 'wait' }],
    });
    expect(defaultValueOf(schema)).toMatchObject({ does: 'go' });
  });

  it('anything else stays as it was', () => {
    const two = (b: z.ZodType) => widgetOf(source(z.union([a, b])));
    expect(two(z.object({ kind: z.literal('b'), n: z.number() }))).toBe('union');
    expect(two(z.object({ kind: z.literal('a'), m: z.number() })), 'a text twice').toBe('json');
    expect(two(z.object({ kind: z.string(), m: z.number() })), 'any text').toBe('json');
    expect(two(z.object({ kind: z.literal(2), m: z.number() })), 'a number').toBe('json');
    expect(two(z.object({ sort: z.literal('b'), m: z.number() })), 'another name').toBe('json');
    expect(two(z.string()), 'not an object').toBe('json');
    expect(widgetOf(source(z.union([z.string(), z.number()])))).toBe('json');
    const one = z.union([z.object({ value: z.string() }), z.object({ var: z.string() })]);
    expect(widgetOf(source(one))).toBe('operand');
  });
});
