// KWS8 (./kws8.mjs): how a process of the run dies or waits at a seam. The worker arms it over the
// IPC channel; the first time the seam is reached the arm is used up.
import { writeSync } from 'node:fs';

/** `kill`: the process kills itself there. `ask`: it waits until the worker says `go`. */
export interface Arm {
  seam: string;
  how: 'kill' | 'ask';
}
export type ToChild =
  | { arm: Arm[] }
  | { go: number; again: boolean }
  | { run: string; passes: number };
export type FromChild =
  | { ready: true; port?: number }
  | { at: string; of: string | null; ask: number }
  | { ran: { job: string; outcome: string }[] }
  | { broke: string };

/** What a process prints, as its last words, before it kills itself. */
export const LAST_WORDS = 'KWS8_AT';

const arms: Arm[] = [];
const waiting = new Map<number, { arm: Arm; go: () => void }>();
let asked = 0;

export const say = (message: FromChild): void => {
  process.send?.(message);
};

/** Takes what the worker says about the seams; `other` gets the rest. */
export function listen(other: (message: ToChild) => void = () => {}): void {
  process.on('message', (message: ToChild) => {
    if ('arm' in message) {
      arms.splice(0, arms.length, ...message.arm);
    } else if ('go' in message) {
      const one = waiting.get(message.go);
      waiting.delete(message.go);
      // Nothing was done there: the next one at this seam is asked about, too.
      if (one && message.again) arms.push(one.arm);
      one?.go();
    } else {
      other(message);
    }
  });
  // The worker is gone.
  process.on('disconnect', () => process.exit(0));
}

/** Called at a seam with whose it is: a visitor or an entry. */
export async function at(seam: string, of: string | null = null): Promise<void> {
  const index = arms.findIndex((arm) => arm.seam === seam);
  const arm = arms[index];
  if (arm === undefined) return;
  arms.splice(index, 1);
  if (arm.how === 'kill') {
    writeSync(1, `${LAST_WORDS} ${seam}\n`);
    process.kill(process.pid, 'SIGKILL');
    await new Promise(() => {}); // not one statement more
  }
  const ask = ++asked;
  await new Promise<void>((go) => {
    waiting.set(ask, { arm, go });
    say({ at: seam, of, ask });
  });
}
