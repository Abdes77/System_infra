// Ending the subscription on `/billing`, taking it back, and what the page and the shell's banner
// say until the last day and after it (TUI26S05). The API is stubbed; the catalog is the real one.
import { readFileSync } from 'node:fs';
import { BILLING_CANCEL_REFUSALS } from '@erp/api-contract';
import { onlineManager } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingPage } from '../src/views/billing/billing-page';
import { EndingBanner } from '../src/views/billing/ending-banner';
import { accessProblems, en, i18n, mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({
  status: vi.fn(),
  cancel: vi.fn(),
  resume: vi.fn(),
  portal: vi.fn(),
  checkout: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  stub.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: stub.client,
    meQuery: () =>
      queryOptions({
        queryKey: ['me'],
        queryFn: async () => ({
          features: ['core'],
          grants: {},
          locked: false,
          user: { id: 'u-a' },
        }),
      }),
    signOut: async () => {},
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      billing: {
        status: stub.status,
        cancel: stub.cancel,
        resume: stub.resume,
        portal: stub.portal,
        checkout: stub.checkout,
      },
    },
  };
});

// At noon, so that the day is the same in every time zone the tests run in.
const LAST = '2030-03-31T12:00:00.000Z';
const KEPT = '2030-06-29T12:00:00.000Z';
const OPEN = '2030-04-14T12:00:00.000Z';
const SINCE = '2030-01-05T12:00:00.000Z';
const day = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));

const PAYER = { name: 'Pat Payer', email: 'pat@example.test' };
const running = {
  plan: { key: 'standard', name: 'Standard plan' },
  seats: { used: 3, limit: 5 },
  pastDueSince: null as string | null,
  lockAt: null as string | null,
  locked: false,
  stage: 'ok',
  readOnlyAt: null as string | null,
  shutAt: null as string | null,
  state: 'active',
  trialEndsAt: null as string | null,
  billingUser: true,
  portal: true,
  subscribed: true,
};
const endable = { ...running, cancelEndsAt: LAST, keptUntil: KEPT, keepDays: 90 };
const cancelled = { ...endable, endsAt: LAST };
const shut = {
  ...running,
  subscribed: false,
  state: 'shut',
  stage: 'shut',
  locked: true,
  endedAt: LAST,
  keptUntil: KEPT,
  keepDays: 90,
};
const open = {
  ...running,
  subscribed: false,
  endsAt: OPEN,
  openUntil: OPEN,
  keptUntil: KEPT,
  keepDays: 90,
};
const overdue = {
  state: 'past_due',
  stage: 'past_due',
  pastDueSince: SINCE,
  readOnlyAt: '2030-01-19T12:00:00.000Z',
  lockAt: '2030-02-04T12:00:00.000Z',
};
const member = (status: object) => {
  const { portal: _p, ...rest } = status as typeof running;
  return { ...rest, billingUser: false, payer: PAYER };
};

const refusal = (code: string) => Object.assign(new Error(code), { code });
const invalid = (code: string) =>
  Object.assign(refusal('VALIDATION'), { data: { issues: [{ code }] } });
const lost = () => new TypeError('Failed to fetch');
function deferred<T = unknown>() {
  let answer!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

let page: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  window.sessionStorage.clear();
  for (const fn of [stub.status, stub.cancel, stub.resume, stub.portal, stub.checkout]) {
    fn.mockReset();
  }
  stub.status.mockResolvedValue(endable);
  stub.cancel.mockResolvedValue({ endsAt: LAST, keptUntil: KEPT });
  stub.resume.mockResolvedValue({});
});
afterEach(async () => {
  onlineManager.setOnline(true);
  page?.unmount();
  page = undefined;
  stub.client?.clear();
  await i18n.changeLanguage('en');
  vi.restoreAllMocks();
});

