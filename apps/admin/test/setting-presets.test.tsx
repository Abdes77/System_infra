// `/setting-presets` and the preset of a workspace on its plan tab, against a fake staff API under
// a real router (the preset is the address). The fake keeps the values as `staff.settingPresets.*`
// do, in pages of `PAGE` rows.
import type { SettingPresetRow } from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { validatePresetsSearch } from '../src/routes/setting-presets/queries';
import {
  accessProblems,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  mount,
  press,
  refusal,
  refusalAt,
  settle,
  tabTo,
  tx,
  type,
} from './staff-page';

const fake = vi.hoisted(() => ({
  permissions: [] as string[],
  modules: vi.fn(),
  list: vi.fn(),
  set: vi.fn(),
  remove: vi.fn(),
  assign: vi.fn(),
  plans: vi.fn(),
  overrides: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: {
    staff: {
      settingPresets: {
        modules: fake.modules,
        list: fake.list,
        set: fake.set,
        remove: fake.remove,
        assign: fake.assign,
      },
    },
    plans: { list: fake.plans },
    overrides: { get: fake.overrides },
  },
  meQuery: () => ({
    queryKey: ['me'],
    queryFn: async () => ({ staffId: 's1', permissions: fake.permissions }),
  }),
}));

const { SettingPresetsPage } = await import('../src/routes/setting-presets/page');
const { PlanTab } = await import('../src/views/tenants/plan');

const PAGE = 2;
const mode = (value: string) => ({ value, labelKey: `shell:navigation.modes.${value}` });
const MODULES = [
  {
    module: 'shell',
    settings: [
      {
        key: 'navigation.desktop',
        labelKey: 'shell:navigation.desktop',
        helpKey: 'shell:navigation.desktopHelp',
        field: {
          kind: 'choice',
          multiple: false,
          options: [mode('side'), mode('bottom')],
          minItems: 1,
          maxItems: 1,
        },
        default: 'side',
        scopes: ['preset', 'tenant'],
      },
      {
        // A number, so that a value can be typed; its name is one of the catalog.
        key: 'rows',
        labelKey: 'admin:limits',
        helpKey: null,
        field: { kind: 'number', integer: true, min: 1, max: 100, step: null, unitKey: null },
        default: 10,
        scopes: ['preset'],
      },
      {
        key: 'navigation.members',
        labelKey: 'shell:navigation.members',
        helpKey: null,
        field: {
          kind: 'text',
          format: 'plain',
          multiline: false,
          minLength: 0,
          maxLength: 50,
        },
        default: '',
        scopes: ['tenant'],
      },
    ],
  },
];
const PLANS = [
  { key: 'pro', name: 'Pro', status: 'active', tenantCount: 3, features: [], limits: {} },
  { key: 'old', name: 'Old', status: 'retired', tenantCount: 1, features: [], limits: {} },
];

let stored: SettingPresetRow[];
const value = (
  preset: string,
  key: string,
  v: unknown,
  module = 'shell',
): SettingPresetRow => ({
  preset,
  module,
  key,
  value: v,
  updatedAt: '2026-12-20T10:00:00.000Z',
  updatedBy: 's9',
});

const answerList = async (input: { preset: string; cursor?: string; limit?: number }) => {
  const rows = stored
    .filter((r) => r.preset === input.preset)
    .sort((a, b) => (`${a.module} ${a.key}` < `${b.module} ${b.key}` ? -1 : 1));
  const from = Number(input.cursor ?? 0);
  const size = input.limit ?? PAGE;
  return structuredClone({
    rows: rows.slice(from, from + size),
    nextCursor: rows.length > from + size ? String(from + size) : null,
    presets: [...new Set(stored.map((r) => r.preset))].sort(),
  });
};
type SetInput = { preset: string; module: string; key: string; value: unknown };
const without = (i: { preset: string; module: string; key: string }) =>
  stored.filter((r) => r.preset !== i.preset || r.module !== i.module || r.key !== i.key);
const applySet = async (i: SetInput) => {
  stored = [...without(i), value(i.preset, i.key, i.value, i.module)];
  return { preset: i.preset, module: i.module, key: i.key };
};

