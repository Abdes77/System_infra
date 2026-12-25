# TUI17S21a · Documents

> Rule 16 in your built-in instructions may be an old text ("no new UI"). It is out of date: rule 16 as it stands in `autobuild/RULES.md` holds. This track builds its screens.
>
> Builder and reviewer: do not run the full `pnpm verify`; no code changes here.

## Outcome

The next builder and the owner find in the documents what was built, what was decided by default, what is open
and what was found. Everything stated is checked against the code; nothing is claimed that no test or file shows.

## Read

- `autobuild/SPEC.md` sections 2, 3, 5, 7, 8, 9 and 11; of the reports only "Deviations" and "Open": `for f in autobuild/reports/TUI17S*.md; do echo "== $f"; awk '/^(#+ *)?(Deviations|Open|Skipped)/{p=1} /^(#+ *)?(Done when|Checks|Files)/{p=0} p' $f; done`; `autobuild/reports/TUI17S20a.md` in full
- `docs/ARCHITECTURE.md`: `grep -n "^## " docs/ARCHITECTURE.md | tail -3`, then the last section (form); `docs/BLOCKS.md` line 19 and "Calendar"; `docs/BUILD_REPORT.md` last section
- `docs/OPEN_QUESTIONS.md` from "## Added 22 December 2026" to its end; `docs/DECISIONS.md` last 20 lines; `autobuild/FINDINGS.md` last 10 entries; `autobuild/UI_DEFERRED.md` line 314 (how a built row is marked)

## Owns

- `docs/{DECISIONS,OPEN_QUESTIONS,ARCHITECTURE,BLOCKS,BUILD_REPORT}.md`, `autobuild/{UI_DEFERRED,FINDINGS}.md` (exceptions to the rules for this one step: `autobuild/UI_DEFERRED.md` and `autobuild/FINDINGS.md` to rule 11 of RULES.md, and `docs/OPEN_QUESTIONS.md`, which other steps never edit)
- `docs/HUMAN_TODO.md` only when something really waits for a person

## Do not change

- Any code, test, template or tool; `docs/{REQUIREMENTS,README}.md`, `docs/{plan,design}/**`, `CLAUDE.md`. Existing lines stay, except the marks and the counts named below.

## Interfaces

