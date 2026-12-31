# Spec of track TIMPVW: connected platforms in the import

A read from a connected platform becomes part of an import: the job fills staging from it, and the
profiles make the tables of known platforms ready without mapping. A person connects the platform, chooses what to
bring in, starts and follows the read on the import page.

The design is `docs/design/part-40-sources.md` (called "the design" here), part of `docs/design/part-40.md`, with
`docs/design/part-40-core.md` ("the core"). Step ids are `TIMPVWS01` to `TIMPVWS08`, some with a letter. No migration, no
online step. Branch `claude/final-build-timpvw-e`. **Needs in `main`:** TIMPV1, TIMPS1 and TIMPP, which are there; step S06
also needs TIMPS, and the screens (S06a to S06c) need TIMPSC. The vendor tracks in `main` at planning time are included; none is waited for. The chain rules are
`autobuild/CHAIN.md` with the differences of `autobuild/CHAIN_D.md`.

This file was checked line by line against `main` at c504fa1d6. The merged code is right where a name differs; what was
corrected stands at the end.

## Where the track starts

- `intake/sources/run.ts` (`openSource`, `askSource`, `readSlice`) and `intake/sources/wait.ts` (`nextWait`) are built and called by tests only. TIMPS1 has projects, runs, staging and the job `intake.collect` with a registry of collectors (`registerCollector`, `intake/collect.ts`), in which nobody reads the kind `connector`: such a run ends as `source_not_available`.
- What design section 8 wants from TIMPS1 is all there: `source_config`, `connection_id`, `progress` and `cursor` (1,048,576 bytes each), the state `paused`, `intake_source_info` with the kinds `fields`, `pipelines`, `users`, `files` and `deleted`, `beginObject`, `stagePage`, `endObject`. **No migration is needed.**
- Eight sources are registered. With objects of the vendor's own: `pipedrive`, `jobber`, `google_contacts`, `microsoft_contacts`. With tables the customer made: `google_sheets` (needs the parameter `spreadsheets`), `airtable`, `monday`, `notion`. ServiceTitan is not in `main`.
- TIMPP's profiles are `templates/crm/intake/profiles/*.json`, made from exports. `matchProfile` and `planFromProfile` of `@erp/intake` are called by no server code, and no track was given that (`docs/DECISIONS.md`, line of TIMPPS10): this track does it, in the one place that waits for it (`proposeAll` of `intake/propose.ts`).

## Used, not built anew

| Need | What is used |
| --- | --- |
| Calls to a vendor, tokens, refresh, the gate | `openSource`, `askSource`, `readSlice` over `callConnector`; the eight sources |
| Waiting after a refusal | `nextWait` |
| Column names | `joinFields`, `uniqueColumns` (`sources/cells.ts`) |
| Staging, the place of a run | `beginObject`, `stagePage`, `endObject`, `addSourceInfo` (`stage.ts`); `saveProgress`, `saveCursor`, `moveRun` (`store.ts`) |
| The job, the person of a run, its end | `workOnRun`, `recipientAccess`, `registerCollector`, `commitInSlice` |
| A limit an hour | `takeHourlySlot` |
| Page, frame, steps, following a run | TIMPSC's `/settings/data-imports`, `Frame.tsx`, `steps.ts`, `useActiveRun`, `refusals.ts` |
| Connecting, signing in, a connection's state | `connections.*`; `oauth-accounts.tsx` of `/settings/connections` |
| Who uses a connection | `connectionUses`; the kind `intake_project` is registered already (`connectors/uses.ts`) |
| Mapping | `matchProfile`, `planFromProfile`, `profileSchema` (`@erp/intake`) |
| Fakes, faults, stops, search for secrets | `test/intake/sources/kit.ts`, `long.ts`, `fakes/`; `test/connectors/needles.ts` |

No package is added.

## Requirements

