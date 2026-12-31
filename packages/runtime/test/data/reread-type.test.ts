// What an own write or a finished import reads again (`rereadType`): the rows and totals of the
// type and the computed values of every type, but nothing once somebody else is signed in.
import { afterEach, expect, it, vi } from 'vitest';
import { endOwnWork, isFresh, ownCache, rereadType } from '../../src/data/cache.ts';
import { computedKey, listKey, totalsKey } from '../../src/data/keys.ts';
import { createRuntimeQueryClient } from '../../src/index.ts';

const TASKS = listKey('t1', { typeId: 'task' });
const SUMS = totalsKey('t1', { typeId: 'task', measures: [{ fn: 'count' }] });
const COMPUTED = computedKey('t1', 'project', ['a']);
const PROJECTS = listKey('t1', { typeId: 'project' });

function filled() {
  const client = createRuntimeQueryClient();
  for (const key of [TASKS, SUMS, COMPUTED, PROJECTS]) client.setQueryData(key, {});
  const again = () =>
    [TASKS, SUMS, COMPUTED, PROJECTS].map((key) => client.getQueryState(key)?.isInvalidated);
  return { client, again };
}

afterEach(() => vi.restoreAllMocks());

it('reads the type and the computed values of every type again, and the totals fresh', () => {
  const { client, again } = filled();
  rereadType(client, ownCache(client), 't1', 'task');
  expect(again()).toEqual([true, true, true, false]);
  expect(isFresh(client, 't1', 'task')).toBe(true);
});

it('reads nothing again for somebody else than the person whose write it was', () => {
  const { client, again } = filled();
  const mine = ownCache(client);
  endOwnWork();
  rereadType(client, mine, 't1', 'task');
  expect(again()).toEqual([false, false, false, false]);
  expect(isFresh(client, 't1', 'task')).toBe(false);
});
