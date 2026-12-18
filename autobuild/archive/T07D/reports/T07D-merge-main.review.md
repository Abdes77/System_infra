# Review: T07D merge of main (commit 89546b93)

Independent review (docs/REQUIREMENTS.md section 12) of the merge of origin/main (T08E, TRST1, TINB,
TNAV2, TPERF, TFX3) into claude/final-build-t07d. I recomputed the 30 conflicted files with
`git merge-tree --write-tree 89546b93^1 89546b93^2` and diffed each one against the resolution.
I also checked line by line that every line either side added since the merge base is still in
the merged file, or was replaced on purpose.

## Findings

1. **Medium (permissions), fixed.** `packages/server/src/workflows/publish-check.ts`: the merge
   gives T08E's `hiddenNameIssues` and `triggerReadIssues` the holder's effective policy. Under
   that policy a change of the schema can hide a name that an unchanged workflow uses. Example: a
   computed field in `trigger.fields`, or one written in step values, whose formula now reads a
   field hidden from the holder.
   - `hiddenNameIssues` runs only for new or changed workflows.
   - `triggerReadIssues` skips such a name because it counts it as refused at `missing_ref`.
   - So nothing refused it. A run as the triggering user would then tell the holder when the
     hidden field changed.
   - On main alone this could not happen: under the built policy, hiddenness does not depend on
     the schema.

   Fix: new `newHiddenNames` (built the same way as `newFormulaIssues`). An unchanged workflow is
   now `missing_ref` for a name the new schema hides from the holder and the old one did not. An
   unchanged template workflow gets the same, unless the template layers alone already hide the
   name (staff's work). `missing_ref` is emitted through one helper, so the per-workflow order
   stays `run_as_exceeds`, `missing_ref`, `invalid_formula`. Record line added at the end of
   `docs/DECISIONS.md`.
2. **Question 1, confirmed right.** The resolution's choice of policy per check is correct:
   - **Effective policy** for `triggerReadIssues`, `newReadIssues`, the template-schema reads and
     `hiddenNameIssues`. `effectivePolicy` only adds to `hidden` and `readonly`, so these checks
     can only refuse more, and only for computed fields over hidden inputs. That matches
     `workflows.check`, which already uses `effectivePolicy`.
   - Inside `triggerReadIssues`, `refusedAt` (the formula issues plus `hiddenNameIssues`) uses
     the same effective holder as its `hidden` predicate. So a `{ path }` issue is skipped only
     where the caller really reports it. The exception was the unchanged path in finding 1, now
     fixed.
   - **Built policy** for `triggerWriteIssues`. This refuses nothing wrongly and lets nothing
     through: a computed field over a hidden input is still `missing_ref` through
     `hiddenNameIssues`, and the store drops values sent for computed fields.

   New tests prove all three points.
3. **Low (test coverage), fixed.** `packages/server/test/inbox/records.test.ts` did not call the
   new `computed` and `recompute` pass-throughs of the inbox system store. I added both to
   `calls`, so the "every method refuses an unbound type id" test covers them. The wrapper itself
   is correct: both go through `only(typeId)` before the inner store is called. No isolation or
   permission bypass (question 4).
4. **Low (test hygiene), fixed.** `publish-check-computed.test.ts` called `publishedHolder` with
   3 arguments after main made it take 4 (`attributes`). It still passed at runtime because
   server tests are not typechecked. It now passes `null`.
5. **Question 2: contracts are correct, no change.**
   - The word-level three-way check of every conflicted clause of `configuration.md` (2.2, 2.3,
     3.6), `permissions.md` (4.1, 4.2, 6.1, 6.2) and `records.md` (3.1, 3.2, 3.5, 6.9) found
     every insertion of both sides still present. The only deliberate replacement is "six" /
     "seven" becoming "eight" in §6.2.
   - The duplicate §6.13 is the same on the base and on both sides.
   - §6.2 "eight entries" matches `system-importers.allow.json` (8 entries) and the test's
     expected list.
   - The test title still says "seven". That is cosmetic, and the merge lines record it as left
     alone in a frozen file.
   - The merge record lines and `tools/contract-frozen.json` pass `frozen.mjs --reviewed`.
6. **Question 3: TRST1 manifest is correct, no change.**
   - `computed_fields` and `formula_links` are `restore`, and `record_counter_scopes` is
     `counter` (`next_value`), as docs/design/part-38.md 2.4 says: derived state is copied, and
     sequences of issued numbers are counters.
   - The counter merge SQL (migration 3810) conflicts on the primary key read from the catalog,
     so the 3-column key of `record_counter_scopes` works.
   - The `contentOf` change in `functions.test.ts` removes exactly the xmin (the second-to-last
     part) even when the key contains `|`, such as the scope `2026|`. Before, it would have cut
     inside the key. This is stricter, not weaker.
   - `swap.test.ts` now expects every counter table. `tenant-tables.test.ts` counts 42 restore
     tables and 2 counters, and asserts the columns of both counters. None of these weakens a
     test.
7. **Low, not fixed (outside this merge).** A restore to a moment when a stored computed field
   was being recalculated brings back its `computed_fields` row as `filling`. The republish's
   `formula.reconcile` then sees the same hash and queues nothing, so the field can stay
   `filling` (filters on it answer `field_not_ready`) until it is published again. TRST1's own
   `record_unique_fields` and `record_index_fields` have the same gap for rows still being built:
   part 38 copies derived rows without rebuilding them. Fixing it needs a replay hook (part 38
   §2.10), which would be new work for a later step, not a merge fix.
8. **Question 5: list.ts and get.ts keep their filtering, no change.**
   - In `list.ts`, main's scope code (`scopeStepOf`, `readyAll`, `scopedAttempt`) sits inside
     the track's `page` function. The read condition is still in `where` (`listParts`) on every
     path, and `overlayFilling` is applied to the page rows.
   - In `get.ts`, `get` and `getMany` still apply `access.conditions(params)` and `compileRule`
     (link rules), with `overlayFilling` inside the same read transaction. Main's unused
     `selectRows` is dropped.
   - The other resolved files (`builder.ts` featureIssue, `context.ts`, the api-contract and
     config schemas, the jobs, the procedures, the billing support and matrix) combine both
     sides with nothing lost.

## Changed files

- `packages/server/src/workflows/publish-check.ts`: `newHiddenNames`, `missingIssue`, used on the
  unchanged and unchanged-template paths; doc comment updated.
- `packages/server/test/workflows/publish-check-computed.test.ts`: four new tests:
  - a trigger field on a computed field over a hidden input gets `missing_ref` from both the
    publish check and `workflows.check`;
  - an unchanged workflow whose watched computed field starts reading the hidden input gets
    `missing_ref`;
  - writing computed fields is judged by the built policy, and a hidden one is `missing_ref`;
  - an unchanged template workflow gets `missing_ref` from a tenant override, but not from
    staff's own template.

  I mutation-checked the last test: removing the template-path check, or its staff filter, makes
  it fail. Also the `publishedHolder` arity fix.
- `packages/server/test/inbox/records.test.ts`: `computed` and `recompute` added to the per-method
  refusal test.
- `docs/DECISIONS.md`: one line appended (T07D merge of main, review).
- `autobuild/kpi.json`: written by the KPI runs.

No frozen contract file was changed by this review. The frozen files the merge changed, all
recorded at the end of `docs/DECISIONS.md`:
- /home/user/System_infra/docs/contracts/configuration.md
- /home/user/System_infra/docs/contracts/permissions.md
- /home/user/System_infra/docs/contracts/records.md
- /home/user/System_infra/packages/permissions/test/contract/system-importers.allow.json
- /home/user/System_infra/packages/permissions/test/contract/system-importers.test.ts

`packages/permissions/test/contract/role-cache.test.ts` was changed by main, not by the
resolution, and is recorded there.

## Commands (all after the fixes)

- `npx vitest run packages/server/test/workflows/`: 28 files, 266 passed (exit 0).
- `pnpm verify`: exit 0 (906 test files passed, 17 skipped; 32824 tests passed).
- `pnpm kpi:k1 --gate`: exit 0. K1: 0 leaks, 1538 cases, 68 of 68 tables, 137 of 137 procedures,
  35 of 35 jobs.
- `pnpm kpi:k2 --gate`: exit 0. K2: 100%, 12134 of 12134.
- `node tools/checks/frozen.mjs --reviewed`: exit 0. 52 frozen files match the manifest and are
  reviewed.
