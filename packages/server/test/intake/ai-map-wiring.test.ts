// What the server needs for AI intake mapping (TIMPAS01A, Q40.60): it may import `@erp/intake`, the
// feature key `intake.ai` exists and the task `intake.map` has its settings.

import { isFeatureKey } from '@erp/config';
import { loadDictionary } from '@erp/intake';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { taskSettings } from '../../src/ai/tasks.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the wiring of AI intake mapping', () => {
  it('resolves @erp/intake from the server', () => {
    expect(loadDictionary(['en'])).toBeDefined();
  });

  it('knows the feature key intake.ai', () => {
    expect(isFeatureKey('intake.ai')).toBe(true);
  });

  it('gives the settings of the task intake.map', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(taskSettings('intake.map')).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 8192,
    });
  });
});
