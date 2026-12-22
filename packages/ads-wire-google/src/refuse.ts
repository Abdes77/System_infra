// Refusals (Q41.606): what Google cannot do, or what the wire refuses to be safe. The request then
// is a read that changes nothing, and the answer is the refusal whatever comes back.
import { select } from './gaql.ts';
import { search } from './request.ts';
import type { WireContext, WireError, WireRequest } from './wire.ts';

export interface Refusal {
  code: string;
  /** The member of the input it is about. */
  field: string | null;
  message: string;
}

export function refusal(code: string, field: string | null, message: string): Refusal {
  return { code, field, message };
}

/** The harmless read, on the same account and with the same login as the refused operation. */
export function refusalRequest(ctx: WireContext, manager = false): WireRequest {
  return search(ctx, select({ fields: ['customer.id'], from: 'customer', limit: 1 }), { manager });
}

export function refusalError({ code, field, message }: Refusal): WireError {
  return { class: 'invalid', code, message, retryAfterMs: null, field, outcome: 'not_applied' };
}