async function show(status: object, node = <BillingPage />) {
  stub.status.mockResolvedValue(status);
  page?.unmount();
  stub.client?.clear();
  page = await mount(node, stub.client ?? undefined);
  return page;
}
const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const slot = (name: string) => host().querySelector(`[data-slot="${name}"]`)?.textContent;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const point = (name: string) => dialog()?.querySelector(`[data-point="${name}"]`)?.textContent;
const buttonIn = (root: ParentNode | null | undefined, name: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const button = (name: string) => buttonIn(host(), name);
const filled = () =>
  [...host().querySelectorAll('button[data-variant="default"]')].map((b) => b.textContent);
const click = async (el: HTMLElement | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => {
    el?.focus();
    el?.click();
  });
  await settle();
};
const escapeKey = async () => {
  await act(async () => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
  });
  await settle();
};

const END = en.billing.end.action as string;
const KEEP = en.billing.end.keep as string;
const CONFIRM = `End the subscription on ${day(LAST)}`;
const openDialog = async () => {
  await click(button(END));
  expect(dialog()).not.toBeNull();
};
const confirm = () => click(buttonIn(dialog(), CONFIRM));

describe('ending the subscription', () => {
  it('stands quiet at the end of the page, and no letter is asked for', async () => {
    await show(endable);
    expect(button(END)?.dataset.variant).toBe('ghost');
    expect([...host().querySelectorAll('button')].at(-1)?.textContent).toBe(END);
    expect(text()).toContain(en.billing.page.changeOnly);
    expect(text()).not.toMatch(/to stop, write|or to stop/i);
    expect(button(KEEP)).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
  });

  it('the dialog says the four things with the days of the server', async () => {
    await show(endable);
    await openDialog();
    expect(point('day')).toBe(`The last day of the subscription is ${day(LAST)}.`);
    expect(point('access')).toBe('After that day nobody can use the workspace.');
    expect(point('data')).toBe(
      `The data is kept until ${day(KEPT)} and can be deleted after that.`,
    );
    expect(point('back')).toBe('If a plan is bought before then, everything is back.');
    expect(point('debt')).toBeUndefined();
    expect(buttonIn(dialog(), CONFIRM)?.classList).toContain('max-md:min-h-11');
    expect(accessProblems(dialog() as HTMLElement)).toEqual([]);
  });

  it('without a day the data is kept until, the sentences name none', async () => {
    await show({ ...endable, keptUntil: undefined });
    await openDialog();
    expect(point('data')).toBe(en.billing.end.dataNoDay);
    expect(point('back')).toBe(en.billing.end.backNoDay);
  });

  it('without a last day there is no button, and the sentence of today', async () => {
    await show(running);
    expect(button(END)).toBeUndefined();
    expect(text()).toContain(en.billing.page.changeWrite);
  });

  it('only the person who pays gets it', async () => {
    await show(member(endable));
    expect(host().querySelectorAll('button')).toHaveLength(0);
  });

  it.each([
    ['Escape', escapeKey],
    ['"Cancel"', () => click(buttonIn(dialog(), en.billing.page.cancel))],
  ])('%s sends nothing and gives the focus back to the button', async (_name, leave) => {
    await show(endable);
    await openDialog();
    expect(dialog()?.contains(document.activeElement)).toBe(true);
    await leave();
    expect(dialog()).toBeNull();
    expect(stub.cancel).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button(END));
  });

  it('one press sends one call with the day shown, and nothing closes it meanwhile', async () => {
    const answer = deferred();
    stub.cancel.mockReturnValue(answer.promise);
    await show(endable);
    await openDialog();
    // The status moves while the dialog is open: what was read is what is sent.
    stub.client?.setQueryData(['billing-status'], { ...endable, cancelEndsAt: OPEN });
    await settle();
    await confirm();
    await confirm();
    await escapeKey();
    await click(buttonIn(dialog(), en.billing.page.cancel));
    expect(dialog()).not.toBeNull();
    expect(stub.cancel.mock.calls.map((c) => c[0])).toEqual([{ endsAt: LAST }]);
    stub.status.mockResolvedValue(cancelled);
    await act(async () => answer.answer({ endsAt: LAST, keptUntil: KEPT }));
    await settle();
    expect(dialog()).toBeNull();
    expect(slot('billing-state')).toContain(`cancelled. It ends on ${day(LAST)}`);
    expect(slot('end-said')).toBe(en.billing.end.done);
    expect(button(END)).toBeUndefined();
    expect(button(KEEP)).toBeDefined();
    expect(document.activeElement?.id).toBe('billing-title');
  });

  const WORDS = {
    no_subscription: en.billing.problems.nothingToEnd,
    changed_meanwhile: en.billing.problems.endChanged,
    already_ended: en.billing.problems.alreadyEnded,
  };
  it.each(BILLING_CANCEL_REFUSALS)('refused with %s: said, and the status read', async (code) => {
    stub.cancel.mockRejectedValue(invalid(code));
    await show(endable);
    await openDialog();
    const asked = stub.status.mock.calls.length;
    await confirm();
    expect(dialog()).toBeNull();
    expect(slot('end-said')).toBe(WORDS[code]);
    expect(stub.status.mock.calls.length).toBeGreaterThan(asked);
    expect(document.activeElement).toBe(button(END));
    expect(text()).not.toMatch(/nothing (was )?(changed|happened)/i);
  });

  it('refused to somebody who may not: said', async () => {
    stub.cancel.mockRejectedValue(refusal('FORBIDDEN'));
    await show(endable);
    await openDialog();
    await confirm();
    expect(slot('end-said')).toBe(en.billing.problems.notAllowed);
  });

  it('no answer, and it was done: the status says so', async () => {
    stub.cancel.mockImplementation(async () => {
      stub.status.mockResolvedValue(cancelled);
      throw lost();
    });
    await show(endable);
    await openDialog();
    await confirm();
    expect(slot('end-said')).toBe(
      `The answer did not arrive. The subscription is cancelled and ends on ${day(LAST)}.`,
    );
    expect(button(KEEP)).toBeDefined();
  });

  it('no answer, and it does not show: said so, not that nothing happened', async () => {
    stub.cancel.mockRejectedValue(refusal('SERVICE_UNAVAILABLE'));
    await show(endable);
    await openDialog();
    await confirm();
    expect(slot('end-said')).toBe(en.billing.end.lostNotShown);
    expect(button(END)).toBeDefined();
  });

  it.each([
    ['answered as done', async () => ({ endsAt: LAST, keptUntil: KEPT })],
    [
      'no answer',
      async () => {
        throw lost();
      },
    ],
  ])('the end came first, %s: over, not that it can be taken back', async (_name, answer) => {
    for (const now of [shut, open]) {
      stub.cancel.mockImplementation(async () => {
        stub.status.mockResolvedValue(now);
        return answer();
      });
      await show(endable);
      await openDialog();
      await confirm();
      expect(slot('end-said')).toBe(en.billing.problems.alreadyEnded);
      expect(button(en.billing.page.checkAgain)).toBeUndefined();
    }
  });

  it('no connection: not known, and "Check again" reads', async () => {
    await show(endable);
    await openDialog();
    onlineManager.setOnline(false);
    stub.cancel.mockRejectedValue(lost());
    stub.status.mockRejectedValue(lost());
    await confirm();
    expect(slot('end-said')).toContain(en.billing.end.unknownCancel);
    expect(stub.cancel).toHaveBeenCalledTimes(1);
    onlineManager.setOnline(true);
    stub.status.mockResolvedValue(cancelled);
    await click(button(en.billing.page.checkAgain));
    expect(slot('end-said')).toContain('is cancelled and ends on');
    expect(stub.cancel).toHaveBeenCalledTimes(1);
  });

  it('a trial with a card: the words of a trial', async () => {
    await show({ ...endable, state: 'trialing', trialEndsAt: LAST });
    await click(button(en.billing.end.trialAction));
    expect(dialog()?.textContent).toContain(en.billing.end.trialTitle);
    expect(point('day')).toBe(`The free trial ends on ${day(LAST)}, and nothing is charged.`);
    expect(buttonIn(dialog(), `End the free trial on ${day(LAST)}`)).toBeDefined();
  });

  it('a debt before the end: ending is offered and the invoice stays owed', async () => {
    await show({ ...endable, ...overdue });
    await openDialog();
    expect(point('debt')).toBe(en.billing.end.debt);
  });

  it('in the other writing direction the dialog has no findings', async () => {
    const other = JSON.parse(readFileSync('packages/i18n/locales/ar-XB.json', 'utf8'));
    for (const ns of ['billing', 'common']) {
      i18n.addResourceBundle('ar-XB', ns, other[ns], true, true);
    }
    await i18n.changeLanguage('ar-XB');
    await show(endable);
    await click(button(other.billing.end.action));
    expect(dialog()?.textContent).toContain(other.billing.end.access);
    expect(accessProblems(dialog() as HTMLElement)).toEqual([]);
    expect(accessProblems(host())).toEqual([]);
  });
});

