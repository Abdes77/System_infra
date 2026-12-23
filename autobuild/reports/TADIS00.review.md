# TADIS00: review

One low fault in the seam between TADIS10b and TADIS12a mended, two texts corrected, and one correction for the brief of TADIS11b.

## Found and changed

1. **Low, a note that got lost.** Q41.1623 wants an answer that is cut to be noted. TADIS10b writes the note (`cut`) into
   `fields_box`, but `writeReceipt` read the answers only and emptied that box, so a finished receipt no longer said that text is
   missing. The review of TADIS12a saw it and left it because `sealLead` had no parameter for it; TADIS00 did not list it.
   `sealLead` has a fourth parameter `wasCut = false`, and `finish` hands the note on to `left_box`. When the record holds all that
   is left (a message of 2,001 characters), `left_box` holds the note alone, with no answers. Such a receipt stays as long as its
   record, like any other with a `left_box`. Test in `write.test.ts`, line in `docs/DECISIONS.md`.
2. **Low, docs/ARCHITECTURE.md.** The new section said that receipts are deleted after 25 months; one with a `left_box` is not
   (`keep.ts`, TADIS05b). Added, with the note of 1.
3. **Low, a comment.** The head of `rules.ts` still said that its test looks for conditions only.

## Plan changes needed (besides those of the step's report)

- **TADIS11b**: the report's line says that a main read cut at skipped places "keeps its ranges in `narrow`". The column takes 4,096
  bytes and a list of ranges passes that at about 57 (computed: 55 are 3,972 bytes, 60 are 4,332), while up to 100 places can be
  noted. The database would refuse the row at each repeat. Right: "keeps in `narrow` which range it is in (its beginning), and works
  the ranges out again with `cutAtSkipped` from `from`, `asked_at` and `skipped`."
- **TADIS15a**, add: "`openLead` also answers `cut`; `fields` can be empty while `cut` is true. The declared answer has no member for
  it: the list of answers is then empty."

## Seen and left

- `storePage` writes the code of a refused lead as it is given; one the column cannot hold refuses the whole page. I tried to mend it
  and took it back: the only code is our own `clock`, and the attack test `leaks-1` needs that refusal to prove that the database's
  error leaks no value. TADIS10c should give codes of its own in `a-z0-9_`, never a class of a wire.
- `eraseOrigins` sets `updated_at` of a waiting receipt too, so after such a deletion it no longer says since when the receipt waits.
  The alarm after 1 day (TADIS14a) can come later by that; nothing is lost.

## Checked

- Read: the step's diff; `time.ts`, `receipts.ts`, `reads.ts`, `write.ts`, `rules.ts`, `page-time.ts`, `due.ts`, `narrow.ts`,
  `read-rules.ts`, `binding.ts`; all of `origins/`; both migrations; `free-half.test.ts`; the "Interfaces" of the briefs from
  TADIS01 to TADIS15b that are still to come. Of the other tests only the parts that the change touches.
- Receipts, written by `storePage`, `writeReceipt`, `parkReceipt` and `eraseOrigins`: locks in one order, `updated_at` from the given
  `now` wherever a receipt stays open, columns emptied alike at each end.
- The plan changes of the report for TADIS07b, and for TADIS11b on `answerOf`, `startNarrow` and the empty cursor, agree with the code.
  The others were read and not followed up one by one.
- `tools/kpi/test/**` and `tadi-checks.mjs` in the diff come from the take-over commit `2475a20bc`, not from this step; read only.
- No frozen contract file changed. Nothing was copied, so `THIRD_PARTY.md` needs no row.

Commands, all after the last change of code:
- `pnpm test packages/server/test/advertising/leads/free-half.test.ts`: 14 passed.
- `pnpm test packages/server/test/advertising packages/server/test/origins packages/db`: 128 files, 3,774 tests passed.
- `pnpm kpi:k1 --gate`: 0 leaks, 2,536 cases, 0 failed.
- `tadi-checks.mjs` `free`, `scope TADIS00`, `attacks --complete`, `attacks TADIS00`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `pnpm verify` was not run, as the brief orders.

Changed after the full run:
- `packages/server/src/advertising/leads/receipts.ts`
- `packages/server/src/advertising/leads/write.ts`
- `packages/server/src/advertising/leads/rules.ts` (comment only)
- `packages/server/test/advertising/leads/write.test.ts`
- `docs/ARCHITECTURE.md`
- `docs/DECISIONS.md`
