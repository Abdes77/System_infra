# Plan review of track TIMPVH

## Round 1 (24 December 2026)

Three read-only critics (architecture A1 to A14; step design S1 to S14; model, effort and cost C1 to C14) and an independent security reading (R1 to R16,
`autobuild/reviews/TIMPVH-security-reading.md`) read the first plan of nine steps. The planner checked each finding against the code before acting on it; where they conflicted, the track session ruled.
The vendor facts (`autobuild/reviews/TIMPVH-vendor-facts.md`) were taken in last. The plan has eleven steps after it. Nothing here was run as a test of product code: none exists yet.

### The answers to the validate warnings

- `milestone M1 has 4 steps but no "integrate" step`: S07 is that step for S02 to S06. It runs all cases together, puts faults into the whole and repairs both sides; every gate from S03 on also runs the
  earlier cases again.
- `protect names paths that do not exist now`: test files an earlier step of this plan creates.

### Architecture

| No. | Finding | Result |
| --- | --- | --- |
| A1 | A host comparison in `callConnector` breaks isolation/connectors.test.ts line 510 | Applied, S02: only for account hosts, in `prepare`, also without a box |
| A2 | A tenant can place a platform value through a setting or an input | Applied, S04b: refused at create, update and call, nested and in names; V04, V05, mutant M13; the client's variables refused as platform values |
| A3 | `accountHosts` throws where nobody catches it | Applied: S02 for call and `openTokens`, table of answers per caller in S03; the cases assert the code |
| A4 | The platform's client secret at a host the tenant named | Applied, S03: O11, mutant M14 |
| A5 | A snapshot of every registered connector breaks other chains | Applied, S01: it walks the keys of its JSON |
| A6 | Open work of TIMPVG and TIMPVM not named | Applied, S02 to S06. Checked: TIMPVG rewrites `cleanOf` and `cleanData`; both add `import_*` operations |
| A7 | The client read under the lease only makes every call write | Applied, S04a: read twice; K04 asserts no lease, audit or outbox row |
| A8 | The second part left to the builder | Applied: `label.seconds`, with Salesforce's six values as the vendor lists them |
| A9 | S05 depends on S01 only | Applied: S04b |
| A10 | A default lifetime in the code flow without a refresh token | Applied, S05: the wanted behaviour is written and tested (B06), and the member says for whom it is wrong |
| A11 | A secret repeated in `scope` is stored and shown | Applied, S04a: K13, for every connector |
| A12 | K1 does not see the new rule | Applied: `packages/server/test/isolation/account-hosts.test.ts` with H14, O07, O08, K12 |
| A13 | One mapping written twice | Applied, S02 |
| A14 | SPEC.md no longer matches | Applied: head, "Changes to the design", outline |

### Step design

| No. | Finding | Result |
| --- | --- | --- |
| S1 | The Fable fallback in S07 cannot be carried out | Applied by ruling 1: no Fable in the plan; the review is started by the track session (`autobuild/reviews/TIMPVH-fable-brief.md`) |
| S2 | The type check fails on files the builder may not change, and the builder is not told the command | Applied: the command in each brief, a list of what not to import, a clean workspace helper in S01 |
| S3 | An old full run passes | Applied: the run must have begun after the last change. **One part refused:** a reviewer's change does not ask for a new run (ruling 7); in the review phase the gate does not ask again |
| S4 | `storeTokens` compares the wrong host | Applied: `apiHost` of the row the request was built from; O02, O05, O06 with two different hosts |
| S5 | Dependencies of S05 and S06 | Applied: one chain |
| S6 | A dropped review stops nothing | Applied: S08 reads the state of all code steps and the verdict of the independent review; S09 the verdict again |
| S7 | K6: brief and gate disagree; nobody compares with main | Applied in part: a miss of the navigation time gets one more run, brief and gate agree. **Refused:** a gate on the shell size against main. The recorded reading of main is older than its code, and the gate already proves that no client file changed; the difference is named in the report |
| S8 | Missing fixtures | Applied: seven in S01 |
| S9 | S04 is two steps | Applied: S04a, S04b |
| S10 | S01 too large; its verify is not checked | Applied in part: less reading, no full verify. **Refused:** a split of S01 (ruling 2); the snapshot is small once it walks its own keys |
| S11 | The snapshot breaks on a new connector | Applied, as A5 |
| S12 | `fable` in `models` | Applied |
| S13 | Two tenants with a client per connection | Applied: K12 |
| S14 | `.tmp` missing in a check of S09 | Applied: the check writes no file |

