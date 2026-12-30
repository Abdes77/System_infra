// What the mailbox form holds and what it sends. `inbox.channels.update` replaces the settings, so
// what is sent starts from the stored ones: what the form does not show (`folder`, `loopToken`)
// stays as it was.
import type { api } from '../../../../api';
import type { Channel } from '../kinds';

/** The port the server connects to for reading; the form shows it and never changes it. */
export const IMAP_PORT = 993;
export const SMTP_PORTS = [465, 587] as const;

export type Protocol = 'imap' | 'smtp';
export const SECRET_OF = { imap: 'imapPassword', smtp: 'smtpPassword' } as const;

export interface MailboxValues {
  name: string;
  address: string;
  fromName: string;
  imapHost: string;
  imapUser: string;
  smtpHost: string;
  smtpPort: string;
  smtpUser: string;
  imapPassword: string;
  smtpPassword: string;
}

type Stored = Channel['settings'] | undefined;

const part = (settings: Stored, key: Protocol): Record<string, unknown> => {
  const value = settings?.[key];
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
};
const text = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

/** The form's values as it opens: the stored ones, or those of a new mailbox. No password. */
export function valuesOf(channel?: Channel): MailboxValues {
  const imap = part(channel?.settings, 'imap');
  const smtp = part(channel?.settings, 'smtp');
  return {
    name: channel?.name ?? '',
    address: channel?.externalId ?? '',
    fromName: text(channel?.settings.fromName),
    imapHost: text(imap.host),
    imapUser: text(imap.username),
    smtpHost: text(smtp.host),
    smtpPort: text(smtp.port) || String(SMTP_PORTS[0]),
    smtpUser: text(smtp.username),
    imapPassword: '',
    smtpPassword: '',
  };
}

/** The settings to store: the stored ones with what the form shows written over them. */
export function settingsFrom(values: MailboxValues, stored?: Stored) {
  return {
    ...stored,
    imap: {
      ...part(stored, 'imap'),
      host: values.imapHost.trim(),
      port: IMAP_PORT,
      username: values.imapUser.trim(),
    },
    smtp: {
      ...part(stored, 'smtp'),
      host: values.smtpHost.trim(),
      port: Number(values.smtpPort),
      username: values.smtpUser.trim(),
    },
    fromName: values.fromName.trim() || null,
  };
}

/** Compared as the server compares hosts and the IMAP user: trimmed, without case. */
const differs = (typed: string, stored: unknown) =>
  typed.trim().toLowerCase() !== text(stored).trim().toLowerCase();

/** Whether a stored mailbox gets another server: its password is then needed again. */
export function hostChanged(values: MailboxValues, channel: Channel, side: Protocol): boolean {
  const typed = side === 'imap' ? values.imapHost : values.smtpHost;
  return differs(typed, part(channel.settings, side).host);
}

/**
 * Whether saving sends a proven mailbox back to `unverified`: another IMAP host or user. `status`
 * is the channel's now: a proof changes it and not the version, so the form's channel may be behind.
 */
export function needsNewProof(
  values: MailboxValues,
  channel: Channel,
  status: Channel['status'],
): boolean {
  if (status === 'unverified') return false;
  const imap = part(channel.settings, 'imap');
  return differs(values.imapHost, imap.host) || differs(values.imapUser, imap.username);
}

/**
 * Whether saving would change the channel as it was read: a typed password always does, as
 * `secretsFrom` sends it.
 */
export function isChanged(values: MailboxValues, channel: Channel): boolean {
  if (Object.keys(secretsFrom(values)).length > 0) return true;
  const stored = valuesOf(channel);
  return (Object.keys(stored) as (keyof MailboxValues)[]).some(
    (key) => values[key].trim() !== stored[key].trim(),
  );
}

/** The passwords typed; one left empty is not sent (the server then keeps the stored one). */
function secretsFrom(values: MailboxValues): Record<string, string> {
  return Object.fromEntries(
    Object.values(SECRET_OF)
      .filter((name) => values[name] !== '')
      .map((name) => [name, values[name]]),
  );
}

type CreateInput = Parameters<typeof api.inbox.channels.create>[0];
type UpdateInput = Parameters<typeof api.inbox.channels.update>[0];

export function createInput(values: MailboxValues): CreateInput {
  return {
    kind: 'email',
    name: values.name.trim(),
    externalId: values.address.trim(),
    settings: settingsFrom(values),
    secrets: secretsFrom(values),
  };
}

/** An edit of `channel` as it was read: never a `status`, never another address. */
export function updateInput(channel: Channel, values: MailboxValues): UpdateInput {
  const secrets = secretsFrom(values);
  return {
    id: channel.id,
    expectedVersion: channel.version,
    name: values.name.trim(),
    settings: settingsFrom(values, channel.settings),
    ...(Object.keys(secrets).length > 0 ? { secrets } : {}),
  };
}
