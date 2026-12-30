// The attack cases of track TIMPVH (autobuild/SPEC.md, Q40.229) as plain data: what each later step
// must prove about hosts and clients that belong to a customer. A case is written as a test, its id
// first in the test's name, in the step that makes it pass, and lands there green; none is
// committed red, skipped or weakened.

export interface AccountCase {
  /** `H` hosts, `O` OAuth, `K` a client per connection, `V` platform values, `B` token bodies, `P` operations. */
  id: string;
  /** The step whose tests hold the case. */
  step: string;
  text: string;
}

const of = (step: string, cases: Readonly<Record<string, string>>): AccountCase[] =>
  Object.entries(cases).map(([id, text]) => ({ id, step, text }));

export const ACCOUNT_CASES: readonly AccountCase[] = [
  ...of('TIMPVHS02', {
    H01: 'Each choice gives its listed hosts; the policy is the `api` host only, port 443.',
    H02: 'A good name gives the name plus the ending; the fixed `oauth` host is given, and without one it is the `api` host.',
    H03: 'A dot in a name is refused, except before a listed second part.',
    H04: 'A slash and a backslash in a name are refused.',
    H05: '`@`, `#` and `?` in a name are refused.',
    H06: 'A port and a trailing dot are refused.',
    H07: '`%2e`, U+FF0E, U+3002 and U+00AD in a name are refused.',
    H08: 'Punycode and letters outside ASCII are refused.',
    H09: 'Capitals, white space, a tab, a line break, control characters, `_`, `{{secret:` and a hyphen first or last are refused.',
    H10: 'An empty name and one of 64 characters are refused, one of 63 is accepted, a host over 253 characters is refused.',
    H11: 'A choice outside the list, `__proto__`, `constructor` and `toString` are refused.',
    H12: 'Refused definitions: a wildcard, a bare domain, a missing setting, a setting that is not required.',
    H13: 'Refused definitions: both or neither of `choices` and `label`, options that differ from the keys, equal `api` hosts, a host that is no full name, a pattern that is too wide.',
    H14: 'Isolation: a row changed only in the database, also to a name that is none, with and without a secret box, answers `secrets_unavailable` and nothing is sent.',
    H15: 'A changed account setting asks for the secrets again.',
    H16: 'A changed `tenantId`, which moves no host, keeps the secrets.',
    H17: 'A host of the platform itself is refused for `api` and for `oauth`, under `settings.<setting>`.',
    H18: '`connections.types` and the staff list show account hosts as `{ fixed }`.',
    H19: '5,000 generated settings (seeded) give 0 hosts outside the constants through `accountHosts` and `policyFor`, with the pattern `.*` of a definition that is never registered; a sample written into the row of registered connectors sends nothing through `callConnector`.',
    H20: 'A blocked host is refused at create.',
    H21: 'An API call to the `oauth` host, or a redirect to it, is not sent.',
  }),
  ...of('TIMPVHS03', {
    O01: '`{oauth}` is the whole host of an OAuth URL, or the definition is refused.',
    O02: "The start and the finish go to the connection's own hosts, and the platform's client secret to no other.",
    O03: "The refresh and the revoke go to the connection's own hosts, and the platform's client secret to no other.",
    O04: 'The host changed between the start and the finish, or the second box of the state names no connection: `oauth_state_invalid`, and no token call.',
    O05: 'The host changed between the token answer and its storing: `oauth_state_invalid`, and nothing is stored.',
    O06: 'The host changed during a refresh: `oauth_refresh_busy` when an update moved the connection, `secrets_unavailable` with the lease given back when only its row was changed; nothing is stored in either, and the job does not throw.',
    O07: 'Isolation: a row changed only in the database after the sign-in answers `secrets_unavailable`.',
    O08: "Isolation: of two tenants with one vendor account neither reaches the other's token, state or lease.",
    O09: 'A moved connection loses its tokens and its OAuth row; a changed `tenantId` keeps them.',
    O10: '5,000 generated settings (seeded) over the four requests reach 0 hosts outside the constants.',
    O11: "Refused definitions: the platform's client at a sign-in host the tenant named, and `client_credentials` on account hosts with the platform's client.",
    O12: 'A connection removed and made again under its id with another connector (fixed hosts), between the start and the finish or while the token answer is on its way, then also with one of another flow: `oauth_state_invalid`, the second vendor gets nothing and nothing is stored.',
  }),
  ...of('TIMPVHS04a', {
    K01: 'Definitions that mix a client of the connection with one of the platform are refused.',
    K02: 'Each connection signs in with its own client.',
    K03: "The customer's client secret reaches that customer's host only, with `label` and with `choices`.",
    K04: 'A missing or blank client value: `oauth_not_configured`, with no call, no lease and no audit or outbox row.',
    K05: 'Giving or clearing a client value drops the token and the OAuth row.',
    K06: 'A wrong client secret corrected within 15 minutes of its refusal works at once.',
    K07: 'A client changed while the vendor answers: `oauth_refresh_busy`, and no token of the old client is kept. Changed between the first read and the claim: the refresh goes on with the new client. Changed between the refresh and the second read: `oauth_refresh_busy`, and no request to the API.',
    K08: 'Either client value echoed in an answer is cleaned.',
    K09: '`{{secret:clientSecret}}` and `{{secret:clientId}}` in a request are never filled.',
    K10: "The connector's own code never sees a kept client value.",
    K11: 'The refresh job leaves connectors with a client per connection out.',
    K12: 'Isolation: two tenants with one account name, with two clients and then with one, share no token and no lease.',
    K13: 'A token answer that repeats a secret of its exchange, plain or encoded: that scope is neither stored nor shown, all scopes go for a value with a space that stands in them joined, and an `error` that repeats one becomes `oauth_vendor_error`.',
  }),
  ...of('TIMPVHS04b', {
    V01: 'A platform value reaches the gate and no answer, log, record or list.',
    V02: "A missing platform value: `oauth_not_configured` before a refresh; the connector's own code never sees the value.",
    V03: "Refused definitions of platform values: with the `label` form or `fromSetting`, beside a fixed host that is no full name (a wildcard), a name that is taken or invalid, a variable that is not `OAUTH_*` or is the client's, an empty map, and beside a secret a person types other than the connection's own client.",
    V04: 'A setting that holds `{{` or `{secret:`, nested or in a name, is refused at create and update; changed only in the database, the call is refused before the refresh and before `build`.',
    V05: 'An input that holds `{{` or `{secret:`, nested, in a name or cut in two at any place, is refused before the refresh and before `build`; a cursor that ends in `}}` arrives unchanged.',
    V06: 'A connector without platform values behaves as today.',
  }),
  ...of('TIMPVHS05', {
    B01: 'Without the new members nothing changes.',
    B02: 'A token request goes out as JSON.',
    B03: 'A JSON token request with the client proof `basic`.',
    B04: 'The refresh and the revoke follow the same form.',
    B05: 'The default lifetime counts for a token with a refresh token, also for an `expires_in` that is no lifetime, and both new tokens are stored; a lifetime the vendor names wins.',
    B06: 'The default lifetime counts for a token without a refresh token, in both flows.',
    B07: 'Bad values of the two members are refused.',
  }),
  ...of('TIMPVHS06', {
    P01: 'A caller that is not listed: `invalid_input`, with nothing sent and no refresh.',
    P02: 'A listed caller may call the operation.',
    P03: "Every `import_*` operation lists exactly `['import']`.",
    P04: '`connections.types` leaves such operations out; the staff list shows them.',
    P05: 'Refused definitions of `sources`.',
    P06: 'The runner takes the `{ error }` that `readError` gives.',
    P07: "Anything else `readError` gives: today's code.",
    P08: 'The rows of data sources, which also call with `import`, open none of these operations.',
  }),
];
