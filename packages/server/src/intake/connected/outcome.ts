// What becomes of a read when the vendor, or a limit, stops one object of it (autobuild/SPEC.md
// Q40.338): the one table of it. Pure.
import type { SliceCode } from '../sources/index.ts';
import { READ_MAX } from './state.ts';

/**
 * - `pause`: it concerns the whole connection; the run pauses with the code and a person goes on;
 * - `end`: a limit of ours, which no later slice makes good: the run ends with the code;
 * - `leave_out`: it concerns this object alone, which is left out with the code; the others are read;
 * - `read_again`: the place is lost: the object is read again from its fields on;
 * - `ours`: no read stops with this code unless we counted wrong, so it is an error of ours.
 */
export type Verdict = 'pause' | 'end' | 'leave_out' | 'read_again' | 'ours';

/** `restarts`: how often the object, or the list, was started again in this run. */
export function verdictOf(code: SliceCode, restarts: number): Verdict {
  switch (code) {
    case 'signed_out':
    case 'connection_off':
    case 'quota_spent':
    case 'unavailable':
      return 'pause';
    case 'cursor_expired':
      return restarts < READ_MAX.restarts ? 'read_again' : 'pause';
    case 'not_allowed':
    case 'not_found':
    case 'too_large':
    case 'bad_answer':
    case 'refused':
      return 'leave_out';
    case 'too_many_rows':
    case 'too_many_bytes':
      return 'end';
    // It is waited for, and after an hour it is called `quota_spent` (`nextWait`).
    case 'rate_limited':
      return 'ours';
  }
}
