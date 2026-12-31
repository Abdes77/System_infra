// The entry of `/settings/personal` (TUP5S10a, docs/design/part-47.md section 8): who has it, and that
// what staff stopped for everyone leaves no trace in the shell, while everything else of it stays,
// the locks too: what is stopped never looks like something to buy. And `needs`, the second feature
// an entry may ask for. The stop is given with `usePersonalSwitch`, never written: its row is one
// for every test file.
import type { PublicPlan } from '@erp/db';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PersonalSwitch } from '../../src/personal/switch.ts';
import { shellOf } from '../../src/shell/answer.ts';
import { setPublicPlansForTests } from '../../src/shell/plans.ts';
import { registerShellEntries, type ShellEntry, shellEntries } from '../../src/shell/registry.ts';
import { usePersonalSwitch } from '../../src/testing.ts';
import { type GrantWorkspace, grantWorkspace, overrideFeatures } from '../permissions/support.ts';
import { ALL_ON, PARTS } from '../personal/support.ts';
import { countStatements } from '../support/statements.ts';
import { contextOf, entry, freshApp, keysOf, type Me, meOf, type Shell } from './support.ts';

/** Entries of the test beside those of the product. */
const extra = vi.hoisted(() => ({ entries: [] as ShellEntry[] }));
vi.mock('../../src/shell/registry.ts', async (importActual) => {
  const actual = await importActual<typeof import('../../src/shell/registry.ts')>();
  return { ...actual, shellEntries: () => [...actual.shellEntries(), ...extra.entries] };
});
/** With `fails` the stored stop is refused as a database would; `reads` counts the tries. */
const stored = vi.hoisted(() => ({ reads: 0, fails: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...args);
      return {
        ...api,
        async personal_switch() {
          stored.reads += 1;
          if (stored.fails) throw new Error('no platform database');
          return api.personal_switch();
        },
      };
    },
  };
});

const ALL_OFF: PersonalSwitch = { layout: false, fields: false, pages: false, share: false };
type Part = keyof PersonalSwitch;
const ENTRY = {
  key: 'personal',
  labelKey: 'shell:personal.menu',
  to: '/settings/personal',
  icon: 'pen-line',
};

let g: GrantWorkspace;

/** The workspace has these parts of the layer, and `settings.module` unless it says otherwise. */
const has = (parts: readonly Part[], more: Record<string, boolean> = {}) =>
  overrideFeatures(g.ws.tenantId, {
    ...Object.fromEntries(PARTS.map((part) => [`personal.${part}`, parts.includes(part)])),
    'settings.module': true,
    'device.copy': true,
    ...more,
  });

type Told = Me & { shell: Shell; features: string[] };
const admin = () => g.ws.members.admin.session;
const meOfAdmin = async () => (await meOf(admin(), g.ws.host)) as Told;
/** The `me` of `device.open`, with which a start from the device's copy begins. */
async function openedOf(): Promise<Told> {
  const { status, data } = await freshApp()
    .as(admin(), g.ws.host)
    .call('device.open', { storeId: null, index: null });
  expect(status, JSON.stringify(data)).toBe(200);
  return (data as { me: Told }).me;
}
const entriesOf = ({ shell }: { shell?: Shell }) =>
  [...(shell?.user ?? []), ...(shell?.settings ?? []), ...(shell?.menu ?? [])].filter(
    ({ key, to }) => key === 'personal' || to.includes('personal'),
  );

beforeAll(async () => {
  g = await grantWorkspace();
}, 180_000);
beforeEach(() => {
  setPublicPlansForTests(async () => []);
  usePersonalSwitch(ALL_ON);
});
afterEach(() => usePersonalSwitch(null));
afterEach(() => {
  vi.useRealTimers();
  stored.fails = false;
  extra.entries = [];
});
afterAll(() => setPublicPlansForTests(null));

