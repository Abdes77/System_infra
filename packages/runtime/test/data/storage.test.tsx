import { readdirSync, readFileSync } from 'node:fs';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearRuntimeCache } from '../../src/index.ts';
import { actions, fakeApi, type Mounted, mountRuntime, Probe, row, tick } from './helpers.tsx';

let mounted: Mounted | undefined;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(async () => {
  await mounted?.unmount();
  mounted = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('nothing is persisted', () => {
  it('writes nothing to localStorage, sessionStorage or IndexedDB', async () => {
    localStorage.clear();
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const opened = vi.fn();
    const hadIndexedDb = 'indexedDB' in globalThis;
    if (hadIndexedDb) vi.spyOn(globalThis.indexedDB, 'open').mockImplementation(opened);

    const fake = fakeApi([row('a', { title: 'A' })]);
    mounted = await mountRuntime(fake.api, <Probe recordId="a" />);
    await act(async () => {
      await actions().createRecord('task', { title: 'New' });
      await actions().updateRecord('task', 'a', 1, { title: 'Changed' });
      await actions().removeRecord('task', 'a', 1);
    });
    await tick(60_000);
    clearRuntimeCache();

    expect(setItem).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(opened).not.toHaveBeenCalled();
  });

  it('has no persistence plug-in or browser storage in its source', () => {
    const dir = 'packages/runtime/src/data/';
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
    const sources = files.filter((name) => /\.tsx?$/.test(name));
    // The folders of a layer too, where what a member typed is kept.
    expect(sources).toContain('live/memory.ts');
    for (const name of sources) {
      const code = readFileSync(dir + name, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/.*$/gm, '');
      expect(code, name).not.toMatch(/localStorage|sessionStorage|indexedDB|persist/i);
    }
  });
});