### Model, effort and cost

| No. | Finding | Result |
| --- | --- | --- |
| C1 | Opus steps climb to Fable | Applied by taking `fable` out. **Refused:** `max_attempts` 2; without Fable attempts 3 and 4 stay on Opus and cost less than a replan |
| C2 | The fallback cannot be carried out | Applied, as S1 |
| C3 | The Fable reviewer may wait for a full verify | Applied: it is read-only |
| C4 | Two full runs too many; the time is up to 32 minutes | Applied: S01 none, S07 and S07b only after a change of product code |
| C5 | Reviewers repeat the full run | Applied for all steps |
| C6 | The isolation reading is done three to four times | Applied: the nine questions belong to the independent reviewer; S07 keeps mutants, settings and hardening |
| C7 | S08 measures three times | Applied: the builder once, the gate, the reviewer nothing |
| C8 | A sonnet step that failed once stays on sonnet | Recorded, S01's decision lines: sonnet at high once, then Opus on attempt 3 |
| C9, C10 | S05's dependency; no two builders at once | Applied; the outline says why |
| C11 | S01 reads too much | Applied: titles by `grep`; the open branches are written into the briefs |
| C12 | S09 reads fourteen reports | Applied |
| C13 | S01's reason for Opus | Applied: the held answers and the stop before the lease |
| C14 | The case tests run twice | Applied: one run with both reporters. Tried on made-up reports |

### Security reading

| No. | Finding | Result |
| --- | --- | --- |
| R1 | The pattern is the only check | Applied, S02: the resulting host is checked; the cases use the pattern `.*` |
| R2 | The policy is read from the URL it allows | Applied, S03. **One part refused:** a literal host equal to `label.oauth`; `{oauth}` says the same, and one way of writing is easier to check |
| R3, R4 | The platform's secrets at a typed host; client credentials with the platform's client | Applied: O11, V03 |
| R5 | A refresh with the client of the first read | Applied: S04a. **One part refused:** `connectionPin` in `storeTokens`. A rename raises the version, so a rename during a refresh would lose a refresh token the vendor has already rotated. The lost lease (client, move, removal) and the compared host cover the sequences named |
| R6 | The state box | Applied: `connector`, `apiHost`, `oauthHost`; O12 |
| R7 | A platform value named by an input | Applied, S04b, settings too |
| R8 | `deriveSecrets` gets the client's secrets | Applied, S04a |
| R9 | The sign-in host in the policy of an API call | Applied: H21, a narrowing of design 6.1 |
| R10 | A token answer that names another account | **Not built:** a new member outside the spec. A note for TIMPVS and TIMPVZ and a known limit (S09); Pipedrive's `api_domain` is named there |
| R11 | Unnamed errors | Applied, as A3 |
| R12 | Token requests to a named host are not limited | **Not built:** a limit of its own with its own counting is new scope. Known limit (S09) |
| R13 | A read over several slices is not tied to the account | **Not built:** TIMPVW's code. A note for TIMPVW (S09) |
| R14 | "Not fixed" taken as "from `baseUrl`" | Applied, S02: one function with a complete `switch`; the gate's check at create (H20). The staff screen needs no change: it gets `{ fixed }` |
| R15 | A move leaves the old grant alive | **Not built:** it adds a vendor call to `connections.update`, and Pipedrive's revoke uninstalls the app. Decision line, known limit, note (S03, S09) |
| R16 | Names that no longer match | Applied. The computed host for `build` needs no change: `prepare` has compared the two by then |

### Vendor facts

Taken in: Salesforce's six second parts and `--` in names; ServiceTitan's two environments as `choices` with a client of the connection and a platform value (V01); Zoho's accounts host for token, refresh and
revoke, shared by several choices (O03); no `expires_in` from Salesforce (S05). HUMAN_TODO names only what was not reachable. No fact asks for a member the plan lacks.

