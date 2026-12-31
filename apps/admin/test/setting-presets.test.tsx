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
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import {
  type PresetData,
  presetQuery,
  validatePresetsSearch,
} from '../src/routes/setting-presets/queries';
import {
  accessProblems,
  answeredTooLate,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  field,
  i18n,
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
  /** Who is signed in now, also in another tab of the browser. */
  staffId: 's1',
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
    queryFn: async () => ({ staffId: fake.staffId, permissions: fake.permissions }),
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
/** Kinds whose value is not what is typed; the names are of the catalog. */
const KINDS = [
  {
    module: 'shell',
    settings: [
      {
        key: 'price',
        labelKey: 'admin:plans',
        helpKey: null,
        field: { kind: 'money', currencies: ['EUR', 'JPY'], min: 0, max: null },
        default: { amount: 500, currency: 'EUR' },
        scopes: ['preset'],
      },
      {
        key: 'wait',
        labelKey: 'admin:trials',
        helpKey: null,
        field: { kind: 'duration', unit: 'second', min: 0, max: 86400 },
        default: 3600,
        scopes: ['preset'],
      },
      {
        key: 'tags',
        labelKey: 'admin:design',
        helpKey: null,
        field: {
          kind: 'list',
          item: { kind: 'text', format: 'plain', multiline: false, minLength: 1, maxLength: 20 },
          itemLabelKey: null,
          minItems: 0,
          maxItems: 3,
          unique: true,
        },
        default: [],
        scopes: ['preset'],
      },
    ],
  },
];
const PLANS = [
  { key: 'pro', name: 'Pro', status: 'active', tenantCount: 3, features: [], limits: {} },
  { key: 'old', name: 'Old', status: 'retired', tenantCount: 1, features: [], limits: {} },
];

let stored: SettingPresetRow[];
const value = (preset: string, key: string, v: unknown, module = 'shell'): SettingPresetRow => ({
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
/** Every write has a time of its own, as at the server. */
let writes = 0;
const write = (i: SetInput, by: string) => {
  writes += 1;
  const updatedAt = new Date(Date.UTC(2026, 11, 21, 0, 0, writes)).toISOString();
  const row = value(i.preset, i.key, i.value, i.module);
  stored = [...without(i), { ...row, updatedAt, updatedBy: by }];
};
const applySet = async (i: SetInput) => {
  write(i, 's1');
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
const reach = () => dialog().querySelector('[data-slot="preset-reach"]')?.textContent;
const input = () => field(dialog(), ROWS()) as HTMLInputElement;
const entry = (n: number) => tx('presetsPage.field.entry', { n });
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
const alert = () => dialog().querySelector('[role="alert"]')?.textContent;
/** Every read of a preset from now on gets no answer. */
const listHangs = () => fake.list.mockReturnValue(new Promise(() => {}));

beforeEach(() => {
  stored = [
    value('plan:pro', 'navigation.desktop', 'bottom'),
    value('plan:pro', 'rows', 25),
    value('plan:pro', 'zz.gone', { a: 1 }),
    value('vip', 'rows', 50),
  ];
  fake.permissions = ['tenants.read', 'plans.write'];
  fake.staffId = 's1';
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

  it('error: the plans, asked again by "Try again"', async () => {
    fake.plans.mockRejectedValueOnce(new Error('down'));
    await draw();
    expect(texts('alert').join()).toContain(label('failed'));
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
    expect(buttonsIn(card('zz.gone'), named('removeName', 'shell: zz.gone'))).toHaveLength(0);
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
    // Who is known by an id only is left out.
    expect(card('rows').textContent).toMatch(/Changed Dec 20, 2026[^.]*M\./);
    expect(card('rows').textContent).not.toContain('s9');
    expect(card('rows').querySelector('input')?.value).toBe('10');
    // Both values are shown, not offered for a change, and each is named with its setting.
    expect(card('rows').querySelectorAll('input:not([disabled])')).toHaveLength(0);
    expect([...card('rows').querySelectorAll('label')].map((l) => l.textContent)).toEqual([
      `${ROWS()}: ${label('builtIn')}`,
      `${ROWS()}: ${label('inPreset')}`,
    ]);
    expect(card('navigation.members').textContent).toContain(label('byWorkspace'));
    expect(card('navigation.members').querySelectorAll('button:not([disabled])')).toHaveLength(0);
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('a stored value of a setting that is no longer declared can be removed', async () => {
    await draw();
    expect(card('zz.gone').textContent).toContain('{"a":1}');
    await click(button(page.host, named('removeName', 'shell: zz.gone')));
    // Nobody reads it, so no number of workspaces is said.
    expect(dialog().textContent).toContain(label('removeUnread'));
    expect(reach()).toBeUndefined();
    await click(button(dialog(), label('remove')));
    expect(fake.remove).toHaveBeenCalledWith({
      preset: 'plan:pro',
      module: 'shell',
      key: 'zz.gone',
    });
    expect(page.host.querySelector('[data-setting="shell/zz.gone"]')).toBeNull();
    expect(texts('status')).toContain(label('removed'));
  });

  it('a stored value of a setting that no preset may hold is said to be unread, and removed', async () => {
    stored = [value('vip', 'navigation.members', 'x')];
    await draw('/setting-presets?preset=vip');
    expect(card('navigation.members').textContent).toContain(label('storedUnread'));
    const members = i18n.t('shell:navigation.members');
    expect(buttonsIn(page.host, named('setName', members))).toHaveLength(0);
    await click(button(page.host, named('removeName', members)));
    expect(dialog().textContent).toContain(label('removeUnread'));
    await click(button(dialog(), label('remove')));
    expect(stored).toEqual([]);
    expect(said('navigation.members')).toBe(label('removed'));
  });

  it('a value that was changed outside the console names nobody', async () => {
    stored = [{ ...value('vip', 'rows', 50), updatedBy: null }];
    await draw('/setting-presets?preset=vip');
    const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date('2026-12-20T10:00:00.000Z'),
    );
    expect(card('rows').textContent).toContain(tx('presetsPage.changedOutside', { when }));
  });

  it("sets a plan's value: says first how many workspaces are on the plan", async () => {
    await draw();
    await click(button(page.host, named('setName', i18n.t('shell:navigation.desktop'))));
    expect(dialog().textContent).toContain(i18n.t('shell:navigation.desktopHelp'));
    await click(button(dialog(), 'Cancel'));
    await openRows();
    expect(reach()).toBe(tx('presetsPage.onPlan', { count: 3, plan: 'Pro' }));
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

  it('sets a value of a named preset: says that every workspace with it gets the change', async () => {
    await draw('/setting-presets?preset=vip');
    expect(inPreset()).toBe('50');
    await openRows();
    expect(reach()).toBe(label('onNamed'));
    await type(input(), '60');
    await save();
    expect(fake.set.mock.calls[0]?.[0]).toMatchObject({ preset: 'vip', value: 60 });
    expect(inPreset()).toBe('60');
    expect(accessProblems(page.host)).toEqual([]);
  });

  it('money goes in minor units, a duration in seconds, and both come back as typed', async () => {
    fake.modules.mockResolvedValue(structuredClone({ modules: KINDS }));
    stored = [value('vip', 'price', { currency: 'JPY', amount: 700 })];
    await draw('/setting-presets?preset=vip');
    // Yen have no minor unit.
    expect(inPreset('price')).toBe('700');
    await click(button(page.host, named('removeName', tx('plans'))));
    await click(button(dialog(), label('remove')));
    await click(button(page.host, named('setName', tx('plans'))));
    expect(field(dialog(), tx('plans')).value).toBe('5.00');
    await type(field(dialog(), tx('plans')), '12.34');
    await save();
    expect(fake.set.mock.lastCall?.[0]).toMatchObject({
      key: 'price',
      value: { amount: 1234, currency: 'EUR' },
    });
    expect(inPreset('price')).toBe('12.34');
    await click(button(page.host, named('setName', tx('trials'))));
    expect(field(dialog(), tx('trials')).value).toBe('1');
    await type(field(dialog(), tx('trials')), '1.5');
    await save();
    expect(fake.set.mock.lastCall?.[0]).toMatchObject({ key: 'wait', value: 5400 });
    // 5,400 seconds are shown in the largest unit that is whole: 90 minutes.
    expect(inPreset('wait')).toBe('90');
  });

  it('a stored value that does not fit its setting is shown as stored, and said to be unread', async () => {
    stored = [value('vip', 'rows', 500), value('vip', 'navigation.desktop', 'gone')];
    await draw('/setting-presets?preset=vip');
    for (const [key, raw] of [
      ['rows', '500'],
      ['navigation.desktop', '"gone"'],
    ] as const) {
      expect(card(key).querySelector('[data-slot="preset-unfit"]')?.textContent).toBe(
        label('unfit'),
      );
      expect(card(key).querySelector('code')?.textContent).toBe(raw);
    }
    await click(button(page.host, named('removeName')));
    expect(dialog().textContent).toContain(label('removeUnread'));
    await click(button(dialog(), 'Cancel'));
    await openRows();
    await type(input(), '60');
    await save();
    expect(card('rows').querySelector('[data-slot="preset-unfit"]')).toBeNull();
    expect(inPreset()).toBe('60');
  });

  it('a stored value from before its setting changed: the drawer sends what it shows', async () => {
    const yes = { kind: 'boolean' };
    const part = (name: string, labelKey: string) => ({
      name,
      labelKey,
      helpKey: null,
      field: yes,
    });
    const setting = {
      key: 'hours',
      labelKey: 'admin:design',
      helpKey: null,
      field: {
        kind: 'object',
        properties: [part('open', 'admin:plans'), part('late', 'admin:trials')],
      },
      default: { open: false, late: false },
      scopes: ['preset'],
    };
    fake.modules.mockResolvedValue({ modules: [{ module: 'shell', settings: [setting] }] });
    // `old` is a part of the setting no more, and `late` is new.
    stored = [value('vip', 'hours', { open: true, old: 1 })];
    await draw('/setting-presets?preset=vip');
    expect(card('hours').querySelector('[data-slot="preset-unfit"]')).not.toBeNull();
    await click(button(page.host, named('setName', tx('design'))));
    expect(
      [...dialog().querySelectorAll('[role="switch"]')].map((s) => s.getAttribute('aria-checked')),
    ).toEqual(['true', 'false']);
    await save();
    expect(fake.set.mock.calls[0]?.[0]).toMatchObject({ value: { open: true, late: false } });
    expect(fake.set.mock.calls[0]?.[0].value).not.toHaveProperty('old');
    expect(card('hours').querySelector('[data-slot="preset-unfit"]')).toBeNull();
  });

  it('a stored list with an entry twice does not fit a setting whose entries must differ', async () => {
    fake.modules.mockResolvedValue(structuredClone({ modules: KINDS }));
    stored = [value('vip', 'tags', ['Red', 'red']), value('plan:pro', 'tags', ['Red', 'Blue'])];
    await draw('/setting-presets?preset=vip');
    expect(card('tags').querySelector('[data-slot="preset-unfit"]')).not.toBeNull();
    await choose(choice(), 'plan:pro');
    expect(card('tags').querySelector('[data-slot="preset-unfit"]')).toBeNull();
  });

  it('names who changed a value when the list of the staff was read already', async () => {
    await draw();
    await act(async () => {
      page.client.setQueryData(['staff', 'users'], {
        users: [{ staffId: 's9', name: 'Kim Vale' }],
      });
    });
    await settle();
    expect(card('rows').textContent).toContain('by Kim Vale.');
  });

  it('a module has the name of the customer page, and its texts are loaded when needed', async () => {
    i18n.removeResourceBundle('en', 'knowledge');
    const [shell] = structuredClone(MODULES);
    const [, number] = shell?.settings ?? [];
    fake.modules.mockResolvedValue({
      modules: [
        { module: 'assistant', settings: [number] },
        {
          module: 'knowledge',
          settings: [
            {
              ...number,
              key: 'sends',
              labelKey: 'knowledge:settings.aiSends',
              helpKey: 'knowledge:settings.aiSendsHelp',
            },
          ],
        },
      ],
    });
    await draw();
    const titles = [...page.host.querySelectorAll('section[data-module] h2')];
    expect(titles.map((h) => h.textContent)).toEqual(['Voice', 'Knowledge base']);
    const said = page.host.querySelector('[data-setting="knowledge/sends"]')?.textContent;
    expect(said).toContain('AI');
    expect(said).not.toContain('settings.aiSends');
  });

  it('a change stands at once, before the preset is read again; then who and when are said', async () => {
    await draw('/setting-presets?preset=gold');
    listHangs();
    await openRows();
    await type(input(), '30');
    await save();
    expect(inPreset()).toBe('30');
    expect(card('rows').textContent).not.toContain('by you');
    expect(page.host.querySelector('[data-slot="preset-new"]')).toBeNull();
    await click(button(page.host, named('removeName')));
    await click(button(dialog(), label('remove')));
    expect(inPreset()).toBeNull();
    // The next change is read again and answers.
    fake.list.mockImplementation(answerList);
    await openRows();
    await type(input(), '40');
    await save();
    expect(card('rows').textContent).toContain('by you.');
  });

  it('another preset: the names stay while it is read, and nothing said of the last one', async () => {
    await draw('/setting-presets?preset=vip');
    await openRows();
    await type(input(), '51');
    await save();
    expect(said()).toBe(label('saved'));
    let answer: () => void = () => {};
    fake.list.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = () => resolve(answerList({ preset: 'plan:pro' }));
      }),
    );
    await choose(choice(), 'plan:pro');
    expect(page.host.textContent).toContain(label('loadingValues'));
    expect([...choice().options].map((o) => o.value)).toContain('vip');
    await act(async () => answer());
    await settle();
    expect(inPreset()).toBe('25');
    expect(said()).toBe('');
    // Also to one that was read before and stands there at once.
    await openRows();
    await type(input(), '26');
    await save();
    expect(said()).toBe(label('saved'));
    await choose(choice(), 'vip');
    expect(inPreset()).toBe('51');
    expect(said()).toBe('');
  });

  it('a new name exists once its first value is set', async () => {
    await draw();
    await click(button(page.host, label('newPreset')));
    // Spaces around it are not part of it, and Enter opens it too.
    await type(field(dialog(), label('name')), ' gold ');
    field(dialog(), label('name')).focus();
    await press('Enter');
    expect(dialogs()).toBe(0);
    expect(router.state.location.search).toEqual({ preset: 'gold' });
    expect(choice().value).toBe('gold');
    expect(page.host.querySelector('[data-slot="preset-new"]')?.textContent).toBe(label('newNote'));
    await openRows();
    await type(input(), '12');
    await save();
    expect(fake.set).toHaveBeenCalledWith({
      preset: 'gold',
      module: 'shell',
      key: 'rows',
      value: 12,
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
    expect(document.activeElement).toBe(name);
    expect(dialogs()).toBe(1);
    expect(router.state.location.search).toEqual({});
    expect(accessProblems(dialog())).toEqual([]);
    await type(name, 'gold');
    expect(name.getAttribute('aria-invalid')).toBeNull();
    await page.unmount();
    fake.list.mockClear();
    await draw('/setting-presets?preset=No%20Name');
    expect(texts('alert')).toEqual([tx('presetsPage.wrongName', { name: 'No Name' })]);
    expect(fake.list).not.toHaveBeenCalled();
    await choose(choice(), 'plan:pro');
    expect(inPreset()).toBe('25');
  });

  it('a name that an address reads as another kind of value is still a name', async () => {
    stored = [value('true', 'rows', 7)];
    await draw('/setting-presets?preset=true');
    expect(choice().value).toBe('true');
    expect(inPreset()).toBe('7');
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

  it('a refusal inside a value stands at its entry', async () => {
    fake.modules.mockResolvedValue(structuredClone({ modules: KINDS }));
    stored = [value('vip', 'tags', ['Red', 'Blue'])];
    fake.set.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'value.1', code: 'too_small' }] }),
    );
    await draw('/setting-presets?preset=vip');
    await click(button(page.host, named('setName', tx('design'))));
    await type(field(dialog(), entry(2)), 'Blu');
    await save();
    expect(refusalAt(field(dialog(), entry(1)))).toBeUndefined();
    expect(refusalAt(field(dialog(), entry(2)))).toBe(label('problems.too_small'));
  });

  it('a value over the size limit is said to be too large at its field, not to be tried again', async () => {
    await draw();
    await openRows();
    for (const answer of [
      refusal('VALIDATION', { issues: [{ path: 'value', code: 'too_large' }] }),
      // More than the API reads of one request.
      refusal('PAYLOAD_TOO_LARGE'),
    ]) {
      fake.set.mockRejectedValueOnce(answer);
      await type(input(), '50');
      await save();
      expect(refusalAt(input())).toBe(label('problems.too_large'));
      expect(problem()).toBe(tx('pageParts.issue.check'));
      await type(input(), '51');
      expect(refusalAt(input())).toBeUndefined();
    }
  });

  it('what an earlier try was refused for goes with the next one', async () => {
    const tooBig = refusal('VALIDATION', { issues: [{ path: 'value', code: 'too_big' }] });
    await draw();
    await openRows();
    fake.set.mockRejectedValueOnce(tooBig);
    await type(input(), '101');
    await save();
    // Unreadable text: only that is said of it.
    await type(input(), 'x');
    expect(problem()).toBeNull();
    expect(refusalAt(input())).toBe(label('problems.invalid_type'));
    fake.set.mockRejectedValueOnce(tooBig);
    await type(input(), '102');
    await save();
    fake.set.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await save();
    expect(problem()).toBe(tx('pageParts.issue.forbidden'));
    expect(input().getAttribute('aria-invalid')).toBeNull();
    // While the next one is on its way nothing is said and nothing can be typed or sent.
    fake.set.mockReturnValue(new Promise(() => {}));
    await save();
    expect(problem()).toBeNull();
    expect(input().closest('fieldset:disabled')).not.toBeNull();
    await save();
    expect(fake.set).toHaveBeenCalledTimes(4);
  });

  it('a role that may no longer change presets is told so, and its permissions are asked again', async () => {
    await draw();
    await openRows();
    fake.list.mockClear();
    fake.set.mockRejectedValueOnce(refusal('FORBIDDEN'));
    fake.permissions = ['tenants.read'];
    await type(input(), '30');
    await save();
    expect(fake.list).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain(label('readOnly'));
    await page.unmount();
    fake.permissions = ['tenants.read', 'plans.write'];
    await draw();
    await click(button(page.host, named('removeName')));
    fake.remove.mockRejectedValueOnce(refusal('FORBIDDEN'));
    fake.permissions = ['tenants.read'];
    await click(button(dialog(), label('remove')));
    expect(page.host.textContent).toContain(label('readOnly'));
  });

  it('text that cannot be read is not sent', async () => {
    await draw();
    await openRows();
    await type(input(), '1,000');
    await save();
    await save();
    expect(fake.set).not.toHaveBeenCalled();
    expect(refusalAt(input())).toBe(label('problems.invalid_type'));
    expect(problem()).toBe(tx('pageParts.issue.check'));
    // Closing asks, as after any typing; readable text goes through.
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(2);
    await click(button(dialog(), tx('pageParts.keepEditing')));
    await type(input(), '99');
    expect(problem()).toBeNull();
    await save();
    expect(inPreset()).toBe('99');
  });

  it('closing asks when something was typed or an entry taken out, and only then', async () => {
    fake.modules.mockResolvedValue(structuredClone({ modules: KINDS }));
    stored = [value('vip', 'tags', ['Red'])];
    await draw('/setting-presets?preset=vip');
    const openTags = () => click(button(page.host, named('setName', tx('design'))));
    await openTags();
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(0);
    await openTags();
    await click(button(dialog(), tx('presetsPage.field.remove', { n: 1 })));
    await click(button(dialog(), 'Cancel'));
    expect(dialogs()).toBe(2);
    await click(button(dialog(), tx('pageParts.discard')));
    expect(dialogs()).toBe(0);
    expect(fake.set).not.toHaveBeenCalled();
    expect(inPreset('tags')).toBe('Red');
  });

  it('a refusal that names no field is said at the top', async () => {
    fake.set.mockRejectedValueOnce(
      refusal('VALIDATION', { issues: [{ path: 'key', code: 'scope_not_allowed' }] }),
    );
    await draw();
    await openRows();
    await type(input(), '30');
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

  it('a save without an answer whose text the server has tidied is said saved', async () => {
    fake.modules.mockResolvedValue(structuredClone({ modules: KINDS }));
    fake.set.mockImplementationOnce(async (i: SetInput) => {
      write({ ...i, value: ['Red'] }, 's1');
      throw new Error('the line went');
    });
    await draw('/setting-presets?preset=vip');
    await click(button(page.host, named('setName', tx('design'))));
    await click(button(dialog(), tx('presetsPage.field.add', { item: entry(1) })));
    await type(field(dialog(), entry(1)), ' Red ');
    // One read tells what became of it; the one after it does not answer.
    listHangs();
    fake.list.mockImplementationOnce(answerList);
    await save();
    expect(fake.set.mock.calls[0]?.[0]).toMatchObject({ value: [' Red '] });
    expect(dialogs()).toBe(0);
    expect(said('tags')).toBe(label('saved'));
    expect(inPreset('tags')).toBe('Red');
  });

  it("a colleague's equal value is not taken for a save that was lost", async () => {
    fake.set.mockImplementationOnce(async (i: SetInput) => {
      write(i, 's9');
      throw new Error('the line went');
    });
    await draw();
    await openRows();
    await type(input(), '31');
    await save();
    expect(problem()).toBe(label('issue.unchecked'));
    expect(input().value).toBe('31');
    expect(said()).toBe('');
    await save();
    expect(dialogs()).toBe(0);
    expect(said()).toBe(label('saved'));
  });

  it('an own other value, from another window, is not taken for the save that was lost', async () => {
    fake.set.mockImplementationOnce(async (i: SetInput) => {
      write({ ...i, value: 77 }, 's1');
      throw new Error('the line went');
    });
    await draw();
    await openRows();
    await type(input(), '31');
    await save();
    expect(problem()).toBe(label('issue.unchecked'));
  });

  it('a lost save is checked by a new read, not by one that was under way', async () => {
    await draw('/setting-presets?preset=vip');
    await openRows();
    fake.list.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => {
      void page.client.invalidateQueries({ queryKey: ['presets', 'rows'] });
    });
    fake.set.mockImplementationOnce(async (i: SetInput) => {
      await applySet(i);
      throw new Error('the line went');
    });
    await type(input(), '71');
    await save();
    expect(dialogs()).toBe(0);
    expect(inPreset()).toBe('71');
  });

  it('a save that got no answer and could not be checked says so', async () => {
    await draw();
    await openRows();
    await type(input(), '31');
    fake.set.mockRejectedValueOnce(new Error('the line went'));
    fake.list.mockRejectedValueOnce(new Error('the line went'));
    await save();
    expect(problem()).toBe(label('issue.unchecked'));
    expect(input().value).toBe('31');
  });

  it('the plans are asked again under an open drawer: the count is new, the typing stays', async () => {
    await draw();
    fake.plans.mockResolvedValue({
      plans: [PLANS[1], { ...PLANS[0], tenantCount: 4 }],
    });
    await openRows();
    expect(reach()).toBe(tx('presetsPage.onPlan', { count: 4, plan: 'Pro' }));
    expect(choice().value).toBe('plan:pro');
    await type(input(), '33');
    await save();
    expect(fake.set.mock.calls[0]?.[0]).toMatchObject({ preset: 'plan:pro', value: 33 });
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
    await type(input(), '30');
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
    expect(alert()).toBe(tx('pageParts.issue.forbidden'));
    expect(said()).toBe('');
    // The next try: the old answer is gone while it runs, and it is sent once.
    fake.remove.mockReturnValue(new Promise(() => {}));
    await click(button(dialog(), label('remove')));
    expect(alert()).toBeUndefined();
    await click(button(dialog(), label('remove')));
    expect(fake.remove).toHaveBeenCalledTimes(2);
    expect(button(dialog(), label('remove')).getAttribute('aria-busy')).toBe('true');
  });

  it('a removal without an answer: unchecked, not removed, or removed', async () => {
    await draw();
    await openRows();
    await type(input(), '30');
    await save();
    expect(said()).toBe(label('saved'));
    await click(button(page.host, named('removeName')));
    // What was said of the last change goes when the next one begins.
    expect(said()).toBe('');
    fake.remove.mockRejectedValueOnce(new Error('the line went'));
    fake.list.mockRejectedValueOnce(new Error('the line went'));
    await click(button(dialog(), label('remove')));
    expect(alert()).toBe(label('issue.unchecked'));
    fake.remove.mockRejectedValueOnce(new Error('the line went'));
    await click(button(dialog(), label('remove')));
    expect(alert()).toBe(tx('pageParts.issue.unknown'));
    fake.remove.mockImplementationOnce(async (i) => {
      stored = without(i);
      throw new Error('the line went');
    });
    await click(button(dialog(), label('remove')));
    expect(dialogs()).toBe(0);
    expect(said()).toBe(label('removed'));
    await openRows();
    expect(said()).toBe('');
  });

  it('the plans are asked again under the question before a removal', async () => {
    await draw();
    fake.plans.mockResolvedValue({ plans: [{ ...PLANS[0], tenantCount: 5 }] });
    await click(button(page.host, named('removeName')));
    expect(reach()).toBe(tx('presetsPage.onPlan', { count: 5, plan: 'Pro' }));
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

describe('the preset of a workspace on its plan tab', () => {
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
    const section = page.host.querySelector('[data-slot="tenant-preset"]') as Element;
    expect(accessProblems(section)).toEqual([]);
  });

  it('is not given as somebody else who signed in since in another tab', async () => {
    await drawTab();
    await open();
    await choose(select(), 'vip');
    fake.staffId = 's2';
    await confirm();
    expect(alert()).toBe(tx('pageParts.issue.other_staff'));
    expect(fake.assign).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await confirm();
    expect(fake.assign).toHaveBeenCalledTimes(1);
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

  it('a preset that somebody else gave meanwhile is not written over', async () => {
    await drawTab();
    await open();
    await choose(select(), 'vip');
    assigned = 'gold';
    await confirm();
    expect(fake.assign).not.toHaveBeenCalled();
    expect(dialogs()).toBe(0);
    const stale = () => page.host.querySelector('[data-slot="preset-stale"]')?.textContent;
    expect(stale()).toBe(tx('planTab.preset.issue.stale'));
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'gold' }));
    expect(document.activeElement).toBe(button(page.host, change()));
    // The way out: asked again, it goes through.
    await open();
    expect(stale()).toBeUndefined();
    await choose(select(), 'vip');
    await confirm();
    expect(fake.assign).toHaveBeenCalledTimes(1);
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
  });

  it('a next try after one that arrived unseen is said saved, and blames nobody', async () => {
    await drawTab();
    await open();
    await choose(select(), 'vip');
    fake.assign.mockImplementationOnce(async () => {
      assigned = 'vip';
      fake.overrides.mockRejectedValueOnce(new Error('the line went'));
      throw new Error('the line went');
    });
    await confirm();
    expect(alert()).toBe(tx('planTab.preset.issue.unchecked'));
    await confirm();
    expect(fake.assign).toHaveBeenCalledTimes(1);
    expect(dialogs()).toBe(0);
    expect(page.host.querySelector('[data-slot="preset-stale"]')).toBeNull();
    expect(page.host.querySelector('[data-slot="preset-said"]')?.textContent).toBe(
      tx('planTab.saved'),
    );
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
  });

  it('nothing is sent when the preset in force cannot be read first', async () => {
    await drawTab();
    await open();
    await choose(select(), 'vip');
    fake.overrides.mockRejectedValueOnce(new Error('the line went'));
    await confirm();
    expect(fake.assign).not.toHaveBeenCalled();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toBe(
      tx('pageParts.issue.unknown'),
    );
    expect(select().value).toBe('vip');
    await confirm();
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
  });

  it('a lost answer: unchecked, or not changed; the next try clears it and is sent once', async () => {
    await drawTab();
    page.client.setQueryData(['me'], { staffId: 's1', permissions: fake.permissions });
    await open();
    await choose(select(), 'vip');
    fake.assign.mockImplementationOnce(async () => {
      fake.overrides.mockRejectedValueOnce(new Error('the line went'));
      throw new Error('the line went');
    });
    await confirm();
    expect(alert()).toBe(tx('planTab.preset.issue.unchecked'));
    fake.assign.mockRejectedValueOnce(new Error('the line went'));
    await confirm();
    expect(alert()).toBe(tx('pageParts.issue.unknown'));
    await choose(select(), '');
    expect(alert()).toBeUndefined();
    await choose(select(), 'vip');
    const read = vi.spyOn(page.client, 'invalidateQueries');
    fake.assign.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await confirm();
    expect(alert()).toBe(tx('pageParts.issue.forbidden'));
    // The permissions are asked again: the page draws who is signed in, so that is read at once.
    expect(read).toHaveBeenCalledWith({ queryKey: ['me'] });
    fake.assign.mockReturnValue(new Promise(() => {}));
    await confirm();
    expect(alert()).toBeUndefined();
    expect(button(dialog(), change()).getAttribute('aria-busy')).toBe('true');
    await confirm();
    expect(fake.assign).toHaveBeenCalledTimes(4);
  });

  it('the names: failed with "Try again", none yet, and new ones at the next opening', async () => {
    fake.list.mockRejectedValueOnce(new Error('down'));
    await drawTab();
    await open();
    expect(dialog().textContent).toContain(tx('planTab.preset.namesFailed'));
    expect(button(dialog(), change()).disabled).toBe(true);
    stored = [];
    await click(button(dialog(), tx('pageParts.retry')));
    expect(dialog().textContent).toContain(tx('planTab.preset.none'));
    await click(button(dialog(), 'Cancel'));
    stored = [value('gold', 'rows', 5)];
    await open();
    expect([...select().options].map((o) => o.value)).toEqual(['', 'gold']);
    await choose(select(), 'gold');
    await confirm();
    const said = () => page.host.querySelector('[data-slot="preset-said"]')?.textContent;
    expect(said()).toBe(tx('planTab.saved'));
    // The one in force is offered also when its last value is gone.
    stored = [];
    await open();
    expect(said()).toBe('');
    expect([...select().options].map((o) => o.value)).toEqual(['', 'gold']);
    expect(select().value).toBe('gold');
  });

  it('read-only: the preset in force is shown and not changed', async () => {
    assigned = 'vip';
    await drawTab(false);
    expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
    expect(buttonsIn(page.host, change())).toHaveLength(0);
  });
});

describe('a value that was not changed', () => {
  const keep = () => button(dialog(), label('keepBuiltIn'));
  const unset = async () => {
    stored = [];
    await draw();
    await openRows();
  };

  it('the built-in one is not stored by a save, by Enter neither, and the drawer says why', async () => {
    await unset();
    await save();
    expect(problem()).toContain(label('issue.built_in'));
    expect(accessProblems(dialog())).toEqual([]);
    await act(async () => input().focus());
    await press('Enter');
    // Typed and put back is not changed either; the button goes while something else is typed.
    await type(input(), '12');
    expect(problem()).toBeNull();
    await type(input(), '10');
    await save();
    expect(problem()).toContain(label('issue.built_in'));
    expect(fake.set).not.toHaveBeenCalled();
  });

  it('no button of the form but "Save" is what Enter presses', async () => {
    await unset();
    await save();
    const submits = [...dialog().querySelectorAll<HTMLButtonElement>('form button')].filter(
      (b) => b.type === 'submit',
    );
    expect(submits.map((b) => b.textContent)).toEqual(['Save']);
  });

  it('the built-in one is stored on purpose with the button that says so, once', async () => {
    await unset();
    await save();
    await act(async () => {
      const el = keep();
      el.click();
      el.click();
    });
    await settle();
    expect(fake.set.mock.calls).toEqual([
      [{ preset: 'plan:pro', module: 'shell', key: 'rows', value: 10 }],
    ]);
    expect(dialogs()).toBe(0);
    expect(inPreset()).toBe('10');
  });

  it('a stored one is not sent again, also where it equals the built-in one', async () => {
    stored = [value('plan:pro', 'rows', 10)];
    await draw();
    await openRows();
    await save();
    expect(problem()).toBe(label('issue.nothing'));
    expect(fake.set).not.toHaveBeenCalled();
  });

  it('is sent after a save without an answer behind which a colleague stored another one', async () => {
    stored = [value('plan:pro', 'rows', 20)];
    await draw();
    await openRows();
    fake.set.mockImplementationOnce(async () => {
      stored = [{ ...value('plan:pro', 'rows', 50), updatedAt: '2026-12-21T10:00:00.000Z' }];
      throw new Error('connection reset');
    });
    await type(input(), '30');
    await save();
    expect(problem()).toBe(label('issue.unchecked'));
    await type(input(), '20');
    await save();
    expect(fake.set).toHaveBeenCalledTimes(2);
    expect(inPreset()).toBe('20');
  });

  it('a click that sent nothing does not make a later save one on purpose', async () => {
    await unset();
    await save();
    fake.set.mockRejectedValueOnce(refusal('FORBIDDEN'));
    await act(async () => {
      const el = keep();
      el.click();
      el.click();
    });
    await settle();
    expect(fake.set).toHaveBeenCalledTimes(1);
    await save();
    expect(problem()).toContain(label('issue.built_in'));
    expect(fake.set).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['nothing was', []],
    ['another one was', [value('plan:pro', 'rows', 20)]],
  ])('says so where a colleague stored a value since and %s there before', async (_, before) => {
    stored = before;
    await draw();
    await openRows();
    const opened = input().value;
    stored = [value('plan:pro', 'rows', 50)];
    await save();
    expect(problem()).toBe(tx('pageParts.issue.stale'));
    expect(fake.set).not.toHaveBeenCalled();
    await save();
    expect(fake.set.mock.calls).toEqual([
      [{ preset: 'plan:pro', module: 'shell', key: 'rows', value: Number(opened) }],
    ]);
  });

  it('is sent after a save that could not be checked: it may be stored', async () => {
    await unset();
    fake.set.mockRejectedValueOnce(new Error('connection reset'));
    fake.list.mockRejectedValueOnce(new Error('connection reset'));
    await type(input(), '12');
    await save();
    expect(problem()).toBe(label('issue.unchecked'));
    await type(input(), '10');
    await save();
    expect(fake.set).toHaveBeenCalledTimes(2);
  });
});

describe('somebody else signed in since, in another tab', () => {
  const other = tx('pageParts.issue.other_staff');

  it('a value is not set, nor removed, as theirs', async () => {
    await draw();
    await openRows();
    await type(input(), '30');
    fake.staffId = 's2';
    await save();
    expect(problem()).toBe(other);
    expect(fake.set).not.toHaveBeenCalled();
    fake.staffId = 's1';
    await save();
    expect(fake.set).toHaveBeenCalledTimes(1);
    await click(button(page.host, named('removeName')));
    fake.staffId = 's2';
    await click(button(dialog(), label('remove')));
    expect(alert()).toBe(other);
    expect(fake.remove).not.toHaveBeenCalled();
  });
});

describe('an answer that comes after another staff member signed in stays out of their rows', () => {
  const late = (call: Mock, send: () => Promise<void>) =>
    answeredTooLate({
      client: page.client,
      call,
      answer: {},
      send,
      key: presetQuery('plan:pro').queryKey,
    });
  /** The value of "rows" at each moment. */
  const rows = (held: string[]) =>
    held.map(
      (text) => (JSON.parse(text) as PresetData).rows.find((r) => r.key === 'rows')?.value ?? null,
    );

  it('of a value that is set', async () => {
    await draw();
    await openRows();
    await type(input(), '30');
    expect(new Set(rows(await late(fake.set, save)))).toEqual(new Set([25]));
  });

  it('of a value that is removed', async () => {
    await draw();
    await click(button(page.host, named('removeName')));
    const remove = () => click(button(dialog(), label('remove')));
    expect(new Set(rows(await late(fake.remove, remove)))).toEqual(new Set([25]));
  });
});
