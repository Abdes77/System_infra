// `mountBlock`, the helper the block tests of TUI17 use: the existing block `text` drawn through
// the boundary in the real data layer; `button` and `list` for the events, the page's variables and
// the record types of the template.
import type { Expr } from '@erp/records/expr';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fakeApi, row } from './data/helpers.tsx';
import {
  fieldIdOf,
  type MountBlockOptions,
  type MountedBlock,
  mountBlock,
  templateRecordTypes,
  typeIdOf,
} from './mount-block.tsx';

let mounted: MountedBlock | undefined;
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const mount = async (over: Partial<MountBlockOptions> & { type: string }) => {
  mounted = await mountBlock({
    settings: {},
    api: fakeApi().api,
    features: ['core'],
    ...over,
  });
  return mounted;
};

const press = (el: Element | null) =>
  act(async () => {
    el?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });

describe('mountBlock', () => {
  it('draws the block `text`, already loaded, and takes it away again', async () => {
    const block = await mount({ type: 'text', settings: { text: { en: '# Hello' } } });
    expect(block.host.querySelector('[data-slot="text-block"] h2')?.textContent).toBe('Hello');
    expect(block.host.querySelector('[data-slot="block-loading"]')).toBeNull();
    expect(block.events).toEqual([]);
    await block.unmount();
    mounted = undefined;
    expect(block.host.isConnected).toBe(false);
  });

  it('draws nothing without the feature, whatever `me` says', async () => {
    const block = await mount({ type: 'text', settings: { text: { en: 'x' } }, features: [] });
    expect(block.host.textContent).toBe('');
  });

  it('shows the placeholder of an unknown block type', async () => {
    const block = await mount({ type: 'nothing' });
    expect(block.host.querySelector('[data-reason="unknown"]')).not.toBeNull();
  });

  it('works with fake timers', async () => {
    vi.useFakeTimers();
    const block = await mount({ type: 'text', settings: { text: { en: 'Still' } } });
    expect(block.host.textContent).toBe('Still');
  });

  it('keeps the emitted events and runs the actions of `on`', async () => {
    const block = await mount({
      type: 'button',
      settings: { label: { en: 'Go' } },
      vars: { chosen: null, other: 'kept' },
      on: { click: { do: 'setVariable', name: 'chosen', value: { value: 'a' } } },
    });
    await press(block.host.querySelector('button'));
    expect(block.events).toEqual([{ event: 'click', payload: {} }]);
    expect(block.vars()).toEqual({ chosen: 'a', other: 'kept' });
  });

  it('ignores a variable the page does not have, as a page does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const block = await mount({
      type: 'button',
      settings: { label: { en: 'Go' } },
      vars: { chosen: null },
      on: { click: { do: 'setVariable', name: 'chosn', value: { value: 'a' } } },
    });
    await press(block.host.querySelector('button'));
    expect(block.vars()).toEqual({ chosen: null });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"chosn"'));
    await expect(block.setVars({ chosn: 'a' })).rejects.toThrow(/"chosn"/);
  });

  it('keeps the variables as they are when a value is set again', async () => {
    const block = await mount({
      type: 'button',
      settings: { label: { en: 'Go' } },
      vars: { chosen: 'a' },
      on: { click: { do: 'setVariable', name: 'chosen', value: { value: 'a' } } },
    });
    const before = block.vars();
    await press(block.host.querySelector('button'));
    expect(block.events).toHaveLength(1);
    expect(block.vars()).toBe(before);
  });

  it('reads through the real data layer, and again after setVars()', async () => {
    const title = fieldIdOf('lead', 'name');
    const filter: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: title }, right: { var: 'vars.name' } },
    };
    const fake = fakeApi([row('a', { [title]: 'Ada' })]);
    const block = await mount({
      type: 'list',
      settings: { typeId: typeIdOf('lead'), columns: [{ field: title }], filter },
      api: fake.api,
      vars: { name: 'Ada' },
    });
    expect(block.host.textContent).toContain('Ada');
    expect(fake.list.mock.lastCall?.[0]).toMatchObject({
      typeId: typeIdOf('lead'),
      filter: { root: { right: { value: 'Ada' } } },
    });
    await block.setVars({ name: 'Bea' });
    expect(fake.list.mock.lastCall?.[0]).toMatchObject({
      filter: { root: { right: { value: 'Bea' } } },
    });
    expect(block.client.getQueryCache().getAll().length).toBeGreaterThan(0);
  });

  it('gives the block the record types of the template as `access` leaves them', async () => {
    const title = fieldIdOf('lead', 'name');
    const email = fieldIdOf('lead', 'email');
    const fake = fakeApi([row('a', { [title]: 'Ada', [email]: 'ada@example.test' })]);
    const block = await mount({
      type: 'list',
      settings: { typeId: typeIdOf('lead'), columns: [{ field: title }, { field: email }] },
      api: fake.api,
      access: { lead: { hide: ['email'] } },
    });
    expect(block.host.textContent).toContain('Ada');
    expect(block.host.textContent).not.toContain('ada@example.test');
  });
});

describe('templateRecordTypes', () => {
  const byKey = (key: string, types = templateRecordTypes()) => types.find((t) => t.key === key);

  it('gives every type of the template with all fields and rights', () => {
    const booking = byKey('schedule_booking');
    expect(booking?.fields.map((f) => f.key).slice(0, 4)).toEqual([
      'title',
      'starts_at',
      'ends_at',
      'status',
    ]);
    expect(booking?.fields.every((f) => !f.readonly)).toBe(true);
    expect(booking?.access.update).toEqual({ allow: true });
    expect(booking?.access.export).toBeUndefined();
  });

  it('hides types and fields, and sets rights with their conditions', () => {
    const when: Expr = {
      v: 1,
      root: { op: 'eq', left: { field: 'created_by' }, right: { var: 'user.id' } },
    };
    const types = templateRecordTypes({
      inbox_message: false,
      lead: {
        hide: ['name'],
        readonly: ['phone'],
        update: { allow: true, when },
        create: { allow: false },
      },
    });
    expect(byKey('inbox_message', types)).toBeUndefined();
    const lead = byKey('lead', types);
    expect(lead?.fields.find((f) => f.key === 'name')).toBeUndefined();
    // The label field is hidden, so the type names none.
    expect(lead?.labelFieldId).toBeUndefined();
    expect(lead?.fields.find((f) => f.key === 'phone')?.readonly).toBe(true);
    expect(lead?.access.update).toEqual({ allow: true, when });
    expect(lead?.access.create).toEqual({ allow: false });
    expect(lead?.access.read).toEqual({ allow: true });
  });

  it('leaves out a type the member may do nothing with', () => {
    const no = { allow: false } as const;
    const types = templateRecordTypes({
      lead: { read: no, create: no, update: no, delete: no },
      task: { read: no },
    });
    expect(byKey('lead', types)).toBeUndefined();
    expect(byKey('task', types)?.access.read).toEqual(no);
  });

  it('refuses a key the template does not have', () => {
    expect(() => templateRecordTypes({ leed: false })).toThrow(/no record type "leed"/);
    expect(() => templateRecordTypes({ lead: { hide: ['nmae'] } })).toThrow(/lead\.nmae/);
  });
});
