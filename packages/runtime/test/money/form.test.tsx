// The form block on the real runtime: `money.context` answered slowly, not at all, and from the
// cache. What reaches `records.create` and `records.update` is never an amount in a currency
// nobody chose.

import {
  BlockBoundary,
  type BlockRegistry,
  createRegistry,
  type MoneyContext,
  type PageScope,
  registerStandardBlocks,
} from '@erp/blocks';
import type { ResolvedField, ResolvedRecordType } from '@erp/config';
import { I18nextProvider } from '@erp/i18n';
import type { RecordRow, Values } from '@erp/records/model';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { i18n } from '../../../blocks/test/contract/helpers.tsx';
import { createRuntimeQueryClient, type RuntimeApi, RuntimeDataProvider } from '../../src/index.ts';
import { type Deferred, deferred, fakeApi, flush, meOf, row, tick } from '../data/helpers.tsx';

const TYPE = '0190a2c4-0000-7000-8000-000000000001';
const TITLE = '0190a2c4-0000-7000-8000-000000000011';
const PRICE = '0190a2c4-0000-7000-8000-000000000013';
const RECORD = '0190a2c4-0000-7000-8000-000000000007';

const field = (id: string, type: string, order: number) =>
  ({
    id,
    key: `x_${order}`,
    typeId: TYPE,
    type,
    name: { en: id },
    order,
    readonly: false,
  }) as ResolvedField;
const type = {
  id: TYPE,
  key: 'x_item',
  name: { en: 'Item' },
  pluralName: { en: 'Items' },
  storage: 'json',
  labelFieldId: TITLE,
  fields: [field(TITLE, 'text', 1), field(PRICE, 'money', 2)],
  access: {
    read: { allow: true },
    create: { allow: true },
    update: { allow: true },
    delete: { allow: true },
  },
} as unknown as ResolvedRecordType;

const scope: PageScope = {
  pageId: '0190a2c4-0000-7000-8000-0000000000aa',
  scope: {
    user: { id: '0190a2c4-0000-7000-8000-0000000000ff' },
    now: '2030-01-01T00:00:00.000Z',
    page: { item: RECORD },
    vars: {},
  },
  recordTypes: [type],
  setVariable: () => {},
};
const extension = { usePageScope: () => scope };
const contextOf = (baseCurrency: string): MoneyContext => ({
  entities: [],
  defaultEntityId: null,
  baseCurrency,
  currencies: [baseCurrency],
});

let registry: BlockRegistry;
let host: HTMLElement;
let root: Root;
beforeAll(async () => {
  registry = createRegistry();
  registerStandardBlocks(registry);
  await registry.get('form')?.component();
});
beforeEach(() => vi.useFakeTimers());
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const stored: RecordRow = { ...row(RECORD, { [TITLE]: 'Item' }, 3), typeId: TYPE };

/** Mounts the form; `answers` serves `money.context`, left out for a client without money. */
async function open(mode: 'create' | 'edit', answers?: () => Promise<MoneyContext>) {
  const fake = fakeApi([stored]);
  fake.me.mockResolvedValue(meOf());
  const context = vi.fn(answers);
  const api = { ...fake.api, ...(answers ? { money: { context } } : {}) } as unknown as RuntimeApi;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  const settings = {
    typeId: TYPE,
    mode,
    ...(mode === 'edit' ? { recordId: { var: 'page.item' } } : {}),
    sections: [{ fields: [TITLE, PRICE] }],
  };
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RuntimeDataProvider
          api={api}
          queryClient={createRuntimeQueryClient()}
          extension={extension}
        >
          <BlockBoundary
            node={{ id: '0190a2c4-0000-7000-8000-0000000000b9', type: 'form', v: 1, settings }}
            registry={registry}
            emit={() => {}}
          />
        </RuntimeDataProvider>
      </I18nextProvider>,
    );
  });
  for (let i = 0; i < 5; i++) await flush();
  return { create: fake.create, update: fake.update, context };
}

const priceInput = () => host.querySelector(`[data-field="${PRICE}"] input`) as HTMLInputElement;
const button = () => host.querySelector('button[type=submit]') as HTMLButtonElement;
const refusal = () => host.querySelector('[role=alert][data-slot=form-no-currency]');
async function enter(field: string, text: string) {
  const input = host.querySelector(`[data-field="${field}"] input`) as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const price = (text: string) => enter(PRICE, text);
async function press() {
  await act(async () => button().click());
  await flush();
}

describe.each(['create', 'edit'] as const)(
  'an amount typed into an empty field, mode %s',
  (mode) => {
    const calls = (api: Awaited<ReturnType<typeof open>>): { values: Values }[] =>
      [...api.create.mock.calls, ...api.update.mock.calls].map(
        ([input]) => input as unknown as { values: Values },
      );

    it('is sent once, after a slow answer, in the base currency', async () => {
      const slow: Deferred<MoneyContext> = deferred();
      const api = await open(mode, () => slow.promise);
      await price('12.50');
      await press();
      await tick(5_000);
      expect(calls(api)).toHaveLength(0);
      expect(button().disabled).toBe(true);
      await act(async () => slow.resolve(contextOf('KWD')));
      await flush();
      await flush();
      expect(calls(api)).toHaveLength(1);
      expect(calls(api)[0]?.values[PRICE]).toEqual({ amount: 12500, currency: 'KWD' });
      expect(api.context).toHaveBeenCalledTimes(1);
    });

    it('is not sent when the context fails; the press asks for it again', async () => {
      let up = false;
      const api = await open(mode, async () => {
        if (!up) throw new Error('down');
        return contextOf('EUR');
      });
      await price('12.50');
      expect(api.context).toHaveBeenCalledTimes(1);
      await press();
      await tick(60_000);
      expect(calls(api)).toHaveLength(0);
      expect(refusal()).not.toBeNull();
      expect(priceInput().value).toBe('12.50');
      // Nothing else asks again: with the change feed there is no re-read on focus either.
      expect(api.context).toHaveBeenCalledTimes(2);
      up = true;
      await press();
      await flush();
      expect(api.context).toHaveBeenCalledTimes(3);
      expect(calls(api)).toHaveLength(0);
      expect(refusal()).toBeNull();
      await press();
      expect(calls(api)).toHaveLength(1);
      expect(calls(api)[0]?.values[PRICE]).toEqual({ amount: 1250, currency: 'EUR' });
    });

    it('is in the base currency of a context read before', async () => {
      const api = await open(mode, async () => contextOf('EUR'));
      await price('12.50');
      await press();
      expect(calls(api)).toHaveLength(1);
      expect(calls(api)[0]?.values[PRICE]).toEqual({ amount: 1250, currency: 'EUR' });
    });

    it.each(['before', 'after'])(
      'is not sent when nobody typed one, %s the answer',
      async (when) => {
        const slow: Deferred<MoneyContext> = deferred();
        const api = await open(mode, () => slow.promise);
        if (when === 'after') await act(async () => slow.resolve(contextOf('KWD')));
        await flush();
        await press();
        // A new record may be empty; an edit without a change is no save.
        expect(calls(api).map((c) => c.values)).toEqual(mode === 'create' ? [{}] : []);
        await flush();
        await enter(TITLE, 'Other');
        await press();
        expect(calls(api).at(-1)?.values).toEqual({ [TITLE]: 'Other' });
      },
    );

    it('is sent as before by a client that cannot call money.context', async () => {
      const api = await open(mode);
      await price('12.50');
      await press();
      expect(calls(api)[0]?.values[PRICE]).toEqual({ amount: 1250, currency: 'USD' });
    });
  },
);
