// `/billing` offers to go on with the next offer (TOF1S09c): what it holds, the question, each refusal,
// making room, and an offer without an end. The API is stubbed; the catalog is the real one. The offers
// here are this file's own.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { followOwner } from '@erp/runtime';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BILLING_TAKE_OFFER_REFUSALS } from '../../../packages/api-contract/src/contract/billing.ts';
import { BillingPage } from '../src/views/billing/billing-page';
import { ReadOnlyBanner } from '../src/views/billing/read-only-banner';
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
  checkout: vi.fn(),
  portal: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
  revoke: vi.fn(),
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
        checkout: stub.checkout,
        portal: stub.portal,
      },
      members: { list: stub.list, remove: stub.remove, revokeInvitation: stub.revoke },
    },
  };
});

const rtl = JSON.parse(
  readFileSync(join(process.cwd(), 'packages/i18n/locales/ar-XB.json'), 'utf8'),
);
const ENDS = '2030-03-31T12:00:00.000Z';
const NEXT = {
  id: '01900000-0000-7000-8000-000000000001',
  title: { en: 'Small and steady' },
  description: { en: 'For a small team.' },
  features: ['core'],
  featuresOff: [],
  limits: { seats: 2, records: 50 },
  kinds: ['contact'],
  fits: true,
};
const running = {
  plan: { key: 'standard', name: 'Standard plan' },
  seats: { used: 2, limit: 5 },
  pastDueSince: null,
  lockAt: null,
  locked: false,
  stage: 'ok',
  readOnlyAt: ENDS as string | null,
  shutAt: null,
  state: 'trialing',
  trialEndsAt: ENDS as string | null,
  billingUser: true,
  portal: false,
  subscribed: false,
  nextOffer: NEXT as Partial<typeof NEXT> | undefined,
};
const readOnly = { ...running, state: 'restricted', stage: 'restricted' };
const endless = {
  ...running,
  state: 'active',
  readOnlyAt: null,
  trialEndsAt: null,
  nextOffer: undefined,
  offer: {
    title: { en: 'Small and steady' },
    featuresOff: ['records.csv'],
    limits: { seats: 2, records: 50 },
    kinds: ['contact'],
  },
};
const people = (members: string[], invitations: string[] = []) => ({
  members: members.map((name) => ({
    userId: name === 'Ada' ? 'u-a' : `u-${name}`,
    name,
    email: `${name.toLowerCase()}@example.test`,
    roleIds: [],
    joinedAt: ENDS,
  })),
  invitations: invitations.map((email) => ({
    id: `i-${email}`,
    email,
    roleIds: [],
    createdAt: ENDS,
    expiresAt: ENDS,
  })),
  seats: { used: members.length + invitations.length, limit: 5 },
});

const refusal = (code: string, data?: object) => Object.assign(new Error(code), { code, data });
const invalid = (code: string) => refusal('VALIDATION', { issues: [{ path: 'offerId', code }] });
function deferred() {
  let answer!: (value?: unknown) => void;
  const promise = new Promise((resolve) => {
    answer = resolve;
  });
  return { promise, answer };
}

let page: Awaited<ReturnType<typeof mount>> | undefined;
beforeEach(() => {
  for (const one of Object.values(stub)) if (vi.isMockFunction(one)) one.mockReset();
  stub.me = {
    ...stub.me,
    features: ['core', 'records.csv', 'billing.offers'],
    grants: {},
    stage: 'ok',
    user: { id: 'u-a' },
  };
  stub.config.mockResolvedValue({
    config: {
      recordTypes: [
        { id: 't1', key: 'contact', name: { en: 'Contact' }, pluralName: { en: 'Contacts' } },
      ],
    },
  });
  stub.takeOffer.mockImplementation(async () => {
    stub.status.mockResolvedValue(endless);
    return { planKey: 'small', offerId: NEXT.id };
  });
});
afterEach(async () => {
  page?.unmount();
  page = undefined;
  stub.client?.clear();
  await i18n.changeLanguage('en');
});
async function show(status: object, node = <BillingPage />) {
  stub.status.mockResolvedValue(status);
  page?.unmount();
  stub.client?.clear();
  page = await mount(node, stub.client ?? undefined);
}
const host = () => page?.host as HTMLElement;
const text = () => page?.text() ?? '';
const slot = (name: string) => host().querySelector<HTMLElement>(`[data-slot="${name}"]`);
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const points = () =>
  [...(dialog()?.querySelectorAll('[data-point]') ?? [])].map((p) => p.textContent);
