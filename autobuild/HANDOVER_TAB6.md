# Hand-over of TAB6 (written at 85 % of the account's week)

Read autobuild/steps/TAB6-session.md first. Next command: `node autobuild/ab.mjs start` (the run is paused: `resume`, then `next`).

Second reading of TAB6S03a (Fable, high): autobuild/reports/TAB6S03a.fable.md; its working copy for TAB6S11 is .tmp/fable/TAB6S05a.md: copy it back if the container is new, and add "Part 2: TAB6S05a" after that step.

Changes owed to later briefs, to make at the next pause between two steps (then `replan`):
- S11 item 2: of TAB6S05a.md Part 1 repair the two MUST and also these SHOULD: harmless refused (`(23:59 UTC)`, dates 12/30/2026, 30-12-2026, 2026/12/30), scheme after a digit, `Call 0800 123,456`, 16,384-byte content against text_size, TEXT_LIMITS values frozen in a test. Others: decide, reason in report.
- S05b: always pass `group` in input to the facts (without it a version of the other group answers ok); a test.
