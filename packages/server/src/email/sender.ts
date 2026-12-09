// The sender of tenant mail (design part 9, 2.25), a pure choice: the sender named by the
// message if its domain is verified, else the tenant's default sender on a verified domain, else
// the fallback `"<tenant> via <PLATFORM_NAME>" <<subdomain>@<FALLBACK_EMAIL_DOMAIN>>` (or the
// address of EMAIL_FROM with that name while FALLBACK_EMAIL_DOMAIN is unset). Only the tenant's
// own domains with status `verified` count, so a sender row naming another tenant's domain, or a
// domain that is pending or failed, is never used. The reply address is the message's, else the
// sender's, else the tenant's setting.
import type { EmailDomain } from '@erp/db';
import { fallbackSenderName } from '../emails/fallback-name.tsx';

/** A row of `tenant.email_senders`. */
export interface SenderRow {
  id: string;
  localPart: string;
  domain: string;
  displayName: string;
  replyTo: string | null;
  isDefault: boolean;
}

/** What the fallback sender is made of; `senderEnv()` reads it from the environment. */
export interface SenderEnv {
  /** PLATFORM_NAME, default `ERP`. */
  platformName: string;
  /** FALLBACK_EMAIL_DOMAIN, null when unset. */
  fallbackDomain: string | null;
  /** EMAIL_FROM, default the Resend test sender. */
  emailFrom: string;
}

export interface SenderInput {
  tenantId: string;
  /** The tenant's name (`email_tenant_info`). */
  tenantName: string;
  subdomain: string;
  /** The tenant's sender rows (the named one and the default are enough). */
  senders: readonly SenderRow[];
  /** The tenant's sending domains (`email_domains_of`). */
  domains: readonly Pick<EmailDomain, 'domain' | 'tenantId' | 'status'>[];
  /** The message's `tenant.senderId`. */
  senderId?: string | null;
  /** The message's `replyTo`. */
  replyTo?: string | null;
  /** The reply address of the tenant's email settings. */
  settingsReplyTo?: string | null;
}

export interface ChosenSender {
  /** The `from` header value. */
  from: string;
  /** The address alone, as the log row keeps it. */
  address: string;
  via: 'own' | 'fallback';
  /** The sender row used; null for the fallback. */
  senderId: string | null;
  replyTo: string | null;
}

/** The longest tenant name the fallback shows. */
export const FALLBACK_NAME_MAX = 60;
/** The longest display name of a sender row (the column's check). */
const DISPLAY_NAME_MAX = 80;
const DEFAULT_FROM = 'onboarding@resend.dev';
const DEFAULT_PLATFORM_NAME = 'ERP';

/**
 * True for a plausible single address: at most 254 characters, exactly one `@` with text on
 * both sides, and no space, angle bracket, line break or other control character (C0, C1 with
 * U+0085 NEXT LINE, and the Unicode line and paragraph separators).
 */
export function plausibleAddress(value: unknown): value is string {
  if (typeof value !== 'string' || value.length === 0 || value.length > 254) return false;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are refused
  if (/[\s<>\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return false;
  const at = value.indexOf('@');
  return at > 0 && at === value.lastIndexOf('@') && at < value.length - 1;
}

/**
 * A name safe inside a quoted display name: no quotes, angle brackets, backslashes, line breaks
 * (CR, LF, U+0085 NEXT LINE, the Unicode line and paragraph separators) or other control
 * characters (C0 and C1), spaces collapsed, at most `max` characters.
 */
export function cleanName(name: string, max: number): string {
  const plain = name
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are removed
    .replace(/["<>\\\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return Array.from(plain).slice(0, max).join('').trim();
}

/** The address inside `Name <address>`, or the value itself. */
function addressOf(from: string): string {
  const inside = from.match(/<([^<>\s]+)>\s*$/);
  return (inside?.[1] ?? from).trim();
}

/** The fallback sender's parts from the environment. */
export function senderEnv(env: NodeJS.ProcessEnv = process.env): SenderEnv {
  return {
    platformName: env.PLATFORM_NAME?.trim() || DEFAULT_PLATFORM_NAME,
    fallbackDomain: env.FALLBACK_EMAIL_DOMAIN?.trim().toLowerCase() || null,
    emailFrom: env.EMAIL_FROM?.trim() || DEFAULT_FROM,
  };
}

const quoted = (name: string, address: string): string =>
  name ? `"${name}" <${address}>` : address;

/** The sender, its address, `via` and the reply address of one tenant message. */
export function chooseSender(input: SenderInput, env: SenderEnv = senderEnv()): ChosenSender {
  const verified = new Set(
    input.domains
      .filter((d) => d.tenantId === input.tenantId && d.status === 'verified')
      .map((d) => d.domain.toLowerCase()),
  );
  const usable = (s: SenderRow | undefined): s is SenderRow =>
    !!s && verified.has(s.domain.toLowerCase());
  const named = input.senderId ? input.senders.find((s) => s.id === input.senderId) : undefined;
  const fallbackDefault = input.senders.find((s) => s.isDefault);
  const own = usable(named) ? named : usable(fallbackDefault) ? fallbackDefault : null;
  const reply = (sender: string | null | undefined): string | null =>
    [input.replyTo, sender, input.settingsReplyTo].find(plausibleAddress) ?? null;
  if (own) {
    const address = `${own.localPart}@${own.domain.toLowerCase()}`;
    return {
      from: quoted(cleanName(own.displayName, DISPLAY_NAME_MAX), address),
      address,
      via: 'own',
      senderId: own.id,
      replyTo: reply(own.replyTo),
    };
  }
  const tenant = cleanName(input.tenantName, FALLBACK_NAME_MAX) || input.subdomain;
  const name = cleanName(fallbackSenderName(tenant, cleanName(env.platformName, 60)), 200);
  const address = env.fallbackDomain
    ? `${input.subdomain}@${env.fallbackDomain}`
    : addressOf(env.emailFrom);
  return {
    from: quoted(name, address),
    address,
    via: 'fallback',
    senderId: null,
    replyTo: reply(null),
  };
}
