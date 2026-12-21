// tools/idp-mock/saml.mjs: the SAML 2.0 identity provider of the stand-in (docs/design/part-12.md
// sections 2.16 and 8), as pure functions with no HTTP. T12ES02 mounts it behind the stand-in's
// endpoints; the library facts test (packages/server/test/sso/sso-library-facts.test.ts) calls it
// directly.
//
// `buildSamlResponse(input, { fault })` answers a `samlp:Response` whose one assertion is signed
// with the test key of `fixtures/` (xml-crypto, RSA-SHA256, exclusive c14n, an enveloped signature
// whose one reference is the assertion's ID), the base64 form an HTTP-POST binding carries, and the
// PEM certificate to configure on the service provider's side. Faults:
//   unsigned   the assertion carries no signature
//   wrapped    signature wrapping (XSW): the assertion first under the Response is unsigned and
//              names another NameID; it carries the original signature, and the original signed
//              assertion sits inside that signature's ds:Object. The signature itself is valid,
//              so a reader that checks "some valid signature" and then takes the first assertion
//              is fooled.
//   expired    NotOnOrAfter (Conditions and SubjectConfirmationData) an hour in the past
//   audience   the Audience is another service provider's
//   recipient  the Response's Destination and the SubjectConfirmationData's Recipient are another
//              service provider's assertion consumer service
//   encrypted  an EncryptedAssertion stands where the assertion was (it does not decrypt)
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { SignedXml } from 'xml-crypto';

export const SAML_FAULTS = Object.freeze([
  'unsigned',
  'wrapped',
  'expired',
  'audience',
  'recipient',
  'encrypted',
]);

/** The attacker's NameID of the `wrapped` fault. */
export const WRAPPED_NAME_ID = 'attacker@evil.example.test';
/** The service provider named by the `audience` and `recipient` faults. */
export const OTHER_SP = 'https://another-sp.example.test';

const NS = {
  samlp: 'urn:oasis:names:tc:SAML:2.0:protocol',
  saml: 'urn:oasis:names:tc:SAML:2.0:assertion',
  ds: 'http://www.w3.org/2000/09/xmldsig#',
  xenc: 'http://www.w3.org/2001/04/xmlenc#',
  xs: 'http://www.w3.org/2001/XMLSchema',
  xsi: 'http://www.w3.org/2001/XMLSchema-instance',
};
const RSA_SHA256 = 'http://www.w3.org/2001/04/xmldsig-more#rsa-sha256';
const SHA256 = 'http://www.w3.org/2001/04/xmlenc#sha256';
const EXC_C14N = 'http://www.w3.org/2001/10/xml-exc-c14n#';
const ENVELOPED = 'http://www.w3.org/2000/09/xmldsig#enveloped-signature';
const EMAIL_FORMAT = 'urn:oasis:names:tc:SAML:1.1:nameid-format:emailAddress';
const BEARER = 'urn:oasis:names:tc:SAML:2.0:cm:bearer';

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
let credentials;

/**
 * The fixed test-only signing pair (`fixtures/README.md`: a test key, not a secret):
 * `{ privateKey, certificate }`, both PEM.
 */
export function samlTestCredentials() {
  credentials ??= Object.freeze({
    privateKey: fixture('saml-key.pem'),
    certificate: fixture('saml-cert.pem'),
  });
  return credentials;
}

/** A SAML ID: an NCName (it must not start with a digit), 160 random bits. */
export function samlId() {
  return `_${randomBytes(20).toString('hex')}`;
}

const esc = (value) =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const instant = (value) => new Date(value).toISOString();

function attributeXml(attributes) {
  const entries = Object.entries(attributes ?? {});
  if (entries.length === 0) return '';
  const items = entries
    .map(([name, value]) => {
      const values = (Array.isArray(value) ? value : [value])
        .map((v) => `<saml:AttributeValue xsi:type="xs:string">${esc(v)}</saml:AttributeValue>`)
        .join('');
      return `<saml:Attribute Name="${esc(name)}" NameFormat="urn:oasis:names:tc:SAML:2.0:attrname-format:basic">${values}</saml:Attribute>`;
    })
    .join('');
  return `<saml:AttributeStatement>${items}</saml:AttributeStatement>`;
}

