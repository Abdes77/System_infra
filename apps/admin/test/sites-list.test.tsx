// `/sites` (TWS12S09, autobuild/SPEC.md Q45.1201 and Q45.1203): the list with its filters in the
// address, and the switch of every website, by the page's address against the faked staff API; the
// switch once more on the real client with `fetch` faked (board order 160).
import type { SiteSwitch, StaffSite } from '@erp/api-contract-admin';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { hrefOf, sitesHref, typedAddress } from '../src/routes/sites/words';
import { validateSitesSearch } from '../src/views/care/routes';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  dialog,
  dialogs,
  endCase,
  field,
  gate,
  i18n,
  loadStaff,
  press,
  refusal,
  refusalAt,
  renderStaff,
  renderStaffOverFetch,
  settle,
  staffApi,
  tx,
  type,
  until,
} from './care-support';

const fake = vi.hoisted(() => ({ real: false }));
vi.mock('@orpc/client', async (actual) => {
  const mocked = (await import('./care-support')).orpcMock;
  const real = await actual<typeof import('@orpc/client')>();
  return {
    ...real,
    createORPCClient: (...args: Parameters<typeof real.createORPCClient>) =>
      fake.real ? real.createORPCClient(...args) : mocked.createORPCClient(),
  };
});

let page: Awaited<ReturnType<typeof renderStaff>>;
await loadStaff('/sites');
afterEach(async () => {
  await endCase();
  fake.real = false;
});

const READER = ['sites.read'];
const OWNER = ['sites.read', 'sites.switch'];
const TENANT = '0b9e3c5a-1f2d-4c3b-8a7e-5d6f7a8b9c0d';

const siteOf = (n: number, more: Partial<StaffSite> = {}): StaffSite => ({
  tenantId: TENANT,
  tenantName: `Company ${n}`,
  siteId: `00000000-0000-4000-8000-00000000000${n}`,
  mainAddress: `www.company-${n}.example.test`,
  freeAddress: `company-${n}.sites.example.test`,
  status: 'live',
  stoppedCode: null,
  flagged: false,
  liveAt: '2026-12-20T08:00:00.000Z',
  changedAt: '2026-12-21T09:00:00.000Z',
  ...more,
});
const ON: SiteSwitch = { on: true, changedAt: null, changedBy: null };
const OFF: SiteSwitch = { on: false, changedAt: '2026-12-30T10:00:00.000Z', changedBy: 'staff-9' };

const LIST = 'staff.sites.list';
const GET = 'staff.sites.getSwitch';
const TURN = 'staff.sites.switch';
async function open(
  address = '/sites',
  answers: Answers = {},
  permissions = OWNER,
): Promise<ReturnType<typeof staffApi>> {
  const staff = staffApi(
    {
      [LIST]: { sites: [siteOf(1)], nextCursor: null },
      [GET]: ON,
      ...answers,
    },
    permissions,
  );
  page = await renderStaff(address);
  return staff;
}
const rows = () => [...page.host.querySelectorAll<HTMLElement>('[data-site]')];
const row = (n: number): HTMLElement => {
  const found = rows().find((one) => one.dataset.site === siteOf(n).siteId);
  if (!found) throw new Error(`no row of website ${n}`);
  return found;
};
const text = (selector: string) => page.host.querySelector(selector)?.textContent ?? null;
const here = () => window.location.pathname + window.location.search;

