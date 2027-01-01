// `/sites/$tenantId/$siteId` (TWS12S10, autobuild/SPEC.md Q45.1201, Q45.1202, Q45.1204, Q45.1209):
// one website, what may be done with it by which right, each question and each refusal in words, and
// the drawer of a waiting version, by the page's address against the faked staff API.
import type { StaffSiteDetail, StaffSiteLook } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { kindOf, mainDomainOf, money } from '../src/routes/sites/words';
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
  renderStaff,
  settle,
  staffApi,
  tx,
  type,
  until,
} from './care-support';

vi.mock('@orpc/client', async () => (await import('./care-support')).orpcMock);

const TENANT = '0b9e3c5a-1f2d-4c3b-8a7e-5d6f7a8b9c0d';
const SITE = '00000000-0000-4000-8000-000000000001';
const VERSION = '00000000-0000-4000-8000-00000000aaaa';
const FLAG = '00000000-0000-4000-8000-00000000f001';
const NEWER = '00000000-0000-4000-8000-00000000f002';
const ADDRESS = `/sites/${TENANT}/${SITE}`;

/** The main domain: the console stands at `admin.` before it. */
const MAIN_DOMAIN = 'vanyre.example.test';
const consoleAt = (origin: string) =>
  (window as unknown as { happyDOM: { setURL(url: string): void } }).happyDOM.setURL(origin);
const BEFORE = window.location.href;
consoleAt(`http://admin.${MAIN_DOMAIN}:3001/`);
afterAll(() => consoleAt(BEFORE));

let page: Awaited<ReturnType<typeof renderStaff>>;
await loadStaff(ADDRESS);
afterEach(endCase);

const READER = ['sites.read'];
const JUDGE = ['sites.read', 'sites.manage'];
const MAIN = ['sites.read', 'sites.mainDomain', 'tenants.read'];
const ALL = [...JUDGE, 'sites.mainDomain', 'tenants.read'];

const GET = 'staff.sites.get';
const LOOK = 'staff.sites.look';
const STOP = 'staff.sites.stop';
const END = 'staff.sites.endStop';
const CLEAR = 'staff.sites.clear';
const GIVE = 'staff.sites.giveMainDomain';
const BUILD = 'staff.sites.build';
const OVERRIDES = 'overrides.get';

const address = (hostname: string, more: object = {}) => ({
  hostname,
  kind: 'subdomain' as const,
  status: 'active' as const,
  requestedAt: '2026-12-01T08:00:00.000Z',
  verifiedAt: '2026-12-02T08:00:00.000Z',
  failingSince: null,
  ...more,
});

const waiting = {
  versionId: VERSION,
  number: 4,
  createdAt: '2026-12-29T08:00:00.000Z',
  codes: ['asks_for_secrets_1a2b3c4d', 'asks_for_secrets_99999999', 'brand_0f0f0f0f'],
  flagId: FLAG,
  flaggedAt: '2026-12-30T08:00:00.000Z',
};

const detail = (more: Partial<StaffSiteDetail> = {}): StaffSiteDetail => ({
  tenantId: TENANT,
  tenantName: 'Harbour Ltd',
  siteId: SITE,
  mainAddress: 'harbour.sites.example.test',
  freeAddress: 'harbour.sites.example.test',
  status: 'live',
  stoppedCode: null,
  flagged: false,
  liveAt: '2026-12-20T08:00:00.000Z',
  changedAt: '2026-12-21T09:00:00.000Z',
  name: 'Harbour Ceramics',
  rev: 7,
  addresses: [address('harbour.sites.example.test')],
  live: { number: 3, createdAt: '2026-12-19T08:00:00.000Z' },
  previous: { number: 2, createdAt: '2026-12-10T08:00:00.000Z' },
  lastYes: { at: '2026-12-20T08:00:00.000Z', purpose: 'go_live' },
  waiting: [],
  sums: {
    days: 30,
    outcomes: [
      { kind: 'lead', count: 12, money: [] },
      { kind: 'booking', count: 0, money: [] },
      { kind: 'sale', count: 2, money: [{ currency: 'EUR', amountMinor: 12345 }] },
    ],
    visits: null,
  },
  measures: { hours: 24, requests: 4100, errors: 3, slow: 5, refused: 7, failedEntries: 1 },
  canBuild: false,
  ...more,
});
const FLAGGED = () => detail({ flagged: true, waiting: [waiting] });
const STOPPED = () => detail({ status: 'stopped', stoppedCode: 'fraud' });

const look = (more: Partial<StaffSiteLook> = {}): StaffSiteLook => ({
  versionId: VERSION,
  number: 4,
  waits: true,
  flagId: FLAG,
  codes: waiting.codes,
  findings: [
    { code: 'asks_for_secrets_1a2b3c4d', page: 'home', section: 's1', text: 'Type your password' },
    { code: 'brand_0f0f0f0f', page: null, section: null, text: 'Bigbank' },
  ],
  pages: [
    {
      key: 'home',
      texts: [{ section: 's1', text: 'Type your password here' }],
      links: ['https://bad.example.test/x'],
    },
  ],
  cut: false,
  ...more,
});

const overrides = (staff: boolean | null) => ({
  features: [{ key: 'staff', override: staff, enabled: staff === true }],
});

/** No server but for the sign-out, which the console waits for. */
const signOutAnswers: typeof fetch = async (input) =>
  new Response(null, { status: String(input) === '/api/auth/sign-out' ? 200 : 404 });

