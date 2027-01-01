// The one way to ask which version of a platform thing does an act (design part 43, 7.3): the guard
// (guard-run.ts) over the open tests of the platform, with a draw that notes the unit.
import { platformApi } from '@erp/db';
import type { Json } from '@erp/experiments';
import { withinDeadline } from '../deadline.ts';
import { ANSWER_MS, type Arm, runGuard } from './guard-run.ts';
import { keptReads, type ReadOpts } from './kept.ts';
import { openTests } from './open.ts';
import { checkUnits } from './unit-name.ts';
import { drawUnit } from './units.ts';

const FEATURE = 'experiments.core';

/** Whether each tenant has the feature; by its id, in lower case. */
const participation = keptReads<{ takesPart: boolean }>();

/** Whether this one has it; kept and answered as `openTests` does it. */
export const tenantTakesPart = (tenantId: string, opts: ReadOpts) =>
  participation(
    tenantId.toLowerCase(),
    {
      name: 'experiments.arm:tenant',
      what: `the features of the tenant ${tenantId} were`,
      read: async () => {
        const runtime = await platformApi().tenant_runtime(tenantId);
        return { takesPart: runtime?.features.includes(FEATURE) ?? false };
      },
    },
    opts,
  );

/**
 * The asks of this process that may still note their unit, by kind, subject and unit: from the begin
 * of the ask to the end of its note, which may be later than the answer. A subject has one open test.
 */
const noting = new Map<string, Promise<void>>();

const unitKey = ({ kind, subject }: { kind: string; subject: string }, unit: string): string =>
  JSON.stringify([kind, subject, unit]);

/** Keeps `key` in `noting` until the answered function is called, and as long as others keep it. */
function hold(key: string): () => void {
  let release = () => {};
  const mine = new Promise<void>((resolve) => {
    release = resolve;
  });
  const all: Promise<void> = Promise.all([noting.get(key), mine]).then(() => {
    if (noting.get(key) === all) noting.delete(key);
  });
  noting.set(key, all);
  return release;
}

/**
 * Which version may do this act, and in which version the unit counts. It never says no by an error:
 * whatever cannot be read, or is late, ends at the version in use, and with `fresh` at `none`; only a
 * mistake of the caller is a `TypeError`. `none`: the act may not be done. A unit that is drawn is
 * noted before the answer. It opens changes of its own: never call it inside an open transaction.
 *
 * A visitor who becomes a person: ask for the visitor, await that, then ask for the person with
 * `before` and `userId`, and from then on with the person's unit only. The visitor's row is taken
 * over, so one person keeps one version and counts once. In one process an ask with `before` waits
 * for the notes of that unit.
 *
 * What stays: two processes that note the visitor and the person at the very same moment, or a note
 * that ran past the time limit, leave two rows that both count, the person with a draw of its own, as
 * if the person had come first. That is meant: no limit is passed, no dropped version is given, each
 * unit keeps its one version, and the draw does not depend on it, so no side of the figures gains.
 */
export async function armFor(input: {
  kind: string;
  subject: string;
  /** Null: nobody is known, or gave no consent. They get the version in use and are not counted. */
  unit: string | null;
  act: string;
  /** What the caller knows of the act (seats, discount). */
  facts?: Json;
  /** The tenant the act is for: without the feature it takes no part. */
  tenantId?: string;
  userId?: string;
  /** An older unit of the same person: its row is taken over. It needs `userId`. */
  before?: string;
  /** True for every act with money: test, switch and list are read now. */
  fresh?: boolean;
}): Promise<Arm> {
  const { unit, before, userId, tenantId } = input;
  checkUnits(unit, before, userId);
  const read = { scope: 'platform', platform: platformApi() } as const;
  if (unit === null) {
    return runGuard(input, {
      read,
      tests: openTests,
      takesPart: async () => ({ takesPart: false }),
      draw: async () => null,
    });
  }
  const release = hold(unitKey(input, unit));
  let isDrawing = false;
  try {
    return await runGuard(input, {
      read,
      tests: openTests,
      takesPart: async (opts) =>
        tenantId === undefined ? { takesPart: true } : tenantTakesPart(tenantId, opts),
      draw: async (test, now) => {
        isDrawing = true;
        try {
          if (before !== undefined && before !== unit) {
            const earlier = noting.get(unitKey(input, before));
            if (earlier) await withinDeadline(earlier, ANSWER_MS);
          }
          const noted = await drawUnit({ test, unit, before, userId, now });
          // What is stored holds, not what was drawn just now.
          return noted?.version ?? null;
        } finally {
          release();
        }
      },
    });
  } finally {
    // A note that is still running lets go by itself.
    if (!isDrawing) release();
  }
}