function assertionXml(a) {
  const inResponseTo = a.inResponseTo ? ` InResponseTo="${esc(a.inResponseTo)}"` : '';
  return (
    `<saml:Assertion xmlns:saml="${NS.saml}" xmlns:xs="${NS.xs}" xmlns:xsi="${NS.xsi}" ` +
    `ID="${esc(a.assertionId)}" Version="2.0" IssueInstant="${instant(a.issueInstant)}">` +
    `<saml:Issuer>${esc(a.idpEntityId)}</saml:Issuer>` +
    '<saml:Subject>' +
    `<saml:NameID Format="${EMAIL_FORMAT}">${esc(a.nameId)}</saml:NameID>` +
    `<saml:SubjectConfirmation Method="${BEARER}">` +
    `<saml:SubjectConfirmationData${inResponseTo} NotOnOrAfter="${instant(a.notOnOrAfter)}" ` +
    `Recipient="${esc(a.recipient)}"/>` +
    '</saml:SubjectConfirmation>' +
    '</saml:Subject>' +
    `<saml:Conditions NotBefore="${instant(a.notBefore)}" NotOnOrAfter="${instant(a.notOnOrAfter)}">` +
    `<saml:AudienceRestriction><saml:Audience>${esc(a.audience)}</saml:Audience></saml:AudienceRestriction>` +
    '</saml:Conditions>' +
    `<saml:AuthnStatement AuthnInstant="${instant(a.issueInstant)}" SessionIndex="${esc(a.sessionIndex)}">` +
    '<saml:AuthnContext><saml:AuthnContextClassRef>' +
    'urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport' +
    '</saml:AuthnContextClassRef></saml:AuthnContext>' +
    '</saml:AuthnStatement>' +
    attributeXml(a.attributes) +
    '</saml:Assertion>'
  );
}

/** Signs a standalone assertion: one enveloped RSA-SHA256 signature, placed after its Issuer. */
export function signAssertion(xml, { privateKey, certificate } = samlTestCredentials()) {
  const sig = new SignedXml({
    privateKey,
    publicCert: certificate,
    signatureAlgorithm: RSA_SHA256,
    canonicalizationAlgorithm: EXC_C14N,
  });
  sig.addReference({
    xpath: "/*[local-name(.)='Assertion']",
    transforms: [ENVELOPED, EXC_C14N],
    digestAlgorithm: SHA256,
  });
  sig.computeSignature(xml, {
    prefix: 'ds',
    location: {
      reference: "/*[local-name(.)='Assertion']/*[local-name(.)='Issuer']",
      action: 'after',
    },
  });
  return sig.getSignedXml();
}

/**
 * The `wrapped` fault from a signed assertion: an unsigned copy with another ID and NameID takes
 * the original signature (moved after its Issuer), and the original assertion, its signature
 * removed, goes into a ds:Object of that signature. The signature's one reference still names the
 * original's ID, whose digest is unchanged (the enveloped transform removed the signature anyway).
 */
function wrapAssertion(signedXml, evilId) {
  // xml-crypto wrote exactly one `<ds:Signature xmlns:ds=...>...</ds:Signature>` into the assertion.
  const found = /<ds:Signature\b[\s\S]*<\/ds:Signature>/.exec(signedXml);
  if (!found) throw new Error('the signed assertion has no ds:Signature');
  const signature = found[0];
  const original = signedXml.replace(signature, '');
  const evil = original
    .replace(/ ID="[^"]*"/, ` ID="${evilId}"`)
    .replace(/(<saml:NameID\b[^>]*>)[^<]*(<\/saml:NameID>)/, `$1${esc(WRAPPED_NAME_ID)}$2`);
  const wrappingSignature = signature.replace(
    /<\/ds:Signature>$/,
    `<ds:Object>${original}</ds:Object></ds:Signature>`,
  );
  return evil.replace('</saml:Issuer>', `</saml:Issuer>${wrappingSignature}`);
}

