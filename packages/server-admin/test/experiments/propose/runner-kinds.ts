// The kind of runner.test.ts, for the test and for the process it kills (runner-child.ts).
import type { Json } from '@erp/experiments';
import { defineTestKind, type Proposer, type TestKind } from '@erp/server/experiments';
import { z } from 'zod';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';

export interface RunnerKindOver {
  current?: TestKind['current'];
  facts?: (subject: string) => Promise<Json>;
  shape?: Proposer['shape'];
}

export const IN_USE = { ref: 'now', content: { words: 'Sign up' } };

/** Defines a kind of the platform that wants `subjects` asked. */
export function defineRunnerKind(
  key: string,
  subjects: readonly string[],
  { current, facts, shape }: RunnerKindOver = {},
): void {
  defineTestKind({
    ...standIns().platform,
    key,
    current: current ?? (async () => IN_USE),
    propose: {
      about: 'The words on a button.',
      subjects: async () => [...subjects],
      facts: async (_read, subject) => (facts ? facts(subject) : { shown: 1_200 }),
      shape: shape ?? z.strictObject({ words: z.string().min(1) }),
      prepare: async (_read, _content, id) => ({ ref: `made:${id}` }),
    },
  });
}
