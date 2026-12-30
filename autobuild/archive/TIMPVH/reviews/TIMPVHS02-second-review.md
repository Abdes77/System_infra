# TIMPVHS02, account hosts: independent security and isolation review

Read on the frozen copy `/tmp/claude-0/s/907884968384/scratchpad/s02-tree` (byte-equal to `8b1bb42b0`
for the nine files of the change, checked with `cmp`). Range `e8e04fc28..8b1bb42b0`. The other
review was not read. No suite, database, server or autobuild command was run; nothing was written
in the repository. Every "run" below is a pure node script in
`/tmp/claude-0/s/907884968384/scratchpad/s02-try/` (`a1.mjs` to `a6.mjs`), on Node 22.24 and again
on Node 24.24, importing `account.ts`, `registry.ts` and `packages/egress/src/{hosts,check}.ts` from
the copy (`@erp/config` stubbed to its feature-key list).

**Verdict: PASS.** I found no setting, choice, stored row or registered definition that brings a
request to a host outside the connector's constants, and none that opens another tenant's or
another connector's secrets. Three low findings (one a definition that is only reachable around the
compiler, one a test gap with a named living mutant, one an uneven rule) and three notes. None
blocks the step.

## Findings, worst first

### 1. Low: a `hosts` object of no known form is accepted and read as "from `baseUrl`"

- **Lines.** `registry.ts:185-199` (`defineConnector` checks each form only when its key is there;
  nothing refuses an object with none of the three), `registry.ts:365-369` (`hostsForm` ends in
  `return { form: 'fromSetting', … }` for everything that is neither `fixed` nor `account`).
- **How.** A definition whose `hosts` is `{}` or has a misspelled key (`{ acount: {…} }`), written
  in JavaScript or behind a cast, is registered. At run time it is `fromSetting`: when it also
  declares a `baseUrl` setting, the host is whatever URL the tenant types. A closed list that was
  meant becomes an open host. The same fall-through was there before the change (`hostOf` then read
  `baseUrl` for "not fixed"); the step states that `hostsForm` is "the one place that tells the
  forms apart", which holds for the compiler only.
- **Proof (run, `a5.mjs`).**
  `ACCEPTED hosts {} {"form":"fromSetting"} {} | host for a baseUrl: evil.example` and
  `ACCEPTED typo acount + baseUrl setting {"form":"fromSetting"} {} | host for a baseUrl: evil.example`.
  Beside it (`a2.mjs`): `hosts: { account: {…}, fixed: undefined }` is refused, but by the raw
  `Cannot read properties of undefined (reading 'length')` of line 185, not by "two forms".
- **Limits.** TypeScript refuses both literals; without a declared `baseUrl` setting every create is
  `invalid_setting` (closed); `connections.types` would answer an invalid `hosts: {}` (loud).
- **Smallest repair.** In `defineConnector`, before line 185: refuse unless `Object.keys(def.hosts)`
  is exactly one of `fixed`, `fromSetting`, `account` (and `fromSetting === 'baseUrl'`). In
  `hostsForm`, test `'fromSetting' in hosts` and throw a `TypeError` otherwise.
- **Test.** `registry` or `account.test.ts` H13: `defineConnector` with `hosts: {}`,
  `{ acount: … }` and `{ account: …, fixed: undefined }` (each `as never`) throws `/hosts/`, and
  `connectorTypes()` keeps its length.

### 2. Low: the last check of the finished hosts is proven for a typed name only (a mutant lives)

- **Lines.** `account.ts:101`, `return isExactHost(hosts.api) && isExactHost(hosts.oauth) ? hosts : null`.
- **How.** The brief's rule "the result is checked, whatever the pattern said" is tested through
  definitions whose constants are all good: the registered ones cannot be otherwise, and the
  unregistered ones of `account.test.ts` (`environment`, the two `WIDE`, `narrow`, `long`, `ghost`)
  have good choice hosts and no `label.oauth`. So nothing fails when the line is weakened to
  `return (form.choices !== undefined || isExactHost(hosts.api)) ? hosts : null`: no check of the
  `oauth` host at all, and no check of either host of a choice.