- **Q40.335 Connected projects.** An intake project can name a connection and a source; creating it checks that the connection is the tenant's, active, of one of the source's connectors, that the keys are on (`intake.core`, `connectors.core`, the connector's and the source's), and that the person has `config.edit.workflows` and the project's rights. The vendor account behind the connection (review line V6) is asked for and saved with the choice; where the vendor has no account id (`google_sheets`) `null` is saved and only connector, host, pin and the time of the sign-in are compared. **The account is set once** (core design, 4.2): another one is refused as `other_account` and needs a project of its own; none becomes one only while the project has no link and no staged row. A project of a connection takes no files. Codes only, never a vendor's text.
- **Q40.336 What is there.** Procedures `intake.sources.list` (the sources whose keys are on, with their connectors and parameters), `intake.sources.create`, `intake.sources.objects` (one page of objects with counts), `intake.sources.choose` (objects and parameters, saved in the project) and `intake.sources.get` (the choice, and of the last read each object with state, rows, code and notices), with isolation inputs. `list` and `get` have `effect: 'read'`; `objects` has `effect: 'change'` like `connections.test`, because it calls the vendor and writes call records; so have `create` and `choose`. What changes is refused from a preview. `intake.collect.start` of a connected project refuses a person without the right before it changes a run. At most one question to the vendor in a request (a hosted function ends after 30 s), a limit an hour for each connection, and none while a read of that connection is at work.
- **Q40.337 Collecting.** `intake.collect` for a connected source: for each object in the order chosen the fields first, asked anew in every run and saved in `intake_source_info`; then `beginObject`, `readSlice` and `endObject`. Rows (`stagePage`) and the place (`saveProgress`, `saveCursor`, all of `ReadState`) in one `commitChange(ctx.db, …)`, guarded by the run row and the number of its place, so that two jobs of one run never both save. `ctx.commit` only for the last write: it closes the event, and a later `again` would be skipped. One read at a time per connection; of two runs that both claim it the earlier claim goes on and the other gives its own back, so that neither waits for ever. A table that somebody emptied beside our commit is noticed by its count of rows and read again. The names of the columns saved with the fields are those of the staged table. A table that is not chosen any more, or was left out, is `stale` and in no plan.
- **Q40.338 Stopping and going on.** A crash after any page, a wait, a worker change: every row is kept once. `signed_out` and `connection_off` pause the run with the code and it goes on from its cursor; Before a run ends as `done`, each object read has a `ready` table still; one the erasure of a person made stale is read again. `cursor_expired` reads that object's fields again and starts it again, with the size the stopped read had, at most three times in a run, then the run pauses with the code; the lists (fields, pipelines, users, files) are bounded the same way, and by their pages; a page that cannot be saved three times in a row fails the run with `internal`, counted in a write of its own; a slice the runner cut off, a run that ended, a table that went stale and a busy workspace are told apart from that. `quota_spent`, and `unavailable` when the 24 hours of design S6 are over, pause the run, because a failed run is not resumed; the limits of design section 4 and `intake.rows` stop it with their code. A run that never gets to a page ends in a pause, never in an endless `again`.
- **Q40.339 The person, each slice.** The job runs for the owner of the project and checks at each slice that they are still a member with the right, the keys are on, and the connection is the same one with the same connector, host, pin and vendor account; status, pin, host and the time of the last sign-in are compared once more inside the commit of every page, so that no page after a new sign-in is saved before the account was asked again. Another account, connector or host pauses the run with `connection_off`; its rows and marks are never mixed with those of the first. Another pin alone (`connectionPin`) starts the object under way again.
- **Q40.340 What changed.** A run of kind `changes` passes `since` or the mark of the last complete run, per object and only for the same vendor account, the same for the whole read; that time is the start of the object's last complete read, whole or of changes, less five minutes; for `full` objects unchanged rows are told by `changedAt` and not staged; a row without one is always staged and its hash decides. **Of a row and a deletion of one id in one run the later one counts**; in one page the row. Ids in `deleted` are kept in `intake_source_info` (kind `deleted`, this run's id), at most 250,000 for each object, and count as true only once the read of the object is `done`. `cursor_expired` and the notice `changes_not_kept` in such a read start a whole one, bounded. TIMPD starts such runs; here they are proved by a test that calls the collector.
- **Q40.341 Settings of the old system.** Pipelines, users, fields with their options and the list of files are saved in `intake_source_info` for TIMPC, TIMPCP and TIMPF, in the shapes of design section 4 (`SourcePipeline`, `SourceUser`, `SourceField`, `SourceFile`). A source that has none, or refuses one of them to this person, does not stop the import; it is said.
- **Q40.342 Profiles.** A matching profile goes before the rules (core 5.2) in every project: those of the exports for files, and for a connected project the one of its source. Design section 8 with one change: the API's tables of Pipedrive, Jobber and the address books (Google and Outlook contacts) get profiles of their own beside those of the exports (`templates/crm/intake/connected/<source>.json`), since the same words mean other things there (an id where the export has a name); each with a fixture from the fake, held against a list of what every standard field must fill that somebody else wrote before the profile. The profile says which objects are taken when nobody chooses. The sources with tables of the customer's own go through the rules.
- **Q40.343 One table type.** The declarations of `sources/table.ts` go; the types come from `@erp/intake`.
- **Q40.344 Isolation.** The K1 cases of design section 5, a connection signed in to another vendor account between two slices, the case `tenant job intake.collect` with a connected project, and a planted vendor token looked for in every answer of the group `intake`, in staging, runs, audit, outbox and logs.
- **Q40.345 Whole path.** The fake Pipedrive account, read, planned by its profile, previewed: 100 % of its rows end as create, update or skip with a reason, at least 95 % of standard fields mapped without a correction (KIMP1).
- **Q40.346 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Connect a new source to the import"), `docs/RUNBOOK.md` (a read that waits or stopped), `docs/THREAT_MODEL.md`, `docs/HUMAN_TODO.md` (the privacy text names the platforms; the lines that wait for this track), `docs/BUILD_REPORT.md`.
- **Q40.347 Screen: connect.** "Start a new import" offers a connected platform beside files. The person takes a connection that is there or makes one: a token with a help text for the vendor (where it is found, that it can write, that the app only reads), tested before it is used; or a sign-in, where the connector has one, with the way back to the import; "Sign in again" when the vendor refused. Without the right the page says whom to ask. A token is nowhere but in the open form. Board order 507: files stay the first way offered; a pasted token has its own key, off, and is offered nowhere while the vendor's terms forbid it or are unclear.
- **Q40.348 Screen: choose, start, follow, go on.** The objects with counts where the platform tells them, the profile's ticked at first; parameters such as the links of sheets, with `connectors:google_sheets.importNote` beside the start; start and start again; each object with its state, rows, what was left out and why; the reason of a wait with its time, of a pause with what the person does; going on, also days later.
- **Q40.349 Words and the browser.** Every code a read can show has a text in both locales. One walk through both screens in a browser with accessibility scans, and at least as many seconds taken out of old specs: the suite's limit is not raised. K6 and the first load stay within their limits.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KIMP1 known platforms | as Q40.345 | `pnpm test packages/server/test/intake`; the 95 % of fields for all four profiles in S05c, against the lists of S05; the whole path in S06; always the three numbers: standard fields, those with a place, those mapped |
| KIMP20 complete reading | 25,000 rows in 250 pages once, with 100 seeded stops, 20 at each of five places; each of the eight sources with ten | `stops.slow.test.ts` with `ERP_SLOW_TESTS=1` (gates of S04, S05b, S07 and S08), `all-sources.test.ts` |
| K1 isolation leaks | 0, the new procedures and the job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| KIMP22 secrets | 0 | `all-sources.test.ts` |
| K6 navigation | p95 at most 150 ms, first load within its limit | `pnpm kpi:k6 --gate`, S06c |

