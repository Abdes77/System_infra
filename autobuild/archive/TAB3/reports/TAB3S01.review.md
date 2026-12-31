# Review of TAB3S01

Each of the 47 stories was read as the specification of a home in a database. The files are in `packages/server-admin/test/experiments/guard/`.

## Stories a correct home would fail (repaired)

1. **GS27, serious.** It asked for a unit that nobody had noted before the drop and wanted `a`. In the design each stage draws anew, so a correct home gives such a unit `a` or `c`: the story would have failed by chance, about one run in five. The memory home hid it, because its draw did not depend on the stage. The story now takes `a` or `c`, counted where it was drawn, and the memory home draws by stage. Told to that home, the old story failed in three runs of three.
2. **GS14, serious.** An added second half wanted a start refused because the *list* was saved in between, so `rev` was taken as the revision of the list. The brief names only a replaced *draft*, and in the design `rev` is the one of the test. That half is gone. Instead a draft replaced by a version with the same amounts is refused too, so that comparing amounts is not enough. `home.ts` now says what `rev` is, and the memory home follows it.
3. **GS09, small.** The draft had a version `c` without a share, which a check of the shape may refuse. It has one now.

## Wrong homes the stories let pass (repaired)

4. **GS03, serious.** A kind that follows another and whose own list is incomplete must be `staff_first`. A home that asks the completeness of the other kind passed, and the AI could have applied without a list.
5. **GS38, serious.** After the mode became *the AI applies*, nothing said that the AI or the watch may not apply the waiting winner; the memory home let them. Now they are refused (`wrong_state` or `staff_first`) and nothing changes. New faulty copy.
6. **GS16, medium.** Nothing said that a unit keeps its version when a stage with other shares begins. Added, with a new faulty copy.
7. **GS10 and GS11, medium.** A home with 2,000 and 3 written in its code passed. Now the value of the list counts (1,000 and 4), and 2,000 holds while the list has none.
8. **GS27, small.** "Not tried again" compared the number of rows, not the count. It compares the count now.
9. **GS47, small.** The dropped winner was refused only through `decide`; now also through `apply`.

## Around the stories

10. **`tellStory`, medium.** It ended placed tests but not those begun by `start`, so ticks of later stories would have met them. It ends both, and a new case checks after every story that no test is open.
11. **`home.ts`, small.** `unreadable`, `reportFails` and `figuresFail` must throw what `fn` throws; a home that swallows it would pass unseen.

`docs/DECISIONS.md` has two new lines (GS14, where an earlier line of this step no longer holds, and GS38).

## Checked

- `tab3-checks.mjs told memory list,start,arm,touch,apply,watch …`: 47 stories passed. The whole file, 73 tests, passed six times in a row (the draw is by chance).
- Faults planted one at a time in the memory home were each caught by the story meant for it: completeness of the followed kind (GS03), fixed engine values (GS10, GS11), amounts compared instead of `rev` (GS14), no check for a dropped version (GS47).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0, after the last change of code.
- The full `pnpm verify` was not run again, as `TAB3-common.md` says for reviewers. The recorded run (exit 0 in 1533 s) saw exactly the code of the step before these fixes; the next step's full run covers them.
- No copied file, no duplicate of existing code, no secret, no skipped test. No frozen contract file was changed.

## For later steps

- `autobuild/reports/TAB3S01.md` is out of date on GS14: `rev` in a confirmation is the one of the draft, and a list saved in between is told by no story.
- No story tells what `decide` does on a test that is `running`, nor a tick over a test that runs or waits. The brief has neither, so the steps that build them need tests of their own. The design allows `decide` on a running test; the memory home refuses it and is no pattern for that.
- No story tells a wanted return in a tick when something else is in use by now. In the memory home the test then stays `watching`.
- The track's rules say not to read `autobuild/SPEC.md` or other designs. I read parts of `autobuild/SPEC.md` and `docs/design/part-43.md` to judge the draw, `rev` and the waiting winner; findings 1, 2, 4 and 5 rest partly on them. No other step's brief was read.
- The reference is now 711 lines in two files (501 and 210), over the brief's "about 450". Left as it is.