- **Proof (run, `a3.mjs`).** The mutant and the code agree on 1,000,000 generated and listed
  settings over the tests' own five unregistered forms (`where mutant differs …: 0`); on a form
  that never went through `defineConnector` the code answers `null null` and the mutant
  `{ api: 'evil.example/x', oauth: '*.vendor.example' }` and `{ api: 'acme.my…', oauth: 'evil.example#' }`.
- **Why it matters.** Today nothing: `defineConnector` checked the same constants. From S03 the
  platform's client secret is posted to `oauth`; the second line that the code has is not held by
  any test, so a later edit can drop it unseen.
- **Smallest repair.** No code. Two tests in `account.test.ts` (H01 or H13): an unregistered
  `choices` form with a bad `api` (`evil.example/x`, `*.vendor.example`, `Api.vendor.example`) and
  with a bad `oauth`, and an unregistered `label` form with `oauth: 'evil.example#'`: `accountHosts`
  throws `invalid_setting` and `policyFor` throws.
- **Also unproven, by the brief's own word:** "before the token refresh" (`call.ts:468`). Moving the
  line below step 1b lives until S03 has an OAuth connector with account hosts (case O07 must hold it).
- **Not a gap:** removing the URL round trip (`account.ts:61-65`) changes no answer. `a6.mjs`: of
  96,004 generated hosts that pass the part rules, the parser refuses or changes 0 (both Node
  versions). It is a belt, and no test can tell.

### 3. Low: with `choices`, the `api` host of one choice may be the sign-in host of another

- **Lines.** `account.ts:148-157` (only equal `api` hosts are refused) against `account.ts:80` and
  the DECISIONS line "the one name that would make the `api` host that sign-in host is refused".
- **How.** `choices: { a: { api: 'a.v.example', oauth: 'login.v.example' }, b: { api: 'login.v.example' } }`
  is registered; a connection of choice `b` sends its API calls, token included, to the host that
  signs choice `a` in. Both hosts are the connector's constants, so this is no way out of them; it
  is the case H21 and the one-host policy were written against, left open for a closed list.
- **Proof (run, `a2.mjs`).** `ACCEPTED choice api = other oauth`.
- **Smallest repair.** In `choicesIssue`: refuse an `api` host that is the `oauth` host of another
  choice whose `oauth` differs from its own `api`.
- **Test.** H13: `expectNo({ setting: 'region', choices: { eu, us: { api: eu.oauth } } }, /sign-in host/)`.

### Notes (no change asked)

- **The settings are read several times between check and use.** Create: `store.ts:416`, `420`,
  `423-424`, `455`. Call: `call.ts:452`, `498`, `604`, and `575` hands the row's own settings object
  to the connector's `build` in between. `a2.mjs`, with a getter that answers differently each time:
  `hostOf` gives `acme.my.v.example`, `policyFor` gives `other.my.v.example`. Not reachable: the
  settings are the parsed JSON of the request or of the `jsonb` column, plain data; and every read
  ends in `accountHostsOf`, so each answer is a host of the constants. A `build` that changed
  `conn.settings` could move the policy to another account of the same vendor after the box was
  opened; a connector's code is trusted. If wanted: `prepare` keeps the pair it computed and the
  policy is made from it.
- **An ending that is a public suffix passes** (`.co.uk`: `ACCEPTED`, as design 6.1's "two dots"
  allows), and so does a choice on a private name (`db.internal`), which the gate then refuses at
  create (`host_blocked`). Whether every name under an ending is the vendor's own is for the review
  of each vendor's definition; no code here can decide it.
- **`*` and the ending in `{ fixed }`** has the shape of the gate's wildcard, and real wildcards
  stand in the same list for `meta_messaging`. No code in `packages/` makes a policy from what the
  two list procedures answer (searched: `.hosts`, `'fixed' in`, `fromSetting`, `hostOf(`,
  `policyFor(`, `boxOwner(`, `openSecrets(`, `integration_connections`).

## What I tried that held