async function open(answers: Answers = {}, permissions = ALL, at = ADDRESS) {
  const staff = staffApi(
    { [GET]: detail(), [OVERRIDES]: overrides(false), ...answers },
    permissions,
  );
  page = await renderStaff(at, signOutAnswers);
  return staff;
}

const text = (selector: string) => page.host.querySelector(selector)?.textContent ?? '';
const body = () => page.host.textContent ?? '';
const here = () => window.location.pathname + window.location.search;
const actions = () =>
  page.host.querySelector<HTMLElement>('[data-slot="site-actions"]') as HTMLElement;
const told = (tone: 'done' | 'warning', within: ParentNode = page.host) =>
  within.querySelector(`[data-slot="told-${tone}"]`)?.textContent ?? '';
const drawer = (): HTMLElement => {
  const found = document.querySelector<HTMLElement>('[data-slot="sheet-content"]');
  if (!found) throw new Error('no drawer');
  return found;
};
/** The question that lies on top. */
const question = (): HTMLElement => {
  const found = [...document.querySelectorAll<HTMLElement>('[data-slot="dialog-content"]')].at(-1);
  if (!found) throw new Error('no question');
  return found;
};
const questions = () => document.querySelectorAll('[data-slot="dialog-content"]').length;
const reason = (why = 'Reported by two people') =>
  type(field(question(), tx('sites.reason.label')), why);
const choose = async (label: string, value: string) => {
  const select = field(question(), label) as HTMLSelectElement;
  select.value = value;
  select.dispatchEvent(new Event('change', { bubbles: true }));
  await settle();
};
const ask = async (label: string) => {
  await click(button(actions(), tx(label)));
  return question();
};
const answer = (label: string) => button(question(), tx(label));
const openDrawer = async () => {
  await click(button(page.host, tx('sites.look.open')));
  await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
  return drawer();
};

