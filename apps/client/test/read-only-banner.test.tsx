// The banner of the read-only stage (step T01AS10, docs/design/part-01.md 2.5): every member is
// told the workspace is read-only and who is responsible for the payment; only that person gets
// the link to `/billing`, and not on `/billing` itself. The toast of a refused change sits at the
// bottom end corner. Banner and toast say why: an ended trial, a failed payment, or neither when
// `billing.status` does not tell (TUI08S12b).
import { readFileSync } from 'node:fs';
import { I18nextProvider, initI18n } from '@erp/i18n';
import { loadMessages, toast } from '@erp/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { queryClient as appQueryClient, emitAppEvent } from '../src/api';
import { ReadOnlyBanner } from '../src/views/billing/read-only-banner.tsx';
import { Root as AppRoot, toastPlacement } from '../src/views/root.tsx';
import { accessProblems } from './access-problems';

// Only oRPC's link is faked: what `billing.status` answers is the test's to say.
const link = vi.hoisted(() => ({
  calls: [] as string[],
  status: (): Promise<unknown> => new Promise(() => {}),
}));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[]) {
      link.calls.push(path.join('.'));
      return link.status();
    }
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const en = JSON.parse(readFileSync('packages/i18n/locales/en.json', 'utf8')) as unknown;
const i18n = await initI18n({ fetcher: async () => ({ ok: true, json: async () => en }) });

// At noon, so that the day is the same in every time zone the tests run in.
const SHUT_AT = '2026-03-31T12:00:00.000Z';

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  link.calls.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  appQueryClient.clear();
});

async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
  }
}

/**
 * Renders `node` as the only route of a router, with the English catalog. Without `client` the
 * provider has an empty one of its own: in the shell the page runtime's is around the banner.
 */
async function render(node: () => ReactNode, client = new QueryClient()): Promise<void> {
  const router = createRouter({
    routeTree: createRootRoute({ component: node }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>
          <RouterProvider router={router as never} />
        </QueryClientProvider>
      </I18nextProvider>,
    );
  });
  await settle();
}

function bannerOf(): HTMLElement {
  const banner = host.querySelector<HTMLElement>('[data-slot="read-only-banner"]');
  expect(banner).not.toBeNull();
  return banner as HTMLElement;
}

/** Renders the banner with `billing.status` already in the app's client; asked again, the same. */
async function show(
  status: Record<string, unknown>,
  onBillingPage = false,
  shutAt: string | null = SHUT_AT,
): Promise<HTMLElement> {
  link.status = async () => status;
  appQueryClient.setQueryData(['billing-status'], status);
  await render(() => <ReadOnlyBanner shutAt={shutAt} onBillingPage={onBillingPage} />);
  return bannerOf();
}

/** Renders the banner, which asks for `billing.status` itself and gets what `answer` makes. */
async function showAsking(answer: () => Promise<unknown>): Promise<HTMLElement> {
  link.status = answer;
  await render(() => <ReadOnlyBanner shutAt={SHUT_AT} onBillingPage={false} />);
  expect(link.calls).toEqual(['billing.status']);
  return bannerOf();
}

/** The same, with the answer still to come: `answer` gives it. */
async function showAskingLater() {
  let answer: (status: unknown) => void = () => {};
  const waiting = new Promise<unknown>((resolve) => {
    answer = resolve;
  });
  const banner = await showAsking(() => waiting);
  return { banner, answer };
}

// As the server answers them (`billing_state`, migration 0641).
const PAST_DUE = {
  state: 'restricted',
  pastDueSince: '2026-03-01T00:00:00.000Z',
  trialEndsAt: null,
  readOnlyAt: '2026-03-15T00:00:00.000Z',
};
const TRIAL_ENDED = {
  state: 'restricted',
  pastDueSince: null,
  trialEndsAt: '2026-03-01T00:00:00.000Z',
  readOnlyAt: '2026-03-01T00:00:00.000Z',
};
const NEITHER = {};
/** Cached before the first payment after a trial with a card failed. */
const CARD_TRIAL = {
  state: 'trialing',
  pastDueSince: null,
  trialEndsAt: '2026-03-01T00:00:00.000Z',
  readOnlyAt: null,
};
const MEMBER = { billingUser: false, payer: { name: 'Pat Payer', email: 'pat@example.test' } };
const BILLING_USER = { billingUser: true };
const FAILED_PAYMENT = /payment failed|failed payment/i;

const REASONS = [
  {
    reason: 'an ended trial',
    status: TRIAL_ENDED,
    title: 'Your trial has ended',
    text: 'The trial has ended, so changes cannot be saved. You can still read everything. On Mar 31, 2026 the workspace closes unless payment is added.',
    noDate: 'The trial has ended, so changes cannot be saved. You can still read everything.',
    refused: 'Nothing was saved: the trial has ended and this workspace is read-only.',
  },
  {
    reason: 'a failed payment',
    status: PAST_DUE,
    title: 'This workspace is read-only',
    text: 'The last payment failed, so changes cannot be saved. You can still read everything. On Mar 31, 2026 the workspace closes until the payment is made.',
    noDate: 'The last payment failed, so changes cannot be saved. You can still read everything.',
    refused: 'Nothing was saved: this workspace is read-only until the payment is made.',
  },
  {
    reason: 'an answer without the fields',
    status: NEITHER,
    title: 'This workspace is read-only',
    text: 'Changes cannot be saved. You can still read everything. If nothing changes, the workspace closes on Mar 31, 2026.',
    noDate: 'Changes cannot be saved. You can still read everything.',
    refused: 'Nothing was saved: this workspace is read-only.',
  },
] as const;

