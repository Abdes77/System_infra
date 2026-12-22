# Plan review of track T15J

Three critics read the plan, the briefs, the contract (`autobuild/steps/T15J-contract.md`) and the
planning agent's checks (`autobuild/steps/t15j-checks.mjs`): completeness and architecture, step
design, and model, effort and cost. All three ran on opus at high, because no agent runs on Fable
(`autobuild/CHAIN.md`, "Fable reviews wait for the owner"). Round 1 findings are below, each marked
applied or not, with the reason. After the changes, `node autobuild/ab.mjs validate` reports the
plan valid, with no errors and one warning, which is answered at the end.

## Round 1

### Cost and models

| Finding | Verdict | What changed |
| --- | --- | --- |
| C1 (MUST) builders do not run the whole `pnpm verify` | applied | Each code brief's first "Done when" item now runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` (the real phases of `tools/verify.mjs`) and `pnpm test packages/tax`. The gate runs verify. A gate failure that is only verify running out of time with every test passing is machine speed (`autobuild/CHAIN_C.md` item 5): no code or test changes, DONE with timings. |
| C2 (MUST) T15JS07 `skip_verify` and `pnpm check` | applied | `skip_verify: true`, which `ab.mjs` supports; `pnpm check` is the first check. |
| C3 (MUST) split the acceptance run, drop `test:e2e` | applied | The order is: fast checks, then `K6_STEP=T15JS07 pnpm kpi:k6 --gate` (1500 s; `tools/kpi/k6.mjs` reads `K6_STEP` for its log row), then `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (300 s), then `pnpm accept:run --only verify --strict` (1300 s), then `node tools/accept/run.mjs --floor`. `test:e2e` runs at closing (CHAIN.md step 6c); the E2E KPI says "read at closing". The T15JS07 and T15JS08 briefs match. |
| C4 (MUST) BLOCKED-on-retry exception | applied | A failure that is only a time-out with every test passing is `STATUS: DONE` with the timings. |
| C5 (MUST) `models` without fable | applied | `["haiku", "sonnet", "opus"]`, as T15T had. This departs from the planning prompt's "the four tiers": Fable is unavailable for this chain, and listing it would send retries 3 and 4 to Fable. `max_attempts` stays 4. |
| C6 | not applied | Rejected by the coordinator (CHAIN.md says 4 attempts). |
| C7 T15JS08 `skip_verify` and `pnpm check` | applied | Its sonnet review at medium stays. |
| C8 T15JS02 review opus/medium | applied | The `why` and the brief now name what the review reads: the registration filter, throws passing through, the input never changed, the code object's identity. |
| C9 T15JS05 effort medium | applied | Its review stays opus at medium. |
| C11 rule 14 | applied | T15JS03: "not applicable (product-specific routing; @erp/tax takes no dependency)", no search. T15JS04: one look at the installed packages and one npm search. |
| C12 drop `pnpm test packages/tax` from T15JS01 to T15JS06 | applied | Verify runs it. It stays in T15JS07 (where verify is skipped) and inside `kt2`. |

### Completeness

| Finding | Verdict | What changed |
| --- | --- | --- |
| A1 (MUST) only digital services to EU consumers are refused | applied | The contract defines `US_DIGITAL_TAX_CLASSES` = `electronically_supplied_services`, `software_as_a_service`, `digital_goods`. These are the three digital classes of design part 14, P7, which gives only Stripe codes and no ids, so the ids are fixed here and T14U must use them (in the T15JS07 "For the chain session:" item). Other services to EU consumers answer `us_export`. Contract 2.3, T15JS03 and the spot rows are updated. |
| A2 (MUST) US address checks only for a US location | applied | Contract 2.1 items 5, 6 and 9 apply only when the regime is `us_sales_tax` and the buyer country is `US` or `null`, and are ignored otherwise. New spot rows: EU seller with region `NSW`, US seller to Australia with `NSW` (`us_export`), long British postcode, lower-case region for an EU seller. |
| A3 `vatValid === false` counts as a consumer | applied | Contract 2.3; a spot row and a T15JS03 row. |
| A4 `regionHasSalesTax` required for a US region | applied | It is a `TypeError` when absent for a US location with a region. It is not checked when the region is `null`, so a missing region still answers `buyer_region_required`. The caller's duties are in T15JS07 "For the chain session:" and in the T15JS08 DECISIONS lines. |
| A5 export `NexusPeriodKind`, `NexusRange`, `NexusTotal` | applied | Type-only exports; `surface` checks all six types. |
| A6 a hole in `registrations` is a `TypeError` | applied | Index loop in contract 2.1 item 11; two spot rows. |
| A7 / S9 check every total first; one rule for 1900 | applied | `nexusStatus` checks the whole input before evaluating. `nexusPeriod` takes days of 1901 to 9999, so its ranges always lie in 1900 to 9999, which `nexusStatus` accepts. New spot rows cover both. |
| A12 blank tax class refused | applied | Contract 2.1 item 8; spot rows. |
| A8 / S1 check thresholds equal the briefs | applied | `cases` now uses exactly the briefs' numbers (24/6/14/3 input rows, 32 EU and 34 US rows, 80 in total, 44 nexus rows, 5 per period, 5 per combine) and one predicate per named row. The DECISIONS threshold equals the brief's 20. |
| A9 / S15 bugs found in T15JS05 | applied | T15JS05 is append-only (checked) and lists such rows under `For T15JS06:`. T15JS06 turns each into a probe and fixes the code. T15JS06 may change a row only when it cites the contract clause under `Review items:`, and `sale-cases.ts` is no longer protected in T15JS06 (its check stage `s06` skips the append-only comparison). |
| A10 chain-session notes | applied | T15JS07 "For the chain session:" has three items: the T15K merge collision (edge-test lists and titles, the `starter.ts` lines of `index.ts`), the KT2 id clash with TS9B and TS9C, and the caller's duties. |
| A11 integrate role | applied | T15JS06 does the integration read: under `Briefs:` it lists any line of the contract or of the T15JS07 and T15JS08 briefs that no longer matches the code. `docs/ARCHITECTURE.md` is only written in T15JS08, so nothing there can drift before it. |

### Step design

| Finding | Verdict | What changed |
| --- | --- | --- |
| S2 EU seller to US buyer rows at stage s02 | applied | Checked at stage s02 (goods export, business services outside scope, consumer services domestic). |
| S3 earlier rows kept | applied | `cases s04` compares `SALE_CASES` and `SALE_INPUT_CASES` with the commit before the step (the parent of the step's first commit, else `HEAD`, via `git show` into `.tmp`). `cases s05` requires every earlier table to be an unchanged prefix. |
| S4 `kt2` in T15JS06 | applied | Added to its checks and its "Done when". |
| S5 wider protect lists | applied | T15JS01 to T15JS06 now also protect `tools`, `apps`, every other package, `e2e`, `templates`, `contracts`, `turbo.json`, `tsconfig.base.json`, `pnpm-workspace.yaml`, `packages/tax/tsconfig.json` and `docs/DECISIONS.md`. `THIRD_PARTY.md` stays open. |
| S6 choices go under `Settled details:` | applied | Every code brief says so, and none may edit `docs/DECISIONS.md`. |
| S7 four export statements in Biome's order | applied | Checked against the current `index.ts` (module order, type line first, names sorted): nexus types, nexus values, sale types, sale value, placed after `./determine.ts` and before `./starter.ts`. |
| S8 security sentence | applied | The BUILD_REPORT section has "The track adds no security finding." and never a new `- Security:` line; the `docs` check requires the sentence. |
| S10 T15JS08 depends on T15JS06 | applied | It reads the T15JS07 report when it exists and writes "not run" otherwise. |
| S14 reading references | applied | T15JS06 reads `edge.test.ts` lines 506 to 720 (the `determineTax` probes); T15JS04 reads the tables as T15JS03 left them. |

### Checks

The spot tables were re-run against a throwaway version of the code written to the amended
contract, which was then deleted. All pass:

- `checks`: 62 inputs
- `eu`: 188 T15T rows
- `us`: 31 US rows and 3 mixed-seller rows
- `nexus`: 35 period and 35 status rows

`cases` was smoke-run at every stage without errors.

## The validator warning

"The last step should be kind accept": the plan follows `autobuild/CHAIN.md`, step 3, "The last
steps: the acceptance run of the track ..., then the refresh of the documents that describe what is
now built". So T15JS07 (accept) comes before T15JS08 (docs), as the spec's outline orders them and
as T15T's plan did.

## Fable

No step and no review runs on Fable, and `models` does not list it (C5). The plan has no step that
would have needed Fable: no change to tenant isolation, sign-in or permissions, no frozen
contract. So no line is owed in `autobuild/FABLE_OWED.md`.
