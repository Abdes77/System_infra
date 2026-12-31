// The page `/automations` with the real English catalog and a stand-in for the staff API that
// keeps switches with their `rev`: its states, what it lists, the three switches with their calls,
// the question before the version of the code, `stale`, tenants, and all of it by keyboard.
import type {
  AutomationEvent,
  AutomationSummary,
  AutomationSwitch,
  AutomationVersionHead,
} from '@erp/api-contract-admin';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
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
  me: vi.fn(),
  list: vi.fn(),
  events: vi.fn(),
  tenantSwitches: vi.fn(),
  change: vi.fn(),
  tenants: vi.fn(),
}));

vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  meQuery: () => ({ queryKey: ['me'], queryFn: fake.me }),
  tenantsQuery: (filter: object) => ({
    queryKey: ['tenants', 'list', filter],
    queryFn: () => fake.tenants(filter),
  }),
  api: {
    automations: {
      list: fake.list,
      events: fake.events,
      tenantSwitches: fake.tenantSwitches,
      switch: fake.change,
    },
  },
}));

const { AutomationsPage } = await import('../src/routes/automations/page');

const TENANT = '00000000-0000-4000-8000-000000000001';
const KNOWN = 'knowledge.extract';

const head = (number: number, origin: AutomationVersionHead['origin']): AutomationVersionHead => ({
  number,
  origin,
  state: 'in_use',
  setAside: false,
  parent: null,
  format: 1,
  sha256: 'a'.repeat(64),
  createdBy: null,
  createdByName: null,
  createdAt: '2026-12-01T10:00:00.000Z',
});

/** What the stand-in holds: a switch by `scope/key`. */
let stored: Map<string, AutomationSwitch>;
let items: Omit<AutomationSummary, 'switch' | 'freeze' | 'base'>[];

const off: AutomationSwitch = {
  freeze: false,
  base: false,
  rev: 0,
  setBy: null,
  setByName: null,
  at: null,
};
const switchAt = (place: string): AutomationSwitch => stored.get(place) ?? off;

const row = (
  key: string,
  more: Partial<AutomationSummary> = {},
): Omit<AutomationSummary, 'switch' | 'freeze' | 'base'> => ({
  key,
  inCode: true,
  registered: true,
  inUse: head(2, 'staff'),
  previous: head(1, 'code'),
  isBase: false,
  replacedAt: '2026-12-02T10:00:00.000Z',
  rev: 3,
  lastEvent: { event: 'put_back', number: 2, at: '2026-12-02T10:00:00.000Z', staffName: 'Ada' },
  ...more,
});

const listAnswer = () => {
  const all = switchAt('all/');
  return {
    all,
    items: items.map((item) => {
      const own = switchAt(`automation/${item.key}`);
      return {
        ...item,
        switch: own,
        freeze: all.freeze || own.freeze,
        base: all.base || own.base,
      };
    }),
  };
};

const event = (id: string, more: Partial<AutomationEvent> = {}): AutomationEvent => ({
  id,
  key: KNOWN,
  number: 2,
  from: 1,
  event: 'put_back',
  code: null,
  reason: 'It read less',
  scope: null,
  staffId: 's1',
  staffName: 'Ada',
  at: '2026-12-02T10:00:00.000Z',
  ...more,
});

type Sent = {
  scope: string;
  key?: string;
  tenantId?: string;
  freeze?: boolean;
  base?: boolean;
  rev: number;
};
const placeOf = (s: { scope: string; key?: string }) => `${s.scope}/${s.key ?? ''}`;

let page: Awaited<ReturnType<typeof mount>> | null = null;

