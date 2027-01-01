// Where an address the API answered may send the browser (`src/outgoing.ts`): the rule itself, its
// use for the hand-off and by the workspace picker, and that no other file of the client sends the
// browser anywhere. The payment pages are in signup-offer.test.tsx and billing-page.test.tsx.
import { readdirSync, readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { redeemUrl } from '../src/host';
import { allowedAddress, goTo } from '../src/outgoing';
import { TenantPicker } from '../src/views/picker';
import { mount, settle } from './plan-page';

const stub = vi.hoisted(() => ({ handoff: vi.fn() }));
vi.mock('../src/api', async (original) => ({
  ...(await original<typeof import('../src/api')>()),
  api: { tenants: { handoff: stub.handoff } },
  myTenantsQuery: () => ({
    queryKey: ['tenants'],
    queryFn: async () => ({ tenants: [{ id: 't1', name: 'Acme', host: 'acme.ws.localhost' }] }),
  }),
  signOut: vi.fn(),
  errorData: (error: { data?: object }) => error.data ?? {},
  needsSecondFactor: (error: { data?: { reason?: string } }) =>
    error.data?.reason === 'second-factor',
}));
vi.mock('../src/views/show-switch', () => ({ showSwitch: 'production' }));

const REFUSED: [string, unknown][] = [
  ['javascript:', 'javascript:alert(document.domain)'],
  ['javascript: behind a line break', 'java\nscript:alert(1)'],
  ['data:', 'data:text/html,<script>alert(1)</script>'],
  ['blob:', 'blob:https://pay.example/1'],
  ['http: to a foreign host', 'http://pay.example/c'],
  ['http: to a host that only looks local', 'http://localhost.evil.example/c'],
  ['http: to a host that only ends like a local one', 'http://evillocalhost/c'],
  ['a host in the place of the user name', 'http://localhost@evil.example/c'],
  ['http: to a name that only begins like this machine', 'http://127.0.0.1.evil.example/c'],
  ['http: to another address of a network', 'http://192.168.0.1/c'],
  ['a relative address', '/billing'],
  ['an address without a scheme', '//pay.example/c'],
  ['an empty text', ''],
  ['no text', undefined],
];
const ALLOWED = [
  'https://checkout.stripe.example/c/pay/cs_1?a=b%20c#fid%2F1',
  'https://acme.ws.example:8443/x',
  'http://localhost:4242/checkout/cs_1',
  'http://127.0.0.1:4243/google/authorize?state=x',
  'http://app.localhost:3000/signup',
  'http://acme.ws.localhost:3000/api/handoff/redeem?token=t',
];

const here = (address: string) => new URL(address) as unknown as Location;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('allowedAddress and goTo', () => {
  it.each(REFUSED)('%s goes nowhere', (_, address) => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    expect(allowedAddress(address)).toBeNull();
    expect(goTo(address)).toBe(false);
    expect(assign).not.toHaveBeenCalled();
  });

  it.each(ALLOWED)('%s is followed as it is', (address) => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    expect(allowedAddress(address)).toBe(address);
    expect(goTo(address)).toBe(true);
    expect(assign.mock.calls).toEqual([[address]]);
  });
});

describe('the hand-off', () => {
  it.each(REFUSED)('%s redeems nothing', (_, address) => {
    for (const page of ['https://app.example/', 'http://app.localhost:3000/']) {
      expect(redeemUrl(address as string, here(page))).toBeNull();
    }
  });

  it('never carries the token over http to a host that is not local', () => {
    const page = here('http://app.localhost:3000/');
    expect(redeemUrl('https://acme.ws.example/api/handoff/redeem?token=t', page)).toBeNull();
  });
});

describe('the workspace picker', () => {
  it.each([
    [
      'takes the sign-in along to the workspace that asks for a second factor',
      { from: 'b1' },
      '/api/handoff/signin?from=b1',
    ],
    ['goes to its sign-in page when the server names none', {}, '/login'],
  ])('%s', async (_, more, path) => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await mount(<TenantPicker />);
    stub.handoff.mockRejectedValueOnce(
      Object.assign(new Error('SIGNIN_REQUIRED'), {
        code: 'SIGNIN_REQUIRED',
        data: { reason: 'second-factor', ...more },
      }),
    );
    await act(async () => (page.host.querySelector('button') as HTMLButtonElement).click());
    await settle();
    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(String(assign.mock.calls[0]?.[0]));
    expect(url.pathname + url.search).toBe(path);
    page.unmount();
  });

  it('says that an address it may not go to could not be opened, and can be tried again', async () => {
    const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {});
    const page = await mount(<TenantPicker />);
    const open = () => page.host.querySelector('button') as HTMLButtonElement;
    stub.handoff.mockResolvedValueOnce({ url: 'javascript:alert(1)' });
    await act(async () => open().click());
    await settle();
    expect(assign).not.toHaveBeenCalled();
    expect(page.host.querySelector('[role="alert"]')?.textContent).toBe(
      'The workspace could not be opened. Try again.',
    );
    expect(open().disabled).toBe(false);
    stub.handoff.mockResolvedValueOnce({ url: 'https://acme.ws.localhost/api/handoff/redeem' });
    await act(async () => open().click());
    await settle();
    expect(assign).toHaveBeenCalledTimes(1);
    expect(page.host.querySelector('[role="alert"]')).toBeNull();
    page.unmount();
  });
});

it('no other file of the client sends the browser to an address', () => {
  const root = 'apps/client/src/';
  const leaves =
    /\blocation\.(assign|replace)\(|\bwindow\.location\s*=[^=]|\blocation\.href\s*=[^=]|\bwindow\.open\b/;
  const found = (readdirSync(root, { recursive: true }) as string[])
    .filter((file) => /\.tsx?$/.test(file))
    .filter((file) => leaves.test(readFileSync(root + file, 'utf8')));
  expect(found).toEqual(['outgoing.ts']);
});
