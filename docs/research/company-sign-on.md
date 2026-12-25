# Company sign-on: the library facts S1 to S12

Step T12ES01 (`docs/design/part-12.md` sections 2.16 and 9.1). Each fact was proved by one case of
`packages/server/test/sso/sso-library-facts.test.ts` (S1 to S10, S12; about 3 s) or
`packages/server/test/sso/sso-library-facts.slow.test.ts` (S11; run with `ERP_SLOW_TESTS=1`),
against the real libraries. Nothing of either library is mocked. OIDC runs against the Google shape
of `tools/idp-mock` (`startIdpMock({ port: 0 })`, issuer `<url>/google`, its `/control/next`
faults); SAML runs against `tools/idp-mock/saml.mjs`, which signs assertions with the test key of
`tools/idp-mock/fixtures/` (xml-crypto, RSA-SHA256, exclusive c14n).

Installed (catalog, exact): `openid-client` 6.9.1 (brings `oauth4webapi` 3.8.9 and `jose` 6.3.0),
`@node-saml/node-saml` 5.2.0 (brings `xml-crypto` 6.4.0, `@xmldom/xmldom` 0.8.15, `xpath`,
`xml-encryption` 3.1.0, `xml2js` 0.6.2 with `sax` held at 1.4.1, `xmlbuilder`), and `xml-crypto`
6.4.0 for the stand-in. `openid-client` and `@node-saml/node-saml` are dependencies of
`packages/server`; all three are root development dependencies for `tools/idp-mock`.

## Facts

