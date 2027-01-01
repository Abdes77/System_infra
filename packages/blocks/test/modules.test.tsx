// The hooks over `BlockRuntime.modules` (design part 60, 4.3), and that the types written out in
// `src/modules.ts` are those of the module registry, which blocks may not import: `pnpm typecheck`
// fails here on a drift.
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type {
  CatalogueField,
  CatalogueOperation,
  CatalogueView,
} from '../../module-registry/src/catalogue.ts';
import type { SettingLayer } from '../../settings-registry/src/define.ts';
import {
  type BlockRuntime,
  BlockRuntimeContext,
  type ModuleFieldInfo,
  type ModuleOneState,
  type ModuleOperation,
  type ModuleRowsState,
  type ModulesAccess,
  type OperationInfo,
  type SettingsAccess,
  useModuleRow,
  useModuleRows,
  useModuleSettings,
  useOperation,
  type ViewInfo,
} from '../src/index.ts';
import { fakeRuntime } from './contract/helpers.tsx';

// ---------- the types ----------

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Shared<A, B> = Pick<B, keyof A & keyof B>;

const SAME: {
  field: Same<ModuleFieldInfo, CatalogueField>;
  fieldMembers: Same<keyof ModuleFieldInfo, keyof CatalogueField>;
  names: Same<ModuleFieldInfo['names'], CatalogueField['names']>;
  view: Same<ViewInfo, Shared<ViewInfo, CatalogueView>>;
  operation: Same<OperationInfo, Shared<OperationInfo, CatalogueOperation>>;
  // `Same` lets an optional member be missing on one side, so the names are tied too.
  viewMembers: Same<keyof ViewInfo, keyof ViewInfo & keyof CatalogueView>;
  columnMembers: Same<keyof ViewInfo['columns'][string], keyof CatalogueView['columns'][string]>;
  operationMembers: Same<keyof OperationInfo, keyof OperationInfo & keyof CatalogueOperation>;
  confirmMembers: Same<
    keyof NonNullable<OperationInfo['confirm']>,
    keyof NonNullable<CatalogueOperation['confirm']>
  >;
  sources: Same<SettingsAccess['sources'][string], SettingLayer>;
} = {
  field: true,
  fieldMembers: true,
  names: true,
  view: true,
  operation: true,
  viewMembers: true,
  columnMembers: true,
  operationMembers: true,
  confirmMembers: true,
  sources: true,
};

it('the types are those of the module registry', () => {
  expect(Object.values(SAME).every(Boolean)).toBe(true);
});

// ---------- the hooks ----------

interface Seen {
  rows: ModuleRowsState;
  row: ModuleOneState;
  operation: ModuleOperation;
  settings: SettingsAccess;
}

const ROWS = { view: 'members.all', params: { state: 'active' }, pageSize: 50 };
const ONE = { view: 'members.seats' };
const COMPANY = { entity: 'e1' };

/** What the four hooks give in each of `runtimes`, one drawing after the other. */
function drawn(...runtimes: BlockRuntime[]): Seen[] {
  const seen: Seen[] = [];
  function Probe(): ReactNode {
    seen.push({
      rows: useModuleRows(ROWS),
      row: useModuleRow(ONE),
      operation: useOperation('members.remove'),
      settings: useModuleSettings('invoicing', COMPANY),
    });
    return null;
  }
  const root = createRoot(document.createElement('div'));
  for (const runtime of runtimes) {
    act(() =>
      root.render(
        <BlockRuntimeContext.Provider value={runtime}>
          <Probe />
        </BlockRuntimeContext.Provider>,
      ),
    );
  }
  act(() => root.unmount());
  return seen;
}

/** One drawing. */
function once(runtime: BlockRuntime): Seen {
  const [seen] = drawn(runtime);
  if (!seen) throw new Error('nothing was drawn');
  return seen;
}

