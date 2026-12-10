# Plan review of track T03

## Round 1 (8 December 2026)

Three read-only critics reviewed the plan: cost and models, step design, and completeness. I
applied every finding. Before applying them I checked the factual ones against the code:
`tools/seed/gallery.test.ts`, `packages/print/test/format.test.ts`, the `t('data.type.<key>')`
labels in `FieldForm.tsx`, the `blocks-ban` rule in `.dependency-cruiser.cjs`, the existing
permissions.md §3.8, the worker start in `tools/dev/stack.mjs`, the 2 MB `/api/*` body limit in
`packages/server/src/app.ts`, `docs/THREAT_MODEL.md`, `docs/security/inventory.md` with
`findings.mjs --inventory`, `packages/builder/src/forms/expr-rules.ts`, and the `InvalidChangeError`
of a change with no event. Every one of them holds.

The plan grew from 27 to 32 steps. The splits renumbered the steps, and every cross-reference in
the briefs was rewritten. Old to new numbers:

| Old | New |
| --- | --- |
| S01 to S07 | S01 to S07 |
| S08 | S08 and S09 |
| S09 | S10 |
| S10 | S11 |
| S11 | S12 and S13 |
| S12 | S14 |
| S13 | S15 and S16 |
| S14 | S17 |
| S15 | S18, S19 and S20 |
| S16 to S27 | S21 to S32 |

### Plan-wide rule: retries and rescues

- Any build, retry or rescue that the tool prints for `fable` starts on `opus` at `high`.
- A review try 3 that the tool prints on `fable` starts on `opus` at `high`, except for steps
  whose planned review is `fable`.
- `max_attempts` is 3.

### The warning "no step of kind harden"

The hardening pass is the set of integrate steps with an independent Fable review: T03S13 (record
store) and T03S21 (files). Both carry the eleven attack cases of design section 5, and T03S21 also
writes the threat-model and inventory rows. Fable also reviews every step that changes isolation
or permissions, and scoped Fable reviews cover the repairs made in T03S28, T03S29 and T03S30.
Renaming one of the integrate steps to `harden` would only replace this warning with "milestone
has no integrate step".

### Cost and models

| # | Finding | Applied |
| --- | --- | --- |
| C1 | Retry rule, `max_attempts` 3 | Yes: rule above, `max_attempts: 3`. |
| C2 | Numbering gets a Fable review (design §5 items 4, 5) | Yes: T03S10 reviewed by fable/high, with a reviewer section on items 4 and 5. |
| C3 | The two browser steps and the speed step get a scoped Fable review | Yes: T03S28, T03S29 and T03S30 reviewed by fable/high, limited to this step's product-code changes that touch isolation or permissions, else one line and end; Q3.30 added to their covers. |
| C4 | Move the CSV export of attachment names into the attachments step | Yes: now in T03S17; T03S24 keeps only `multiReference` ids and numbered columns. |
| C5 | Split the logos, metering, export and deletion step | Yes: T03S18 logos and `files:move-logos` (sonnet high, fable review); T03S19 metering (sonnet medium, no review); T03S20 export and deletion (opus high, fable review). |
| C6 | Narrow the integrate reviews to the step's own diff | Yes: T03S13 and T03S21 reviewers check that each case asserts its title, that the repairs are sound and the threat rows are real, and that `k2.mjs` still fails on a failing case. |
| C7 | Split the record-store suites step | Yes: T03S12 (K2 glob and matrix file, opus high, opus review) and T03S13 (integrate and attack cases, opus high, narrowed fable review). |
| C8 | Data layer on opus, with a reviewer section on the retry predicate | Yes: T03S22 opus/high; the reviewer checks "retry only without an HTTP answer, same `commandId`". |
| C9 | "For the reviewer" sections in the client, speed and docs briefs | Yes: T03S22 to T03S27, T03S30, T03S32. |
| C10 | Attachment widgets on sonnet | Yes: T03S25 sonnet/high, opus review kept. |
| C11 | Acceptance on haiku with `skip_verify` | Yes: T03S31 haiku/medium, `skip_verify: true`. Verify runs inside its `accept:run --only verify,...`, and the step has its own always-run checks, so the validator accepts it. |
| C12 | Docs step on sonnet high | Yes: T03S32. |
| C13 | Record suite durations, raise a limit above about 70 % | Yes: T03S11 does this for K4's limit and T03S30 for `verify` and `test:e2e`. Each raises only its own limit in `tools/accept/suites.json`, with a line in `docs/DECISIONS.md`, and owns that file for it. |

