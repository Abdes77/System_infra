// The loader: which modules a page starts, and that every name the server writes has one.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { start } from '../../src/client/index.ts';
import { MODULES } from '../../src/client/modules.ts';
import { PARTS } from '../../src/parts/index.ts';

const frame = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../src/render/frame.tsx'),
  'utf8',
);

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const page = (...names: string[]) => {
  document.body.innerHTML = names.map((name) => `<div data-module="${name}"></div>`).join('');
  return [...document.body.children] as HTMLElement[];
};

describe('start', () => {
  it('starts each element once, with the module of its name', () => {
    const one = vi.fn();
    const two = vi.fn();
    const modules = new Map([
      ['one', one],
      ['two', two],
    ]);
    const [a, b, c] = page('one', 'two', 'one');
    start(document, modules);
    start(document, modules);
    expect(one.mock.calls).toEqual([[a], [c]]);
    expect(two.mock.calls).toEqual([[b]]);
  });

  it('does nothing for a name it does not know', () => {
    const one = vi.fn();
    const error = vi.spyOn(console, 'error');
    page('constructor', '__proto__', 'toString', 'other', '', 'one');
    expect(() => start(document, new Map([['one', one]]))).not.toThrow();
    expect(one).toHaveBeenCalledTimes(1);
    expect(error).not.toHaveBeenCalled();
  });

  it('goes on after a module that throws', () => {
    const one = vi.fn();
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = () => {
      throw new Error('broken');
    };
    page('broken', 'one');
    start(
      document,
      new Map<string, (element: HTMLElement) => void>([
        ['broken', broken],
        ['one', one],
      ]),
    );
    expect(one).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('has nothing to do on a page without modules', () => {
    document.body.innerHTML = '<main><p>Text</p></main>';
    const one = vi.fn();
    start(document, new Map([['one', one]]));
    expect(one).not.toHaveBeenCalled();
  });
});

describe('MODULES', () => {
  it('has a module for every script of a part and every data-module of the frame', () => {
    const named = [...frame.matchAll(/data-module="([^"]+)"/g)].map((m) => m[1] as string);
    expect(named).toContain('menu');
    expect([...MODULES.keys()]).toEqual(['answers', 'menu', 'visits']);
    for (const part of PARTS) if (part.script !== null) named.push(part.script);
    expect(named.filter((name) => !MODULES.has(name))).toEqual([]);
  });
});
