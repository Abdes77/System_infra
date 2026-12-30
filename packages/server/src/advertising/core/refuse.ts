// A refusal of our own (Q41.1519, point 4): a binding or the core says no before anything is sent. It is
// an error class of its own, so that nobody takes it for a wire's `TypeError` with a `WireError` as cause,
// which is a wire's mistake.
import type { ApplyStep } from '../binding.ts';

export class AdsRefusal extends Error {
  readonly code: string;
  /** The field or object it is about, or null. */
  readonly field: string | null;
  /** Set: the change waits with this reason and does not end. */
  readonly waits: 'funds' | null;
  constructor(code: string, field: string | null = null, { waits }: { waits?: 'funds' } = {}) {
    super(`refused by us: ${code}`);
    this.name = 'AdsRefusal';
    this.code = code;
    this.field = field;
    this.waits = waits ?? null;
  }
}

/**
 * A step that is never sent: its `build` throws the refusal, which ends the change with this code. With
 * `waits` the change waits with that reason instead (a check before a start that finds no cap at work yet).
 */
export function refuse(code: string, field?: string, options?: { waits?: 'funds' }): ApplyStep {
  const fail = (): never => {
    throw new AdsRefusal(code, field, options);
  };
  return {
    key: 'refuse',
    // `read`: nothing of it can change or raise anything.
    operation: { effect: 'read', build: fail, parse: fail },
    input: null,
    objectIds: [],
    after: 'repeat',
    keep: () => null,
  };
}
