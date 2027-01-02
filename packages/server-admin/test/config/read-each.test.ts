// `readEach`: every tenant is read, a few at a time; who could not be read is said and reported.
import { afterAll, beforeEach, expect, it, vi } from 'vitest';
import { readEach } from '../../src/config/read-each.ts';

const reported = vi.hoisted(() => vi.fn<(error: Error, info: { requestId: string }) => void>());
vi.mock('@erp/server', () => ({ reportError: reported }));
const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
beforeEach(() => {
  reported.mockClear();
  logged.mockClear();
});
afterAll(() => logged.mockRestore());

const tenants = Array.from({ length: 20 }, (_, n) => ({ id: `t${n}` }));
const coded = (code: string) => Object.assign(new Error('secret'), { code });

it('reads all, at most eight at once, and keeps the order', async () => {
  let now = 0;
  let most = 0;
  const all = await readEach('call.a', tenants, async ({ id }) => {
    now += 1;
    most = Math.max(most, now);
    await new Promise((resolve) => setTimeout(resolve, 0));
    now -= 1;
    return id.toUpperCase();
  });
  expect(most).toBe(8);
  expect(all.unread).toEqual([]);
  expect(all.read).toEqual(tenants.map((tenant) => ({ tenant, value: tenant.id.toUpperCase() })));
  expect(reported).not.toHaveBeenCalled();
});

it('goes on after a failure, whether it is thrown or rejected, and reports each code once', async () => {
  const all = await readEach('call.b', tenants, ({ id }) => {
    if (id === 't2') throw coded('B1');
    if (id === 't9' || id === 't19') return Promise.reject(coded('B2'));
    return Promise.resolve(null);
  });
  expect(all.unread.map((t) => t.id)).toEqual(['t2', 't9', 't19']);
  expect(all.read).toHaveLength(17);
  const messages = [
    'call.b: 1 of 20 tenants could not be read (B1), first t2',
    'call.b: 2 of 20 tenants could not be read (B2), first t9',
  ];
  expect(logged.mock.calls).toEqual(messages.map((message) => [message]));
  expect(reported.mock.calls.map(([error]) => error.message)).toEqual(messages);
  expect(reported.mock.calls[0]?.[0].stack).not.toContain('secret');
});

it('has nothing to say of no tenants', async () => {
  expect(await readEach('call.c', [], () => Promise.reject(coded('C')))).toEqual({
    read: [],
    unread: [],
  });
  expect(reported).not.toHaveBeenCalled();
});