## Cases

Written before the code. A test proves a case when its title holds the number and a colon (`CW7: …`). No case is left out;
one that turns out wrong is changed here by the planner, not by a builder.

| No. | Case | Step |
| --- | --- | --- |
| CW1 | Two objects read to their end: every row once, `ready`, fields saved, the run `done` | S03 |
| CW2 | A slow source (12 s worst case for a page) gets its page in every slice; the time asked for the account counts | S03 |
| CW3 | A run that gets no page for 20 slices in a row, with no wait asked for, pauses as `unavailable` | S03 |
| CW4 | Two jobs of one run at once: one saves, the other writes nothing, its event is done and the run is still `running` | S03 |
| CW5 | Two projects on one connection: the second waits without a call; after a pause or end of the first it reads. A run that stood still for over two hours with its claim wakes while the other reads: it gives its claim back, and neither waits for ever. A wait of an hour makes at most 16 commits | S03 |
| CW6 | The owner is no member any more, or has lost the right: no call, `no_access` | S03 |
| CW7 | A key switched off, a connection disabled or removed between two slices: `connection_off`, no call | S03 |
| CW8 | Another account, another host between two slices: `connection_off`, no row of the second; back to the first: it goes on | S03 |
| CW9 | Another pin alone, the account known and the same: the object under way starts again, earlier objects stay | S03 |
| CW10 | An object that is chosen no more is `stale` after the next read and in no plan | S03 |
| CW11 | Column names that are blank, equal or longer than allowed: those of the fields saved are those staged | S03 |
| CW12 | Ids given twice on two pages: one row, the later; the difference is noticed, and no object is read again for it | S03 |
| CW13 | 100 seeded stops of the job, 20 at each of five places: every row once | S04 |
| CW14 | `signed_out`: paused; signed in again and started: it goes on from its place | S04 |
| CW15 | `rate_limited`, `unavailable`: waits by `nextWait`, the run counts as moving; after 24 h paused as `quota_spent` or `unavailable` | S04 |
| CW16 | `cursor_expired`: fields asked anew, the object read again, the size kept; the fourth time paused; started again it has three more | S04 |
| CW17 | A page that cannot be saved: the third time in a row `internal`; twice and then well: nothing lost. The answer of a commit is lost although the page was saved: the read goes on, the page is there once | S04 |
| CW18 | The runner cuts a slice off, the workspace is busy, the run is cancelled: none counts as a failed page | S04 |
| CW19 | The erasure of a person makes the table `stale` during the read: that object is read again, also one that was finished before the object being read, and one that is hit between the last page and the end of the run | S04 |
| CW20 | `not_allowed` or `not_found` on one of three objects: the others are read, the run is `done` and says so; on all three: `failed` with the code | S04 |
| CW21 | `too_large` for one row, `bad_answer`: that object is left out like CW20 | S04 |
| CW22 | More rows or bytes than the limits: `failed` with `too_many_rows` or `too_many_bytes`; what was staged is in no plan | S04 |
| CW23 | A list whose cursors never end, repeat or expire: bounded, and the pages wait as the pace says | S04 |
| CW24 | A wait of a day: no slice asks the vendor before it is over, and the sweep leaves the run alone | S04 |
| CW25 | Changes by `since`: only what changed is asked for and staged; the time is the start of that object's last complete read, whole or of changes, less five minutes; so after two reads of changes in a row | S04a |
| CW26 | Changes by mark; an expired mark, and `changes_not_kept`: a whole read, once | S04a |
| CW27 | Changes of a `full` object: older rows are not staged, rows without a time are | S04a |
| CW28 | A row, then its deletion on a later page: gone. A deletion, then a row: a row. Both in one page: a row | S04a |
| CW29 | A read that stops before its end names nobody as deleted; nor does one with `too_many_folders` | S04a |
| CW30 | Marks of another account are not used; a mark that does not fit is not kept, and the next read is whole; so it is where the account has no id | S04a |
| CW31 | Pipelines, users and files saved in their shapes; a second run with fewer pages, or a second try in one run, leaves no old page | S05a |
| CW32 | `not_allowed` for users: said, and the import goes on | S05a |
| CW33 | A list that is asked by page number twice gives an item once | S05a |
| CW34 | Each of the eight sources reads its fake to the end through the job, with ten seeded stops | S05b |
| CW35 | Each source with a profile is planned by it, those with tables of the customer's own by the rules | S05b |
| CW36 | Nobody chose: the objects the source's profile names are read; a source without a profile ends as `nothing_chosen` | S05b |
| CW37 | A planted token of each source is in no answer, table, run, audit row, event or log of its whole read | S05b |
| CW38 | The second job of a run begins an object while the first is at its second page: the pages of the first are not lost without a word, the object is read again; also when both pages have the same number of rows | S03 |
| CW39 | A sign-in to another account between the question for the account and the save of a page: the page is dropped, the account asked anew, the run pauses. The same account: the read goes on from its place. No account id: everything the run read before is read again, and no row of the earlier sign-in stays | S03 |
| CW40 | A list of fields started again with fewer pages: no column of the first try stays | S04 |
| CW41 | An object of a read of changes started again: no deleted id of the first try stays, the count begins at 0 | S04a |
| CW42 | `collect.start` by a person without the right, for a new and for a paused run: `FORBIDDEN`, no run and no place changed | S02 |
| CW43 | `choose` finds another account than the one saved: `other_account`; none saved and rows staged: the same | S02 |

