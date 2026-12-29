// What the server needs to read tables out of documents (TIMPU2S01, Q40.430): the task
// `intake.extract`, the key `intake.documents`, `@erp/intake`, and no load of `@erp/intake-docs`.
import { readdirSync, readFileSync } from 'node:fs';
import { isFeatureKey } from '@erp/config';
import { loadDictionary } from '@erp/intake';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { taskSettings } from '../../../src/ai/tasks.ts';
import { LIMITS } from '../../../src/intake/documents/types.ts';

afterEach(() => {
  vi.unstubAllEnvs();
});

const source = new URL('../../../src/intake/documents/', import.meta.url);

describe('the wiring of the reading of documents', () => {
  it('wiring: the task intake.extract runs on the default model at high effort with 4000 output tokens', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(taskSettings('intake.extract')).toEqual({
      model: 'default',
      effort: 'high',
      maxOutputTokens: 4000,
    });
  });

  it('wiring: the feature key intake.documents exists', () => {
    expect(isFeatureKey('intake.documents')).toBe(true);
  });

  it('wiring: @erp/intake resolves from the server', () => {
    expect(loadDictionary(['en'])).toBeDefined();
  });

  it('wiring: LIMITS.outputTokens is the output limit of the task', () => {
    vi.stubEnv('AI_TASK_OVERRIDES', '');
    expect(LIMITS.outputTokens).toBe(taskSettings('intake.extract').maxOutputTokens);
  });

  it('wiring: src/intake/documents imports only types of @erp/intake-docs', () => {
    const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((f) =>
      f.endsWith('.ts'),
    );
    expect(files).toContain('types.ts');
    for (const file of files) {
      const text = readFileSync(new URL(file, source), 'utf8');
      // Every mention in quotes must belong to an `import type` or `export type` statement.
      const mentions = text.match(/['"]@erp\/intake-docs[^'"]*['"]/g) ?? [];
      const typed =
        text.match(/^(import|export) type\s[^;]*?from\s+['"]@erp\/intake-docs[^'"]*['"]/gm) ?? [];
      expect(typed.length, file).toBe(mentions.length);
    }
  });
});
