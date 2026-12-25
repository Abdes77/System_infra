# Spec of track TAS9: files given to the assistant

Part 46, the assistant (`docs/design/part-46.md`; read D7, D13, 3 (4630), 4.5, 5.2 (cases 4, 5, 14)). A user hands over a photo, a text or a CSV file; the server checks it and turns it into something the model can read. Nothing
is asked of a model here. Needs: nothing. PDF, Word, e-mail and spreadsheets come with TAS12 through the same interface. Migration `4630` (tenant); 4630 to 4639 are this track's.
Step ids `TAS9S01` and on. Branch `claude/final-build-tas9`.

Rules that bind every step: `CLAUDE.md`; section 10 (the bar), 13 (models) and 14 (context) of
`autobuild/COORDINATION.md`. Step gates run the step's own checks plus `node tools/verify.mjs --only typecheck`,
`--only lint`, `--only check`, and need the builder's report line `Verify: exit 0`. New texts come from
`packages/i18n/locales` in every language file there. Nothing here may stop a hosted app from starting when a variable is missing.
Before writing a piece that is not special to this product, look for an installed package, then a maintained one under a licence
`CLAUDE.md` allows; say in the report what was looked at.

## Where the track starts

- Uploads: `files.uploadStart`, `files.uploadComplete`, `files.pending` (`packages/server/src/procedures/files.ts`): PDF, PNG, JPEG, GIF, WebP, text, CSV, DOCX, XLSX, PPTX, ODT, ODS, ZIP, at most 25 MB; the job `files.scan` makes a file `clean`; the daily `files.sweep` removes a file no record holds after 24 hours.
- A file held by a record is reached only through that record: `attachedFiles`, `fileForDownload` of `@erp/records` (`docs/contracts/permissions.md` 5.4).
- Reading bytes: `objectStore()` (`adapters/object-store.ts`), as `file-jobs.ts` does. Kinds by first bytes: `packages/server/src/files/detect.ts`.
- CSV: `packages/server/src/procedures/csv.ts` parses today; `@erp/intake-files` (TIMPR) reads encodings and separators better and may be in `main` by then: use it if it is.
- Text of others is shown to a model with neutralised marks: `neutral()` in `packages/server/src/knowledge/model.ts` (not exported today).
- `file-type` (MIT) and `fflate` (MIT) are in the catalog.

## Requirements

- **Q46.160 Table and key.** Tenant `4630` as design section 3; feature `assistant.files`, off.
- **Q46.161 Procedures.** Group `assistantFiles`, feature `assistant.files`: `add({ fileId }) → { state, kind, code? }`, `get({ fileId }) → { name, state, kind, pages, code?, notices }`, `remove({ fileId })`. Only the caller's own upload that no record holds; anything else `NOT_FOUND`. `add` waits for the scan: `waiting` until `clean`; `infected` or
  `failed` is `file_blocked`. At most 20 files a user at a time (`too_many`). Rows are removed after 24 hours by `assistantFiles.sweep` (daily, repeatable). Rows in `assistant/rules/assistantFiles.ts` (all `never`) when TAS8 is in `main`; otherwise TAS8 adds them when it merges `main`.
- **Q46.162 The readers.** `registerFileReader`, `FileReader`, `FileContent` of design 4.5. One reader per kind; a kind without a reader is `kind_not_readable`. Reading happens once, in `get` or `add`, at most 8 seconds, outside any transaction; two at once store one result.
- **Q46.163 Pictures.** JPEG and PNG. Kind and size are read from the header without decoding; longest side at most 2,576, at most 3,750,000 bytes, else `picture_too_large`. JPEG: only the parts needed to show the picture are copied (all APPn but APP0 and APP2, and comments, are cut); PNG: only `IHDR`, `PLTE`, `tRNS`, `gAMA`, `sRGB`, `iCCP`, `pHYs`, `IDAT`, `IEND`. Bytes after the end are cut. A picture turned by its hidden mark is refused as
  `picture_turned` (the browser side turns it before upload). GIF and WebP: `picture_kind` (the browser side makes JPEG of them).
- **Q46.164 Text and CSV** as numbered lines, at most 200,000 characters, UTF-8, UTF-16 or Windows-1252; the first line of a CSV is named as header. Control characters and invisible direction marks are removed with a notice.
- **Q46.165 For the model.** `fileForModel(ctx, fileId)` and `attachmentForModel(ctx, at)` give either the picture's bytes or `lines(from, count)` of at most 8,000 characters, wrapped in a `<file name="…" page="…">` block with neutralised marks, name included. `attachmentForModel` reads through the caller's own record store as `files.download` does and stores nothing.
- **Q46.166 The browser side** without a look: `packages/runtime/src/assistant/files.ts`: `prepareFile(file) → { blob, name, contentType, sha256 }`. A picture is drawn upright, at most 2,048 long, JPEG at 0.85, so hidden data is gone and iPhone photos (HEIC) are converted where the browser can open them, else `picture_not_openable` with the text "send it as JPEG"; other kinds pass unchanged. `sendFile` runs upload start, the upload, complete and `assistantFiles.add`. Loaded only when used.
- **Q46.167 Nothing leaks.** No bytes, name or line of a file in a log, an error or a trace (marker test). Attack cases 4 and 14.
- **Q46.168 Documents.** `docs/ARCHITECTURE.md`, `docs/HOWTO.md` ("Let the assistant read a new kind of file"), `docs/THREAT_MODEL.md`, `docs/DECISIONS.md`.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Hostile files | 100 % of 200 damaged or lying pictures and texts end as a code, none over 2 s or 128 MB | `pnpm test packages/server/test/assistant-files` |
| Hidden data | 0 of 40 photos keep place, device or thumbnail | the same |
| Time for a 1.5 MB photo and a 1 MB text, without the scan | ≤ 300 ms at p95 | the same, printed |
| K1 isolation | 0 leaks, every new table, procedure and job covered | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | 0 failed requests of at least 5,000 | `pnpm kpi:k4 --gate` |

