// Makes a `WireOperation` of its parts, so that every operation checks, refuses and fails the same
// way. `parse` works a refusal out from context and input again, never from the answer (Q41.606).
import { errorOf, unknownError } from './errors.ts';
import { type JsonObject, member, parseJson, Unreadable } from './read.ts';
import { type Refusal, refusalError, refusalRequest, textRefusal } from './refuse.ts';
import type { WireAnswer, WireContext, WireError, WireOperation, WireRequest } from './wire.ts';

export interface OperationParts<I, O> {
  effect: 'read' | 'change';
  /** An operation of our manager account: also the read of a refusal logs in as the manager. */
  manager?: boolean;
  /** It looks at each text of a list by itself, so one that cannot be sent does not refuse all. */
  textsApart?: boolean;
  /** Throws `TypeError` for an input that breaks the contract. */
  check?(ctx: WireContext, input: I): void;
  /** What is not possible or not safe; null when nothing is refused. */
  refuse?(ctx: WireContext, input: I): Refusal | null;
  build(ctx: WireContext, input: I): WireRequest;
  /** Reads a 2xx answer without a member `error`. It may give an error itself: a partial failure comes with status 200. */
  read(ctx: WireContext, input: I, json: JsonObject): WireAnswer<O>;
  /** May replace the error of another status; null keeps it. `json` is null when there is none. */
  onError?(
    ctx: WireContext,
    input: I,
    error: WireError,
    json: JsonObject | null,
  ): WireAnswer<O> | null;
}

const UNREADABLE = 'The answer of Google cannot be read';

export function operation<I, O>(parts: OperationParts<I, O>): WireOperation<I, O> {
  const refused = (ctx: WireContext, input: I): Refusal | null => {
    parts.check?.(ctx, input);
    const refusal = parts.refuse?.(ctx, input) ?? null;
    return refusal ?? (parts.textsApart === true ? null : textRefusal(input));
  };
  return {
    effect: parts.effect,
    build(ctx, input) {
      return refused(ctx, input) === null
        ? parts.build(ctx, input)
        : refusalRequest(ctx, parts.manager);
    },
    parse(ctx, input, response) {
      try {
        const refusal = refused(ctx, input);
        if (refusal !== null) return { ok: false, error: refusalError(refusal) };
        const json = parseJson(response.body);
        if (response.status >= 200 && response.status < 300) {
          if (json === null) throw new Unreadable('it is not a JSON object');
          // An error under this status would read as an empty list, or as "accepted".
          if (member(json, 'error') !== undefined) throw new Unreadable('it holds an error');
          return parts.read(ctx, input, json);
        }
        const error = errorOf(response, json);
        return parts.onError?.(ctx, input, error, json) ?? { ok: false, error };
      } catch (thrown) {
        // Only our own text is given on: another error could quote a value.
        const why = thrown instanceof Unreadable ? `: ${thrown.message}` : '';
        return { ok: false, error: unknownError(`${UNREADABLE}${why}.`) };
      }
    },
  };
}