async function draw() {
  const router = createRouter({
    routeTree: createRootRoute({ component: AutomationsPage }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  page = await mount(<RouterProvider router={router as never} />);
  await settle();
  return page.host;
}

const may = (...permissions: string[]) => fake.me.mockResolvedValue({ staffId: 's1', permissions });
const MANAGER = ['automations.read', 'automations.manage', 'tenants.read'];

beforeEach(() => {
  stored = new Map();
  items = [row(KNOWN)];
  for (const mock of Object.values(fake)) mock.mockReset();
  may(...MANAGER);
  fake.list.mockImplementation(async () => listAnswer());
  fake.events.mockResolvedValue({ items: [], nextCursor: null });
  fake.tenants.mockResolvedValue({
    tenants: [{ id: TENANT, name: 'Acme', subdomain: 'acme' }],
    nextCursor: null,
  });
  fake.tenantSwitches.mockImplementation(async ({ tenantId }: { tenantId: string }) => ({
    tenant: { id: tenantId, name: 'Acme' },
    items: ['', ...items.map((i) => i.key)].map((key) => ({
      key,
      ...switchAt(`tenant/${key}`),
    })),
  }));
  fake.change.mockImplementation(async (sent: Sent) => {
    const before = switchAt(placeOf(sent));
    if (sent.rev !== before.rev) throw refusal('CONFLICT', { reason: 'stale' });
    const after = {
      freeze: sent.freeze ?? before.freeze,
      base: sent.base ?? before.base,
      rev: before.rev + 1,
      setBy: 's1',
      setByName: 'Ada',
      at: '2026-12-03T10:00:00.000Z',
    };
    stored.set(placeOf(sent), after);
    return after;
  });
});
afterEach(async () => {
  await page?.unmount();
  page = null;
});

const sent = () => fake.change.mock.calls.map((call) => call[0]);
const freezeName = () => tx('automations.switch.freeze.name');
const baseName = () => tx('automations.switch.base.name');
const toggle = (root: ParentNode, which: 'freeze' | 'base') => {
  const found = root.querySelector<HTMLButtonElement>(
    `button[role="switch"][data-switch="${which}"]`,
  );
  if (!found) throw new Error(`no switch ${which}`);
  return found;
};
const allCard = (host: HTMLElement) => {
  const found = host.querySelector<HTMLElement>('[data-slot="all-switches"]');
  if (!found) throw new Error('no card for all automations');
  return found;
};
const menuName = () => tx('automations.switchesOf', { name: 'Facts from websites' });
const said = (host: HTMLElement) => host.querySelector('[data-slot="page-said"]')?.textContent;

/** Opens the menu "Switches" of the known automation and takes an entry, by keyboard. */
async function openFromMenu(host: HTMLElement, entry: string): Promise<HTMLButtonElement> {
  const opener = button(host, menuName());
  await tabTo(opener);
  await press('Enter');
  const items = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
  const wanted = items.findIndex((item) => item.textContent === entry);
  expect(wanted, entry).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < wanted; i++) await press('ArrowDown');
  expect(document.activeElement).toBe(items[wanted]);
  await press('Enter');
  await settle();
  return opener;
}

async function toSwitch(root: ParentNode, which: 'freeze' | 'base') {
  await tabTo(toggle(root, which));
  await press(' ');
}

describe('the states of the page', () => {
  it('names what is loading', async () => {
    fake.list.mockReturnValue(new Promise(() => {}));
    const host = await draw();
    expect(host.textContent).toContain(tx('automations.loading'));
  });

  it('says that there is no automation yet', async () => {
    items = [];
    const host = await draw();
    expect(host.textContent).toContain(tx('automations.empty'));
    expect(host.textContent).toContain(tx('automations.emptyText'));
  });

  it('says it when the call is refused', async () => {
    fake.list.mockRejectedValue(refusal('FORBIDDEN'));
    const host = await draw();
    expect(host.textContent).toContain(tx('pageParts.notAllowed'));
  });

  it('says it when the call failed, and asks again', async () => {
    fake.list.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
    const host = await draw();
    expect(host.textContent).toContain(tx('automations.failed'));
    const retry = button(host, tx('pageParts.retry'));
    await tabTo(retry);
    await press('Enter');
    expect(host.querySelector(`[data-automation="${KNOWN}"]`)).not.toBeNull();
  });

  it('asks for nothing without the permission', async () => {
    may('tenants.read');
    const host = await draw();
    expect(host.textContent).toContain(tx('pageParts.notAllowed'));
    expect(fake.list).not.toHaveBeenCalled();
    expect(fake.events).not.toHaveBeenCalled();
  });

  it('shows the switches as words to who may only read, also those of one tenant', async () => {
    may('automations.read', 'tenants.read');
    stored.set('all/', { ...off, freeze: true, rev: 1 });
    stored.set('tenant/', { ...off, base: true, rev: 2 });
    const host = await draw();
    expect(host.querySelectorAll('[role="switch"]')).toHaveLength(0);
    expect(buttonsIn(host, menuName())).toHaveLength(0);
    expect(buttonsIn(host, tx('automations.forTenant'))).toHaveLength(0);
    expect(allCard(host).textContent).toContain(tx('automations.switch.freeze.isOn'));
    expect(allCard(host).textContent).toContain(tx('automations.switch.base.isOff'));
    await type(field(host, tx('automations.tenant.search')), 'Ac');
    await settle();
    await tabTo(button(host, 'Acme (acme)'));
    await press('Enter');
    const every = host.querySelector('[data-tenant-switch=""]');
    expect(every?.textContent).toContain(tx('automations.switch.base.isOn'));
    // Its own switch is off, but a wider one holds: that is said beside it.
    const known = host.querySelector(`[data-tenant-switch="${KNOWN}"]`);
    expect(known?.querySelector('[data-switch="base"]')?.textContent).toBe(
      `${tx('automations.switch.base.isOff')} ${tx('automations.wider.tenant')}`,
    );
    expect(known?.querySelector('[data-switch="freeze"]')?.textContent).toBe(
      `${tx('automations.switch.freeze.isOff')} ${tx('automations.wider.all')}`,
    );
    expect(fake.change).not.toHaveBeenCalled();
  });
});

describe('what the page lists', () => {
  it('shows each automation with its versions, how it stands and the last event', async () => {
    items = [
      row(KNOWN),
      row('new.thing', {
        registered: false,
        inUse: null,
        previous: null,
        replacedAt: null,
        lastEvent: null,
      }),
      row('old.thing', { inCode: false, inUse: head(4, 'improver'), previous: null }),
    ];
    stored.set(`automation/${KNOWN}`, { ...off, freeze: true, rev: 1 });
    const host = await draw();
    const line = (key: string) => host.querySelector(`[data-automation="${key}"]`) as HTMLElement;
    const known = line(KNOWN);
    expect(known.textContent).toContain('Facts from websites');
    expect(known.textContent).toContain(tx('automations.names.knowledge_extract.purpose'));
    expect(known.querySelector('a')?.getAttribute('href')).toBe(`/automations/${KNOWN}/2`);
    expect(known.textContent).toContain(tx('automations.origin.staff'));
    expect(known.textContent).toContain(tx('automations.origin.code'));
    expect(known.textContent).toContain(tx('automations.state.frozen'));
    expect(known.textContent).not.toContain(tx('automations.state.inUse'));
    expect(known.textContent).toContain(tx('automations.event.put_back'));
    expect(known.textContent).toContain('Ada');

    const unregistered = line('new.thing');
    expect(unregistered.textContent).toContain('new.thing');
    expect(unregistered.textContent).toContain(tx('automations.state.unregistered'));
    expect(unregistered.querySelector('a')).toBeNull();

    const stale = line('old.thing');
    expect(stale.textContent).toContain(tx('automations.notInCode'));
    expect(stale.textContent).toContain(tx('automations.state.inUse'));
    expect(stale.textContent).toContain(tx('automations.origin.improver'));
    expect(host.querySelector('[data-slot="switched-for-all"]')).toBeNull();
  });

  it('says in words above the list what is switched for all', async () => {
    stored.set('all/', {
      ...off,
      freeze: true,
      base: true,
      rev: 1,
      setByName: 'Ada',
      at: '2026-12-03T10:00:00.000Z',
    });
    const host = await draw();
    const line = host.querySelector('[data-slot="switched-for-all"]');
    expect(line?.textContent).toContain(tx('automations.forAllBase'));
    expect(line?.textContent).toContain(tx('automations.forAllFreeze'));
    expect(host.querySelector(`[data-automation="${KNOWN}"]`)?.textContent).toContain(
      tx('automations.state.base'),
    );
    expect(allCard(host).textContent).toContain('Ada');
  });

  it('lists the events in words, 20 at a time', async () => {
    fake.events.mockImplementation(async (input: { cursor?: string }) =>
      input.cursor === undefined
        ? {
            items: [
              event('e1'),
              event('e2', {
                key: '',
                number: null,
                from: null,
                event: 'switched',
                reason: null,
                scope: 'all',
              }),
            ],
            nextCursor: 'next',
          }
        : {
            items: [
              event('e3', {
                event: 'upgrade_failed',
                code: 'no_upgrade',
                reason: null,
                staffId: null,
                staffName: null,
              }),
            ],
            nextCursor: null,
          },
    );
    const host = await draw();
    const events = () => host.querySelector('[data-slot="automation-events"]') as HTMLElement;
    expect(events().textContent).toContain(
      `${tx('automations.event.put_back')} ${tx('automations.event.from', { number: 1 })} ${tx('automations.event.reason', { reason: 'It read less' })}`,
    );
    expect(events().textContent).toContain(tx('automations.event.switched_all'));
    expect(events().textContent).not.toContain(tx('automations.byItself'));
    const more = button(events(), tx('automations.events.more'));
    await tabTo(more);
    await press('Enter');
    expect(fake.events.mock.calls.map((c) => c[0])).toEqual([
      { limit: 20 },
      { limit: 20, cursor: 'next' },
    ]);
    expect(events().textContent).toContain(tx('automations.eventCode.no_upgrade'));
    expect(events().textContent).toContain(tx('automations.byItself'));
    expect(buttonsIn(events(), tx('automations.events.more'))).toHaveLength(0);
  });
});

describe('the switches for all', () => {
  it('sends freeze at once and asks before the version of the code, by keyboard', async () => {
    const host = await draw();
    expect(toggle(allCard(host), 'freeze').closest('label')?.textContent).toContain(freezeName());
    await toSwitch(allCard(host), 'freeze');
    expect(sent()).toEqual([{ scope: 'all', freeze: true, rev: 0 }]);
    expect(said(host)).toContain(tx('automations.switch.freeze.isOn'));

    await toSwitch(allCard(host), 'base');
    expect(dialog().textContent).toContain(
      tx('automations.confirmBase.text', { target: tx('automations.allTarget') }),
    );
    expect(dialog().textContent).toContain('From the next run on');
    await press('Escape');
    expect(dialogs()).toBe(0);
    expect(sent()).toHaveLength(1);
    expect(document.activeElement).toBe(toggle(allCard(host), 'base'));

    await press(' ');
    await tabTo(button(dialog(), tx('automations.confirmBase.confirm')));
    await press('Enter');
    expect(sent()[1]).toEqual({ scope: 'all', base: true, rev: 1 });
    expect(dialogs()).toBe(0);
    expect(toggle(allCard(host), 'base').getAttribute('aria-checked')).toBe('true');

    // Turning it off again asks nothing.
    await click(toggle(allCard(host), 'base'));
    expect(sent()[2]).toEqual({ scope: 'all', base: false, rev: 2 });
  });

  it('reads the page again when somebody else changed it', async () => {
    const host = await draw();
    stored.set('all/', { ...off, base: true, rev: 4 });
    await click(toggle(allCard(host), 'freeze'));
    expect(allCard(host).textContent).toContain(tx('automations.staleAll'));
    expect(toggle(allCard(host), 'base').getAttribute('aria-checked')).toBe('true');
    await click(toggle(allCard(host), 'freeze'));
    expect(sent()[1]).toEqual({ scope: 'all', freeze: true, rev: 4 });
  });
});

describe('the question while another switch is still being saved', () => {
  it('stays open when that change is done, and can then be answered', async () => {
    const answer = fake.change.getMockImplementation() as (sent: Sent) => Promise<unknown>;
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    fake.change.mockImplementationOnce(async (input: Sent) => {
      await held;
      return answer(input);
    });
    const host = await draw();
    await click(toggle(allCard(host), 'freeze'));
    await click(toggle(allCard(host), 'base'));
    expect(dialogs()).toBe(1);
    release();
    await settle();
    expect(dialogs()).toBe(1);
    await click(button(dialog(), tx('automations.confirmBase.confirm')));
    expect(sent()).toEqual([
      { scope: 'all', freeze: true, rev: 0 },
      { scope: 'all', base: true, rev: 1 },
    ]);
    expect(dialogs()).toBe(0);
  });
});

describe('the switches of one automation', () => {
  it('opens from the menu, saves, and gives the focus back, all by keyboard', async () => {
    const host = await draw();
    const opener = await openFromMenu(host, tx('automations.forAutomation'));
    expect(dialog().textContent).toContain(
      tx('automations.drawer.automation', { name: 'Facts from websites' }),
    );
    await toSwitch(dialog(), 'freeze');
    expect(fake.change).not.toHaveBeenCalled();
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    expect(sent()).toEqual([
      { scope: 'automation', key: KNOWN, freeze: true, base: false, rev: 0 },
    ]);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
    expect(said(host)).toContain(tx('automations.switch.freeze.isOn'));
  });

  it('asks before the version of the code, and only then sends', async () => {
    const host = await draw();
    await openFromMenu(host, tx('automations.forAutomation'));
    await toSwitch(dialog(), 'base');
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('automations.confirmBase.title'));
    expect(fake.change).not.toHaveBeenCalled();
    await click(button(dialog(), tx('automations.confirmBase.confirm')));
    expect(sent()).toEqual([
      { scope: 'automation', key: KNOWN, freeze: false, base: true, rev: 0 },
    ]);
    expect(dialogs()).toBe(0);
  });

  it('keeps what was typed when somebody else changed it, and sends the new rev', async () => {
    const host = await draw();
    await openFromMenu(host, tx('automations.forAutomation'));
    await toSwitch(dialog(), 'freeze');
    stored.set(`automation/${KNOWN}`, { ...off, base: true, rev: 7 });
    await click(button(dialog(), 'Save'));
    expect(dialog().textContent).toContain(tx('pageParts.issue.stale'));
    expect(toggle(dialog(), 'freeze').getAttribute('aria-checked')).toBe('true');
    expect(toggle(dialog(), 'base').getAttribute('aria-checked')).toBe('true');
    await click(button(dialog(), 'Save'));
    expect(sent()[1]).toEqual({
      scope: 'automation',
      key: KNOWN,
      freeze: true,
      base: true,
      rev: 7,
    });
    expect(dialogs()).toBe(0);
  });

  it('sends nothing when nothing was changed, and says what holds through all', async () => {
    stored.set('all/', { ...off, freeze: true, rev: 1 });
    const host = await draw();
    await openFromMenu(host, tx('automations.forAutomation'));
    expect(dialog().textContent).toContain(tx('automations.wider.all'));
    await click(button(dialog(), 'Save'));
    expect(dialogs()).toBe(0);
    expect(fake.change).not.toHaveBeenCalled();
    expect(said(host)).toBe(tx('automations.unchanged'));
  });
});

describe('the switches of one tenant', () => {
  it('finds the tenant by name; nothing stored is sent with rev 0', async () => {
    const host = await draw();
    const opener = await openFromMenu(host, tx('automations.forTenant'));
    await click(button(dialog(), 'Save'));
    expect(refusalAt(field(dialog(), tx('automations.tenant.search')))).toBe(
      tx('automations.tenant.missing'),
    );
    await type(field(dialog(), tx('automations.tenant.search')), 'Ac');
    await settle();
    expect(fake.tenants).toHaveBeenLastCalledWith({ search: 'Ac', status: 'active' });
    await tabTo(button(dialog(), 'Acme (acme)'));
    await press('Enter');
    expect(dialog().textContent).toContain(tx('automations.tenant.chosen', { name: 'Acme' }));
    expect(document.activeElement).toBe(button(dialog(), tx('automations.tenant.another')));
    expect((field(dialog(), tx('automations.tenant.automation')) as HTMLSelectElement).value).toBe(
      KNOWN,
    );
    await toSwitch(dialog(), 'freeze');
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    expect(sent()).toEqual([
      { scope: 'tenant', tenantId: TENANT, key: KNOWN, freeze: true, base: false, rev: 0 },
    ]);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('takes the id without tenants.read, and sends the stored rev for every automation', async () => {
    may('automations.read', 'automations.manage');
    stored.set('tenant/', { ...off, freeze: true, rev: 5 });
    const host = await draw();
    const opener = button(allCard(host), tx('automations.forTenant'));
    await tabTo(opener);
    await press('Enter');
    await type(field(dialog(), tx('automations.tenant.id')), TENANT);
    await press('Enter');
    expect(fake.tenantSwitches).toHaveBeenCalledWith({ tenantId: TENANT });
    expect(fake.tenants).not.toHaveBeenCalled();
    expect(toggle(dialog(), 'freeze').getAttribute('aria-checked')).toBe('true');
    await toSwitch(dialog(), 'base');
    await tabTo(button(dialog(), 'Save'));
    await press('Enter');
    expect(dialog().textContent).toContain(baseName());
    await tabTo(button(dialog(), tx('automations.confirmBase.confirm')));
    await press('Enter');
    expect(sent()).toEqual([
      { scope: 'tenant', tenantId: TENANT, freeze: true, base: true, rev: 5 },
    ]);
    expect(dialogs()).toBe(0);
    expect(document.activeElement).toBe(opener);
  });

  it('says that more tenants match than are listed', async () => {
    fake.tenants.mockImplementation(async ({ search }: { search: string }) => ({
      tenants: [{ id: TENANT, name: 'Acme', subdomain: 'acme' }],
      nextCursor: search === 'A' ? 'next' : null,
    }));
    const host = await draw();
    await click(button(allCard(host), tx('automations.forTenant')));
    const search = field(dialog(), tx('automations.tenant.search'));
    await type(search, 'A');
    await settle();
    expect(dialog().textContent).toContain(tx('automations.tenant.more'));
    await type(search, 'Ac');
    await settle();
    expect(dialog().textContent).not.toContain(tx('automations.tenant.more'));
  });

  it('says at the field that there is no such tenant', async () => {
    may('automations.read', 'automations.manage');
    fake.tenantSwitches.mockRejectedValue(refusal('NOT_FOUND'));
    const host = await draw();
    await click(button(allCard(host), tx('automations.forTenant')));
    await type(field(dialog(), tx('automations.tenant.id')), TENANT);
    await click(button(dialog(), tx('automations.tenant.show')));
    expect(refusalAt(field(dialog(), tx('automations.tenant.id')))).toBe(
      tx('automations.tenant.notFound'),
    );
  });
});