- **Hosts of my own, pattern `.*` and registered patterns** (`a1.mjs`, `a2.mjs`, `a4.mjs`): trailing
  dot, empty first part, `a..sandbox`, second part in capitals or unlisted, three parts, `xn--` in
  the first and in the second part, `XN--`, full-width and ideographic dot, soft hyphen, ZWJ, `ß`,
  combining mark, `%2E`, `\.`, `#`, `/..`, port, user info, tab, NUL and line breaks before and
  after, 64 and 254 characters, `0`, `00`, `1e3`, `0x7f`, `127`: each is refused or gives exactly
  `<typed text><ending>`. 400,000 generated names: 70,394 accepted, each ends with the ending, has
  the ending's parts plus one (or plus a listed second), holds only `a-z0-9.-`, and the gate's own
  `normalizePattern`, `hostMatches` and `new URL(…).hostname` give back the same text. No
  disagreement between `account.ts`, the URL parser and `packages/egress`.
- **Prototype and getter tricks.** A setting inherited from a prototype, a `String` object, an
  object with `toString`, an array: refused (`Object.hasOwn` and `typeof`). Choices `constructor`,
  `__proto__`, `toString`, `hasOwnProperty`, `us ` and `US`: refused. A JSON key `__proto__` is an
  own member and an unknown setting. A choices object with a null prototype or a getter behaves
  like a plain one.
- **Definitions.** Wildcards, single names, numeric last parts, `1.2.3.0x4`, OAuth with account
  hosts ("needs fixed hosts", as intended), an inherited `account` key, a second form beside
  `account`: refused. Patterns with look-arounds or, on Node 24, modifiers (`(?i:…)`, `(?s:…)`) are
  either refused or harmless, because the finished host decides (`Acme`, `acme\n`, `x@evil`, `a/`
  refused under each accepted pattern).
- **Stored rows (by trace).** One read per call (`call.ts:464`); `accountHostFits` (`449-457`)
  refuses before the refresh, before the box and for rows without a box; the policy (`604`) and the
  box owner (`498`) come from the same snapshot. Host column alone, setting alone, both, another
  connector: the box is sealed for id, connector, host and the whole settings (`store.ts:186-193`)
  under the tenant's key, so it opens nowhere else. A row tampered to another account and then
  updated by an administrator: `moved` or the re-seal under the lock (`store.ts:581-604`) ends in
  `secrets_required` or `secrets_unavailable` in every combination I traced (host only, setting
  only, both; with and without `settings` in the update). A changed definition (ending, choice
  host) makes old rows refuse; no secret follows to the new host.
- **Other readers.** `def.hosts` is read only in `registry.ts`; `row.host` only in `store.ts`,
  `call.ts`, `oauth/store.ts`. Data sources, import schedules, intake sources, inbox transport,
  calendars and `connections.test` all go through `callConnector`. `advertising/transport/connected.ts:212`
  opens boxes itself, only for its own fixed connectors. `openTokens` compares with `hostOf` for
  fixed and account hosts and never opens for `fromSetting`; `revokeTokens` and `refreshConnection`
  leave a connector without `oauth` alone.
- **Unnamed errors.** `accountHosts` can throw in `hostIssues` (`store.ts:354`) only after
  `settingIssues` asked the same function; `policyFor` (`call.ts:604`) only after `prepare` did.
- **Messages and logs.** `ConnectorInputError` carries the code and `settings.<setting>`, never the
  value; the issues of create and update carry path, code and the gate's code; the messages of
  `defineConnector` quote constants of the definition only. The change adds no log line.
- **The tests.** Mutants I walked through that the tests kill: policy of two hosts; `oauth` instead
  of `api` in `hostOf`; no host comparison in `accountHostFits`; the catch there answering true; no
  `LAST_PART`; no `xn--` rule; no `more.length` rule; no `label.oauth` rule; 62 for 61; 254 for 253;
  `hostIssues` on `api` only; no own-host or no gate check at create; no account branch in
  `settingIssues`, or one without its dedup; `fromSetting` opening tokens. The ones that live are in
  finding 2.
