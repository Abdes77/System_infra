// `/settings/usage` (TUI08, QU08.8): used against the allowance, both modes, seats, the states
// of the page and the keyboard. The API is stubbed; the catalog is the real English one.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { QUOTA_KEYS } from '@erp/api-contract';
import { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Pending } from '../src/screens/settings.usage';
import { loadData, UsagePage } from '../src/views/settings/usage';
import { accessProblems, en, i18n, mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({
  me: { features: ['core'] as string[], grants: {} as Record<string, boolean>, stage: 'ok' },
  status: vi.fn(),
  billing: vi.fn(),
  client: null as null | import('@tanstack/react-query').QueryClient,
}));

vi.mock('../src/api', async () => {
  const { QueryClient, queryOptions } = await import('@tanstack/react-query');
  stub.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    errorCode: (e: unknown) => (e as { code?: string } | null)?.code,
    queryClient: stub.client,
    meQuery: () => queryOptions({ queryKey: ['me'], queryFn: async () => stub.me }),
    // Read when the device module loads (`src/page-data.ts` imports it).
    configQuery: () => queryOptions({ queryKey: ['config'], queryFn: async () => null }),
    brandingQuery: () => queryOptions({ queryKey: ['branding'], queryFn: async () => null }),
    onAppEvent: () => () => {},
    api: { limits: { status: stub.status }, billing: { status: stub.billing } },
  };
});

type Item = { key: string; used: number | null; limit: number | null; period: string };
const item = (key: string, used: number | null, limit: number | null, period = 'now'): Item => ({
  key,
  used,
  limit,
  period,
});
const ITEMS: Item[] = [
  item('rate.tenant', 12, 6000, 'minute'),
  item('rate.user', 3, 600, 'minute'),
  item('db.concurrent', 1, 4),
  item('records.count', 850, 1000),
  item('storage.bytes', 2_500_000_000, 2_000_000_000),
  item('ai.tokens_month', 40, 1000, 'month'),
  item('datasources.calls_month', 20000, 20000, 'month'),
];
const statusOf = (items = ITEMS, mode = 'observe') => ({ mode, items });
const billingOf = (used = 3, limit: number | null = 5) => ({ seats: { used, limit } });

let page: Awaited<ReturnType<typeof mount>> | undefined;

beforeEach(() => {
  stub.me = { features: ['core'], grants: { manageMembers: true }, stage: 'ok' };
  stub.status.mockReset().mockResolvedValue(statusOf());
  stub.billing.mockReset().mockResolvedValue(billingOf());
  stub.client?.clear();
});
afterEach(() => {
  page?.unmount();
  page = undefined;
});

async function open() {
  page = await mount(<UsagePage />, stub.client ?? undefined);
  return page;
}

const card = (key: string) => page?.host.querySelector(`[data-limit="${key}"]`) as HTMLElement;
const meter = (key: string) => card(key)?.querySelector('[role="meter"]');
const tone = (key: string) => card(key)?.querySelector('[data-tone]')?.getAttribute('data-tone');
const retryButton = () =>
  [...(page?.host.querySelectorAll('button') ?? [])].find((b) => b.textContent === 'Try again');
const click = async (el: HTMLElement | undefined) => {
  await act(async () => el?.click());
  await settle();
};

