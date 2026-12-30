No changes needed.

Nothing was changed under `packages/` or anywhere else, so the full `pnpm verify` was not run again (the brief asks for it only
after a change there). The builder's report says exit 0; I did not reproduce that. No frozen contract file is touched, and
nothing was copied, so no `THIRD_PARTY.md` row is due.

## What was checked

- **Commands run.** `SHARE_KPI=1 pnpm test .../generated.test.ts .../time.test.ts`: 40 passed; printed
  `TAS5 KPI viewers: pairs=5000 types=0 fields=0 texts=0 values=0` and
  `TAS5 KPI time: shared_get_p95=19.1ms copy_12=282.9ms blocks=12`. `under-load.mjs --runs 5` on part 0, the slowest of the
  25 in my run (121 ms): 5/5 passed, max 319 ms, median 224 ms, exit 0.
- **A pair is what the brief says.** Stored as `storedScreen` of `procedures/screens-shared.ts` does it, opened by all six
  roles with the screen's own features and `mine` false.
- **The judge does not ask the code.** It reads the answer's JSON, `SEEN`, `READABLE` and tables written by hand. `SCREEN_REFS`
  is used only to find what is hidden in the stored screen, as the brief allows.
- **The proof can fail.** Nine wrong copies of `screens.ts` (temporary files, removed) were judged on all 6,032 pairs:

  | Wrong cut | Pairs 0 to 199 | All pairs: failures |
  |---|---|---|
  | hidden fields treated as seen | noticed | 489 |
  | every record treated as readable | noticed | 957 |
  | free literals of a filter kept | noticed | 1,310 |
  | captions kept (all but a detail's) | noticed | 3,976 |
  | section titles of a detail kept | noticed | 738 |
  | any text accepted as a choice | not noticed | 424 |
  | settings taken out not counted in `removed` | not noticed | 17 |
  | a text block emptied, not taken out | not noticed | 0 |
  | a literal compared with no field kept | not noticed | 0 |

  The emptied text block leaks nothing: its text is still removed. The last one is a limit of the proof, see below.
- **The threshold for paths is not met by hidden types alone.** A field of a hidden type counts as hidden at its path too, which
  could have hidden an empty proof. Counted only where the type is seen and the field is hidden, every field path still occurs,
  the rarest `chart groupBy.field` in 14 pairs. `board titleFieldId` has none, as no role hides a title field of a type it sees.
- **The marker threshold.** 328 of the 834 screens hold a marker; the 172 further ones bring it to 500, are opened by all roles
  and count for leaks. The deviation is stated in the report and in `docs/DECISIONS.md`.
- **The times.** The 12 blocks are 4 figures, 3 charts, 3 lists, a board and a text. Without `SHARE_KPI` nothing is judged. The
  role cache is off for opening, so the reading is on the slow side. The renderer is the stand-in.

## Notes, no action in this step

- Low: TAS10's generator makes no filter that compares a literal with no field, so these pairs do not prove that such a literal
  goes. `packages/server/test/assistant/screens.test.ts` has cases of its own for it (lines 1648 and 1899); I did not run them.
- Low: the four numbers on the line `pairs=5000` also include the 1,032 further pairs, so a leak there would show on that line.
  The builder's report says so.