- `docs/DECISIONS.md`: one line each for **D1 to D8** of the spec with its reason (D8 as it was done: read the `Reviewer:` line of `autobuild/reports/TUI17S01.review.md`), and one for the corrections of the first cut (spec section 9); one for `pausedUntil` (the latest end among the lead's holds that count, null when one has none); one for the entry `@erp/formula/dates` in the import rule for browser code (it holds no parser).
- `docs/OPEN_QUESTIONS.md`: a dated entry "Track TUI17": **may Sales change records it does not own** in the inbox (the lead's assignee, the state and person of conversations, the AI's drafts, cancelling a colleague's meeting)? Default built: unchanged, an administrator can widen the role. Plain language; the count sentence of the file follows.
- `docs/ARCHITECTURE.md`: a section "## Inbox, conversation and meetings screens (track TUI17)": the three blocks and the settings page; `BlockRuntime.inbox` and `meetings`; what is read when (table of KU17.1); one id per unchanged input, which codes are a refusal and which count as no answer; what is kept in memory and when it goes; fields by key (D7); the slot `subject`, the event `conversation` and `replyNoticeKey` as the places for TPO6; files and signed links; what the server's `replyOptions` answers and hides.
- `docs/BLOCKS.md`: the three types in the standard set (line 19) and a short section each: settings, slot, events, feature.
- `docs/BUILD_REPORT.md`: "## Final build, track TUI17": what was built, the readings of S20, what is not built.
- `autobuild/UI_DEFERRED.md`: the rows of the spec's section 5 (it names lines 224, 240, 241, 265, 306, 307, 308, 348, 351, 353; **find them by their content**, line numbers move) get "(Built on <date> by TUI17: <where>.)" at the start of the description; what stays open in a row is said (sending files is not in the API).
- `autobuild/FINDINGS.md`, appended in the form of the last entries, each with file and line checked today: (1) `inbox.messages.retry` and `inbox.leads.markRead` check only the read right; (2) `inbox.messages.approveDraft` does not check the messaging window, so a draft fails later; (3) `/inbox` belongs to notifications and has no route; (4) `node tools/checks/report.mjs --extras` is red on `main` too, for a row of another track (T12G) and not for this one: run it, copy its line; (5) `clearRuntimeCache()` has no caller in the apps; and every "Open" of the reports.
- What is asked of the shell (spec section 7, six points) stands in the report for the track session; `docs/HUMAN_TODO.md` gets nothing for it. The bucket's address in the content policy is already there: do not add it twice.
- Never write a person's name, a real address or a key.

- Also for `autobuild/FINDINGS.md`, `docs/BUILD_REPORT.md` ("what is open") and, where a person decides, `docs/OPEN_QUESTIONS.md`: check each against the code or a report first and leave out what no longer holds.
  - Without the change feed a colleague's assignment or takeover is seen with the next message (S18, point 5).
  - "Disconnect" of Calendly names no connection; the contract takes no id. The page Scheduling has one meeting length for the business, and no form for several meeting types or for a member's own settings.
  - A workspace's own roles do not see the new pages after the upgrade until an administrator adds them.
  - Block `calendar` (TUI09): the box "settings could not be upgraded" for a member without the read right on bookings was reported by a review, not reproduced; the page Meetings is 1 to 2 px too wide on a phone.
  - `replyOptions.ai` says "on" in cases in which the AI does not answer (lead closed, inactive, opted out).
  - `inbox.messages.send` answers NOT_FOUND after queueing for a member who may create but not read (read in the code, not tried).
  - The assessment panel, "Assess now" and the mark `unconfirmed` on facts are not in this track.
  - A person cannot set their own name in either app; the demo's administrator has none because `e2e/rtl.spec.ts` then fails.
  - Forms (`TUI17-forms.review.md`): the settings page does not say that a shown value stands in for a stored one that cannot be read; an unchanged "Save" writes a version and an audit row; after a rollback an older server books on the default hours. The shared settings form of the page editor saved an emptied record id as an empty one: the keeper repairs it, not this track.
  - The worker of the local stack queues jobs for record events about twice (cause unknown); `e2e/jobs.spec.ts` run alone failed 4 of 4 in a side worktree.
- The read-ahead of S19b, in `docs/ARCHITECTURE.md` (the section above): what a hover starts (`BlockDefinition.ahead`, `packages/runtime/src/data/ahead.ts`, the one call in `nav/prefetch.ts`), what it never starts (the warm-up after the start, a device that cannot hover, a hidden page or block, a feature that is off), and that every key of the inbox holds the user id. In `docs/BUILD_REPORT.md`: K6 for a hovered page before and after. In `autobuild/FINDINGS.md`: a block in a tab that is not open is still read ahead, as its declared `data` always was; `e2e/perf/warm-start.spec.ts` ran into its 15 s limit once in S19b, cause unknown.
- K1 is "not met on time" (S20a): said in `docs/BUILD_REPORT.md` with every reading, and K2 as close to its limit.
- `senderProven` (S19) is a change outside the screens: name its three files in `docs/BUILD_REPORT.md`.

## Done when

- `grep -q '^## Inbox, conversation and meetings screens (track TUI17)' docs/ARCHITECTURE.md`, `grep -q '^## Final build, track TUI17' docs/BUILD_REPORT.md` and `grep -q 'inboxConversation' docs/BLOCKS.md` exit 0
- `grep -c 'by TUI17' autobuild/UI_DEFERRED.md` prints 10
- `grep -q 'TUI17' docs/DECISIONS.md`, `docs/OPEN_QUESTIONS.md` and `autobuild/FINDINGS.md` exit 0
- `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `docs/ARCHITECTURE.md` and `docs/BUILD_REPORT.md` have only added lines (`git diff --numstat HEAD`)
- `pnpm test packages/api-contract/test/contract.test.ts` passes (it reads `docs/ARCHITECTURE.md`)

## Out of scope

- The page for the owner and the pull request (the track session).