describe('the list', () => {
  it('each state in words, what waits, when it went online and when it changed', async () => {
    await open('/sites', {
      [LIST]: {
        sites: [
          siteOf(1),
          siteOf(2, { status: 'new', liveAt: null, mainAddress: null, freeAddress: null }),
          siteOf(3, { status: 'paused' }),
          siteOf(4, { status: 'stopped', stoppedCode: 'fraud' }),
          siteOf(5, { flagged: true, mainAddress: 'company-5.sites.example.test' }),
          siteOf(6, { status: 'stopped', stoppedCode: 'of_a_later_day' }),
        ],
        nextCursor: null,
      },
    });
    const cells = (n: number) => row(n).textContent;
    expect(cells(1)).toContain(tx('sites.status.live'));
    expect(cells(1)).toContain('www.company-1.example.test');
    expect(cells(1)).toContain('company-1.sites.example.test');
    expect(cells(1)).toContain('Dec 20, 2026');
    expect(cells(1)).toContain('Dec 21, 2026');
    expect(cells(1)).toContain(tx('sites.waits.no'));
    expect(cells(2)).toContain(tx('sites.status.new'));
    expect(cells(2)).toContain(tx('sites.noAddress'));
    expect(cells(2)).toContain(tx('sites.neverLive'));
    expect(cells(3)).toContain(tx('sites.status.paused'));
    expect(cells(4)).toContain(tx('sites.status.stopped'));
    expect(cells(4)).toContain(tx('sites.stopCode.fraud'));
    expect(cells(5)).toContain(tx('sites.waits.flagged'));
    // The free address is the main one: said once.
    expect(cells(5)?.split('company-5.sites.example.test')).toHaveLength(2);
    expect(cells(6)).toContain('of_a_later_day');
    expect(page.host.querySelector('[data-care-page="care-page:sites"]')).not.toBeNull();
  });

  it('an address opens in a new tab, and is text alone while it waits or is stopped', async () => {
    await open('/sites', {
      [LIST]: {
        sites: [
          siteOf(1),
          siteOf(2, { flagged: true }),
          siteOf(3, { status: 'stopped', stoppedCode: 'other' }),
        ],
        nextCursor: null,
      },
    });
    const out = (n: number) => [...row(n).querySelectorAll<HTMLAnchorElement>('a[target]')];
    expect(out(1).map((a) => a.getAttribute('href'))).toEqual([
      'https://www.company-1.example.test/',
      'https://company-1.sites.example.test/',
    ]);
    for (const a of out(1)) {
      expect(a.target).toBe('_blank');
      expect(a.rel).toBe('noopener noreferrer nofollow');
      expect(a.textContent).toContain(tx('sites.newTab'));
    }
    expect(out(2)).toEqual([]);
    expect(out(3)).toEqual([]);
  });

  it('the row leads to the page of its website, the company to its page', async () => {
    await open('/sites', {}, [...OWNER, 'tenants.read']);
    const links = [...row(1).querySelectorAll<HTMLAnchorElement>('a:not([target])')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      `/sites/${TENANT}/${siteOf(1).siteId}`,
      `/tenants/${TENANT}`,
    ]);
    // Every row has the same word: its name says which website.
    expect(links[0]?.getAttribute('aria-label')).toBe(
      tx('sites.openOne', { name: 'www.company-1.example.test' }),
    );
    expect(links[0]?.getAttribute('aria-label')).toContain(links[0]?.textContent);
    expect(links[1]?.textContent).toBe('Company 1');
  });

  it('the company is a name alone for who may not open its page', async () => {
    await open('/sites', {}, READER);
    expect(row(1).textContent).toContain('Company 1');
    // The one link inside the console leads to the website.
    expect(
      [...row(1).querySelectorAll('a:not([target])')].map((a) => a.getAttribute('href')),
    ).toEqual([`/sites/${TENANT}/${siteOf(1).siteId}`]);
  });

  it('the time of the approval is not called the time since when it is online', () => {
    // `liveAt` is when a person said yes to the version, also of a website that is paused or stopped.
    expect(tx('sites.column.live')).not.toMatch(/online|since/i);
  });

  it('foreign text stays text: markup, marks of direction, 300 characters', async () => {
    const name = `<img src=x onerror=alert(1)>\u202e\u200f${'x'.repeat(300)}`;
    const address = `"><script>alert(1)</script>${'y'.repeat(300)}`;
    await open('/sites', {
      [LIST]: {
        sites: [siteOf(1, { tenantName: name, mainAddress: address, freeAddress: 'javascript:1' })],
        nextCursor: null,
      },
    });
    expect(row(1).textContent).toContain(name);
    expect(row(1).textContent).toContain(address);
    expect(page.host.querySelector('img[src="x"], script')).toBeNull();
    expect(row(1).querySelectorAll('a[target]')).toHaveLength(0);
    // Each stands by itself, so its marks turn nothing around it.
    expect([...row(1).querySelectorAll('bdi')].map((el) => el.textContent)).toEqual([
      address,
      'javascript:1',
      name,
    ]);
  });

  it('a second page; a website that moved meanwhile stands once', async () => {
    const staff = await open('/sites', {
      [LIST]: (input: { cursor?: string }) =>
        input.cursor === 'next'
          ? { sites: [siteOf(2), siteOf(3)], nextCursor: null }
          : { sites: [siteOf(1), siteOf(2)], nextCursor: 'next' },
    });
    expect(rows()).toHaveLength(2);
    await click(button(page.host, tx('sites.more')));
    await until(() => expect(rows()).toHaveLength(3));
    expect(staff.inputs(LIST)).toEqual([{}, { cursor: 'next' }]);
    expect(buttonsIn(page.host, tx('sites.more'))).toHaveLength(0);
    // The focus goes on with the first new row.
    expect(row(3).contains(document.activeElement)).toBe(true);
  });

  it('a second page that fails is said at its button, and the list stays', async () => {
    await open('/sites', {
      [LIST]: (input: { cursor?: string }) => {
        if (input.cursor) throw refusal('INTERNAL_SERVER_ERROR');
        return { sites: [siteOf(1)], nextCursor: 'next' };
      },
    });
    await click(button(page.host, tx('sites.more')));
    await until(() => expect(page.host.textContent).toContain(tx('sites.moreFailed')));
    expect(rows()).toHaveLength(1);
  });

  it('loading, failed and tried again, empty', async () => {
    const wait = gate();
    const staff = await open('/sites', { [LIST]: after(wait, { sites: [], nextCursor: null }) });
    expect(page.host.textContent).toContain(tx('sites.loading'));
    await wait.open();
    await until(() => expect(page.host.textContent).toContain(tx('sites.emptyText')));
    await endCase();

    Object.assign(staff.answers, {});
    const again = await open('/sites', { [LIST]: refusal('INTERNAL_SERVER_ERROR') });
    await until(() => expect(page.host.textContent).toContain(tx('sites.failed')));
    again.answers[LIST] = { sites: [siteOf(1)], nextCursor: null };
    await click(button(page.host, tx('pageParts.retry')));
    await until(() => expect(rows()).toHaveLength(1));
  });

  it('a list that could not be read again says of when it is', async () => {
    const staff = await open();
    expect(rows()).toHaveLength(1);
    staff.answers[LIST] = refusal('INTERNAL_SERVER_ERROR');
    void page.client.invalidateQueries({ queryKey: ['sites', 'list'] });
    await until(() => expect(page.host.querySelector('[data-slot="stale"]')).not.toBeNull());
    expect(rows()).toHaveLength(1);
  });
});

