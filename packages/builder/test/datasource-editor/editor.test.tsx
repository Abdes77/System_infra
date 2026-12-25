// The data source editor (TUI06S10, QU06.12) in the builder: the list, adding, changing, deleting
// and restoring, the mistakes at their fields, the refusals of the server, the inputs with their
// parameters, and the typed form where there are no connections to choose from.
import { type DataSourceBody, dataSourceObjectBodySchema } from '@erp/config';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { noGrants } from '../../src/index.tsx';
import { chooseRole, click, pickerOf, setValue } from '../forms/helpers.tsx';
import { settle } from '../schema-editor/helpers.tsx';
import {
  card,
  connectionsClient,
  control,
  dialog,
  FEATURES,
  fill,
  form,
  id,
  mistake,
  type Opened,
  type OpenOptions,
  ORDERS,
  object,
  openBuilder,
  ordersBody,
  place,
  press,
  pressed,
  RATES,
  ratesBody,
  SALES,
} from './helpers.tsx';

let b: Opened;
const open = async (options?: OpenOptions) => {
  b = await openBuilder(options);
  return b;
};
afterEach(() => b?.view.unmount());

const orders = (over: Partial<DataSourceBody> = {}) =>
  object(ORDERS, 'data_source', 'x_orders', { ...ordersBody, ...over });
const save = () => pressed('Save', form(b.host));
const notice = () => b.host.querySelector('[data-slot="data-source-notice"]')?.textContent ?? '';
const refusal = () => b.host.querySelector('[data-slot="data-source-refusal"]')?.textContent ?? '';
const nameBox = (n = 0) => control(b.host, n === 0 ? 'name' : 'columns.name', Math.max(0, n - 1));
const columns = () => b.host.querySelectorAll('[data-slot="data-source-column-row"]').length;

/** Fills everything a new source needs, and nothing else. */
async function fillNew() {
  await pressed('Add data source');
  await fill(nameBox(), 'Open orders');
  await setValue(control(b.host, 'connectionKey'), 'shop');
  await setValue(control(b.host, 'input.method'), 'GET');
  await fill(control(b.host, 'columns.key'), 'number');
  await fill(nameBox(1), 'Number');
}
const minimal: DataSourceBody = {
  kind: 'connector',
  name: { en: 'Open orders' },
  connectionKey: 'shop',
  operation: 'request',
  input: { method: 'GET' },
  params: [],
  rows: { format: 'json', pointer: '' },
  columns: [{ key: 'number', name: { en: 'Number' }, type: 'text', from: '' }],
};

describe('the section', () => {
  it('shows only with the grant config.edit.workflows and the feature datasources.core', async () => {
    await open({ section: '' });
    expect(b.tab('Data sources')).toBeDefined();
    b.view.unmount();
    await open({ section: '', features: FEATURES.filter((f) => f !== 'datasources.core') });
    expect(b.tab('Data sources')).toBeUndefined();
    b.view.unmount();
    await open({ section: '', grants: { ...noGrants(), 'config.edit.pages': true } });
    expect(b.tab('Pages')).toBeDefined();
    expect(b.tab('Data sources')).toBeUndefined();
  });

  it('lists name, key, connection, operation, columns and who may see it', async () => {
    await open({ own: [orders()] });
    const text = card(b.host, 'x_orders').textContent ?? '';
    for (const part of ['Orders', 'x_orders', 'Web shop', 'Send a request', '2 columns', 'Sales']) {
      expect(text).toContain(part);
    }
    expect(card(b.host, 'rates').textContent).toContain('1 column');
    expect(card(b.host, 'rates').textContent).toContain('Everybody');
  });

  it('says that there are none yet, with the button', async () => {
    await open({ layers: [] });
    expect(b.host.textContent).toContain('No data sources yet');
    await pressed('Add data source');
    expect(form(b.host)).not.toBeNull();
  });
});