const buttonIn = (root: ParentNode | null | undefined, name: string) =>
  [...(root?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent === name || b.getAttribute('aria-label') === name,
  );
const click = async (el: HTMLElement | null | undefined) => {
  expect(el).toBeTruthy();
  await act(async () => {
    el?.focus();
    el?.click();
  });
  await settle();
};
/** An answer as a server gives it: after the question is closed and the keyboard is back. */
const later = <T,>(answer: T) => new Promise<T>((done) => setTimeout(() => done(answer), 40));
const waited = async () => {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 120));
  });
  await settle();
};
const GO_ON = 'Go on with Small and steady';
const goOn = () => buttonIn(slot('next-offer'), GO_ON);
const confirm = () => click(buttonIn(dialog(), GO_ON));
const take = async () => {
  await click(goOn());
  await confirm();
};

describe('what the person who pays reads', () => {
  it.each([
    ['while the offer runs', running],
    ['on its last day', { ...running, trialEndsAt: new Date().toISOString() }],
    ['while the workspace is read-only', readOnly],
  ])('%s: the next offer by its title, what it holds and what changes', async (_name, status) => {
    await show(status);
    const said = slot('next-offer')?.textContent ?? '';
    for (const part of [
      'For a small team.',
      'It has no end.',
      'No card is needed, and nothing is charged.',
      'At most 2 users.',
      'At most 50 records.',
      'Kinds of record you can add and change: Contacts.',
      'CSV export and import',
    ]) {
      expect(said).toContain(part);
    }
    // That going on itself is over afterwards is not told as a loss.
    expect(said).not.toContain(en.billing.signup.feature.other);
    // Paying is the main action, this is the second.
    expect(goOn()?.dataset.variant).toBe('outline');
    expect(host().querySelectorAll('button[data-variant="default"]')).toHaveLength(1);
    expect(accessProblems(host())).toEqual([]);
  });

  it('from right to left: the same parts, and nothing unnamed', async () => {
    i18n.addResourceBundle('ar-XB', 'billing', rtl.billing, true, true);
    await i18n.changeLanguage('ar-XB');
    await show(readOnly);
    expect(slot('next-offer')?.querySelectorAll('li').length).toBeGreaterThan(3);
    expect(slot('next-offer')?.textContent).not.toMatch(/\bnext\.\w+/);
    // Only sides that turn with the language.
    expect(slot('next-offer')?.outerHTML).not.toMatch(/\b(ml|mr|pl|pr|left|right)-/);
    expect(accessProblems(host())).toEqual([]);
  });

  it('says how long it runs, and lacks a name where staff gave none', async () => {
    const { title: _title, description: _description, kinds: _kinds, ...plain } = NEXT;
    await show({
      ...running,
      nextOffer: {
        ...plain,
        days: 30,
        features: ['core', 'records.csv', 'billing.self_service'],
        limits: { seats: null, records: null },
      },
    });
    expect(slot('next-offer')?.textContent).toContain('It runs for 30 days from today.');
    await click(buttonIn(slot('next-offer'), en.billing.next.actionPlain));
    expect(points()).toEqual([en.billing.next.stays, en.billing.next.planLater]);
  });

  it('nothing of it without a next offer, as with an older server, or for anybody else', async () => {
    await show({ ...running, nextOffer: undefined });
    expect(slot('next-offer')).toBeNull();
    for (const grants of [{}, { manageMembers: true }]) {
      stub.me = { ...stub.me, grants };
      const { portal: _p, subscribed: _s, nextOffer: _n, ...member } = running;
      await show({ ...member, billingUser: false, payer: null });
      expect(slot('next-offer')).toBeNull();
      expect(stub.list).not.toHaveBeenCalled();
    }
  });

  it('the banner of a read-only workspace names it too', async () => {
    await show(readOnly, <ReadOnlyBanner shutAt={ENDS} onBillingPage={false} />);
    expect(slot('read-only-next')?.textContent).toBe('You can also go on with Small and steady.');
    await show(
      { ...readOnly, nextOffer: undefined },
      <ReadOnlyBanner shutAt={ENDS} onBillingPage={false} />,
    );
    expect(slot('read-only-next')).toBeNull();
  });
});

