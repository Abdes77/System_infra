// The secret box of an inbox channel (docs/design/part-36.md D8): a channel's own secrets (an
// email channel's IMAP and SMTP passwords) are sealed with the connector secret box
// (`connectors/secret-box.ts`) into `tenant.inbox_channels.secret_box`, for one tenant and one
// owner. The owner is the rule of `boxOwner` in `connectors/store.ts`: the row, and where its
// secrets are sent, which is its kind, its external id and its full settings (the IMAP and SMTP
// host, port and user). A writer of the table who holds no key (the staff side, the migrator, a
// restored copy) can change a row but cannot make its box, so a channel pointed at another mail
// server keeps a box that opens nowhere and its password never reaches that server. Every
// caller (the poll and send jobs, the webhook, the procedures) seals and opens through these
// three functions only; the box is opened just in time and never returned by a procedure.
import { openSecrets, type SecretBox, sealSecrets } from '../../connectors/secret-box.ts';
import type { ChannelKind } from './contract.ts';

/** The parts of a channel row its box is bound to. */
export interface ChannelBoxRef {
  id: string;
  kind: ChannelKind;
  externalId: string;
  /** The settings as stored (a JSON object). */
  settings: unknown;
}

/** JSON text of a value with the members of every object in the order of their names. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value !== 'object' || value === null) return JSON.stringify(value ?? null);
  const members = Object.entries(value)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([name, v]) => `${JSON.stringify(name)}:${canonicalJson(v)}`);
  return `{${members.join(',')}}`;
}

/**
 * The owner id a channel's box is sealed for: a tag (so a channel's box never opens as a
 * connection's), the channel id, its kind and external id, and its canonical settings.
 */
export function channelBoxOwner(channel: ChannelBoxRef): string {
  const head = ['inbox_channel', channel.id, channel.kind, channel.externalId];
  return `[${head.map((part) => JSON.stringify(part)).join(',')},${canonicalJson(channel.settings)}]`;
}

/** Seals `secrets` for this tenant and this channel as it will be stored. */
export function sealChannelSecrets(
  tenantId: string,
  channel: ChannelBoxRef,
  secrets: Record<string, string>,
): SecretBox {
  return sealSecrets(tenantId, channelBoxOwner(channel), secrets);
}

/**
 * Opens the box of a stored channel. A box sealed for another tenant or channel, or for other
 * settings, a missing box and missing keys all throw `SecretsUnavailableError` with one message.
 */
export function openChannelSecrets(
  tenantId: string,
  channel: ChannelBoxRef & { secretBox: unknown },
): Record<string, string> {
  return openSecrets(tenantId, channelBoxOwner(channel), channel.secretBox as SecretBox);
}