describe('cancelled', () => {
  it('the day, what comes after, and one press takes it back', async () => {
    await show(cancelled);
    expect(slot('billing-state')).toContain(`It ends on ${day(LAST)}`);
    expect(slot('billing-cancelled')).toBe(
      `After that day nobody can use the workspace. The data is kept until ${day(KEPT)} and can be deleted after that.`,
    );
    expect(button(END)).toBeUndefined();
    // Changing the plan without self service still takes a letter; stopping does not.
    expect(text()).not.toMatch(/to stop/i);
    expect(button(KEEP)?.dataset.variant).toBe('outline');
    stub.status.mockResolvedValue(endable);
    await click(button(KEEP));
    expect(dialog()).toBeNull();
    expect(stub.resume).toHaveBeenCalledTimes(1);
    expect(slot('end-said')).toBe(en.billing.end.kept);
    expect(button(KEEP)).toBeUndefined();
    expect(button(END)).toBeDefined();
    expect(document.activeElement?.id).toBe('billing-title');
  });

  it('open longer than the last paid day: that day is the one nobody can use it after', async () => {
    await show({ ...cancelled, openUntil: OPEN });
    expect(slot('billing-state')).toContain(`It ends on ${day(LAST)}`);
    expect(slot('billing-cancelled')).toBe(
      `The workspace is open until ${day(OPEN)}. After that day nobody can use it. The data is kept until ${day(KEPT)} and can be deleted after that.`,
    );
  });

  it('a second press while the call runs sends nothing', async () => {
    stub.resume.mockReturnValue(new Promise(() => {}));
    await show(cancelled);
    await click(button(KEEP));
    await click(button(KEEP));
    expect(stub.resume).toHaveBeenCalledTimes(1);
  });

  it('taking back: already ended is said', async () => {
    stub.resume.mockImplementation(async () => {
      stub.status.mockResolvedValue(shut);
      throw invalid('already_ended');
    });
    await show(cancelled);
    await click(button(KEEP));
    expect(slot('end-said')).toBe(en.billing.problems.alreadyEnded);
    expect(slot('billing-state')).toBe(`The subscription ended on ${day(LAST)}.`);
  });

  it('taking back without an answer: what is so now', async () => {
    stub.resume.mockRejectedValue(lost());
    await show(cancelled);
    await click(button(KEEP));
    expect(slot('end-said')).toBe(en.billing.end.lostStillCancelled);
  });

  it('a member reads the day and whom to ask', async () => {
    await show(member(cancelled));
    expect(slot('billing-state')).toContain(day(LAST));
    expect(slot('billing-payer')).toContain(PAYER.email);
    expect(host().querySelectorAll('button')).toHaveLength(0);
  });

  it('with a debt: the debt is the state, and the day stands beside it', async () => {
    await show({ ...cancelled, ...overdue });
    expect(slot('billing-state')).toContain('A payment has been overdue since');
    expect(slot('billing-cancelled')).toContain(
      `The subscription is cancelled. It ends on ${day(LAST)}.`,
    );
    expect(button(KEEP)).toBeDefined();
  });
});