## Handed to this track by earlier ones

Each line of `docs/`, `autobuild/FINDINGS.md` and the hand-overs that names TIMPVW, with its answer.

| From | What | Answer |
| --- | --- | --- |
| TIMPV1 | Save all of `ReadState`; bound an `onPage` that always fails; bound pages and repeated cursors of the lists; key deleted ids and limit them; keep the vendor account | Q40.337, CW17, CW23, Q40.340, Q40.339 |
| TIMPV1 | "Nobody was removed" only once `done`; a lookup's `not_found` believed only from a source that proved the account alive | CW29; the account is asked before every read; nothing is deleted by this track |
| TIMPV1-F2 | `call.ts` | Answered: belongs to the owner of that file; not touched |
| TIMPV1, design | An id that also comes as a row is a row | Replaced by the line below: decided for "the later one counts" |
| TIMPVM-F2, Google | The later of a row and a deletion counts | Q40.340, CW28. A person moved between folders comes as deletion and row; which of the two is later is the source's word, and both sources hand the row on last |
| TIMPVM | `since` the same for a whole read; the account compared beside the mark before every read; `unavailable` at the end is not read; a whole read after `cursor_expired` and `changes_not_kept`; `too_many_folders`; many pages of deletions | Q40.339, Q40.340, CW26, CW29, CW30; pages with deletions only have no limit but the runner's |
| TIMPVM | A `done` without a row but with `default_folder_unknown` and `changes_not_kept` says nothing | S04a: no `since` and no mark is kept, the notice stays |
| TIMPVM, threat model | Disable the connection when an import is over | Answered: not by itself, since the trial period (TIMPD) reads on and other modules may use it; the RUNBOOK says it |
| TIMPVH | A read is tied to host and `connectionPin` of its first slice | Q40.339, CW8, CW9 |
| TIMPVA | Between questions wait `maxCalls` times `minIntervalMs`; count refusals of lists; one object of a connection at a time | CW5, CW23 |
| TIMPVA | `not_allowed`, `not_found` on one table concern that table; `signed_out`, `connection_off`, `rate_limited`, `quota_spent` the whole connection | CW14, CW15, CW20 |
| TIMPVA | Restart keeps the size, three at most, lists too; the account kept with the state (finding G6) | CW16, CW23, CW8 |
| TIMPVA | Tests named `known gap:` for what the caller has to do; they turn red when product code calls `askSource` or `readSlice` | Turned round by the step that adds the caller: the one of the lists in S01, the other three (`airtable-harden.test.ts` two, `airtable-signin-harden.test.ts` G6) in S03. The gaps of others keep their tests |
| TIMPVA | No pace over all workspaces; a bad server client answers `refused` | Known limits; `refused` leaves the object out, its text says "tell support" |
| TIMPVJ | `fields` anew in every run; the account before each slice; restarts bounded; `parent_gone` is no deletion; formulas and addresses stay text | Q40.337, Q40.339, CW16; notices are counted, never acted on; staging holds text only |
| TIMPVJ-P4 | `Paged` has no `waitMs`; a page limit for each question | CW23: the caller paces by the source's `pace`. `Paged` stays as it is |
| TIMPVD | Nothing deleted on `not_found`; `cursor_expired` of the list of boards; a smaller size kept | CW20, CW23, CW16 |
| TIMPVD | Stop at half of the vendor's calls a day | Answered: not built. `account` does not hand the tier on; a spent quota pauses the run and is said. A known limit in S08's documents |
| TIMPVN | Deletions need a full read and a comparison | TIMPD's; `list_may_be_short` and every other notice is kept for it |
| TIMPVN | `not_allowed` of `users`; match people by id; `since` less five minutes | CW32, CW33, CW25 |
| TIMPVG | Size after `too_large`; a sheet whose first page is `cursor_expired` asks its fields first; two tokens taking turns; an id on two pages: the later | CW16, CW23, CW12. The runner's own bound (500,000 empty pages, a week of waits) and `objectRows` end such a read |
| TIMPVG, TIMPVM, TIMPVN, TIMPVA, TIMPVD | Texts of notices and codes; `importNote`; a choice for private matters | S02 adds the texts of the read's codes (`connectors.importErrors.*`); the rest in S06c (Q40.349), `importNote` in S06b. The profiles of the address books take no private matter (birthday, spouse, children) |
| Threat model 1603 to 1605, 1640 | The person's right at the start and in each slice | CW42, CW6 |
| TIMPPS10 | Who calls `matchProfile` and brings the profiles to the server | Q40.342, S05 and S05c |
| TIMPD (`docs/design/part-40-changes.md`, 4.3) | One place for `since`, mark and mode (`readFrom`), one after each page (`markSeen`) | S04a: `readFrom` in a file of its own, `onRows` as a hook that does nothing here |
| Hand-over of chain D | This track builds the screens of connected platforms | Q40.347 to Q40.349, S06a to S06c, on TIMPSC's page (board order 79, point 3; orders 471 and 507; `autobuild/UI_DEFERRED.md`, "Track TIMPV1", four rows) |

