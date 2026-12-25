// SAML 2.0 sign-on (docs/design/part-12.md 2.16 and 5.4, step T12ES08) on `@node-saml/node-saml`,
// with the options proven in docs/research/company-sign-on.md (facts S4 to S10). The request goes by
// redirect and is not signed; the answer is posted to our assertion consumer service (ACS).
//
// The library checks the signature of the assertion, its issuer, audience and validity, and that the
// answer names our request. Everything else is read from the assertion that signature covers
// (`getAssertion`), never from the response around it: the NameID, the one bearer confirmation that names our
// ACS, our request and an end of its validity (the library accepts another recipient, fact S7), and
// the assertion's id. An answer signed or digested with SHA-1 is refused, though the library takes
// it. That an id is used once is ./replay.ts, in the transaction of the sign-in.
import { randomBytes } from 'node:crypto';
import {
  type CacheProvider,
  generateServiceProviderMetadata,
  type Profile,
  SAML,
  ValidateInResponseTo,
} from '@node-saml/node-saml';
import type { ClaimMap, SsoConnection } from './connections.ts';
import type { SsoClaims, SsoContext, SsoProtocol } from './protocol.ts';
import { type SsoRefusalCode, SsoRefused } from './refusal.ts';
import { type Assertion, SAML_CLOCK_SKEW_MS } from './replay.ts';

/** Where the identity provider posts its answer (`connectionView` lists it for every host). */
export const SAML_ACS_PATH = '/api/sso/saml/acs';
/** Our metadata for one connection: this path and the connection's id. */
export const SAML_METADATA_PATH = '/api/sso/saml/metadata';
/** The largest form the ACS takes. */
export const SAML_ACS_BODY_BYTES = 256 * 1024;
/**
 * The most `<` an answer may have: about 1,900 groups. The library reads the whole answer before it
 * knows who signed it, and its time grows with the square of the elements: a form within the limit
 * above held the process for minutes.
 */
export const SAML_MAX_TAGS = 4000;

const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer';

const acsUrl = (ctx: SsoContext): string => `${ctx.origin}${SAML_ACS_PATH}`;
/** Our name at the identity provider, and the audience of its assertions. */
const entityId = (connectionId: string, ctx: SsoContext): string =>
  `${ctx.origin}${SAML_METADATA_PATH}/${connectionId}`;

/** The metadata (XML) an identity provider reads our addresses from. */
export const samlMetadata = (connectionId: string, ctx: SsoContext): string =>
  generateServiceProviderMetadata({
    issuer: entityId(connectionId, ctx),
    callbackUrl: acsUrl(ctx),
    wantAssertionsSigned: true,
  });

/** The library's store of the requests we made: the one of this sign-in, which the cookie keeps. */
function onlyRequest(requestId: string): CacheProvider {
  const made = { value: new Date().toISOString(), createdAt: Date.now() };
  const find = async (key: string | null) => (key === requestId ? made.value : null);
  return {
    saveAsync: async () => made,
    getAsync: find,
    removeAsync: find,
    consumeAsync: find,
  };
}

function serviceProvider(connection: SsoConnection, ctx: SsoContext, requestId: string): SAML {
  const { saml } = connection;
  if (!saml) throw new Error('sso: the connection has no SAML settings');
  const us = entityId(connection.id, ctx);
  return new SAML({
    idpCert: saml.certificates,
    idpIssuer: saml.entityId,
    entryPoint: saml.ssoUrl,
    issuer: us,
    audience: us,
    callbackUrl: acsUrl(ctx),
    wantAssertionsSigned: true,
    // Most identity providers sign the assertion only.
    wantAuthnResponseSigned: false,
    acceptedClockSkewMs: SAML_CLOCK_SKEW_MS,
    validateInResponseTo: ValidateInResponseTo.always,
    cacheProvider: onlyRequest(requestId),
    generateUniqueId: () => requestId,
    // ./replay.ts, which writes with the sign-in.
    rejectReplayedAssertions: false,
    // Else the library asks for a password sign-in, and a provider that used another way refuses.
    disableRequestedAuthnContext: true,
  });
}

const invalid = (reason: string, code: SsoRefusalCode = 'sso_response_invalid') =>
  new SsoRefused(code, { cause: new Error(reason) });

/** The refusal of an answer the library refuses. Only the code depends on the library's words. */
function refusalOf(cause: unknown): SsoRefused {
  const reason = cause instanceof Error ? cause.message : '';
  if (/No decryption key/.test(reason)) {
    return invalid('turn assertion encryption off at the identity provider', 'saml_encrypted');
  }
  const code = /InResponseTo/.test(reason) ? 'saml_unsolicited' : 'sso_response_invalid';
  return new SsoRefused(code, { cause });
}

/** The algorithms of XML signatures built on SHA-1, for the signature and for the digest. */
const SHA1 = /http:\/\/www\.w3\.org\/2000\/09\/xmldsig#(?:rsa-|hmac-)?sha1\b/;

/**
 * Whether the answer names SHA-1. The library verifies such a signature and does not say which
 * algorithm it used, so the names are looked for in the whole text: an attribute has the value it was
 * verified with only when the text holds it, letter by letter or as character references. What
 * a signature does not cover may name it too, and is refused as well.
 */