### Step design

| # | Finding | Applied |
| --- | --- | --- |
| D1 | T03S02 would fail verify because of the type-keyed tests | Yes. T03S02 now owns `tools/seed/gallery.mjs`, `index.mjs` and `gallery.test.ts` (`valueFor` gives `[pool id]` for `multiReference` and `null` for `attachment`, exempted like `reference`); the print fixtures and the minimal final format (labels for `multiReference`, file count for `attachment`) in `packages/print/src/format.ts`, `packages/blocks/src/fields/format.ts` and `printValue.ts`; and the two catalog labels. The two types stay out of the schema editor's type choice until T03S27 offers them with the feature gate. A check `pnpm test packages/print tools/seed/gallery.test.ts packages/blocks/test/fields` was added. T03S24 and T03S25 own the print files and run `pnpm test packages/print`. |
| D2 | `packages/blocks` may not import `@erp/records` or `@erp/api-contract` | Yes. T03S03 exports `HistoryEntry` and `HistoryPage` from `@erp/records/model` (with a check). T03S22 defines `FileInfo` and `FileTransfer` structurally in `hooks.ts` and adds the check `pnpm check:imports`. |
| D3 | Numbering race between a create and the reconcile job | Yes. On every publish the reconcile job queues `records.number.fill` for every `autoNumber` field, since the fill is idempotent. T03S10 tests a create made between the publish and the reconcile job. |
| D4 | Missing dependencies | Yes, in the new numbers: T03S07 += S05; T03S08 += S05, S06, S07; T03S10 += S07, S09; T03S06 += S03, S04; T03S17 += S04, S06, S07, S08, S16; T03S16 depends on S05 for the job pattern of `record-jobs.ts`; T03S15 does not read `record-jobs.ts`. |
| D5 | Shared after-write helpers | Yes. T03S07 owns `write.ts` and the history tests, and extracts `afterSave` and `afterRemove`, used by user and system writes. T03S08 (keys) and T03S17 (files) put their calls there. Tests name a cascade that frees a unique key, a job `clear` of a unique reference that removes its key, and a cascade that detaches files. T03S13 and T03S21 confirm them. |
| D6 | Split unique fields and upload/scan | Yes. T03S08 (keys, states, `reconcileFieldSettings`, build job; fable review) and T03S09 (the `config.published` job and the two procedures; sonnet, fable review). T03S15 (procedures and detector) and T03S16 (scan job and sweep). |
| D7 | New isolation ids; no `valid: [404]` | Yes. `uniqueFieldId` comes in T03S09, `attachmentFileId` in T03S15 and `attachmentFieldId` in T03S17; T03S21 also owns `types.ts`. Each brief forbids 404 as a valid status, and T03S09 and T03S15 have a check that greps for it. |
| D8 | Job rules | Yes. A "Job rules" block in T03S05, S07, S08, S09, S10 and S16: guard re-definition with `jobByName`; every `Change` names an event (each maintenance change's topic is given); scheduled or enqueued jobs get an isolation entry with `{ topic: 'job.<name>' }`. T03S05 and T03S16 run `packages/jobs/test/registry.test.ts`. |
| D9 | Browser steps own the gallery seed files | Yes: T03S28 and T03S29 own `tools/seed/gallery.mjs` and `gallery.test.ts`. |
| D10 | Logos only through `storeFile` | Yes, in T03S18: the object store is used for logo kinds only, `uploaded_by` is null, no attachment row is ever made; the security and background usage tests are among the checks (split over T03S18 and T03S19). |
| D11 | `docs/BLOCKS.md` and the no-removal check | Yes. T03S32 may correct only the three sections this track wrote in `docs/BLOCKS.md`, so that file is left out of the no-removal check; every other document only gains lines. |
| D13 | K4 must run the online steps on pre-T03 data | Yes, in T03S11. Before the load, the rehearsal deletes as migrator the history and link rows of the seeded records. The K4 detail reports the rows each step wrote, and a check requires more than 0 for each. T03S11 owns `tools/kpi/test/k4.test.ts`. |
| D14 | Attachment print form | Yes, in T03S25. Format and print keep the file count, because `printValue` is synchronous and must equal `formatValue`; file names are shown only in `FieldValue` through `useFiles`. |

### Completeness

| # | Finding | Applied |
| --- | --- | --- |
| A2 | permissions.md §3.8 already exists | Yes. T03S03 appends the history clause as §3.9, leaves §3.8 untouched, names §3.9 in its record line, and writes one `DECISIONS` line for the deviation from design section 6. |
| A3 | The e2e stack already starts the worker | Yes. The conditional was deleted from T03S29, which now states that `tools/dev/stack.mjs` starts it. |
| A6 | Stale link rows | Yes. In T03S07, under the row lock, a record is changed only when its stored value still holds the target; otherwise the stale link row is pruned (tested). In T03S11, each backfill page locks and re-reads its rows in the transaction that inserts the links (tested with an update in between). |
| A7 | A scan that stays pending | Yes, in T03S16: `{ again: { afterSeconds } }` with growing, capped delays; `failed` with bytes removed after 24 hours; the sweep re-queues old `scanning` rows; tested with a stub scanner that answers pending more than five times. |
| A8 | Threat model and inventory | Yes, in T03S21: rows in `docs/THREAT_MODEL.md` and `docs/security/inventory.md` with test paths; checks `node tools/checks/findings.mjs --inventory` and a grep for the object-key row; reviewed by the Fable reviewer of T03S21. |
| A9 | The `remove`/`ReferencedError` sentence of permissions.md §4.3 | Yes. T03S04 leaves it out; T03S06 owns permissions.md for it, with its record line and sha check. |
| A10 | Body limit of the stand-in upload | Yes, in T03S14: `app.ts` gives only `PUT /api/files/local/upload/:token` the 25 MB limit; tests show more than 2 MB accepted up to the signed size and refused above it; the reviewer confirms every other path keeps 2 MB; `packages/server/test/security` is among the checks. |
| A11 | CSP for the bucket host | Yes. T03S14 notes it in the live test's header, and T03S32 adds the "(from T03)" line to `docs/HUMAN_TODO.md` (with a check). |
| A12 | Attachment ids on the public file route | Yes. In T03S18, `readFile` selects only the kinds `storeFile` stores, with status `clean`, before any object read; an attachment id returns 404 with no object read. The same case is in T03S21's attack case 4. |
| A14 | The SECURITY DEFINER sentence | Yes. In T03S03, T03S04, T03S05 and T03S14 (and the other database briefs), and in T03S13's reviewer list. T03S01 adds a catalog test: every SECURITY DEFINER function in `tenant` and `tenant_fn` has a `search_path` that ends in `pg_temp`. |
| A15 | The builder condition editor | Yes. T03S27 owns `packages/builder/src/forms/expr-rules.ts` and `ExprEditor.tsx`, allowing `hasAny` and `hasAll` for any field of class `multiChoice`, with a test for both new types. |

`node autobuild/ab.mjs validate`: valid, 32 steps, 0 errors, the one warning answered above.

## Changes during the build

- 9 December 2026, after T03S13 (milestone refresh and owner rule 16, `autobuild/RULES.md` builder rule 16): removed the UI-only steps T03S23 (form per-field conflict choice), T03S25 (attachment widgets, `fileAttachments`), T03S26 (`recordHistory`, `recordRelated`), T03S27 (schema and condition editor controls), T03S28 and T03S29 (browser specs of those screens), their screens listed in `autobuild/UI_DEFERRED.md` (21 lines); narrowed T03S22 to `commandId`, retry and the conflict members (now sonnet, opus review) and T03S24 to CSV `multiReference` ids plus an API test of the related-record reads; added T03S33 (opus, integrate) to keep the existing screens working (required numbered field in the form, conflict with `fields`, `hasAny` ids in the condition-editor logic, schema-editor edits keeping the options) and to run the whole unchanged browser suite; repointed T03S30 to T03S21, T03S24, T03S33; T03S31 no longer raises `minPassed`; T03S32 no longer writes `docs/BLOCKS.md` and names `autobuild/UI_DEFERRED.md`; requirements Q3.22 to Q3.27, milestone M4 and KPI KE reworded to their non-UI part. Milestone refresh from T03S13 and the code: T03S17 `detachFiles(tx, type, id)` matched by `type_id` and `record_id`, both calls in `after-write.ts`, the uploader taken from `version.actorUserId`; T03S16 states that `ctx.commit` and `again` do not mix (T03S07 review) and when to use `commitChange(ctx.db, …)`; T03S21 names `foreignValues()`, `w.a.memberEmail`, the world's shared fields, and K2 must exceed 1122 (was "at least 857", already met); interfaces of T03S15 to T03S17 no longer point at removed steps. Review models unchanged. `node autobuild/ab.mjs validate`: valid, 27 steps, 0 errors, the "no harden step" warning answered above.
- 9 December 2026, rescue of T03S33 (BLOCKED only on `pnpm test:e2e`: `e2e/blocks-actions.spec.ts:61` reads `records.list` right after the optimistic row appears and races the create's commit, lost since the track added three round trips to each create): replaced by T03S33a (build, sonnet high, opus review: apply the saved repairs from `autobuild/failed/T03S33*` — `missingRequired` skips `autoNumber` fields, `idsOf` keeps UUIDs for `multiReference`/`attachment` — with their unit tests; no browser run) and T03S33b (integrate, opus high, opus review as the independent review of the spec change: the spec waits for the server, every assertion kept, a `docs/DECISIONS.md` line, no allow-list entry since it is a correction not an exception, two full `pnpm test:e2e` runs and `e2e-gate --reviewed`); T03S30 now depends on T03S33a and T03S33b; Q3.27 reworded from "every existing spec unchanged" to "kept, none skipped, removed or loosened", naming the one recorded correction.
- 9 December 2026, T03S30 rescue: T03S30 reported BLOCKED only on the absolute K3 grouped-total gate (official readings 1,001.6 / 1,017.9 / 1,063.3 ms against 1,000 ms; list p95 44 to 55.7 ms against 60 ms held), while the start-of-track commit `c01fc3d4` sends byte-identical SQL and on the same `erp_perf` data read 847 to 1,199 ms against this branch's 842 to 1,158 ms (about 770 ms is a full scan of `tenant.records`, which this track did not change); `autobuild/CHAIN.md` ("A track is finished when": K3 "not worse than on `main`, and at target for the track whose spec says so") and `autobuild/SPEC.md` (KPI table: "K3 list speed | not worse than `main` | `pnpm kpi:k3`"; Q3.32: "`pnpm kpi:k3` is not worse than `main`'s reading") do not ask T03 for K3 at target, so T03S30 is replaced by T03S30a, which re-applies the saved work and gates K3 on an interleaved same-data comparison with `c01fc3d4` (this branch's median grouped total at most 5 % above the base's, list p95 at most 60 ms) written to `docs/acceptance/k3-vs-base.json`; the absolute 1,000 ms becomes a reported line; T03S31 now reads that file instead of the absolute 1,000 ms and depends on T03S30a; K4, K6, shell size and the no-server check are unchanged; `tools/kpi` stays protected file by file so only the new `tools/kpi/k3-compare.mjs` and its test may be added.
- 10 December 2026, T03S33b review: three independent Opus reviews approved the spec change; each was discarded by the gate because the check `test "$(git status --short e2e ...)" = " M e2e/blocks-actions.spec.ts"` can only pass before the build commit, never during review. The step is listed as not reviewed by the tool; the last approving review report is kept in reports/T03S33b.review.md.