## Shared with other tracks

Read from the branches on 30 December 2026. New code stands in the new folders `intake/connected/` and
`test/intake/connected/`; TIMPSC's test reads the codes of the files directly under `intake/`, so codes of this track stay in that folder.

| File | Tracks | What this track changes | Size |
| --- | --- | --- | --- |
| `packages/server/src/intake/store.ts` | timps, timps2, timpc, timpu, timpsc | `SourceConfig` (two members nullable), `createProject` takes a `source` | under 15 lines |
| `packages/server/src/intake/uploads.ts` | timpu | one line in `insertSource`, one import | 2 lines |
| `packages/server/src/intake/collect.ts` | timpu | one member of `CollectSlice`, one of `CollectAnswer`; not near its lines (about line 30, `failSource`) | under 9 lines |
| `packages/api-contract/src/contract/intake/index.ts`, `packages/server/src/procedures/intake/index.ts` | timps, timps2, timpc, timpsc | one import and `sources` in the list | 2 lines each |
| `packages/server/src/assistant/rules/intake.ts` | timps, timps2, timpc | five rows | 5 lines |
| `packages/server/test/isolation-inputs/intake.ts`, `test/billing-stage/matrix.test.ts`, `test/isolation/intake.test.ts` | timps, timps2, timpc, timpsc, timpu | five inputs, two names, one mount | under 25 lines |
| `packages/server/package.json`, `apps/client/server/index.ts` | timpc | one export; one import and one call | 1 and under 12 lines |
| `packages/i18n/locales/en.json`, `ar-XB.json` | timpu | the group `connectors.importErrors` | 15 lines each, at another place |
| `packages/server/src/procedures/intake/collect.ts`, its contract | nobody on 30 December | one import, one call, one comment (Q40.336) | 6 lines |
| `apps/client/src/views/settings/data-imports/{List,Options,Frame}.tsx`, `steps.ts`, `refusals.ts` | timpsc, timpsb | the choice of a platform; `sourceKind?` in `ImportStep`, `'files'` at the step `files`, the entry `source`; lines | under 65 lines, after TIMPSC is in `main` |
| `apps/client/src/views/settings/{connections,oauth-accounts}.tsx` | nobody on 30 December | exports; the link back to the import | few lines |
| `tools/e2e/reset.mjs`, `e2e/extras/data-imports-*.ts`, `e2e/connections.spec.ts`, `e2e/a11y/connections.spec.ts` | timpsc, timpsb | keys of Pipedrive for `gallery`; one walk; visits merged | |
| `docs/DECISIONS.md` | all | a section of its own, not at the end of the file | |
| **Not touched** | | `jobs/intake-run.ts`, `jobs/intake-sweep.ts`, `intake/{stage,settle,mark,jobs,settings,plan}.ts`, `procedures/intake/{projects,files,plan}.ts`, `contract/intake/{projects,plan,codes}.ts`, `packages/server-admin`, `packages/db`, `test/isolation-jobs/intake.ts` | |