describe('the entry of the personal changes in Settings', () => {
  it.each(['layout', 'fields', 'pages'] as const)(
    'personal entry: with %s alone it stands with its label, address and icon',
    async (part) => {
      await has([part]);
      const me = await meOfAdmin();
      expect(entriesOf(me)).toEqual([ENTRY]);
      expect(me.shell.settings).toContainEqual(ENTRY);
      expect(entriesOf(await openedOf())).toEqual([ENTRY]);
    },
  );

  it('personal entry: not without settings.module, whatever parts there are', async () => {
    await has(PARTS, { 'settings.module': false });
    const me = await meOfAdmin();
    // The parts are told all the same: it is the entry that needs the other feature.
    expect(me.features).toEqual(expect.arrayContaining(PARTS.map((part) => `personal.${part}`)));
    expect(entriesOf(me)).toEqual([]);
  });

  it('personal entry: not for personal.share alone, nor for no part at all', async () => {
    await has(['share']);
    const me = await meOfAdmin();
    expect(me.features).toContain('personal.share');
    expect(entriesOf(me)).toEqual([]);
    expect(keysOf(me.shell.settings)).toContain('navigation');
    await has([]);
    expect(entriesOf(await meOfAdmin())).toEqual([]);
  });

  it('personal entry: the page it leads to finds its settings', async () => {
    await has(PARTS);
    const { status, data } = await freshApp()
      .as(admin(), g.ws.host)
      .call('settings.module.get', { module: 'personal' });
    expect(status, JSON.stringify(data)).toBe(200);
    expect((data as { settings: { key: string }[] }).settings.map(({ key }) => key)).toEqual(
      expect.arrayContaining(['layout', 'fields', 'pages', 'keep_visible', 'off_for']),
    );
  });

  it('personal entry: only for whoever holds customize', async () => {
    await has(PARTS);
    for (const [set, held] of [
      ['manageMembers', []],
      ['config.edit.pages', []],
      ['config.publish', []],
      ['none', []],
      ['customize', [ENTRY]],
    ] as const) {
      await g.hold(set);
      expect(entriesOf(await meOf(g.ws.mover.session, g.ws.host)), set).toEqual(held);
    }
    for (const role of ['sales', 'viewer', 'limited'] as const) {
      expect(entriesOf(await meOf(g.ws.members[role].session, g.ws.host)), role).toEqual([]);
    }
  }, 30_000);
});