let page: Awaited<ReturnType<typeof mount>>;
let router: ReturnType<typeof makeRouter>;

function makeRouter(url: string) {
  const root = createRootRoute();
  const presets = createRoute({
    getParentRoute: () => root,
    path: '/setting-presets',
    validateSearch: validatePresetsSearch as (raw: Record<string, unknown>) => object,
    component: SettingPresetsPage,
  });
  return createRouter({
    routeTree: root.addChildren([presets]),
    history: createMemoryHistory({ initialEntries: [url] }),
  });
}
const draw = async (url = '/setting-presets') => {
  router = makeRouter(url);
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
};
const drawTab = async (canWrite = true) => {
  page = await mount(<PlanTab tenantId="t1" canWrite={canWrite} />);
  await settle();
};

const label = (name: string) => tx(`presetsPage.${name}`);
const ROWS = () => tx('limits');
const named = (kind: 'setName' | 'viewName' | 'removeName', name = ROWS()) =>
  tx(`presetsPage.${kind}`, { name });
const card = (key: string): HTMLElement => {
  const found = page.host.querySelector<HTMLElement>(`[data-setting="shell/${key}"]`);
  if (!found) throw new Error(`no card ${key}`);
  return found;
};
const inPreset = (key = 'rows') =>
  card(key).querySelector<HTMLInputElement>('[data-slot="preset-value"] input')?.value ?? null;
const said = (key = 'rows') => card(key).querySelector('[data-slot="preset-said"]')?.textContent;
const texts = (role: string) =>
  [...page.host.querySelectorAll(`[role="${role}"]`)].map((el) => el.textContent);