const info: OperationInfo = {
  name: 'members.remove',
  labelKey: 'members:operations.remove',
  args: {},
};
const rows: ModuleRowsState = {
  status: 'success',
  rows: [{ id: 'm1', values: { name: 'Ada' }, can: ['members.remove'] }],
  hidden: ['email'],
  error: null,
  hasMore: false,
  loadMore() {},
  refetch() {},
};
const one: ModuleOneState = {
  status: 'success',
  row: { id: 'seats', values: { used: 3 } },
  hidden: [],
  error: null,
  refetch() {},
};
const settings: SettingsAccess = {
  status: 'ready',
  refetch() {},
  descriptions: [],
  values: { dueDays: 30 },
  sources: { dueDays: 'tenant' },
  version: 4,
  canEdit: true,
  problems: [],
};

function standIn(over: Partial<ModulesAccess> = {}) {
  return {
    view: vi.fn<ModulesAccess['view']>(() => null),
    useRows: vi.fn<ModulesAccess['useRows']>(() => rows),
    useOne: vi.fn<ModulesAccess['useOne']>(() => one),
    operation: vi.fn<ModulesAccess['operation']>(() => info),
    run: vi.fn<ModulesAccess['run']>(async () => ({ status: 'cancelled' })),
    settings: vi.fn<ModulesAccess['settings']>(() => settings),
    settingsHref: vi.fn<ModulesAccess['settingsHref']>(() => null),
    ...over,
  };
}

it('without modules each answers `unavailable`, with the same object every time', async () => {
  const [first, second] = drawn(fakeRuntime(['core']), fakeRuntime(['core']));
  expect(first?.rows).toMatchObject({ status: 'unavailable', rows: [], error: null });
  expect(first?.row).toMatchObject({ status: 'unavailable', row: null, error: null });
  expect(first?.operation.info).toBeNull();
  expect(first?.settings).toMatchObject({ status: 'unavailable', canEdit: false, values: {} });
  expect(await first?.operation.run({ userId: 'u1' })).toEqual({ status: 'unavailable' });
  first?.rows.loadMore();
  first?.rows.refetch();
  first?.row.refetch();
  first?.settings.refetch();
  for (const name of ['rows', 'row', 'operation', 'settings'] as const) {
    expect(second?.[name], name).toBe(first?.[name]);
  }
});

it('with modules each hands on what is asked and what is answered', async () => {
  const modules = standIn();
  const seen = once({ ...fakeRuntime(['core']), modules });
  expect(seen.rows).toBe(rows);
  expect(modules.useRows).toHaveBeenCalledWith(ROWS);
  expect(seen.row).toBe(one);
  expect(modules.useOne).toHaveBeenCalledWith(ONE);
  expect(seen.settings).toBe(settings);
  expect(modules.settings).toHaveBeenCalledWith('invoicing', COMPANY);
  expect(seen.operation.info).toBe(info);
  const row = { id: 'm1', version: 2, values: {} };
  expect(await seen.operation.run({ userId: 'u1' }, { row })).toEqual({ status: 'cancelled' });
  expect(modules.run).toHaveBeenCalledWith('members.remove', { userId: 'u1' }, { row });
});

it('an operation is the same object until the modules change', () => {
  const [a, b] = [standIn(), standIn()];
  const runtime = (modules: ModulesAccess): BlockRuntime => ({ ...fakeRuntime(['core']), modules });
  const seen = drawn(runtime(a), runtime(a), runtime(b));
  expect(seen[1]?.operation).toBe(seen[0]?.operation);
  expect(seen[2]?.operation).not.toBe(seen[0]?.operation);
});

it('an operation and settings that are not for this person are `unavailable`, and nothing runs', async () => {
  const modules = standIn({ operation: () => null, settings: () => null });
  const seen = once({ ...fakeRuntime(['core']), modules });
  expect(seen.operation.info).toBeNull();
  expect(await seen.operation.run({})).toEqual({ status: 'unavailable' });
  expect(modules.run).not.toHaveBeenCalled();
  expect(seen.settings.status).toBe('unavailable');
});