describe('the filters', () => {
  it('are read from the address and sent as they are', async () => {
    const staff = await open(
      `/sites?status=paused&flagged=1&address=www.company-1.example.test&tenant=${TENANT}`,
    );
    expect(staff.inputs(LIST)).toEqual([
      {
        status: 'paused',
        flagged: true,
        address: 'www.company-1.example.test',
        tenantId: TENANT,
      },
    ]);
    expect(field(page.host, tx('sites.filter.status')).value).toBe('paused');
    expect(field(page.host, tx('sites.filter.address')).value).toBe('www.company-1.example.test');
    expect((field(page.host, tx('sites.filter.flagged')) as HTMLInputElement).checked).toBe(true);
    expect(text('[data-slot="one-tenant"]')).toContain('Company 1');
  });

  it('each is kept in the address, beside the others, and Back takes it off again', async () => {
    const staff = await open(`/sites?tenant=${TENANT}`);
    const select = field(page.host, tx('sites.filter.status')) as HTMLSelectElement;
    select.value = 'stopped';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(here()).toBe(`/sites?status=stopped&tenant=${TENANT}`);
    await click(field(page.host, tx('sites.filter.flagged')));
    expect(here()).toBe(`/sites?status=stopped&flagged=1&tenant=${TENANT}`);
    const address = field(page.host, tx('sites.filter.address'));
    await type(address, ' HTTPS://WWW.Company-1.example.test/prices?x=1 ');
    address.focus();
    await press('Enter');
    expect(here()).toBe(
      `/sites?status=stopped&flagged=1&address=www.company-1.example.test&tenant=${TENANT}`,
    );
    await until(() =>
      expect(staff.inputs(LIST).at(-1)).toEqual({
        status: 'stopped',
        flagged: true,
        address: 'www.company-1.example.test',
        tenantId: TENANT,
      }),
    );
    await click(button(page.host, tx('sites.filter.allTenants')));
    expect(here()).toBe('/sites?status=stopped&flagged=1&address=www.company-1.example.test');
    page.router.history.back();
    await until(() => expect(here()).toContain(`tenant=${TENANT}`));
  });

  it('nothing found: says so and shows every website again', async () => {
    await open('/sites?address=www.nobody.example.test', {
      [LIST]: (input: { address?: string }) => ({
        sites: input.address ? [] : [siteOf(1)],
        nextCursor: null,
      }),
    });
    expect(page.host.textContent).toContain(tx('sites.emptyAddress'));
    await click(button(page.host, tx('sites.showAll')));
    await until(() => expect(rows()).toHaveLength(1));
    expect(here()).toBe('/sites');
    expect(field(page.host, tx('sites.filter.address')).value).toBe('');
  });

  it('nothing found with a second filter: does not say that the address does not exist', async () => {
    await open('/sites?status=stopped&address=www.company-1.example.test', {
      [LIST]: { sites: [], nextCursor: null },
    });
    expect(page.host.textContent).toContain(tx('sites.emptyFilterText'));
    expect(page.host.textContent).not.toContain(tx('sites.emptyAddress'));
  });

  it('what a filter found is heard: the focus stays at the filter', async () => {
    await open('/sites', {
      [LIST]: (input: { flagged?: boolean }) => ({
        sites: input.flagged ? [siteOf(1)] : [siteOf(1), siteOf(2)],
        nextCursor: null,
      }),
    });
    const said = page.host.querySelector('[data-slot="sites-found"]');
    expect(said?.getAttribute('role')).toBe('status');
    expect(said?.textContent).toBe('2 websites are shown.');
    await click(field(page.host, tx('sites.filter.flagged')));
    await until(() => expect(said?.textContent).toBe('1 website is shown.'));
    expect(said?.isConnected).toBe(true);
  });

  it('the list and the box of its table have a name each', async () => {
    await open();
    const names = [...page.host.querySelectorAll('[data-care-page] section[aria-label]')].map(
      (el) => el.getAttribute('aria-label'),
    );
    expect(names.length).toBeGreaterThan(1);
    expect(new Set(names).size).toBe(names.length);
  });

  it('a company of the address that is no id is not asked for', () => {
    expect(validateSitesSearch({ tenant: '-'.repeat(36) })).toEqual({});
  });

  it('what is no address is refused at its field, once, and no list is drawn', async () => {
    const staff = await open('/sites?address=company', {
      [LIST]: refusal('VALIDATION', { issues: [{ path: 'address', code: 'invalid_hostname' }] }),
    });
    await until(() =>
      expect(refusalAt(field(page.host, tx('sites.filter.address')))).toBe(
        tx('sites.filter.addressRefused'),
      ),
    );
    expect(staff.count(LIST)).toBe(1);
    expect(page.host.querySelector('[data-slot="sites"]')).toBeNull();
    expect(page.host.textContent).not.toContain(tx('sites.failed'));
  });

  it('an address of the page that somebody made up asks for nothing wrong', () => {
    const raw = { status: 'gone', flagged: 'yes', address: '  ', tenant: 'x' };
    expect(validateSitesSearch(raw)).toEqual({});
    expect(validateSitesSearch({ flagged: '1', address: 12 })).toEqual({
      flagged: 1,
      address: '12',
    });
    const all = { status: 'new', flagged: 1, address: 'a.example.test', tenant: TENANT } as const;
    const query = Object.fromEntries(new URL(sitesHref(all), 'https://x.test').searchParams);
    expect(validateSitesSearch(query)).toEqual(all);
    expect(typedAddress('http://a.example.test#x')).toBe('a.example.test');
    expect(hrefOf('a.example.test', { status: 'live', flagged: false })).toBe(
      'https://a.example.test/',
    );
    for (const host of ['a.example.test/x', 'a b.test', 'x@a.test', 'localhost', 'a..test', '']) {
      expect(hrefOf(host, { status: 'live', flagged: false })).toBeNull();
    }
  });
});

