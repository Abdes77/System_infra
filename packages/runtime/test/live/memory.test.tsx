// What is kept in memory beside the query cache: by client, tenant, user and name; gone with the
// client and with `clearRuntimeCache()`, not with new rights.
import type { QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { clearClient, leaveTo } from '../../src/data/cache.ts';
import { ME_KEY } from '../../src/data/keys.ts';
import { isKept, type Memory, memoryOf, onMemory, useMemory } from '../../src/data/live/memory.ts';
import { clearRuntimeCache, createRuntimeQueryClient } from '../../src/index.ts';
import '../data/helpers.tsx';

let cleanup: (() => Promise<void>) | undefined;
afterEach(async () => {
  await cleanup?.();
  cleanup = undefined;
});

async function mount(memory: Memory, name: string) {
  let renders = 0;
  let seen: unknown;
  function Probe() {
    seen = useMemory(memory, name);
    renders += 1;
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  const unmount = async () => {
    await act(async () => root.unmount());
    cleanup = undefined;
  };
  cleanup = unmount;
  return { seen: () => seen, renders: () => renders, unmount };
}

const fresh = (client: QueryClient = createRuntimeQueryClient()) => ({
  client,
  memory: memoryOf(client, 't1', 'u1'),
});

describe('the memory of a client', () => {
  it('keeps a value over an unmount, and a new client starts with nothing', async () => {
    const { client, memory } = fresh();
    const first = await mount(memory, 'draft');
    expect(first.seen()).toBeUndefined();
    await act(async () => memory.set('draft', { text: 'Hello' }));
    expect(first.seen()).toEqual({ text: 'Hello' });
    await first.unmount();

    // A new object for the same client, as a new answer of `me` makes one.
    const again = await mount(memoryOf(client, 't1', 'u1'), 'draft');
    expect(again.seen()).toEqual({ text: 'Hello' });
    await again.unmount();

    const other = await mount(fresh().memory, 'draft');
    expect(other.seen()).toBeUndefined();
  });

  it('keeps tenants, users and names apart', () => {
    const { client, memory } = fresh();
    memory.set('draft', 1);
    expect(memoryOf(client, 't2', 'u1').get('draft')).toBeUndefined();
    expect(memoryOf(client, 't1', 'u2').get('draft')).toBeUndefined();
    expect(memory.get('other')).toBeUndefined();
    expect(memory.get('draft')).toBe(1);
  });

  it('forgets one value with undefined', () => {
    const { memory } = fresh();
    memory.set('a', 1);
    memory.set('b', 2);
    memory.set('a', undefined);
    expect([memory.get('a'), memory.get('b')]).toEqual([undefined, 2]);
  });

  it('draws a component again only for its own value', async () => {
    const { memory } = fresh();
    const m = await mount(memory, 'a');
    const before = m.renders();
    await act(async () => memory.set('b', 'typed'));
    await act(async () => fresh().memory.set('a', 'of another client'));
    expect(m.renders()).toBe(before);
    await act(async () => memory.set('a', 1));
    expect(m.renders()).toBe(before + 1);
  });

  it('is emptied on sign-out, and says so to what is on screen', async () => {
    const { memory } = fresh();
    const other = fresh().memory;
    memory.set('draft', 'Hello');
    other.set('draft', 'Hello');
    const m = await mount(memory, 'draft');
    await act(async () => clearRuntimeCache());
    expect(m.seen()).toBeUndefined();
    expect(other.get('draft')).toBeUndefined();
    await act(async () => memory.set('draft', 'New'));
    expect(m.seen()).toBe('New');
  });

  it('survives new rights, which empty the query cache', () => {
    const { client, memory } = fresh();
    memory.set('draft', 'Hello');
    client.setQueryData(['inbox', 't1'], 1);
    clearClient(client, true);
    expect(client.getQueryData(['inbox', 't1'])).toBeUndefined();
    expect(memory.get('draft')).toBe('Hello');
  });

  it('says whether something is kept, of any tenant and user, and when that changes', () => {
    const { client, memory } = fresh();
    const seen: string[] = [];
    const typed = (name: string, value: unknown): boolean => {
      seen.push(name);
      return value === 'Hello';
    };
    expect(isKept(client, typed)).toBe(false);
    let changes = 0;
    const stop = onMemory(() => {
      changes += 1;
    });
    memoryOf(client, 't2', 'u2').set('draft.1', 'Hello');
    expect(isKept(client, typed)).toBe(true);
    expect(seen).toEqual(['draft.1']);
    expect(isKept(fresh().client, typed)).toBe(false);
    stop();
    memory.set('draft.1', 'Hello');
    expect(changes).toBe(1);
  });

  it('writes nothing to the browser’s storage', () => {
    localStorage.clear();
    sessionStorage.clear();
    fresh().memory.set('draft', 'Hello');
    expect([localStorage.length, sessionStorage.length]).toEqual([0, 0]);
  });
});

describe('another user in the same client', () => {
  const me = (id: string) => ({ tenant: { id: 't1' }, user: { id } });

  it.each([
    ['by an answer of `me`', (client: QueryClient) => void client.setQueryData(ME_KEY, me('u2'))],
    ['by another client of the page', (client: QueryClient) => leaveTo(client, me('u2'))],
  ])('leaves with nothing of the one before, %s', async (_, signIn) => {
    const { client } = fresh();
    client.setQueryData(ME_KEY, me('u1'));
    const first = memoryOf(client, 't1', 'u1');
    const elsewhere = fresh().memory;
    elsewhere.set('draft', 'kept');
    first.set('draft', 'Of the first');
    const probe = await mount(first, 'draft');
    expect(probe.seen()).toBe('Of the first');
    await act(async () => signIn(client));
    expect(probe.seen()).toBeUndefined();
    expect(isKept(client, () => true)).toBe(false);
    // An answer to what the first began comes late.
    first.set('draft', 'Late');
    expect(isKept(client, () => true)).toBe(false);
    const second = memoryOf(client, 't1', 'u2');
    second.set('draft', 'Of the second');
    expect(second.get('draft')).toBe('Of the second');
    expect(elsewhere.get('draft')).toBe('kept');
  });
});
