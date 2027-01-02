// `/billing` of a company whose plan names an offer for after a cancellation (TOF3S11, Q42.306): what is read before
// the subscription is ended, while it is cancelled and still open, and after the last day, when the offer can be
// taken beside buying again. The API is stubbed; the catalog is the real one. The offer is this file's own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toast } from '@erp/ui';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BillingPage } from '../src/views/billing/billing-page';
import { accessProblems, en, i18n, mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({
  me: {
    features: ['core', 'records.csv', 'billing.offers'] as string[],
    grants: {} as Record<string, boolean>,
    locked: false,
    stage: 'ok',
    user: { id: 'u-a' },
    tenant: { id: 't-a' },
  },
  status: vi.fn(),
  takeOffer: vi.fn(),
  cancel: vi.fn(),
  portal: vi.fn(),
  checkout: vi.fn(),
  list: vi.fn(),
  config: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
}));
vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  stub.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: stub.client,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => ({ ...stub.me }) }),
    signOut: async () => {},
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: stub.config }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: {
      billing: {
        status: stub.status,
        takeOffer: stub.takeOffer,
        cancel: stub.cancel,
        portal: stub.portal,
        checkout: stub.checkout,
      },
      members: { list: stub.list },
    },
  };
});

// At noon, so that the day is the same in every time zone the tests run in.
const LAST = '2030-03-31T12:00:00.000Z';
const KEPT = '2030-06-29T12:00:00.000Z';
const day = (iso: string) =>
  new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(new Date(iso));
const TITLE = 'Small and steady';
const OFFER = {
  id: '01900000-0000-7000-8000-000000000001',
  title: { en: TITLE },
  description: { en: 'For a small team.' },
  features: ['core'],
  featuresOff: [],
  limits: { seats: 2, records: 50 },
  kinds: ['contact'],
  fits: true,
};
const running = {
  plan: { key: 'grand', name: 'Grand plan' },
  seats: { used: 2, limit: 9 },
  pastDueSince: null,
  lockAt: null,
  locked: false,
  stage: 'ok',
  readOnlyAt: null,
  shutAt: null,
  state: 'active',
  trialEndsAt: null,
  billingUser: true,
  portal: true,
  subscribed: true,
  cancelEndsAt: LAST,
  keptUntil: KEPT,
  keepDays: 90,
};
const endable = { ...running, offerAfterEnd: { ...OFFER, from: LAST } };
const { cancelEndsAt: _gone, ...over } = running;
const cancelled = { ...over, endsAt: LAST, nextOffer: { ...OFFER, from: LAST } };
const shut = {
  ...over,
  subscribed: false,
  state: 'shut',
  stage: 'shut',
  locked: true,
  endedAt: LAST,
  nextOffer: OFFER as object | undefined,
};
const onOffer = {
  ...over,
  keptUntil: undefined,
  keepDays: undefined,
  subscribed: false,
  offer: { title: { en: TITLE }, featuresOff: [], limits: OFFER.limits, kinds: OFFER.kinds },
};

const refusal = (code: string, data?: object) => Object.assign(new Error(code), { code, data });
const invalid = (code: string) => refusal('VALIDATION', { issues: [{ path: 'offerId', code }] });

let page: Awaited<ReturnType<typeof mount>> | undefined;
beforeEach(() => {
  window.sessionStorage.clear();
  for (const one of Object.values(stub)) if (vi.isMockFunction(one)) one.mockReset();
  stub.me = { ...stub.me, grants: {}, locked: false, stage: 'ok' };
  stub.config.mockResolvedValue({
    config: {
      recordTypes: [
        { id: 't1', key: 'contact', name: { en: 'Contact' }, pluralName: { en: 'Contacts' } },
      ],
    },
  });
  stub.takeOffer.mockImplementation(async () => {
    stub.status.mockResolvedValue(onOffer);
    stub.me = { ...stub.me, locked: false, stage: 'ok' };
    return { planKey: 'small', offerId: OFFER.id };
  });
});
afterEach(async () => {
  page?.unmount();
  page = undefined;
  stub.client?.clear();
  await i18n.changeLanguage('en');
  vi.restoreAllMocks();
});
async function show(status: { locked: boolean; stage: string }) {
  stub.status.mockResolvedValue(status);
  stub.me = { ...stub.me, locked: status.locked, stage: status.stage };
  // As a shut workspace answers every call of the app.
  if (status.locked) stub.config.mockRejectedValue(refusal('PAYMENT_REQUIRED'));
  page?.unmount();
  stub.client?.clear();
  page = await mount(<BillingPage />, stub.client ?? undefined);
}
const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const slot = (name: string) => host().querySelector<HTMLElement>(`[data-slot="${name}"]`);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const point = (name: string) => dialog()?.querySelector(`[data-point="${name}"]`)?.textContent;
const points = () =>
  [...(dialog()?.querySelectorAll<HTMLElement>('[data-point]') ?? [])].map((p) => p.dataset.point);
