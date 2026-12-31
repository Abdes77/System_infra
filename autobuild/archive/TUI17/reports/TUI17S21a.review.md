# TUI17S21a: review of the documents

Reviewer: an independent Claude session that did not see the work (docs/REQUIREMENTS.md section 12).

Reviewed: `git diff 071294e0f 57f8029da`. Most of the text holds against the code and the reports. Eight faults found and corrected; none is serious. No code, test, template or tool was changed, and no protected path.

## Found and corrected

1. **Medium, untrue.** `autobuild/FINDINGS.md`, TUI17-close-5, said that unsent texts stay in the tab's memory after sign-out. By the code they do not: they are kept by query client, and the shell lets its client go when it closes (`holdRuntimeClient`, `apps/client/src/page-data.ts:59`; `data/live/memory.ts:9`). The finding now says so. What is left of it: the comment of `clearRuntimeCache()` says "call it on sign-out", and sign-out does not. `docs/ARCHITECTURE.md` left the same wrong impression and has the addition. Read, not tried.
2. **Low, incomplete to the point of misleading.** `docs/ARCHITECTURE.md`, read ahead: `inbox` was called a read, but it loads only code. Opening a page makes the same call, also on a device that cannot hover. Both are added.
3. **Low, incomplete.** `docs/ARCHITECTURE.md`, "What is read when": missing were the free times, the business's time zone, one booking, and `replyOptions` after the end of a hold (then every 60 s while it stands). Added as rows.
4. **Low, overstated.** `docs/ARCHITECTURE.md`, one id per input: any refusal was said to end the attempt, with an exception for messages only. Added: `NOT_FOUND` leaves a message unknown, a booking has its own rule, and one gap is left. That gap (a repeat refused while the first call still runs on the server) stands in `TUI17S03b.review.md` and is now in TUI17-close-20.
5. **Low, imprecise.** `docs/ARCHITECTURE.md`, `replyOptions`: added that the AI's mode and the end of a hold need the right to read every message, what a conversation without a thread answers, and what the limit of 200 counts.
6. **Low, missing.** `docs/BUILD_REPORT.md`: the reading KU17.3, the hovered page in S20a (59.3 ms), when `senderProven` is null, and five open points of the brief (drafts and the window, `NOT_FOUND` after queueing, the block `calendar`, the settings form, doubled jobs).
7. **Low, imprecise.** TUI17-close-16: "in every run" is now "both runs", with the note that the brief's "4 of 4" is in no report.
8. **Low, missing.** `docs/OPEN_QUESTIONS.md`, C59-1: being the assignee does not count as owning, so Sales cannot change even a lead assigned to it.

## For the track session

- The step's gate counts removed lines in `docs/ARCHITECTURE.md` and `docs/BUILD_REPORT.md` against `HEAD`, where the builder's text is already committed. My first version reworded the sentences in place and would have failed that check. The corrections in these two files are therefore added lines beside the first wording, which reads less smoothly than a rewrite.
- The K1 row of the KPI table in `docs/BUILD_REPORT.md` still says `pass` while `docs/acceptance/suites.json` says `fail`. This step may only add lines there; TUI17-close-4 names it.
- Point 6 of the builder's list for the shell says that nobody in part 59 names `/inbox`. That is out of date: by order 104 (`autobuild/SPEC.md`, section 11) TUI01's part B builds `/inbox?n=<id>`.
- The builder's correction of the brief is right: `clearRuntimeCache()` has one caller in the apps.

## Checked and found right

- The file and line references of the 21 findings that name code, the ten rows of `autobuild/UI_DEFERRED.md`, the three blocks in `docs/BLOCKS.md`, the template's pages and menu entries, D1 to D8 and `pausedUntil`.
- Every reading in the table of `docs/BUILD_REPORT.md` against `TUI17S20a.md` and `TUI17S19b.md`.
- The count of forty-eight open questions, added up from the list.
- The lines of `report.mjs --extras`, run again on this branch and on a copy of origin/main 3ba862cac: as the finding says.

## Not checked

- Nothing was tried in a browser or against a running server; statements about behaviour were compared by reading.
- The readings were not measured again. The full `pnpm verify` was not run (the brief rules it out).
- The reasons given for D1 to D8 were compared with the spec only, not with the design boards.

## What was run

- The greps of "Done when": all hold; `grep -c 'by TUI17' autobuild/UI_DEFERRED.md` prints 10.
- `git diff --numstat HEAD`: `docs/ARCHITECTURE.md` 20 added, 0 removed; `docs/BUILD_REPORT.md` 11 added, 0 removed.
- `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report`, `pnpm check:licences`: exit 0 each.
- `pnpm test packages/api-contract/test/contract.test.ts`: 19 of 19 passed.
- `node tools/verify.mjs --only lint` and `--only check`: exit 0 each. `pnpm check` once before that: ok.
- `node tools/checks/report.mjs --extras`, here and on the copy of main: exit 1 both, as TUI17-close-4 describes.

## What was read

- The brief, the diff, `autobuild/SPEC.md` sections 2, 3, 5, 7, 8, 9 and 11, and the gate part of `autobuild/ab.mjs`.
- `TUI17S20a.md`; of the other reports of the track the parts on deviations, open points and what was left, and parts of `TUI17-forms.md`, `TUI17S19.md`, `TUI17S19b.md` and `TUI17S17a.review.md`.
- Server: `inbox/reply-options.ts`, and parts of `inbox/leads.ts`, `inbox/ai/drafts.ts`, `inbox/handoff/locks.ts`, `inbox/whatsapp/templates.ts`, `procedures/inbox.ts`, `schedule/settings.ts`, the two notification jobs, and the schedule contract and schema.
- Runtime: `data/{inbox,meetings,ahead}.ts`, `nav/prefetch.ts`, `data/live/{memory,attempts,newest-page,leaving,checking}.ts`, `data/inbox/{keys,layer,changes,access,sending}.ts`, `data/meetings/keys.ts` and most of its `access.ts`, parts of `data/cache.ts`, `nav/RuntimeShell.tsx` and `nav/warm.ts`.
- Blocks: definitions and settings of the three blocks, `inbox/{keyed-type.ts,rights.tsx}`, and the parts for retry, drafts, the AI's state, files, one booking and cancelling.
- Client and template: parts of `api.ts`, `offline.ts`, `page-data.ts`, `router.tsx`, `views/shell.tsx`; the CRM pages, menu entries and roles.
