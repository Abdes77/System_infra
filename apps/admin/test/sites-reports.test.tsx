// `/sites?part=reports` (TWS12S10, autobuild/SPEC.md Q45.1205): what visitors reported, by state and
// in pages, what a stranger wrote as text, and working one off, by the page's address against the
// faked staff API.
import type { StaffSiteReport } from '@erp/api-contract-admin';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sitesHref } from '../src/routes/sites/words';
import { validateSitesSearch } from '../src/views/care/routes';
import {
  type Answers,
  after,
  button,
  buttonsIn,
  click,
  endCase,
  field,
  gate,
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

let page: Awaited<ReturnType<typeof renderStaff>>;
await loadStaff('/sites?part=reports');
afterEach(endCase);

const TENANT = '0b9e3c5a-1f2d-4c3b-8a7e-5d6f7a8b9c0d';
const LIST = 'staff.sites.reports.list';
const CLOSE = 'staff.sites.reports.close';
const READER = ['sites.read'];
const JUDGE = ['sites.read', 'sites.manage'];

const report = (n: number, more: Partial<StaffSiteReport> = {}): StaffSiteReport => ({
  id: `00000000-0000-4000-8000-0000000000${10 + n}`,
  tenantId: TENANT,
  tenantName: `Company ${n}`,
  siteId: `00000000-0000-4000-8000-00000000000${n}`,
  mainAddress: `www.company-${n}.example.test`,
  versionId: '00000000-0000-4000-8000-00000000aaaa',
  private: false,
  page: 'home',
  reason: 'fraud',
  text: `They took my money ${n}`,
  email: `visitor-${n}@example.test`,
  suspect: false,
  newSender: true,
  state: 'open',
  at: '2026-12-30T08:00:00.000Z',
  doneAt: null,
  doneBy: null,
  note: null,
  ...more,
});

async function open(answers: Answers = {}, permissions = JUDGE, at = '/sites?part=reports') {
  const staff = staffApi(
    {
      [LIST]: { reports: [report(1)], nextCursor: null },
      'staff.sites.list': { sites: [], nextCursor: null },
      'staff.sites.getSwitch': { on: true, changedAt: null, changedBy: null },
      ...answers,
    },
    permissions,
  );
  page = await renderStaff(at);
  return staff;
}
const cards = () => [...page.host.querySelectorAll<HTMLElement>('[data-report]')];
const card = (n = 1): HTMLElement => {
  const found = cards().find((one) => one.dataset.report === report(n).id);
  if (!found) throw new Error(`no report ${n}`);
  return found;
};
const body = () => page.host.textContent ?? '';
const here = () => window.location.pathname + window.location.search;
const question = () => {
  const found = document.querySelector<HTMLElement>('[data-slot="dialog-content"]');
  if (!found) throw new Error('no question');
  return found;
};
const told = (tone: 'done' | 'warning') =>
  page.host.querySelector(`[data-slot="site-reports"] [data-slot="told-${tone}"]`)?.textContent ??
  '';
const note = () => type(field(question(), tx('sites.reports.ask.note')), 'Looked at it');
const confirm = () => click(button(question(), tx('sites.reports.ask.confirm')));

describe('the parts of /sites', () => {
  it('lead from one to the other, and say which is open', async () => {
    const staff = await open({}, JUDGE, '/sites');
    const link = (key: string) =>
      [...page.host.querySelectorAll<HTMLAnchorElement>('nav a')].find(
        (a) => a.textContent === tx(key),
      ) as HTMLAnchorElement;
    expect(link('sites.parts.websites').getAttribute('aria-current')).toBe('page');
    await click(link('sites.parts.reports'));
    await until(() => expect(cards()).toHaveLength(1));
    expect(here()).toBe('/sites?part=reports');
    expect(link('sites.parts.reports').getAttribute('aria-current')).toBe('page');
    await click(link('sites.parts.websites'));
    expect(here()).toBe('/sites');
    expect(staff.count(LIST)).toBe(1);
    expect(validateSitesSearch({ part: 'reports', show: 'x', flagged: '1' })).toEqual({
      part: 'reports',
    });
    expect(sitesHref({ part: 'reports', show: 'done' })).toBe('/sites?part=reports&show=done');
  });
});

describe('the reports', () => {
  it('the open ones first: when, which website, why, the words, the address and the marks', async () => {
    const staff = await open({
      [LIST]: {
        reports: [
          report(1),
          report(2, { suspect: true, newSender: false, private: true, email: null }),
          report(3, { mainAddress: null, reason: 'copied' }),
        ],
        nextCursor: null,
      },
    });
    expect(staff.inputs(LIST)).toEqual([{ state: 'open' }]);
    expect(card(1).textContent).toContain(tx('sites.reportReason.fraud'));
    expect(card(1).textContent).toContain('Dec 30, 2026');
    expect(card(1).textContent).toContain('They took my money 1');
    expect(card(1).textContent).toContain('visitor-1@example.test');
    expect(card(1).textContent).toContain('Company 1');
    for (const key of ['suspect', 'sameSender', 'private']) {
      expect(card(1).textContent).not.toContain(tx(`sites.reports.${key}`));
      expect(card(2).textContent).toContain(tx(`sites.reports.${key}`));
    }
    expect(card(2).textContent).toContain(tx('sites.reports.noEmail'));
    expect(card(3).textContent).toContain(tx('sites.noAddress'));
    const link = card(1).querySelector('a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toBe(`/sites/${TENANT}/${report(1).siteId}`);
    expect(link.textContent).toBe('www.company-1.example.test');
  });

  it('what a stranger wrote is text: no link, picture or frame of theirs', async () => {
    const bad =
      '<a href="https://bad.example.test">x</a> https://bad.example.test <img src=y><iframe></iframe> \u202e\u200f picture:00000000-0000-4000-8000-000000000009';
    await open({
      [LIST]: {
        reports: [
          report(1, {
            text: bad,
            email: bad,
            page: bad,
            tenantName: bad,
            mainAddress: bad,
            state: 'done',
            note: bad,
            doneAt: '2026-12-31T08:00:00.000Z',
          }),
        ],
        nextCursor: null,
      },
    });
    expect(card().textContent).toContain(bad);
    // One link, ours, to the page of the website.
    expect([...card().querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      `/sites/${TENANT}/${report(1).siteId}`,
    ]);
    expect(card().querySelectorAll('img, iframe')).toHaveLength(0);
  });

  it('the choice by state stands in the address', async () => {
    const staff = await open();
    const select = field(page.host, tx('sites.reports.show')) as HTMLSelectElement;
    select.value = 'done';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(here()).toBe('/sites?part=reports&show=done');
    select.value = 'all';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    await until(() =>
      expect(staff.inputs(LIST)).toEqual([{ state: 'open' }, { state: 'done' }, {}]),
    );
  });

  it('a second page', async () => {
    const staff = await open({
      [LIST]: (input: { cursor?: string }) =>
        input.cursor
          ? { reports: [report(2)], nextCursor: null }
          : { reports: [report(1)], nextCursor: 'next' },
    });
    await click(button(page.host, tx('sites.reports.more')));
    await until(() => expect(cards()).toHaveLength(2));
    expect(staff.inputs(LIST).at(-1)).toEqual({ state: 'open', cursor: 'next' });
    expect(card(2).contains(document.activeElement)).toBe(true);
  });

  it('loading, failed and tried again, empty, old', async () => {
    const wait = gate();
    await open({ [LIST]: after(wait, { reports: [], nextCursor: null }) });
    expect(body()).toContain(tx('sites.reports.loading'));
    await wait.open();
    await until(() => expect(body()).toContain(tx('sites.reports.empty.open.title')));
    await endCase();

    const staff = await open({ [LIST]: refusal('INTERNAL_SERVER_ERROR') });
    await until(() => expect(body()).toContain(tx('sites.reports.failed')));
    staff.answers[LIST] = { reports: [report(1)], nextCursor: null };
    await click(button(page.host, tx('pageParts.retry')));
    await until(() => expect(cards()).toHaveLength(1));
    staff.answers[LIST] = refusal('INTERNAL_SERVER_ERROR');
    void page.client.invalidateQueries({ queryKey: ['sites', 'reports'] });
    await until(() => expect(page.host.querySelector('[data-slot="stale"]')).not.toBeNull());
    expect(cards()).toHaveLength(1);
  });
});

describe('who may', () => {
  it('without `sites.read` nothing is asked', async () => {
    const staff = await open({}, ['sites.manage']);
    expect(body()).toContain(tx('pageParts.notAllowed'));
    expect(staff.count(LIST)).toBe(0);
  });

  it('reading alone: no button, and why', async () => {
    await open({}, READER);
    expect(buttonsIn(page.host, tx('sites.reports.close'))).toHaveLength(0);
    expect(body()).toContain(tx('sites.reports.readOnly'));
  });
});

describe('working one off', () => {
  const done = report(1, {
    state: 'done',
    note: 'Looked at it',
    doneAt: '2026-12-31T08:00:00.000Z',
  });

  it('asks for a note and shows what the server answered', async () => {
    const staff = await open({ [CLOSE]: done });
    await click(button(card(), tx('sites.reports.close')));
    expect(question().textContent).toContain(tx('sites.reports.ask.text'));
    expect(button(question(), tx('sites.reports.ask.confirm')).disabled).toBe(true);
    await note();
    await confirm();
    await until(() => expect(told('done')).toBe(tx('sites.reports.closed')));
    expect(staff.inputs(CLOSE)).toEqual([{ id: report(1).id, note: 'Looked at it' }]);
    expect(card().textContent).toContain('Looked at it');
    expect(buttonsIn(card(), tx('sites.reports.close'))).toHaveLength(0);
    // The button is gone: whoever works the list off goes on at the same report, not at the top.
    await until(() => expect(document.activeElement).toBe(card()));
  });

  it.each([
    [
      'already_done',
      refusal('CONFLICT', { reason: 'already_done' }),
      'sites.conflict.already_done',
    ],
    ['gone', refusal('NOT_FOUND'), 'sites.conflict.not_found'],
    ['the role', refusal('FORBIDDEN'), 'sites.conflict.forbidden'],
    ['no answer', refusal('INTERNAL_SERVER_ERROR'), 'sites.noAnswer'],
  ])('refused: %s', async (_what, error, key) => {
    const staff = await open({ [CLOSE]: error });
    await click(button(card(), tx('sites.reports.close')));
    await note();
    await confirm();
    await until(() => expect(told('warning')).toBe(tx(key)));
    await until(() => expect(staff.count(LIST)).toBe(2));
  });

  it('another choice opened with Back meanwhile: it is read, and shows the report as it is now', async () => {
    const wait = gate();
    let closed = false;
    const staff = await open({
      [CLOSE]: after(wait, () => {
        closed = true;
        return done;
      }),
      [LIST]: async ({ state }: { state?: string }) => {
        // The answer of a reading that began before the change comes after it.
        const now = closed;
        if (state === 'done' && !now) await new Promise((later) => setTimeout(later, 30));
        const reports = state === 'done' ? (now ? [done] : []) : [now ? done : report(1)];
        return { reports, nextCursor: null };
      },
    });
    await click(button(card(), tx('sites.reports.close')));
    await note();
    await confirm();
    await until(() => expect(staff.count(CLOSE)).toBe(1));
    await act(async () => {
      void page.router.navigate({ to: '/sites', search: { part: 'reports', show: 'done' } });
    });
    await until(() => expect(staff.inputs(LIST).at(-1)).toEqual({ state: 'done' }));
    await wait.open();
    await until(() => expect(cards()).toHaveLength(1));
    expect(card().textContent).toContain('Looked at it');
    expect(body()).not.toContain(tx('sites.reports.loading'));
  });

  it('a refused note stays in the question', async () => {
    await open({
      [CLOSE]: refusal('VALIDATION', { issues: [{ path: 'note', code: 'too_long' }] }),
    });
    await click(button(card(), tx('sites.reports.close')));
    await note();
    await confirm();
    await until(() => expect(question().textContent).toContain(tx('sites.reason.too_long')));
  });

  it('another person signed in meanwhile: nothing is sent', async () => {
    const staff = await open();
    await click(button(card(), tx('sites.reports.close')));
    await note();
    staff.somebodyElse();
    await confirm();
    await settle(8);
    expect(staff.count(CLOSE)).toBe(0);
  });

  it('by keyboard: Escape leaves the question and the focus is back', async () => {
    await open();
    const opener = button(card(), tx('sites.reports.close'));
    opener.focus();
    await click(opener);
    expect(question().contains(document.activeElement)).toBe(true);
    await press('Escape');
    await until(() => expect(document.activeElement).toBe(opener));
  });
});
