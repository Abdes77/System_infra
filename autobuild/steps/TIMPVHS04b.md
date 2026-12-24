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

- packages/server/src/connectors/registry.ts, call.ts, store.ts, index.ts
- cases added to packages/server/test/connectors/account.test.ts; docs/DECISIONS.md: `- TIMPVHS04b: ...`

## Do not change

Every existing test, account-oauth.test.ts, the isolation file, `packages/egress`, `oauth/`. In call.ts leave `cleanOf`, `cleanData` and the answer's status alone.

## Interfaces

- `ConnectorDef.platformSecrets?: Readonly<Record<string, string>>`, name to environment variable (`^OAUTH_[A-Z0-9_]{1,60}$`). `defineConnector` refuses: a name the
  connector declares as a secret or one of `OAUTH_SECRET_NAMES`; a variable that is also its `clientIdEnv` or `clientSecretEnv`; an empty map; and **`platformSecrets` together
  with the `label` form**, whose API host carries a name the tenant typed. With `choices` and with fixed hosts it is allowed, also beside a client of the connection
  (ServiceTitan's shape: V01 uses it, two environments with one app key).
- At the call the values are read before the token refresh; missing or blank is `oauth_not_configured`, nothing is sent. They join what the gate may fill in, after
  `deriveSecrets`; a derived value of the same name loses. They are always cleaned from answers and records, also when the request did not use them. `build`, `deriveSecrets`
  and `cleanSecrets` never get them. They are in no list, audit row, log or error text.
- **A tenant cannot name one.** The gate fills `{{secret:<name>}}` wherever it stands, and `build` is made of the tenant's settings and input. For a connector with
  `platformSecrets` any text that contains `{{secret:`, also nested and also as the name of a member, is refused: in the settings at create and update (`invalid_setting` at
  `settings.<name>`), and in settings and input at the call (`invalid_input`), before the refresh and before `build`. Other connectors stay as they are (V06), for there the name
  can only be the tenant's own.

Each case is one or more tests whose title starts with its id and a colon, for example `H03: a name with a dot`. V04 also changes the setting only in the database. V05 uses an operation that copies an input into a header and into the path, and a vendor that echoes it
reversed. V01 searches answers, call records, audit rows, outbox and captured output. All values are made up.

## Gate note

The gate runs this step's own checks and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

- **One full `pnpm verify`, last and alone**, in the background (`pg_ctlcluster 16 main start` first). It takes up to 32 minutes; wait for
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
- `- TIMPVHS04b:` lines: the refused text, the refused `label` form, who wins a name
- the three phases and one full verify

## Review

By an agent that did not see the work (isolation). It tries to make the value appear: by a setting, an input, a split text, an answer, an error, a redirect.

## Out of scope

ServiceTitan itself, values per tenant, a check of placeholders in connectors without platform values.