const buttonIn = (root: ParentNode | null | undefined, name: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find((b) => b.textContent === name);
const click = async (el: HTMLElement | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => {
    el?.focus();
    el?.click();
  });
  await settle();
};
const GO_ON = `Go on with ${TITLE}`;
const goOn = () => buttonIn(slot('next-offer'), GO_ON);
const openEnd = () => click(buttonIn(host(), en.billing.end.action));

describe('before the subscription is ended', () => {
  it('the question names the offer after all it says today, as things stand, with what it holds', async () => {
    await show(endable);
    expect(slot('next-offer')).toBeNull();
    await openEnd();
    expect(points()).toEqual(['day', 'access', 'data', 'back', 'next']);
    const said = point('next') ?? '';
    for (const part of [
      // By itself, for the line before it names the day the data is kept until.
      `As things stand now, you can go on with ${TITLE} without paying. You have to choose that here yourself, once access has ended and before the data is deleted.`,
      'At most 2 users.',
      'At most 50 records.',
      'Kinds of record you can add and change: Contacts.',
      'CSV export and import',
    ]) {
      expect(said).toContain(part);
    }
    expect(said).not.toContain('People here');
    // The button leads to the end of the subscription, and to nothing else.
    expect(buttonIn(dialog(), GO_ON)).toBeUndefined();
    await click(buttonIn(dialog(), `End the subscription on ${day(LAST)}`));
    expect(stub.cancel.mock.calls.map((c) => c[0])).toEqual([{ endsAt: LAST }]);
    expect(accessProblems(host())).toEqual([]);
  });

  it('more people than it allows: both numbers', async () => {
    await show({
      ...endable,
      seats: { used: 4, limit: 9 },
      offerAfterEnd: { ...endable.offerAfterEnd, fits: false },
    });
    await openEnd();
    expect(point('next')).toContain(
      `People here, open invitations included: 4. This offer allows 2. ${en.billing.next.roomBefore}`,
    );
  });

  it('without such an offer the question is the one of before, word for word', async () => {
    await show(running);
    await openEnd();
    expect(points()).toEqual(['day', 'access', 'data', 'back']);
    expect(dialog()?.textContent).toBe(
      [
        en.billing.end.title,
        en.billing.end.help,
        `The last day of the subscription is ${day(LAST)}.`,
        en.billing.end.access,
        `The data is kept until ${day(KEPT)} and can be deleted after that.`,
        en.billing.end.back,
        en.billing.page.cancel,
        `End the subscription on ${day(LAST)}`,
      ].join(''),
    );
  });
});

describe('cancelled and still open', () => {
  it('the offer and the day it can be taken from, and no button', async () => {
    await show(cancelled);
    const said = slot('next-offer')?.textContent ?? '';
    expect(said).toContain(GO_ON);
    expect(said).toContain(
      `You can go on with it here from ${day(LAST)}, once access has ended, as things stand now.`,
    );
    expect(said).toContain('At most 50 records.');
    expect(slot('next-offer')?.querySelectorAll('button')).toHaveLength(0);
    expect(buttonIn(host(), en.billing.end.keep)).toBeDefined();
    expect(accessProblems(host())).toEqual([]);
  });

  it('more people than it allows: both numbers, and nobody is removed from here yet', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    await show({
      ...cancelled,
      seats: { used: 4, limit: 9 },
      nextOffer: { ...cancelled.nextOffer, fits: false },
    });
    const said = slot('next-offer')?.textContent ?? '';
    expect(said).toContain('People here, open invitations included: 4. This offer allows 2.');
    expect(said).toContain(en.billing.next.roomBefore);
    expect(slot('next-offer')?.querySelectorAll('button')).toHaveLength(0);
    expect(stub.list).not.toHaveBeenCalled();
  });
});

