// A refused call of the meetings as a key of `meetings:error.*` (TUI17, QU17.4). The server's
// English `message` is never shown.
import { type CallContext, codeOf, errorKey, type RefusalLike } from '../inbox/refusals.ts';

export interface MeetingRefusalContext extends CallContext {
  /** A refused cancel says who can cancel instead of who can book. */
  action?: 'book' | 'cancel';
}

const MEETING_CODES = [
  'schedule_not_bound',
  'schedule_binding_stale',
  'schedule_slot_unavailable',
  'schedule_day_full',
  'schedule_slot_taken',
  'invalid_format',
  'required',
  'too_long',
  'invalid_date',
  'version',
  'FORBIDDEN',
  'cancelForbidden',
  'NOT_FOUND',
  'general',
  'no_answer',
];

export function meetingRefusalKey(
  refusal: RefusalLike,
  context: MeetingRefusalContext = {},
): string {
  let code = codeOf(refusal);
  // A conflict without a reason: the booking was changed meanwhile.
  if (code === 'CONFLICT') code = 'version';
  if (code === 'FORBIDDEN' && context.action === 'cancel') code = 'cancelForbidden';
  return errorKey(refusal, code, MEETING_CODES, context);
}
