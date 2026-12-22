# Spec of track TIMPVW: connected platforms in the import

A read from a connected platform becomes part of an import: the job fills staging from it, and the
profiles make the tables of known platforms ready without mapping.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`. Step ids are
`TIMPVWS01` to `TIMPVWS08`. No migration, no online step. Branch
`claude/final-build-timpvw`. **Needs in `main`:** TIMPV1, TIMPS1 and TIMPP; step S06 also needs TIMPS. The vendor tracks in `main` at planning time are included; none is waited for. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

## Where the track starts

- `intake/sources/run.ts` (`openSource`, `readSlice`, `nextWait`) is built and called by nothing. TIMPS1 has projects, runs, staging and the job `intake.collect` with a registry of collectors (`docs/design/part-40-core.md`, sections 3, 5.1 and 10); read its merged code first, and where a name differs from the design the code is right.
- Design section 8, "What the wiring takes from TIMPS1", lists what must be there. If one of them is missing, the first step stops and reports; this track has no migration of its own.
- TIMPP's profiles are `templates/crm/intake/profiles/*.json`, made from exports.

## Requirements

- **Q40.335 Connected projects.** An intake project can name a connection and a source; creating it checks that the connection is the tenant's, active, of one of the source's connectors, and that the person has `config.edit.workflows` and the project's rights. The vendor account behind the connection (review line V6) is saved with the choice. Codes only, never a vendor's text.
- **Q40.336 What is there.** Procedures `intake.sources.list` (the sources whose keys are on, with their entries and parameters) and `intake.sources.objects` (one page of objects with counts), with isolation inputs; `list` has `effect: 'read'`, `objects` has `effect: 'change'` like `connections.test`, because it calls the vendor and writes call records; the person's choice of objects and parameters is saved in the project.
- **Q40.337 Collecting.** `intake.collect` for a connected source: fields first, saved in `intake_source_info`; then each object with `beginObject`, `readSlice` and `endObject`; rows (`stagePage`) and the cursor in one `commitChange(ctx.db, …)`, guarded by the run row and its cursor. `ctx.commit` only for the last write: it closes the event, and a later `again` would be skipped. One read at a time per connection; order of objects as chosen.
- **Q40.338 Stopping and going on.** A crash after any page, a wait, a worker change: every row is kept once. `signed_out` and `connection_off` pause the run with the code and it goes on from its cursor; `cursor_expired` reads that object's fields again and starts it again, at most three times in a run, then the run pauses with the code; a page that cannot be saved three times in a row fails the run with `internal`; `quota_spent` pauses the run when S6's 24 hours are over, because a failed run is not resumed; the limits of design section 4 and `intake.rows` stop with their code.
- **Q40.339 The person, each slice.** The job runs for the person who started it and checks at each slice that they are still a member with the right, the keys are on, and the connection is the same one with the same connector, host and vendor account. Another account pauses the run with `connection_off`; its rows and marks are never mixed with those of the first.
- **Q40.340 What changed.** A run of kind `changes` passes `since` or the mark of the last complete run, per object; for `full` objects unchanged rows are told by `changedAt` and not staged; a row without one is always staged and its hash decides. An id that comes both in `deleted` and as a row in one run is a row. Ids in `deleted` are kept for TIMPD where TIMPS1 gives them a place, else only counted. TIMPD starts such runs; here they are proved by a test.
- **Q40.341 Settings of the old system.** Pipelines, users, fields with their options and the list of files are saved in `intake_source_info` for TIMPC and TIMPF, in the shapes of design section 4.
- **Q40.342 Profiles.** Design section 8: aliases for the API's column names in the profiles of Pipedrive and Jobber and in the address books (Google and Outlook contacts), a new profile for ServiceTitan if its source is in `main`; each with a fixture from the fake. The profile says which objects are taken when nobody chooses.
- **Q40.343 One table type.** `sources/table.ts` goes; the types come from `@erp/intake`.
- **Q40.344 Isolation.** The K1 cases of design section 5, a connection signed in to another vendor account between two slices, the case `tenant job intake.collect`, and a planted vendor token looked for in every answer of the group `intake`.
- **Q40.345 Whole path.** The fake Pipedrive account, read, planned by its profile, previewed: 100 % of its rows end as create, update or skip with a reason, at least 95 % of standard fields mapped without a correction (KIMP1).
- **Q40.346 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Connect a new source to the import"), `docs/RUNBOOK.md` (a read that waits or stopped), `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (the privacy text names the platforms), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP1 known platforms | as Q40.345 | `pnpm test packages/server/test/intake` |
| KIMP20 complete reading | 100 %, with 100 random stops of the job (seeded) | the same |
| K1 isolation leaks | 0, the new procedures and the job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KIMP22 secrets | 0 | the same run |

## What changes for people using the app

Nothing until staff switch on `intake.core` and a platform's key. Then an import can be started from a connected platform through the API; the screens come with the owner's mockups.

## Frozen clauses changed

None.

## Out of scope

- Writing records, the preview itself, undo (TIMPS). Configuration changes (TIMPC). File bytes (TIMPF). The schedule and the cut-over (TIMPD).
- Salesforce's and Zoho's profiles: their own tracks.
- Any screen (builder rule 16).

## Decisions taken by default

- A vendor that merges later needs no change here but its profile, which it brings itself.
- A read waits inside the run, not in a queue of its own.

## Screens for later

Picking a platform, the list of objects with counts, the progress of a read with its wait or stop reason, "sign in again": `intake.sources.list`, `intake.sources.objects`, TIMPS's `collect.start` and `projects.get`.

## Step outline

Tier and effort are suggestions. "Independent" means an agent that did not see the work; where the
house rule asks for Fable, the line goes to `autobuild/FABLE_OWED.md`. The gates follow
`autobuild/CHAIN_D.md`.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVWS01 | What TIMPS1 and TIMPP built; the plan of the joints | test | The names confirmed or corrected; the cases of Q40.338 and Q40.344 written first | opus, high | opus, high | Q40.338, Q40.344 |
| TIMPVWS02 | Projects and what is there | build | Q40.335 and Q40.336 with their contract, handlers and isolation inputs; Q40.343 | opus, high | opus, high, independent | Q40.335, Q40.336, Q40.343 |
| TIMPVWS03 | Collecting | build | The connected branch of the job | opus, high | opus, high, independent | Q40.337, Q40.339 |
| TIMPVWS04 | Stopping, waiting, what changed | build | Every case of Q40.338; runs of kind `changes` | opus, high | opus, high | Q40.338, Q40.340 |
| TIMPVWS05 | Settings, and the profiles | build | Q40.341, Q40.342 with fixtures | opus, high | opus, high | Q40.341, Q40.342 |
| TIMPVWS06 | The whole path (needs TIMPS in `main`) | test | Q40.345 | opus, high | opus, high | Q40.345 |
| TIMPVWS07 | Harden | harden | The review reads projects, procedures and the job for another tenant's data and rights lost in between; repairs with a test each | opus, high | fable, high, independent (isolation and permissions) | Q40.335 to Q40.345 |
| TIMPVWS08 | Acceptance and documents | accept | `pnpm accept:run --only verify,check:selftest,frozen:reviewed,kpi:k1,kpi:k2 --strict`; the KPIs; Q40.346 | sonnet, medium | opus, medium | all |

Order: as numbered.
