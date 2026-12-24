// Why a message ended `failed` or `skipped`, as a key of `inbox:notSent.*` (TUI17, QU17.8): the
// codes of the send job (`packages/server/src/inbox/send/failures.ts`), the two of a skipped one,
// and a general sentence for a channel's own code. A block may not import the server's list; the
// test reads it from the file.
const CODES = [
  'suppressed',
  'no_adapter',
  'no_recipient',
  'invalid_recipient',
  'channel_gone',
  'channel_disabled',
  'channel_paused',
  'channel_unverified',
  'secrets_unavailable',
  'message_gone',
  'empty',
  'inbox_window_closed',
  'template_invalid',
  'send_failed',
  'takeover',
  'opted_out',
];

/**
 * Codes of a channel after which the message may have arrived all the same: the answer was lost or
 * could not be read, or the connection broke. They share the sentence of `send_failed`, which is
 * the job's own code for a channel that threw. "Not sent" is not known to be true beside it.
 */
const UNSURE =
  /^(timeout|connect_failed|response_too_large|too_many_redirects|no_message_id|send_error|smtp_(timeout|connect_failed|server_error)|meta_http_(408|5\d\d))$/;

export function notSentKey(code: string | null | undefined): string {
  if (code && UNSURE.test(code)) return 'notSent.send_failed';
  return code && CODES.includes(code) ? `notSent.${code}` : 'notSent.general';
}
