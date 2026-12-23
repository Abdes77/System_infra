STATUS: DONE

# TADIS00: the free half together

Verify: exit 0 (1541 s)

## Done when

- `free-half.test.ts` and every test of the free half pass together: `pnpm test packages/server/test/advertising/leads/free-half.test.ts` 14 passed (7 each for Meta and LinkedIn); `pnpm test packages/server/test/advertising packages/server/test/origins packages/db` 128 files, 3,773 tests passed.
- `pnpm kpi:k1 --gate`: "K1: 0 leaks (2536 cases, 0 failed; tenant tables covered 102 of 102; ... tenant jobs covered 51 of 51)". `autobuild/kpi.json` did not change.
- `node autobuild/steps/tadi-checks.mjs free`, `scope TADIS00`, `attacks --complete`, `attacks TADIS00`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify`, last and alone: "verify: ok in 1540.5 s", "exit 0 after 1541 s". No code was changed after it.

Read as a whole: the diff against `3a90dbf1` of `packages` and `templates`.
- Whole: both migrations; every file of `packages/server/src/advertising/leads` and `packages/server/src/origins`; `jobs/index.ts`; the changes in `packages/i18n`; `tenant-rows.ts`, `tenant-tables.test.ts`, `client-role.extras.json`; `isolation-jobs/origins.ts`; `templates/crm/ads/leads.json`; the two `support.ts`; `fixtures/read.ts`; `rules.test.ts`.
- **In part or not opened.** In part: `packages/db/src/schema/tenant.ts` and `tenant-tables.ts` (the beginning and the end of their diff), `write.test.ts`, `write-stops.test.ts`, `reads.test.ts`, `receipts.test.ts`, `clean.test.ts`, `keep.test.ts`; of the fixtures the ids, times and expected values. Not opened: the attack cases, `ads-lead-tables.test.ts` and the other test files. They were run, and each step's review read them.

Mended, each at its cause:
1. **A lead with half a character (a cut emoji) in an answer that goes into the record was never written.** The database refuses it, so `writeReceipt` ended in the same error at each repeat until the receipt would expire. Reproduced with three leads (name, message, e-mail: `PostgresError 22P02`). `sealLead` now puts `U+FFFD` in its place. Tests in `receipts.test.ts` and `write.test.ts`.
2. **Two clocks in one column.** `updated_at` of an open receipt decides who waits for whom (TADIS12a, with the given `now`), but `storePage` and `eraseOrigins` set it from the clock of the database. Both now set the given `now`. Tests in `free-half.test.ts` and `clean.test.ts`.
3. **An error class could break the note of a failure.** The wires name classes in camel case (`notFound`); `last_error` takes only `a-z0-9_`, so `noteFailure` and `dropAnswer` would have been refused by the database and the failure not counted. `storableCode` (`receipts.ts`) makes `not_found` of it, `other` of what is no code; `parkReceipt` uses it too. Test in `reads.test.ts`.
4. **A rule of the platforms outside `rules.ts`:** the names of the click ids were a table in `write.ts`. Now `LEAD_RULES[...].clickIdName`. The scan in `rules.test.ts` found names only in conditions; it now finds them anywhere in code outside comments.
5. A receipt ended by a deletion kept its `error_code`; it goes with the reason now, as in `writeReceipt`. Test in `clean.test.ts`.
6. Built twice: `instant` (three copies and two inline), `iso`, the minute and day constants and the SQL for a time as ISO text are one file, `leads/time.ts` (`page-time.ts` keeps its stricter `instant`, which names the member); `SkippedRange` is `Skipped` of `narrow.ts`; `MappedField` is `LeadField` of `receipts.ts`; the pattern of an id in `receipts.ts` is `isUuid` of the origins.

Two assertions in `clean.test.ts` were changed: "`updated_at` is later than `created_at`" became "`updated_at` is the given `now`", which is stricter and follows from 2. In `rules.test.ts` the example of a list of platform names moved from "allowed" to "found", for 4. In `write-stops.test.ts` one parameter got its type; no check changed.

Seen and left:
- `docs/DECISIONS.md` has several lines of TADIS05b, TADIS07a and TADIS10a twice, one of them (TADIS10a, `nextChain` sets `chainUntil` to null) in an older form that its review line corrects. This step may only add lines at the end.
- `reads.ts` and `write.ts` each have a small error class of their own to end a change that writes nothing. Other files of the server do the same.
- `keepSlice` sets `updated_at` from the clock of the database. The receipt is at its end then, so nothing is decided by it.

Rule 14: nothing generic was built, so no package was searched for. Used: Vitest and the test helpers of the track.

Provides:
- `advertising/leads/time.ts`: `MINUTE_MS`, `DAY_MS`, `instant(text: string): number` (throws `lead_time_unreadable`), `iso(at: number): string`, `isoColumn(column: string, digits?: 'MS' | 'US'): string`
- `advertising/leads/receipts.ts`: `storableCode(code: string): string | null`
- `advertising/leads/rules.ts`: `LeadRule.clickIdName: string`
- No longer exported: `SkippedRange` (use `Skipped` of `narrow.ts`), `MappedField` (use `LeadField` of `receipts.ts`)
- `docs/ARCHITECTURE.md`, last section "Leads in, and where a record came from (track TADI)"

Plan changes needed: the first four are contradictions or lost leads if a brief is followed as written; the others are facts the brief lacks.
- **TADIS07b** (and the same words for `leads.setBinding` in TADIS15b): "`name` required" is wrong. Right: "`name`, `email` and `phone` required, because `LEAD_SPEC` requires them and `readByKeys` calls a binding without them stale; check the binding before the role, since `leadRoleFits` does not notice a missing field."
- **TADIS11b**, the loop "until the cursor is null, then `endRead`". Add: "`cursor` is null also before the first page, after `restartRead`, after `saveNarrow` and after a kill before the end: store a page before ending a read. Look the readable forms up after `takeRead`, never before. A main read that is cut at skipped places is one read with `to` null that keeps its ranges in `narrow`, never a chain of reads with an end."
- **TADIS11b**, "every page has the same `from` and the same `now`". Add: "at LinkedIn the `now` given to the wire is the end of the asked range (`to`, or `asked_at` when it is null), the same for each page of that range; the judgment of a lead's time keeps the real time."
- **TADIS12b**, add: "the job's time limit is shorter than 10 minutes, and a receipt that keeps failing is not repeated for ever at intervals under 10 minutes: each claim begins the 10 minutes anew for which another lead of the same person waits."
- **TADIS11b**, "What an answer does is `ANSWERS`". Right: "call `answerOf`; no slot in our own bucket is `{ kind: 'not_sent', reason: 'paced' }`. `narrow` begins with `startNarrow` after 3 failures; after that one `unknown` is `failed`. `retrySkipped` wants `triedAt`: give it the `deepAt` the row had before the daily read."
- **TADIS12b**, Read: `leads/{write,count,…}.ts` is wrong. Right: "`leads/{write,bind-leads,binding,map-fields}.ts`, `origins/{count,record}.ts`". And: "the click id goes into `ad.clickIds` under `leadRule(platform).clickIdName`."
- **TADIS05c**, add: "`writeOrigin` cuts nothing and refuses what does not fit its column: clean and cut what comes from an address first, and give an unreadable zone as null. The members of `external_ids` are `campaignId`, `adGroupId`, `adId`, as `write.ts` writes them. After `moveCount` to another day set `counted_day`."
- **TADIS09a**, add: "only `chain_from` says whether there is a chain; while it is null `chain_until` is the last round of lists without the Page and proves nothing. Store all three members after every round; `giveUpPage` clears all three."
- **TADIS09b**, add: "`rereadFromHold` is called after the form's row was written (the order of the locks in `storePage`). Cut `name` to 200 characters."
- **TADIS06b**, add: "`LEAD_RULES` has the member `clickIdName` and `rules.test.ts` its row; correct both together."
- **TADIS14a**, add: "whoever moves a receipt sets `updated_at` to `adsNow()`; of a waiting one it says since when it waits for this reason."
- **TADIS15a**, add: "`left_box` is opened with `openLead(tenantId, receiptId, box)`, which gives `{ name, value }`; answer them as question and answer."
- **TADIS13b, TADIS20**: the section in `docs/ARCHITECTURE.md` exists; its last paragraph "Not connected yet" is what has to be brought up to date.

Deviations:
- No changed file outside "Owns".
- `free-half.test.ts` judges the LinkedIn page with `judgePageLead` too, as the brief says. In the product that function is for Pages only (Q41.1622, 4). The proof, and that a form is read, are given by the test, because nothing makes them yet.
- One LinkedIn person sends twice under one lead id: two receipts and two origins, but one record and one count.

Moved cases: none.

Skipped: none. No platform was called; no step of the free half needs one.
