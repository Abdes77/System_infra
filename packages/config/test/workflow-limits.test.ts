import { describe, expect, it } from 'vitest';
import {
  CONFIG_LIMIT_KEYS,
  DEFAULT_WORKFLOW_LIMITS,
  FAIR_USE,
  isLimitValue,
  WORKFLOW_LIMIT_KEYS,
} from '../src/index.ts';

describe('the limits of workflows', () => {
  it('names the four keys and their defaults', () => {
    expect(WORKFLOW_LIMIT_KEYS).toEqual({
      runsPerMonth: 'workflows.runsPerMonth',
      callsPerMonth: 'workflows.callsPerMonth',
      emailsPerDay: 'workflows.emailsPerDay',
      active: 'workflows.active',
    });
    expect(DEFAULT_WORKFLOW_LIMITS).toEqual({
      runsPerMonth: 2000,
      callsPerMonth: 5000,
      emailsPerDay: 200,
      active: 50,
    });
  });

  it('has a default that counts for each key, which nobody can change', () => {
    expect(Object.keys(DEFAULT_WORKFLOW_LIMITS)).toEqual(Object.keys(WORKFLOW_LIMIT_KEYS));
    expect(Object.values(DEFAULT_WORKFLOW_LIMITS).every(isLimitValue)).toBe(true);
    expect(Object.isFrozen(DEFAULT_WORKFLOW_LIMITS)).toBe(true);
  });

  it('shares no key with another limit', () => {
    const others = [
      ...Object.values(CONFIG_LIMIT_KEYS),
      ...Object.values(FAIR_USE).map(({ key }) => key),
    ] as string[];
    expect(Object.values(WORKFLOW_LIMIT_KEYS).filter((key) => others.includes(key))).toEqual([]);
  });
});