describe('one website', () => {
  it('state, company, addresses, versions, the last yes, sums, numbers and the log', async () => {
    await open({ [GET]: detail() });
    expect(body()).toContain(tx('sites.one.intro'));
    const head = text('[data-slot="site-head"]');
    expect(head).toContain('Harbour Ceramics');
    expect(head).toContain('Harbour Ltd');
    expect(head).toContain(tx('sites.status.live'));
    const versions = text('[data-slot="site-versions"]');
    expect(versions).toContain('Version 3');
    expect(versions).toContain('Version 2');
    expect(versions).toContain('to put it online');
    expect(versions).toContain(tx('sites.one.cannotBuild'));
    expect(text('[data-slot="site-addresses"]')).toContain('harbour.sites.example.test');
    const sums = text('[data-slot="site-sums"]');
    expect(sums).toContain('12');
    expect(sums).toContain('€123.45');
    expect(sums).toContain(tx('sites.one.notCounted'));
    for (const key of ['requests', 'errors', 'slow', 'refused', 'failedEntries'] as const) {
      const measure = text(`[data-measure="${key}"]`);
      expect(measure).toContain(tx(`sites.one.measure.${key}.text`));
    }
    expect(text('[data-measure="requests"]')).toContain('4,100');
    expect(text('[data-slot="site-waiting"]')).toContain(tx('sites.one.nothingWaits'));
  });

  it('stopped says why; what waits is said in words, without the hash of a code', async () => {
    await open({
      [GET]: detail({
        status: 'stopped',
        stoppedCode: 'fraud',
        flagged: true,
        waiting: [{ ...waiting, codes: [...waiting.codes, 'of_a_later_day_12345678'] }],
      }),
    });
    expect(text('[data-slot="site-head"]')).toContain(tx('sites.stopCode.fraud'));
    const waits = text('[data-slot="site-waiting"]');
    expect(waits).toContain(tx('sites.finding.asks_for_secrets'));
    expect(waits).toContain('(2 different findings)');
    expect(waits).toContain(tx('sites.finding.brand'));
    expect(waits).toContain(tx('sites.finding.other'));
    expect(waits).toContain('Dec 30, 2026');
    expect(body()).not.toMatch(/1a2b3c4d|0f0f0f0f|12345678/);
    expect(page.host.querySelectorAll('[data-slot="site-addresses"] a')).toHaveLength(0);
    expect(body()).toContain(tx('sites.one.noLinks'));
    expect(kindOf('lookalike_1')).toBe('lookalike');
    expect(kindOf('bad_link_1')).toBe('bad_link');
    expect(kindOf('many_1')).toBe('many');
    expect(kindOf('toString_1')).toBe('other');
  });

  it('the names of the company are text, and an address of no website is said as such', async () => {
    const name = '<img src=x>\u202e"><a href=//bad>';
    const staff = await open({ [GET]: detail({ name, tenantName: name }) });
    expect(text('[data-slot="site-head"]')).toContain(name);
    expect(page.host.querySelector('img, iframe, a[href="//bad"]')).toBeNull();
    expect(staff.inputs(GET)).toEqual([{ tenantId: TENANT, siteId: SITE }]);
  });

  it.each([
    ['a pair that does not belong together', refusal('NOT_FOUND')],
    [
      'an id that is none',
      refusal('VALIDATION', { issues: [{ path: 'siteId', code: 'invalid_id' }] }),
    ],
  ])('%s: no website', async (_what, error) => {
    await open({ [GET]: error });
    expect(text('[data-slot="no-site"]')).toBe(tx('sites.one.notFound'));
    expect(page.host.querySelector('[data-slot="site"]')).toBeNull();
  });

  it('ids in capitals: what a change answers is on the page, and one website is read once', async () => {
    const staff = await open(
      { [STOP]: STOPPED() },
      ALL,
      `/sites/${TENANT.toUpperCase()}/${SITE.toUpperCase()}`,
    );
    expect(staff.inputs(GET)).toEqual([{ tenantId: TENANT, siteId: SITE }]);
    await ask('sites.act.stop.button');
    await choose(tx('sites.act.stop.code'), 'fraud');
    await reason();
    await click(answer('sites.act.stop.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.stop.done')));
    expect(text('[data-slot="site-head"]')).toContain(tx('sites.status.stopped'));
    expect(staff.count(GET)).toBe(1);
  });

  it('odd characters in the address reach the server as they are and are no website', async () => {
    const staff = await open(
      { [GET]: refusal('VALIDATION', { issues: [{ path: 'tenantId', code: 'invalid_id' }] }) },
      ALL,
      '/sites/%3Cimg%20src%3Dx%3E/..%2F..%2Ftenants',
    );
    expect(text('[data-slot="no-site"]')).toBe(tx('sites.one.notFound'));
    expect(staff.inputs(GET)).toEqual([{ tenantId: '<img src=x>', siteId: '../../tenants' }]);
    expect(page.host.querySelector('img')).toBeNull();
  });

  it('an address that does not lead to the website yet, or no more, is no link', async () => {
    await open({
      [GET]: detail({
        addresses: [
          address('harbour.sites.example.test'),
          address('pending.example.test', { kind: 'custom', status: 'pending', verifiedAt: null }),
          address('lost.example.test', {
            kind: 'custom',
            failingSince: '2026-12-29T00:00:00.000Z',
          }),
        ],
      }),
    });
    const box = page.host.querySelector('[data-slot="site-addresses"]') as HTMLElement;
    expect([...box.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      'https://harbour.sites.example.test/',
    ]);
    expect(box.textContent).toContain('pending.example.test');
    expect(box.textContent).toContain('lost.example.test');
  });

  it('an amount has the digits of the platform, whatever those of the browser are', () => {
    // As Chromium 159 has it for the dinar of Serbia.
    class Browser extends Intl.NumberFormat {
      constructor(language: string, options: Intl.NumberFormatOptions = {}) {
        super(language, {
          ...(options.currency === 'RSD' ? { maximumFractionDigits: 0 } : {}),
          ...options,
        });
      }
    }
    const spy = vi.spyOn(Intl, 'NumberFormat').mockImplementation(Browser as never);
    try {
      expect(money(123456, 'RSD', 'en')).toMatch(/1,234\.56/);
      expect(money(1234, 'JPY', 'en')).toMatch(/1,234$/);
      expect(money(1234567, 'KWD', 'en')).toMatch(/1,234\.567/);
    } finally {
      spy.mockRestore();
    }
  });

  it('loading, failed and tried again, a deletion in words, an old answer', async () => {
    const wait = gate();
    await open({ [GET]: after(wait, detail()) });
    expect(body()).toContain(tx('sites.one.loading'));
    await wait.open();
    await endCase();

    const staff = await open({ [GET]: refusal('INTERNAL_SERVER_ERROR') });
    await until(() => expect(body()).toContain(tx('sites.one.failed')));
    staff.answers[GET] = detail();
    await click(button(page.host, tx('pageParts.retry')));
    await until(() => expect(text('[data-slot="site-head"]')).toContain('Harbour'));
    staff.answers[GET] = refusal('INTERNAL_SERVER_ERROR');
    void page.client.invalidateQueries({ queryKey: ['sites', 'one'] });
    await until(() => expect(page.host.querySelector('[data-slot="stale"]')).not.toBeNull());
    expect(text('[data-slot="site-head"]')).toContain('Harbour');
    await endCase();

    await open({ [GET]: refusal('CONFLICT', { reason: 'deletion_running' }) });
    await until(() => expect(body()).toContain(tx('sites.one.deleting')));
    // Somebody only looked: nothing is said about a change.
    expect(body()).not.toContain('Nothing was changed');
  });
});