describe('add', () => {
  it('sends only what was filled in, under the key proposed from the name', async () => {
    await open();
    await fillNew();
    expect(control(b.host, 'key').value).toBe('open_orders');
    // The connector has one operation that gives rows: it is chosen with the connection.
    expect(control(b.host, 'operation').value).toBe('request');
    expect([...control(b.host, 'operation').querySelectorAll('option')]).toHaveLength(2);
    await save();
    expect(b.source.calls).toHaveLength(1);
    const op = b.source.calls[0]?.[0];
    if (op?.op !== 'add') throw new Error('no add');
    expect(op.object.key).toBe('x_open_orders');
    expect(op.object.body).toEqual(minimal);
    expect(dataSourceObjectBodySchema.safeParse(op.object.body).success).toBe(true);
    expect(notice()).toBe('Saved in the draft.');
    expect(card(b.host, 'x_open_orders').textContent).toContain('Open orders');
    // The key stays open until the source is published, and the pages keep the id.
    await fill(control(b.host, 'key'), 'orders_now');
    await save();
    expect(b.source.calls[1]?.map((o) => o.op)).toEqual(['remove', 'add']);
    expect(b.source.live(op.object.id)?.key).toBe('x_orders_now');
  });

  it('refuses a key that is taken, also by a deleted source of the template', async () => {
    // A key of a template has no `x_` as a rule; one that has would come back with "Restore".
    const taken = object(id(52), 'data_source', 'x_prices', ratesBody);
    const layers = [{ templateId: id(9), version: 1, doc: { schemaVersion: 1, objects: [taken] } }];
    await open({ layers });
    await pressed('Delete Rates');
    await pressed('Delete', dialog() as HTMLElement);
    b.source.calls.length = 0;
    await fillNew();
    await fill(control(b.host, 'key'), 'prices');
    expect(mistake(b.host, 'key')).toBe('This short key is already used.');
    await save();
    expect(b.source.calls).toHaveLength(0);
  });

  it('names every missing field on save, and puts the focus into the first', async () => {
    await open();
    await pressed('Add data source');
    expect(b.host.querySelector('[data-slot="field-errors"]')).toBeNull();
    await save();
    expect(mistake(b.host, 'name')).toContain('Give a text');
    for (const name of ['key', 'connectionKey', 'operation', 'columns.key']) {
      expect(mistake(b.host, name), name).toBe('Fill this in.');
    }
    expect(document.activeElement).toBe(nameBox());
    expect(b.source.calls).toHaveLength(0);
  });
});

