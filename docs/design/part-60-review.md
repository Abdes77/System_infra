# Review of the design of part 60: blocks first

25 December 2026. The one review of a new part's design before it is cut into tracks (`autobuild/COORDINATION.md`, section 13, point 4), on Fable. Reviewed by the owner's conversation that audited the build and wrote the brief of this part; it did not see the design being written. Read in full: `docs/design/part-60.md` and the specs of `TBLK1` to `TBLK4`; of `TBLK5` to `TBLK12` the head, the needs and the step outlines.

Result: 4 MUST, all repaired in the design and the specs before the catalog was written; 5 notes that change nothing. The cut into twelve tracks stands.

## What was checked against the code of `main` (495fd1887)

- A data source of part 9 answers at most 500 rows (`DATA_SOURCE_ROWS_MAX`, `packages/server/src/datasources/limits.ts`), so the design's choice of a path of its own for module views (D1) rests on a fact.
- `authorizeProcedure` exists (`packages/server/src/middleware/rpc.ts`) and reads feature, grant, stage and quota from a procedure's `meta`; one procedure per view (D2) therefore adds no second permission rule.
- Clause 2.7 of `docs/contracts/configuration.md` says "one of seven actions" in the words the design quotes; `ACTION_KINDS` is in `packages/config/src/contract.ts`.
- `encodeCursor` and `decodeCursor` are in `packages/records/src/store/cursor.ts`; `@tanstack/react-table` is installed in `packages/blocks`; `RuntimeApi` is in `packages/runtime/src/data/RuntimeDataProvider.tsx`; `featureIssue` is in `packages/server/src/config-edit-rules.ts`; `PORTAL_BLOCK_FEATURES` is in `packages/config/src/portal.ts`.
- `@erp/ui`'s `setting-field` is on the branch of TUI08 at 428cd4eac, as the design assumes.
- The catalog with part 60 and the 27 added needs: 467 tracks, no unknown need, no cycle. Each of the 27 tracks is waiting or held on the board; none is claimed.
- The folding of T19S into TUI22 is already the plan of `docs/design/part-59-screens-first-cut.md` (its row 124), not a new decision.

- "Steps before it" was computed again from the board for all 27 tracks. With TUI08 counted as met (it is in the lane) `TBLK5` is ready after 42 steps and only TFIG6, which is held, has fewer before it (35). Counted with the 23 steps TUI08 still has, `TBLK5` is ready after 52, and 17 of the 27 have fewer steps before them, by 1 to 15. The design now says so and names the way out (note 4).

Not checked: the sizes of the steps; the requirement texts of `TBLK5` to `TBLK12` line by line.

## MUST, repaired

**M1. The check made rung 4 of the ladder impossible.**
Place: design 4.10; `TBLK1` Q60.1, Q60.2.
What was wrong: `ceiling` had to equal the number of all lines, and a ceiling above that of `main` failed. A page that may stay hand-coded (a new editor, a public page, a camera page of a part not built yet) needs a new line, so the check would have refused every such page for good. A track that builds a screen as planned under rule R-B, without an `expected` line, would have been stopped the same way.
Repair: the ceiling counts, per kind, only the lines that name a track (the screens to convert). A `stays` line is outside it, carries its reason, is judged by the review of the step that adds it, and is counted in the figure so that its growth is seen. Until `TBLK12` is archived a new line to convert may be added only with `TBLK12` as its track and `added` naming who added it; after that, none. `docs/REQUIREMENTS.md` section 4.2 now says which number may only go down.

**M2. A button's label can hide what it runs.**
Place: design 4.1, 4.3, section 5; `TBLK3` Q60.43.
What was wrong: with `blocks.general` on, whoever may edit pages can put a button labelled "Open" on a page that runs `members.remove`, raises a role or makes an API key, with the args fixed by `value`. The procedure checks the rights of the person who presses, so an admin who presses it does the act for the page's author. The server is right; the person is misled. Operations without `confirm` ran at once.
Repair: an operation that removes, gives access, sends outside or moves money declares `confirm`. On a page that is not a standard page of ours, every operation that is not marked `quiet` is asked first, in the operation's own words with the row's title; the page never supplies the question. An attack case and a test were added.

**M3. A replaced settings page did not say that it was replaced.**
Place: design 4.7, section 5; `TBLK4` Q60.65.
What was wrong: a company's own version of a standard page (`x_std_<name>`) can leave a setting out or label it falsely, and nothing on the page told an admin that it is not the original; `?standard=1` existed but had to be known.
Repair: the route draws, outside the page, the line "Changed by your company. Show the original" for people who may change settings. A shipped page marks the runtime as ours; a company's own version does not, which is what M2 reads.

**M4. Rule R-A would have changed the reviewed plan of tracks that are running.**
Place: design section 11, "How to read it".
What was wrong: "the step moves to the track that places the screens, and the track closes without it" also applied to T15I and the other tracks at work today. Order 935 says nothing running is stopped; dropping a step on which a requirement or a KPI of the track's spec hangs would have stopped its acceptance.
Repair: a running track follows its row only where that costs its plan no more than a note; otherwise it builds as planned with its `NOT FROM BLOCKS` line.

## Notes

1. **Size.** 161 steps, against about 135 in the estimate the owner was given. The difference is the staff app (16 steps where the estimate folded it into part 19) and `TBLK12`, which converts what other tracks code before the general blocks are in `main`.
2. **The part ends late by design.** `TBLK12` needs six tracks of part 59 (TUI02, TUI03, TUI07, TUI18, TUI23, TUI24). `TBLK1` to `TBLK11` do not wait for them.
3. **Two needs are in the lane, not in `main`:** TUI08 (pull request 232, its acceptance is owed) for `TBLK3` and `TBLK4`, and TIP14 (pull request 255) for `TBLK5`. A need in the lane counts as met (`autobuild/COORDINATION.md`, section 2), so the tracks can start from those branches.
4. **The 27 added needs reorder work; they do not add any, and they hold no place idle.** The margin is small for the ten tracks behind TIP2 (43 steps before them, against 42 to 52 for `TBLK5`). Part 60's first tracks have priority 1 and those tracks priority 6, so the blocks should be there first. If they are not, a chain with a free place claims the track with `--early` and builds its server steps first; the design's section 11 says so.
5. **The permission change is `TBLK2` only**, and its review step (`TBLK2S11`) is planned on Fable at high, as section 13 asks. `TBLK3` adds no right on the server; its review stays on Opus at high, with the cases of M2.
