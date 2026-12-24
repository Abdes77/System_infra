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

export function notSentKey(code: string | null | undefined): string {
  return code && CODES.includes(code) ? `notSent.${code}` : 'notSent.general';
}
