# Review of TWS2S02 · A booking, stored first

Changed outside autobuild/ and docs/ in this review:
- `packages/server/src/sites/booking/{book,ceilings,stored}.ts`, `packages/server/src/sites/door/index.ts` (a file of TWS18: `proven` in what the door lets through, and `askProof`)
- tests: new `packages/server/test/sites/booking/{kill.test,book-runner,book-worker}.ts`; changed `packages/server/test/sites/booking/per-day.test.ts`, `packages/server/test/sites/door/proof.test.ts`, `packages/server/test/schedule/booking-callers.test.ts`

No frozen contract file changed, by the step or by this review. No file was copied, no dependency added.

## Found and changed

1. **The second half of `booking.per_day` (medium; decided by the track session during the review).** Once half is taken, every booking needs a solved sum. A sending without one, also from a page without script, is handled as every suspect attempt: stored for the company where it has `sites.forms`, no time taken, no outcome, answered `call_us` with phone and e-mail. A script is asked for the sum, solves it and books. Below the half nothing changes.
   - Bookings without a solved sum also have a number of their own, half of `booking.per_day` rounded up, counted by all processes together. So the rule holds for many sendings at once and in a process that has not counted yet. A script that meets that number is asked for the sum by `askProof`; nothing is stored then, and its ticket stays good.
   - A company that raises its number during the day gets the new half at once. Before, a process kept the old half until midnight UTC.
   - The case "a person without script books as before" in `per-day.test.ts` stated the old rule and is replaced. New cases: just below and at the half; script with and without the sum; a page sending; the same sending again; the next day; another website of the company; a company without `sites.forms`; eight at once; processes that know nothing of the day; a raised number.
2. **Missing test: a real kill (medium).** See (a).
3. **Missing test: a command whose time was given back before its record was written (low).** Taking out the guard in `bookOffered` left every test green. The case is now in `booking-callers.test.ts`, and is red without the guard.
4. **The clock of `per-day.test.ts` (low).** It went back to the start of March after the 31st, and could pass the times the visitors were offered. It now only goes forward, and the times lie further ahead.

Three lines added at the end of docs/DECISIONS.md; the first replaces the step's line about the sum.

## Questions of the track session

**(a) A killed process.** `kill.test.ts` sends the booking in a process of its own, with the real app and the door's own tables, and that process ends itself with SIGKILL just before a chosen statement leaves it. Seven places: in the change of the entry, after the entry, after the time is held, after the record, after the booking, in the last change, after the last change. For each the test first checks what the dead process left, then sends the same words again: one entry, one hold, one record, one outcome, with the ids committed before the death. Once more gives the same answer and writes nothing.

**(b) The form, the inbox and the assistant.**
- `outcomes.ts` and `holds.ts`: one new function each, which only reads; nothing that was there changed.
- `booking-callers.ts`, read line by line: each new branch needs `command`, which only a `website_visitor` can have. For a lead and a user `own` is undefined and `made` null, and every statement and answer is the one from before.
- The step changed no test of the inbox, the assistant or the form, and all of those run here pass.
- `entries/place.ts`: old and new `sentFrom` compared over 256 pairs of `Referer` and hidden field. They differ only where one of the two is an address under `/_s/` other than `/_s/form`. By reading, no page there holds a form of ours that sends.

**(c) The export.** Complete for the hash. It stands in `schedule_offers`, `schedule_holds` and `site_entries` alone (the test "what stands where" searches every table the migrator can read), and the export replaces it in all three. Of an entry only the hash behind the time is gone: the time, the answers, the landing address and the links to lead and outcome stay, and an order's reference stays whole. The manifest names the column as replaced. `EXPORT_RULE` stays 2: nothing wrote an entry of kind `booking` before this step, so no finished archive holds such a hash.

**(d)** Decided by the track session; built as point 1.

## Ran

- `static.sh`: lint, typecheck and check exit 0, on the final code.
- `packages/server/test/{sites,schedule}`: 98 files, 1843 passed. One case was added to `booking-callers.test.ts` after that; that file, `sites/booking` and `door/proof.test.ts` ran again at the end: 8 files, 169 passed.
- `packages/server/test/{isolation,settings-module,limits,export,assistant}`, `inbox/{ai,leads}`, `procedures/{site-entries,settings-module}`, `api-keys/leak`, `packages/server-admin/test/{export-delete,lifecycle}`, `packages/{settings-registry,site}`: 315 files, 12727 passed.
- Not run: a whole `pnpm verify` (TWS2-COMMON.md leaves it to GitHub), the browser suites, KWS9.

Planted faults, one at a time, each taken out again: 15, of which 14 were red at once: the half not asked for; the number without a sum off; that number not remembered; a raised number ignored; a script barred and not asked; a page sending asked for a sum; `proven` ignored; stored without `sites.forms`; the hash kept in an attempt; a booking without the entry's command; the outcome without the release; a waiting entry not gone on with; another token's hash accepted; a booking of an ended entry left standing. The 15th is point 3 above.

Only read: `fields.ts`, `finish.ts`, `shared.ts`, `token.ts`, the part `booking` and its texts, the setting, `read.ts`, the order of locks.

## For the track session

- S04: a page sending with a script's ticket and no solved sum gets the page "too many", as the form does on a day that is over. The plain way of the script has to send without that ticket.
- A sending that is refused and not stored is counted again for its address and person when it is repeated.
- Two points for the track session, told in the final message.
