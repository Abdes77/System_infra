// How long text is read before other work of the process gets its turn.
import { setImmediate } from 'node:timers/promises';

const MOST_LINES = 10_000;
/** Lines may be long: 10,000 of 5 kB are a whole file, read in 5 s. */
const MOST_CHARACTERS = 1_048_576;

/** Lets timers and requests that wait have their turn; a promise alone does not. */
export const giveWay = (): Promise<void> => setImmediate();

/** The lines of one text read since its reader last gave way. */
export class Stretch {
  #lines = 0;
  #from = 0;

  /** Whether it ends with one more line, the one that ends at `at`; then the next stretch begins. */
  endsAt(at: number): boolean {
    if (++this.#lines < MOST_LINES && at - this.#from < MOST_CHARACTERS) return false;
    this.#lines = 0;
    this.#from = at;
    return true;
  }
}
