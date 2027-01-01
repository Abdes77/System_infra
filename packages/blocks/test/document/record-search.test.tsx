// The search for one record: what it asks, the keys of the listbox, and each state of the list.
import { Dialog, DialogContent, DialogTitle } from '@erp/ui';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BlockRuntimeContext } from '../../src';
import { RecordSearch } from '../../src/document/RecordSearch.tsx';
import { type Mounted, mount } from '../contract/helpers.tsx';
import { TYPE } from '../print-button/helpers.tsx';
import { documentRuntime, LABEL, type Row } from './helpers.tsx';

const id = (n: number) => `0190a2c4-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;
const ROWS: Row[] = [{ id: id(1), label: 'Item 1' }, { id: id(2), label: 'Item 2' }, { id: id(3) }];

let view: Mounted;
beforeEach(() => {
  view = mount();
});
afterEach(() => {
  view.unmount();
  document.body.innerHTML = '';
});

const onChange = vi.fn<(id: string | null) => void>();
function Harness({ rt, start }: { rt: ReturnType<typeof documentRuntime>; start: string | null }) {
  const [value, setValue] = useState(start);
  return (
    <BlockRuntimeContext.Provider value={rt.runtime}>
      <RecordSearch
        typeId={TYPE}
        recordTypes={rt.recordTypes}
        value={value}
        onChange={(next) => {
          onChange(next);
          setValue(next);
        }}
        label="Record"
      />
      <button type="button">after</button>
    </BlockRuntimeContext.Provider>
  );
}
async function show(options: Parameters<typeof documentRuntime>[0], start: string | null = null) {
  onChange.mockClear();
  const rt = documentRuntime({ rows: ROWS, ...options });
  await view.render(<Harness rt={rt} start={start} />);
  return rt;
}
const field = () => view.host.querySelector('input') as HTMLInputElement;
const list = () => view.host.querySelector('[role="listbox"]');
const options = () => [...view.host.querySelectorAll('[role="option"]')];
const marked = () =>
  document.getElementById(field().getAttribute('aria-activedescendant') ?? '')?.textContent;
async function key(name: string) {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
  await act(async () => {
    field().dispatchEvent(event);
  });
  return event;
}
async function type(text: string) {
  await act(async () => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    set?.call(field(), text);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const click = (el: Element | undefined | null) =>
  act(async () => {
    (el as HTMLElement).focus();
    (el as HTMLElement).click();
  });

describe('RecordSearch', () => {
  it('is a named combobox, closed at first', async () => {
    await show({});
    expect(view.host.querySelector('label')?.getAttribute('for')).toBe(field().id);
    expect(field().getAttribute('role')).toBe('combobox');
    expect(field().getAttribute('aria-expanded')).toBe('false');
    expect(list()).toBeNull();
  });

  it('asks for 20 rows, by the label field once something is typed', async () => {
    const rt = await show({});
    expect(rt.useRecords).toHaveBeenLastCalledWith({ typeId: TYPE, limit: 20 });
    await type(' Item ');
    expect(rt.useRecords).toHaveBeenLastCalledWith({
      typeId: TYPE,
      limit: 20,
      filter: {
        v: 1,
        root: { op: 'contains', left: { field: LABEL }, right: { value: 'Item' } },
      },
    });
    expect(field().getAttribute('aria-expanded')).toBe('true');
    expect(field().getAttribute('aria-controls')).toBe(list()?.id);
  });

  it('asks without a filter for a type whose label field the person does not see', async () => {
    const rt = await show({ labelField: false });
    await type('Item');
    expect(rt.useRecords).toHaveBeenLastCalledWith({ typeId: TYPE, limit: 20 });
  });

  it('never shows the id of a record without a name', async () => {
    await show({});
    await click(field());
    expect(options().map((o) => o.textContent)).toEqual([
      'Item 1',
      'Item 2',
      'Record without a name',
    ]);
  });

  it('moves with the arrows, round the ends, and chooses with Enter', async () => {
    await show({});
    await key('ArrowDown');
    expect(marked()).toBe('Item 1');
    await key('ArrowUp');
    expect(marked()).toBe('Record without a name');
    await key('ArrowDown');
    await key('ArrowDown');
    expect(marked()).toBe('Item 2');
    expect((await key('Enter')).defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(id(2));
    expect(field().value).toBe('Item 2');
    expect(list()).toBeNull();
    // Closed, Enter chooses nothing.
    expect((await key('Enter')).defaultPrevented).toBe(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('closes with Escape and shows the chosen record again', async () => {
    await show({}, id(1));
    await click(field());
    expect(options().map((o) => o.getAttribute('aria-selected'))).toEqual([
      'true',
      'false',
      'false',
    ]);
    await type('xyz');
    await key('Escape');
    expect(list()).toBeNull();
    expect(field().value).toBe('Item 1');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('in a dialog closes the list alone with Escape, and the next Escape closes the dialog', async () => {
    const rt = documentRuntime({ rows: ROWS });
    const onOpenChange = vi.fn();
    await view.render(
      <BlockRuntimeContext.Provider value={rt.runtime}>
        <Dialog open onOpenChange={onOpenChange}>
          <DialogContent showCloseButton={false} aria-describedby={undefined}>
            <DialogTitle>Attach</DialogTitle>
            <RecordSearch
              typeId={TYPE}
              recordTypes={rt.recordTypes}
              value={null}
              onChange={onChange}
              label="Record"
            />
          </DialogContent>
        </Dialog>
      </BlockRuntimeContext.Provider>,
    );
    const input = document.querySelector('[role="combobox"]') as HTMLInputElement;
    const pressEscape = () =>
      act(async () => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
        );
      });
    await click(input);
    expect(document.querySelector('[role="listbox"]')).not.toBeNull();
    await pressEscape();
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    await pressEscape();
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('closes when the focus goes on', async () => {
    await show({});
    await click(field());
    expect(list()).not.toBeNull();
    await click([...view.host.querySelectorAll('button')].at(-1));
    expect(list()).toBeNull();
  });

  it('says that it loads, that nothing matches and that there is more', async () => {
    const status = () => view.host.querySelector('[role="status"]')?.textContent;
    await show({ rows: [], records: { status: 'pending' } });
    await click(field());
    expect(status()).toBe('Loading…');
    await show({ rows: [] });
    expect(status()).toBe('No matches');
    expect(list()).toBeNull();
    await show({ records: { hasMore: true } });
    expect(status()).toBe('There are more records. Type a part of the name to find one.');
  });

  it('says that it failed and asks again', async () => {
    const rt = await show({ rows: [], records: { status: 'error' } });
    await click(field());
    expect(view.host.querySelector('[role="alert"]')?.textContent).toBe(
      'The records could not be loaded.',
    );
    await click([...view.host.querySelectorAll('button')].find((b) => /again/.test(b.textContent)));
    expect(rt.refetch).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(field());
    expect(view.host.querySelector('[role="alert"]')).not.toBeNull();
  });
});
