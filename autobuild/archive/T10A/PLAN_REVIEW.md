# Plan review of track T10A

Three critics read the plan (completeness and architecture, step design, model/effort/cost), all
on Opus at `high` because Fable is paused by the owner (`autobuild/CHAIN.md`, "Fable reviews wait
for the owner"); the Fable completeness critic is a look owed. One round of findings was applied.

## Round 1

### Plan-wide changes

| Change | Applied | Why |
| --- | --- | --- |
| `models` is `["haiku", "sonnet", "opus"]`, not the four tiers | yes | `ab.mjs` (`ladder()`, `reviewer()`, the rescue retry) sends attempts 3 and 4 and review try 3 to the strongest tier listed; with `fable` listed that would start Fable agents, which the owner has paused. The planning prompt asked for "the four tiers"; the owner's rule wins, as in plans T07B, T08C, T15X and TOBS. No step or review names `fable`. |
| `verify_timeout_s` 1800 (900 before); `max_attempts` stays 4 | yes | The last `pnpm verify` took 720 s; a timeout costs a whole attempt. |
| Every brief has a "How to work" line: the step's named tests plus `pnpm typecheck && pnpm lint && pnpm check` while working, full `pnpm verify` once at the end | yes | Verify takes about 12 minutes now. T10AS14 runs verify inside `accept:run` and says so. |
| Targeted `pnpm test …` checks that repeat what verify runs are dropped | yes | Kept: every `pnpm test:contract …`, the KPI gates, `KA1_RUN=1 pnpm test …kpi.test.ts` (verify skips it), `pnpm print:samples`, and the structural `node`/`grep` checks. Each build step still has always-run checks of its own. |

### Step findings

| # | Finding | Applied | How |
| --- | --- | --- | --- |
| 1 | `packages/api-contract/test/contract.test.ts` needs `docs/ARCHITECTURE.md` §10 rows for the new procedures | yes | S06 adds `print` (feature `print.templates`: templates, preview, render) and `print` (feature `core`: outputGet, outputList, outputDownload); S07 `print` (feature `files.attachments`: outputAttach); S08 `print` (feature `print.emails`: emailPreview). ARCHITECTURE.md left the protect lists of S06 to S08; their Owns say "the §10 rows only"; a check refuses removed lines; the test is under Read. |
| 2 | §5.2 of permissions.md is one line | yes | S06 adds a new line after line 72 (indented, continuing item 5.2), never editing it; the check asks `git diff --numstat` to be exactly `1 0`. |
| 3 | `contract.test.ts` "feature keys" pins `FEATURES` | yes | S01 owns and reads it; appends both keys to the list and the title; a check greps them. |
| 4 | S08 review, formulas, protection, K1 | yes | Review opus/high with the section-12 paragraph and a `FABLE_OWED.md` row (S15). Subject and preheader formulas are resolved by `buildPrint`'s e-mail branch (S16); S08 may not plan formulas. `access`, `load`, `images`, `build`, `template` protected. K1 expects 96 procedures (S08 now depends on S07). S08 adds `print.emailPreview` to K1 cases 1 and 3, checked. |
| 5 | S07 effort, transaction boundary | yes | Builder effort high. The store's write cannot share a transaction (`createRecordStore` runs its own `commitChange`), so the brief fixes the order: kind `attachment` and `created_at = now()` (the sweep's `UNATTACHED` rule needs 24 h), then `store.update`, then `attached_at`; a `finally` restores the kind on any error unless the claim succeeded. The daily cleanup repairs a crash, and treats a claimed file as attached. Tests cover a thrown non-validation error and a simulated crash followed by the sweep. S07 adds `print.outputAttach` to K1 cases 1 and 2, checked. |
| 6 | K1 cases 1 to 3 over every procedure | yes | S12 extends them and a check reads the text of each case's block for every procedure name. Case 1 covers all eight. Case 2 (another person's output) covers the four output procedures. Case 3 (a page the caller may not reach) covers the four page procedures. Cases 2 and 3 concern only those procedures. |
| 7 | S03 review opus/high | yes | Money totals per currency. |
| 8 | S12 on opus at xhigh, review opus/high | yes | With `xhigh_reason`: it is the pass the spec gave Fable. |
| 9 | KA1 test guarded by an env var | yes | `describe.skipIf(!process.env.KA1_RUN)`; S12 and S14 run it with `KA1_RUN=1`. |
| 10 | S14 review null; commands equal to checks; KA1 through the stand-in | yes | `review: null` (validate accepts an accept step with always-run checks). Brief commands and checks are identical. S14 also measures KA1 through the stand-in (`KA1-standin.json`, line `KA1_STANDIN:`, or "not measured" with the reason). It writes a `Repairs:` line. S15's brief and `why` tell its reviewer to read S14's report and the diff of S14's commit. |
| 11 | S15 `skip_verify`, `pnpm check`, Done-when matching checks | yes | `skip_verify: true` (it changes no code); `pnpm check` is its first check. Done-when names `@erp/print/blocks`, `UI_DEFERRED.md`, the nine `FABLE_OWED.md` rows, the `(from T10AS15)` items and the DECISIONS lines, as the checks do. |
| 12 | Split S04 | yes | S04: access, template, paper texts, images (and the `recipientAccess` member). New **T10AS16**: load, build, strict, placed after S04 in the plan. Both opus/high with independent reviews and `FABLE_OWED.md` rows. S16 defines and tests the e-mail branch of `buildPrint` (`parts.subject`, `parts.preheader`, `document` null) so S08 does not change it. S16 throws `print_record_missing` whenever `recordId` is given and the person's `store.get` returns null, strict or not. `usedFieldIds` holds the image field, the list's `refFieldId` and its sort fields. A hidden image field gives `print_hidden_field` before any `print_image_missing`. S11's oracle asserts all of this on every path, and `NOT_FOUND` through `print.preview`. |
| 13 | Dependencies | yes, with one addition | S10 → S03, S16, S08; S12 → S05, S07, S08, S11; S13 → S03, S16, S10; S11 → S05 **and S06**, because finding 12 has S11 assert `NOT_FOUND` through `print.preview`, which S06 builds. Also S05 → S16 and S08 → S16, S06, S07. The graph validates. |
| 14 | `outputForDownload` to S06; bytes before rows; failed rows; requestId | yes | S06 owns and tests `outputForDownload`. S05's cleanup removes the bytes first, then sets `deleted_at` and `expired` (a failed removal leaves the row `done`), and also cleans `failed` rows that hold a `file_id`; tests for both. `renderDocumentPdf` uses requestId `newId()`, keeping design 10.1's signature for part 15. |
| 15 | One logo source | yes | The request resolves `brandingOf(tenant).logoFileId` (theme, else stored branding). `print.render` puts it in the job payload `{ outputId, logoFileId? }`, and `loadImage` re-checks it as a clean file of this tenant. S06 tests that preview and PDF HTML are equal for a tenant with a branding-only logo. |
| 16 | `print.render` under the preview header; the limit under concurrency; `export const print` | yes | Choice: refuse with `VALIDATION { path: 'pageId', code: 'print_preview' }` under an honoured preview header (a made file is a stored copy, so it comes only from the published configuration); tested. The count and the insert run in one `commitChange` after `pg_advisory_xact_lock` on tenant and user; eleven calls at once give exactly ten. The brief and a check state `export const print = { … }`. |
| 17 | Settings-only entry for K6 | yes | Each block is a settings half in `packages/print/src/blocks/settings/<name>.ts` and a printing half beside it. The entry `@erp/print/blocks/settings` lists the settings halves. A check in S02 and S03 follows the relative imports from that entry and fails on `html/`, `svg/`, `xlsx.ts`, `email.ts`, `@erp/formula`, `@erp/print/{html,svg,xlsx,email,blocks}`, `qrcode-generator` or `fflate`. The `definePrint` call keeps the feature literal for the `feature-keys` check. |
| 18 | Notice reasons | yes | `PrintNotice['reason']` gains `placement` (a `print.pageNumber` in the body, S02) and `truncated` (a list cut at `maxRows`, set by S16's loader). S16 maps all five reasons to `print:notice.<reason>`, and S10 adds the keys; checks and tests cover them. |
| 19 | `useOutput` error | yes | `useOutput` returns `{ status, output, error }`; the timeout gives `error.code` `print_timeout`. |
| 20 | `docs/KPI_LOG.md` protected where a KPI command writes it | yes | `kpi:k3`, `k4`, `k5`, `k6` append rows, while `k1` and `k2` do not. S09 (runs `kpi:k6`) no longer protects it, and its brief says the row is expected. S14 never protected it. No other step runs k3 to k6. |
| 21 | S02 test-file check matches exact names | yes | Exact `<name>.test.ts` files, for S02, S03, S04, S16 and S05. |

### Not applied

| Finding | Why not |
| --- | --- |
| `max_attempts` 3 | `autobuild/CHAIN.md` step 3 fixes 4 for track plans. |
| S02 down to medium | S02 is the exemplar every later definition, the server build and the later screens copy, and it carries three contract decisions. |
| Splitting S06 | S04 was split instead. S06 stays one step because the stale rule, the frozen clause and the procedures that apply it must be decided together. |

### The validate warning about the last step

`node autobuild/ab.mjs validate` warns that the last step should be kind `accept`. T10AS15 is kind
`docs`, as the spec's step outline says (T10P closed the same way). The acceptance step T10AS14
comes right before it and measures everything; T10AS15 only writes the documents from T10AS14's
readings and runs `pnpm check`, the report check and the owner-docs check. Changing its kind would
change nothing the orchestrator does for it.

### Model choices, in short

- **opus at high** is used for the steps that decide what a person may see or that act as a person:
  S04, S16, S05, S06, S07, S11. Each has an independent review on opus at high, and each Fable look
  is owed in `autobuild/FABLE_OWED.md`.
- **opus at high** is also used for the two definition steps S02 and S03 (the exemplar and the money totals).
- **opus at xhigh** is used for the hardening pass S12. Its review is independent, on opus at high.
- **opus at medium** is used for S01, whose table is written out column by column (review independent, opus at high). It is also used for S09 (a hook in an existing pattern) and S14 (running and recording).
- **sonnet** is used for S08, S10, S13 and S15, whose pieces are fixed by earlier steps and checked by tests and commands. S08's review is independent, on opus at high, because the step shows record data. The other three are reviewed by opus at medium.
- **No step runs on fable**, and `fable` is not in `models`.