describe('the entry under the stop of the personal layer', () => {
  it.each(['layout', 'fields', 'pages'] as const)(
    'personal entry: %s stopped by staff takes it from a company with no other part',
    async (part) => {
      await has([part, 'share']);
      expect(entriesOf(await meOfAdmin())).toEqual([ENTRY]);
      usePersonalSwitch({ ...ALL_ON, [part]: false });
      expect(entriesOf(await meOfAdmin())).toEqual([]);
      expect(entriesOf(await openedOf())).toEqual([]);
    },
  );

  it('personal entry: one part stopped of several leaves it, all of them take it', async () => {
    await has(PARTS);
    for (const part of PARTS) {
      usePersonalSwitch({ ...ALL_ON, [part]: false });
      expect(entriesOf(await meOfAdmin()), part).toEqual([ENTRY]);
    }
    for (const works of [ALL_OFF, { ...ALL_OFF, share: true }]) {
      usePersonalSwitch(works);
      expect(entriesOf(await meOfAdmin())).toEqual([]);
      expect(entriesOf(await openedOf())).toEqual([]);
    }
  });

  it('personal entry: a stop that cannot be read takes it, and me.get still answers', async () => {
    await has(PARTS);
    const whole = await meOfAdmin();
    usePersonalSwitch(null);
    stored.fails = true;
    stored.reads = 0;
    // Values read earlier stand in for a failed read for a minute: past them.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 600_000 });
    const me = await meOfAdmin();
    expect(stored.reads).toBe(1);
    expect(entriesOf(whole)).toEqual([ENTRY]);
    expect(entriesOf(me)).toEqual([]);
    expect(keysOf(me.shell.settings)).toBe(
      keysOf(whole.shell.settings.filter(({ key }) => key !== 'personal')),
    );
  });

  it('personal entry: everything else of the shell is the same with the stop, and nothing stopped is offered', async () => {
    await has(PARTS, {
      builder: true,
      'org.units': true,
      'connectors.core': true,
      'ai.chat': true,
      'calendar.view': false,
    });
    const soldApart = { aboutKey: 'test:module.about' };
    const count = () => 3;
    extra.entries = [
      entry('counted', { number: { textKey: 'test:counted.waiting', count } }),
      // Locked: a public plan has it and this workspace does not.
      entry('lacking', { feature: 'calendar.view', soldApart }),
      // A module of the layer that would be sold apart: the workspace has it, staff stopped it.
      entry('stopped', { feature: 'personal.layout', soldApart }),
    ];
    const plan = {
      key: 'personal-entry-plan',
      sort: 1,
      features: ['core', 'calendar.view', 'personal.layout'],
    } as unknown as PublicPlan;
    setPublicPlansForTests(async () => [plan]);

    const whole = await meOfAdmin();
    expect(whole.shell.menu).toContainEqual(
      expect.objectContaining({ key: 'lacking', locked: 'plan' }),
    );
    expect(whole.shell.menu).toContainEqual({
      key: 'stopped',
      labelKey: 'test:stopped',
      to: '/stopped',
    });
    expect(whole.shell.numbers).toEqual([
      { key: 'counted', count: 3, textKey: 'test:counted.waiting' },
    ]);
    expect(whole.shell.ask).toBe(true);
    expect(keysOf(whole.shell.user)).toBe('chat builder');

    usePersonalSwitch(ALL_OFF);
    const left = (list: { key: string }[]) =>
      list.filter(({ key }) => key !== 'personal' && key !== 'stopped');
    const { shell, features } = await meOfAdmin();
    expect(shell).toEqual({
      ...whole.shell,
      settings: left(whole.shell.settings),
      menu: left(whole.shell.menu),
    });
    expect(features).toEqual(whole.features.filter((key) => !key.startsWith('personal.')));
  });

  it('personal entry: the lock and the navigation share one reading of the settings, with the stop and without', async () => {
    await has(PARTS, { 'calendar.view': false });
    const plan = { key: 'personal-entry-plan', sort: 1, features: ['core', 'calendar.view'] };
    setPublicPlansForTests(async () => [plan as unknown as PublicPlan]);
    const app = freshApp();
    const lacking = entry('lacking', {
      feature: 'calendar.view',
      soldApart: { aboutKey: 'test:module.about' },
    });
    /** The statements of one `me.get`; `locks` says whether it had to ask for the lock's setting. */
    const cost = (locks: boolean) =>
      countStatements(async () => {
        const { shell } = (await meOf(admin(), g.ws.host, app)) as Told;
        expect(shell.menu.some(({ locked }) => locked === 'plan')).toBe(locks);
      });
    await cost(false);
    for (const works of [ALL_ON, ALL_OFF]) {
      usePersonalSwitch(works);
      extra.entries = [];
      const without = await cost(false);
      expect(without).toBeGreaterThan(0);
      // The settings are kept by the request's context: a copy of it would read them again.
      extra.entries = [lacking];
      expect(await cost(true)).toBe(without);
    }
  });
});

describe('needs, the second feature of an entry', () => {
  it('personal entry: needs hides an entry whose second feature is off or stopped', async () => {
    await has(PARTS, { 'org.units': true, 'calendar.view': false });
    const entries = [
      entry('plain'),
      entry('both', { needs: 'org.units' }),
      entry('second-off', { needs: 'calendar.view' }),
      entry('first-off', { feature: 'calendar.view', needs: 'org.units' }),
      entry('second-stopped', { needs: 'personal.fields' }),
    ];
    const ctx = await contextOf(admin(), g.ws.host);
    const menu = async (told?: readonly string[]) =>
      keysOf((await shellOf(ctx, {}, entries, told))?.menu ?? []);
    expect(await menu()).toBe('both plain second-stopped');
    // Judged by what is told, not by the features of the context.
    expect(await menu(ctx.features.filter((key) => key !== 'personal.fields'))).toBe('both plain');
    expect(await menu(['core'])).toBe('plain');
    extra.entries = entries;
    usePersonalSwitch({ ...ALL_ON, fields: false });
    expect(keysOf((await meOfAdmin()).shell.menu)).toBe('both plain settings');
  });

  it('personal entry: needs with soldApart is refused, and nothing of the call is added', () => {
    const before = keysOf(shellEntries());
    const soldApart = { aboutKey: 'test:module.about' };
    expect(() =>
      registerShellEntries(
        entry('test-new'),
        entry('test-both', { needs: 'settings.module', soldApart }),
      ),
    ).toThrow('shell entry "test-both" is sold apart and needs a second feature');
    expect(keysOf(shellEntries())).toBe(before);
  });
});
