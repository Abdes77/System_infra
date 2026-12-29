// Beginning and ending the rest between the two factors of a sign-in (`rest.ts`). Who does it is the
// app (`session-signal.ts` of the client); the binding of offline use hears of it.
import { RuntimeDataError } from '../errors.ts';
import { rest } from './rest.ts';

/** Reads that wait for the end; told whether somebody is still signed in. */
let waiting: ((stays: boolean) => void)[] = [];
const listeners = new Set<(rests: boolean) => void>();

/** Hears the beginning (`true`) and the end of each rest after which somebody is still signed in. */
export function onRest(listener: (rests: boolean) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

const tell = (rests: boolean): void => {
  for (const listener of [...listeners]) listener(rests);
};

async function hold(who = false, signal?: () => AbortSignal): Promise<void> {
  while (rest.deep || (rest.hold && !who)) {
    const given = signal?.();
    const stays = await new Promise<boolean>((resolve) => waiting.push(resolve));
    given?.throwIfAborted();
    if (!stays) throw new RuntimeDataError('UNAUTHENTICATED', 'Nobody is signed in');
  }
}

/** From now on nothing is read; safe to call again. */
export function beginRest(): void {
  if (rest.deep) return;
  rest.deep = true;
  rest.hold = hold;
  rest.turn += 1;
  tell(true);
}

/**
 * Ends the rest: `ask` finds out who is signed in and answers false for nobody. Only then the reads
 * that waited go out, or end as those of an ended session. Nothing happens when another rest begins
 * before `ask` has answered, nor when the page does not rest.
 */
export async function endRest(ask: () => Promise<boolean>): Promise<void> {
  if (!rest.deep) return;
  rest.deep = false;
  rest.turn += 1;
  const mine = rest.turn;
  // A question without an answer says nothing against the session.
  const stays = await ask().catch(() => true);
  if (rest.turn !== mine) return;
  rest.hold = undefined;
  const waited = waiting;
  waiting = [];
  for (const go of waited) go(stays);
  if (stays) tell(false);
}