describe('who may', () => {
  it('a role without `sites.read` is told so and nothing is asked', async () => {
    const staff = await open('/sites', {}, ['tenants.read', 'sites.switch']);
    expect(text('[data-slot="not-allowed"]')).toBe(tx('pageParts.notAllowed'));
    expect(staff.count(LIST)).toBe(0);
    expect(staff.count(GET)).toBe(0);
    expect(page.host.querySelector('nav a[href="/sites"]')).toBeNull();
  });

  it('a role that only reads sees the state and no button; off is a warning for it too', async () => {
    await open('/sites', { [GET]: OFF }, READER);
    const strip = page.host.querySelector('[data-slot="switch-strip"]');
    expect(strip?.getAttribute('role')).toBe('alert');
    expect(strip?.textContent).toContain(tx('sites.switch.off'));
    expect(strip?.textContent).toContain('Dec 30, 2026');
    expect(strip?.querySelector('button')).toBeNull();
    expect(page.host.querySelector('a[href="/sites"]')?.textContent).toBe(tx('sites.nav'));
  });
});

describe('the switch for all', () => {
  const ask = async () => {
    await click(button(page.host, tx('sites.switch.turnOff')));
    return dialog();
  };
  const confirmOff = () => button(dialog(), tx('sites.switch.askOff.confirm'));
  const typeReason = (why: string) => type(field(dialog(), tx('sites.reason.label')), why);

  it('asks first, says it is about every company, takes a reason, and sends the state it saw', async () => {
    const staff = await open('/sites', { [TURN]: { ...OFF } });
    expect(text('[data-slot="switch-strip"]')).toContain(tx('sites.switch.never'));
    const question = await ask();
    expect(question.textContent).toContain(tx('sites.switch.askOff.title'));
    expect(question.textContent).toContain(tx('sites.switch.askOff.text'));
    expect(tx('sites.switch.askOff.text')).toContain('90 seconds');
    expect(confirmOff().disabled).toBe(true);
    await typeReason('ab');
    expect(confirmOff().disabled).toBe(true);
    await typeReason('x'.repeat(501));
    expect(confirmOff().disabled).toBe(true);
    await typeReason('  A false bank  ');
    staff.answers[GET] = OFF;
    await click(confirmOff());
    await until(() => expect(dialogs()).toBe(0));
    expect(staff.inputs(TURN)).toEqual([{ on: false, expected: true, reason: 'A false bank' }]);
    expect(text('[data-slot="told-done"]')).toBe(tx('sites.switch.doneOff'));
    expect(text('[data-slot="switch-strip"]')).toContain(tx('sites.switch.off'));
    expect(button(page.host, tx('sites.switch.turnOn'))).toBeTruthy();
  });

  it('on again is asked too', async () => {
    const staff = await open('/sites', { [GET]: OFF, [TURN]: ON });
    await click(button(page.host, tx('sites.switch.turnOn')));
    expect(dialog().textContent).toContain(tx('sites.switch.askOn.text'));
    await typeReason('It is over');
    staff.answers[GET] = ON;
    await click(button(dialog(), tx('sites.switch.askOn.confirm')));
    await until(() => expect(text('[data-slot="told-done"]')).toBe(tx('sites.switch.doneOn')));
    expect(staff.inputs(TURN)).toEqual([{ on: true, expected: false, reason: 'It is over' }]);
  });

  it('the result is no longer said when somebody else turned the switch back', async () => {
    const staff = await open('/sites', { [TURN]: OFF });
    await ask();
    await typeReason('A false bank');
    staff.answers[GET] = OFF;
    await click(confirmOff());
    await until(() => expect(text('[data-slot="told-done"]')).toBe(tx('sites.switch.doneOff')));
    staff.answers[GET] = { ...ON, changedAt: '2026-12-30T11:00:00.000Z', changedBy: 'staff-8' };
    void page.client.invalidateQueries({ queryKey: ['sites', 'switch'] });
    await until(() => expect(text('[data-slot="switch-strip"]')).toContain(tx('sites.switch.on')));
    expect(text('[data-slot="told-done"]')).toBe('');
  });

  it('an answer that comes after somebody else signed in does not stop their reading', async () => {
    const turned = gate();
    const read = gate();
    const staff = await open('/sites', { [TURN]: after(turned, OFF) });
    await ask();
    await typeReason('A false bank');
    await click(confirmOff());
    await until(() => expect(staff.count(TURN)).toBe(1));
    staff.answers[GET] = after(read, OFF);
    staff.somebodyElse();
    void page.client.invalidateQueries({ queryKey: ['me'] });
    await until(() => expect(staff.count(GET)).toBe(2));
    await turned.open();
    await read.open();
    await until(() => expect(text('[data-slot="switch-strip"]')).toContain(tx('sites.switch.off')));
    expect(text('[data-slot="told-done"]')).toBe('');
  });

  it('the warning and what waits are no dark red text, which a dark design hides', async () => {
    await open('/sites', {
      [GET]: OFF,
      [LIST]: { sites: [siteOf(1, { flagged: true })], nextCursor: null },
    });
    const strip = page.host.querySelector('[data-slot="switch-strip"]');
    expect(strip?.className).toContain('border-destructive');
    expect(strip?.querySelector('[class*="text-destructive"]')).toBeNull();
    expect(row(1).querySelector('[data-waits] [class*="text-destructive"]')).toBeNull();
  });

  it('on again promises no more than the server does: in time, and not every website', () => {
    for (const key of ['askOn.text', 'doneOn'])
      expect(tx(`sites.switch.${key}`)).toContain('ithin 90 seconds');
    expect(tx('sites.switch.askOn.text')).toContain('another reason');
    expect(tx('sites.switch.offText')).toContain('90 seconds');
    // The state of one website is its own: some can be paused while the switch is on.
    expect(tx('sites.switch.on')).toContain('switch');
  });

  it('`stale`: the new state is shown and has to be asked about anew', async () => {
    const staff = await open('/sites', { [TURN]: refusal('CONFLICT', { reason: 'stale' }) });
    await ask();
    await typeReason('A false bank');
    staff.answers[GET] = OFF;
    await click(confirmOff());
    await until(() =>
      expect(text('[data-slot="told-warning"]')).toBe(tx('sites.switch.refused.stale')),
    );
    await until(() => expect(text('[data-slot="switch-strip"]')).toContain(tx('sites.switch.off')));
    expect(dialogs()).toBe(0);
    expect(staff.count(TURN)).toBe(1);
    expect(button(page.host, tx('sites.switch.turnOn'))).toBeTruthy();
  });

  it('another person signed in meanwhile: nothing is sent, and the page is theirs', async () => {
    const staff = await open('/sites', { [TURN]: OFF });
    await ask();
    await typeReason('A false bank');
    staff.somebodyElse();
    await click(confirmOff());
    await until(() => expect(dialogs()).toBe(0));
    await settle(20);
    expect(staff.count(TURN)).toBe(0);
  });

  it('who is signed in cannot be checked: nothing is sent, and it says so', async () => {
    const staff = await open('/sites', { [TURN]: OFF });
    await ask();
    await typeReason('A false bank');
    staff.answers['staff.me'] = new TypeError('Failed to fetch');
    await click(confirmOff());
    await until(() =>
      expect(document.body.textContent).toContain(tx('pageParts.issue.who_unread')),
    );
    expect(staff.count(TURN)).toBe(0);
  });

  it('a refused reason is said at its field; no answer says that nobody knows', async () => {
    const staff = await open('/sites', {
      [TURN]: refusal('VALIDATION', { issues: [{ path: 'reason', code: 'too_short' }] }),
    });
    await ask();
    await typeReason('abc');
    await click(confirmOff());
    await until(() =>
      expect(refusalAt(field(dialog(), tx('sites.reason.label')))).toBe(
        tx('sites.reason.too_short'),
      ),
    );
    staff.answers[TURN] = new Error('the connection broke');
    await typeReason('abcd');
    await click(confirmOff());
    await until(() => expect(text('[data-slot="told-warning"]')).toBe(tx('sites.switch.noAnswer')));
    expect(staff.count(GET)).toBeGreaterThan(1);
  });

  it('closed by Escape: nothing is sent and the focus is back at the button', async () => {
    const staff = await open();
    await ask();
    await press('Escape');
    await until(() => expect(dialogs()).toBe(0));
    expect(staff.count(TURN)).toBe(0);
    expect(document.activeElement).toBe(button(page.host, tx('sites.switch.turnOff')));
  });

  it('a state that cannot be read is no state: no button, and "Try again"', async () => {
    await open('/sites', { [GET]: refusal('INTERNAL_SERVER_ERROR') });
    await until(() => expect(page.host.textContent).toContain(tx('sites.switch.failed')));
    expect(page.host.querySelector('[data-slot="switch-strip"]')).toBeNull();
    expect(rows()).toHaveLength(1);
  });

  it('really sends its request', async () => {
    fake.real = true;
    const real = await renderStaffOverFetch(
      '/sites',
      { [LIST]: { sites: [], nextCursor: null }, [GET]: ON, [TURN]: OFF },
      OWNER,
    );
    page = real;
    await until(() => expect(buttonsIn(page.host, tx('sites.switch.turnOff'))).toHaveLength(1));
    await ask();
    await typeReason('A false bank');
    await click(confirmOff());
    await until(() => expect(real.sent('staff/sites/switch')).toHaveLength(1));
    expect(real.sent('staff/sites/switch')[0]?.input).toEqual({
      on: false,
      expected: true,
      reason: 'A false bank',
    });
  });
});

it('the menu entry holds no word by which browser tests find another one', () => {
  for (const word of ['Upgrades', 'Operations'])
    expect(i18n.t('admin:sites.nav')).not.toContain(word);
});