describe('edit', () => {
  it('writes nothing for a source saved untouched', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await save();
    expect(b.source.calls).toHaveLength(0);
    expect(notice()).toBe('There is nothing to save.');
    await pressed('Edit Rates');
    await save();
    expect(b.source.calls).toHaveLength(0);
  });

  it('sends one change of the draft, with an unknown input member and the spaces kept', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    expect(b.host.querySelector('[data-slot="data-source-key"]')?.textContent).toBe('x_orders');
    await setValue(control(b.host, 'cacheSeconds'), '300');
    await setValue(control(b.host, 'input.method'), 'POST');
    await save();
    expect(b.source.calls).toEqual([
      [
        {
          op: 'update',
          id: ORDERS,
          body: {
            ...ordersBody,
            cacheSeconds: 300,
            input: { ...ordersBody.input, method: 'POST' },
          },
        },
      ],
    ]);
  });

  it('offers the five times and a stored other one; a default nobody said stays unsaid', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    const texts = () =>
      [...control(b.host, 'cacheSeconds').querySelectorAll('option')].map((o) => o.textContent);
    expect(texts()).toEqual([
      'Not at all',
      '1 minute',
      '2 minutes',
      '5 minutes',
      '15 minutes',
      '60 minutes',
    ]);
    await pressed('Edit Rates');
    expect(texts()).toHaveLength(5);
    expect(control(b.host, 'cacheSeconds').value).toBe('60');
    await setValue(control(b.host, 'cacheSeconds'), '0');
    await setValue(control(b.host, 'cacheSeconds'), '60');
    await save();
    expect(b.source.calls).toHaveLength(0);
  });

  it('chooses roles, and none again is everybody', async () => {
    await open({ own: [orders({ roles: [SALES] })] });
    await pressed('Edit Orders');
    await chooseRole(pickerOf(b.host, 'Who may see it'), 'sales', 'sales');
    await save();
    const body = b.source.live(ORDERS)?.body as DataSourceBody;
    expect(body).not.toHaveProperty('roles');
  });

  it('adds, moves and removes columns by buttons, at least one', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    const list = () => place(b.host, 'columns');
    await pressed('Move item 2 up', list());
    expect(control(b.host, 'columns.key').value).toBe('placed');
    await pressed('Remove item 1', list());
    expect(columns()).toBe(1);
    expect(press('Remove item 1', list())).toHaveProperty('disabled', true);
    await click(press('Add', list()));
    expect(columns()).toBe(2);
  });

  it('takes at most 50 columns', async () => {
    // Two below the limit: each click draws every row again, so the way there is not clicked.
    const some = Array.from({ length: 48 }, (_, n) => ({
      key: `column_${n + 1}`,
      name: { en: `Column ${n + 1}` },
      type: 'text' as const,
      from: `/c${n + 1}`,
    }));
    const source = orders({ columns: some });
    expect(dataSourceObjectBodySchema.safeParse(source.body).success).toBe(true);
    await open({ own: [source] });
    await pressed('Edit Orders');
    const list = () => place(b.host, 'columns');
    expect(columns()).toBe(48);
    await click(press('Add', list()));
    expect(columns()).toBe(49);
    expect(press('Add', list())).toHaveProperty('disabled', false);
    await click(press('Add', list()));
    expect(columns()).toBe(50);
    expect(press('Add', list())).toHaveProperty('disabled', true);
  });

  it('takes at most ten parameters, each name once', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    const list = () =>
      b.host
        .querySelector('[data-slot="data-source-param-row"]')
        ?.closest('fieldset') as HTMLElement;
    await pressed('Add', list());
    // The new entry has the focus.
    expect(document.activeElement).toBe(control(b.host, 'params.name', 2));
    await fill(control(b.host, 'params.name', 2), 'year');
    expect(mistake(b.host, 'params.name', 1)).toBe('Two parameters have this name.');
    expect(mistake(b.host, 'params.name', 2)).toBe('Two parameters have this name.');
    await fill(control(b.host, 'params.name', 2), 'Year!');
    expect(mistake(b.host, 'params.name', 1)).toBe('');
    expect(mistake(b.host, 'params.name', 2)).toContain('A letter first');
    for (let n = 3; n < 10; n++) await click(press('Add', list()));
    expect(press('Add', list())).toHaveProperty('disabled', true);
  });

  it('says beside the connection that it is gone, disabled or switched off', async () => {
    await open({ own: [orders({ connectionKey: 'old_shop' })] });
    await pressed('Edit Orders');
    expect(control(b.host, 'connectionKey').value).toBe('old_shop');
    expect(place(b.host, 'connectionKey').textContent).toContain('is not there any more');
    // Another connection takes over what was asked of the one that is gone.
    await setValue(control(b.host, 'connectionKey'), 'bank');
    expect(place(b.host, 'connectionKey').textContent).toContain('This connection is switched off');
    expect(control(b.host, 'input.path').value).toBe(ordersBody.input.path);
    await setValue(control(b.host, 'connectionKey'), 'chat');
    expect(place(b.host, 'connectionKey').textContent).toContain('This type of connection');
    expect(place(b.host, 'operation').textContent).toContain('no operation that gives rows');
  });
});

