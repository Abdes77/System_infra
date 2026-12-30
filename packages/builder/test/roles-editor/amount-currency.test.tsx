// A role condition with an amount that has no currency: nothing is stored, the draft keeps the
// condition it had, the editor says so and publishing waits. A dropped line would widen the role.
import { newId } from '@erp/db/id';
import { afterEach, describe, expect, it } from 'vitest';
import { click, type Mounted, setValue } from '../forms/helpers.tsx';
import {
  COMPANY,
  live,
  mayPublish,
  memorySource,
  NAME_FIELD,
  openSection,
  roleButton,
  SALES,
  select,
  settle,
} from './helpers.tsx';

let view: Mounted | undefined;
afterEach(() => {
  view?.unmount();
  view = undefined;
});

const PRICE = newId();
const NOT_STORED = 'Not stored yet: finish the condition.';
const CURRENCY = 'Write the currency after each amount, for example 100.00 EUR.';

async function open() {
  const source = memorySource();
  await source.apply(await source.load(), [
    {
      op: 'add',
      object: {
        id: PRICE,
        kind: 'field',
        key: 'x_price',
        body: { typeId: COMPANY, type: 'money', name: { en: 'Price' }, order: 50 },
      },
    },
  ]);
  const opened = await openSection('Roles', source);
  view = opened.view;
  await click(roleButton(opened.host, 'sales'));
  await setValue(select(opened.host, 'Read: Companies'), 'condition');
  await settle();
  const editor = () => opened.host.querySelector('[data-slot="condition-editor"]') as HTMLElement;
  const all = <E extends Element>(selector: string) => [...editor().querySelectorAll<E>(selector)];
  const last = <E extends Element>(selector: string) => all<E>(selector).at(-1) as E;
  return {
    editor,
    /** The condition as the draft holds it. */
    stored() {
      const role = live(source).find((o) => o.id === SALES);
      const { rules } = (role as { body: unknown }).body as {
        rules: Record<string, { read?: { when?: unknown } } | undefined>;
      };
      return rules[COMPANY]?.read?.when;
    },
    async add(field: string, value: string) {
      await click(last('.ruleGroup-addRule'));
      await settle();
      await setValue(last('select.rule-fields'), field);
      await settle();
      await this.type(value);
    },
    async type(value: string, at = -1) {
      await setValue(all<HTMLInputElement>('input.rule-value').at(at), value);
      await settle();
    },
    async remove() {
      await click(last('.rule .rule-remove, .rule button[title^="Remove"]'));
      await settle();
    },
    /** What stands under the editor: how to write an amount always, and what is not stored. */
    said() {
      const text = editor().closest('[data-slot="role-action"]')?.textContent ?? '';
      expect(text).toContain(CURRENCY);
      const waits = text.includes(NOT_STORED);
      expect(mayPublish(opened.host)).toBe(!waits);
      return waits ? NOT_STORED : '';
    },
  };
}

const price = (amount: number, currency: string) => ({
  op: 'eq',
  left: { field: PRICE },
  right: { value: { amount, currency } },
});
const named = { op: 'eq', left: { field: NAME_FIELD }, right: { value: 'Anna' } };
const doc = (root: unknown) => ({ v: 1, root });

describe('an amount without a currency in a role condition', () => {
  it('QU05.54 is not stored until the currency is typed, and keeps what was stored after', async () => {
    const role = await open();
    await role.add(PRICE, '100');
    expect(role.stored()).toBeUndefined();
    expect(role.said()).toBe(NOT_STORED);
    await role.type('100 EUR');
    expect(role.stored()).toEqual(doc(price(10000, 'EUR')));
    expect(role.said()).toBe('');
    // The currency goes again, one letter at a time and with the whole amount.
    for (const value of ['100 EU', '100', '10', '', '200']) {
      await role.type(value);
      expect(role.stored(), value).toEqual(doc(price(10000, 'EUR')));
      expect(role.said(), value).toBe(NOT_STORED);
    }
    await role.type('200 sek');
    expect(role.stored()).toEqual(doc(price(20000, 'SEK')));
    expect(role.said()).toBe('');
  });

  it('QU05.54 beside a finished line stores nothing of the edit until the line goes', async () => {
    const role = await open();
    await role.add(NAME_FIELD, 'Anna');
    expect(role.stored()).toEqual(doc(named));
    await role.add(PRICE, '100');
    expect(role.stored()).toEqual(doc(named));
    expect(role.said()).toBe(NOT_STORED);
    await role.type('Bo', 0);
    expect(role.stored()).toEqual(doc(named));
    await role.remove();
    expect(role.said()).toBe('');
    expect(role.stored()).toEqual(doc({ ...named, right: { value: 'Bo' } }));
  });

  it('QU05.54 in a group keeps the stored condition', async () => {
    const role = await open();
    await role.add(NAME_FIELD, 'Anna');
    await click(role.editor().querySelector('.ruleGroup-addGroup'));
    await settle();
    await role.add(PRICE, '100');
    expect(role.stored()).toEqual(doc(named));
    expect(role.said()).toBe(NOT_STORED);
    await role.type('100 NOK');
    expect(role.said()).toBe('');
    expect(role.stored()).toEqual(doc({ op: 'and', args: [named, price(10000, 'NOK')] }));
  });
});