describe('going on', () => {
  it('asks in at most four lines what stays and what stops; Cancel sends nothing', async () => {
    await show(running);
    await click(goOn());
    expect(points()).toEqual([
      en.billing.next.staysWithout,
      'Users: at most 2. Records: at most 50. Above that, nobody can be invited and nothing added.',
      'Only these kinds of record can be added and changed: Contacts. All others stay readable.',
      en.billing.next.planWrite,
    ]);
    // The running offer ends with the press, not at its own end.
    expect(dialog()?.textContent).toContain(en.billing.next.startsNow);
    expect(slot('next-offer')?.textContent).toContain(en.billing.next.startsNow);
    expect(accessProblems(dialog() as HTMLElement)).toEqual([]);
    await click(buttonIn(dialog(), en.billing.page.cancel));
    expect(dialog()).toBeNull();
    expect(stub.takeOffer).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(goOn());
  });

  it('one press, one call for the version that was read; then the page and the shell are read anew', async () => {
    const answer = deferred();
    stub.takeOffer.mockImplementation(async () => {
      await answer.promise;
      stub.status.mockResolvedValue(endless);
      return { planKey: 'small', offerId: NEXT.id };
    });
    await show(readOnly);
    const asked = stub.config.mock.calls.length;
    await click(goOn());
    stub.client?.setQueryData(['billing-status'], {
      ...readOnly,
      nextOffer: { ...NEXT, id: '01900000-0000-7000-8000-000000000002' },
    });
    await settle();
    await confirm();
    await confirm();
    await click(buttonIn(dialog(), en.billing.page.cancel));
    expect(dialog()).not.toBeNull();
    expect(stub.takeOffer.mock.calls.map((c) => c[0])).toEqual([{ offerId: NEXT.id }]);
    await act(async () => answer.answer());
    await settle();
    expect(dialog()).toBeNull();
    expect(slot('next-offer')).toBeNull();
    expect(slot('next-offer-said')?.textContent).toBe('You are now on Small and steady.');
    expect(slot('next-offer-said')?.getAttribute('role')).toBe('status');
    expect(slot('billing-state')?.textContent).toBe('You are on Small and steady. It has no end.');
    expect(document.activeElement?.id).toBe('billing-title');
    expect(stub.config.mock.calls.length).toBeGreaterThan(asked);
  });

  const WORDS = {
    has_subscription: en.billing.problems.hasSubscription,
    payment_processing: en.billing.problems.paymentProcessing,
    not_open: en.billing.problems.offerNotOpen,
    no_offer: en.billing.problems.offerNone,
    offer_changed: en.billing.problems.offerChanged,
    already_used: en.billing.problems.offerUsed,
    not_ended: en.billing.problems.offerNotEnded,
    has_debt: en.billing.problems.offerDebt,
    deletion_started: en.billing.problems.offerDeletion,
  };
  it.each(BILLING_TAKE_OFFER_REFUSALS)(
    'refused with %s: said, and nothing is taken by itself',
    async (code) => {
      const newer = { ...NEXT, id: '01900000-0000-7000-8000-000000000002', title: { en: 'Newer' } };
      stub.takeOffer.mockImplementation(async () => {
        if (code === 'offer_changed')
          stub.status.mockResolvedValue({ ...running, nextOffer: newer });
        throw invalid(code);
      });
      await show(running);
      await take();
      expect(dialog()).toBeNull();
      expect(slot('next-offer-said')?.textContent).toBe(WORDS[code]);
      expect(slot('next-offer-said')?.getAttribute('role')).toBe('alert');
      expect(stub.takeOffer).toHaveBeenCalledTimes(1);
      expect(slot('next-offer')?.contains(document.activeElement)).toBe(true);
      if (code === 'offer_changed') {
        expect(slot('next-offer')?.textContent).toContain('Go on with Newer');
      }
    },
  );

  it('refused, and no offer is left: the focus is at the heading and the way to pay is there', async () => {
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockResolvedValue({ ...running, nextOffer: undefined });
      throw invalid('no_offer');
    });
    await show(running);
    await take();
    expect(slot('next-offer')).toBeNull();
    expect(slot('next-offer-said')?.textContent).toBe(en.billing.problems.offerNone);
    expect(document.activeElement?.id).toBe('billing-title');
    expect(buttonIn(host(), en.billing.page.addPayment)).toBeDefined();
  });

  it.each([
    ['no_offer', invalid('no_offer'), { ...running, nextOffer: undefined }, 'billing-title'],
    [
      'has_subscription',
      invalid('has_subscription'),
      { ...running, state: 'active', subscribed: true, nextOffer: undefined },
      'billing-title',
    ],
    ['an answer that was lost, and it was taken', new TypeError('x'), endless, 'billing-title'],
    [
      'SEAT_LIMIT',
      refusal('SEAT_LIMIT', { used: 3, limit: 2 }),
      { ...running, seats: { used: 3, limit: 5 }, nextOffer: { ...NEXT, fits: false } },
      '',
    ],
  ])('%s, and the status a moment later: the keyboard is never lost', async (_, error, now, at) => {
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockImplementation(() => later(now));
      throw error;
    });
    await show(running);
    await take();
    await waited();
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement?.id).toBe(at);
    if (at === '') expect(document.activeElement?.textContent).toContain('This offer allows 2.');
  });

  it('whoever works elsewhere on the page keeps the keyboard, also after going on', async () => {
    const third = { ...NEXT, id: '01900000-0000-7000-8000-000000000003', title: { en: 'Third' } };
    const after = { ...endless, nextOffer: third };
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockResolvedValue(after);
      return { planKey: 'small', offerId: NEXT.id };
    });
    await show(readOnly);
    await take();
    const pay = buttonIn(host(), en.billing.page.addPayment);
    await act(async () => pay?.focus());
    stub.client?.setQueryData(['billing-status'], {
      ...after,
      nextOffer: { ...third, fits: false },
    });
    await settle();
    expect(slot('make-room')).not.toBeNull();
    expect(document.activeElement).toBe(pay);
  });

  it('the question says what it said when it opened', async () => {
    await show(running);
    await click(goOn());
    const before = dialog()?.textContent;
    stub.client?.setQueryData(['billing-status'], readOnly);
    await settle();
    expect(dialog()?.textContent).toBe(before);
    await click(buttonIn(dialog(), en.billing.page.cancel));
    await click(goOn());
    expect(dialog()?.textContent).not.toContain(en.billing.next.startsNow);
  });

  it('what was said of a state that has passed is gone with it', async () => {
    stub.takeOffer.mockRejectedValue(invalid('payment_processing'));
    await show(running);
    await take();
    await waited();
    expect(slot('next-offer-said')?.textContent).toBe(en.billing.problems.paymentProcessing);
    stub.client?.setQueryData(['billing-status'], {
      ...running,
      state: 'active',
      subscribed: true,
      nextOffer: undefined,
    });
    await settle();
    expect(slot('next-offer-said')).toBeNull();
  });

  it('a service that is away for a moment is a lost answer: everything is read anew', async () => {
    stub.takeOffer.mockRejectedValue(refusal('SERVICE_UNAVAILABLE'));
    await show(running);
    const asked = stub.config.mock.calls.length;
    await take();
    expect(slot('next-offer-said')?.textContent).toBe(en.billing.next.lostAgain);
    expect(stub.config.mock.calls.length).toBeGreaterThan(asked);
  });

  it('an offer that names another one after it: the keyboard is at the heading all the same', async () => {
    const third = { ...NEXT, id: '01900000-0000-7000-8000-000000000003', title: { en: 'Third' } };
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockImplementation(() => later({ ...endless, nextOffer: third }));
      return { planKey: 'small', offerId: NEXT.id };
    });
    await show(readOnly);
    await take();
    await waited();
    expect(slot('next-offer')?.textContent).toContain('Go on with Third');
    expect(document.activeElement?.id).toBe('billing-title');
  });

  it('the shell is read again while it still says read-only', async () => {
    stub.me = { ...stub.me, stage: 'restricted' };
    await show(endless);
    stub.me = { ...stub.me, stage: 'ok' };
    stub.client?.setQueryData(['billing-status'], { ...endless }, { updatedAt: Date.now() + 1 });
    await settle();
    expect(stub.client?.getQueryData<{ stage: string }>(['me'])?.stage).toBe('ok');
  });

  it('names what is there now and not in the offer: single features, whole areas, and how many more', async () => {
    // `inbox.email` goes with its area; `schedule.calendly` and `changes.feed` are parts of none that is lost.
    const features = [
      ...['core', 'records.csv', 'billing.offers', 'billing.self_service', 'inbox.core'],
      ...['inbox.email', 'workflows.core', 'schedule.core', 'schedule.calendly', 'changes.feed'],
    ];
    stub.me = { ...stub.me, features };
    await show({ ...running, nextOffer: { ...NEXT, features: ['core', 'schedule.core'] } });
    const lines = [...(slot('offer-holds')?.querySelectorAll('li li') ?? [])];
    expect(lines.map((l) => l.textContent)).toEqual([
      en.billing.signup.feature.csv,
      en.billing.next.selfService,
      en.billing.next.area.inbox,
      en.billing.next.area.workflows,
      'And 2 other features',
    ]);
  });

  it('a plan can be bought at any time only where the offer lets one choose it', async () => {
    await show({ ...running, nextOffer: { ...NEXT, features: ['core', 'billing.self_service'] } });
    await click(goOn());
    expect(points().at(-1)).toBe(en.billing.next.planLater);
  });

  it('a kind of record this person does not see is not passed over', async () => {
    await show({ ...running, nextOffer: { ...NEXT, kinds: ['contact', 'task'] } });
    expect(slot('offer-holds')?.textContent).toContain(
      'Kinds of record you can add and change, of those you see: Contacts.',
    );
  });

  it('no answer: what is so now is read, and nobody is told that nothing happened', async () => {
    stub.takeOffer.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await show(running);
    await take();
    expect(slot('next-offer-said')?.textContent).toBe(en.billing.next.lostAgain);
    await take();
    expect(slot('next-offer-said')?.textContent).toBe('You are now on Small and steady.');
  });

  it('an answer after another person signed in changes nothing for them', async () => {
    const answer = deferred();
    stub.takeOffer.mockReturnValue(answer.promise);
    await show(running);
    // As the app's client does it.
    if (!stub.client) throw new Error('no client');
    followOwner(stub.client, {
      owner: stub.me,
      forget: (client) =>
        void client.resetQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'me' }),
    });
    await click(goOn());
    await confirm();
    const other = { ...running, plan: { key: 'other', name: 'Another plan' } };
    stub.status.mockResolvedValue(other);
    stub.me = { ...stub.me, user: { id: 'u-b' } };
    await act(async () => {
      stub.client?.setQueryData(['me'], { ...stub.me });
    });
    await settle();
    const config = stub.config.mock.calls.length;
    await act(async () => answer.answer({ planKey: 'small', offerId: NEXT.id }));
    await settle();
    expect(stub.client?.getQueryData(['billing-status'])).toEqual(other);
    expect(slot('next-offer-said')).toBeNull();
    expect(stub.config.mock.calls.length).toBe(config);
  });
});