const textOf = (banner: HTMLElement) =>
  banner.querySelector('[data-slot="alert-description"] > p')?.textContent;
const titleOf = (banner: HTMLElement) =>
  banner.querySelector('[data-slot="alert-title"]')?.textContent;

describe('the reason of the read-only banner', () => {
  for (const { reason, status, title, text, noDate } of REASONS) {
    for (const [who, user] of [
      ['the billing user', BILLING_USER],
      ['another member', MEMBER],
    ] as const) {
      it(`says ${reason} to ${who}`, async () => {
        const banner = await show({ ...status, ...user });
        expect(titleOf(banner)).toBe(title);
        expect(textOf(banner)).toBe(text);
        expect(FAILED_PAYMENT.test(banner.textContent ?? '')).toBe(status === PAST_DUE);
        const said = banner.querySelector('[data-slot="read-only-payer"]')?.textContent;
        const asked =
          status === TRIAL_ENDED ? 'to add a payment.' : 'to update the payment details.';
        expect(said).toBe(
          user.billingUser
            ? 'You are the person responsible for the payment.'
            : `Ask Pat Payer (pat@example.test) ${asked}`,
        );
        expect(banner.querySelector('a')?.getAttribute('href') ?? null).toBe(
          user.billingUser ? '/billing' : null,
        );
        expect(accessProblems(host)).toEqual([]);
      });
    }

    it(`writes no sentence with an empty date for ${reason}`, async () => {
      const banner = await show({ ...status, ...BILLING_USER }, false, null);
      expect(textOf(banner)).toBe(noDate);
    });
  }

  it('says only that the workspace is read-only while the status loads', async () => {
    const banner = await showAsking(() => new Promise(() => {}));
    expect(banner.textContent).toBe('This workspace is read-only');
    expect(accessProblems(host)).toEqual([]);
  });

  it('uses neutral words when the status failed', async () => {
    const banner = await showAsking(() => Promise.reject(new Error('no')));
    expect(titleOf(banner)).toBe('This workspace is read-only');
    expect(textOf(banner)).toBe(REASONS[2].text);
    expect(FAILED_PAYMENT.test(banner.textContent ?? '')).toBe(false);
    expect(accessProblems(host)).toEqual([]);
  });

  it('keeps the neutral words in place while a failed status is asked for again', async () => {
    const banner = await showAsking(() => Promise.reject(new Error('no')));
    const said = banner.querySelector('[data-slot="alert-description"] > p');
    expect(said?.textContent).toBe(REASONS[2].text);
    link.status = () => new Promise(() => {});
    void appQueryClient.refetchQueries({ queryKey: ['billing-status'] });
    await settle();
    expect(link.calls).toEqual(['billing.status', 'billing.status']);
    expect(banner.querySelector('[data-slot="alert-description"] > p')).toBe(said);
  });

  it('asks again after 30 seconds without an answer, and not after one', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    try {
      const banner = await showAsking(() => Promise.reject(new Error('no')));
      link.status = async () => ({ ...TRIAL_ENDED, ...MEMBER });
      await act(async () => void vi.advanceTimersByTime(30_000));
      await settle();
      expect(link.calls).toHaveLength(2);
      expect(textOf(banner)).toBe(REASONS[0].text);
      await act(async () => void vi.advanceTimersByTime(90_000));
      await settle();
      expect(link.calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not take a cached trial with a card for an ended trial', async () => {
    appQueryClient.setQueryData(['billing-status'], { ...CARD_TRIAL, ...MEMBER });
    const { banner, answer } = await showAskingLater();
    expect(titleOf(banner)).toBe('This workspace is read-only');
    expect(banner.textContent).not.toMatch(/trial/i);
    await act(async () => answer({ ...PAST_DUE, ...MEMBER }));
    await settle();
    expect(textOf(banner)).toBe(REASONS[1].text);
  });

  it('changes the title once, in the same live region, when an ended trial arrives', async () => {
    const { banner, answer } = await showAskingLater();
    expect(banner.textContent).toBe('This workspace is read-only');
    await act(async () => answer({ ...TRIAL_ENDED, ...MEMBER }));
    await settle();
    expect(bannerOf()).toBe(banner);
    expect(titleOf(banner)).toBe(REASONS[0].title);
    expect(textOf(banner)).toBe(REASONS[0].text);
    expect(banner.textContent).not.toContain('This workspace is read-only');
  });

  it('adds the words when the status arrives, without saying the title a second time', async () => {
    const { banner, answer } = await showAskingLater();
    // The same live region, not atomic, with the same title: only what is added is announced.
    const title = banner.querySelector('[data-slot="alert-title"]')?.firstChild;
    expect(banner.getAttribute('aria-atomic')).toBe('false');
    await act(async () => answer({ ...PAST_DUE, ...BILLING_USER }));
    await settle();
    expect(bannerOf()).toBe(banner);
    expect(host.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(banner.querySelector('[data-slot="alert-title"]')?.firstChild).toBe(title);
    expect(textOf(banner)).toBe(REASONS[1].text);
  });
});

describe('the toast of a refused change', () => {
  // The app loads the library of the messages when idle or with the first message. On a busy machine
  // that takes longer than `settle` waits, and the message is not drawn yet when a case looks.
  beforeAll(async () => {
    expect(await loadMessages()).toBe(true);
  });

  afterEach(() => {
    act(() => void toast.dismiss());
  });

  async function refused(
    status?: Record<string, unknown>,
    node: () => ReactNode = () => <AppRoot />,
  ): Promise<string[]> {
    appQueryClient.setQueryData(['branding'], {
      name: 'Acme',
      iconUrl: null,
      colors: {},
      design: 'default',
      mode: null,
    });
    if (status) appQueryClient.setQueryData(['billing-status'], status);
    await render(node, appQueryClient);
    await act(async () => emitAppEvent('read-only-refused'));
    await settle();
    return [...document.querySelectorAll('[data-sonner-toast] [data-title]')].map(
      (el) => el.textContent ?? '',
    );
  }

  for (const { reason, status, refused: words } of REASONS) {
    it(`says ${reason}`, async () => {
      expect(await refused({ ...status, ...MEMBER })).toEqual([words]);
    });
  }

  it('finds the reason the banner read inside the page runtime', async () => {
    link.status = async () => ({ ...TRIAL_ENDED, ...MEMBER });
    const runtimeClient = new QueryClient();
    const words = await refused(undefined, () => (
      <>
        <AppRoot />
        <QueryClientProvider client={runtimeClient}>
          <ReadOnlyBanner shutAt={SHUT_AT} onBillingPage={false} />
        </QueryClientProvider>
      </>
    ));
    expect(words).toEqual([REASONS[0].refused]);
    expect(link.calls).toEqual(['billing.status']);
  });

  it('uses neutral words for a cached trial with a card', async () => {
    expect(await refused({ ...CARD_TRIAL, ...MEMBER })).toEqual([REASONS[2].refused]);
  });

  it('uses neutral words, and asks nothing, when no status was read', async () => {
    expect(await refused()).toEqual([REASONS[2].refused]);
    expect(link.calls).toEqual([]);
  });
});

describe('ReadOnlyBanner', () => {
  it('names the payer to another member and gives them no link to the payment page', async () => {
    const banner = await show({
      stage: 'restricted',
      billingUser: false,
      payer: { name: 'Pat Payer', email: 'pat@example.test' },
    });
    expect(banner.textContent).toContain('This workspace is read-only');
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'Ask Pat Payer (pat@example.test) to update the payment details.',
    );
    expect(banner.querySelector('a')).toBeNull();
  });

  it('tells another member whom to ask when the payer is not known', async () => {
    const banner = await show({ stage: 'restricted', billingUser: false, payer: null });
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'Ask the person who manages billing for this workspace to update the payment details.',
    );
    expect(banner.querySelector('a')).toBeNull();
  });

  it('after an ended trial with no known payer asks to add a payment', async () => {
    const banner = await show({ ...TRIAL_ENDED, billingUser: false, payer: null });
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'Ask the person who manages billing for this workspace to add a payment.',
    );
  });

  it('tells the billing contact it is them and links them to the payment page', async () => {
    const banner = await show({ stage: 'restricted', billingUser: true });
    expect(banner.querySelector('[data-slot="read-only-payer"]')?.textContent).toBe(
      'You are the person responsible for the payment.',
    );
    const link = banner.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/billing');
    expect(link?.textContent).toBe('Go to billing');
    // A finger needs 44 px at phone width; the small button alone has 32.
    expect(link?.classList).toContain('max-md:min-h-11');
  });

  it('gives the billing contact no link while on the payment page', async () => {
    const banner = await show({ stage: 'restricted', billingUser: true }, true);
    expect(banner.querySelector('[data-slot="read-only-payer"]')).not.toBeNull();
    expect(banner.querySelector('a')).toBeNull();
  });
});

describe('toastPlacement', () => {
  it('puts the toast of a refused change at the bottom end corner of the language', () => {
    expect(toastPlacement('en', false)).toEqual({ dir: 'ltr', position: 'bottom-right' });
    expect(toastPlacement('ar-XB', false)).toEqual({ dir: 'rtl', position: 'bottom-left' });
  });

  it('puts it at the top on a phone, below what a notch takes', () => {
    const below = { top: 'calc(env(safe-area-inset-top, 0px) + 1rem)' };
    const top = { position: 'top-center', offset: below, mobileOffset: below };
    expect(toastPlacement('en', true)).toEqual({ dir: 'ltr', ...top });
    expect(toastPlacement('ar-XB', true)).toEqual({ dir: 'rtl', ...top });
  });
});
