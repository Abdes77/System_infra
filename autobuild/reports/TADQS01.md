STATUS: DONE

# TADQS01 · Cases first

189 cases and 23 recorded answers: TADQS02 10, TADQS03a 41, TADQS03b 28, TADQS05 66, TADQS06 13, TADQS08 12, TADQS09 19, of which 15 need TADA.

## Done when

- `node autobuild/steps/tadq-checks.mjs cases` exits 0: `cases: 189 (TADQS02 10, TADQS03a 41, TADQS03b 28, TADQS05 66, TADQS06 13, TADQS08 12, TADQS09 19), 23 answers`, `tadq-checks cases: ok`
- `node autobuild/steps/tadq-checks.mjs tests - packages/server/test/advertising/business-profile/cases/cases.test.ts` exits 0: `Tests  16 passed (16)`, `tadq-checks tests: ok`
- Every `confirmed: false` has a note that says what no page settles; `cases.test.ts` asks for it, and they are listed under `Not confirmed:`
- `node autobuild/steps/tadq-checks.mjs scope TADQS01` exits 0: `scope: 8 changed files looked at`, `tadq-checks scope: ok`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`verify: ok in 30.3 s`, `13.3 s`, `72.6 s`). `tsc` of the repository reads `src` only, so the two TypeScript files were also checked alone with the settings of `tsconfig.base.json`: no error
- The full run, `node autobuild/steps/tadq-checks.mjs full TADQS01`, exit 0:

Verify: exit 0 in 2943 s (2490 test files, 106193 tests)

- The line TADQ-1 stands in `docs/HUMAN_TODO.md` at the end of "Advertising (part 41): applications with the platforms", with the sentence about 12.TPO-5.

How the values were checked: written from section 3 and Google's pages; then a throw-away second reading of the rules (outside the repository, by the same author, so no independent review) agreed with all 41 profiles and with when a try is due in the 60 state cases of TADQS05. The results of the state cases and the attack cases were checked by reading and by the consistency tests in `cases.test.ts` only.

The two size cases: without a service the facts are 155 bytes. `profile-bytes-texts`: 100 services of 441 bytes and 99 commas make 44,354; each text that goes saves 298 (302 to 4), 49 go, 29,752 stay. `profile-bytes-services`: 100 names of 377 bytes without text; 78 stay, 29,638 bytes, one more would be 30,016.

Rule 14: reused the form of a fixture (`page`, `read`, `note`, `status`, `body`) of `packages/server/test/connectors/fixtures/`. No package was searched for: these are cases of our own rules. Nothing was copied; the answers follow the JSON forms of Google's reference with values made up.

Provides: in `packages/server/test/advertising/business-profile/cases/`: `answers.json`, `profiles.json`, `attacks.json`, `states.json`, `cases.test.ts` and `cases.ts` with `caseById(id)`, `casesOf(step)` (typed by step), `answerById(id)`, `bodyOf(profileCase)`, the lists `answers`, `profileCases`, `attackCases`, `stateCases`, and the types, whose comments say how each member is read (`through`, `then`, `only`, `unchanged`, `sent`, `meanwhile`).

Not confirmed: `locations-first-page` (whether a page with fewer entries than asked for can carry a token), `locations-empty` (what an account without a location answers), `error-403-no-permission` (whether an ErrorInfo comes with it, and its reason), `error-403-scope` (that this interface sends the reason with 403), `error-403-service-disabled` (the HTTP status that goes with the reason), `error-403-rate-limit` and `error-403-resource-quota` (whether this interface answers them with 403; its page of limits names 429 alone). The pages of the interface print no example answer, so every value is made up, and the notes say so.

Doubts: not settled by section 3, and left out of the cases unless said otherwise. The first four matter for TADQS05.
1. **A new row could wait for ever.** After C3 or C4 in `listing` the row has `tried_at` set, `next_read_at` null and `asked_at` older than `tried_at`. By "When a try is due" nothing is then ever due, while C3 and C4 promise the next daily run. Proposal: in `listing` a `next_read_at` that is null counts as come. No case covers it: the two `listing` cases of C3 and C4 stop after the first run.
2. T5 read literally also empties `tried_at` of a `ready` row whose `listed_at` is 28 days old and has no candidates, which would make it read every day. Proposal: T5 only where candidates stand. The `ready` cases do not claim `tried_at`; the two "minute before" cases of T4 have `listed_at` null for this reason.
3. R4 of an early read: 60 minutes later `asked_at` is older than `tried_at` and `next_read_at` may be days away, so the due rule alone would not read again. R4 says that the run goes on; `state-r4-first-then-second` freezes that, because the table says it.
4. The retries "5, 30 and 120 minutes later": from the first failure or each from the last? And what `tried_at` is after a retry that fails. Only the first (5 minutes), `of`, and that there is no fourth are frozen.
5. Whether the run goes on after R6 (no `again` in that case); the `error_code` of R5, R2, R3 and L4; `missing_at` after R7.
6. L1 "or a page is left": whether the run goes on while the slice has time. The two L1 cases let a request take 3 seconds, so both readings agree. C5: whether listing anew happens in the same run (`through` allows both), and whether C5 is looked at when no try is due and nobody asked, or in `choose`.
7. No verified location, but `more`; exactly 200 locations and no further page: is `more` true?
8. A period without `openTime` or `closeTime` at all (not `{}`), and hours over 24.
9. Whether a text is trimmed again when the cut falls behind a space; U+2028, U+2029, U+0085 and the space that does not break; a free service without a name; services that repeat; whether a website is cleaned or written anew as a URL.
10. `at` in the cursor is read as the index into `accounts`, from 0. The rows of nine state cases hold such a cursor; no `expect` does.
11. Which code answers an API key (`not_callable` stands for any), and that TADA's names of sources stay `staff` and `knowledge`.

Deviations: more fixtures than the brief names (one and two accounts, lists for L2 to L4, a closed and an unverified location, a 403 with a reason of the sign-in itself). `states.json` keeps `connected_at` beside `row`, as it is a column of another table. The page of the error form, `docs.cloud.google.com/apis/design/errors`, and `com.google.rpc.Code` were read besides those the brief lists, for the bodies and the status of an error; the first forwards to `google.aip.dev`.

Also changed: docs/DECISIONS.md, one line at its end on how a case is written.

Skipped: none.

Attempt 1: its gate failed on a commit of the orchestrator (corrections of the plan and of two later briefs, made after this step was issued and since reverted), not on this work. Nothing was changed for attempt 2; the full run above is that of attempt 1, and `verified` compares its record with the code as it is now.