describe('more people than it allows', () => {
  const full = { ...readOnly, seats: { used: 3, limit: 5 }, nextOffer: { ...NEXT, fits: false } };
  const roomy = { ...readOnly, seats: { used: 2, limit: 5 } };
  const numbers = 'People here, open invitations included: 3. This offer allows 2.';

  it('both numbers and whom to ask, for who may not manage members', async () => {
    await show(full);
    expect(slot('make-room')?.textContent).toContain(numbers);
    expect(slot('make-room')?.textContent).toContain(en.billing.next.askManager);
    expect(slot('make-room')?.querySelectorAll('button')).toHaveLength(0);
    expect(goOn()).toBeUndefined();
    expect(stub.list).not.toHaveBeenCalled();
  });

  it('a person is removed here, and then it goes on', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    stub.list.mockResolvedValue(people(['Ada', 'Ben', 'Cleo']));
    stub.remove.mockImplementation(async () => {
      stub.status.mockResolvedValue(roomy);
      stub.list.mockResolvedValue(people(['Ada', 'Ben']));
      return { userId: 'u-Cleo' };
    });
    await show(full);
    expect(slot('make-room')?.textContent).toContain(numbers);
    // Never oneself.
    expect(buttonIn(slot('make-room'), 'Remove Ada')).toBeUndefined();
    expect(accessProblems(host())).toEqual([]);
    await click(buttonIn(slot('make-room'), 'Remove Cleo'));
    expect(dialog()?.textContent).toContain('Cleo loses access to this workspace');
    await click(buttonIn(dialog(), en.shell.members.remove));
    expect(stub.remove.mock.calls.map((c) => c[0])).toEqual([{ userId: 'u-Cleo' }]);
    expect(slot('make-room')).toBeNull();
    expect(document.activeElement).toBe(goOn());
    await take();
    expect(slot('next-offer-said')?.textContent).toBe('You are now on Small and steady.');
  });

  it('only an open invitation is too many: it is revoked here', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    stub.list.mockResolvedValue(people(['Ada', 'Ben'], ['new@example.test']));
    stub.revoke.mockImplementation(async () => {
      stub.status.mockResolvedValue(roomy);
      stub.list.mockResolvedValue(people(['Ada', 'Ben']));
      return { id: 'i' };
    });
    await show(full);
    await click(buttonIn(slot('make-room'), 'Revoke the invitation of new@example.test'));
    expect(stub.revoke.mock.calls.map((c) => c[0])).toEqual([
      { invitationId: 'i-new@example.test' },
    ]);
    expect(goOn()).toBeDefined();
  });

  it('a removal that is refused is said, and the people stay', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    stub.list.mockResolvedValue(people(['Ada', 'Ben', 'Cleo']));
    stub.remove.mockRejectedValue(refusal('VALIDATION', { issues: [{ code: 'last_admin' }] }));
    await show(full);
    await click(buttonIn(slot('make-room'), 'Remove Ben'));
    await click(buttonIn(dialog(), en.shell.members.remove));
    expect(slot('make-room')?.textContent).toContain(en.shell.members.errors.lastAdmin);
    expect(buttonIn(slot('make-room'), 'Remove Ben')).toBeDefined();
  });

  it('somebody came in meanwhile: the refusal says both numbers, and the page makes room', async () => {
    stub.takeOffer.mockImplementation(async () => {
      stub.status.mockResolvedValue(full);
      throw refusal('SEAT_LIMIT', { used: 3, limit: 2 });
    });
    await show(running);
    await take();
    // Said once, by the part that keeps the numbers as they are.
    expect(slot('next-offer-said')).toBeNull();
    expect(slot('make-room')?.textContent).toContain(numbers);
    expect(document.activeElement?.textContent).toBe(numbers);
    stub.client?.setQueryData(['billing-status'], roomy);
    await settle();
    expect(text()).not.toContain('This offer allows');
    expect(document.activeElement).toBe(goOn());
  });

  it('the question before a removal is that of the page of the members, and Cancel gives the keyboard back', async () => {
    stub.me = {
      ...stub.me,
      features: [...stub.me.features, 'portal.links'],
      grants: { manageMembers: true },
    };
    stub.list.mockResolvedValue(people(['Ada', 'Ben', 'Cleo']));
    await show(full);
    await click(buttonIn(slot('make-room'), 'Remove Cleo'));
    expect(dialog()?.textContent).toContain('The public links Cleo made end with this.');
    await click(buttonIn(dialog(), en.common.cancel));
    expect(document.activeElement).toBe(buttonIn(slot('make-room'), 'Remove Cleo'));
  });

  it('one is revoked and it is still too many: the keyboard is at the numbers', async () => {
    stub.me = { ...stub.me, grants: { manageMembers: true } };
    stub.list.mockResolvedValue(people(['Ada', 'Ben', 'Cleo'], ['new@example.test']));
    stub.revoke.mockImplementation(async () => {
      stub.status.mockImplementation(() => later(full));
      stub.list.mockImplementation(() => later(people(['Ada', 'Ben', 'Cleo'])));
      return { id: 'i' };
    });
    await show({ ...full, seats: { used: 4, limit: 5 } });
    await click(buttonIn(slot('make-room'), 'Revoke the invitation of new@example.test'));
    await waited();
    expect(
      buttonIn(slot('make-room'), 'Revoke the invitation of new@example.test'),
    ).toBeUndefined();
    expect(document.activeElement?.textContent).toBe(numbers);
  });
});

