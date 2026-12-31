STATUS: DONE

# TUI17S21a: documents

The documents of track TUI17 are written. No code, test, template or tool was changed. `docs/HUMAN_TODO.md` was not changed: nothing waits for a person there. No full `pnpm verify` (ruled out by the brief).

## Done when

- `grep -q` for the heading in `docs/ARCHITECTURE.md`, the heading in `docs/BUILD_REPORT.md` and `inboxConversation` in `docs/BLOCKS.md`: exit 0 (chained with the three next greps, printed `greps-ok`).
- `grep -c 'by TUI17' autobuild/UI_DEFERRED.md`: `10`.
- `grep -q TUI17` in `docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md`, `autobuild/FINDINGS.md`: exit 0.
- `node tools/checks/owner-docs.mjs`: `owner-docs ok`, exit 0. `node tools/checks/findings.mjs --report`: `findings ok`. `pnpm check:licences`: `licences ok: 898 packages`.
- `git diff --numstat HEAD`: `docs/ARCHITECTURE.md` 100 added, 0 removed; `docs/BUILD_REPORT.md` 49 added, 0 removed.
- `pnpm test packages/api-contract/test/contract.test.ts`: 1 file, 19 tests passed.

## For the track session: asked of the shell (TUI01), spec section 7

1. A line in the list of settings entries: `/settings/scheduling`, label `meetings:settings.title`, feature `schedule.core`, grant `customize`.
2. A small number at the menu entry of the page that holds `inboxLeads` (TUI01's interface, QU01.5); no procedure gives a cheap total of unread leads, so this track delivers nothing for it.
3. The icon of a `nav_item` (`inbox`, `calendar-clock`) is in the configuration, but `toNav` does not pass it on.
4. The page's main button above the bottom bar on the phone (QU01.6): "Book a meeting" would use it; until then it stands in the page.
5. The locked entry of QU01.4 for "Inbox" and "Meetings" must not stand beside the template's own entry: tie the two by the page's feature.
6. `/inbox` belongs to notifications and has no route: nobody in part 59 names it.

Points 3 to 6 are as the spec states them; they were not checked again against code, except 6.

Deviations:

- The brief's finding (4) no longer holds as written. `report.mjs --extras` is red on `main` (origin/main 3ba862cac, run from an extracted copy in the scratch folder) and on this branch, but no line names T12G. The finding (TUI17-close-4) copies the lines of today. This branch has one line more than `main`, from this track: `suite kpi:k1 result should be "fail" as in suites.json`. S20a recorded `kpi:k1` as `fail`, while the K1 row of the table in `docs/BUILD_REPORT.md` says `pass`. It cannot be repaired by adding lines, which is all this step may do there. It needs the track session or the keeper to edit that row.
- The brief's finding (5), "`clearRuntimeCache()` has no caller in the apps", is not so: `apps/client/src/offline.ts:171` calls it. Written instead: sign-out does not call it (read, not tried).
- `e2e/jobs.spec.ts`: the brief says it failed 4 of 4. The review of S17a says it failed in both of its runs, with and without its repairs, and states no count I could confirm. The finding says "in every run of the review" and adds that it passed in the full run of S20a.
- Left out of the open points because a report or the code says they were repaired: the centring of the shared dialog, `pausedUntil` being visible to a role that does not read messages, the lost template values, and the red device browser tests of the merge review.
- The open question has the number C59-1. The count in `docs/OPEN_QUESTIONS.md` went from forty-seven to forty-eight and its list names it.
- `docs/BLOCKS.md` line 19 got the three types; `chat`, which that line also lacks, is not this track's and was left.
- The `formula/dates` line in `docs/DECISIONS.md` repeats in short what TUI17S02b had already recorded, because the brief asks for it.

Skipped: none. No server was started by this step (the local PostgreSQL cluster was already running).
