# TIMPVHS04b · Platform values for the gate

## Outcome

A connector may name values of the platform (ServiceTitan's app key) that the gate fills into its requests. No tenant sees one, names one or moves one to
another place.

## Read

- autobuild/SPEC.md, "Changes to the design"; docs/design/part-40-sources.md 6.3; autobuild/reports/TIMPVHS04a.md
- autobuild/reviews/TIMPVH-security-reading.md, items 3 and 7
- packages/server/test/connectors/account-cases.ts (V01 to V06), needles.ts, leak-support.ts
- packages/server/src/connectors/registry.ts (`defineConnector`, `settingIssues`), call.ts (`prepare`, `secretsOf`, steps 1 to 5), store.ts;
  packages/egress/src/request.ts (`injectUrl`)

## Owns

- packages/server/src/connectors/registry.ts, call.ts, store.ts, index.ts; in oauth/flow.ts only S04a's function that drops secrets from a token answer (K13)
- cases added to packages/server/test/connectors/account.test.ts; docs/DECISIONS.md: `- TIMPVHS04b: ...`

Other open work on `connectors/call.ts`: `claude/chain-f-repairs-7` adds one retry after a 401 when the stored token was refreshed during the call, and a linear
cleaning of answers (`cleanOf`, `cleanData`). Keep your change there small and in a function of its own; build neither of those two things.

## Do not change

Every existing test, account-oauth.test.ts, the isolation file, `packages/egress`, everything else in `oauth/`. In call.ts leave `cleanOf`, `cleanData` and the answer's status alone.

## Interfaces

- `ConnectorDef.platformSecrets?: Readonly<Record<string, string>>`, name to environment variable (`^OAUTH_[A-Z0-9_]{1,60}$`). `defineConnector` refuses: a name the
  connector declares as a secret or one of `OAUTH_SECRET_NAMES`; a variable that is also its `clientIdEnv` or `clientSecretEnv`; an empty map; and **`platformSecrets` together
  with the `label` form or with `fromSetting`**: in both the tenant typed the host or a part of it. Allowed only with `choices` and with fixed hosts. V03 tests both refusals. A client of the
  connection may stand beside it (ServiceTitan's shape: V01 uses it, two environments with one app key).
- At the call the values are read before the token refresh; missing or blank is `oauth_not_configured`, nothing is sent. They join what the gate may fill in, after
  `deriveSecrets`; a derived value of the same name loses. They are always cleaned from answers and records, also when the request did not use them. `build`, `deriveSecrets`
  and `cleanSecrets` never get them. They are in no list, audit row, log or error text.
- **A token answer that names one:** in S04a's function in `oauth/flow.ts` the connector's platform values count as secrets beside the others, in scopes and in `error`; one that is missing or blank is not looked for.
  V01 has a token answer with the app key in `scope` (`vendor.mode.scope`): it is in no OAuth row, audit row or `connections.oauth.status`.
- **A tenant cannot name one.** The gate fills `{{secret:<name>}}` wherever it stands, and `build` is made of the tenant's settings and input. For a connector with
  `platformSecrets` any text of a setting or an input that contains `{{` or `{secret:`, also nested and also as the name of a member, is refused: in the settings at create and update (`invalid_setting` at
  `settings.<name>`), and in settings and input at the call (`invalid_input`), before the refresh and before `build`; only for the setting that names the account, changed in the database, S02's check in `prepare` answers first (`secrets_unavailable`). Other connectors stay as they are (V06), for there the name
  can only be the tenant's own. Texts are looked at one by one, as they came, never a JSON text made of the whole input. **The rule is the same for a text of the vendor** (the cursor of the page before comes back as an input, and nobody can tell it from a tenant's):
  no text can name a value, whole or cut in two at any place, while the `}}` at the end of a vendor's JSON cursor, `{"a":{"b":1}}`, passes: `}}` alone names nothing. A comment at `platformSecrets` says that `build` never joins two
  texts of settings or input without a fixed character between them, never puts one directly after a brace of its own, and never decodes one (base64, percent, JSON escapes) into a URL or a header; and that a cursor that does hold
  `{{` or `{secret:` ends a read as `refused`.

**Fixtures** (`account-support.ts`, as built): `startAccountVendor` with `other` for the echo; `vendor.watch('appKey', value)` makes `seen` name the value wherever a request carries it;
`vendor.addClient` for the customer's client of V01; `accountWorkspace().changeRow` for V04, with the whole `settings`.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. V04 also changes the setting only in the database. V05 uses an operation that copies an input into a header and into the path, and a vendor that echoes it
reversed; it also tries the split in two (`{{sec` and `ret:appKey}}`, and every other cut, those inside the braces too), joined by the operation with nothing between them; and a cursor that is JSON text ending in `}}` passes and arrives unchanged. V01 searches answers, call records, audit rows, outbox and captured output. All values are made up.

**This brief wins over the case list of S01**: the meaning of V03, V04 and V05 is the one written here. `account-cases.ts` is protected in this step; name the difference in
the report and leave the file (S07 corrects the descriptions).
- **The scope function first** (`cleanTokenAnswer`, second review of S04a, autobuild/reviews/TIMPVHS04a-second-review.md, F1 and F2; S04a's review has since added a length check, so measure
  before you change). Each value's forms are built once, before the loop over the scopes: the answer of `cost.mjs` in that review (64 KiB, 2,048 scopes, long non-ASCII tokens) takes
  under 200 ms, tested. A percent-encoded secret is found character by character (itself or its `%xx`, any case), so `100%ab~cd%2Fefgh` does not keep the secret `ab~cd/efgh`; a test in your own file.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It took 47 minutes in S02 and S03: set the command's own time limit well above that, and wait for
  its end. Then `cp .tmp/verify/vitest.json .tmp/timpvh-verify-TIMPVHS04b.json`, and only after exit 0 the line `Verify: exit 0` (exactly, alone) in
  `autobuild/reports/TIMPVHS04b.md`, seconds and test counts on the next line. The gate compares times: a file under `packages` changed
  after the run began means a new run.
- If a test outside this track fails, run its file alone; if it passes, run the full verify once more and name both runs. If it fails again:
  `STATUS: BLOCKED` with the evidence. Never change or skip it.
- **Reviewer:** never a full run. With a change, the step's tests and the three `--only` phases; the full run of the acceptance step closes.
- Type check of the new tests (`pnpm typecheck` reads only `src`), from the repository root:
  ```
  printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/connectors/account.test.ts"]}' > .tmp/timpvh-ts.json
  pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json
  ```
  A new test never imports `procedures/support.ts`, `inbox/support.ts`, `isolation/world.ts` or a `tools/*.mjs`: they fail this check. Use
  `account-support.ts` and `src/testing.ts`. A helper that is missing there goes into your own test file.
- New test files hold no `.skip`, `.only`, `.todo`, `.fails`. No existing test file changes. Leave no process running that you started.

## Done when

- V01 to V06 have passing tests; the H, O and K cases still pass
- every existing connector, isolation, procedure, advertising and runner test passes unchanged
- the type check above exits 0
- no migration, no contract, no screen, no line in `.env.example`
- `- TIMPVHS04b:` lines: the refused text (`{{` and `{secret:`; why `}}` alone passes), the refused `label` and `fromSetting` forms, who wins a name
- the three phases and one full verify

## Review

By an agent that did not see the work (isolation). It tries to make the value appear: by a setting, an input, a split text, an answer, an error, a redirect.

## Out of scope

ServiceTitan itself, values per tenant, a check of placeholders in connectors without platform values.