describe('mistakes at their field', () => {
  it('param_unknown: at the input that names it, once the field was left', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    const path = control(b.host, 'input.path');
    await act(async () => path.focus());
    await setValue(path, '/orders/{{param:client}}');
    expect(mistake(b.host, 'input.path')).toBe('');
    await act(async () => path.blur());
    expect(mistake(b.host, 'input.path')).toContain('There is no parameter "client".');
    expect(path.getAttribute('aria-invalid')).toBe('true');
    // Left once, it is judged while typing.
    await act(async () => path.focus());
    await setValue(path, '/orders/{{param:customer}}');
    expect(mistake(b.host, 'input.path')).toBe('');
    // The other way round: the parameter goes, the input still names it.
    await fill(control(b.host, 'params.name'), 'client');
    expect(mistake(b.host, 'input.path')).toContain('There is no parameter "customer".');
  });

  it('pointer_invalid: at the place of the rows and at the column; for CSV at an empty head', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'rows.pointer'), 'data.items');
    expect(mistake(b.host, 'rows.pointer')).toContain('starts with a slash');
    await fill(control(b.host, 'columns.from', 1), 'at~2');
    expect(mistake(b.host, 'columns.from', 1)).toContain('starts with a slash');
    expect(mistake(b.host, 'columns.from', 0)).toBe('');
    await fill(control(b.host, 'rows.pointer'), `/${'a'.repeat(200)}`);
    expect(mistake(b.host, 'rows.pointer')).toBe('At most 200 characters.');
    await setValue(control(b.host, 'format'), 'csv');
    expect(b.host.querySelector('[data-place="rows.pointer"]')).toBeNull();
    expect(mistake(b.host, 'columns.from', 1)).toBe('');
    await fill(control(b.host, 'columns.from', 1), '');
    expect(mistake(b.host, 'columns.from', 1)).toBe('Give the head of the column in the file.');
  });

  it('does not name the empty head of a CSV column before the person was there', async () => {
    await open();
    await fillNew();
    const format = control(b.host, 'format');
    await act(async () => format.focus());
    await setValue(format, 'csv');
    await act(async () => format.blur());
    expect(mistake(b.host, 'columns.from')).toBe('');
    await save();
    expect(mistake(b.host, 'columns.from')).toBe('Give the head of the column in the file.');
    expect(b.source.calls).toHaveLength(0);
  });

  it('duplicate_column: at both columns', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'columns.key', 1), 'number');
    expect(mistake(b.host, 'columns.key', 0)).toBe('Two columns have this short key.');
    expect(mistake(b.host, 'columns.key', 1)).toBe('Two columns have this short key.');
  });

  it('shows several at once, keeps them back from the draft, and says so in another section', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'input.path'), '{{param:client}}');
    await fill(control(b.host, 'rows.pointer'), 'items');
    await fill(control(b.host, 'columns.key', 1), 'number');
    await save();
    expect(b.source.calls).toHaveLength(0);
    expect(mistake(b.host, 'input.path')).not.toBe('');
    expect(mistake(b.host, 'rows.pointer')).not.toBe('');
    expect(mistake(b.host, 'columns.key', 0)).not.toBe('');
    expect(document.activeElement).toBe(control(b.host, 'input.path'));
  });

  it('finds all of them for a stored source the server has an issue for', async () => {
    const broken = orders({
      input: { path: '/{{param:a}}', headers: { x: '{{param:b}}' } },
      rows: { format: 'json', pointer: 'x' },
      columns: [...ordersBody.columns, ...ordersBody.columns],
    });
    await open({ own: [broken] });
    // The server names one rule; its code stands in `message` and is not printed.
    expect(b.source.state().issues).toMatchObject([
      { path: `objects.${ORDERS}`, code: 'invalid_data_source', message: 'param_unknown' },
    ]);
    const list = b.host.querySelector('[data-slot="draft-issues"]')?.textContent ?? '';
    expect(list).toContain('Orders: The inputs name a parameter that does not exist.');
    expect(b.host.textContent).not.toContain('param_unknown');
    expect(b.host.textContent).not.toContain('invalid_data_source');
    await pressed('Edit Orders');
    expect(mistake(b.host, 'input.path')).toContain('"a"');
    expect(mistake(b.host, 'input.headers')).toContain('"b"');
    expect(mistake(b.host, 'rows.pointer')).not.toBe('');
    for (const n of [0, 1, 2, 3]) expect(mistake(b.host, 'columns.key', n)).not.toBe('');
  });
});