describe('the usage page', () => {
  it('shows what is used of each allowance, with the tone said in words', async () => {
    await open();
    expect(meter('records.count')?.getAttribute('aria-valuetext')).toBe(
      '850 of 1,000, nearly full',
    );
    expect(tone('records.count')).toBe('near');
    expect(meter('ai.tokens_month')?.getAttribute('aria-valuetext')).toBe('40 of 1,000');
    expect(tone('ai.tokens_month')).toBe('normal');
    expect(card('records.count').textContent).toContain('Records');
  });

  it('says when an allowance is reached and when use is over it, bytes in units', async () => {
    await open();
    expect(card('datasources.calls_month').textContent).toContain('limit reached');
    expect(tone('datasources.calls_month')).toBe('over');
    expect(card('storage.bytes').textContent).toContain('2.5 GB of 2 GB, over the limit');
    expect(tone('storage.bytes')).toBe('over');
    expect(accessProblems(page?.host as HTMLElement)).toEqual([]);
  });

  it('is nearly full from 80 % of the allowance on', async () => {
    stub.status.mockResolvedValue(
      statusOf([item('records.count', 799, 1000), item('ai.tokens_month', 800, 1000, 'month')]),
    );
    await open();
    expect(tone('records.count')).toBe('normal');
    expect(card('records.count').textContent).toContain('799 of 1,000');
    expect(card('records.count').textContent).not.toContain('nearly full');
    expect(tone('ai.tokens_month')).toBe('near');
    expect(card('ai.tokens_month').textContent).toContain('800 of 1,000, nearly full');
    expect(card('records.count').textContent).toContain('Right now');
    expect(card('ai.tokens_month').textContent).toContain('This month');
  });

  it('writes two different amounts of storage never as the same one', async () => {
    const said = async (used: number, limit: number) => {
      page?.unmount();
      stub.client?.clear();
      stub.status.mockResolvedValue(statusOf([item('storage.bytes', used, limit)]));
      await open();
      return meter('storage.bytes')?.getAttribute('aria-valuetext');
    };
    // 1,073,741,824 is what a trial allows when staff change nothing.
    expect(await said(1_060_000_000, 1_073_741_824)).toBe('1.06 GB of 1.07 GB, nearly full');
    expect(await said(2_040_000_000, 2_000_000_000)).toBe('2.04 GB of 2 GB, over the limit');
    expect(await said(1_999_999_999, 2_000_000_000)).toBe('1.999999999 GB of 2 GB, nearly full');
    expect(await said(1_073_741_824, 1_073_741_824)).toBe('1.1 GB of 1.1 GB, limit reached');
    expect(await said(500, 1000)).toBe('500 bytes of 1 kB');
  });

  it('names who used the questions of the day, and says that more are refused in either mode', async () => {
    const people = [
      { name: '<b>Ana</b>', used: 1_200 },
      { name: null, used: 3 },
    ];
    const quotes = { ...item('finance.taxQuotesPerDay', 1_203, 2_000, 'day'), people };
    stub.status.mockResolvedValue(statusOf([quotes]));
    await open();
    const shown = card('finance.taxQuotesPerDay');
    expect(shown.textContent).toContain('Questions to the tax service');
    expect(shown.textContent).toContain('Today. What goes beyond is refused until tomorrow.');
    expect(shown.querySelector('ul')?.getAttribute('aria-label')).toBe('Used today by');
    expect([...shown.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      '<b>Ana</b>1,200',
      'Someone who has left3',
    ]);
    expect(shown.querySelector('b')).toBeNull();
    expect(accessProblems(page?.host as HTMLElement)).toEqual([]);
  });

  it('a limit of 0 is a limit, not "no limit"', async () => {
    stub.status.mockResolvedValue(statusOf([]));
    stub.billing.mockResolvedValue(billingOf(2, 0));
    await open();
    expect(meter('seats')?.getAttribute('aria-valuetext')).toBe('2 of 0, over the limit');
    expect(tone('seats')).toBe('over');
    page?.unmount();
    stub.client?.clear();
    stub.billing.mockResolvedValue(billingOf(0, 0));
    await open();
    // Nothing is used up where nothing is used: neither the words nor the colour of a full one.
    expect(meter('seats')?.getAttribute('aria-valuetext')).toBe('0 of 0');
    expect(tone('seats')).toBe('normal');
    expect(card('seats').textContent).toContain('nobody else can be invited');
  });

  it("writes the amounts in the user's language", async () => {
    await act(async () => void (await i18n.changeLanguage('de')));
    try {
      await open();
      expect(card('records.count').textContent).toContain('850 of 1.000');
      expect(card('storage.bytes').textContent).toMatch(/2,5\sGB of 2\sGB/);
      expect(card('rate.tenant').textContent).toContain('6.000');
    } finally {
      await act(async () => void (await i18n.changeLanguage('en')));
    }
  });

  it('says "no limit" without an allowance and never shows an unmeasured amount as 0', async () => {
    stub.status.mockResolvedValue(
      statusOf([
        item('records.count', 7, null),
        item('storage.bytes', null, null),
        item('ai.tokens_month', null, 500, 'month'),
      ]),
    );
    stub.billing.mockResolvedValue(billingOf(2, null));
    await open();
    expect(card('records.count').textContent).toContain('7 used, no limit');
    expect(card('seats').textContent).toContain('2 used, no limit');
    expect(card('storage.bytes').textContent).toContain('Not measured yet');
    expect(card('storage.bytes').textContent).not.toContain('0');
    expect(card('ai.tokens_month').textContent).toContain('Not measured yet, 500 allowed');
    expect(page?.host.querySelector('[role="meter"]')).toBeNull();
    expect(accessProblems(page?.host as HTMLElement)).toEqual([]);
  });

  it('observe: says the limits only count', async () => {
    await open();
    expect(page?.text()).toContain('These limits are counted and do not stop you yet.');
    expect(page?.text()).not.toContain('is refused until');
  });

  it('enforce: says until when what goes beyond is refused, per period', async () => {
    stub.status.mockResolvedValue(statusOf(ITEMS, 'enforce'));
    await open();
    expect(page?.text()).not.toContain('do not stop you yet');
    expect(card('records.count').textContent).toContain('until you are below the limit again');
    expect(card('ai.tokens_month').textContent).toContain('until next month');
    expect(card('rate.user').textContent).toContain('until the next minute');
    // Work at the same time is not counted per minute.
    expect(card('db.concurrent').textContent).toContain('until you are below the limit again');
    expect(card('db.concurrent').textContent).not.toContain('next minute');
  });

  it('takes the order and the signs between two sentences from the catalog', async () => {
    // A copy: the store changes the object it was given.
    const own = { ...en.limits.usage };
    i18n.addResource('en', 'limits', 'usage.noteEnforced', '{{rule}} / {{period}}');
    i18n.addResource('en', 'limits', 'usage.seatsHelpLimited', 'One text for seats');
    try {
      stub.status.mockResolvedValue(statusOf(ITEMS, 'enforce'));
      await open();
      expect(card('ai.tokens_month').textContent).toContain(
        `${own.enforce.month} / ${own.periodMonth}`,
      );
      expect(card('seats').textContent).toContain('One text for seats');
    } finally {
      i18n.addResource('en', 'limits', 'usage.noteEnforced', own.noteEnforced);
      i18n.addResource('en', 'limits', 'usage.seatsHelpLimited', own.seatsHelpLimited);
    }
  });

  it('use that is billed beyond its allowance is said to be billed, not refused, in both modes', async () => {
    const ai = { ...item('ai.tokens_month', 120, 100, 'month'), billedBeyond: true };
    expect(i18n.exists('limits:usage.billedBeyond')).toBe(true);
    for (const mode of ['enforce', 'observe'] as const) {
      stub.status.mockResolvedValue(statusOf([ai], mode));
      await open();
      const note = card('ai.tokens_month').textContent;
      expect(note, mode).toContain(i18n.t('limits:usage.billedBeyond'));
      expect(note, mode).not.toContain('is refused');
      page?.unmount();
    }
  });

  it('enforce: an amount without a limit is not said to be refused', async () => {
    stub.status.mockResolvedValue(
      statusOf(
        [item('records.count', 7, null), item('rate.user', null, null, 'minute')],
        'enforce',
      ),
    );
    await open();
    expect(page?.text()).not.toContain('is refused until');
    expect(card('rate.user').textContent).toContain('Not measured yetno limit');
  });

  it('shows the seats used of the limit', async () => {
    await open();
    expect(meter('seats')?.getAttribute('aria-valuetext')).toBe('3 of 5');
  });

  it('observe: says that seats with a limit are refused all the same', async () => {
    await open();
    expect(card('seats').textContent).toContain('nobody else can be invited');
    page?.unmount();
    stub.client?.clear();
    stub.billing.mockResolvedValue(billingOf(3, null));
    await open();
    expect(card('seats').textContent).toContain('3 used, no limit');
    expect(card('seats').textContent).not.toContain('nobody else can be invited');
  });

  it("reads who the user is from the app's client, not from the page runtime's", async () => {
    // A runtime client that has not read `me` yet, as on a page opened by its address.
    const runtime = new QueryClient({ defaultOptions: { queries: { enabled: false } } });
    page = await mount(<UsagePage />, runtime);
    expect(card('records.count')).not.toBeNull();
    page.unmount();
    stub.client?.clear();
    stub.me = { features: ['core'], grants: {}, stage: 'ok' };
    page = await mount(<UsagePage />, runtime);
    expect(page.text()).toContain('Page not found');
  });

  it('lists the speed limits in a table of their own', async () => {
    await open();
    const rows = [...(page?.host.querySelectorAll('tbody tr') ?? [])];
    expect(rows.map((r) => r.getAttribute('data-limit'))).toEqual([
      'rate.tenant',
      'rate.user',
      'db.concurrent',
    ]);
    expect(rows[0]?.textContent).toContain('6,000');
    page?.unmount();
    stub.client?.clear();
    stub.status.mockResolvedValue(statusOf([item('records.count', 1, 2)]));
    await open();
    expect(page?.host.querySelector('table')).toBeNull();
  });

  it('names an unknown key "Other limit"', async () => {
    stub.status.mockResolvedValue(statusOf([item('new.thing', 1, 2), item('rate', 1, 2)]));
    await open();
    expect(card('new.thing').textContent).toContain('Other limit');
    expect(card('rate').textContent).toContain('Other limit');
  });

  it('shows no amount of money, whatever the answer holds', async () => {
    stub.status.mockResolvedValue({
      ...statusOf([{ ...item('records.count', 1200, 1000), price: 4200, currency: 'eur' } as Item]),
      billedBeyond: { amount: 9900, currency: 'eur' },
    });
    stub.billing.mockResolvedValue({ ...billingOf(), amount: 7700, currency: 'eur' });
    await open();
    expect(page?.text()).not.toMatch(/€|\$|eur|usd|42|99|77/i);
  });

  it('loading: says so while the figures are on their way', async () => {
    stub.status.mockReturnValue(new Promise(() => {}));
    await open();
    expect(page?.host.querySelector('[role="status"]')?.textContent).toBe('Loading usage…');
  });

  it('empty: says no other allowance is counted, and still shows the seats', async () => {
    stub.status.mockResolvedValue(statusOf([]));
    await open();
    expect(page?.text()).toContain('No other allowance is counted');
    expect(card('seats')).not.toBeNull();
    expect(accessProblems(page?.host as HTMLElement)).toEqual([]);
  });

  it('loading: the title stands while the route waits for the figures', async () => {
    page = await mount(<Pending />, stub.client ?? undefined);
    expect(page.host.querySelector('h1')?.textContent).toBe('Usage');
    expect(page.host.querySelector('[role="status"]')?.textContent).toBe('Loading usage…');
  });

  it('error: offers "Try again", which reads again', async () => {
    stub.status.mockRejectedValueOnce(new Error('no'));
    await open();
    expect(page?.host.querySelector('[role="alert"]')?.textContent).toContain(
      'The usage could not be loaded.',
    );
    await click(retryButton());
    expect(card('records.count')).not.toBeNull();
    expect(stub.status).toHaveBeenCalledTimes(2);
  });

  it('error: the seats that cannot be read are read again too', async () => {
    stub.billing.mockRejectedValueOnce(new Error('no'));
    await open();
    await click(retryButton());
    expect(card('seats')).not.toBeNull();
    expect(stub.billing).toHaveBeenCalledTimes(2);
    expect(stub.status).toHaveBeenCalledTimes(1);
  });

  it('no permission: not found, and no call, from the page and from its loader', async () => {
    stub.me = { features: ['core'], grants: {}, stage: 'ok' };
    await open();
    await loadData(stub.me as never, stub.client as never);
    expect(page?.text()).toContain('Page not found');
    expect(stub.status).not.toHaveBeenCalled();
    expect(stub.billing).not.toHaveBeenCalled();
  });

  it('read-only workspace: the figures show as ever', async () => {
    stub.me = { features: ['core'], grants: { manageMembers: true }, stage: 'restricted' };
    await open();
    expect(card('records.count')).not.toBeNull();
  });

  it('keyboard: the links and "Try again" take the focus, which comes back after it', async () => {
    let refuse: (error: Error) => void = () => {};
    const slow = new Promise((_, reject) => {
      refuse = reject;
    });
    stub.status.mockRejectedValueOnce(new Error('no')).mockReturnValueOnce(slow);
    await open();
    const link = page?.host.querySelector<HTMLAnchorElement>('nav a[href="/billing"]');
    link?.focus();
    expect(document.activeElement).toBe(link);
    retryButton()?.focus();
    expect(document.activeElement).toBe(retryButton());
    // The button leaves while the figures load; they fail again: the focus is back on the button.
    await click(retryButton());
    expect(retryButton()).toBeUndefined();
    await act(async () => refuse(new Error('no')));
    await settle();
    expect(retryButton()).toBeDefined();
    expect(document.activeElement).toBe(retryButton());
    // It works: the focus is on the heading of the page.
    await click(retryButton());
    expect(card('records.count')).not.toBeNull();
    expect(document.activeElement).toBe(page?.host.querySelector('h1'));
  });

  it('keyboard: a focus moved while the figures load again stays where it is', async () => {
    let give: (status: unknown) => void = () => {};
    const slow = new Promise((resolve) => {
      give = resolve;
    });
    stub.status.mockRejectedValueOnce(new Error('no')).mockReturnValueOnce(slow);
    await open();
    retryButton()?.focus();
    await click(retryButton());
    const link = page?.host.querySelector<HTMLAnchorElement>('nav a[href="/billing"]');
    link?.focus();
    await act(async () => give(statusOf()));
    await settle();
    expect(card('records.count')).not.toBeNull();
    expect(document.activeElement).toBe(link);
  });
});

