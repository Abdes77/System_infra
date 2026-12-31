# Review of TUI05S07b

Verdict: good after four fixes; every "Done when" item holds, except that the full verify is still to run.

Verify: the shared full verify named in the step's report ran after this review, on the reviewed files.

## Found and changed

1. **High: the board made the whole page scroll.** The hidden text of each mark is placed absolutely and had no positioned parent, so it escaped the scrolling columns. Measured in Chromium with marked cards: at 390 px the page scrolled 305 px sideways, in English and in ar-XB, and it was 1,742 px high in place of 841. QU05.38 forbids the sideways scroll. The marks and the loading sign in `packages/blocks/src/fields/ComputedValue.tsx` are now `relative`; measured again: 0 px sideways, 841 px high. The component tests check the class (they have no layout); the measurement was a throw-away browser spec.
2. **Medium: the board was built anew when the plans arrived.** With a calculated sum field the plans say only after the first render that there is a sum. `BoardView` then changed from `Board` to `WithSums`, which lost the focus, a drag and a message. Each column header now reads the totals itself (`ColumnSum` in `board/Component.tsx`); `formatSum` stays the one function of the sums. The runtime still sends one request for all columns (link test; in the browser the count is the same as before). Test: "QU05.14: the cards and the focus stay…".
3. **Medium: a value from before a change of rights could come back.** `useRowComputed` kept the values of rows no longer shown. When the runtime drops its answers after a change of rights, the old calculated value stood on the card until the new read answered, and for good when that read failed. It now forgets a row that is not shown. `useReadWhenReady` waits while values are being read, else each such change would cost one needless read. Test: "QU05.10: no value from before…". Both are in `packages/blocks/src/fields/computed.ts`, so the list is mended too.
4. **Low: "being calculated" kept asking in a background tab.** `Filling` asked every 5 seconds for as long as the tab was open. It now asks only while the page is visible. Test: in "QU05.13".

Also new, for a gap in the tests: a moved card under the real client and runtime shows the value computed after the move, and its old one when the move is refused (`apps/client/test/board-computed-link.test.tsx`).

Three lines `- TUI05S07b review:` in `docs/DECISIONS.md`. No protected and no frozen file changed; nothing copied, so no `THIRD_PARTY.md` row.

## For the orchestrator

- **S07 and S07b can no longer share one full verify.** Fixes 1, 3 and 4 change `fields/ComputedValue.tsx` and `fields/computed.ts`, which S07 also changed, and `tui05-checks.mjs verify` refuses two steps with a common file.
- `autobuild/SPEC.md` (lines 139, 359, 620) still names `WithSums`; it is now `ColumnSum`. TUI06 and S12b meet it there.

## First load (`pnpm bundle:report`, exit 0 each, same machine)

Shell, gzip: 320.37 kB before S07b, 320.45 kB as built, 320.53 kB after this review. Target 350 kB; the parser is not in the shell.

## Open, not changed

- A total that fails for another reason than "not ready" shows "…" and no error, on the board as in the list; it was so before.
- The runtime's prefetch asks the board's totals without the modes: one refused, unused call when the sum field has mode `read`. `packages/runtime/src` is protected.
- While the plans of a new configuration version load, cards miss `read` values and an unready `job` value stands without its mark, as in the list.
- No permanent browser test has a board with marks; the scan of QU05.38 belongs to a later step and should include the sideways scroll of the board at 390 px.

## What I ran

All through `tui05-checks.mjs heavy bash autobuild/steps/tui05-iso.sh R07b`.

- `pnpm test packages/blocks/test`, both link tests (`apps/client/test/{board,list}-computed-link.test.tsx`) and `packages/runtime/test`: exit 0, 123 files, 2,095 tests.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test:e2e e2e/blocks-board.spec.ts e2e/blocks-list.spec.ts`: exit 0, 6 passed; both specs unchanged.
- `tui05-checks.mjs titles … 10 11 13 14 15`: exit 0, 5 requirements. `asserts TUI05S07b`: exit 0; no `fc.assert` in either test file.
- Guards taken out one at a time, 15 in all (reread when ready, "empty" on the shown value, marks and loading keep a field, card name, both "being calculated", one timer, `queryable`, notes, and those of my fixes): each turned a test red. The first try at the notes was a syntax error and proved nothing; I repeated it properly.
- My tests of fixes 2, 3 and 4 against the code as built: 3 failed, as they should.
- A throw-away browser spec (not kept) with faked plans, computed values and refused totals, in en and ar-XB at 1280 and 390 px, on the reviewed code and on the code as built: exit 0 each. No serious or critical accessibility finding in any of the eight states. After the field was ready, the sums came by themselves and in the next 12 seconds nothing more was asked than one read of cards, sums and values. I looked at three pictures: en 390 and ar-XB 1280 before fix 1, ar-XB 390 after it.
- `pnpm bundle:report` three times: exit 0 each.

## What I read

The brief, the builder's report, `autobuild/RULES.md`, SPEC sections 3 and A3.2 and QU05.10 to .15 and .38, the review of S07; `blocks/board/{Component.tsx,model.ts,definition.ts,settings.ts}`, `blocks/list/Component.tsx`, `blocks/tabs/Component.tsx`, `fields/{computed.ts,ComputedValue.tsx,FieldValue.tsx,index.ts}`; in the runtime `data/{formulas,queries,optimistic,cache,errors}.ts`, parts of `RuntimeDataProvider.tsx`, `nav/prefetch.ts`; in the record store parts of `store/computed.ts` and `formula/{plans,values}.ts`; the tests named above and `e2e/blocks-board.spec.ts`. Callers of the changed shared parts: only the board and the list use `useRowComputed`, `useReadWhenReady` and `Filling`; `ComputedValue` is also used by `blocks/form/live.tsx`, whose tests are in the run above.


*Orchestrator, 24 December 2026:* this review was made before the step came onto the branch, by an agent that had not seen the building. The commit of the step, f9c6706a7, holds the reviewed state with its repairs: all 6 files outside `autobuild/` and `docs/DECISIONS.md` were compared byte by byte and are the same.
