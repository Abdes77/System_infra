// Whether an email's sender is proven (bundle 4, review finding M1). The inbox puts a message on the
// lead of the address it would answer (`replyAddressOf`): the Reply-To, which is free text, or the
// From, which anybody can write. That is enough to answer that address, not to act for its person
// (`../lead-scope.ts`, `leadIsTheirs`).
//
// Proven is only: a From that holds one address; no Reply-To, or none but that address; and the mail
// server that received the message says DMARC passed for the domain of that address. What the server
// says stands in the topmost `Authentication-Results` header (RFC 8601). A header below it was there
// before, so its sender may have written it; and where the server writes none, the topmost is the
// sender's own. So the header is believed only in the mailboxes of providers known to write one on
// every message they receive. Everything unknown, missing or malformed is not proven.
//
// The answer is kept on the message (`tenant.inbox_messages.sender_proven`): judge a stored message by
// that column, never again by its text. Null there says that nothing can be known (`senderProof`): the
// members are not told "not confirmed" of every mail of such a mailbox. Whoever acts on the column takes
// null as not proven, like false.
import { domainOf } from './addresses.ts';
import type { ParsedEmail } from './mime/parse.ts';

/** A provider by its IMAP host, and whether the first part of its header is its own. */
interface Receiver {
  readonly hosts: readonly string[];
  readonly wrote: (first: string) => boolean;
  /** Not believed yet: why. */
  readonly off?: string;
}

const RECEIVERS: readonly Receiver[] = [
  // Gmail and Google Workspace name themselves first.
  {
    hosts: ['imap.gmail.com', 'imap.googlemail.com'],
    wrote: (first) => /^mx\.google\.com(?:\s+1)?$/.test(first),
  },
  // Outlook.com and Microsoft 365 name nobody: the header starts with the SPF result.
  {
    hosts: ['outlook.office365.com', 'outlook.office.com', 'imap-mail.outlook.com'],
    wrote: (first) => /^spf=/.test(first),
    off: 'nothing in the header names Microsoft, so the sender can write one like it; a real mail has yet to show that Microsoft puts its own on top of every message (docs/HUMAN_TODO.md 12.TSCH2-4)',
  },
];

/** The most characters of the header that are read. */
const HEADER_MAX = 8_192;

/**
 * A header value without its comments and with every quoted string emptied (`""`), in lower case:
 * both may hold any text of the sender. Null when a comment or a quote does not end.
 */
function bare(value: string): string | null {
  if (value.length > HEADER_MAX) return null;
  let out = '';
  let depth = 0;
  let quoted = false;
  for (let i = 0; i < value.length; i += 1) {
    const c = value[i] as string;
    if (c === '\\' && (quoted || depth > 0)) i += 1;
    else if (c === '"' && depth === 0) {
      quoted = !quoted;
      out += '"';
    } else if (quoted) continue;
    else if (c === '(') depth += 1;
    else if (c === ')') {
      if (depth === 0) return null;
      depth -= 1;
      out += ' ';
    } else if (depth === 0) out += c;
  }
  return quoted || depth > 0 ? null : out.trim().toLowerCase();
}

/** An address alone, or one in angle brackets after a name. */
const ONE_ADDRESS = /^(?:[^<>@,;:]*<([^<>@,;:"\s]+@[^<>@,;:"\s]+)>|([^<>@,;:"\s]+@[^<>@,;:"\s]+))$/;

/**
 * The one address a From header holds. Null for a list, a group, a second address anywhere outside
 * quotes, and what cannot be read.
 */
function onlyAddress(value: string): string | null {
  const found = ONE_ADDRESS.exec(bare(value) ?? '');
  return found?.[1] ?? found?.[2] ?? null;
}

/** `method=result`, then properties `name=value`: the only form a part of the header may have. */
const RESULT = /^[a-z][a-z0-9_-]*(?:\/\d+)?=[a-z]+(?:\s+[^\s=]+=\S*)*$/;

/**
 * The results of the header, its first part apart when that names the server. Null when any part has
 * another form: then something in it is not the server's.
 */
function resultsOf(value: string): { first: string; results: string[] } | null {
  const text = bare(value);
  if (text === null) return null;
  const parts = text
    .replace(/\s*([=/])\s*/g, '$1')
    .split(';')
    .map((part) => part.trim());
  const first = parts[0] ?? '';
  const results = first.includes('=') ? parts : parts.slice(1);
  return results.every((part) => RESULT.test(part)) ? { first, results } : null;
}

/** Whether the header says DMARC passed for `domain`, once and for no other domain. */
function dmarcPassed(results: readonly string[], domain: string): boolean {
  const said = results.filter((part) => /^dmarc[=/]/.test(part));
  const [result] = said;
  if (result === undefined || said.length > 1) return false;
  if (!/^dmarc=pass(?:\s|$)/.test(result)) return false;
  const from = [...result.matchAll(/\sheader\.from=(\S+)/g)].map((m) => m[1]);
  return from.length === 1 && from[0] === domain;
}

/** The provider of the mailbox at `imapHost` whose header is believed; undefined for any other. */
function believed(imapHost: string): Receiver | undefined {
  const host = imapHost.trim().toLowerCase();
  return RECEIVERS.find((r) => r.off === undefined && r.hosts.includes(host));
}

/**
 * What is kept of the sender of `email`, read from the mailbox at `imapHost`: whether it is proven
 * (`senderProven`), or null when the word of that mailbox's provider is not believed.
 */
export function senderProof(email: ParsedEmail, imapHost: string): boolean | null {
  return believed(imapHost) ? senderProven(email, imapHost) : null;
}

/** Whether the sender of `email`, read from the mailbox at `imapHost`, is proven. */
export function senderProven(email: ParsedEmail, imapHost: string): boolean {
  const from = email.from?.address ?? null;
  const headers = email.headers.get('from');
  if (from === null || headers?.length !== 1 || onlyAddress(headers[0] ?? '') !== from)
    return false;
  // A Reply-To without an address that can be read counts as another one.
  if (email.headers.has('reply-to') && email.replyTo.length !== 1) return false;
  if (email.replyTo.some((reply) => reply.address !== from)) return false;
  const receiver = believed(imapHost);
  const topmost = email.headers.get('authentication-results')?.[0];
  if (receiver === undefined || topmost === undefined) return false;
  const said = resultsOf(topmost);
  const domain = domainOf(from);
  if (said === null || domain === null || !receiver.wrote(said.first)) return false;
  return dmarcPassed(said.results, domain);
}
