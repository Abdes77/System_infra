// The usage page through the real API client (TUI08): only oRPC's link is faked, so the
// procedures the page calls are the ones the client names.
import { afterEach, describe, expect, it, vi } from 'vitest';

const link = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock('@orpc/client/fetch', () => ({
  RPCLink: class {
    async call(path: readonly string[]) {
      const name = path.join('.');
      link.calls.push(name);
      if (name === 'me.get') {
        return { features: ['core'], grants: { manageMembers: true }, locked: false };
      }
      if (name === 'limits.status') {
        return {
          mode: 'observe',
          items: [{ key: 'records.count', used: 3, limit: 10, period: 'now', billedBeyond: false }],
        };
      }
      if (name === 'billing.status') return { seats: { used: 2, limit: 5 } };
      throw new Error(`no answer for ${name}`);
    }
  },
}));

import { queryClient } from '../src/api';
import { UsagePage } from '../src/views/settings/usage';
import { mount } from './plan-page';

let page: Awaited<ReturnType<typeof mount>> | undefined;
afterEach(() => {
  page?.unmount();
  page = undefined;
  queryClient.clear();
});

describe('the usage page on the real client', () => {
  it('asks limits.status and billing.status and shows their figures', async () => {
    page = await mount(<UsagePage />, queryClient);
    const value = (key: string) =>
      page?.host
        .querySelector(`[data-limit="${key}"] [role="meter"]`)
        ?.getAttribute('aria-valuetext');
    expect(value('records.count')).toBe('3 of 10');
    expect(value('seats')).toBe('2 of 5');
    expect(link.calls).toEqual(expect.arrayContaining(['limits.status', 'billing.status']));
  });
});