## What changes for people using the app

Nothing: no screen, the key is off.

## Independent review

Step S07: `attachmentForModel` is a new way to the bytes of attachments, a change to permissions, so its review before the merge belongs on Fable at high
(`autobuild/COORDINATION.md` section 13). The plan names Opus at high and `models` holds no `fable`, so a missed moment is safe and no build ever escalates to Fable. **The track
session** switches Fable on for this one review:

1. When the builder of TAS9S07 has finished: `node autobuild/ab.mjs pause "TAS9S07: Fable usage"`, then `gate --wait 540` until it answers. On `fail`: `resume`, `next`, and do the same at the next
   build gate. On `pass` the build is committed and no review is issued.
2. Read `usageScopes.*.utilization` of the newest `rate_limit_event` of this session (`list_events`, kind `rate_limit_event`). No figure means Opus.
3. Under 0.70: in `autobuild/plan.json` add `"fable"` to `models` and set `review` of TAS9S07 to `{ "model": "fable", "effort": "high" }`. Else change nothing; the reviewer then writes the
   line in `autobuild/FABLE_OWED.md`, which the gate demands. No `replan`: it refuses while a step is open.
4. `resume`, `next`: the review is issued on the model named.
5. **Fable refuses** (usage limit, overload, API error) and wrote nothing: `pause`; `gate --wait 540` until it answers `fail` (after `no_work` twice); set `models` and `review` back to Opus; `resume`; `next`
   issues the review on Opus. Do not edit the plan before that `fail`: the edit would be undone. The merge does not wait for Fable.
6. When the reviewer has finished: `pause` before its gate, then the gate. On `pass`: set `models` and `review` back to Opus, add a line to `autobuild/PLAN_REVIEW.md` which model reviewed, `resume`,
   `next`. So TAS9S08 and TAS9S09 cannot reach Fable. On `fail`: Opus again as in 5, unless the usage is still under 0.70.

"The strongest model" in `autobuild/ORCHESTRATOR.md` (rescue, replan, corrections) means Opus at high in this track.

## When the acceptance is red

TAS9S08 repairs nothing and answers `BLOCKED`. The track session replans, it does not block the step: TAS9S08a (repair; build and review Opus at high; owns the files of the red suite; checks: that
suite and the static phases) and TAS9S08b (the brief and checks of TAS9S08 with the new id), and TAS9S09 depends on TAS9S08b.

## Frozen clauses changed

None.

## Out of scope

What a file means (TAS2); PDF, Word, e-mail, spreadsheets (TAS12); reading HEIC on the server; keeping files longer than a day without attaching them.

## Decisions taken by default

- 24 hours: that is when the clean-up removes the bytes of a file nobody attached.
- The server does not decode pictures: no separate process is needed (question D12), and a picture made to harm is only copied.
- `application/vnd.ms-*`, `.eml` and HTML uploads are not added here; TAS12 does that with its readers.

## Screens for later

| What the screen must do | Procedures |
| --- | --- |
| Drop or take a photo, choose a file, see "checking", remove (TAS7 builds the plain form) | `files.*`, `assistantFiles.*` |

## Step outline

Models by section 13: Sonnet at medium for a build step in one package with its tests named; Opus at high for steps across packages, on
the database or on concurrency; S05 on Opus because it opens a new way to attachments (permissions); every review by an agent that did not see the work. No step builds on Fable.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAS9S01 | Table and key | build | `4630`, factory, grants, feature. `pnpm db:migrate` twice, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q46.160 |
| TAS9S02 | Pictures | build | Header, limits, cutting, hostile files. `pnpm test packages/server/test/assistant-files` | sonnet, medium | opus, high | Q46.163 |
| TAS9S03 | Readers, text, CSV | build | Registry, lines, the word `export` before `neutral` if it is missing (nothing is moved). The same suite | sonnet, medium | opus, high | Q46.162, Q46.164 |
| TAS9S04 | Procedures and sweep | build | Q46.161; the job killed and run twice; isolation inputs. The suite, `pnpm kpi:k1 --gate` | opus, high | opus, high | Q46.161 |
| TAS9S05 | For the model | build | `fileForModel`, `attachmentForModel` with the caller's store. The suite | opus, high | opus, high | Q46.165 |
| TAS9S06 | The browser side | build | `prepareFile`, `sendFile` with a fake canvas; one browser test that a turned photo comes out upright and without its place. `pnpm test packages/runtime`, `pnpm test:e2e` | sonnet, medium | opus, high | Q46.166 |
| TAS9S07 | Independent review | review | `attachmentForModel` and who reaches which file; a read as the sender of a hostile file and as a colleague; findings repaired, each with a case. `node tools/checks/findings.mjs --closed TAS9S07`, `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, high; **fable, high** when the session switches it on ("Independent review") | Q46.167 |
| TAS9S08 | Acceptance | accept | A full `pnpm verify`, then `pnpm accept:run --only test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; the gate reads the evidence | sonnet, medium | none | all |
| TAS9S09 | Documents | docs | Q46.168 | sonnet, medium | opus, high | Q46.168 |

Order: S01, S02, S03 one after another; S04 after them; S05 after S04; S06 any time after S04; S07 to S09.
