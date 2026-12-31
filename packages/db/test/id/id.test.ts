import { readFileSync } from 'node:fs';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { newId as sharedNewId } from '../../src/id.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(() => {
  vi.resetModules();
});

// The generator under test is an instance of its own (a module's query makes a second one). It
// never goes back in time, so after the cases below it would give ids of the year 2103 to every
// later file of this worker, which share the module `../../src/id.ts` (`isolate: false`).
// @ts-expect-error TypeScript knows no path with a query
const { newId }: typeof import('../../src/id.ts') = await import('../../src/id.ts?own');

const at = (id: string) => Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);
/** Where the shared generator stood before this file; an earlier file may have moved it ahead. */
const sharedBefore = at(sharedNewId());

const uuid7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

afterEach(() => {
  vi.useRealTimers();
});

// The generator never goes back in time, so the tests that set the clock use later and later
// years, after the real date.
describe('newId', () => {
  it('sets the version 7 and the variant bits', () => {
    for (let i = 0; i < 2000; i++) {
      const id = newId();
      expect(id).toMatch(uuid7);
      expect(id[14]).toBe('7');
      expect(Number.parseInt(id[19] ?? '', 16) & 0b1100).toBe(0b1000);
    }
  });

  it('carries the creation time in its first 48 bits', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2100-03-04T05:06:07.089Z'));
    const id = newId();
    const ms = Number.parseInt(id.replaceAll('-', '').slice(0, 12), 16);
    expect(ms).toBe(Date.parse('2100-03-04T05:06:07.089Z'));
  });

  it('makes 10,000 unique ids that sort in creation order across milliseconds', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2101-01-01T00:00:00.000Z'));
    const ids: string[] = [];
    for (let i = 0; i < 10_000; i++) {
      ids.push(newId());
      // Several ids per millisecond, then the clock moves on.
      if (i % 7 === 6) vi.advanceTimersByTime(1);
    }
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  it('stays in order when more ids than the counter holds are made in one millisecond', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2102-01-01T00:00:00.000Z'));
    const ids = Array.from({ length: 10_000 }, () => newId());
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(ids);
  });

  it('stays in order when the clock steps back', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2103-01-01T00:00:10.000Z'));
    const a = newId();
    vi.setSystemTime(new Date('2103-01-01T00:00:05.000Z'));
    const b = newId();
    expect(a < b).toBe(true);
  });

  // After the cases that set the clock: what the files after this one in the worker get.
  it('leaves the generator the other files share where it was', () => {
    expect(newId).not.toBe(sharedNewId);
    expect(at(newId())).toBeGreaterThanOrEqual(Date.parse('2103-01-01T00:00:10.000Z'));
    expect(at(sharedNewId()) - sharedBefore).toBeLessThan(600_000);
  });

  it('imports nothing from Node', () => {
    const source = readFileSync(new URL('../../src/id.ts', import.meta.url), 'utf8');
    expect(source).not.toMatch(/\bimport\b/);
    expect(source).not.toMatch(/\brequire\s*\(/);
    expect(source).not.toMatch(/\bnode:/);
    expect(source).not.toMatch(/\b(process|Buffer|__dirname|__filename)\b/);
  });
});
