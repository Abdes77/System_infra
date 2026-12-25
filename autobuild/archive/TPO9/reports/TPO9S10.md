STATUS: DONE

# TPO9S10 · Acceptance

The documents are written, KPO3 is recorded, and the full `pnpm verify` ran to its end with exit 0. No file of `packages/posts` was changed.

Verify: exit 0 in 2007 s
(`pnpm verify`, run once, last, nothing beside it: `Test Files 1941 passed | 28 skipped (1969)`, `Tests 82590 passed | 51 skipped (82641)`, `verify: ok in 2006.1 s`. After it only this report was written.)

Types since TPO9S01: NOT only additive. `states.ts` and `plan.ts` unchanged, `doc.ts` a comment only. Changed or breaking, all in the review of TPO9S01 (d50ec284b, after the build commit 1118d88a4): `SendPlan.appId: string | null` (new, required), `FoundAccount.detail: string | null` (new, required), `CommentWire.names.request(account, refs, page)` and `.read(r, refs, page)` answering `WireAnswer<WirePage<{ref, name}>>` (before: no `page`, answered a record), `CommentWire.fields.read(r, appId)` (new argument). Only adding: `errorOf(r, sent?)` (TPO9S01 review), `SendMedia.codec?` (TPO9S08a), `otherIds?` in both forms of `PublishAnswer` and in `published` of `LookAnswer` (TPO9S08c), `PostChoice.unless?` and `PostChoice.link?` (TPO9S09c). TPO9S09b and TPO9S09d changed no type. Everything since that review only adds; TPO10, TPO11 and TPO12 build on the types as they are now.

Deploy: nothing (no migration, variable, procedure or page; nothing imports the package yet).

## Done when

### The commands of the gate, all exit 0

| Command | Output |
|---|---|
| `node autobuild/steps/tpo9-checks.mjs step TPO9S08b` | `tpo9 step TPO9S08b: ok` |
| `node autobuild/steps/tpo9-checks.mjs docs` | `tpo9 docs : ok` (run against a draft of this report holding the two lines it asks for; the documents are unchanged since) |
| `node tools/kpi/posts.mjs --only KPO3 --gate` | `KPO3: accepted and refused 0, exceptions 0, 16.2 s` |
| `pnpm test tools/kpi/test/posts.test.ts` | `Tests 99 passed (99)` |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |
| `node autobuild/steps/tpo9-checks.mjs verify TPO9S10` | reads the `Verify:` line above; not run after writing the report |

Also run: `tpo9-checks.mjs plants` (`ok`), `--plant all --gate` (`plants: 63 of 63 found`), KPO3 with `--seed 7` (0 and 0), `vitest run packages/posts tools/kpi/test/posts.test.ts` (21 files, 3817 passed).

### KPO3 recorded

`node tools/kpi/posts.mjs --only KPO3 --gate --record --step TPO9S10`: exit 0, `recorded in autobuild/kpi.json and docs/KPI_LOG.md`. Row: `| 2026-12-25 | TPO9S10 | KPO3 | 0 accepted and refused | target met; 5,000 documents, seed 5803; 0 exceptions; 4,071 accepted, 10,732 pairs; at 45 of 45 numbers; 16.6 s |`.

### Requirements (tests under `packages/posts/test/`, all passing)

| Requirement | Test that proves it |
|---|---|
| Q58.901 Types | `walk/walk.test.ts` (the seven networks walked through the types), `surface.test.ts` (the exports of the entry), `pure.test.ts`; typecheck of the tests |
| Q58.902 Rules as data | `rules.test.ts` (values, pages, days and notes of all seven; a number without a source refused; frozen) |
| Q58.903 Kinds | `kinds.test.ts` |
| Q58.904 Counting and fitting | `text.test.ts`, `finders.test.ts`, `files.test.ts` |
| Q58.905 The check | `check.test.ts`, `read-doc.test.ts`, `signs.test.ts`; KPO3 |
| Q58.906 States | `target.test.ts` (all 221 pairs), `time.test.ts` |
| Q58.907 Slots | `slots.test.ts` |
| Q58.908 Pretended networks | `stand-in/sending.test.ts`, `stand-in/judge.test.ts`, `stand-in/beside.test.ts`, `stand-in/contract.test.ts` |

### Paths

`git diff --name-status origin/main...HEAD` and the working tree: `packages/posts/**`, `tools/kpi/posts.mjs`, `tools/kpi/posts/`, `tools/kpi/test/posts.test.ts`, the shared lists (`.dependency-cruiser.cjs`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tools/checks/layout.mjs`, `tools/checks/pins.mjs`), `docs/` and `autobuild/` (`state.json` was already changed when the step began). Nothing deleted.

## Documents

- `docs/HOWTO.md`: `## Add a network for posts`, with how a number is changed. It also says what a stage of `wireCases` has to tell (links, files, offer answers).
- `docs/ARCHITECTURE.md`: the row in section 1, `posts         -> (none)` and its rule in section 2, the section `## Posts on channels: the pure package (track TPO9)`, with what `wireCases` holds a wire to since TPO9S09c and what it does not, and `otherIds`.
- `docs/BUILD_REPORT.md`: `## Final build, track TPO9`.
- `docs/DECISIONS.md`: four lines `- TPO9S10: ` (three defaults of the spec that were missing, and `types.ts`).

## Not verified

- No call to any network; the values rest on the pages read 23 to 25 December 2026.
- That Google takes no button on an offer (the reference says it is ignored, an example page shows one): needs a live account (TPO12).
- Whether YouTube counts a description's 5,000 in bytes (built in UTF-16, `text.count` marked not confirmed): needs a live account (TPO16).

## Open, seen by the review of TPO9S09d and left

- `checkLengths` judges the title of a link also when it is not sent; with LinkedIn's maximum of 399 a leftover longer title stops such a post. It errs to the safe side.
- LinkedIn's MultiImage page allows 20 pictures; `pictures.max` is 10 and marked not confirmed.

Deviations:
- Q58.901 names `src/types.ts`; the types are in `rules.ts`, `doc.ts`, `wire.ts`, `states.ts` and `plan.ts` (recorded in `docs/DECISIONS.md`).

Code search (rule 14): none; the step writes documents.

Skipped: none.