describe('the names of the limits', () => {
  const handler = readFileSync(
    join(process.cwd(), 'packages/server/src/procedures/limits.ts'),
    'utf8',
  );
  // From the handler on: above it stands the page's menu entry, whose key names no limit.
  const from = handler.indexOf('export const limits');
  const sent = [...handler.slice(from).matchAll(/key: '([^']+)'/g)].map((m) => m[1] as string);

  it('has a name in en.json for every quota key and every key the handler names', () => {
    expect(from).toBeGreaterThan(0);
    expect(sent).toEqual(expect.arrayContaining(['rate.tenant', 'rate.user', 'db.concurrent']));
    for (const key of [...QUOTA_KEYS, ...sent]) {
      const name = key.split('.').reduce((node, part) => node?.[part], en.limits.names);
      expect(typeof name, key).toBe('string');
    }
  });

  it('has a name in en.json for every quota the server defines, wherever it does', () => {
    // `limits.status` lists every defined quota, also one without a procedure (webhooks, API keys).
    const root = join(process.cwd(), 'packages/server/src');
    const source = readdirSync(root, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.ts'))
      .map((file) => readFileSync(join(root, file), 'utf8'))
      .join('\n');
    const defined = [...source.matchAll(/= defineQuota\(\{\s*key: '([^']+)'/g)].map(
      (m) => m[1] as string,
    );
    expect(defined).toEqual(expect.arrayContaining(['records.count', 'webhooks.deliveries_month']));
    for (const key of defined) {
      const name = key.split('.').reduce((node, part) => node?.[part], en.limits.names);
      expect(typeof name, key).toBe('string');
    }
  });
});
