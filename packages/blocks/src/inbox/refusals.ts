// A refused call of the inbox as a key of `inbox:error.*` (TUI17, QU17.4). The server's English
// `message` is never shown: only codes are read here.

/** A refusal as the data layer gives it (`refusal`: first issue's code, else reason, else code). */
export type RefusalLike = string | { refusal?: string; code?: string; noAnswer?: boolean };

export interface CallContext {
  /**
   * The call changes something (the default, which is the careful one): where the answer does not
   * tell whether it was done, the sentence says so instead of "try again".
   */
  write?: boolean;
}

export interface RefusalContext extends CallContext {
  /** The conversation's channel kind: chooses the sentence of a closed window. */
  channel?: string | null;
}

/** Codes of every call whose sentence differs between a read and a write. */
const UNSURE = ['TENANT_BUSY', 'SERVICE_UNAVAILABLE', 'TENANT_MOVING'];
/** Codes of every call with one sentence. */
const EVERY_CALL = ['RATE_LIMITED', 'QUOTA_EXCEEDED', 'TENANT_READ_ONLY', 'SIGNIN_REQUIRED'];

export const codeOf = (refusal: RefusalLike): string =>
  typeof refusal === 'string' ? refusal : (refusal.refusal ?? refusal.code ?? '');

/** The key under `error.` for one code, given the codes a namespace has beside every call's. */
export function errorKey(
  refusal: RefusalLike,
  code: string,
  own: readonly string[],
  context: CallContext,
): string {
  const write = context.write ?? true;
  const call = code === 'UNAUTHENTICATED' ? 'SIGNIN_REQUIRED' : code;
  if (UNSURE.includes(call)) return `error.${call}.${write ? 'write' : 'read'}`;
  if (EVERY_CALL.includes(call) || own.includes(call)) return `error.${call}`;
  const noAnswer = typeof refusal !== 'string' && refusal.noAnswer === true;
  return noAnswer && write ? 'error.no_answer' : 'error.general';
}

const INBOX_CODES = [
  'inbox_not_bound',
  'inbox_binding_stale',
  'inbox_no_channel',
  'required',
  'too_long',
  'inbox_send_limit',
  'key_reused',
  'inbox_window_closed',
  'inbox_window_closed_chat',
  'inbox_template_not_approved',
  'inbox_template_params',
  'inbox_template_channel',
  'inbox_template_unbound',
  'inbox_text_with_template',
  'inbox_not_failed',
  'inbox_not_draft',
  'member_required',
  'draft',
  'version',
  'FORBIDDEN',
  'NOT_FOUND',
  'general',
  'no_answer',
];

/** Channels where nothing but the customer's next message opens a closed window. */
const NO_TEMPLATES = ['messenger', 'instagram', 'widget'];

export function refusalKey(refusal: RefusalLike, context: RefusalContext = {}): string {
  let code = codeOf(refusal);
  // A conflict without a reason is a stale version.
  if (code === 'CONFLICT') code = 'version';
  if (code === 'inbox_window_closed' && NO_TEMPLATES.includes(context.channel ?? '')) {
    code = 'inbox_window_closed_chat';
  }
  return errorKey(refusal, code, INBOX_CODES, context);
}
