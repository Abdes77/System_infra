# Spec of track TIMPV1: the source interface, its test kit, and Pipedrive

The code by which the app reads from a platform a customer connected: what a *source* is, the runner
that drives it through the connector gate, the kit that proves any source against a fake vendor, and
the first vendor, Pipedrive.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPV1S01` to `TIMPV1S09`. No migration, no online step. Branch
`claude/final-build-timpv1`. **Needs in `main`:** nothing unmerged; the track starts on `main` as it is (T08A's connectors and TOAU are there). The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- No folder `packages/server/src/intake` exists. TIMPS will add its own files beside `sources/`; this track creates only `sources/`.
- `packages/server/src/connectors/`: `callConnector`, `defineConnector`, `types/calendly.ts` (an operation that returns a list with `output: []`: the pattern used here). Tests: `packages/server/test/connectors/` (`call.test.ts` seeds a tenant, a connection and the test gate; `oauth-fake.ts` a vendor with sign-in).
- Design section 2 lists what the code does today; confirm each row before building on it.
- `@erp/intake` (TIMPK) and `@erp/intake-files` (TIMPR) are being built on other branches. Do not import them: `sources/table.ts` declares the three types of part 40 section 14.1 word for word.
- The check `no-crm-code` refuses the words deal, contact, company and companies in code and strings of `packages/*/src` (plurals `deals` and `contacts` and names such as `deal_id` pass). Never build such a word from parts (design S9).
- **Pipedrive's terms (design 7.1)** may forbid this use to a competing product. The connector is built and proved against the fake; no app is registered, the live check is not run and `intake.pipedrive` stays off until the owner's line in `docs/HUMAN_TODO.md` is ticked. The interface, the runner and the kit do not depend on the answer.
- TINB2 and TINT change `connectors/call.ts` and `registry.ts` on their branches. This track changes one word in `call.ts` (Q40.203) and nothing in `registry.ts`. T09F's body option is not needed and not built.

## Requirements

- **Q40.200 The interface.** `define.ts` with every type of design section 4 and `defineIntakeSource`, which throws for a repeated or malformed key, an unknown feature or connector, an operation that is not `import_*` or that the connector lacks, a pace outside its limits, or `maxCalls` times the slowest operation's timeout above 15 s. `intakeSources()`, `getIntakeSource(key)`.
- **Q40.201 Cells and columns.** `cells.ts`: `cellOf`, `uniqueColumns`, `choiceCell`, `isoTime`, by the rules of design section 4. Pure, never throws.
- **Q40.202 The runner.** `run.ts`: `openSource`, `readPage`, `readSlice` with every rule, limit and code of design section 4; the source gets only its `SourceContext` (S1).
- **Q40.203 The call source.** `'import'` added to `ConnectorCallSource`: the only change in `call.ts`. Every call of a source is recorded with it; `tools/checks/connector-call-sources.mjs` stays as it is.
- **Q40.204 Waiting.** `wait.ts`: `nextWait`, pure, by S6, with fixed cases for each step, the hour, the 24 hours and the spread.
- **Q40.205 The kit.** `packages/server/test/intake/sources/kit.ts`: starts a fake on any set of hosts behind the real gate, seeds a connection (token or signed in), and `sourceCases(source, fake)` runs for any source: complete reading with a stop after every page (KIMP20); only reading, checked on the requests received (KIMP21); planted secrets (KIMP22); 401, 403, 404, 429, 500, a hang, an answer over 4 MiB, a cut answer, no JSON, a repeated cursor, an expired cursor; the same columns on all pages; a changes read; the attack cases of design section 5. The kit is itself tested with a source that breaks each rule.
- **Q40.206 The Pipedrive connector.** `connectors/types/pipedrive.ts`, entry `pipedrive`: host `api.pipedrive.com`, secret `token` as header `x-api-token`, feature `intake.pipedrive` (off). Operations `import_page` (v2), `import_page_v1`, `import_fields`, `import_pipelines`, `import_users`, `import_files`; `test` reads the token's own user. The operations come from a function of host and header, so that TIMPVO can add the sign-in entry.
- **Q40.207 The Pipedrive source.** Objects `organizations`, `persons`, `deals`, `leads`, `activities`, `notes`, `products`; fields from the field lists with options and references (custom fields by label, S10); pipelines with stages; users; the list of files. Archived deals and leads are read from their own lists, or they are missing. The fields of activities come from version 1 (version 2 asks for an admin scope); leads carry the custom fields of deals. Changes by `updated_since` where the vendor has it, else `full`. The rate headers give `waitMs`. The lines of deals are the object `deal_products`, read for at most 100 deals a call.
- **Q40.208 The facts.** Design section 7's row of Pipedrive checked as the first thing against `docs/design/part-40-vendors/pipedrive.md` (branch `claude/part-40-vendors-crm-a` until it is merged), the vendor's documentation and the npm package `pipedrive` (MIT, read only). What could not be confirmed is marked in the file.
- **Q40.209 The shared test list.** `packages/server/test/connectors/registry.test.ts`: the four copies of the list of built-in connectors become one constant with one key per line. No assertion is dropped or loosened.
- **Q40.210 Documents.** `docs/ARCHITECTURE.md` (one section), `docs/HOWTO.md` ("Add a source to read from"; in "Add a connector", point 4 corrected to name the catalogs really used), `docs/THREAT_MODEL.md` (data from a connected platform), `docs/HUMAN_TODO.md` (the terms line of design 7.1 for Pipedrive, first; then a test account and its token), `autobuild/UI_DEFERRED.md` (the screens of design section 8), `docs/BUILD_REPORT.md`, one line in `docs/DECISIONS.md` per decision S1 to S12.
- **Q40.211 Live check.** `packages/server/test/live/intake-pipedrive.live.test.ts`: lists, one page of each object, users, pipelines; skipped without `INTAKE_PIPEDRIVE_TOKEN`; prints counts only.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP20 complete reading | 100 % of the fake's rows read, each kept once, with the read stopped after every page in turn | `pnpm test packages/server/test/intake/sources` |
| KIMP21 only reading | 0 requests other than GET or an allowed constant POST; 0 `import_*` operations that build another | `pnpm test packages/server/test/intake/sources` |
| KIMP22 secrets | 0 planted secrets in pages, codes, call records and audit rows | `pnpm test packages/server/test/intake/sources` |
| K6 bundle | not worse than at the start | `pnpm kpi:k6 --gate` |

## What changes for people using the app

Nothing. The keys start off, and until TIMPVW nothing in the app starts a read.

## Frozen clauses changed

None.

## Out of scope

- Understanding, staging, writing records, preferences as configuration, file bytes (TIMPK, TIMPP, TIMPS, TIMPC, TIMPF).
- Any operation that writes at the vendor.
- Any screen (builder rule 16).
- The sign-in entry of Pipedrive (TIMPVO). Other vendors. Host rules (TIMPVH).
- The job that calls `readSlice`, and the check of the person's right to start it (TIMPVW).

## Decisions taken by default

- Pipedrive starts with a personal token: its sign-in uses a host per customer (design section 7).
- The interface is fixed after this track: a vendor track that needs more adds an optional member and says so.

## Screens for later

The platform picker, the token field, the list of objects and the progress of a read (design section 8). They will call TIMPS's and TIMPVW's procedures.

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPV1S01 | The facts and what exists | test | Design section 2 confirmed; Q40.208; `registry.test.ts` with one list | opus, medium | opus, medium | Q40.208, Q40.209 |
| TIMPV1S02 | Types, cells, waiting | build | `define.ts`, `table.ts`, `cells.ts`, `wait.ts` and their fixed cases | opus, high | opus, high | Q40.200, Q40.201, Q40.204 |
| TIMPV1S03 | The kit first | test | `kit.ts` with its standard and attack cases, a small made-up source that passes and one that breaks each rule; failing until S04 | opus, high | opus, high | Q40.205 |
| TIMPV1S04 | The runner | build | `run.ts`, the word in `call.ts`; the kit's cases pass for the made-up source | opus, high | opus, high, independent | Q40.202, Q40.203 |
| TIMPV1S05 | The Pipedrive fake and connector | build | `fakes/pipedrive.ts`, `connectors/types/pipedrive.ts`, feature, labels; a case per operation | opus, high | opus, high | Q40.206 |
| TIMPV1S06 | The Pipedrive source | build | `sources/pipedrive.ts`; KIMP20 to KIMP22 pass | opus, high | opus, high | Q40.207 |
| TIMPV1S07 | Large and long | test | A fake of 25,000 rows read through `readSlice` with random stops (100, seeded): each row once; no slice over 18 s; memory under 256 MB | opus, medium | opus, medium | Q40.202, Q40.205 |
| TIMPV1S08 | Harden | harden | The review reads the runner, the kit and Pipedrive for ways to leave the connection, the host or the read operations, and for reads that never end; repairs with a test each | opus, high | opus, high, independent | Q40.200 to Q40.209 |
| TIMPV1S09 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest --strict`; the KPIs; Q40.210, Q40.211 | sonnet, medium | sonnet, medium | all |

Order: as numbered.
