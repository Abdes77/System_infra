# Plan review of track T14K

## Round 1 (22 December 2026)

Three critics read the plan (architecture, step design, cost); each finding was checked against the code
before it was applied. The plan went from 9 to 8 steps: the entity rules and the K2 rows are one step now.
Mapping old to new: 01 to 01, 02 to 02, 03 to 03, 04 and 05 to 04, 06 to 05, 07 to 06, 08 to 07, 09 to 08.
Step ids in the table are the new ones.

### Architecture

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| A1 | An applier cannot carry a `chart` install: record events never reach the change feed | applied | T14KS02: an applier may answer `OutboxEvent[]`, appended after `money.pack.applied`; schemas come from `publishedSchema`; a test that a returned `record.created` makes a `tenant.change_log` row; a DECISIONS line (addition to P10) |
| A2 | `area` of `requirePack` decides nothing | applied | An applier may name `areas`; the gate answers `pack_not_applied` when a registered part of the area has no entry and `not_in_pack` when the pack lacks the section the area needs; an older version passes; tests and a DECISIONS line |
| A3 | The month rule in `applyPack` can block an update for good | applied | The rule holds only at the first apply of a pack, after the up-to-date answer; test with a version that allows fewer months |
| A4 | No read returns what `expectedVersion` needs | applied | `money.packs.status` gains `rowVersion` (0 without a row); a DECISIONS line; tests with it and with a stale one |
| A5 | `hardening.test.ts` is loosened without need | applied | The filter stays; the four P10 rows join the expected table and the `it.each` |
| A6 | Appliers run again at an unchanged version and cannot tell | applied | `ctx.appliedVersion`; the contract says an applier then changes nothing |
| A7 | An older build can move a company back | applied | Versions are compared in order (day, then numeric suffix); a stored newer one is `ready` and nothing is written |
| A8 | An applier cannot say "not now" | applied | Answer `'skipped'`: its part keeps its entry, the status stays `outdated`, nothing is written when every due applier skips |
| A9 | "No applier can write outside the change" is not true | applied | Stated as a rule for platform code in the contract, the threat model and the reviewer's part; T14KS05 adds a source test over every file that calls `definePackApplier(` |
| A10 | A change of a layer never makes a company `outdated` | applied (documented) | HOWTO sentence in T14KS08; the missing automatic check is named under "For later tracks" of T14KS06 (`packages/country-packs` is not this track's to change) |
| A11 | Three interface gaps for later tracks | applied | `requirePack({ db }, ...)`, `appliedPacks(db)` exported, one list module `packs/appliers.ts` |
| A12 | A row of another pack id is handled inconsistently | applied | The upsert writes `pack_id` and starts `parts` empty; `entityPack` answers `applied: null`; one `db.read`; test with a planted row |
| A13 | Merged documents give T14K work the plan does not mention | applied | A DECISIONS line that the re-coding of products belongs to part 15; T14KS08 corrects exactly the lines that become untrue, and the `docs` check allows only those |
| A14 | The runbook leaves out what makes `money.packs` usable | applied | The order (`money.entities`, country, `money.packs`, apply, finance keys) in the runbook and under "For later tracks"; cases for a default company as provisioned in T14KS03 and T14KS06 |

### Step design

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| S1 | `verified` proves nothing after a review and fails a careful reviewer | applied (with C1, C2) | See C1 and C2 |
| S2 | Take K1 out of `accept:run` | declined | It would sidestep the 240 s limit. K1 stays inside `accept:run --only`; C5 watches its time instead |
| S3 | The helper that judges each step is unguarded | applied | `autobuild/steps/t14k-checks.mjs` is in `protect` of every step |
| S4 | Two briefs rely on an import-cycle rule that does not exist | applied | Confirmed: `.dependency-cruiser.cjs` has none. The claim is gone; a grep in T14KS02 and T14KS04 refuses the imports that would make the cycle |
| S5 | The 30 ms bound of K6 is close to the noise; widen or drop it | declined | A limit is not raised. The bounds stay 1.0 kB and 30 ms; C4 measures and compares in one check |
| S6 | The explanation that switches the K6 comparison off is too wide | applied (with C3) | See C3 |
| S7 | Hand-written K1 and K2 cases are not gated | applied | Fixed title starts, each checked: `part 14 case 10:` to `case 13:`, and at least 4 `part 14 K2 packs:` |
| S8 | The replacement assertion in `hardening.test.ts` is not gated | falls away | With A5 nothing is replaced |
| S9 | The limit of 8 changed lines in the build report can fail correct work | applied (second option) | The limit stays, for table rows only; the brief says exactly which cells change: the verdict or result cells `report.mjs` names, and the missing `kpi:ai` row is added |
| S10 | `protect` misses parts of the verify machinery | applied | `tools` whole from T14KS02 on; T14KS01 protects every entry of `tools` but `contract-frozen.json`, which `pnpm contract:record` writes |
| S11 | `SPEC.md` contradicts the plan | applied | One line on top of `SPEC.md`, and a DECISIONS line in T14KS01 |
| S12 | "Done when" items without a command | applied | Report lines `K1 seconds:`, `K2 cases:`, `Open review points:`, `Servers left running: none` are checked, and the acceptance gate looks for a dev stack started here |
| S13 | `test:e2e` has little room | applied | `t14k-checks.mjs e2e` runs it once more, alone, only when it ended on its limit and no test had failed; a failed test is never run again within an attempt; twice on time only is `BLOCKED` |
| S14 | `PLAN_REVIEW.md` is missing | applied | This file |

### Cost

| # | Finding | Verdict | What changed |
| ---: | --- | --- | --- |
| C1 | Nothing says when a full verify is repeated | applied | Gate note: a reviewer who changed no code runs none; one who did runs it once into a log of their own; a later attempt with unchanged code keeps its green log |
| C2 | `verified` accepts a stale log | applied | The log begins with the git tree id of all files outside `autobuild/` and `docs/`; it must equal the tree at the check |
| C3 | One sentence switches the K6 comparison off | applied | Only a line `- T14KS07: K6 ...` with the exact measured value counts |
| C4 | A noisy K6 reading costs a whole attempt | applied | One check measures, then compares |
| C5 | K1 is close to its limit and no step watches it | applied | T14KS03 and T14KS05 report `K1 seconds:`; above 225 s only this track's own cases are sped up; no limit moves |
| C6 | The acceptance command is one block of 52 minutes | applied | Five commands, `--strict` each |
| C7 | Slow suites run before cheap checks | applied | Order: `verified` and greps, static checks beside the tests, K1 and K2, K4, K6 |
| C8 | Static checks run serially | applied | `t14k-checks.mjs beside`: typecheck, lint and check in one lane beside the step's tests; any exit code fails it. K1, K2, K4, K6 and the full verify run alone |
| C9 | Checks repeat what another check of the gate runs | applied | Duplicates taken out of the gates; each suite still runs in the same gate |
| C10 | T14KS01's builder measures K4 and K6 just before the gate does | applied | Only the gate measures |
| C11 | Merge the entity rules and the K2 rows | applied | T14KS04, one independent opus review at high over both |
| C12 | The documents step runs a full verify and closing runs another | applied | T14KS08 runs `check` and the tests that read documents; the closing run is the spec's proof, with a DECISIONS line |
| C13 | Reading lists point into very large files | applied | Line numbers, or a command that prints the few lines needed |
| C14 | The wait command needs a tool timeout | applied | Bash timeout 600000 in the gate note |
| C15 | The acceptance builder reruns tests its verify just ran | applied | They run in the gate only |

### The helper, tested

`autobuild/steps/t14k-checks.mjs` was run on good and bad samples in throw-away repositories outside this
one, with a stand-in for `pnpm`: no log, unfinished log, no report line, wrong seconds, red run, code changed,
code deleted, documents only changed, reviewer's own log; `beside` with each of its four parts broken in turn;
`e2e` passing, on time once and twice, on time with a failed test, failed, and rerun by the gate; `k6` at, above
and explained; `docs` untouched, filled and with a foreign line changed. That Playwright leaves
`error-context.md` for a failed test and none for one cut off by the limit was measured with a small suite. The
full product verify was not run through it.

### Validate

`node autobuild/ab.mjs validate`: valid, 0 errors, one warning.

- "the last step should be kind accept": the documents step T14KS08 comes after the acceptance run T14KS07
  because the build report quotes the acceptance readings. T14KS08 may change only `docs/` (code, tests, tools
  and the readings are protected), so the acceptance still speaks for the code that ships.
