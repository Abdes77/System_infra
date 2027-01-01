# Review of the plan of track TUI09

Three critics read `autobuild/SPEC.md`, `plan.json` and the briefs: completeness (C1 to C14), step design (D1 to D13), models and cost (M1 to M13), 40 numbered findings. Each was checked against the code. Step numbers here are the new ones: the steps were renumbered in build order.
Applied: 37. Rejected: 3 (M5, M10, M11).

| Finding | Verdict | What was done, or why not |
| --- | --- | --- |
| C1 | applied | `cancelled` has no payload (form/Component.tsx:192): ways back use `page.item` or `page.quote`; the five existing edit forms are repaired in S13; crm-pages.test.ts forbids `{ field }` in `cancelled` and a list's `create`. |
| C2 | applied | The dialog, the last row and the state live in the outer `DetailBlock` (S04); tested against a runtime that drops the row at once. |
| C3 | applied | `CONFLICT` with `reason: 'referenced'` has its own text and no second try (S04). |
| C4 | applied | The look of mock-up 23 is a step of its own, S05 (QU09.25). |
| C5 | applied | (a) absolute date and time; (b) heading, card and grid of mock-up 24; (c) a choice is a badge in detail and list (S02, S07). |
| C6 | applied | `notifications.inbox` in the overrides of gallery and acme; the journey reads the mentioned member's notification; the case without read right is proven by the server test "T07C attack 4", named in the brief. |
| C7 | applied | The journey makes the meeting from an empty day and moves it by keyboard; the PDF is read for number and total (S16). |
| C8 | applied | One child component per source, as the calendar's `SourceChain`; no null query, no slots (S10). |
| C9 | applied | One rule in QU09.3, S07 and S10: `next` of the merge names the one feed that is asked. |
| C10 | applied | At most `pageSize` entries show at first; "Load more" shows the next `pageSize` before it asks a feed (S07). |
| C11 | applied | `HistoryState` has `refetch`; "Try again" beside each part that failed (S06, S07, S10). |
| C12 | applied | `createLabel` on `list` (QU09.26, S03): "New quote", "Add line" (S14). |
| C13 | applied | The compact timeline stands on the quote's Details tab (S14). |
| C14 | applied | All 15 surfaces, desktop and 390 px, both languages, scanned inside the journeys; measured 2.6 to 4.2 s a surface, so they fit the 100 s the chain session allows. |
| D1 | applied | `suite` and `fresh` want readings later than this track's code, with their logs and with more passed tests than before. |
| D2 | applied | `verified` wants verify's own lines and the tree's content hash before and after the run: stricter than the file times proposed, since a file put back does not count as changed. |
| D3 | applied | File, title and, for bounds of time, the error must match; `Errors` is refused; the script runs each file alone. The list is the chain session's of 23 December. |
| D4 | applied | S07 and S12 own `tools/ai/test/block-catalogue.test.ts` (12, 13 types); `tools/ai/test` is in the checks of S03, S04, S07, S10 and S12. |
| D5 | applied | First whole browser run at the end of S17, which may repair. |
| D6 | applied | Known browser red: whole suite once more, the file alone by the script, and an `Open:` line; the closing condition stays open. |
| D7 | applied | `frozen --reviewed`, `e2e-gate --reviewed` and K1 are checks of S18; K1 is a KPI of the plan. |
| D8 | applied | As C1: `quote_line_form` has the params `item` and `quote`. |
| D9 | applied | With the chain session's newer numbers: `seconds` 2,250 and 475 with a `Room:` line when over; `journeys` runs and measures the track's own tests (25 s, 100 s) instead of adding up report lines. |
| D10 | applied | S18 runs `--floor --raise`; `floors` compares both numbers. |
| D11 | applied | `seeds` migrates, seeds twice and refuses a new template version or a made record in the second run. |
| D12 | applied | S15 depends on S13 only; its lists are "what stands plus Calendar". |
| D13 | applied | The builder of S12 asks `git ls-remote` first and writes the line `TUI10:`, which a check wants. |
| M1 | applied | Line in docs/DECISIONS.md: attempt 2 of a Sonnet step runs on opus at high. |
| M2 | applied | Line in docs/DECISIONS.md: "strongest model" is opus at high, every call names its model, no Fable. |
| M3 | applied | A reviewer who changed no code runs no full verify; one who did has a log and a line of their own. |
| M4 | applied | The reviewer of S18 reads the recorded readings, logs and pictures and runs no suite. |
| M5 | rejected | S07 stays on opus: it is the exemplar the later timeline steps follow and touches several packages (track session's decision; said in its `why`). |
| M6 | applied | S15 (calendar) is on opus at high. |
| M7 | applied | As D5; S18 reuses the readings and the verify log when `git diff` in the check shows no product file changed. |
| M8 | applied | `--repeat-each=2` in one run on one database (S16). |
| M9 | applied | One check, `static`, runs typecheck, lint and check side by side and fails when any fails; the gate note warns of `--only` beside a full verify; S18 has no typecheck or lint of its own. |
| M10 | rejected | No second tree: the steps share `en.json`, generated files, `standard.ts`, one database and ports; the reason stands in docs/DECISIONS.md. |
| M11 | rejected | The machine-wide lock is needed only for the second tree of M10; its list of shared files is the reason M10 is rejected. |
| M12 | applied | `builder-many-roles` is out of S13; `e2e/builder-roles.spec.ts` stands instead. |
| M13 | applied | Lines or a `grep` for every large file; docs/DECISIONS.md is never opened whole. |

Added by the chain session after the critics, all applied: Rule 16 at the head of every brief; one place for each button and a note for the closing merge; every change of `form/Component.tsx` and `detail/Component.tsx` first (S01 to S04), then both closed; starting values in the order typed, `copyFrom`, `defaults`, formula default; at most 100 s of browser time; the corrected known reds.