describe('an offer without an end', () => {
  it('says what the company is on and holds, not that it is paid up or in a trial', async () => {
    stub.me = { ...stub.me, features: ['core'] };
    await show(endless);
    expect(slot('billing-state')?.textContent).toBe('You are on Small and steady. It has no end.');
    const holds = slot('offer-holds')?.textContent ?? '';
    for (const part of [
      'At most 2 users.',
      'At most 50 records.',
      'Contacts',
      'CSV export and import',
    ]) {
      expect(holds).toContain(part);
    }
    expect(text()).not.toMatch(/trial|paid up|no paid subscription/i);
    expect(buttonIn(host(), en.billing.page.addPayment)).toBeDefined();
    expect(accessProblems(host())).toEqual([]);
  });

  it('names nothing as missing that is there: a part of an area is only counted', async () => {
    stub.me = { ...stub.me, features: ['core', 'inbox.core', 'workflows.core'] };
    const featuresOff = ['inbox.whatsapp', 'workflows.approvals', 'sites.core', 'inbox.core'];
    await show({ ...endless, offer: { ...endless.offer, featuresOff } });
    const lines = [...(slot('offer-holds')?.querySelectorAll('li li') ?? [])];
    expect(lines.map((l) => l.textContent)).toEqual([
      en.billing.next.area.sites,
      'And 2 other features',
    ]);
  });

  it('says it to a member too, and with a next offer that one as well', async () => {
    const { portal: _p, subscribed: _s, nextOffer: _n, ...member } = endless;
    await show({ ...member, billingUser: false, payer: null });
    expect(slot('billing-state')?.textContent).toBe('You are on Small and steady. It has no end.');
    await show({ ...endless, nextOffer: { ...NEXT, title: { en: 'More' } } });
    expect(slot('next-offer')?.textContent).toContain('Go on with More');
  });
});
