// Ids at our side are bare ('123'); the wire adds and removes the URN prefix (Q41.1007).
import words from './vendor/words.json' with { type: 'json' };
import type { WireContext } from './wire.ts';

const DIGITS = /^[0-9]{1,30}$/;

/** The form of the bare id, by the kind of its URN. */
const FORMS = {
  sponsoredAccount: DIGITS,
  sponsoredCampaignGroup: DIGITS,
  sponsoredCampaign: DIGITS,
  sponsoredCreative: DIGITS,
  organization: DIGITS,
  /** A brand page. It is read to be left out, never sent. */
  organizationBrand: DIGITS,
  image: /^[A-Za-z0-9_-]{1,100}$/,
  person: /^[A-Za-z0-9_-]{1,64}$/,
  /** A lead form, as a creative names it. Every other place names it `leadGenForm`. */
  adForm: DIGITS,
  leadGenForm: DIGITS,
  /** A lead. */
  leadGenFormResponse: /^[A-Za-z0-9-]{1,100}$/,
  /** A conversion rule, the one kind with the prefix `urn:lla:`. */
  llaPartnerConversion: DIGITS,
} satisfies Record<string, RegExp>;

/** A key or an id of a result (Q41.1024): wider than the general form of a lead's id. */
const REFERENCE = /^[A-Za-z0-9._:-]{1,100}$/;

export type UrnKind = keyof typeof FORMS;

const prefix = (kind: UrnKind) => `urn:${kind === 'llaPartnerConversion' ? 'lla' : 'li'}:${kind}:`;

/** The bare id itself, for a path that takes no URN. Another form is a `TypeError`. */
export function bareId(kind: UrnKind, id: string): string {
  if (typeof id !== 'string' || !FORMS[kind].test(id)) {
    throw new TypeError(`Not the id of a ${kind}`);
  }
  return id;
}

/** `urn:li:<kind>:<id>`; a conversion rule is `urn:lla:llaPartnerConversion:<id>`. */
export function urn(kind: UrnKind, id: string): string {
  return prefix(kind) + bareId(kind, id);
}

export function isReference(text: unknown): text is string {
  return typeof text === 'string' && REFERENCE.test(text);
}

/** The lead of a result, whose id has the wider form of `isReference`. */
export function leadUrn(id: string): string {
  if (!isReference(id)) throw new TypeError('Not the id of a lead');
  return prefix('leadGenFormResponse') + id;
}

/** The page the context speaks for: the author of an ad, the owner of an image. */
export function identityUrn(ctx: WireContext): string {
  if (ctx.identityId === null) throw new TypeError('The context names no page to speak for');
  return urn('organization', ctx.identityId);
}

/** The text without its percent-encoding; null for what is no text or has a broken code. */
export function decoded(text: unknown): string | null {
  if (typeof text !== 'string') return null;
  try {
    return decodeURIComponent(text);
  } catch {
    return null;
  }
}

/** The bare id in a URN of this kind, plain or encoded; null for everything else. */
export function idOf(text: unknown, kind: UrnKind): string | null {
  const plain = decoded(text);
  if (plain === null || !plain.startsWith(prefix(kind))) return null;
  const id = plain.slice(prefix(kind).length);
  return FORMS[kind].test(id) ? id : null;
}

/** As `idOf`, and a bare id too: LinkedIn's `x-restli-id` holds the one or the other. */
export function idOrUrn(text: unknown, kind: UrnKind): string | null {
  const plain = decoded(text);
  return plain !== null && FORMS[kind].test(plain) ? plain : idOf(text, kind);
}

/** The id in the member of an answer: a number as `readJson` gives it, a text or a URN. */
export function idIn(member: unknown, kind: UrnKind): string | null {
  return idOrUrn(typeof member === 'number' ? `${member}` : member, kind);
}

/** The bare id of the form in `urn:li:versionedLeadGenForm:(urn:li:leadGenForm:<id>,<version>)`. */
export function versionedFormIdOf(text: unknown): string | null {
  // LinkedIn's notifications have a blank after the comma.
  const inner = /^urn:li:versionedLeadGenForm:\(([^(),]+), ?[0-9]+\)$/.exec(
    decoded(text) ?? '',
  )?.[1];
  return idOf(inner, 'leadGenForm');
}

/** The bare id of an organization, from its URN or from the older form of it (Q41.1006). */
export function organizationIdOf(text: unknown): string | null {
  const plain = decoded(text);
  const older = words.legacyOrganizationPrefix;
  if (plain === null || !plain.startsWith(older)) return idOf(text, 'organization');
  const id = plain.slice(older.length);
  return FORMS.organization.test(id) ? id : null;
}