describe('a refusal of the server', () => {
  const refused = (...issues: object[]) => ({
    code: 'VALIDATION',
    message: 'Input validation failed',
    data: { issues },
  });
  async function saveRefused(error: unknown) {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'rows.pointer'), '/list');
    b.source.refusal = error;
    await save();
    // What was typed is still there, and none of the server's words.
    expect(control(b.host, 'rows.pointer').value).toBe('/list');
    expect(b.host.textContent).not.toContain('Input validation failed');
  }

  it('reads the message of invalid_data_source as a code', async () => {
    const path = `objects.${ORDERS}`;
    await saveRefused(refused({ path, code: 'invalid_data_source', message: 'duplicate_column' }));
    expect(refusal()).toBe('Two columns have the same short key.');
    expect(b.host.textContent).not.toContain('duplicate_column');
    expect(b.host.textContent).not.toContain('invalid_data_source');
    b.source.refusal = null;
    await save();
    expect(refusal()).toBe('');
    expect(b.source.calls).toHaveLength(1);
  });

  it('has a general text for a rule and for a code it does not know', async () => {
    await saveRefused(refused({ path: 'x', code: 'invalid_data_source', message: 'Some words' }));
    expect(refusal()).toBe('The data source is not valid.');
    expect(b.host.textContent).not.toContain('Some words');
    b.view.unmount();
    await saveRefused(refused({ path: 'ops.0', code: 'never_heard_of' }));
    expect(refusal()).toBe('The change could not be saved. Try again.');
    b.view.unmount();
    await saveRefused(new Error('Input validation failed'));
    expect(refusal()).toBe('The change could not be saved. Try again.');
    b.view.unmount();
    await saveRefused({ code: 'CONFLICT', message: 'Input validation failed' });
    expect(refusal()).toContain('changed somewhere else');
  });

  it('keeps what was typed as a new source when somebody else deleted it meanwhile', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'rows.pointer'), '/list');
    await b.source.apply(b.source.state(), [{ op: 'remove', id: ORDERS }]);
    b.source.calls.length = 0;
    await save();
    expect(b.source.calls).toHaveLength(0);
    expect(card(b.host, 'x_orders')).toBeNull();
    expect(refusal()).toBe('The change could not be saved. Try again.');
    expect(control(b.host, 'rows.pointer').value).toBe('/list');
    expect(control(b.host, 'key').value).toBe('orders');
    await save();
    expect(b.source.calls[0]?.[0]?.op).toBe('add');
    const live = b.source.live(ORDERS);
    expect(live?.key).toBe('x_orders');
    expect(live?.body).toEqual({ ...ordersBody, rows: { format: 'json', pointer: '/list' } });
  });

  it('closes an untouched form whose source is gone, and any form of a template source gone', async () => {
    await open();
    await fillNew();
    await save();
    expect(form(b.host)).not.toBeNull();
    await pressed('Discard draft');
    expect(form(b.host)).toBeNull();
    await pressed('Edit Rates');
    await fill(control(b.host, 'rows.pointer'), '/list');
    await b.source.apply(b.source.state(), [{ op: 'remove', id: RATES }]);
    await save();
    // Only "Restore" brings it back: a new source under its id would be refused.
    expect(form(b.host)).toBeNull();
    expect(press('Restore Rates')).toBeDefined();
    expect(b.host.textContent).toContain('This data source is not in the draft any more.');
  });

  it('closes a form with typed changes when its source is deleted here', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'rows.pointer'), '/list');
    await pressed('Delete Orders');
    await pressed('Delete', dialog() as HTMLElement);
    expect(form(b.host)).toBeNull();
    expect(b.host.textContent).toContain('Orders is deleted from the draft.');
  });

  it('keeps the question of a refused delete open, with the reason', async () => {
    await open({ own: [orders()] });
    await pressed('Delete Orders');
    b.source.refusal = { code: 'FORBIDDEN', message: 'No' };
    await pressed('Delete', dialog() as HTMLElement);
    expect(dialog()?.textContent).toContain('You are not allowed to change data sources.');
    expect(card(b.host, 'x_orders')).not.toBeNull();
  });
});