const problem = () => dialog().querySelector('[data-slot="form-problem"]')?.textContent ?? null;
const input = () => field(dialog(), ROWS()) as HTMLInputElement;
const openRows = () => click(button(page.host, named('setName')));
const save = () => click(button(dialog(), 'Save'));
const choose = async (select: Element, next: string) => {
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(select), 'value')?.set;
  await act(async () => {
    setter?.call(select, next);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const choice = () => field(page.host, label('preset')) as HTMLSelectElement;

beforeEach(() => {
  stored = [
    value('plan:pro', 'navigation.desktop', 'bottom'),
    value('plan:pro', 'rows', 25),
    value('plan:pro', 'zz.gone', { a: 1 }),
    value('vip', 'rows', 50),
  ];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.modules.mockReset().mockImplementation(async () => structuredClone({ modules: MODULES }));
  fake.plans.mockReset().mockImplementation(async () => structuredClone({ plans: PLANS }));
  fake.list.mockReset().mockImplementation(answerList);
  fake.set.mockReset().mockImplementation(applySet);
  fake.remove.mockReset().mockImplementation(async (i) => {
    const before = stored.length;
    stored = without(i);
    return { removed: stored.length < before };
  });
  fake.assign.mockReset().mockImplementation(async (i) => i);
  fake.overrides.mockReset();
});
afterEach(async () => {
  await page?.unmount();
});

describe('the states of the setting presets page', () => {
  it('loading: names what is loading', async () => {
    fake.modules.mockReturnValue(new Promise(() => {}));
    await draw();
    expect(texts('status')).toContain(label('loading'));
  });

  it('empty: no module declares a setting', async () => {
    fake.modules.mockResolvedValue({ modules: [{ module: 'shell', settings: [] }] });
    await draw();
    expect(page.host.textContent).toContain(label('emptyTitle'));
    expect(page.host.querySelector('select')).toBeNull();
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('error, with "Try again": the declarations, and the values of a preset', async () => {
    fake.modules.mockRejectedValueOnce(new Error('down'));
    await draw();
    expect(texts('alert').join()).toContain(label('failed'));
    fake.list.mockRejectedValueOnce(new Error('down'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(texts('alert').join()).toContain(label('valuesFailed'));
    await click(button(page.host, tx('pageParts.retry')));
    expect(inPreset()).toBe('25');
  });

  it('no permission: nothing is asked', async () => {
    fake.permissions = ['usage.read'];
    await draw();
    expect(texts('alert')).toEqual([tx('pageParts.notAllowed')]);
    expect(fake.modules).not.toHaveBeenCalled();
    expect(fake.list).not.toHaveBeenCalled();
  });

  it('read-only: without plans.write a value is viewed and nothing is changed', async () => {
    fake.permissions = ['tenants.read'];
    await draw();
    expect(page.host.textContent).toContain(label('readOnly'));
    expect(buttonsIn(page.host, label('newPreset'))).toHaveLength(0);
    expect(buttonsIn(page.host, named('removeName'))).toHaveLength(0);
    await click(button(page.host, named('viewName')));
    expect(dialog().textContent).toContain(label('readOnly'));
    expect(input().matches(':disabled')).toBe(true);
    expect(buttonsIn(dialog(), 'Save')).toHaveLength(0);
    expect(accessProblems(dialog())).toEqual([]);
  });
});

describe('the values of a preset', () => {
  it("without an address the first plan's; all pages are read; each kind of row", async () => {
    await draw();
    expect(choice().value).toBe('plan:pro');
    expect([...choice().options].map((o) => o.textContent)).toEqual([
      'Pro',
      tx('presetsPage.retired', { plan: 'Old' }),
      'vip',
    ]);
    // Three values in pages of two.
    expect(fake.list.mock.calls.map((c) => c[0])).toEqual([
      { preset: 'plan:pro' },
      { preset: 'plan:pro', cursor: '2' },
    ]);
    expect(inPreset()).toBe('25');
    expect(card('rows').textContent).toContain('s9');
    expect(card('rows').querySelector('input')?.value).toBe('10');
    expect(card('navigation.members').textContent).toContain(label('byWorkspace'));
    expect(card('navigation.members').querySelectorAll('button:not([disabled])')).toHaveLength(0);
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('a stored value of a setting that is no longer declared can be removed', async () => {
    await draw();
    expect(card('zz.gone').textContent).toContain('{"a":1}');
    await click(button(page.host, named('removeName', 'shell: zz.gone')));
    await click(button(dialog(), label('remove')));
    expect(fake.remove).toHaveBeenCalledWith({
      preset: 'plan:pro',
      module: 'shell',
      key: 'zz.gone',
    });
    expect(page.host.querySelector('[data-setting="shell/zz.gone"]')).toBeNull();
    expect(texts('status')).toContain(label('removed'));
  });

  it("sets a plan's value: says first how many workspaces are on the plan", async () => {
    await draw();
    await openRows();
    expect(dialog().querySelector('[data-slot="preset-on-plan"]')?.textContent).toBe(
      tx('presetsPage.onPlan', { count: 3, plan: 'Pro' }),
    );
    await type(input(), '30');
    await save();
    expect(fake.set).toHaveBeenCalledWith({
      preset: 'plan:pro',
      module: 'shell',
      key: 'rows',
      value: 30,
    });
    expect(dialogs()).toBe(0);
    expect(inPreset()).toBe('30');
    expect(said()).toBe(label('saved'));
    expect(said('navigation.desktop')).toBe('');
  });

  it('removes a value after asking; "Remove" then does nothing', async () => {
    await draw();
    await click(button(page.host, named('removeName')));
    expect(dialog().textContent).toContain(tx('presetsPage.onPlan', { count: 3, plan: 'Pro' }));
    expect(fake.remove).not.toHaveBeenCalled();
    await click(button(dialog(), label('remove')));
    expect(card('rows').textContent).toContain(label('unset'));
    expect(said()).toBe(label('removed'));
    await click(button(page.host, named('removeName')));
    expect(dialogs()).toBe(0);
  });

  it('sets a value of a named preset, without a count of workspaces', async () => {
    await draw('/setting-presets?preset=vip');
    expect(inPreset()).toBe('50');
    await openRows();
    expect(dialog().querySelector('[data-slot="preset-on-plan"]')).toBeNull();
    await type(input(), '60');
    await save();
    expect(fake.set.mock.calls[0]?.[0]).toMatchObject({ preset: 'vip', value: 60 });
    expect(inPreset()).toBe('60');
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('a new name exists once its first value is set', async () => {
    await draw();
    await click(button(page.host, label('newPreset')));
    await type(field(dialog(), label('name')), 'gold');
    await click(button(dialog(), label('openNew')));
    expect(router.state.location.search).toEqual({ preset: 'gold' });
    expect(choice().value).toBe('gold');
    expect(page.host.querySelector('[data-slot="preset-new"]')?.textContent).toBe(
      label('newNote'),
    );
    await openRows();
    await save();
    expect(fake.set).toHaveBeenCalledWith({
      preset: 'gold',
      module: 'shell',
      key: 'rows',
      value: 10,
    });
    expect(page.host.querySelector('[data-slot="preset-new"]')).toBeNull();
    await choose(choice(), 'vip');
    expect([...choice().options].map((o) => o.value)).toContain('gold');
  });

  it('a wrong name is refused in the box and in the address', async () => {
    await draw();
    await click(button(page.host, label('newPreset')));
    const name = field(dialog(), label('name'));
    await type(name, 'Gold 1');
    await click(button(dialog(), label('openNew')));
    expect(refusalAt(name)).toBe(label('issue.invalid_preset'));
    expect(dialogs()).toBe(1);
    expect(router.state.location.search).toEqual({});
    expect(accessProblems(dialog())).toEqual([]);
    await page.unmount();
    fake.list.mockClear();
    await draw('/setting-presets?preset=No%20Name');
    expect(texts('alert')).toEqual([tx('presetsPage.wrongName', { name: 'No Name' })]);
    expect(fake.list).not.toHaveBeenCalled();
    await choose(choice(), 'plan:pro');
    expect(inPreset()).toBe('25');
  });

  it('says that there is no plan for an address of one that is gone', async () => {
    await draw('/setting-presets?preset=plan:nope');
    expect(texts('alert')).toEqual([tx('presetsPage.noPlan', { name: 'plan:nope' })]);
  });
});

describe('a change that does not go through, or whose answer is late or lost', () => {
  it('a refused value stands at its field', async () => {
    fake.set.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'value', code: 'too_big' }] }),
    );
    await draw();
    await openRows();
    await type(input(), '101');
    await save();
    expect(refusalAt(input())).toBe(label('problems.too_big'));
    expect(problem()).toBe(tx('pageParts.issue.check'));
    expect(document.activeElement).toBe(input());
    expect(accessProblems(dialog())).toEqual([]);
    await type(input(), '99');
    expect(input().getAttribute('aria-invalid')).toBeNull();
    expect(problem()).toBeNull();
    await save();
    expect(inPreset()).toBe('99');
  });

  it('text that cannot be read is not sent', async () => {
    await draw();
    await openRows();
    await type(input(), '1,000');
    await save();
    await save();
    expect(fake.set).not.toHaveBeenCalled();
    expect(refusalAt(input())).toBe(label('problems.invalid_type'));
  });

  it('a refusal that names no field is said at the top', async () => {
    fake.set.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'key', code: 'scope_not_allowed' }] }),
    );
    await draw();
    await openRows();
    await save();
    expect(problem()).toBe(label('issue.scope_not_allowed'));
  });

  it('a save that arrived but lost its answer is said saved', async () => {
    fake.set.mockImplementationOnce(async (i: SetInput) => {
      await applySet(i);
      throw new Error('the line went');
    });
    await draw();
    await openRows();
    await type(input(), '31');
    await save();
    expect(dialogs()).toBe(0);
    expect(said()).toBe(label('saved'));
  });

  it('a save that did not arrive is said not saved and can be sent again', async () => {
    fake.set.mockRejectedValueOnce(new Error('the line went'));
    await draw();
    await openRows();
    await type(input(), '32');
    await save();
    expect(problem()).toBe(tx('pageParts.issue.unknown'));
    expect(input().value).toBe('32');
    expect(said()).toBe('');
    await save();
    expect(inPreset()).toBe('32');
  });

  it('a list read before a save that answers later puts no old value back', async () => {
    await draw('/setting-presets?preset=vip');
    const old = await answerList({ preset: 'vip' });
    let answer: () => void = () => {};
    fake.list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve(old);
      }),
    );
    await openRows();
    await act(async () => {
      void page.client.invalidateQueries({ queryKey: ['presets', 'rows'] });
    });
    await type(input(), '70');
    await save();
    await act(async () => answer());
    await settle();
    expect(inPreset()).toBe('70');
  });

  it('two quick clicks send once', async () => {
    fake.set.mockReturnValue(new Promise(() => {}));
    await draw();
    await openRows();
    const send = button(dialog(), 'Save');
    await act(async () => {
      send.click();
      send.click();
    });
    await settle();
    expect(fake.set).toHaveBeenCalledTimes(1);
  });

  it('a refused removal says why in the question', async () => {
    fake.remove.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await draw();
    await click(button(page.host, named('removeName')));
    await click(button(dialog(), label('remove')));
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.forbidden'),
    );
    expect(said()).toBe('');
  });
});