describe('ended', () => {
  it('the payer: the day, the data, and buying again; never an overdue payment', async () => {
    await show(shut);
    expect(slot('billing-state')).toBe(`The subscription ended on ${day(LAST)}.`);
    expect(slot('billing-data')).toBe(
      `Your data is kept until ${day(KEPT)} and can be deleted after that. Write to us and we send you your data.`,
    );
    expect(filled()).toEqual([en.billing.page.addPayment]);
    expect(button(END)).toBeUndefined();
    expect(button(KEEP)).toBeUndefined();
    expect(text()).not.toMatch(/overdue|to stop|change the plan/i);
    expect(accessProblems(host())).toEqual([]);
  });

  it('a member: the same without the buttons, and whom to ask', async () => {
    await show(member(shut));
    expect(slot('billing-state')).toBe(`The subscription ended on ${day(LAST)}.`);
    expect(slot('billing-data')).toContain('we send you your data');
    expect(slot('billing-payer')).toContain(PAYER.email);
    expect(host().querySelectorAll('button')).toHaveLength(0);
  });

  it('without a day the data is kept until, none is named', async () => {
    await show({ ...shut, keptUntil: undefined });
    expect(slot('billing-data')).toBe(en.billing.page.endedDataNoDay);
  });

  it.each([
    ['with a later day', open],
    ['without one (`openUntil` absent)', { ...open, openUntil: undefined }],
  ])('still open, %s: open until that day, choose a plan', async (_name, status) => {
    await show(status);
    expect(slot('billing-state')).toBe(
      `The subscription is over. The workspace is open until ${day(OPEN)}. To go on, buy a new plan.`,
    );
    expect(slot('billing-cancelled')).toBeUndefined();
    expect(button(KEEP)).toBeUndefined();
    expect(filled()).toEqual([en.billing.page.addPayment]);
  });

  it('no last day is known: over, and no day', async () => {
    await show({ ...running, subscribed: false, endedDayUnknown: true });
    expect(slot('billing-state')).toBe(en.billing.page.stateOver);
  });

  it('a debt after the end has its own line and the payment page comes first', async () => {
    await show({ ...shut, pastDueSince: SINCE });
    expect(slot('billing-state')).toBe(`The subscription ended on ${day(LAST)}.`);
    expect(slot('billing-debt')).toContain(`open since ${day(SINCE)}`);
    // Buying opens this one, whatever is still owed (D18): no threat that it stays locked.
    expect(slot('billing-open-invoice')).toBe(en.billing.page.openInvoiceToo);
    expect(text()).not.toMatch(/lock/i);
    expect(filled()).toEqual([en.billing.page.portal]);
    const names = [...host().querySelectorAll('button')].map((b) => b.textContent);
    expect(names.indexOf(en.billing.page.portal)).toBeLessThan(
      names.indexOf(en.billing.page.addPayment),
    );
  });

  it('a member reads of that debt, and of no payment page he does not have', async () => {
    await show(member({ ...shut, pastDueSince: SINCE }));
    expect(slot('billing-debt')).toContain(`open since ${day(SINCE)}`);
    expect(text()).not.toMatch(/payment page/i);
    expect(slot('billing-payer')).toContain(PAYER.email);
  });

  it('a subscription that was given up and is not over: a new plan alone opens nothing', async () => {
    await show({ ...running, ...overdue, subscribed: false, locked: true });
    expect(slot('billing-open-invoice')).toBe(en.billing.page.openInvoiceFirst);
    expect(filled()).toEqual([en.billing.page.portal]);
  });

  it('a debt with `payOpensDays`: over, what paying opens, and that a plan is bought anew', async () => {
    await show({ ...running, ...overdue, subscribed: false, locked: true, payOpensDays: 14 });
    expect(slot('billing-debt')).toBe(
      'The subscription is over. Paying the open invoice opens the workspace for 14 days. To go on after that, buy a new plan.',
    );
    expect(slot('billing-open-invoice')).toBe(en.billing.page.openInvoiceMayLock);
    // It is over already: there is nothing to stop.
    expect(text()).not.toMatch(/to stop/i);
    expect(filled()).toEqual([en.billing.page.portal]);
  });

  it('a subscription that runs beside no debt has none of these lines', async () => {
    await show(endable);
    for (const name of ['billing-debt', 'billing-open-invoice', 'billing-data']) {
      expect(slot(name)).toBeUndefined();
    }
  });
});