Changed by nobody else: `jobs/intake-collect.ts`, `intake/propose.ts`, `jobs/intake-propose.ts`, `intake/sources/**`,
`apps/worker/src/main.ts`, `templates/crm/intake`.

After the merge of TIMPSC its lists of codes (`@erp/api-contract/intake-codes`) gain the conflicts of this track
(`not_a_files_project`, `not_a_connected_project`, `other_account`, `connection_busy`) if its test asks for them, with their lines in
`refusals.ts`: part of the merge before S06. **For TIMPSB:** `steps.ts` gets `sourceKind?` (S06b); its two entries leave it out and are drawn for both kinds.

## What changes for people using the app

Nothing until staff switch on `intake.core` and a platform's key. Then an import can be started from a connected platform
on the import page, and a file that is the export of a known system is planned by its profile.

## Frozen clauses changed

None. No contract in `docs/contracts` names the intake, and no file of `test/contract` is changed.

## Out of scope

- Writing records, the preview itself, undo (TIMPS, TIMPS2). Configuration changes (TIMPC). Matching old users to people (TIMPCP). File bytes (TIMPF). Starting runs of changes, the schedule and the cut-over (TIMPD).
- Salesforce's and Zoho's connected profiles: their own tracks (those of their exports are in `main`).
- Match, what the AI may see, undo (TIMPSC); preview and report (TIMPSB). Any change of the sign-in itself or of its callback.
- "The import is over: remove the connection?": the connection stays, the RUNBOOK says it.
- A budget of calls a day for a vendor; a pace over all workspaces.

## Decisions taken by default

- A vendor that merges later needs no change here but its profile, which it brings itself.
- A read waits inside the run, not in a queue of its own.
- **Budget.** The connected collector works 15,000 ms (`SOURCE_LIMITS.sliceMs`), not the 12,000 of `COLLECT_SLICE_MS`: a source may need 12,000 for one page and `readSlice` starts none that does not fit. 5 s of the runner's 20 are left to save.
- **One object against all.** `not_allowed`, `not_found`, `too_large`, `bad_answer` and `refused` concern the object: it is left out, the others are read, and the run says which and why. `signed_out`, `connection_off`, `quota_spent`, `unavailable` and a fourth `cursor_expired` pause the run. If no object at all could be read, the run fails with the code of the first.
- **The later one counts** between a row and a deletion of one id; the design said the row. The row-wins rule keeps a person who was deleted while the read ran.
- **Another account** needs an import of its own: links are never reused between accounts (CW43).
- **No account id** (Google Sheets, or an address book that does not say): nobody can tell who signed in, so a new sign-in or another pin starts the whole run again, each run begins with all tables out of date, and each read is whole.
- **The place on a connection**: earliest claim first, then run id; a claim that stood still for two hours counts for nobody, its own run included. The one that waits asks after 60 s, then twice as long each time, up to 15 minutes.
- **Waits** longer than 3,000 s are slept in parts, so that the sweep does not take the run for a stuck one.
- **`sources.create` beside `projects.create`**, whose shape stays: other tracks work in that file.
- **At most 200 objects** in one project, 262,144 bytes of marks in one run and 10 codes of notices for each object (the rest as `other`) beside those a decision hangs on, which always keep their name; a mark that does not fit is dropped and the next read is whole.
- **Lists** end at 250,000 items or, for files, 200,000 pages, with `too_many_items`; a cursor that comes again is a bad answer.
- **A profile** is used only when what it does not know fits into the work of one call; else the rules plan everything, as today.
- **Lists for KIMP1** name for each standard field its place or the reason it has none; whoever writes a profile may not change them.
- **Files** can be listed for TIMPF, not read.
- **The connection stays on** after an import.

- **After a sign-in** the browser still returns to `/settings/connections`, since the callback belongs to the sign-in; that page then offers the way back to the import. The browser keeps two or three ids for it, for 30 minutes.

## Screens

They stand on TIMPSC's page (`/settings/data-imports`), whose names and frame are used, not made again: `Frame.tsx`, `steps.ts`,
`useActiveRun`, the shared query keys, `refusals.ts`. Its rules for screens, first load and pictures (its SPEC, sections 3 to 6) hold.

| Screen | Page and parts | Operations | Later, as blocks | Why not now |
| --- | --- | --- | --- | --- |
| Connect a platform (S06a) | the dialog "Start a new import"; the form and button of `/settings/connections` | `intake.sources.list`, `.create`; `connections.types`, `.list`, `.create`, `.update`, `.test`, `.oauth.*` | `form` with an operation; the sign-in stays a page of its own kind | TBLK3; a secret and a way to a vendor and back |
| Choose, start, follow, go on (S06b) | a step `source` in the place of `files`; `Table`, `Checkbox`, `Progress`, `Alert` of `@erp/ui` | `intake.sources.objects`, `.choose`, `.get`; `intake.collect.start`, `runs.cancel` through the frame | `list` over a view `intake.sources` with an action on the ticked rows | TBLK2, TBLK3, TBLK5 |

