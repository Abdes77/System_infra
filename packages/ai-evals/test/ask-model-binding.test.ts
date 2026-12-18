// @vitest-environment node
// The platform model adapter fits the evaluation package's model port without a wrapper
// (TEVLS01b). A test may cross the package boundary; `src` never does.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { askModel, setMockFixtures } from '../../server/src/adapters/model.ts';
import type { ModelPort } from '../src/ports.ts';

// Type-only use: this line fails the typecheck if `askModel` is not assignable to `turn`.
const port: ModelPort = { label: 'askModel', turn: askModel };

afterEach(() => {
  vi.unstubAllEnvs();
  setMockFixtures([]);
});

describe('askModel as a ModelPort', () => {
  it('returns the fixture object for a turn with an output schema', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    setMockFixtures([{ match: 'rate', steps: [{ object: { score: 3 } }] }]);
    const turn = await port.turn({
      system: 'judge',
      messages: [{ role: 'user', content: 'Please rate this' }],
      tools: {},
      output: z.object({ score: z.number() }),
      maxOutputTokens: 200,
      signal: new AbortController().signal,
    });
    expect(port.label).toBe('askModel');
    expect(turn.object).toEqual({ score: 3 });
    expect(turn.model).toBe('mock');
    expect(turn.usage?.output).toBeGreaterThan(0);
  });
});
