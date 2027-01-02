// The names a page asks for by id (T12HS11): each id once, 500 in a call, and nothing without ids.
import { beforeEach, expect, it, vi } from 'vitest';

const objectNames = vi.hoisted(() => vi.fn());
vi.mock('../src/api', () => ({ api: { tenants: { objectNames } } }));
const { readObjectNames } = await import('../src/object-names');

const nameOf = (id: string) => ({ name: { en: `Name ${id}` } });
beforeEach(() => {
  objectNames.mockReset();
  objectNames.mockImplementation(async ({ ids }: { ids: string[] }) => ({
    names: Object.fromEntries(ids.map((id) => [id, nameOf(id)])),
  }));
});

it('asks for each id once and answers the names by id', async () => {
  expect(await readObjectNames('t1', ['a', 'b', 'a'])).toEqual({ a: nameOf('a'), b: nameOf('b') });
  expect(objectNames.mock.calls).toEqual([[{ tenantId: 't1', ids: ['a', 'b'] }]]);
});

it('asks for nothing without an id', async () => {
  expect(await readObjectNames('t1', [])).toEqual({});
  expect(objectNames).not.toHaveBeenCalled();
});

it('asks for 500 at a time', async () => {
  const ids = Array.from({ length: 501 }, (_, n) => `id-${n}`);
  expect(Object.keys(await readObjectNames('t1', ids))).toEqual(ids);
  expect(objectNames.mock.calls.map(([input]) => input.ids.length)).toEqual([500, 1]);
});
