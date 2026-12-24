# Plan review of track TIMPCB

22 December 2026. Two critics read the plan; the coordinator sorted their findings (13 on behaviour, 9 on steps and gates).
Each was checked against the code before it was applied. None was rejected; four were applied in another form, marked
**changed**. `node autobuild/ab.mjs validate`: valid, 7 steps, 0 errors, 0 warnings. What the findings settle stands in
`autobuild/SPEC.md`, "Settled by the plan review".

## A. Behaviour

| Finding | Done | Where |
| --- | --- | --- |
| A1 non-Latin names became equal | `nameKey` keeps the letters of every script; matching by key only when the key lost nothing of the label. **Changed**: accents are folded on Latin letters only and other marks count as letters, else "ハス" and "バス" would be one name. The rule was run on the four pairs and seven more | S02, S02b; S05 (second normalisation without `slug`) |
| A2 role rule and label field lost after a cut | Both read from the state; `customize` named while a role update is left; `cut:` tests; the case "text field, no label, number field added" | S04 |
| A3 generated cases fit one batch | At least 20 seeds with 201 to 600 operations, 5 with more than 200 types; cuts after every batch and inside one; a `generator:` test counts them | S05 |
| A4 a type switched to `map` | `reviseSetup`. **Changed**: a sixth argument `chosen`, the keys the person set. An item with `create` does not show whether it was proposed or chosen, so without it a second revision would undo a deliberate `create`. TIMPC must store the keys | S02b, S03 (stages), S04 (targets) |
| A5 `optionIds` that name nothing | Problem code `stale`; two `ops:` tests; `reviseSetup` repairs both cases | S01, S04 |
| A6 random choices of a person | Check 9 also asks for no doubled field and for existing options | S05 |
| A7 two pipelines without a hint | One shared field; `setupOps` takes a `mapTo` created in the same call and sends one `add` | S03, S04 |
| A8 types many to one | Applied. **Changed**: fields are one to one within one source, not over all. Otherwise the second of two types of one name would add a second "Name" beside the first. Two columns of one source still never share a field | S02b |
| A9 `map` without `order` | Adds nothing; tested; named in `For TIMPC:` | S02b, S04 |
| A10 `url` into `text` | Refused: 2,000 against 500 characters, seen in `values.ts`. This differs from design 14.3 | S02 |
| A11 options with an empty label | `itemLabel` before comparing; a `hostile:` case | S02 |
| A12 plural name after a changed label | Applied, `ops:` test | S04 |
| A13 `detail` of a field that gets options | Applied to mapped fields; a new field keeps its type key | S02b |

## B. Steps and gates

| Finding | Done |
| --- | --- |
| B1 the verify suite of `accept:run` stops at 1,000 s | One accept check with the three other suites, 600 s; the builder's full `pnpm verify` stays; a DECISIONS line says it plainly. `pnpm check:selftest` took 27 s here against its limit of 60 s |
| B2 removed lines against `HEAD` | Against the merge base with `origin/main`: the last merged state of `main`, so others' later changes do not count. Run on today's tree: nothing removed |
| B3 the checks script unprotected | In `protect` of all seven steps. `paths` allows of `autobuild/` only `reports/`, `failed/`, `state.json`, `kpi.json`; the gate's logs are ignored by git. So the orchestrator commits any edit of its own in `autobuild/` before it starts a gate |
| B4 the reviewer's line by words | By what the working tree changes, and only in the review phase of `state.json`: the build is committed before the review, and an old review must not count in a second build |
| B5 the limit of 5,000 objects | `applyBatches(..., limits?)`; measured: 5,001 objects are refused by default and pass with a raised limit |
| B6 no wall clock in the suite | No test asserts a time; times are measured once and stand in the reports. The budget of 10 s for the 200 set-ups rests on a measured 15 ms per application and check on the CRM template |
| B7 counts per text | `'text>=n'`, and the command `expected`, which counts different entries only |
| B8 the expected file stored `live` | It stores `layer` and `doc`; `expected` refuses `live` |
| B9 order | One after the other |

**Split:** S02 was too big. TIMPCBS02 has names, types and options; TIMPCBS02b has `proposeSetup` and `reviseSetup`. S03 moved to
milestone M2. **Commands side by side:** `verify.mjs` takes one phase a call and each call empties `.tmp/verify`, so builders run
`pnpm typecheck`, `pnpm lint` and `pnpm check` side by side while they work; the gate runs `--only` in turn.

The changed `timpcb-checks.mjs` was run on real input (`tests` on an existing test file) and in a scratch repository (`paths`,
`verify` in both phases, `expected`), with passing and failing cases for each. `types` and `pure` were not changed.

## Not applied

S03 on a cheaper model: the coordinator's decision, as A7 makes the step harder.