No block and no part of `@erp/ui` is new. If TBLK2, 3, 5 and 6 are in `main` when S06a begins, the two are built as configured pages.
The report of each step has `NOT FROM BLOCKS: <screen>: <reason>, later TBLK12`.

## Step outline

No agent runs on Fable. The one review the house rule wants from Fable (S07) is made by Opus at high effort here, and the
line goes to `autobuild/FABLE_OWED.md`; the chain session starts it.

| Step | Title | Kind | Build | Review | Group | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIMPVWS01 | The joints: one table type, the choice in a project, the state of a read | build | opus, high | opus, high | A | Q40.343, Q40.335 |
| TIMPVWS02 | Projects and what is there | build | opus, high | opus, high, independent | B | Q40.335, Q40.336, Q40.344 |
| TIMPVWS03 | Reading a connected project | build | opus, high | opus, high, independent | B | Q40.337, Q40.339 |
| TIMPVWS05 | Profiles before the rules: the wiring, and what each platform must fill | build | opus, high | opus, high | B | Q40.342 |
| TIMPVWS05c | The profiles of four connected platforms | build | sonnet, high | opus, high | B | Q40.342 |
| TIMPVWS04 | Stopping, waiting, going on | build | opus, high | opus, high | C | Q40.338 |
| TIMPVWS04a | What changed | build | opus, high | opus, high | D | Q40.340 |
| TIMPVWS05a | Pipelines, users and files | build | sonnet, high | opus, high | D | Q40.341 |
| TIMPVWS05b | All eight sources through the job | integrate | opus, high | opus, high | E | Q40.337, Q40.338, Q40.342, Q40.344 |
| TIMPVWS07 | Harden | harden | opus, high | opus, high, independent (isolation and permissions) | F | Q40.335 to Q40.344 |
| | **Pause** until TIMPS and TIMPSC are in `main`; merge | | | the difference since S07, with S06's review | M | |
| TIMPVWS06 | The whole path (needs TIMPS in `main`) | test | opus, high | opus, high, independent | G | Q40.345 |
| TIMPVWS06a | Screen: connect a platform (needs TIMPSC in `main`) | build | opus, medium | opus, high, independent | G | Q40.347 |
| TIMPVWS06b | Screen: choose, start, follow, go on | build | opus, medium | opus, high, independent | G | Q40.348 |
| TIMPVWS06c | The texts still missing, and the walk with its room | integrate | opus, medium | opus, high, independent | G | Q40.349 |
| TIMPVWS08 | Acceptance and documents: the KPIs, `kpi:k1` and `kpi:k2` with `--gate`, `pnpm accept:run --only check:selftest,frozen:reviewed --strict`, Q40.346 | accept | sonnet, medium | opus, high | | Q40.346 |

The order is as listed and always works one after another. The steps of one group share **one** whole `pnpm verify`, made by the
track session on the commit that holds them all, reviewed; the first step of the next group cannot pass without it
(`autobuild/PLAN_REVIEW.md`). Side by side may be built, because they own different files and `state.ts` is frozen: S02, S03 and
S05 after S01, with S05c after S05; S04a and S05a after S04.

## Corrected against main c504fa1d6

Paths are below `packages/server/src/` where none is given.