### Left open

- Whether `seedTenant` and `testApp` can switch the connector features on without a helper of another test folder: S01 finds out, and writes its own if not. **Settled by S01:** they can (`accountWorkspace`).
- The gates' scripts were tried in a clone with made-up reports, states and commits; the suites they start were not run.

## Round 2 (24 December 2026, the last)

One read-only critic read the briefs of S02 to S06 against the code: 8 findings (4 must, 4 should), S05 and S06 sound. Each was checked against the code by reading; no test was run. S01 had started, so its brief
stays as it is: where the meaning of a case changed (H19, O06, O12, K13, V03, V05), the brief of the owning step wins over S01's list, reports the difference, and S07 corrects the words in `account-cases.ts`.

| No. | Finding | Result |
| --- | --- | --- |
| N1, must | S04a keeps `oauthAccessToken` from the gate | Applied: `OAUTH_KEPT_NAMES`. Added: the shared function stands in registry.ts, because call.ts imports store.ts |
| N2, must | `platformSecrets` with `fromSetting` is not refused | Applied: S04b (V03), SPEC, mutant M14, question 2 of the independent review |
| N3, must | A box that does not open ends the first read of the client in an unnamed error | Applied: S04a, with an ordinary test in the isolation file |
| N4, must | The refusal of `storeTokens` has no class and no order | Applied: `OAuthHostChangedError`, the order, two codes for O06; mutant M5 |
| N5, should | A connection swapped to another connector during the exchange | Applied: `connector` in `storeTokens`, for every connector; O12, mutant M8. **Order made precise:** the connector is compared before today's check of the flow, which would throw a `TypeError` or `oauth_off` for a swap to another flow or to a connector without OAuth |
| N6, should | H19 cannot be built as written | Applied: S02. The same words for O10 in S03, which had the same fault |
| N7, should | The refresh token that was sent, repeated in `scope` | Applied: S04a (K13), SPEC |
| N8, should | A placeholder split over two texts | Applied: `{{` and `}}` refused; S04b (V05), SPEC, mutant M13. A split in three, or beside a brace of the connector, is left to the rule for `build` and named as a known limit (S09) |

Nothing was refused. `plan.json` did not change: no id, check, model or dependency is touched.

## After S01 (25 December 2026)

The later briefs were fitted to `autobuild/reports/TIMPVHS01.md` and its review. No id, case, model or dependency changed.

- S02 to S07b name the fixtures as built, with their limits: `stopBeforeClaim` is a pre-commit check of the claim's own change and must be released within 10 s; `changeRow` replaces the whole `settings`;
  `constructor` is hostile for `choices` only, so `defineConnector` may not refuse a pattern for it; answers the vendor cannot give (K13) come from a token address of the test's own.