describe('who may', () => {
  it('without `sites.read` nothing is asked', async () => {
    const staff = await open({}, ['sites.manage', 'sites.mainDomain']);
    expect(text('[data-slot="not-allowed"]')).toBe(tx('pageParts.notAllowed'));
    expect(staff.count(GET)).toBe(0);
    expect(staff.count(OVERRIDES)).toBe(0);
  });

  it('reading alone: no button, and why', async () => {
    const staff = await open(
      { [GET]: detail({ ...STOPPED(), flagged: true, waiting: [waiting], canBuild: true }) },
      READER,
    );
    expect(buttonsIn(actions(), tx('sites.act.stop.change'))).toHaveLength(0);
    expect(actions().querySelectorAll('button')).toHaveLength(0);
    expect(buttonsIn(page.host, tx('sites.look.open'))).toHaveLength(0);
    expect(body()).toContain(tx('sites.one.mayNotStop'));
    expect(body()).toContain(tx('sites.one.mayNotLook'));
    expect(staff.count(OVERRIDES)).toBe(0);
    expect(page.host.querySelector('a[href^="/tenants/"]')).toBeNull();
  });

  it('`sites.manage`: stop, look; no main domain', async () => {
    await open({ [GET]: FLAGGED() }, JUDGE);
    button(actions(), tx('sites.act.stop.button'));
    button(page.host, tx('sites.look.open'));
    expect(buttonsIn(actions(), tx('sites.act.endStop.button'))).toHaveLength(0);
    expect(buttonsIn(actions(), tx('sites.act.build.button'))).toHaveLength(0);
    expect(buttonsIn(actions(), tx('sites.act.mainOn.button'))).toHaveLength(0);
  });

  it('`sites.mainDomain` alone: the main domain at the owner, no stop', async () => {
    await open({ [OVERRIDES]: overrides(true) }, MAIN);
    button(actions(), tx('sites.act.mainOn.button'));
    expect(buttonsIn(actions(), tx('sites.act.stop.button'))).toHaveLength(0);
    expect(buttonsIn(actions(), tx('sites.act.mainOff.button'))).toHaveLength(0);
  });

  it('the main domain is not offered elsewhere, and that is said', async () => {
    await open({ [OVERRIDES]: overrides(null) }, MAIN);
    expect(buttonsIn(actions(), tx('sites.act.mainOn.button'))).toHaveLength(0);
    expect(text('[data-slot="main-not-here"]')).toBe(tx('sites.act.mainOn.notHere'));
  });

  it('who cannot read the company is offered it, and told that the server decides', async () => {
    const staff = await open({}, ['sites.read', 'sites.mainDomain']);
    button(actions(), tx('sites.act.mainOn.button'));
    expect(text('[data-slot="main-unknown"]')).toBe(tx('sites.act.mainOn.unknown'));
    expect(staff.count(OVERRIDES)).toBe(0);
  });

  it('a website that has the main domain can lose it, also at a company that may not have it', async () => {
    const domain = MAIN_DOMAIN;
    await open(
      {
        [GET]: detail({
          addresses: [address(domain, { kind: 'custom' }), address(`www.${domain}`)],
        }),
      },
      MAIN,
    );
    button(actions(), tx('sites.act.mainOff.button'));
    expect(buttonsIn(actions(), tx('sites.act.mainOn.button'))).toHaveLength(0);
    expect(mainDomainOf('admin.vanyre.example.test')).toBe('vanyre.example.test');
  });

  it('at a console of another address the name is not known: no guess, and why', async () => {
    consoleAt('http://console-of-a-test.example.test/');
    try {
      const staff = await open({ [OVERRIDES]: overrides(true) }, MAIN);
      expect(actions().querySelectorAll('button')).toHaveLength(0);
      expect(text('[data-slot="main-no-name"]')).toBe(tx('sites.act.mainOn.noName'));
      expect(body()).not.toContain('console-of-a-test');
      expect(staff.count(OVERRIDES)).toBe(0);
      for (const host of ['localhost', 'admin.', 'administration.example.test']) {
        expect(mainDomainOf(host)).toBeNull();
      }
    } finally {
      await endCase();
      consoleAt(`http://admin.${MAIN_DOMAIN}:3001/`);
    }
  });

  it('a company that could not be read is not put down to the role', async () => {
    await open({ [OVERRIDES]: refusal('INTERNAL_SERVER_ERROR') }, MAIN);
    await until(() =>
      expect(text('[data-slot="main-unknown"]')).toBe(tx('sites.act.mainOn.unknown')),
    );
    expect(text('[data-slot="main-unknown"]')).not.toMatch(/role/);
    button(actions(), tx('sites.act.mainOn.button'));
  });
});