- **The spec said** `sources/run.ts` holds `nextWait`; it is `intake/sources/wait.ts:33`, and `askSource` (`run.ts:705`) was not named: it neither waits nor counts, so the caller does.
- **"If one of them is missing, the first step stops"**: nothing is missing; checked (`intake/store.ts:69, 242, 659, 694`, `intake/stage.ts:428, 624, 710, 743`, `intake/collect.ts:103`).
- **Profiles make tables ready**: no server code calls `matchProfile` or `planFromProfile`; one comment waits at `intake/propose.ts:312`. Q40.342 now holds the wiring, for files too (core 5.2).
- **"Aliases" in the existing profiles** (Q40.342): not possible as such. `person organization` of the export is a name, looked up by a column (`templates/crm/intake/profiles/pipedrive.json`), `org_id` of the API an id; owners are an e-mail address there and an id here; the format refuses an alias twice in a table (`packages/intake/src/profile.ts`). Now profiles of their own, for connected projects only.
- **"The profile says which objects are taken"**: the format has no member for it and refuses unknown ones. Now derived from `fileNames` of the tables that become records.
- **ServiceTitan** is not in `main`: no profile. The condition is gone from the requirement.
- **Time of a slice**: the job hands 12,000 ms on (`jobs/intake-collect.ts:14`), `readSlice` starts a page only when its worst case still fits (`run.ts:938`), and sources need up to 12,000: they would answer `again` for ever. Now 15,000 for this collector, and a bound on slices without a page (CW3).
- **"Three times in a row fails with `internal`"**: `readSlice` catches what `onPage` throws, logs it and answers `again` (`run.ts:999` to 1004), so no count survives by itself. Now counted by the collector, in a commit of its own, with the cases that are none told apart (CW17, CW18, CW19).
- **"S6's 24 hours"** hold for `unavailable` too (`wait.ts:43` to 45); without a word on it the run would have failed. A read that waited a week in all also ends as `quota_spent` (`run.ts:774`).
- **`cursor_expired` at the start**: `readSlice` answers it also for a saved state that it cannot have written (`run.ts:925`); the same path, the same bound.
- **The account**: `SourceConfig.account` was `{ id: string; label: string } | null` (`intake/store.ts:69` to 74), a source answers `null` for both (`sources/define.ts:233`; `google_sheets` does). Widened. Not every platform can tell two accounts apart; said in Q40.335.
- **Host and pin** were not in Q40.339 as such: `connectionPin` (`connectors/store.ts:139`) changes with every edit of a connection but not with a new sign-in, so it cannot stand for the account; `integration_oauth.connected_at` changes only when a person signs in (`connectors/oauth/store.ts:305`) and does.
- **Creating a project**: `createProject` writes the kind `files` only (`intake/store.ts:1063`), and `projects.create` takes a name and options (core 4.3). It stays so; the connected project has a procedure of its own. `insertSource` (`intake/uploads.ts:130`) would have taken files into a connected project; now refused.
- **Another account**: the plan's first form let `choose` move a project to another vendor account. `tenant.intake_links` is keyed by project, object and source key, so id 17 of the second account would have updated the record of id 17 of the first; the core design says the account "is set once" (`docs/design/part-40-core.md:265`). Now refused (CW43).
- **Two procedures** in Q40.336 could neither save the choice nor show what was left out: now five.
- **`effect` and the grant**: the contract's member is `grant` (`packages/api-contract/src/contract/connections.ts:14`); the group `intake` has none, so the new procedures name it themselves.
- **The person**: the collector is not given the person's access (`_owner`, `jobs/intake-collect.ts:67`), and `openSource` checks no person (`run.ts:268`). `CollectSlice` gets it.
- **Kind `changes`**: `workOnRun` finds runs of the kind `collect` only (`jobs/intake-collect.ts:67`) and `RUN_JOBS` (`intake/store.ts:232`) has no `changes`. Neither is changed: a test calls the exported collector; TIMPD adds topic and job.
- **"An id that comes both … is a row"** (Q40.340): `main` holds both rules (`docs/ARCHITECTURE.md`, near 12163, and `docs/DECISIONS.md:17542`; `sources/google_contacts.ts:10`). Decided for the later one.
- **"kept where TIMPS1 gives them a place, else only counted"**: there is a place (`stage.ts:737`, kind `deleted`).
- **"for `full` objects"**: these are `deal_products` of Pipedrive, five of Jobber's, the groups of both address books, and everything of Google Sheets, Airtable and monday.com. Airtable never says when a row changed.
- **`progress`** is emptied by the sweep but for `since` and `mark` (`jobs/intake-sweep.ts:532`), and a run that has not moved for an hour is asked again: hence `since` with account, and waits in parts.
- **`TIMPC and TIMPF`** (Q40.341): TIMPCP reads the users.
- **Q40.343**: `test/intake/sources/microsoft-notices.test.ts:31` names `table.ts`; its list changes with the file.
- **"the same run"**: tests that pin the lack of a caller (`airtable-harden.test.ts:1173, 1719, 1885`, `airtable-signin-harden.test.ts:1412`) turn red with this track; they are turned round, not weakened.
- **Frozen clauses**: "None" is right; the intake stands in no file of `docs/contracts`.
- **Out of scope** named "Salesforce's and Zoho's profiles": those of the exports are in `main`; meant are the API's.
- **"No screens" (builder rule 16)** is over since board order 79, point 3; orders 471 and 507 (`docs/DECISIONS.md:16216`) and `autobuild/handoff/CHAIN_D.md`, section 18, give those of connected platforms to this track, and TIMPSC's spec leaves them out by name. Now S06a to S06c. The two sentences of the design that said otherwise are corrected (`docs/design/part-40.md`, the row of the mapping screen in the table of libraries; `docs/design/part-40-sources.md`, section 1).
- **The right at the start** (design section 5) was asked for by nobody: `procedures/intake/collect.ts` checks no grant. Now CW42.
- **Review of S07 on Fable**: Opus at high effort and a line in `FABLE_OWED.md`. **Order**: S07 before S06 and S08, since S07 needs nothing that waits; what changes after it is reviewed anew.
- **`accept:run --only verify,…`**: that suite is cut off after 1,000 s (`tools/accept/suites.json`), the whole run takes up to 70 minutes here; it is made beside it. `kpi:k1` (240 s) and `kpi:k2` (100 s) are cut off at about what they take here, so S08 runs them directly and `accept:run` the other two.
- **KPI K1**: the case `tenant job intake.collect` exists for files; the connected one is added.
