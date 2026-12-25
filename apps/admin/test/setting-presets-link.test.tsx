// `/setting-presets` and the preset on the plan tab with the app's real API client: only oRPC's
// link, the part that sends, is a fake under it. A call that is prepared and never sent, or success
// shown before the answer, fails here.
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { validatePresetsSearch } from '../src/routes/setting-presets/queries';
import { button, click, dialog, dialogs, field, mount, settle, tx, type } from './staff-page';

const link = vi.hoisted(() => ({
  /** Every request, in order: `group.procedure` and its input. */
  sent: [] as { path: string; input: unknown }[],
  answer: null as ((path: string, input: unknown) => Promise<unknown>) | null,
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    call(path: readonly string[], input: unknown): Promise<unknown> {
      const name = path.join('.');
      link.sent.push({ path: name, input });
      return link.answer?.(name, input) ?? Promise.reject(new Error(`no answer for ${name}`));
    }
  },
}));

const { SettingPresetsPage } = await import('../src/routes/setting-presets/page');
const { PlanTab } = await import('../src/views/tenants/plan');

const WRITES = ['set', 'remove', 'assign'].map((name) => `staff.settingPresets.${name}`);
const SETTING = {
  key: 'rows',
  labelKey: 'admin:limits',
  helpKey: null,
  field: { kind: 'number', integer: true, min: 1, max: 100, step: null, unitKey: null },
  default: 10,
  scopes: ['preset'],
};

/** What the fake server holds: the value of `rows` in `vip`, and the preset of the workspace. */
let rows: number | null;
let assigned: string | null;
/** Lets the held change answer. */
let answerWrite: () => Promise<void>;
let page: Awaited<ReturnType<typeof mount>>;

beforeEach(() => {
  rows = 50;
  assigned = null;
  link.sent = [];
  link.answer = async (path, input) => {
    if (path === 'staff.me') {
      return { staffId: 's1', roleKey: 'owner', permissions: ['tenants.read', 'plans.write'] };
    }
    if (path === 'plans.list') return { plans: [] };
    if (path === 'staff.settingPresets.modules') {
      return { modules: [{ module: 'shell', settings: [SETTING] }] };
    }
    if (path === 'staff.settingPresets.list') {
      const at = { preset: 'vip', module: 'shell', key: 'rows' };
      const row = { ...at, value: rows, updatedAt: '2026-12-20T10:00:00.000Z', updatedBy: 's1' };
      return { rows: rows === null ? [] : [row], nextCursor: null, presets: ['vip'] };
    }
    if (path === 'overrides.get') {
      return {
        tenantId: 't1',
        planKey: 'pro',
        planName: 'Pro',
        features: [],
        limits: [],
        billing: {},
        settingPreset: assigned,
      };
    }
    if (!WRITES.includes(path)) throw new Error(`not asked for: ${path}`);
    await new Promise<void>((resolve) => {
      answerWrite = async () => {
        await act(async () => resolve());
        await settle(20);
      };
    });
    const given = input as { value: number; preset: string | null };
    if (path.endsWith('.assign')) assigned = given.preset;
    else rows = path.endsWith('.set') ? given.value : null;
    return path.endsWith('.remove') ? { removed: true } : input;
  };
});
afterEach(async () => {
  await page.unmount();
});

const writes = () => link.sent.filter(({ path }) => WRITES.includes(path));

it('setting and removing a value send one request each, and say so only after the answer', async () => {
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root,
    path: '/setting-presets',
    validateSearch: validatePresetsSearch as (raw: Record<string, unknown>) => object,
    component: SettingPresetsPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([route]),
    history: createMemoryHistory({ initialEntries: ['/setting-presets?preset=vip'] }),
  });
  page = await mount(<RouterProvider router={router as never} />);
  await settle(20);
  const name = tx('limits');
  const card = () => page.host.querySelector('[data-setting="shell/rows"]');
  const said = () => card()?.querySelector('[data-slot="preset-said"]')?.textContent;
  const value = () =>
    card()?.querySelector<HTMLInputElement>('[data-slot="preset-value"] input')?.value;
  const at = { preset: 'vip', module: 'shell', key: 'rows' };

  await click(button(page.host, tx('presetsPage.setName', { name })));
  await type(field(dialog(), name), '60');
  await click(button(dialog(), 'Save'));
  await settle(20);
  expect(writes()).toEqual([{ path: 'staff.settingPresets.set', input: { ...at, value: 60 } }]);
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  expect(value()).toBe('50');
  await answerWrite();
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('presetsPage.saved'));
  expect(value()).toBe('60');

  await click(button(page.host, tx('presetsPage.removeName', { name })));
  await click(button(dialog(), tx('presetsPage.remove')));
  await settle(20);
  expect(writes().slice(1)).toEqual([{ path: 'staff.settingPresets.remove', input: at }]);
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  await answerWrite();
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('presetsPage.removed'));
  expect(value()).toBeUndefined();
  expect(writes()).toHaveLength(2);
});

it('giving a preset to a workspace sends one request, and says so only after the answer', async () => {
  page = await mount(<PlanTab tenantId="t1" canWrite />);
  await settle(20);
  const said = () => page.host.querySelector('[data-slot="preset-said"]')?.textContent;
  const inForce = () => page.host.querySelector('[data-slot="preset-current"]')?.textContent;
  await click(button(page.host, tx('planTab.preset.change')));
  await settle(20);
  const select = field(dialog(), tx('planTab.preset.title')) as HTMLSelectElement;
  await act(async () => {
    select.value = 'vip';
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await click(button(dialog(), tx('planTab.preset.change')));
  await settle(20);
  expect(writes()).toEqual([
    { path: 'staff.settingPresets.assign', input: { tenantId: 't1', preset: 'vip' } },
  ]);
  expect(dialogs()).toBe(1);
  expect(said()).toBe('');
  await answerWrite();
  expect(dialogs()).toBe(0);
  expect(said()).toBe(tx('planTab.saved'));
  expect(inForce()).toBe(tx('planTab.preset.ofName', { name: 'vip' }));
  expect(writes()).toHaveLength(1);
});