describe('stopping', () => {
  it('asks with a reason of the seven and the words of staff, and shows the answer', async () => {
    const staff = await open({ [STOP]: STOPPED() });
    const asked = await ask('sites.act.stop.button');
    expect(asked.textContent).toContain(tx('sites.act.stop.text'));
    // A stop is of one website: what keeps the company from making the next one is said here.
    expect(asked.textContent).toContain('switch off the feature sites.core');
    const select = field(asked, tx('sites.act.stop.code')) as HTMLSelectElement;
    expect(select.options).toHaveLength(8);
    await reason();
    expect(answer('sites.act.stop.confirm').disabled).toBe(true);
    await choose(tx('sites.act.stop.code'), 'fraud');
    await click(answer('sites.act.stop.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.stop.done')));
    expect(staff.inputs(STOP)).toEqual([
      { tenantId: TENANT, siteId: SITE, code: 'fraud', reason: 'Reported by two people' },
    ]);
    expect(text('[data-slot="site-head"]')).toContain(tx('sites.stopCode.fraud'));
    expect(questions()).toBe(0);
    expect(document.activeElement).not.toBe(document.body);
  });

  it('a stopped website: another reason can be given', async () => {
    await open({ [GET]: STOPPED() });
    const asked = await ask('sites.act.stop.change');
    expect(asked.textContent).toContain(tx('sites.act.stop.textAgain'));
  });

  it('a refused reason stays in the question; no answer says that nothing is known', async () => {
    const staff = await open({
      [STOP]: refusal('VALIDATION', { issues: [{ path: 'reason', code: 'too_long' }] }),
    });
    await ask('sites.act.stop.button');
    await choose(tx('sites.act.stop.code'), 'other');
    await reason();
    await click(answer('sites.act.stop.confirm'));
    await until(() => expect(question().textContent).toContain(tx('sites.reason.too_long')));
    staff.answers[STOP] = refusal('INTERNAL_SERVER_ERROR');
    await reason('Another one entirely');
    await click(answer('sites.act.stop.confirm'));
    await until(() => expect(told('warning')).toBe(tx('sites.noAnswer')));
    expect(questions()).toBe(0);
    // The page is read again: it does not know what is so.
    expect(staff.count(GET)).toBeGreaterThan(1);
  });

  it.each(['forbidden', 'not_found', 'deletion_running', 'deletion_begun', 'unheard_of'])(
    'refused: %s',
    async (code) => {
      const error =
        code === 'forbidden' || code === 'not_found'
          ? refusal(code.toUpperCase())
          : refusal('CONFLICT', { reason: code });
      await open({ [STOP]: error });
      await ask('sites.act.stop.button');
      await choose(tx('sites.act.stop.code'), 'other');
      await reason();
      await click(answer('sites.act.stop.confirm'));
      await until(() =>
        expect(told('warning')).toBe(
          code === 'unheard_of' ? tx('sites.refused', { code }) : tx(`sites.conflict.${code}`),
        ),
      );
    },
  );

  it('another person signed in meanwhile: nothing is sent', async () => {
    const staff = await open();
    await ask('sites.act.stop.button');
    await choose(tx('sites.act.stop.code'), 'other');
    await reason();
    staff.somebodyElse();
    await click(answer('sites.act.stop.confirm'));
    await settle(8);
    expect(staff.count(STOP)).toBe(0);
  });

  it('another person signed in while it was sent: nothing is read in their name for it', async () => {
    const wait = gate();
    const staff = await open({ [STOP]: after(wait, refusal('INTERNAL_SERVER_ERROR')) });
    await ask('sites.act.stop.button');
    await choose(tx('sites.act.stop.code'), 'other');
    await reason();
    await click(answer('sites.act.stop.confirm'));
    await until(() => expect(staff.count(STOP)).toBe(1));
    staff.somebodyElse();
    await act(async () => {
      await page.client.invalidateQueries({ queryKey: ['me'] });
    });
    await until(() => expect(staff.count(GET)).toBe(2));
    await until(() => expect(text('[data-slot="site-head"]')).toContain('Harbour'));
    await wait.open();
    await settle(8);
    expect(staff.count(GET)).toBe(2);
    expect(body()).not.toContain(tx('sites.noAnswer'));
  });

  it('says what the web does: not at once, but within the time of the pages that are kept', async () => {
    await open({ [STOP]: STOPPED() });
    const asked = await ask('sites.act.stop.button');
    expect(asked.textContent).toContain('within 90 seconds');
    expect(asked.textContent).not.toContain('at once');
  });

  it('pressed twice it is sent once', async () => {
    const staff = await open({ [STOP]: STOPPED() });
    await ask('sites.act.stop.button');
    await choose(tx('sites.act.stop.code'), 'harmful');
    await reason();
    const confirm = answer('sites.act.stop.confirm');
    await act(async () => {
      confirm.click();
      confirm.click();
    });
    await until(() => expect(told('done')).toBe(tx('sites.act.stop.done')));
    expect(staff.inputs(STOP)).toHaveLength(1);
    expect(staff.inputs(STOP)[0]).toMatchObject({ code: 'harmful' });
  });

  it('by keyboard: the question is left with Escape and the focus is back', async () => {
    await open();
    const opener = button(actions(), tx('sites.act.stop.button'));
    opener.focus();
    await click(opener);
    expect(question().contains(document.activeElement)).toBe(true);
    await press('Escape');
    await until(() => expect(document.activeElement).toBe(opener));
  });
});

