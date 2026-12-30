// The moments of a turn at which a process can die, by name (docs/design/part-46.md D10, P26; track
// TAS1). `pnpm kpi:assistant --only KAS7` kills, pauses and cancels at each of them and counts what was
// saved. The code says that it is at a point and does nothing else there; no transaction is open. It is an
// `await` all the same: never put one between a check and what rests on it.
//
// Only a test can listen: `setTurnPointForTests` refuses without `APP_ENV=test`, and no file of the
// product names it (`test/assistant/kill-points.test.ts`).

/** In the order of a turn; the numbers of the step's brief. */
export const TURN_POINTS = [
  /** 1: the turn is stored with its first lease; it is not counted yet. */
  'inserted',
  /** 2: a call has the lease and has done nothing. */
  'leased',
  /** 3: a step of the model runs. The provider's side says it: the stand-in of a test. */
  'model',
  /** 4: a tool has read; there is no entry of it, not even in memory. */
  'read',
  /** 5: the proposal and its entry are stored; the model has not been told. */
  'proposed',
  /** 6: the proposal is `running` and nothing is saved. */
  'running',
  /** 7: it is saved, and its row still says `running`. */
  'saved',
  /** 8: it is `confirmed`; neither the model nor the user has been told. */
  'confirmed',
  /** 9: the model has written its last text; the turn is `working`. */
  'answered',
  /** 10: the end is stored; the caller has no answer. */
  'ended',
  /** 11: a "yes" has saved; its turn has no answer. */
  'yes',
  /** 12: the clean-up has dealt with one turn of its batch, or with those that end together. */
  'cleanup',
  /** 13: the turn is cancelled and owes its end. */
  'cancelled',
] as const;
export type TurnPoint = (typeof TURN_POINTS)[number];

type Listener = (point: TurnPoint) => void | Promise<void>;
let listener: Listener | null = null;

/** The work of a turn has come to this point. */
export async function atPoint(point: TurnPoint): Promise<void> {
  if (listener !== null) await listener(point);
}

/** Who is told of every point until the next call of this; null: nobody. Tests only. */
export function setTurnPointForTests(next: Listener | null): void {
  if (process.env.APP_ENV !== 'test') {
    throw new Error('setTurnPointForTests: only with APP_ENV=test');
  }
  listener = next;
}
