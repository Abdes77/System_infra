// Ended tests with totals in either home, for taught.test.ts and worth.test.ts, and one pass of the
// runner that sees one home alone.
import type { TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { Json, Scope, TestVersion } from '@erp/experiments';
import {
  defineTestKind,
  type Proposer,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { z } from 'zod';
import { removeTestKindForTests } from '../../../../server/src/experiments/kinds.ts';
import { asTenantOwner, plantTest } from '../../../../server/test/experiments/planted-tests.ts';
import { storedPlatformTest } from '../../../../server/test/experiments/platform-tests.ts';
import { standIns } from '../../../../server/test/experiments/stand-in-kinds.ts';
import type { ProposalTickOptions } from '../../../src/experiments/index.ts';
import type { ProposalHome } from '../../../src/experiments/propose/home.ts';
import { platformHome } from '../../../src/experiments/propose/store.ts';
import { deleteFigures } from '../figures-platform-home.ts';
import { DAY, homeOf } from './tenant-support.ts';

/** The tenant of a home, or null for the platform. */
export type Where = TestTenant | null;
export const homeAt = (where: Where): ProposalHome => (where ? homeOf(where) : platformHome());

export type Total = readonly [
  goal: string,
  stage: number,
  version: string,
  n: number,
  sum: number,
  squares: number,
  hits: number,
  source?: string,
];
/** `n` units of a share, of which `hits` did it. */
export const chose = (version: string, n: number, hits: number, stage = 1): Total => [
  'chosen_1d',
  stage,
  version,
  n,
  hits,
  hits,
  hits,
];

const kinds: string[] = [];
const made: string[] = [];

/** Writes the words on a button. */
export const wordsProposer = (subjects: readonly string[] = ['s']): Proposer => ({
  about: 'The words on a button.',
  subjects: async () => [...subjects],
  facts: async () => ({ shown: 1_200 }),
  shape: z.strictObject({ words: z.string().min(1) }),
  prepare: async (_read, _content, id) => ({ ref: `made:${id}` }),
});

/** Defines a kind the AI writes versions of. */
export function newKind(
  scope: Scope,
  over: Partial<TestKind> = {},
  subjects: readonly string[] = ['s'],
): TestKind {
  const key = `tab4_ended.k${newId().replaceAll('-', '')}`;
  kinds.push(key);
  return defineTestKind({
    ...standIns()[scope],
    current: async () => ({ ref: 'now', content: { words: 'Sign up' } }),
    propose: wordsProposer(subjects),
    ...over,
    key,
  });
}
/** For `afterEach`: the kinds go, and the platform's proposals about them, which another pass would take up. */
export async function removeKinds(): Promise<void> {
  const keys = kinds.splice(0);
  for (const key of keys) removeTestKindForTests(key);
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.experiment_proposals where kind = any($1::text[])', [keys]),
  );
}
export const removeEndedTests = () => deleteFigures(made.splice(0));

export const versionsOf = (...contents: Json[]): TestVersion[] =>
  contents.map((content, i) => ({
    key: (['a', 'b', 'c', 'd'] as const)[i] ?? 'd',
    ref: `ref ${i}`,
    content,
    droppedAt: null,
    dropCode: null,
  }));

/** A test that took units for 20 days and ended `days` before `now`. */
export const endedBefore = (now: Date, days: number): Partial<TestRow> => {
  const at = (before: number) => new Date(now.getTime() - before * DAY).toISOString();
  return {
    state: 'ended',
    outcome: 'stopped',
    outcomeCode: 'by_staff',
    startedAt: at(days + 20),
    intakeUntil: at(days),
    endedAt: at(days),
    stages: [{ no: 1, from: at(days + 20), shares: { a: 5000, b: 5000 } }],
  };
};

/** Stores a test of the kind with its totals; answers its id. */
export async function plantEnded(
  where: Where,
  kind: TestKind,
  over: Partial<TestRow>,
  totals: readonly Total[] = [],
): Promise<string> {
  const id = newId();
  const test = { subject: 's', goals: kind.goals('s'), ...over, kind: kind.key, id };
  if (where) {
    await plantTest(where, test);
  } else {
    made.push(id);
    await storedPlatformTest(test);
  }
  const columns = 'test_id, goal, stage, version, n, sum, squares, hits, source';
  for (const total of totals) {
    const values = [id, ...total.slice(0, 7), total[7] ?? 'units'];
    if (where) {
      await asTenantOwner(
        where,
        `insert into tenant.experiment_totals (${columns}, tenant_id)
         values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10::uuid)`,
        [...values, where.tenantId],
      );
    } else {
      await withConn('migrator', 'platform', (c) =>
        c.query(
          `insert into platform.experiment_totals (${columns})
           values ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)`,
          values,
        ),
      );
    }
  }
  return id;
}

/** The options of a pass at `now` for this home alone. */
export const passAt = (where: Where, now: Date, cursorPrefix: string): ProposalTickOptions => ({
  clock: async () => now,
  cursorPrefix,
  tenantIds: where ? [where.tenantId] : [],
});
export const removeCursors = (prefix: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name like $1', [`${prefix}%`]),
  );
