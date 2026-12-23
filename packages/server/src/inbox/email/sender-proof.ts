// Whether an email's sender is proven (bundle 4, review finding M1). The inbox puts a message on the
// lead of the address it would answer (`replyAddressOf`): the Reply-To, which is free text, or the
// From, which anybody can write. That is enough to answer that address, not to act for its person
// (`../lead-scope.ts`, `leadIsTheirs`).
//
// Proven is only: one From; no Reply-To, or none but that From; and the mail server that received the
// message says DMARC passed for the domain of that From. What the server says stands in the topmost
// `Authentication-Results` header (RFC 8601). A header below it was there before, so its sender may
// have written it; and where the server writes none, the topmost is the sender's own. So the header
// is believed only in the mailboxes of providers known to write one on every message they receive.
// Everything unknown, missing or malformed is not proven.
import { domainOf } from './addresses.ts';
import type { ParsedEmail } from './mime/parse.ts';

/** A provider by its IMAP host, and whether the first part of its header is its own. */
interface Receiver {
  readonly hosts: readonly string[];
  readonly wrote: (first: string) => boolean;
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
    wrote: (first) => /^spf\s*=/.test(first),
  },
];

/** The most characters of the header that are read. */
const HEADER_MAX = 8_192;

/**
 * The parts of the header between its `;`, in lower case, without comments and with every quoted
 * string emptied, since both may hold text of the sender (an envelope address). Null when a comment
 * or a quote does not end.
 */
function partsOf(value: string): string[] | null {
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
  if (quoted || depth > 0) return null;
  return out.split(';').map((part) => part.trim().toLowerCase());
}

/** Whether the header says DMARC passed for `domain`, once and for no other domain. */
function dmarcPassed(parts: readonly string[], domain: string): boolean {
  const results = parts.filter((part) => /^dmarc\s*=/.test(part));
  const [result] = results;
  if (result === undefined || results.length > 1) return false;
  if (!/^dmarc\s*=\s*pass(?:\s|$)/.test(result)) return false;
  const from = [...result.matchAll(/(?:^|\s)header\.from\s*=\s*(\S+)/g)].map((m) => m[1]);
  return from.length === 1 && from[0] === domain;
}

/** Whether the sender of `email`, read from the mailbox at `imapHost`, is proven. */
export function senderProven(email: ParsedEmail, imapHost: string): boolean {
  const from = email.from?.address ?? null;
  if (from === null || email.headers.get('from')?.length !== 1) return false;
  // A Reply-To without an address that can be read counts as another one.
  if (email.headers.has('reply-to') && email.replyTo.length !== 1) return false;
  if (email.replyTo.some((reply) => reply.address !== from)) return false;
  const receiver = RECEIVERS.find((r) => r.hosts.includes(imapHost.trim().toLowerCase()));
  const topmost = email.headers.get('authentication-results')?.[0];
  if (receiver === undefined || topmost === undefined) return false;
  const parts = partsOf(topmost);
  const domain = domainOf(from);
  if (parts === null || domain === null || !receiver.wrote(parts[0] ?? '')) return false;
  return dmarcPassed(parts, domain);
}