describe('delete and restore', () => {
  const page = (n: number, title: string, root: object) =>
    object(id(n), 'page', `x_page_${n}`, { title: { en: title }, params: [], vars: [], root });
  const table = (n: number, dataSourceId = ORDERS) => ({
    id: id(n),
    type: 'datasource.table',
    v: 1,
    settings: { dataSourceId, params: {}, pageSize: 25 },
  });
  const text = (n: number) => ({ id: id(n), type: 'text', v: 1, settings: { text: { en: 'A' } } });

  it('asks before a source of one’s own goes, and offers no Restore', async () => {
    await open({ own: [orders()] });
    expect(press('Restore Orders')).toBeUndefined();
    const button = press('Delete Orders') as HTMLElement;
    await act(async () => button.focus());
    await pressed('Delete Orders');
    expect(dialog()?.textContent).toContain('Only discarding the whole draft brings this');
    expect(dialog()?.textContent).not.toContain('Restore');
    await pressed('Cancel', dialog() as HTMLElement);
    expect(document.activeElement).toBe(button);
    expect(b.source.calls).toHaveLength(0);
    await pressed('Delete Orders');
    await pressed('Delete', dialog() as HTMLElement);
    expect(b.source.calls).toEqual([[{ op: 'remove', id: ORDERS }]]);
    expect(dialog()).toBeNull();
    expect(card(b.host, 'x_orders')).toBeNull();
    expect(b.host.textContent).toContain('Orders is deleted from the draft.');
    expect(document.activeElement?.textContent).toBe('Data sources');
    expect(
      [...b.host.querySelectorAll('button')].some((x) => /^Restore/.test(x.textContent ?? '')),
    ).toBe(false);
    await pressed('Discard draft');
    expect(card(b.host, 'x_orders')).not.toBeNull();
  });

  it('gives the list of the pages that use a source the focus, to scroll it by keyboard', async () => {
    await open({ own: [orders(), page(1, 'Sales', table(2))] });
    await pressed('Delete Orders');
    const list = dialog()?.querySelector<HTMLElement>('[data-slot="data-source-usage"] ul');
    expect(list?.tabIndex).toBe(0);
    const named = list?.getAttribute('aria-labelledby') as string;
    expect(document.getElementById(named)?.textContent).toContain('1');
    expect(dialog()?.querySelector('[data-slot="dialog-title"]')?.className).toContain(
      'leading-snug wrap-anywhere',
    );
  });

  it('does not promise a way back for a source that was never published', async () => {
    await open();
    await fillNew();
    await save();
    await pressed('Delete Open orders');
    expect(dialog()?.textContent).toContain('This data source cannot be brought back.');
  });

  it('deletes and restores a source of a template', async () => {
    await open();
    expect(press('Restore Rates')).toBeUndefined();
    await pressed('Delete Rates');
    expect(dialog()?.textContent).toContain('"Restore" brings it back');
    expect(dialog()?.textContent).not.toContain('discarding');
    await pressed('Delete', dialog() as HTMLElement);
    expect(b.source.live(RATES)).toBeUndefined();
    expect(card(b.host, 'rates').textContent).toContain('Deleted');
    expect(press('Edit Rates')).toBeUndefined();
    await pressed('Restore Rates');
    expect(b.source.calls.at(-1)).toEqual([{ op: 'restore', id: RATES }]);
    expect(b.source.live(RATES)?.body).toEqual(ratesBody);
    expect(press('Restore Rates')).toBeUndefined();
    expect(press('Edit Rates')).toBeDefined();
  });

  it('restores a changed source of a template after a question; the open form follows', async () => {
    await open();
    await pressed('Edit Rates');
    await fill(control(b.host, 'rows.pointer'), '/other');
    await save();
    expect(b.source.calls[0]?.[0]?.op).toBe('update');
    await pressed('Restore Rates');
    expect(dialog()?.textContent).toContain('Your changes to this data source are lost');
    await pressed('Restore', dialog() as HTMLElement);
    expect(b.source.live(RATES)?.body).toEqual(ratesBody);
    expect(control(b.host, 'rows.pointer').value).toBe('/rates');
  });

  it('names the pages of the draft that show it, inside children, slots and tabs too', async () => {
    const own = [
      orders(),
      page(60, 'At the top', table(70)),
      page(61, 'In a tab', {
        id: id(71),
        type: 'tabs',
        v: 1,
        settings: { tabs: [{ id: 'a', label: { en: 'A' } }] },
        slots: { a: [{ id: id(72), type: 'stack', v: 1, settings: {}, children: [table(73)] }] },
      }),
      page(62, 'Of another source', table(74, RATES)),
      page(63, 'Without a table', text(75)),
    ];
    await open({ own });
    await pressed('Delete Orders');
    const list = [...(dialog()?.querySelectorAll('li') ?? [])].map((li) => li.textContent);
    expect(list).toEqual(['At the top', 'In a tab']);
    await pressed('Cancel', dialog() as HTMLElement);
    await pressed('Delete Rates');
    expect(dialog()?.textContent).toContain('1 page of the draft');
  });
});

