// How the keys of a business are made. `keysV1` is frozen with its first use: it has its own copy
// of the folding and of the domain split, so that a repair in `words.ts` or `domain.ts` moves no
// old key. The procedure for a change stands over `KEY_RULES` in `../same.ts`.
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { parse } from 'tldts';
import type { BusinessFacts, KeyRules } from '../types.ts';

type MakeKeys = (facts: BusinessFacts, rules: KeyRules) => string[];
/** A version of the rules and the code that reads it. */
export interface KeyVersion {
  rules: KeyRules;
  make: MakeKeys;
}

/** The keys of all `versions`, the highest number first, each once. */
export function keysOfVersions(facts: BusinessFacts, versions: readonly KeyVersion[]): string[] {
  const newestFirst = [...versions].sort((a, b) => b.rules.version - a.rules.version);
  return [...new Set(newestFirst.flatMap(({ rules, make }) => make(facts, rules)))];
}

// ---------- version 1, frozen ----------

/** Apostrophes, also the accents typed for them. */
const APOSTROPHES_V1 = /[\u2018\u2019\u201A\u201B\u2032\u2039\u203A\u02BC\u00B4\u0060]/g;
/** The part before the `@`, and a domain without the signs that a web address gives a meaning. */
const ADDRESS_V1 = /^[^\s\p{Cc}\p{Cf}\p{Cs}()<>[\]:;,\\"@]+@([^\s@/\\:?#%[\]]+)$/u;
/** At least two labels of a host in ASCII form; `firm.se;` or `firm.se)` from a text is none. */
const HOST_V1 = /^[a-z\d_]+(?:-+[a-z\d_]+)*(?:\.[a-z\d_]+(?:-+[a-z\d_]+)*)+$/;

export function keysV1(facts: BusinessFacts, rules: KeyRules): string[] {
  const email = addressV1(facts.email);
  const domains = [domainV1(facts.site), domainV1(email?.host)].filter(
    (domain) => domain !== null && !rules.sharedDomains.includes(domain),
  );
  const phone = phoneV1(facts.phone, facts.country);
  const name = nameV1(facts.name, rules.endings);
  const postalCode = postalCodeV1(facts.postalCode);

  const keys = [...new Set(domains)].map((domain) => `d:${domain}`);
  if (email) keys.push(`e:${email.address}`);
  if (phone) keys.push(`p:${phone}`);
  if (name && postalCode) keys.push(`n:${postalCode}|${name}`);
  return keys.map((key) => `${rules.version}:${key}`);
}

/** A fact as it is; anything that is no text (also a member left out) counts as empty. */
const textV1 = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The host in lower case and punycode; null when it cannot be one. */
function asciiHostV1(host: string): string | null {
  try {
    return new URL(`http://${host}`).hostname;
  } catch {
    return null;
  }
}

/** The registered domain in its ASCII form; null for an IP address and an unknown suffix. */
function domainV1(site: string | null | undefined): string | null {
  const { hostname } = parse(textV1(site));
  const host = hostname ? asciiHostV1(hostname) : null;
  if (!host) return null;
  const { domain, isIp, isIcann } = parse(host);
  return domain && !isIp && isIcann ? domain : null;
}

function addressV1(value: string | null): { address: string; host: string } | null {
  const text = textV1(value).trim().toLowerCase();
  const domain = ADDRESS_V1.exec(text)?.[1];
  const host = domain ? asciiHostV1(domain) : null;
  if (!host || !HOST_V1.test(host) || parse(host).isIp) return null;
  return { address: `${text.slice(0, text.lastIndexOf('@'))}@${host}`, host };
}

function phoneV1(value: string | null, country: string | null): string | null {
  // `00` before the first other digit is `+`; what stands before it (`Tel. (`) says nothing.
  const text = textV1(value)
    .normalize('NFKC')
    .replace(/^[^\d+]*00/, '+');
  const parsed = parsePhoneNumberFromString(text, {
    // The library takes a text here and answers nothing for a country it does not know.
    defaultCountry: textV1(country) as 'SE',
  });
  return parsed?.isPossible() ? parsed.number : null;
}

function postalCodeV1(value: string | null): string {
  return textV1(value)
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

/**
 * The words of a name without its legal endings. The longest ending goes first, at the end before
 * the start; what is left stays when it is itself an ending (`AS Oy` is `as`).
 */
function nameV1(value: string | null, endings: readonly string[]): string {
  const words =
    textV1(value)
      // Before NFKC, which would take `´` apart, and after it, since it makes `ŉ` U+02BC and `n`,
      // and U+02BC counts as a letter.
      .replace(APOSTROPHES_V1, "'")
      .normalize('NFKC')
      .replace(APOSTROPHES_V1, "'")
      .toLowerCase()
      .normalize('NFKC')
      .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const longest = Math.max(0, ...endings.map((ending) => ending.split(' ').length));
  let from = 0;
  let to = words.length;
  /** The number of words of the longest ending that `slice` finds; 0: none. */
  const lengthOf = (slice: (length: number) => string[]): number => {
    let length = Math.min(longest, to - from);
    while (length > 0 && !endings.includes(slice(length).join(' '))) length--;
    return length;
  };
  for (;;) {
    const atEnd = lengthOf((length) => words.slice(to - length, to));
    if (atEnd === to - from) break;
    to -= atEnd;
    if (atEnd > 0) continue;
    const atStart = lengthOf((length) => words.slice(from, from + length));
    if (atStart === 0) break;
    from += atStart;
  }
  return words.slice(from, to).join(' ');
}