describe('ending the stop', () => {
  const end = async () => {
    await ask('sites.act.endStop.button');
    await reason();
    await click(answer('sites.act.endStop.confirm'));
  };

  it('says what follows, sends the rev that was seen and shows the answer', async () => {
    const staff = await open({ [GET]: STOPPED(), [END]: detail({ status: 'paused', rev: 8 }) });
    const asked = await ask('sites.act.endStop.button');
    expect(asked.textContent).toContain(tx('sites.act.endStop.text'));
    await reason();
    await click(answer('sites.act.endStop.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.endStop.done')));
    expect(staff.inputs(END)).toEqual([
      { tenantId: TENANT, siteId: SITE, expectedRev: 7, reason: 'Reported by two people' },
    ]);
    expect(text('[data-slot="site-head"]')).toContain(tx('sites.status.paused'));
    // The button is gone: the focus is not lost.
    await until(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('a version that waits then is said', async () => {
    await open({
      [GET]: STOPPED(),
      [END]: detail({ status: 'paused', flagged: true, waiting: [waiting] }),
    });
    await end();
    await until(() => expect(told('done')).toBe(tx('sites.act.endStop.doneFlagged')));
  });

  it.each([
    ['stale', 'sites.conflict.stale'],
    ['not_stopped', 'sites.conflict.not_stopped'],
    ['look_failed', 'sites.act.endStop.refused.look_failed'],
  ])('refused: %s', async (code, key) => {
    await open({ [GET]: STOPPED(), [END]: refusal('CONFLICT', { reason: code }) });
    await end();
    await until(() => expect(told('warning')).toBe(tx(key)));
    expect(questions()).toBe(0);
  });
});

describe('asking the automation', () => {
  it('is offered only while it can be asked, and takes a wish or none', async () => {
    const staff = await open({
      [GET]: detail({ canBuild: true }),
      [BUILD]: { started: true, buildId: 'b1' },
    });
    const asked = await ask('sites.act.build.button');
    expect(asked.textContent).toContain(tx('sites.act.build.text'));
    await click(answer('sites.act.build.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.build.done')));
    expect(staff.inputs(BUILD)).toEqual([{ tenantId: TENANT, siteId: SITE }]);
  });

  it('refused: nobody makes websites', async () => {
    await open({
      [GET]: detail({ canBuild: true }),
      [BUILD]: refusal('CONFLICT', { reason: 'automation_missing' }),
    });
    await ask('sites.act.build.button');
    await type(field(question(), tx('sites.act.build.wish')), 'A page about prices');
    await click(answer('sites.act.build.confirm'));
    await until(() => expect(told('warning')).toBe(tx('sites.conflict.automation_missing')));
  });
});

describe('the main domain', () => {
  const domain = () => MAIN_DOMAIN;
  const put = async () => {
    await ask('sites.act.mainOn.button');
    await reason();
    await type(field(question(), tx('sites.act.domain', { domain: domain() })), domain());
    await click(answer('sites.act.mainOn.confirm'));
  };

  it('asks to type the name of the domain, and shows the answer', async () => {
    const given = detail({ addresses: [address(domain(), { kind: 'custom' })] });
    const staff = await open({ [OVERRIDES]: overrides(true), [GIVE]: given }, MAIN);
    const asked = await ask('sites.act.mainOn.button');
    expect(asked.textContent).toContain(domain());
    await reason();
    expect(answer('sites.act.mainOn.confirm').disabled).toBe(true);
    await type(field(question(), tx('sites.act.domain', { domain: domain() })), 'something');
    expect(answer('sites.act.mainOn.confirm').disabled).toBe(true);
    await type(field(question(), tx('sites.act.domain', { domain: domain() })), domain());
    await click(answer('sites.act.mainOn.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.mainOn.done')));
    expect(staff.inputs(GIVE)).toEqual([
      { tenantId: TENANT, siteId: SITE, on: true, reason: 'Reported by two people' },
    ]);
  });

  it('takes it off', async () => {
    const staff = await open(
      {
        [GET]: detail({ addresses: [address(domain()), address(`www.${domain()}`)] }),
        [GIVE]: detail(),
      },
      MAIN,
    );
    await ask('sites.act.mainOff.button');
    await reason();
    await type(field(question(), tx('sites.act.domain', { domain: domain() })), domain());
    await click(answer('sites.act.mainOff.confirm'));
    await until(() => expect(told('done')).toBe(tx('sites.act.mainOff.done')));
    expect(staff.inputs(GIVE)[0]).toMatchObject({ on: false });
  });

  it.each([
    ['not_connected', 'sites.conflict.not_connected'],
    ['hosting_unavailable', 'sites.conflict.hosting_unavailable'],
    ['not_the_owner', 'sites.conflict.not_the_owner'],
    ['more_than_one_owner', 'sites.conflict.more_than_one_owner'],
    ['hostname_taken', 'sites.conflict.hostname_taken'],
    ['deletion_running', 'sites.act.mainOn.refused.deletion_running'],
    ['deletion_begun', 'sites.act.mainOn.refused.deletion_begun'],
  ])('refused: %s', async (code, key) => {
    await open(
      { [OVERRIDES]: overrides(true), [GIVE]: refusal('CONFLICT', { reason: code }) },
      MAIN,
    );
    await put();
    await until(() => expect(told('warning')).toBe(tx(key)));
  });

  it('an old sign-in: a new one, and back to this page', async () => {
    const staff = await open(
      {
        [OVERRIDES]: overrides(true),
        [GIVE]: refusal('SIGNIN_REQUIRED', { reason: 'fresh' }),
      },
      MAIN,
    );
    await put();
    await until(() => expect(question().textContent).toContain(tx('sites.signIn.needed')));
    const me = staff.answers['staff.me'];
    staff.answers['staff.me'] = refusal('UNAUTHENTICATED');
    await click(button(question(), tx('sites.signIn.again')));
    await until(() => expect(here()).toBe('/login'));
    // The sign-in page does this when the codes are right.
    staff.answers['staff.me'] = me;
    await page.router.navigate({ to: '/' });
    await until(() => expect(here()).toBe(ADDRESS));
    // Once: the list of customers is a page like any other again.
    await page.router.navigate({ to: '/tenants' });
    await settle(8);
    expect(here()).toBe('/tenants');
  });

  /** An old sign-in, the press that leads to a new one, and the sign-in page. */
  const oldSignIn = async () => {
    const staff = await open(
      {
        [OVERRIDES]: overrides(true),
        [GIVE]: refusal('SIGNIN_REQUIRED', { reason: 'fresh' }),
      },
      MAIN,
    );
    await put();
    await until(() => expect(question().textContent).toContain(tx('sites.signIn.needed')));
    const me = staff.answers['staff.me'] as object;
    staff.answers['staff.me'] = refusal('UNAUTHENTICATED');
    await click(button(question(), tx('sites.signIn.again')));
    await until(() => expect(here()).toBe('/login'));
    return { staff, me };
  };

  it('an old sign-in: somebody else who signs in then is not led to the page', async () => {
    const { staff, me } = await oldSignIn();
    staff.answers['staff.me'] = { ...me, staffId: 'staff-9' };
    await page.router.navigate({ to: '/' });
    await settle(8);
    expect(here()).toBe('/tenants');
    // Nor is the first one, who comes later.
    staff.answers['staff.me'] = me;
    await page.router.navigate({ to: '/login' });
    await page.router.navigate({ to: '/tenants' });
    await settle(8);
    expect(here()).toBe('/tenants');
  });

  it('an old sign-in: who went on another way is not led back later', async () => {
    const { staff, me } = await oldSignIn();
    // Signed in in another tab, then another page of the console here.
    staff.answers['staff.me'] = me;
    await page.router.navigate({ to: '/plans' });
    await settle(8);
    expect(here()).toBe('/plans');
    await page.router.navigate({ to: '/tenants' });
    await settle(8);
    expect(here()).toBe('/tenants');
  });
});

