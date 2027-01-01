// The action editor: one of the actions with its parameters.
import type { Action } from '@erp/config';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ACTION_DOS, ActionEditor, FormLookupsProvider, newAction } from '../../src';
import {
  button,
  byLabel,
  click,
  lookups,
  type Mounted,
  mount,
  PAGE,
  PAGE_2,
  QTY,
  setValue,
  TITLE,
  TYPE,
} from './helpers.tsx';

let view: Mounted;
afterEach(() => view?.unmount());

function Harness({ initial, seen }: { initial: Action; seen: Action[] }) {
  const [value, set] = useState(initial);
  return (
    <FormLookupsProvider lookups={lookups}>
      <ActionEditor
        value={value}
        onChange={(a) => {
          seen.push(a);
          set(a);
        }}
      />
    </FormLookupsProvider>
  );
}

async function show(initial: Action) {
  const seen: Action[] = [];
  view = mount();
  await view.render(<Harness initial={initial} seen={seen} />);
  return seen;
}
const last = (seen: Action[]) => seen.at(-1) as Action;

describe('the action editor', () => {
  it('offers exactly the six actions when there is no workflow to run', async () => {
    await show(newAction('openPage'));
    const select = byLabel(view.host, 'Action') as HTMLSelectElement;
    expect([...select.options].map((o) => o.value)).toEqual(
      ACTION_DOS.filter((d) => d !== 'runWorkflow'),
    );
    expect(ACTION_DOS).toHaveLength(7);
  });

  it('openPage and openDrawer: a page and named parameters', async () => {
    const seen = await show(newAction('openPage'));
    await setValue(byLabel(view.host, 'Page'), PAGE_2);
    expect(last(seen)).toEqual({ do: 'openPage', pageId: PAGE_2 });
    await click(button(view.host, 'Add'));
    expect(last(seen)).toEqual({
      do: 'openPage',
      pageId: PAGE_2,
      params: { param1: { value: '' } },
    });
    await setValue(byLabel(view.host, 'Parameter name'), 'item');
    await setValue(byLabel(view.host, 'Kind'), 'var');
    await setValue(byLabel(view.host, 'Page variable'), 'page.item');
    expect(last(seen)).toEqual({
      do: 'openPage',
      pageId: PAGE_2,
      params: { item: { var: 'page.item' } },
    });
    await click(button(view.host, 'Remove item 1'));
    expect(last(seen)).toEqual({ do: 'openPage', pageId: PAGE_2 });
    await setValue(byLabel(view.host, 'Action'), 'openDrawer');
    expect(last(seen)).toEqual({ do: 'openDrawer', pageId: '' });
    await setValue(byLabel(view.host, 'Page'), PAGE);
    expect(last(seen)).toEqual({ do: 'openDrawer', pageId: PAGE });
  });

  it('openModal: a page and named parameters, offered as "open in a window"', async () => {
    const seen = await show(newAction('openPage'));
    const select = byLabel(view.host, 'Action') as HTMLSelectElement;
    const option = [...select.options].find((o) => o.value === 'openModal');
    expect(option?.textContent).toBe('Open a page in a window');
    await setValue(select, 'openModal');
    expect(last(seen)).toEqual({ do: 'openModal', pageId: '' });
    await setValue(byLabel(view.host, 'Page'), PAGE_2);
    await click(button(view.host, 'Add'));
    await setValue(byLabel(view.host, 'Parameter name'), 'item');
    await setValue(byLabel(view.host, 'Kind'), 'var');
    await setValue(byLabel(view.host, 'Page variable'), 'page.item');
    expect(last(seen)).toEqual({
      do: 'openModal',
      pageId: PAGE_2,
      params: { item: { var: 'page.item' } },
    });
  });

  it('createRecord: a record type and a value for each field', async () => {
    const seen = await show(newAction('createRecord'));
    await setValue(byLabel(view.host, 'Record type'), TYPE);
    await click(button(view.host, 'Add'));
    expect(last(seen)).toEqual({
      do: 'createRecord',
      typeId: TYPE,
      values: { [TITLE]: { value: '' } },
    });
    const inputs = view.host.querySelectorAll('[data-slot="operand-row"] input');
    await setValue(inputs[0], 'Hello');
    expect(last(seen)).toEqual({
      do: 'createRecord',
      typeId: TYPE,
      values: { [TITLE]: { value: 'Hello' } },
    });
    await click(button(view.host, 'Add'));
    expect(Object.keys((last(seen) as { values: object }).values)).toEqual([TITLE, QTY]);
    // A field is chosen once.
    const second = view.host.querySelectorAll<HTMLSelectElement>(
      '[data-slot="operand-row"] select[aria-label="Field"]',
    )[1] as HTMLSelectElement;
    expect([...second.options].map((o) => o.value)).not.toContain(TITLE);
  });

  it('updateRecord: also the id of the record, as an operand', async () => {
    const seen = await show(newAction('updateRecord'));
    await setValue(byLabel(view.host, 'Record type'), TYPE);
    await setValue(
      view.host.querySelector('[data-slot="action-editor"] select[aria-label="Kind"]'),
      'field',
    );
    await setValue(view.host.querySelector('input[aria-label="Field"]'), 'id');
    expect(last(seen)).toEqual({
      do: 'updateRecord',
      typeId: TYPE,
      id: { field: 'id' },
      values: {},
    });
  });

  it('setVariable: a name and a value, which may be a number or yes or no', async () => {
    const seen = await show(newAction('setVariable'));
    await setValue(byLabel(view.host, 'Variable'), 'tab');
    await setValue(byLabel(view.host, 'Type'), 'number');
    await setValue(view.host.querySelector('input[type="number"]'), '3');
    expect(last(seen)).toEqual({ do: 'setVariable', name: 'tab', value: { value: 3 } });
    await setValue(byLabel(view.host, 'Type'), 'boolean');
    await click(view.host.querySelector('[role="switch"]'));
    expect(last(seen)).toEqual({ do: 'setVariable', name: 'tab', value: { value: true } });
  });
});
