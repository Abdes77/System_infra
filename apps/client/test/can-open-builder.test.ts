// Who may open the builder: one of the five `config.*` grants; `customize` and `manageMembers`
// alone do not count here (`customize` reaches the builder through the five it implies).
import { CONFIG_GRANT_KEYS, GRANT_KEYS } from '@erp/permissions';
import { describe, expect, it } from 'vitest';
import { canOpenBuilder } from '../src/views/can-open-builder.ts';

const only = (key?: string) => Object.fromEntries(GRANT_KEYS.map((k) => [k, k === key]));

describe('canOpenBuilder', () => {
  it('opens for each of the five builder grants', () => {
    for (const key of CONFIG_GRANT_KEYS) expect(canOpenBuilder(only(key)), key).toBe(true);
  });

  it('stays shut without one of them', () => {
    expect(canOpenBuilder(only())).toBe(false);
    expect(canOpenBuilder(only('manageMembers'))).toBe(false);
    expect(canOpenBuilder(only('customize'))).toBe(false);
    expect(canOpenBuilder({})).toBe(false);
  });
});
