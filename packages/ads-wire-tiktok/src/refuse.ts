// Refusals (Q41.906): what the contract allows and TikTok cannot do is refused before any request.
import type { WireError } from './wire.ts';

export const REFUSALS = [
  'not_supported',
  'place_radius',
  'place_excluded',
  'place_missing',
  'age_range',
  'restricted_targeting',
  'political_not_allowed',
  'bid_not_supported',
  'text_not_supported',
  'emoji',
  'too_long',
  'lead_form_missing',
  'identity_missing',
  'identity_shape',
  'video_missing',
  'cover_missing',
  'amount_precision',
  'amount_zero',
  'range_too_long',
  'ad_group_count',
  'industry_needed',
  'too_many',
  'body_too_large',
  'cursor',
  'day_invalid',
  'amount_invalid',
  'id_invalid',
  'marker_missing',
] as const;
export type Refusal = (typeof REFUSALS)[number];

const FIELD_NAME = /^[A-Za-z][\w.[\]-]{0,99}$/;

/**
 * Throws the refusal `code`; its `cause` is a complete `WireError`, so a caller can treat it as an
 * answer. `field` is the name of a field, never a value: text that is no name becomes `input`.
 */
export function refuse(code: Refusal, field: string): never {
  if (!REFUSALS.includes(code)) throw new TypeError('ads-wire-tiktok: unknown refusal code');
  const name = FIELD_NAME.test(field) ? field : 'input';
  const message = `ads-wire-tiktok: ${code}: ${name}`;
  const cause: WireError = {
    class: 'invalid',
    code,
    message,
    retryAfterMs: null,
    field: name,
    outcome: 'not_applied',
  };
  throw new TypeError(message, { cause });
}

/** `text` when it is one of TikTok's ids: digits and nothing else. */
export function checkId(text: string, field: string): string {
  if (typeof text !== 'string' || !/^\d+$/.test(text)) refuse('id_invalid', field);
  return text;
}

/** `text` when it is a day that exists, written YYYY-MM-DD. */
export function checkDay(text: string, field: string): string {
  if (typeof text !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(text)) refuse('day_invalid', field);
  const at = new Date(`${text}T00:00:00Z`);
  // A day past the end of its month either has no time or rolls into the next month.
  if (Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== text) {
    refuse('day_invalid', field);
  }
  return text;
}
