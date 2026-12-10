// What an email channel stores in its `settings` (non-secret, chosen when the owner connects the
// mailbox). The passwords are sealed secrets of the channel (TINBS06), never part of the settings.
// Ported from the owner's repository (packages/channels/email/src/config.ts, see THIRD_PARTY.md):
// the Gmail and Microsoft Graph parts are left out; the IMAP and SMTP servers keep a host, a port
// and a user, and the ports are those the mail socket allows (IMAP 993 with TLS, SMTP 465 with TLS
// or 587 with STARTTLS).
import { z } from 'zod';

/** The header that marks our own sends. */
export const LOOP_HEADER = 'x-hsrb-loop';

/** The ports `adapters/mail-socket.ts` connects to. */
export const IMAP_SETTINGS_PORTS = [993] as const;
export const SMTP_SETTINGS_PORTS = [465, 587] as const;

export const HostName = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(253)
  .regex(/^[a-z0-9.-]+$/, 'a host name');

/** Text that goes into an IMAP command or a mail header: one line, no control characters. */
function oneLineText(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f) return false;
  }
  return true;
}
const OneLine = (max: number) =>
  z.string().trim().min(1).max(max).refine(oneLineText, 'no control characters');

export const ImapSettings = z.object({
  host: HostName,
  port: z.literal(IMAP_SETTINGS_PORTS[0]),
  username: OneLine(320),
});
export type ImapSettings = z.infer<typeof ImapSettings>;

export const SmtpSettings = z.object({
  host: HostName,
  port: z.union([z.literal(SMTP_SETTINGS_PORTS[0]), z.literal(SMTP_SETTINGS_PORTS[1])]),
  username: OneLine(320),
});
export type SmtpSettings = z.infer<typeof SmtpSettings>;

export const emailChannelSettingsSchema = z.object({
  imap: ImapSettings,
  smtp: SmtpSettings,
  /** The sender's display name on what the channel sends. */
  fromName: z
    .string()
    .trim()
    .max(200)
    .refine(oneLineText, 'no control characters')
    .nullable()
    .default(null),
  /** The mailbox folder that is polled. */
  folder: OneLine(500).default('INBOX'),
  /**
   * Marks every email sent from this channel (header `X-HSRB-Loop`), so our own mail coming back
   * is recognized and another installation of this system is never answered. Not a secret.
   */
  loopToken: z.string().min(16).max(64).optional(),
});
export type EmailChannelSettings = z.infer<typeof emailChannelSettingsSchema>;

/** Implicit TLS on 465 and 993, STARTTLS on 587. */
export function securityOfPort(port: number): 'tls' | 'starttls' {
  return port === 587 ? 'starttls' : 'tls';
}
