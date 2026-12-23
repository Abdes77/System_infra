// One operation of the wire: a pure builder and a reader that cannot throw.
import { unreadable } from './errors.ts';
import type { WireOperation } from './wire.ts';

/** `parts` as an operation. Whatever `parse` throws becomes an error of class `unknown`. */
export function operation<I, O>(parts: WireOperation<I, O>): WireOperation<I, O> {
  const { effect, build, parse } = parts;
  return {
    effect,
    build,
    parse(ctx, input, response) {
      try {
        return parse(ctx, input, response);
      } catch {
        return { ok: false, error: unreadable() };
      }
    },
  };
}