describe('leaving', () => {
  it('keeps what was typed in a new source and says that it is not valid yet', async () => {
    await open();
    await pressed('Add data source');
    await fill(nameBox(), 'Half a source');
    await click(b.tab('Roles'));
    await settle();
    expect(form(b.host)).toBeNull();
    expect(b.host.textContent).toContain('Some settings are not valid yet.');
    expect(press('Publish')).toHaveProperty('disabled', true);
    await click(b.tab('Data sources'));
    await settle();
    expect(nameBox().value).toBe('Half a source');
    // Given up, nothing holds the draft back any more.
    await pressed('Cancel', form(b.host));
    await pressed('Leave without saving', dialog() as HTMLElement);
    expect(form(b.host)).toBeNull();
    expect(b.host.textContent).not.toContain('Some settings are not valid yet.');
  });

  it('keeps nothing typed for a builder opened anew, as for the next person here', async () => {
    await open();
    await pressed('Add data source');
    await fill(nameBox(), 'Half a source');
    b.view.unmount();
    await open();
    expect(form(b.host)).toBeNull();
    expect(b.host.textContent).not.toContain('Some settings are not valid yet.');
    await pressed('Add data source');
    expect(nameBox().value).toBe('');
  });

  it('asks before another source takes the place of typed changes', async () => {
    await open({ own: [orders()] });
    await pressed('Edit Orders');
    await fill(control(b.host, 'rows.pointer'), '/list');
    await pressed('Edit Rates');
    await pressed('Cancel', dialog() as HTMLElement);
    expect(control(b.host, 'rows.pointer').value).toBe('/list');
    await pressed('Edit Rates');
    await pressed('Leave without saving', dialog() as HTMLElement);
    expect(control(b.host, 'rows.pointer').value).toBe('/rates');
    expect(document.activeElement?.textContent).toBe('Rates');
    await pressed('Close', form(b.host));
    expect(document.activeElement).toBe(press('Edit Rates'));
  });
});

describe('"Insert parameter"', () => {
  it('writes the placeholder at the cursor and leaves the cursor behind it', async () => {
    await open({ own: [orders({ input: { method: 'GET', path: '/a//z' } })] });
    await pressed('Edit Orders');
    const path = control(b.host, 'input.path');
    await act(async () => path.focus());
    path.setSelectionRange(3, 3);
    await pressed('Insert parameter: Path');
    await click(place(b.host, 'input.path').querySelector('[data-param="customer"]'));
    expect(path.value).toBe('/a/{{param:customer}}/z');
    expect(document.activeElement).toBe(path);
    expect(path.selectionStart).toBe('/a/{{param:customer}}'.length);
    expect(mistake(b.host, 'input.path')).toBe('');
    // A text or JSON input has it, a choice does not.
    expect(press('Insert parameter: Headers')).toBeDefined();
    expect(press('Insert parameter: Method')).toBeUndefined();
  });

  it('leaves the cursor alone after the same placeholder was put over itself', async () => {
    const path = '/{{param:customer}}/z';
    await open({ own: [orders({ input: { method: 'GET', path } })] });
    await pressed('Edit Orders');
    const box = control(b.host, 'input.path');
    await act(async () => box.focus());
    box.setSelectionRange(1, path.length - 2);
    await pressed('Insert parameter: Path');
    await click(place(b.host, 'input.path').querySelector('[data-param="customer"]'));
    expect(box.value).toBe(path);
    expect([box.selectionStart, box.selectionEnd]).toEqual([path.length - 2, path.length - 2]);
    // The next key moves the cursor as the browser does, not back to the placeholder.
    await setValue(box, `${path}z`);
    expect(box.selectionStart).toBe(path.length + 1);
  });

  it('writes at the end of a box nobody was in', async () => {
    await open({ own: [orders({ input: { method: 'GET', path: '/a/' } })] });
    await pressed('Edit Orders');
    await pressed('Insert parameter: Path');
    await click(place(b.host, 'input.path').querySelector('[data-param="year"]'));
    expect(control(b.host, 'input.path').value).toBe('/a/{{param:year}}');
  });
});