- `oauthClient(def)`, `tokenRequest(def, client, grant)` and `readTokenAnswer(res, now, scopes)` keep working with these arguments (advertising, frozen); every new parameter and every new member of `storeTokens` is optional.
- The two environment names stay `string` on `ConnectorOAuth`; the client of a connection is a second type. Tried with the type checker on a copy: only two functions of `flow.ts`, which S04a owns, need a change.
- **Order 507:** S07 also adds TIMPVH-T1 to TIMPVH-T4 (four vendors' terms) under item 12.TIMP-1 of `docs/HUMAN_TODO.md`. `plan.json`: S07 has one more check (the four lines, no line removed); the file was not protected. S09 adds TIMPVH-1 only.

## After S02 (25 December 2026)

A reader checked the briefs of S03 to S06 against S02's code. S04a, S05 and S06 are sound. Changed:

- **S03**: an existing test pins the sealed names of the sign-in state for fixed connectors, so the new members go into a second sealed box beside it, for every connector. One sealed box for account hosts only was weighed and refused: a client may choose a connection's id, so a connection can be made again under its id with another fixed connector. Known limit, for the independent review: someone who can write the state table could strip the second box of a fixed connector's state, which then passes as one from before this change; an account connector's state is refused.
- **S03, S04b**: S02's check in `prepare` answers first (`secrets_unavailable`) for an account setting changed only in the database.

## Adversarial reading before S04a (25 December 2026)

One reader tried odd vendor answers and races against the steps not yet built: 7 items for the briefs, 5 notes. Each was checked against the code by reading; no test was run. No id, model or dependency changed.

| No. | Finding | Result |
| --- | --- | --- |
| 1, must | A refresh answer without a lifetime gives a token without an end | **Applied in part.** With `defaultLifetimeSeconds` no token is stored without an end; B06 has the case. **Refused for connectors without it:** Q40.228 keeps today's behaviour; a known limit in S09 |
| 2, must | A gateway page ends an import through `readError` and `readAnswer` | Applied, S06: `bad_answer` in a detail is no detail; P07, mutant M15 |
| 3, should | A useless `expires_in` beside a rotated refresh token | Applied with the member (B05). Without it `oauth-golden.json` pins `oauth_bad_answer`; a known limit in S09 |
| 4, should | K13 misses secrets with a space, encoded ones and those in `error` | Applied, S04a, in one function of `oauth/flow.ts`; `readTokenAnswer` and its golden file stay. Added: the value of the `Basic` header, which decodes to the secret. The client id is hidden in `error` only: some vendors name scopes by it |
| 5, low | A platform value in `scope` | Applied: S04b extends that function (V01, mutant M12). `plan.json`: S04b protects the other five files of `oauth/`, so `flow.ts` is the only one it can change |
| 6, low | `secret_unknown` for a client changed right after a refresh | Applied, S04a (K07): `oauth_refresh_busy`, only for account hosts or a client of the connection; others keep today's answer |
| 7, low | A vendor's cursor with `}}` ends the read | **Applied otherwise:** refused are `{{` and `{secret:`, no longer `}}`. A placeholder cut in two at any place still has one of the two in one part, and JSON text never has them outside its strings, so a cursor passes and still names nothing. One rule for every text, because nobody can tell a cursor from a tenant's text at the call. Replaces the pair of round 2 (N8) |
| 8 to 12 | A token answer that is no OAuth answer; one that was lost; over 100 scopes; no refresh after a `401`; over 64 KiB | Known limits, one sentence each (S09); nothing is built. For 10 the reader's one line in S04a was refused: new scope |

## After S04a (25 December 2026)

Second review: sound, nothing blocking. F1 (cost of `cleanTokenAnswer`) and F2 (an encoded secret after `%`) are done first in S04b, which owns that function; living mutants go to S07; F3 (a short client id blanks numbers) stays as design 6.2 says and is written down in S09.

## Second review of S04b (25 December 2026)

One high, one medium and three low findings (autobuild/reviews/TIMPVHS04b-second-review.md). They get a step of their own, **TIMPVHS04c**, after S05 and before S06. No case id, requirement or KPI changed; S07 and S08's list of reviewed steps name the new step.
Checked with pure scripts over the gate's own functions (cut out by line) and a model of call.ts; no suite was run.

| No. | Finding | Result |
| --- | --- | --- |
| F1, high | A typed secret that overlaps the platform's value cuts it open, or tells a guess by the width of `[secret]` | **Applied at the root, without the gate.** Nothing typed may be in one map with a platform value (`defineConnector` refuses it), and the platform's values are cleaned first, alone |
| F2, medium | `holds` takes up to 1 s | Applied: a step budget of 1,000,000 for one answer (the review said 2,000,000; honest answers stay under 200,000, and the slowest shape took 154 ms at two million) |
| F3, low | `%2B` for a space | Applied as proposed |
| F4, low | No least length | Applied, and made one rule with F5: 8 to 200 printable ASCII characters |
| F5, low | Forms the answer cleaning misses | **Applied, no longer only a limit**, because F1 needs it (below). Left: base64, other named entities |

**Where F1 can be repaired.** Ten typed texts, right and wrong guesses, compared: different answers mean a tenant can tell them apart.

| Repair | Closed? |
| --- | --- |
| Our own pass after the gate | No: 4 different answers and 4 records. The gate has already cut or merged |
| `packages/egress`: overlaps merged in the redirect too | No: the rest of the value is gone from the record, but the 4 different answers stay |
| Refusing a typed secret that overlaps the value | No: the refusal is the oracle |
| `packages/egress`: values the caller names in a pass of their own, first | Would be sound, but changes shared isolation code for a case nobody has. Needed only by a vendor with a typed token **and** a value of ours; none is planned, ServiceTitan has a client per customer |
| No typed secret beside platform values, one pass of ours | No: 3 different answers through the client id and secret |
| The same with the platform's values in a first pass over listed forms | No: `\u002B` for `+` (what .NET writes) is missed, the client id `P` then cuts it, and the rest of the value stands after the JSON is read. **New, not in the review** |
| The same, the first pass finding the value character by character | **Yes: 1 answer, 1 record** |

The platform's OAuth client secret is not reached, and a connection's client secret only through the shared pass and the joined scopes; S04c's background has the lines. S04b's V tests with a typed token beside a platform value change shape in S04c; each change is listed in its report.

### Design check of S04c before the build (25 December 2026)

An independent reader tried to break the repair (autobuild/reviews/TIMPVHS04c-design-check.md; pure scripts, partly over models of our functions). The main idea held: 5,975 typed texts, no difference, nothing left. Six sentences did not; all six are applied.

| No. | Finding | Result |
| --- | --- | --- |
| 1 | One step count for the platform's value and typed values is a new oracle | Applied: two counts, and at the end of either every scope goes |
| 2 | The access token shares the gate's map with the value | **Stated as a limit**, not repaired: needs the gate, and only a vendor whose customer chooses the token's text is concerned. None is planned |
| 3 | Two platform values, one the beginning of the other | Applied: one expression, longest first |
| 4 | `+` read from a query as a space | Applied |
| 5 | Some allowed values make the first pass take minutes | Applied: no backslash, the first 4 characters stand once |
| 6 | One of the five shapes cannot give "no scopes" | Applied: the four hostile shapes |

## Second review of S04c (25 December 2026)

Sound; four low findings (autobuild/reviews/TIMPVHS04c-second-review.md). F1 (the time bound is not true for a value that holds an encoded form of its own beginning), F2 (`response_bytes` gives the length of an echoed form) and F3 (typed text straight before a placeholder) are work of S07, each with a test; F4 is a known limit. No case id, requirement or check changed.

**F8 of TIMPVD** (a 429 for a page that is too dear is waited for, not made smaller): it holds, `codeOfCall` turns every 429 into `rate_limited`. The rule S06 already had for `result.detail` repairs it; S06 gets a test through the whole slice, red first. No case id changed (P06).

## The independent review of the whole (25 December 2026)

Commit 2f14158076, on Fable: no `must`, three `should` (autobuild/reviews/TIMPVH-fable-review.md). F1, the allowance for a sign-in state from before the change has no end: ended for every connector in S07b; the cost is one repeated sign-in for whoever is signing in during a deploy. F2, `platformSecrets` beside a wildcard host: refused in S07b. F3 is S07's already.

**Corrected the same day.** The repair of F1 fails 37 tests of `oauth-golden.test.ts`, a test of `main`, which finishes states without the second box. The test is not changed. Looked for and not found within the track's limits: the audit log (the app may not read it), the state's age (`oauth_state_take` does not answer it, and the track has no migration), a mark in the first box or in the verifier (tests of `main` pin both). F1 is `should`, stays inside one tenant and is what the code did before, so it is **accepted and recorded**; a second box that names no connection is refused everywhere. The check of S07b's report takes `accepted` for a finding of weight `should` only; the independent reviewer still decides on the verdict.

**Closed (25 December 2026):** the reviewer read the repairs at 310269c799 and approved; F1 stays open at `should`, agreed. The reviewer named one repair not looked at, a mark carried by the order of the members in the first box. **Not built:** a hidden mark is hard to keep true, and the plain repair (the golden test's helper seals the second box, then every state without one is refused) is a small change after the release. It is proposed to chain F as a repair of its own.