describe('after the last day', () => {
  it('beside buying again: what it holds, that it opens the workspace, and the day of the data', async () => {
    await show(shut);
    expect(slot('billing-data')?.textContent).toContain(day(KEPT));
    const said = slot('next-offer')?.textContent ?? '';
    expect(said).toContain('It has no end. No card is needed, and nothing is charged.');
    expect(said).toContain(en.billing.next.opens);
    // The app of a shut workspace tells no names of kinds, and is not asked for them.
    expect(said).toContain(en.billing.next.stopSomeKinds);
    // What it leaves out is said before the press here too.
    expect(said).toContain('CSV export and import');
    expect(stub.config).not.toHaveBeenCalled();
    // Buying stays the main action, and stands first.
    const filled = [...host().querySelectorAll<HTMLElement>('button[data-variant="default"]')];
    expect(filled).toHaveLength(1);
    expect(goOn()?.dataset.variant).toBe('outline');
    const order = filled[0]?.compareDocumentPosition(goOn() as HTMLElement) ?? 0;
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(accessProblems(host())).toEqual([]);
  });

  it('the question says what stays readable; taken, the page and the shell are open again', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue(1);
    await show(shut);
    await click(goOn());
    expect(dialog()?.textContent).toContain(en.billing.next.opens);
    expect(point('kinds')).toBe(en.billing.next.stopSomeKinds);
    expect(point('kinds')).toContain('All others stay readable.');
    await click(buttonIn(dialog(), GO_ON));
    expect(stub.takeOffer.mock.calls.map((c) => c[0])).toEqual([{ offerId: OFFER.id }]);
    // Said by the app and not by this page: the shell of a workspace that opens goes to its first page.
    expect(said.mock.calls).toEqual([[`You are now on ${TITLE}.`]]);
    expect(slot('next-offer-said')).toBeNull();
    expect(document.activeElement?.id).toBe('billing-title');
    expect(slot('billing-state')?.textContent).toBe(`You are on ${TITLE}. It has no end.`);
    expect(slot('billing-data')).toBeNull();
    expect(stub.client?.getQueryData(['me'])).toMatchObject({ locked: false });
  });

  it('a server that still calls it shut: the page says all the same that it was done, until it is open', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue(1);
    stub.takeOffer.mockResolvedValue({ planKey: 'small', offerId: OFFER.id });
    await show(shut);
    await click(goOn());
    await click(buttonIn(dialog(), GO_ON));
    expect(said).toHaveBeenCalledTimes(1);
    expect(slot('billing-state')?.textContent).toContain('ended');
    expect(slot('next-offer-said')?.textContent).toBe(`You are now on ${TITLE}.`);
    expect(slot('next-offer-said')?.getAttribute('role')).toBe('status');
    await act(async () => stub.client?.setQueryData(['billing-status'], onOffer));
    await settle();
    expect(slot('next-offer-said')).toBeNull();
  });

  it('an answer that was lost, and it was taken: said by the app; not taken: nothing is claimed', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue(1);
    for (const taken of [true, false]) {
      said.mockClear();
      stub.takeOffer.mockImplementation(async () => {
        if (taken) stub.status.mockResolvedValue(onOffer);
        throw new TypeError('Failed to fetch');
      });
      await show(shut);
      await click(goOn());
      await click(buttonIn(dialog(), GO_ON));
      expect(said).toHaveBeenCalledTimes(taken ? 1 : 0);
      expect(slot('next-offer-said')?.textContent).toBe(
        taken ? en.billing.end.lostRead : en.billing.next.lostAgain,
      );
    }
  });

  it('a lost answer while something else was bought: nothing is claimed of this offer', async () => {
    const said = vi.spyOn(toast, 'success').mockReturnValue(1);
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockResolvedValue({
        ...onOffer,
        offer: { ...onOffer.offer, title: { en: 'Another one' } },
      });
      throw new TypeError('Failed to fetch');
    });
    await show(shut);
    await click(goOn());
    await click(buttonIn(dialog(), GO_ON));
    expect(said).not.toHaveBeenCalled();
    expect(slot('next-offer-said')?.textContent).toBe(en.billing.end.lostRead);
  });

  it('too many people: both numbers, and the people to make room', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    stub.list.mockResolvedValue({ members: [], invitations: [], seats: { used: 4, limit: 9 } });
    await show({
      ...shut,
      seats: { used: 4, limit: 9 },
      nextOffer: { ...OFFER, fits: false },
    });
    expect(slot('next-offer')?.textContent).toContain(
      'People here, open invitations included: 4. This offer allows 2.',
    );
    expect(stub.list).toHaveBeenCalled();
    expect(goOn()).toBeUndefined();
  });

  it.each([
    ['deletion_started', en.billing.problems.offerDeletion],
    ['has_debt', en.billing.problems.offerDebt],
    ['not_ended', en.billing.problems.offerNotEnded],
  ])('refused with %s: said, and buying again is still there', async (code, words) => {
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockResolvedValue({ ...shut, nextOffer: undefined });
      throw invalid(code);
    });
    await show(shut);
    await click(goOn());
    await click(buttonIn(dialog(), GO_ON));
    expect(slot('next-offer-said')?.textContent).toBe(words);
    expect(slot('next-offer-said')?.getAttribute('role')).toBe('alert');
    expect(slot('next-offer')).toBeNull();
    expect(host().querySelectorAll('button[data-variant="default"]')).toHaveLength(1);
  });

  it('no offer, an older server, and anybody but who pays: the page of before', async () => {
    await show({ ...shut, nextOffer: undefined });
    expect(slot('next-offer')).toBeNull();
    expect(text()).not.toContain(TITLE);
    const { portal: _p, nextOffer: _n, ...rest } = shut;
    await show({ ...rest, billingUser: false, payer: null } as typeof shut);
    expect(slot('next-offer')).toBeNull();
    expect(host().querySelectorAll('button')).toHaveLength(0);
  });

  it('from right to left nothing is unnamed, and only sides that turn with the language', async () => {
    const rtl = JSON.parse(
      readFileSync(join(process.cwd(), 'packages/i18n/locales/ar-XB.json'), 'utf8'),
    );
    i18n.addResourceBundle('ar-XB', 'billing', rtl.billing, true, true);
    await i18n.changeLanguage('ar-XB');
    for (const status of [cancelled, shut]) {
      await show(status);
      const part = slot('next-offer');
      expect(part?.textContent).not.toMatch(/\bnext\.\w+/);
      expect(part?.outerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
      expect(accessProblems(host())).toEqual([]);
    }
  });
});
