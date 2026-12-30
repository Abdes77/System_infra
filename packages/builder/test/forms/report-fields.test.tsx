// The fields the pickers offer: a choice of the parameter bar only those with options, and an inner
// print block with "Through references" those of the record type the references reach.
import { type AnyBlockDefinition, createRegistry, registerStandardBlocks } from '@erp/blocks';
import { registerTemplateParts } from '@erp/blocks/template-parts';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { type FormLookups, SettingsForm } from '../../src';
import { TypeScopeProvider } from '../../src/forms/context.tsx';
import { lookupsOf } from '../../src/page-editor/lookups.ts';
import { button, byLabel, click, type Mounted, mount, setValue } from './helpers.tsx';

const registry = createRegistry();
registerStandardBlocks(registry);
registerTemplateParts(registry);

const uid = (n: number) => `0190a2c4-0000-7000-8000-${String(n).padStart(12, '0')}`;
const DEAL = uid(1);
const COMPANY = uid(2);
const PERSON = uid(3);
const AMOUNT = uid(11);
const STAGE = uid(12);
const TAGS = uid(13);
const CUSTOMER = uid(14);
const CITY = uid(21);
const CONTACT = uid(22);
const PHONE = uid(31);

const field = (fieldId: string, name: string, type: string, more = {}) => ({
  id: fieldId,
  type: type as never,
  name: { en: name },
  ...more,
});
const options = [{ id: 'a', label: { en: 'A' } }];

const lookups: FormLookups = {
  recordTypes: [
    {
      id: DEAL,
      name: { en: 'Deal' },
      fields: [
        field(AMOUNT, 'Amount', 'money'),
        field(STAGE, 'Stage', 'choice', { options }),
        field(TAGS, 'Tags', 'multiChoice', { options }),
        field(CUSTOMER, 'Customer', 'reference', { targetTypeId: COMPANY }),
      ],
    },
    {
      id: COMPANY,
      name: { en: 'Company' },
      fields: [
        field(CITY, 'City', 'text'),
        field(CONTACT, 'Contact', 'reference', { targetTypeId: PERSON }),
      ],
    },
    { id: PERSON, name: { en: 'Person' }, fields: [field(PHONE, 'Phone', 'phone')] },
  ],
  pages: [],
};

let view: Mounted;
afterEach(() => view?.unmount());

async function show(type: string, initial: Record<string, unknown>) {
  const def = registry.get(type) as AnyBlockDefinition;
  const seen: { value: Record<string, unknown>; valid: boolean }[] = [];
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
    <TypeScopeProvider value={DEAL}>
      <Harness />
    </TypeScopeProvider>,
  );
  return { host: view.host, seen, last: () => seen.at(-1) };
}

/** The options but "Choose…", which a select has while it may be empty. */
const offered = (select: Element | null) =>
  [...(select as HTMLSelectElement).options]
    .filter((o) => o.value !== '')
    .map((o) => o.textContent);
const all = (label: string) =>
  [...view.host.querySelectorAll(`[aria-label="${label}"]`)].filter((e) => e.tagName === 'SELECT');

describe('a choice of the parameter bar', () => {
  it('offers only fields with options', async () => {
    await show('report.params', {
      items: [{ kind: 'choice', var: 's', typeId: DEAL, fieldId: STAGE }],
    });
    expect(offered(byLabel(view.host, 'Field'))).toEqual(['Stage', 'Tags']);
  });

  it('keeps a stored field without options visible, to be replaced', async () => {
    const f = await show('report.params', {
      items: [{ kind: 'choice', var: 's', typeId: DEAL, fieldId: AMOUNT }],
    });
    expect(f.seen).toEqual([]);
    expect((byLabel(f.host, 'Field') as HTMLSelectElement).value).toBe(AMOUNT);
  });
});

describe('a print block with "Through references"', () => {
  const fieldSelect = () => all('Field')[0] as Element;
  const through = () => all('Through references (at most 2)');

  it('offers the fields of the type the references reach, step by step', async () => {
    const f = await show('print.field', { fieldId: AMOUNT, showLabel: true });
    expect(offered(fieldSelect())).toContain('Amount');
    await click(button(f.host, 'Add'));
    // The first step offers the references of the template's type, and is one of them.
    expect(offered(through()[0] as Element)).toEqual(['Customer']);
    expect(f.last()?.value.via).toEqual([CUSTOMER]);
    // The field chosen before is no field of the type now reached: it says so.
    expect(offered(fieldSelect())).toEqual([`${AMOUNT} (not found)`, 'City', 'Contact']);
    await setValue(fieldSelect(), CITY);
    expect(f.last()).toEqual({
      value: { fieldId: CITY, via: [CUSTOMER], showLabel: true },
      valid: true,
    });

    await click(button(f.host, 'Add'));
    expect(offered(through()[1] as Element)).toEqual(['Contact']);
    await setValue(fieldSelect(), PHONE);
    expect(f.last()?.value).toEqual({
      fieldId: PHONE,
      via: [CUSTOMER, CONTACT],
      showLabel: true,
    });
    // Two steps at most.
    expect((button(f.host, 'Add') as HTMLButtonElement).disabled).toBe(true);

    // With no step left the member goes.
    await click(button(f.host, 'Remove item 2'));
    await click(button(f.host, 'Remove item 1'));
    expect(f.last()?.value).toEqual({ fieldId: PHONE, showLabel: true });
  });

  it('does the same for each field of a list of fields, and opens it unchanged', async () => {
    const f = await show('print.fields', {
      fields: [{ fieldId: STAGE }, { fieldId: CITY, via: [CUSTOMER] }],
      columns: 1,
    });
    expect(f.seen).toEqual([]);
    const [own, reached] = all('Field');
    expect(offered(own as Element)).toContain('Stage');
    expect(offered(reached as Element)).toEqual(['City', 'Contact']);
  });
});

describe('the lookups of the draft', () => {
  it('say where a reference points', () => {
    const [type] = lookupsOf([
      { id: DEAL, kind: 'record_type', key: 'd', rev: 1, body: { name: { en: 'D' } } },
      {
        id: CUSTOMER,
        kind: 'field',
        key: 'c',
        rev: 1,
        body: {
          typeId: DEAL,
          type: 'reference',
          name: { en: 'C' },
          order: 1,
          targetTypeId: COMPANY,
        },
      },
    ] as never).recordTypes;
    expect(type?.fields[0]?.targetTypeId).toBe(COMPANY);
  });
});