| # | Result | Evidence | Fallback taken |
| --- | --- | --- | --- |
| S1 | holds | `discovery(new URL('<url>/google'), clientId, undefined, ClientSecretPost(secret), { execute: [allowInsecureRequests, enableNonRepudiationChecks], [customFetch]: f })` reads the stand-in's metadata (issuer and token endpoint as served). `buildAuthorizationUrl` gives the authorize address with `client_id`, `response_type=code`, `code_challenge_method=S256`, the `code_challenge` of `calculatePKCECodeChallenge(randomPKCECodeVerifier())`, the `nonce` and the `state`. `authorizationCodeGrant` refuses a callback whose `state` differs from `expectedState` (both ways round; cause `unexpected "state" response parameter value`). With the global `fetch` replaced by one that fails, a whole sign-in (discovery, token, key set) succeeds and every request went through `f` | — |
| S2 | holds | With `enableNonRepudiationChecks` on the configuration, `authorizationCodeGrant(..., { pkceCodeVerifier, expectedNonce, expectedState, idTokenExpected: true })` refuses each stand-in fault for its own reason: `audience` (`"aud"`), `issuer` (`"iss"`), `nonce` (`"nonce"`), `expired` (`"exp"`), `signature` (signature check against `/google/jwks`). Without that option the library does not check the ID token signature (OIDC Core 3.1.3.7: a token from the token endpoint over TLS) and the `signature` fault signs in; the option is therefore part of the configuration | — |
| S3 | holds | `tokens.claims()` returns `sub` and `email` (and `email_verified`, `iss`, `aud`) of the validated ID token | — |
| S4 | holds | `new SAML({ idpCert, idpIssuer, issuer, audience, callbackUrl, wantAssertionsSigned: true, wantAuthnResponseSigned: false, ... }).validatePostResponseAsync({ SAMLResponse })` validates the signed assertion and returns `profile.nameID`, `profile.nameIDFormat`, `profile.issuer` and `profile.attributes` (multi-valued attributes as arrays); a response signed by another key is refused (`Invalid signature`) | — |
| S5 | holds | An unsigned assertion is refused (`Invalid signature`). The `wrapped` response (XSW: the Response's only assertion is unsigned, names `attacker@evil.example.test` and carries the original signature, whose `ds:Object` holds the original signed assertion; a bare xml-crypto `checkSignature` of that signature is `true`) is refused: `Invalid signature: Referenced node does not refer to its parent element` | — |
| S6 | holds | An assertion for another service provider's `Audience` is refused (`SAML assertion audience mismatch`) | — |
| S7 | fails | node-saml 5.2.0 only writes a debug line (`NODE_DEBUG=node-saml`, "the next major version rejects it") for a `SubjectConfirmationData Recipient` or a signed Response `Destination` that is not `callbackUrl`, and accepts the response (its README says the same). The fallback's precondition holds: `profile.getAssertionXml()` is the assertion the signature covers (its root `ID` is the signed one), and its `Recipient` is readable (another SP's ACS for the fault, ours for a correct response) | our own check after the library: the bearer `SubjectConfirmationData Recipient` of the verified assertion (`profile.getAssertionXml()`) must equal our ACS URL, else refuse |
| S8 | holds | An assertion whose `NotOnOrAfter` (Conditions and SubjectConfirmationData) is an hour past is refused (`No valid subject confirmation found among those available in the SAML assertion`; the Conditions check would refuse next) | — |
| S9 | holds | Without `privateKey`, `getAuthorizeUrlAsync(relayState, undefined, {})` returns a redirect URL with `SAMLRequest` and no `Signature`/`SigAlg`; the deflated request carries `AssertionConsumerServiceURL` = `callbackUrl`. With `validateInResponseTo: 'always'` and our own `cacheProvider` (`saveAsync`, `getAsync`, `removeAsync`, `consumeAsync`), the request id is saved in our store, a response answering it validates (`profile.inResponseTo`) and consumes it; the same id again and an id we never issued are refused (`InResponseTo is not valid`) | — |
| S10 | holds | The profile has no `ID` field, but `profile.getAssertionXml()` (the verified assertion) has the assertion `ID` as its root attribute, equal to the signed one. The library's own replay option (`rejectReplayedAssertions: true`, needs `cacheProvider.saveIfAbsentAsync`) keys it as `JSON.stringify(['assertion', issuer, ID])` and refuses the second copy (`has already been received`) | — |
| S11 | holds | An entry importing both libraries, bundled with esbuild with the options of `tools/build/functions.mjs` (`bundle`, `platform: 'node'`, `target: 'node22'`, `format: 'esm'`, `ignoreAnnotations`, its banner, `external: FUNCTION_EXTERNALS` = `[]`), runs with `node` 22 from a folder without `node_modules`: PKCE URL built, a signed assertion validated, an AuthnRequest URL built, the `wrapped` response refused. The metafile shows `openid-client`, `@node-saml/node-saml` and `xml-crypto` inlined | — |
| S12 | holds | `license` of the installed `package.json`: `openid-client` MIT, `@node-saml/node-saml` MIT, `xml-crypto` MIT; `pnpm check:licences` accepts every package they bring (`oauth4webapi`, `jose`, `@xmldom/xmldom`, `xpath`, `xml-encryption`, `xml2js`, `xmlbuilder`: MIT; `sax` 1.4.1: ISC, held by an override because 1.4.3 and later are BlueOak-1.0.0) | — |

## Options

What T12ES06a to T12ES08 build against (all proven above).

OIDC, `import * as client from 'openid-client'`:

- `client.discovery(issuerUrl, clientId, undefined, client.ClientSecretPost(secret), { [client.customFetch]: gateFetch, execute: [client.enableNonRepudiationChecks] })`;
  the tests add `client.allowInsecureRequests` to `execute` for the http stand-in only (never in
  product code). The `customFetch` given to `discovery` is kept on the `Configuration` for every
  later request; it is called as `(url: string, { method, headers, body, redirect, signal })` and
  must return a Fetch `Response`, so `gateFetch` wraps `egress()` of
  `packages/server/src/adapters/egress.ts`.
- `client.enableNonRepudiationChecks` is required: without it an ID token signature is not checked
  (S2).
