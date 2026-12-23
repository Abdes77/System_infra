# Review of TADIS11a

No fault in what the code does was found. Three texts that would have misled TADIS11b were corrected, and the
test of `narrow.ts` now also covers reads that follow each other.

## Found and changed
1. **Medium, the note for TADIS11b about the end of a range is wrong** (report, last lines of "Deviations"). The input of
   `listLeads` has only `from`, but the end can be asked: `packages/ads-wire-linkedin/src/leads.ts` builds
   `submittedAtTimeRange` with `start` = `from` and `end` = `ctx.now`. That is `env.now` of Q41.1621, point 2. The right note
   is below. The comment of `Range.to` in `narrow.ts` now says it.
2. **Medium, when a halved range counts as failed.** The comment of `narrow` asked for 3 failures for every range. With the
   waits of 1, 5 and 15 minutes that is over 6 hours for about 18 ranges, and two bad leads could pass the 24 hours of
   `too_old`. Q41.1624 asks for 3 failures only before the narrowing begins. The comment now says that one is enough.
3. **Low, a line of docs/DECISIONS.md does not match the code**: `narrow` always asks its last range once more, also when that
   range has just failed. The code is the safer of the two and stays; a review line at the end of the file corrects it.
4. **Low, the comment of `ReadEffect.cursor`** called `drop` the end of the read. For `no_proof` and `too_old` the read begins
   again with the same `from`; only `waitMs` null ends it. Comment corrected.
5. **Low, tests.** The simulated zones all had midnight on a whole hour of UTC, nothing tested `readFrom`, `cutAtSkipped`,
   `narrow`, `addSkipped` and `retrySkipped` together, and the test for days of 23 and 25 hours compares `from` with itself.
   Added to `narrow.test.ts`: the zones +5:45 and -3:30, and "reads one after the other": LinkedIn, Meta, and Google in
   Stockholm and St. John's across both changes of the clock, 60 seeds each, with leads listed late, outages of up to 3 days,
   requests that fail for no lead, and a repaired wire. After each complete read every listed lead is read or in a noted
   place; after the repair every lead was read and none was reported lost.

## Note for TADIS11b (replaces the last point under "Deviations" of the builder's report)
- LinkedIn: give the wire the asked range's `to` as `env.now` (`to_at`; with `to` null: `asked_at`), the same for every page of
  that range. No filter and no change of the wire is needed. This holds for the ranges of `narrow`, `cutAtSkipped` and
  `retrySkipped`. A `from` after that `now` makes the wire throw a `TypeError`; these functions never give one.
- Only the wire gets `to_at` as its time. `last_complete_at` stays `asked_at`, and the judgment of a lead's time keeps the real
  time.
- Meta and Google have no end and need none: `to` is null there.
- Three failures of class `unknown` on one page begin the narrowing; after that one `unknown` is enough as `failed`. Any other
  answer: ask the same range again. At Meta and Google a request that failed for no lead makes the place wider until the
  daily second try; asking twice there is cheap.
- "No slot" of the own bucket goes to `answerOf` as `not_sent` with the reason `paced`: an unknown reason counts as a failure.

## Checked without a finding
- Own generator and slow reference, written and run before the builder's test was read: 4,000 lists each for LinkedIn (end
  counted in and out) and Meta, 1,000 for Google in eight zones. No readable lead was lost outside a place. At Meta and Google
  every lead that any beginning can reach was read. A LinkedIn place is at most 1 minute. The most requests for one place: 20,
  27 and 14. My first run stopped on a readable lead in the same millisecond as a bad one at the end of the read; that lies
  on the border of the noted place, so my reference was wrong, not the code. The Google run then took too long and was cut
  from 4,000 to 1,000 lists.
- 400 series of reads for each platform, with a repair: no lead between two reads.
- Changes put into `narrow.ts` on purpose: three of five were caught by the tests. The other two (Google halved to 24 hours in
  place of 1; going on at `high` after the whole range answered) lose no lead as far as I can see.
- The table of Q41.1621, point 6, and Q41.1625, cell by cell; each interval of Q41.1620; a held back `last_complete_at`; the
  hold; what the platform keeps.
- Remains as the builder wrote: a LinkedIn that fails every request costs about 17 requests per minute of range. TADIS11b
  should bound it. Above 100 places the oldest is reported as maybe lost, as the brief limits it.

## Commands
- `pnpm test` with `due`, `read-rules`, `narrow` and `rules.test.ts`: 4 files, 99 tests passed.
- `tadi-checks.mjs free`: ok; `scope TADIS11a`: ok; `report TADIS11a`: only the line `Verify:` is missing (joined run).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm verify` was not run, as told.

Copied files: none. Frozen contract files changed: none.

Changed after the full run:
- `packages/server/src/advertising/leads/narrow.ts` (comments only)
- `packages/server/src/advertising/leads/read-rules.ts` (comment only)
- `packages/server/test/advertising/leads/narrow.test.ts`
- `docs/DECISIONS.md` (one line at its end)
