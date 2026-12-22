// Stand-ins for the members that are not built yet. Each later step of the track replaces some of
// them in `index.ts`; the file goes when nothing uses it any more.
import type { WireLeadHook, WireOperation, WireRequest } from './wire.ts';

const message = (name: string): string => `ads-wire-tiktok: not_built: ${name}`;

/**
 * A member that refuses to build a request. `effect` is `change`, so that nothing takes an
 * unbuilt member for a harmless read.
 */
export function notBuilt(name: string): WireOperation<never, never> {
  return {
    effect: 'change',
    build(): WireRequest {
      throw new TypeError(message(name));
    },
    parse() {
      return {
        ok: false,
        error: {
          class: 'unknown',
          code: 'not_built',
          message: message(name),
          retryAfterMs: null,
          field: null,
          outcome: 'unknown',
        },
      };
    },
  };
}

/** Accepts no notification and reads none. */
export const leadHookNotBuilt: WireLeadHook = {
  verify: () => false,
  read: () => null,
};

/** `accountOf` before it is built: it never answers, so no request passes an account check. */
export function accountOfNotBuilt(): string | null {
  throw new TypeError(message('accountOf'));
}