- Start: `client.randomPKCECodeVerifier()`, `client.calculatePKCECodeChallenge(verifier)`,
  `client.randomNonce()`, `client.randomState()`, then
  `client.buildAuthorizationUrl(config, { redirect_uri, scope: 'openid email', code_challenge, code_challenge_method: 'S256', nonce, state })`.
  Keep `verifier`, `nonce` and `state` server-side for the callback.
- Finish: `client.authorizationCodeGrant(config, callbackUrl, { pkceCodeVerifier, expectedNonce, expectedState, idTokenExpected: true })`,
  then `tokens.claims()` for `sub`, `email`, `email_verified`. A refusal throws `ClientError`
  (`message` "invalid response encountered", the reason in `cause.message`, `code` e.g.
  `OAUTH_INVALID_RESPONSE`) or `ResponseBodyError` / `AuthorizationResponseError` for an error from
  the provider.
- `config.serverMetadata()` exposes the discovered metadata (issuer, endpoints).

SAML, `import { SAML } from '@node-saml/node-saml'` (one instance per connection):

- Constructor: `idpCert` (the PEM certificate the tenant pastes, or a list for rotation),
  `idpIssuer` (the IdP entity id), `issuer` (our SP entity id), `audience` (our SP entity id;
  the default is `issuer`), `callbackUrl` (our ACS URL; the AuthnRequest's
  `AssertionConsumerServiceURL`), `entryPoint` (the IdP's SSO URL), `wantAssertionsSigned: true`,
  `wantAuthnResponseSigned: false` (most IdPs sign only the assertion; the default `true` refuses
  them), `validateInResponseTo: 'always'`, `cacheProvider` (ours), `rejectReplayedAssertions: true`
  (with `cacheProvider.saveIfAbsentAsync`). No `privateKey`, `decryptionPvk` or `publicCert`:
  requests go unsigned and an `EncryptedAssertion` is refused (`No decryption key for encrypted
  SAML response`).
- `cacheProvider`: `saveAsync(key, value)`, `getAsync(key)`, `removeAsync(key)`, `consumeAsync(key)`
  (atomic take of a request id) and `saveIfAbsentAsync(key, value, expiresAtMs)` (atomic insert
  for the assertion replay key `JSON.stringify(['assertion', issuer, ID])`). Backed by our own
  tables in T12ES03.
- Start: `await saml.getAuthorizeUrlAsync(relayState, undefined, {})` (HTTP-Redirect binding; the
  request id goes to `cacheProvider.saveAsync`).
- Finish: `await saml.validatePostResponseAsync({ SAMLResponse })` returns
  `{ profile, loggedOut }`; read `profile.nameID`, `profile.nameIDFormat`, `profile.issuer`,
  `profile.attributes`, `profile.inResponseTo`, and `profile.getAssertionXml()` (the verified
  assertion XML: its root `ID` for our replay table, its `Recipient` for the S7 check).
- Debug lines of the library (wrong Recipient or Destination, defaults it will change) appear only
  under `NODE_DEBUG=node-saml`.

Stand-in, `tools/idp-mock/saml.mjs`: `buildSamlResponse({ idpEntityId, audience, destination, inResponseTo?, nameId, attributes?, notBefore?, notOnOrAfter?, assertionId?, issueInstant?, responseId?, sessionIndex? }, { fault? })`
returns `{ xml, base64, assertionId, responseId, certificate }`; `fault` is one of `SAML_FAULTS`
(`unsigned`, `wrapped`, `expired`, `audience`, `recipient`, `encrypted`); `samlTestCredentials()`,
`signAssertion(xml)`, `samlId()`, `WRAPPED_NAME_ID`, `OTHER_SP`.

## Fallbacks

- S7 fails; the fallback taken is our own check after the library: after
  `validatePostResponseAsync` succeeds, read the bearer `SubjectConfirmationData` of
  `profile.getAssertionXml()` (the XML the signature covers, never the raw response) and refuse
  unless its `Recipient` equals the connection's ACS URL. The Response's `Destination` is not
  signed when only the assertion is signed, so it is not trusted. Never read it (or anything else)
  from `profile.getSamlResponseXml()`: node-saml 5.2.0 returns there the response as received,
  "which may include material no signature covered", warns not to treat it as authenticated, and
  removes the accessor in its next major version (`lib/saml.js`); the `Recipient` of the verified
  assertion is the check. node-saml's next major version makes this check its own; the step that
  upgrades removes ours.
- Not taken (every other fact holds), recorded for a later upgrade that breaks one: S1 to S3,
  `oauth4webapi` (the base of `openid-client`, MIT) directly; S2 also our own check after the
  library with `jose` (`jwtVerify` against the issuer's key set, audience, issuer, nonce, expiry);
  S4 to S8, our own check after the library (xml-crypto `SignedXml` over exactly one assertion
  whose ID is the signed reference, then audience, recipient and validity read from that
  assertion); S9 and S10, our own check on the parsed, validated XML; S11, the library left
  external in the bundle through `FUNCTION_EXTERNALS` of `tools/build/functions.mjs` (with its
  DECISIONS line); S12, report it (a licence outside rule 14 is never used).

## Sources

- npm README of each installed package, read from the installed package (the README the npm
  registry publishes): `node_modules/openid-client/README.md` (6.9.1),
  `node_modules/@node-saml/node-saml/README.md` (5.2.0; its sections on `callbackUrl` and the next
  major version's Recipient and Destination checks, `wantAuthnResponseSigned`, `getAssertionXml`),
  `node_modules/xml-crypto/README.md` (6.4.0).
- The type declarations shipped with the packages: `openid-client/build/index.d.ts`
  (`discovery`, `DiscoveryRequestOptions.execute`, `customFetch`, `allowInsecureRequests`,
  `enableNonRepudiationChecks`, `authorizationCodeGrant` checks), `@node-saml/node-saml/lib/types.d.ts`
  (`SamlOptions`, `CacheProvider`, `Profile`) and `xml-crypto/lib/signed-xml.d.ts`; and the
  library code where behaviour mattered (`@node-saml/node-saml/lib/saml.js`
  `validatePostResponseAsync`, `processValidlySignedAssertionAsync`; `lib/xml.js`
  `getVerifiedXml`).
- GitHub through `gh api` (`repos/panva/openid-client`, `repos/node-saml/node-saml`,
  `repos/node-saml/xml-crypto`) was refused in this session (repository access not enabled); no
  other host is reachable. The stand-in tests are the proof; `docs/HUMAN_TODO.md` 9.T12E-1 asks
  for a check against the online documentation.

## E1

Vendor check E1 of `docs/OPEN_QUESTIONS.md`, the company sign-on and provisioning half (F12): are SSO
(SAML and OpenID Connect) and SCIM at the quality enterprise buyers expect possible without a hosted
vendor? Answer as built: yes against the stand-ins, with no vendor bought; not yet proven against a
real identity provider or directory.

- **Sign-on.** Not through Better Auth's plugin and not through a hosted vendor: a flow of our own on
  `openid-client` and `@node-saml/node-saml` behind `SsoProtocol` (design 2.16 has the reasons), ending
  in the platform's own session. WorkOS stays the fallback behind the same interface.
- **Provisioning.** A SCIM 2.0 server of our own (`packages/server/src/scim/`); no package fitted.
- **What holds.** Facts S1 to S6 and S8 to S12 above.
- **Fallbacks taken.** S7 only: node-saml accepts another `Recipient`, so we check it ourselves on the
  verified assertion.
- **Not run.** The live OpenID Connect check against Entra ID and Okta (`pnpm test:live sso`, six cases
  skipped), a sign-in by hand through each and through SAML, and the directory's own requests: the SCIM
  requests of Entra ID and Okta were written from memory, and the library options were not compared with
  the online documentation (`docs/HUMAN_TODO.md` 9.T12E-1 to 9.T12E-3).