describe('the drawer', () => {
  const DRAWER = { [GET]: FLAGGED, [LOOK]: look() };
  const withLook = (more: Answers = {}) => open({ ...DRAWER, [GET]: FLAGGED(), ...more });

  it('says what was found and where, and shows everything by page', async () => {
    const staff = await withLook();
    const box = await openDrawer();
    expect(staff.inputs(LOOK)).toEqual([{ tenantId: TENANT, siteId: SITE, versionId: VERSION }]);
    for (const part of [
      tx('sites.look.logged'),
      tx('sites.look.shared'),
      tx('sites.finding.asks_for_secrets'),
      tx('sites.look.details'),
      'Type your password here',
      'https://bad.example.test/x',
      'home',
      's1',
    ]) {
      expect(box.textContent).toContain(part);
    }
    expect(box.textContent).not.toMatch(/1a2b3c4d|0f0f0f0f/);
    expect(box.textContent).not.toContain(tx('sites.look.cut'));
  });

  it('not everything shown is said beside Clear; a failed look is not "nothing found"', async () => {
    await withLook({ [LOOK]: look({ cut: true, findings: null }) });
    const box = await openDrawer();
    expect(box.querySelector('[data-slot="cut"]')?.textContent).toBe(tx('sites.look.cut'));
    expect(box.textContent).toContain(tx('sites.look.todayFailed'));
    expect(box.textContent).not.toContain(tx('sites.look.todayNothing'));
    button(box, tx('sites.act.clear.button'));
  });

  it('an empty look of today is said; a version that waits no more has no Clear', async () => {
    await withLook({ [LOOK]: look({ waits: false, findings: [] }) });
    const box = await openDrawer();
    expect(box.textContent).toContain(tx('sites.look.todayNothing'));
    expect(box.textContent).toContain(tx('sites.look.cleared'));
    expect(buttonsIn(box, tx('sites.act.clear.button'))).toHaveLength(0);
  });

  it('loading, failed, and a version that was never flagged', async () => {
    const wait = gate();
    await withLook({ [LOOK]: after(wait, look()) });
    await click(button(page.host, tx('sites.look.open')));
    expect(drawer().textContent).toContain(tx('sites.look.loading'));
    expect(buttonsIn(drawer(), tx('sites.act.clear.button'))).toHaveLength(0);
    await wait.open();
    await endCase();

    await withLook({ [LOOK]: refusal('INTERNAL_SERVER_ERROR') });
    await click(button(page.host, tx('sites.look.open')));
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.failed')));
    await endCase();

    await withLook({ [LOOK]: refusal('CONFLICT', { reason: 'not_flagged' }) });
    await click(button(page.host, tx('sites.look.open')));
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.refused.not_flagged')));
  });

  it.each(['deletion_running', 'deletion_begun'])(
    'the company is being deleted (%s): said, and nothing of a change',
    async (reason) => {
      await withLook({ [LOOK]: refusal('CONFLICT', { reason }) });
      await click(button(page.host, tx('sites.look.open')));
      await until(() => expect(drawer().textContent).toContain(tx(`sites.look.refused.${reason}`)));
      expect(drawer().textContent).not.toContain('Nothing was changed');
    },
  );

  it('hostile text is text: no link, picture or frame of theirs', async () => {
    const bad =
      '<a href="https://bad.example.test">x</a><img src=y><iframe></iframe> \u202e\u200f javascript:alert(1) picture:00000000-0000-4000-8000-000000000009';
    await withLook({
      [LOOK]: look({
        findings: [{ code: 'bad_link_1', page: bad, section: bad, text: bad }],
        pages: [{ key: bad, texts: [{ section: bad, text: bad }], links: [bad] }],
      }),
    });
    const box = await openDrawer();
    expect(box.textContent).toContain(bad);
    expect(box.querySelectorAll('a, img, iframe, video, object')).toHaveLength(0);
  });

  it('every opening reads anew', async () => {
    const staff = await withLook();
    await openDrawer();
    await click(button(drawer(), i18n.t('common:close')));
    await openDrawer();
    expect(staff.count(LOOK)).toBe(2);
  });

  it('a double click is one look, and a reading again of the website is none', async () => {
    const staff = await withLook();
    const opener = button(page.host, tx('sites.look.open'));
    await act(async () => {
      opener.click();
      opener.click();
    });
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await settle(8);
    expect(staff.count(LOOK)).toBe(1);
    expect(staff.count(GET)).toBe(1);
  });

  it('a drawer that fades out asks nothing any more', async () => {
    await withLook();
    const drawn = window.getComputedStyle.bind(window);
    // As a browser does and happy-dom does not: what closes stays drawn for a moment.
    const spy = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      (el, pseudo) =>
        new Proxy(drawn(el, pseudo), {
          get: (of, key) =>
            key === 'animationName'
              ? el.getAttribute('data-state') === 'closed'
                ? 'exit'
                : 'enter'
              : Reflect.get(of, key, of),
        }),
    );
    try {
      await openDrawer();
      const clear = button(drawer(), tx('sites.act.clear.button'));
      await click(button(drawer(), i18n.t('common:close')));
      expect(clear.isConnected).toBe(true);
      await click(clear);
      expect(questions()).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('a browser that gives a clicked button no focus: afterwards the title has it', async () => {
    await withLook();
    (document.activeElement as HTMLElement | null)?.blur();
    await act(async () => button(page.host, tx('sites.look.open')).click());
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
    await click(button(drawer(), i18n.t('common:close')));
    await until(() => expect(document.activeElement?.getAttribute('data-slot')).toBe('page-title'));
  });

  it('a newer flag read behind the open question: the one that was asked about is sent', async () => {
    const staff = await withLook({ [CLEAR]: refusal('CONFLICT', { reason: 'stale' }) });
    await openDrawer();
    await click(button(drawer(), tx('sites.act.clear.button')));
    staff.answers[LOOK] = look({ flagId: NEWER });
    await act(async () => {
      await page.client.invalidateQueries({ queryKey: ['sites', 'look'] });
    });
    await reason();
    await click(answer('sites.act.clear.confirm'));
    await until(() => expect(staff.count(CLEAR)).toBe(1));
    expect(staff.inputs(CLEAR)[0]).toMatchObject({ flagId: FLAG });
  });

  it('a version that cannot be read again after a refusal has no Clear', async () => {
    const staff = await withLook({ [CLEAR]: refusal('CONFLICT', { reason: 'stale' }) });
    await openDrawer();
    staff.answers[LOOK] = refusal('INTERNAL_SERVER_ERROR');
    await clearIt();
    await until(() => expect(drawer().querySelector('[data-slot="stale"]')).not.toBeNull());
    expect(buttonsIn(drawer(), tx('sites.act.clear.button'))).toHaveLength(0);
  });

  it('closed and opened for another version: that one and its flag are sent', async () => {
    const other = { ...waiting, versionId: '00000000-0000-4000-8000-00000000bbbb', number: 5 };
    const staff = await open({
      [GET]: detail({ flagged: true, waiting: [waiting, other] }),
      [LOOK]: ({ versionId }: { versionId: string }) =>
        look(versionId === VERSION ? {} : { versionId, number: 5, flagId: NEWER }),
      [CLEAR]: detail(),
    });
    await click(buttonsIn(page.host, tx('sites.look.open'))[0] as HTMLElement);
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
    await click(button(drawer(), tx('sites.act.clear.button')));
    await press('Escape');
    await press('Escape');
    await until(() => expect(dialogs()).toBe(0));
    await click(buttonsIn(page.host, tx('sites.look.open'))[1] as HTMLElement);
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
    expect(questions()).toBe(0);
    await clearIt();
    await until(() => expect(staff.count(CLEAR)).toBe(1));
    expect(staff.inputs(CLEAR)[0]).toMatchObject({ versionId: other.versionId, flagId: NEWER });
  });

  const clearIt = async () => {
    await click(button(drawer(), tx('sites.act.clear.button')));
    await reason();
    await click(answer('sites.act.clear.confirm'));
  };

  it('Clear sends the flag that was on the screen, also when a newer one came', async () => {
    const staff = await withLook({ [CLEAR]: detail() });
    await openDrawer();
    // A newer flag came, and the page read the website again.
    staff.answers[GET] = detail({
      flagged: true,
      waiting: [{ ...waiting, flagId: NEWER }],
    });
    staff.answers[LOOK] = look({ flagId: NEWER });
    await page.client.invalidateQueries({ queryKey: ['sites', 'one'] });
    await settle();
    await clearIt();
    await until(() => expect(told('done')).toBe(tx('sites.act.clear.done', { number: 4 })));
    expect(staff.inputs(CLEAR)).toEqual([
      {
        tenantId: TENANT,
        siteId: SITE,
        versionId: VERSION,
        flagId: FLAG,
        reason: 'Reported by two people',
      },
    ]);
    expect(dialogs()).toBe(0);
    expect(body()).toContain(tx('sites.one.nothingWaits'));
    await until(() => expect(document.activeElement).not.toBe(document.body));
  });

  it('stale: says so in the drawer and reads the version again', async () => {
    const staff = await withLook({ [CLEAR]: refusal('CONFLICT', { reason: 'stale' }) });
    await openDrawer();
    staff.answers[LOOK] = look({ flagId: NEWER });
    await clearIt();
    await until(() => expect(told('warning', drawer())).toBe(tx('sites.act.clear.refused.stale')));
    await until(() => expect(staff.count(LOOK)).toBe(2));
    expect(questions()).toBe(0);
    staff.answers[CLEAR] = detail();
    await clearIt();
    await until(() => expect(staff.count(CLEAR)).toBe(2));
    expect(staff.inputs(CLEAR).at(-1)).toMatchObject({ flagId: NEWER });
  });

  it('not_flagged: says so', async () => {
    await withLook({ [CLEAR]: refusal('CONFLICT', { reason: 'not_flagged' }) });
    await openDrawer();
    await clearIt();
    await until(() =>
      expect(told('warning', drawer())).toBe(tx('sites.act.clear.refused.not_flagged')),
    );
  });

  it('another person signed in since the version was read: nothing is cleared', async () => {
    const staff = await withLook();
    await openDrawer();
    staff.somebodyElse();
    await clearIt();
    await settle(8);
    expect(staff.count(CLEAR)).toBe(0);
  });

  it('by keyboard: Escape leaves the question, then the drawer, and the focus is back', async () => {
    await withLook();
    const opener = button(page.host, tx('sites.look.open'));
    opener.focus();
    await click(opener);
    await until(() => expect(drawer().textContent).toContain(tx('sites.look.everything')));
    expect(drawer().contains(document.activeElement)).toBe(true);
    const clearButton = button(drawer(), tx('sites.act.clear.button'));
    clearButton.focus();
    await click(clearButton);
    expect(question().contains(document.activeElement)).toBe(true);
    await press('Escape');
    await until(() => expect(document.activeElement).toBe(clearButton));
    await press('Escape');
    await until(() => expect(document.activeElement).toBe(opener));
  });

  it('no way leads to Clear but the drawer', async () => {
    await withLook();
    expect(buttonsIn(page.host, tx('sites.act.clear.button'))).toHaveLength(0);
    expect(dialog).toThrow();
  });
});