function encryptedAssertionXml() {
  const junk = randomBytes(96).toString('base64');
  return (
    `<saml:EncryptedAssertion><xenc:EncryptedData xmlns:xenc="${NS.xenc}" ` +
    `Type="http://www.w3.org/2001/04/xmlenc#Element">` +
    '<xenc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/>' +
    `<xenc:CipherData><xenc:CipherValue>${junk}</xenc:CipherValue></xenc:CipherData>` +
    '</xenc:EncryptedData></saml:EncryptedAssertion>'
  );
}

/**
 * Builds a SAML 2.0 Response for an HTTP-POST binding.
 *
 * input: `{ idpEntityId, audience, destination (the ACS URL), inResponseTo?, nameId, attributes?,
 * notBefore?, notOnOrAfter?, assertionId?, issueInstant?, responseId?, sessionIndex? }`; times are
 * Dates, ISO strings or epoch milliseconds (default: issued now, valid from a minute ago for five
 * minutes). options: `{ fault?, credentials? }`, `fault` one of SAML_FAULTS.
 *
 * Answers `{ xml, base64, assertionId, responseId, certificate }`; `assertionId` is the signed
 * assertion's ID (with `wrapped`, the ID of the assertion the signature covers).
 */
export function buildSamlResponse(input, options = {}) {
  const { fault, credentials: keys = samlTestCredentials() } = options;
  if (fault !== undefined && !SAML_FAULTS.includes(fault)) {
    throw new Error(`fault is one of ${SAML_FAULTS.join(', ')}`);
  }
  for (const key of ['idpEntityId', 'audience', 'destination', 'nameId']) {
    if (typeof input?.[key] !== 'string' || input[key] === '')
      throw new Error(`${key} is required`);
  }
  const now = Date.now();
  const assertionId = input.assertionId ?? samlId();
  const responseId = input.responseId ?? samlId();
  let issueInstant = input.issueInstant ?? now;
  let notBefore = input.notBefore ?? now - 60_000;
  let notOnOrAfter = input.notOnOrAfter ?? now + 5 * 60_000;
  if (fault === 'expired') {
    issueInstant = now - 2 * 3_600_000;
    notBefore = now - 2 * 3_600_000;
    notOnOrAfter = now - 3_600_000;
  }
  const destination = fault === 'recipient' ? `${OTHER_SP}/acs` : input.destination;
  const assertion = {
    ...input,
    assertionId,
    issueInstant,
    notBefore,
    notOnOrAfter,
    recipient: destination,
    audience: fault === 'audience' ? `${OTHER_SP}/metadata` : input.audience,
    sessionIndex: input.sessionIndex ?? samlId(),
  };

  let assertionPart;
  if (fault === 'encrypted') {
    assertionPart = encryptedAssertionXml();
  } else if (fault === 'unsigned') {
    assertionPart = assertionXml(assertion);
  } else {
    const signed = signAssertion(assertionXml(assertion), keys);
    assertionPart = fault === 'wrapped' ? wrapAssertion(signed, samlId()) : signed;
  }

  const inResponseTo = input.inResponseTo ? ` InResponseTo="${esc(input.inResponseTo)}"` : '';
  const xml =
    `<samlp:Response xmlns:samlp="${NS.samlp}" xmlns:saml="${NS.saml}" ID="${esc(responseId)}" ` +
    `Version="2.0" IssueInstant="${instant(issueInstant)}" Destination="${esc(destination)}"${inResponseTo}>` +
    `<saml:Issuer>${esc(input.idpEntityId)}</saml:Issuer>` +
    '<samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status>' +
    assertionPart +
    '</samlp:Response>';
  return {
    xml,
    base64: Buffer.from(xml, 'utf8').toString('base64'),
    assertionId,
    responseId,
    certificate: keys.certificate,
  };
}