it('the main path and the return of the focus, without a pointer', async () => {
  await draw();
  const set = button(page.host, named('setName'));
  await tabTo(set);
  await press('Enter');
  await tabTo(input());
  await type(input(), '40');
  await press('Enter');
  expect(dialogs()).toBe(0);
  expect(inPreset()).toBe('40');
  expect(document.activeElement).toBe(set);

  const remove = button(page.host, named('removeName'));
  await tabTo(remove);
  await press('Enter');
  await tabTo(button(dialog(), label('remove')));
  await press('Enter');
  expect(dialogs()).toBe(0);
  expect(document.activeElement).toBe(remove);

  const create = button(page.host, label('newPreset'));
  create.focus();
  await press('Enter');
  await tabTo(field(dialog(), label('name')));
  await press('Escape');
  expect(dialogs()).toBe(0);
  expect(document.activeElement).toBe(create);
});

describe("the preset of a workspace on its plan tab", () => {
  let assigned: string | null;
  const inForce = () => page.host.querySelector('[data-slot="preset-current"]')?.textContent;
  const change = () => tx('planTab.preset.change');
  const open = () => click(button(page.host, change()));
  const select = () => field(dialog(), tx('planTab.preset.title')) as HTMLSelectElement;
  const confirm = () => click(button(dialog(), change()));
  const ofPlan = () => tx('planTab.preset.ofPlan', { plan: 'Pro' });

  beforeEach(() => {
    assigned = null;
    fake.overrides.mockImplementation(async () => ({
      tenantId: 't1',
      planKey: 'pro',
      planName: 'Pro',
      features: [],
      limits: [],
      billing: {},
      settingPreset: assigned,
    }));
    fake.assign.mockImplementation(async (i: { preset: string | null }) => {
      assigned = i.preset;
      return i;
    });
  });

  it("shows the plan's preset, gives a named one and takes it back", async () => {
    await drawTab();
    expect(inForce()).toBe(ofPlan());
    // The names are asked when the box opens.
    expect(fake.list).not.toHaveBeenCalled();
    await open();
    expect([...select().options].map((o) => o.value)).toEqual(['', 'vip']);
    expect(button(dialog(), change()).disabled).toBe(true);
    expect(accessProblems(dialog())).toEqual([]);
    await choose(select(), 'vip');
    await confirm();
    expect(fake.assign).toHaveBeenLastCalledWith({ tenantId: 't1', preset: 'vip' });
    expect(dialogs()).toBe(0);
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
    await open();
    await choose(select(), '');
    await confirm();
    expect(fake.assign).toHaveBeenLastCalledWith({ tenantId: 't1', preset: null });
    expect(inForce()).toBe(ofPlan());
    expect(accessProblems(page.host.querySelector('[data-slot="tenant-preset"]') as Element))
      .toEqual([]);
  });

  it('a refusal stays in the box; a lost answer of a change that arrived is said saved', async () => {
    await drawTab();
    await open();
    await choose(select(), 'vip');
    fake.assign.mockRejectedValueOnce(refusal('NOT_FOUND'));
    await confirm();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.not_found'),
    );
    fake.assign.mockImplementationOnce(async () => {
      assigned = 'vip';
      throw new Error('the line went');
    });
    await confirm();
    expect(dialogs()).toBe(0);
    expect(page.host.querySelector('[data-slot="preset-said"]')?.textContent).toBe(
      tx('planTab.saved'),
    );
  });

  it('read-only: the preset in force is shown and not changed', async () => {
    assigned = 'vip';
    await drawTab(false);
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
    expect(buttonsIn(page.host, change())).toHaveLength(0);
  });
});
