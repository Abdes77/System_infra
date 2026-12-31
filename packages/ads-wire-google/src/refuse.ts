// Refusals (Q41.606): what Google cannot do, or what the wire refuses to be safe. The request then
// is a read that changes nothing, and the answer is the refusal whatever comes back.
import { select } from './gaql.ts';
import { holdsPlaceholder } from './ids.ts';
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

/** An amount of which nothing is left in Google's smallest unit: 0 would mean "no limit". */
export const amountRefusal = (field: string): Refusal =>
  refusal('amount_too_small', field, 'The amount is below the smallest one Google bills here.');

/** The names above the first text that holds a placeholder, as `ad.headlines`; null without one. */
function placeholderIn(value: unknown, field: string): string | null {
  if (typeof value === 'string') return holdsPlaceholder(value) ? field : null;
  if (typeof value !== 'object' || value === null || ArrayBuffer.isView(value)) return null;
  for (const [name, item] of Object.entries(value)) {
    const inner = Array.isArray(value) ? field : `${field}${field === '' ? '' : '.'}${name}`;
    const found = placeholderIn(item, inner);
    if (found !== null) return found;
  }
  return null;
}

/** Every operation asks this about its input, but for those that refuse single texts themselves. */
export function textRefusal(input: unknown): Refusal | null {
  const field = placeholderIn(input, '');
  return field === null
    ? null
    : refusal('text_not_valid', field, 'A text holds signs that are kept for our own credentials.');
}

/** The harmless read, on the same account and with the same login as the refused operation. */
export function refusalRequest(ctx: WireContext, manager = false): WireRequest {
  return search(ctx, select({ fields: ['customer.id'], from: 'customer', limit: 1 }), { manager });
}

export function refusalError({ code, field, message }: Refusal): WireError {
  return { class: 'invalid', code, message, retryAfterMs: null, field, outcome: 'not_applied' };
}
