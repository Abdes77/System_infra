// What stands against a piece of public words, whatever the network: hidden signs, addresses, phone
// numbers, mail addresses and names that are not ours. Linear in the length of the piece.
import type { CheckContext, PostIssue, PostIssueCode } from '../doc.ts';
import { addressesIn, type Found, type FoundAddress, mentionsIn } from '../finders.ts';
import { composed, normalText } from '../text.ts';
import { knownAddresses, leadsOn, withScheme } from './hosts.ts';
import { hiddenSigns, mailsIn, phonesIn } from './signs.ts';

export interface Hit extends Found {
  code: PostIssueCode;
  severity: PostIssue['severity'];
}
export interface Words {
  hits: readonly Hit[];
  phones: readonly Found[];
  /** Whether they hold `quote`, which is a `normalText`. */
  holds(quote: string): boolean;
}
export interface WordsReader {
  /** `address`: the whole piece is meant to be one address. */
  read(piece: string, address: boolean): Words;
  isKnown(address: string): boolean;
}

/** Whether `part` stands in `text`; `includes` can take the product of both lengths. */
export function contains(text: string, part: string): boolean {
  if (part.length > text.length) return false;
  if (part === '') return true;
  // How much of the beginning of `part` stands again at the end of its first i + 1 units.
  const again = new Uint32Array(part.length);
  for (let i = 1, k = 0; i < part.length; i += 1) {
    while (k > 0 && part[i] !== part[k]) k = again[k - 1] as number;
    if (part[i] === part[k]) k += 1;
    again[i] = k;
  }
  for (let i = 0, k = 0; i < text.length; i += 1) {
    while (k > 0 && text[i] !== part[k]) k = again[k - 1] as number;
    if (text[i] === part[k]) k += 1;
    if (k === part.length) return true;
  }
  return false;
}

const SCHEME = /https?:\/\//gi;
const RUN = /[^\s<>"]*/y;
const LETTER_OR_DIGIT = /[\p{L}\p{N}]/u;
/** Dots of other scripts that a browser reads as the dot of a host. */
const DOT_BEHIND = /[\u3002\uFF0E\uFF61][A-Za-z0-9]/y;

/**
 * What begins with `http(s)://` and rule 1 does not read, or not to its end, though a network may still
 * make a link of it: user info, a host in other letters or of an unknown last label, a full-width dot,
 * a host that goes on where rule 1 ends it.
 */
function unreadAddresses(text: string, read: readonly FoundAddress[]): Found[] {
  const starts = [...text.matchAll(SCHEME)];
  const found: Found[] = [];
  let k = 0;
  for (const [i, { index: from, 0: scheme }] of starts.entries()) {
    while (k < read.length && (read[k] as Found).to <= from) k += 1;
    const around = read[k];
    // An address in the path of another is a part of that one.
    if (around !== undefined && around.from < from) continue;
    const part = text.slice(from, starts[i + 1]?.index);
    RUN.lastIndex = 0;
    RUN.test(part);
    let length = RUN.lastIndex;
    while (length > scheme.length && !LETTER_OR_DIGIT.test(part[length - 1] as string)) length -= 1;
    if (length <= scheme.length) continue;
    if (around?.from === from) {
      DOT_BEHIND.lastIndex = around.to;
      const address = text.slice(from, around.to);
      if (!DOT_BEHIND.test(text) && !leadsOn(part.slice(0, length), address)) continue;
    }
    found.push({ from, to: from + length });
  }
  return found;
}

/** Numbers are the same when their last eight digits are. */
const phoneKey = (phone: string): string => phone.replace(/\D/g, '').slice(-8);
const ONLY_PHONE = /^[\d\s+()./-]+$/;
const nameKey = (name: string): string =>
  name
    .trim()
    .replace(/^[@＠]/, '')
    .toLowerCase();
const mailKey = (mail: string): string => composed(mail.trim()).toLowerCase();

const BESIDE_MAIL = /[^\p{L}\p{M}\p{N}._%+-]/u;
const BESIDE_MAIL_OR_AT = /[^\p{L}\p{M}\p{N}._%+@-]/gu;
/** A mail address as found, without the signs that only stand before it (`»info@…`, `Mail/info@…`). */
function bareMail(found: string): string {
  const at = found.indexOf('@');
  const name = (found.slice(0, at).split(BESIDE_MAIL).at(-1) as string).replace(/^[.-]+/, '');
  return name + found.slice(at);
}

/** Mail addresses, also those that only a sign between them joins (`a@b.se/c@d.se`). */
function allMailsIn(text: string): Found[] {
  const found = mailsIn(text);
  const apart = text.replace(BESIDE_MAIL_OR_AT, (sign) => ' '.repeat(sign.length));
  const ends = new Set(found.map(({ to }) => to));
  return [...found, ...mailsIn(apart).filter(({ to }) => !ends.has(to))];
}

/** Reads words against what is ours and, for a person, what he put in himself. */
export function wordsReader(ctx: CheckContext, byAi: boolean): WordsReader {
  const person = ctx.by === 'person';
  const byPerson = person ? ctx.byPerson : [];
  const written = person && !byAi;
  const isKnown = knownAddresses(ctx.own.hosts, byPerson);
  const phones = new Set(
    [...ctx.own.phones, ...byPerson.filter((one) => ONLY_PHONE.test(one))].map(phoneKey),
  );
  const mails = new Set([...ctx.own.mails, ...byPerson].map(mailKey));
  const names = new Set([...ctx.own.names, ...byPerson].map(nameKey));

  const read = (piece: string, address: boolean): Words => {
    const hits: Hit[] = [];
    const add = (code: PostIssueCode, { from, to }: Found, doubtful = false) =>
      hits.push({ code, severity: doubtful && written ? 'warning' : 'error', from, to });
    const of = ({ from, to }: Found) => piece.slice(from, to);
    let numbers: Found[] = [];

    for (const hit of hiddenSigns(piece)) add('hidden_character', hit);
    if (address) {
      if (!isKnown(piece)) add('link_foreign', { from: 0, to: piece.length });
    } else {
      const addresses = addressesIn(piece);
      for (const one of addresses) {
        if (!isKnown(withScheme(of(one)))) add('link_foreign', one, !one.certain);
      }
      for (const one of unreadAddresses(piece, addresses)) {
        if (!isKnown(of(one))) add('link_foreign', one, true);
      }
      numbers = phonesIn(piece);
      for (const one of numbers) {
        if (!phones.has(phoneKey(of(one)))) add('contact_not_ours', one);
      }
      for (const one of allMailsIn(piece)) {
        const mail = of(one);
        // As it stands first: the name of our own may hold such a sign (`o'neil@…`).
        if (!mails.has(mailKey(mail)) && !mails.has(mailKey(bareMail(mail)))) {
          add('contact_not_ours', one);
        }
      }
      for (const one of mentionsIn(piece)) {
        if (!names.has(nameKey(of(one)))) add('mention_not_allowed', one);
      }
    }

    let normal: string | null = null;
    const held = new Map<string, boolean>();
    const holds = (quote: string): boolean => {
      normal ??= normalText(piece);
      const known = held.get(quote) ?? contains(normal, quote);
      held.set(quote, known);
      return known;
    };
    return { hits, phones: numbers, holds };
  };
  return { read, isKnown };
}
