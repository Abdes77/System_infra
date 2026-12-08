import { describe, expect, it } from 'vitest';
import { defineFunction, functionList, lookupFunction } from '../src/functions/index.ts';
import type { FunctionDef } from '../src/index.ts';

const def = (name: string, extra: Partial<FunctionDef> = {}): FunctionDef => ({
  name,
  params: ['x'],
  returns: 'number',
  minArgs: 1,
  maxArgs: 1,
  typeOf: () => 'number',
  run: () => null,
  ...extra,
});

describe('function registry', () => {
  it('lists defined functions sorted, with the doc key', () => {
    defineFunction(def('ZED_FN'));
    defineFunction(def('ALPHA_FN', { volatile: true }));
    const list = functionList().filter((f) => f.name.endsWith('_FN'));
    expect(list.map((f) => f.name)).toEqual(['ALPHA_FN', 'ZED_FN']);
    expect(list[0]).toEqual({
      name: 'ALPHA_FN',
      params: ['x'],
      returns: 'number',
      volatile: true,
      docKey: 'formula:fn.ALPHA_FN',
    });
    expect(list[1]?.volatile).toBe(false);
  });

  it('looks a function up by exact name only', () => {
    defineFunction(def('FIND_ME'));
    expect(lookupFunction('FIND_ME')?.name).toBe('FIND_ME');
    expect(lookupFunction('find_me')).toBeUndefined();
    expect(lookupFunction('constructor')).toBeUndefined();
    expect(lookupFunction('__proto__')).toBeUndefined();
  });

  it('refuses a bad name and a second definition', () => {
    expect(() => defineFunction(def('lower'))).toThrow();
    expect(() => defineFunction(def('1ABC'))).toThrow();
    defineFunction(def('ONCE'));
    expect(() => defineFunction(def('ONCE'))).toThrow();
  });
});
