# TIMPVHS02 · Account hosts: the third form of hosts, in the registry, the store and the gate call

## Outcome

A connector can say "the host is one of this closed list" or "one name before this fixed ending", chosen by a required setting. The gate gets
one exact host name, never a wildcard. No value a tenant types and no row changed behind the store brings a request to a host outside the
connector's constants. Connectors without the new form behave as before.

## Read

- autobuild/SPEC.md, "Changes to the design"; docs/design/part-40-sources.md 6.1; autobuild/reports/TIMPVHS01.md and TIMPVHS01.review.md
- autobuild/reviews/TIMPVH-security-reading.md, items 1, 9, 11, 14; TIMPVH-vendor-facts.md, the rows on hosts
- packages/server/test/connectors/account-cases.ts (H01 to H21), account-support.ts
- packages/server/src/connectors/registry.ts, store.ts (`hostIssues`, `createConnection`, `updateConnection`), call.ts (`prepare`, `secretsOf`, step 4),
  oauth/store.ts (`openTokens`); procedures/connections.ts (`types`); packages/server-admin/src/procedures/connector-types.ts
- packages/server/test/isolation/connectors.test.ts lines 450 to 525

## Owns

- packages/server/src/connectors/account.ts (new), registry.ts, store.ts, call.ts, index.ts; oauth/store.ts: `openTokens` only
- the `hosts` member in packages/server/src/procedures/connections.ts and packages/server-admin/src/procedures/connector-types.ts
- packages/server/test/connectors/account.test.ts, packages/server/test/isolation/account-hosts.test.ts,
  packages/server-admin/test/connector-types/account-hosts.test.ts (new); docs/DECISIONS.md: `- TIMPVHS02: ...`

## Do not change

Every existing test, the files of S01, both API contracts, `packages/egress`, `packages/db`, advertising. In call.ts leave `cleanOf` and `cleanData`
(TIMPVG rewrites them) and the handling of the answer's status (TINT) alone.

## Interfaces

- `account.ts` is pure and imports nothing of the registry: the type `AccountHosts` (design 6.1, with **`label.seconds?: readonly string[]`**, the listed second
  parts; `pattern` is for the first part only), the check of the form, and its hosts for a set of settings, or null. It must express Salesforce (`.my.salesforce.com`,
  seconds `demo`, `develop`, `patch`, `sandbox`, `scratch`, `trailblaze`, first parts such as `name--box`), Zoho (choices with API and accounts hosts, several choices
  sharing one accounts host) and ServiceTitan (two environments as choices, two hosts each): use these shapes, with made-up host names, for H01 and H02.
- **The result is checked, whatever the pattern said:** each part matches `^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$` and is no `xn--` name; the host ends with the
  ending, has the ending's parts plus one (plus a listed second), at most 253 characters; and `new URL('https://' + host + '/')` gives back exactly
  it, path `/`, no port, no user. Else null. Nothing is repaired: no lower-casing, no trimming. `--` inside a name passes. H03 to H10 and H19 call this function
  with the pattern `.*`, so the pattern is never the proof.
- `registry.ts` exports `accountHosts(def, settings): { api, oauth }`, which throws `ConnectorInputError('invalid_setting', 'settings.<setting>')`.
  registry.ts still imports nothing of secret-box, call, store, adapters (registry.test.ts checks). Choices are found with `Object.hasOwn`.
- `hostOf` gives `api`. **`policyFor` gives the `api` host only** (narrower than design 6.1: an API call and its redirects never carry a token to the
  sign-in host; the OAuth calls have a policy of their own). A connector with `fixed` hosts keeps every one of them in its policy (pinned in `account-today.json`). `settingIssues` reports `settings.<setting>`.
- `defineConnector` makes every refusal of design 6.1, and tries the pattern on a short list of hostile names of its own (`src` imports nothing from `test`; no name
  that is good before an ending, such as `constructor`, stands in it): one that lets one through is refused. OAuth with
  account hosts stays refused until S03, in the existing words "needs fixed hosts" (say so in the report; a test of it would break in S03).
- `hostIssues`, for account hosts: `egress().check` of `https://<host>/` under a policy of that one host, and `isOwnHost`, on **both** hosts, under `settings.<setting>`.
- **A stored row whose host no longer fits.** `prepare` in call.ts refuses with `secrets_unavailable` when, for an account connector, `accountHosts` throws or `api`
  is not `row.host`: before the token refresh, and also for a connection without a secret box. **Only for account hosts:** for `http` a changed `host` column
  alone must still call (isolation/connectors.test.ts line 510). `openTokens` compares with `hostOf` for fixed and account hosts; a throw becomes
  `SecretsUnavailableError`. No caller may end in an unnamed error; the tests assert the code.
- One function in registry.ts gives the shown hosts for both lists: `{ fixed }` with the closed list, or `*` plus the ending as text, then the `oauth` hosts, each
  once; `{ fromSetting }` as today. Its `switch` over the form has no default branch, so the compiler names a missing form. That text never reaches a policy.

**Fixtures** (`account-support.ts`, as built): `startAccountVendor({ api, oauth, other })`, whose `asked` holds each request with its policy, refused ones too, and `seen` what arrived;
`other` answers every other path (H21's redirect). `accountWorkspace()` makes rows; `changeRow(id, { host, settings, connector })` writes them as the migrator (`settings` replaces the
whole object); `types()` and `staffConnectorTypes()` for H18. `HOSTILE_NAMES` and `GOOD_NAMES`; an entry marked `only: 'choices'` (`constructor`) is a good name before a fixed ending, so
H11 refuses it for `choices` only. `settingsFrom(seed, 5_000, { setting, good }).each(check)`: `good` must give a host, `hostile` must be refused, `random` is either refused or a host of
the constants. The database itself refuses `changeRow` with two hostile names (U+0000, 300 characters). `account-today.test.ts` must stay green as it is.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. H14 goes into the isolation file (K1 runs that folder), H18's staff half into `account-hosts.test.ts` of server-admin, all others
into `account.test.ts`. 

**H19.** The 5,000 settings run against an unregistered definition with the pattern `.*`, by calling `accountHosts` and `policyFor`. The sample through `callConnector` uses registered
connectors (one `choices`, one `label` with a pattern `defineConnector` accepts), with the hostile setting written into the row by `changeRow`. Never loosen the refusal for a test.

**This brief wins over the case list of S01**: the meaning of H19 is the one written here. `account-cases.ts` is protected in this step; name the difference in
the report and leave the file (S07 corrects the descriptions).

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It takes up to 32 minutes; wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS02.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS02.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account.test.ts","../packages/server/test/isolation/account-hosts.test.ts","../packages/server-admin/test/connector-types/account-hosts.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- H01 to H21 have passing tests, each refusal of a stored row with its code
- the connector suites and the named suites of procedures, staff list and isolation pass, every existing test unchanged
- the type check above exits 0
- no migration, no contract, no screen changed
- `- TIMPVHS02:` lines: `label.seconds`, the one-host policy, punycode and capitals, the code for a changed row
- the three phases and one full verify

## Review

By an agent that did not see the work (tenant isolation, `docs/REQUIREMENTS.md` section 12). It tries hosts of its own that no test has, and looks for a
path from a setting to a policy around `accountHosts`.

## Out of scope

OAuth URLs (S03), clients (S04a), platform values (S04b), a host taken from a vendor's answer, any real vendor.