describe('without connections to choose from', () => {
  async function typeOne() {
    await pressed('Add data source');
    await fill(nameBox(), 'Open orders');
    await fill(control(b.host, 'connectionKey'), 'shop');
    await fill(control(b.host, 'operation'), 'request');
    await fill(control(b.host, 'input.input'), '{"method":');
    expect(mistake(b.host, 'input.input')).toBe('This is not valid JSON.');
    await fill(control(b.host, 'input.input'), '["GET"]');
    expect(mistake(b.host, 'input.input')).toContain('JSON object');
    await fill(control(b.host, 'input.input'), '{"path":"/{{param:x}}"}');
    expect(mistake(b.host, 'input.input')).toContain('"x"');
    await fill(control(b.host, 'input.input'), '{"method":"GET"}');
    await fill(control(b.host, 'columns.key'), 'number');
    await fill(nameBox(1), 'Number');
    await save();
    const op = b.source.calls[0]?.[0];
    expect(op?.op === 'add' && op.object.body).toEqual(minimal);
  }

  it('types everything without the feature connectors.core, and makes no call', async () => {
    const connections = connectionsClient();
    await open({ connections, features: FEATURES.filter((f) => f !== 'connectors.core') });
    await typeOne();
    expect(b.host.textContent).toContain('Connections are not switched on in this workspace');
    expect(connections.list).not.toHaveBeenCalled();
    expect(connections.types).not.toHaveBeenCalled();
  });

  it('types everything without a connections client (a staff template)', async () => {
    await open({ connections: null });
    await typeOne();
    expect(b.host.textContent).toContain('A template has no connections of its own');
  });

  it('writes nothing for a stored source saved untouched', async () => {
    await open({ connections: null, own: [orders()] });
    await pressed('Edit Orders');
    await save();
    expect(b.source.calls).toHaveLength(0);
  });

  it('keeps the stored key visible and editable when connections.list fails, until it answers', async () => {
    const connections = connectionsClient();
    connections.list.mockRejectedValueOnce(new Error('down'));
    await open({ connections, own: [orders()] });
    await pressed('Edit Orders');
    expect(b.host.textContent).toContain('The connections could not be loaded');
    const key = control(b.host, 'connectionKey');
    expect([key.tagName, key.value]).toEqual(['INPUT', 'shop']);
    await fill(key, 'bank');
    await pressed('Try again');
    expect(connections.list).toHaveBeenCalledTimes(2);
    expect(control(b.host, 'connectionKey').tagName).toBe('SELECT');
    expect(control(b.host, 'connectionKey').value).toBe('bank');
    expect(document.activeElement).toBe(control(b.host, 'connectionKey'));
    expect(control(b.host, 'input.path').value).toBe(ordersBody.input.path);
  });

  it('stays on the error when it fails again', async () => {
    const connections = connectionsClient();
    connections.types.mockRejectedValue(new Error('down'));
    await open({ connections, own: [orders()] });
    await pressed('Edit Orders');
    await pressed('Try again');
    expect(press('Try again')?.getAttribute('aria-disabled')).toBeNull();
    expect(b.host.textContent).toContain('The connections could not be loaded');
    expect(vi.mocked(connections.types)).toHaveBeenCalledTimes(2);
  });
});