function namesSha1(xml: string): boolean {
  const plain = xml.replace(/&#(?:x([0-9a-f]+)|([0-9]+));/gi, (_, hex?: string, dec?: string) => {
    const code = hex === undefined ? Number(dec) : Number.parseInt(hex, 16);
    // Only the characters of an algorithm's name matter here.
    return code < 0x80 ? String.fromCharCode(code) : ' ';
  });
  return SHA1.test(plain);
}

/** What we read of the assertion as the library parsed it. */
interface ParsedAssertion {
  $?: { ID?: string };
  Subject?: {
    NameID?: { _?: string }[];
    SubjectConfirmation?: {
      $?: { Method?: string };
      SubjectConfirmationData?: {
        $?: {
          Recipient?: string;
          InResponseTo?: string;
          NotBefore?: string;
          NotOnOrAfter?: string;
        };
      }[];
    }[];
  }[];
}

const verified = (profile: Profile): ParsedAssertion | undefined =>
  profile.getAssertion?.().Assertion as ParsedAssertion | undefined;

/**
 * The verified assertion when it was made for this sign-in: a bearer confirmation names our ACS and
 * our request and is valid now. A time that is missing or unreadable is no valid one.
 */
function deliveredTo(acs: string, requestId: string, profile: Profile): Assertion {
  const assertion = verified(profile);
  const id = assertion?.$?.ID;
  if (!id) throw invalid('the assertion has no ID');
  const here = (assertion.Subject?.[0]?.SubjectConfirmation ?? [])
    .filter((confirmation) => confirmation.$?.Method === BEARER)
    .flatMap((confirmation) => confirmation.SubjectConfirmationData?.[0]?.$ ?? [])
    .filter((data) => data.Recipient === acs);
  if (here.length === 0) throw invalid('no bearer confirmation has our address as its Recipient');
  const ours = here.filter((data) => data.InResponseTo === requestId);
  if (ours.length === 0) {
    throw invalid('no bearer confirmation has our request as its InResponseTo', 'saml_unsolicited');
  }
  const now = Date.now();
  const ends = ours
    .filter(
      ({ NotBefore }) =>
        NotBefore === undefined || Date.parse(NotBefore) <= now + SAML_CLOCK_SKEW_MS,
    )
    .map(({ NotOnOrAfter }) => Date.parse(NotOnOrAfter ?? ''))
    .filter((end) => end > now - SAML_CLOCK_SKEW_MS);
  if (ends.length === 0) throw invalid('no bearer confirmation is valid now');
  return { id, notOnOrAfter: new Date(Math.max(...ends)) };
}

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** The claims under the names the connection takes them from. */
function claimsOf(map: ClaimMap, profile: Profile, assertion: Assertion): SsoClaims {
  const attributes = new Map(Object.entries(profile.attributes ?? {}));
  // Not `profile.nameID`: without a NameID the library puts an attribute of that name there.
  const subject = textOf(verified(profile)?.Subject?.[0]?.NameID?.[0]?._) ?? '';
  const email = attributes.get(map.email ?? 'email');
  const name = textOf(attributes.get(map.name ?? 'name'));
  const listed = attributes.get(map.groups ?? 'groups');
  const groups = (Array.isArray(listed) ? listed : [listed]).filter(
    (group): group is string => typeof group === 'string',
  );
  return {
    subject,
    // We ask for the address as the NameID; only a connection that names an attribute insists on it.
    email: email === undefined && map.email === undefined ? subject : (textOf(email) ?? ''),
    // The company's own identity provider signed it, with a certificate its administrator stored.
    emailProven: true,
    ...(name === undefined ? {} : { name }),
    ...(groups.length === 0 ? {} : { groups }),
    assertion,
  };
}

export const samlProtocol: SsoProtocol = {
  async start(connection, ctx) {
    // An XML id does not begin with a digit.
    const requestId = `_${randomBytes(20).toString('hex')}`;
    const state = randomBytes(32).toString('base64url');
    const url = await serviceProvider(connection, ctx, requestId).getAuthorizeUrlAsync(state, {});
    return { url, state: { state, requestId } };
  },

  async finish(connection, input, flow, ctx) {
    const { state, requestId } = flow;
    if (!requestId || input.get('RelayState') !== state) throw new SsoRefused('sso_state_invalid');
    const SAMLResponse = input.get('SAMLResponse') ?? '';
    // Decoded as the library decodes it.
    const xml = Buffer.from(SAMLResponse, 'base64').toString('utf8');
    if (xml.split('<').length > SAML_MAX_TAGS) {
      throw invalid('the answer has too many elements');
    }
    let profile: Profile | null;
    try {
      const saml = serviceProvider(connection, ctx, requestId);
      ({ profile } = await saml.validatePostResponseAsync({ SAMLResponse }));
    } catch (cause) {
      throw refusalOf(cause);
    }
    if (!profile) throw invalid('the answer signs nobody in');
    if (namesSha1(xml)) {
      throw invalid('choose SHA-256 at the identity provider, not SHA-1', 'saml_weak_signature');
    }
    const assertion = deliveredTo(acsUrl(ctx), requestId, profile);
    return claimsOf(connection.claimMap, profile, assertion);
  },
};
