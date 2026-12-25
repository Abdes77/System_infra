// Whether an e-mail address is a general or a personal one (Q39.105). In doubt: personal.
import lists from './data/general-addresses.json' with { type: 'json' };
import { sameOwnDomain } from './internal/domain.ts';
import type { AddressKind } from './types.ts';

/** The lists of all languages together: a Swedish shop may answer at `hello@`. */
const GENERAL = new Set(Object.values(lists).flatMap((list) => list.split('|')));

/** The part before the only `@` and a plain host name: no path, port or second address behind it. */
const ADDRESS = /^([^\s@]+)@([\p{L}\p{M}\p{N}-]+(?:\.[\p{L}\p{M}\p{N}-]+)+)$/u;

/** `siteDomain`: the host name or the web address of the business's own website. */
export function addressKindOf(email: string, siteDomain: string | null): AddressKind {
  const [, local, domain] = ADDRESS.exec(email.toLowerCase()) ?? [];
  if (!local || !domain || siteDomain === null) return 'personal';
  return GENERAL.has(local) && sameOwnDomain(domain, siteDomain) ? 'general' : 'personal';
}
