// The block `datasource.table` through the real runtime: how often it asks `dataSources.rows`, and
// that a failed refresh keeps the rows. Here and not in `packages/blocks`, which may not import the
// runtime.
import { createRegistry, registerStandardBlocks } from '@erp/blocks';
import type { ResolvedDataSource } from '@erp/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeApi } from '../../src/index.ts';
import {
  button,
  click,
  config,
  type MountedApp,
  mountApp,
  nav,
  node,
  page,
  settle,
} from '../render/helpers.tsx';
import { FakeApiError, fakeApi, meOf } from './helpers.tsx';

let app: MountedApp | undefined;
afterEach(async () => {
  await app?.unmount();
  app = undefined;
  // The tabs block writes its tab to the address.
  window.history.replaceState(null, '', '/');
});

const SOURCE: ResolvedDataSource = {
  id: '0190a2c4-0000-7000-8000-000000000001',
  key: 'orders',
  name: { en: 'Orders' },
  params: [{ name: 'about', type: 'text', required: true }],
  columns: [{ key: 'city', name: { en: 'City' }, type: 'text' }],
};
const answer = (city: string) => ({
  columns: SOURCE.columns,
  rows: [[city]],
  truncated: false,
  fetchedAt: '2026-12-22T10:00:00.000Z',
  cached: false,
});
type Input = { dataSourceId: string; params: Record<string, unknown> };

/** A page with tabs on the variable `tab` and a table whose parameter is `about`. */
async function open(about: object) {
  const fake = fakeApi([]);
  fake.me.mockResolvedValue({ ...meOf(), features: ['core', 'datasources.core'] });
  const rows = vi.fn(async (_: Input) => answer('Antwerp'));
  const registry = createRegistry();
  registerStandardBlocks(registry);
  const tab = (id: string, name: string) => ({ id, label: { en: name } });
  const orders = page(
    'orders',
    'Orders',
    node(
      'text',
      { text: { en: 'Intro' } },
      {
        children: [
          node('tabs', { tabs: [tab('one', 'One'), tab('two', 'Two')], variable: 'tab' }),
          node('datasource.table', { dataSourceId: SOURCE.id, params: { about }, pageSize: 25 }),
        ],
      },
    ),
    { vars: [{ name: 'tab', type: 'text', initial: 'one' }] },
  );
  const mounted = await mountApp(
    { ...config([orders], [nav('n', 'Orders', 'orders')]), dataSources: [SOURCE] },
    '/p/orders',
    { api: { ...fake.api, dataSources: { rows } } as unknown as RuntimeApi, registry },
  );
  app = mounted;
  await vi.waitFor(() => expect(mounted.host.querySelector('td')).not.toBeNull(), 5000);
  await settle();
  /** Looked up anew: a tab of before may be out of the page. */
  const second = () =>
    [...mounted.host.querySelectorAll('[role="tab"]')].find((t) => t.textContent === 'Two');
  const toTwo = async () => {
    expect(second()?.getAttribute('aria-selected')).toBe('false');
    await click(second());
    expect(second()?.getAttribute('aria-selected')).toBe('true');
  };
  return { host: mounted.host, rows, toTwo };
}

describe('datasource.table through the runtime', () => {
  it.each([
    ['a value', { value: 'x' }],
    ['`now`', { var: 'now' }],
  ])('asks nothing more for another variable, with %s as its parameter', async (_, about) => {
    const { rows, toTwo } = await open(about);
    await toTwo();
    expect(rows).toHaveBeenCalledTimes(1);
  });

  it('asks once, and once more for a changed variable that is its parameter', async () => {
    const { rows, toTwo } = await open({ var: 'vars.tab' });
    expect(rows.mock.calls.map(([input]) => input.params)).toEqual([{ about: 'one' }]);
    await toTwo();
    expect(rows.mock.calls.map(([input]) => input.params)).toEqual([
      { about: 'one' },
      { about: 'two' },
    ]);
  });

  it('asks once per Refresh, and keeps the rows of before when it is refused', async () => {
    const { host, rows } = await open({ value: 'x' });
    rows.mockResolvedValueOnce(answer('Gent'));
    await click(button('Refresh'));
    expect(rows).toHaveBeenCalledTimes(2);
    expect(host.querySelector('td')?.textContent).toBe('Gent');

    rows.mockRejectedValueOnce(
      new FakeApiError('VALIDATION', { issues: [{ path: 'dataSource', code: 'timeout' }] }),
    );
    await click(button('Refresh'));
    expect(rows).toHaveBeenCalledTimes(3);
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      'The outside service does not answer.',
    );
    expect(host.querySelector('td')?.textContent).toBe('Gent');

    await click(button('Try again'));
    expect(rows).toHaveBeenCalledTimes(4);
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector('td')?.textContent).toBe('Antwerp');
  });

  it.each([
    ['NOT_FOUND', undefined],
    ['FORBIDDEN', undefined],
    ['VALIDATION', [{ path: 'dataSource', code: 'connection_disabled' }]],
    ['VALIDATION', [{ path: 'dataSource', code: 'connection_missing' }]],
    ['VALIDATION', [{ path: 'params.about', code: 'param_missing' }]],
    [
      'VALIDATION',
      [
        { path: 'dataSource', code: 'timeout' },
        { path: 'params.about', code: 'invalid_param' },
      ],
    ],
  ])(
    'keeps no row of before when the server refuses the read itself: %s %j',
    async (code, issues) => {
      const { host, rows } = await open({ value: 'x' });
      expect(host.querySelector('td')).not.toBeNull();
      rows.mockRejectedValueOnce(new FakeApiError(code, issues ? { issues } : undefined));
      await click(button('Refresh'));
      expect(rows).toHaveBeenCalledTimes(2);
      expect(host.querySelector('td')).toBeNull();
    },
  );
});