describe("the shell's banner", () => {
  // The banner loads its part on demand; loaded before, it is there after `settle` however busy the machine is.
  beforeAll(() => import('../src/views/billing/ending-reminder'));

  const banner = () => <EndingBanner endsAt={LAST} />;

  it('the payer: the day, one press to keep, and the link', async () => {
    await show(cancelled, banner());
    expect(slot('ending-banner')).toContain(`It ends on ${day(LAST)}.`);
    expect(text()).not.toMatch(/read-only/i);
    expect(host().querySelector('a')?.getAttribute('href')).toBe('/billing');
    expect(accessProblems(host())).toEqual([]);
    await click(button(KEEP));
    expect(stub.resume).toHaveBeenCalledTimes(1);
  });

  it('once taken back it says so and keeps the focus', async () => {
    stub.status.mockResolvedValue(cancelled);
    const { useState } = await import('react');
    const Shell = () => {
      const [endsAt, setEndsAt] = useState<string | undefined>(LAST);
      return (
        <>
          <EndingBanner endsAt={endsAt} />
          <input aria-label="me" onClick={() => setEndsAt(undefined)} />
        </>
      );
    };
    await show(cancelled, <Shell />);
    stub.status.mockResolvedValue(endable);
    await click(button(KEEP));
    await act(async () => host().querySelector('input')?.click());
    await settle();
    expect(slot('end-said')).toBe(en.billing.end.kept);
    expect(button(KEEP)).toBeUndefined();
    expect(document.activeElement?.getAttribute('data-slot')).toBe('ending-banner');
  });

  it('taken back, and `me.get` still names the day: no "cancelled" and no button', async () => {
    await show(cancelled, banner());
    stub.status.mockResolvedValue(endable);
    await click(button(KEEP));
    expect(slot('ending-banner')).toBe(en.billing.end.kept);
    expect(host().querySelectorAll('button, a')).toHaveLength(0);
    expect(document.activeElement?.getAttribute('data-slot')).toBe('ending-banner');
  });

  it('open longer than the last paid day: both days', async () => {
    await show({ ...cancelled, openUntil: OPEN }, banner());
    expect(slot('ending-banner')).toContain(
      `It ends on ${day(LAST)}. The workspace is open until ${day(OPEN)}. After that day nobody can use it.`,
    );
  });

  it('a member who is told: the day and whom to ask, no button and no link', async () => {
    await show(member(cancelled), banner());
    expect(slot('ending-banner')).toContain(day(LAST));
    expect(slot('ending-payer')).toContain(PAYER.email);
    expect(host().querySelectorAll('button, a')).toHaveLength(0);
    expect(text()).not.toMatch(/read-only/i);
  });

  it('one who is not told: nothing drawn and nothing asked', async () => {
    stub.status.mockClear();
    page = await mount(<EndingBanner endsAt={undefined} />, stub.client ?? undefined);
    expect(text()).toBe('');
    expect(stub.status).not.toHaveBeenCalled();
  });

  it('after the end with days left: nothing to keep, a link to the plans', async () => {
    await show(open, <EndingBanner endsAt={OPEN} />);
    expect(slot('ending-banner')).toContain(`The workspace is open until ${day(OPEN)}.`);
    expect(button(KEEP)).toBeUndefined();
    expect(host().querySelector('a')?.textContent).toBe(en.billing.banner.plans);
    expect(text()).not.toMatch(/read-only/i);
  });
});
