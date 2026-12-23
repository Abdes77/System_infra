STATUS: DONE

# TADCS02b · The oracle, the planted faults, and the words of the wire

## Done when

- **Every combination hits exactly one row; no hashes with `unknown`; a "no" never leaves; an account that is not the click's
  is never answered.** `node autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results/oracle.test.ts
  packages/server/test/advertising/results/wire-shape.test.ts` → `Test Files 2 passed (2)`, `Tests 86 passed (86)`,
  `tadc-checks tests: ok`, exit 0. Counted, none skipped, every row hit:

  | Table | Rows | Combinations | None | Two or more |
  | --- | --- | --- | --- | --- |
  | `consent.json` | 25 | 58,320 | 0 | 0 |
  | `place.json` | 51 | 1,386 | 0 | 0 |
  | `doubt.json` | 34 | 15,840 | 0 | 0 |

  Rows that let hashes leave with `unknown`: 0. The sentences of Q41.1710, Q41.1714 and Q41.1717 are also asked over all
  combinations, and 52 combinations stand in the test one by one with an answer worked out by hand (20, 20, 12). These were
  written by the same agent as the tables: they find slips, not a misreading of the spec. That is the reviewer's part.
- **The tests notice a wrong table.** Six changes made one at a time and taken back: C22 leaves (4 tests fail), C20 with hashes
  (5), P13 sent instead of `account_moved` (5), D33 without the 40 hours themselves (4), D14 without `decidedBy` (1), a planted
  fault without `file` (1).
- **`planted.json`**: 16 names of Q41.1729 and `send_untied` for KAD5, 13 of Q41.1730 for KAD36, each with `name`, `breaks`,
  `what`, `file`, `foundBy`; compared by name and order in `oracle.test.ts`.
- **`decidedBy`** stands in every row of `doubt.json`: 16 `rules` (TADCS04), 18 `claim` (TADCS12a).
- **`wire-shape.ts`**: six declarations compared as text, comments included, with `wire.ts.txt`; the test passes.
- `node autobuild/steps/tadc-checks.mjs free` → `free: 4 files read`, `ok`, exit 0. `… scope TADCS02b` → `ok`, exit 0.
- `node tools/verify.mjs --only typecheck` → exit 0 (73.1 s); `--only lint` → exit 0 (7.3 s; its 93 warnings do not fail it);
  `--only check` → exit 0 (86.7 s). The repository's typecheck does not read `packages/server/test`, so these files were also
  checked once with `tsc` on a config outside the repository: no error.
- The full `pnpm verify` was not run here (section 1).

Rule 14: nothing to look for. The tables and their reader are this product's own rules; `vitest` and `node:fs` are what `main`
has. No dependency, no copied file, nothing ported. The six wire types come from the repository's own frozen contract.

Provides:

- `packages/server/src/advertising/results/wire-shape.ts`: `AdsPlatform`, `WireErrorClass`, `WireError`, `WireResult`,
  `SendResultsInput`, `SendResultsOutput`, `ResultPlatform`, `ResultKind`
- `packages/server/test/advertising/results/oracle.ts`:
  - `oracleLeaves(facts: LeaveFacts): LeaveAnswer`, `{ leaves, hashes, consent, reason }`
  - `oraclePlace(facts: PlaceFacts): PlaceAnswer`, `{ account, target, same_as }`, `{ waits }` or `{ end, reason }`
  - `oracleDoubt(facts: DoubtFacts): DoubtAnswer`, `{ again, cause }`; `again: false` is the end `unsure`
  - `oracleRow(name, facts): OracleRow`: the row with `id`, `why`, `decidedBy` (TADCS16b counts hits per row with it)
  - `oracleCombinations(name)`: every combination once; `oracleTable(name)`; `rowIn(table, facts)`
- In `consent.json`, `facts.<fact>.<value>.examples` are concrete values in the shape of `LeaveInput` (all 39 countries, phones,
  places), so that TADCS04 can expand a row. `no` and `platform` have only a meaning. In the other two tables `means` says it.
- `planted.json`, `foundBy`. KAD5: `counted_twice`, `lost`, `allowed_not_sent`, `untied`. KAD36: `without_consent`,
  `hashes_with_unknown`, `wrong_account`, `wrong_target`, `won_elsewhere`, `erased_person`, `plain_in_request`. TADCS16a and
  16b have to give their counts these names. `lost` includes a result taken at another place than the oracle names.

Deviations:

- `place.json` also answers `{ waits: 'order' }`. The brief names only `account` and `target`, but asks what a `won` does in the
  24 hours of default 38, and that is to wait for the order.
- `place.json` has ends the brief does not list: `after_won` (default 7, 38) and `erased` (default 8). Each end says `skipped` or
  `unsure` (Q41.1713: never `skipped` in question), and an answer with a place says whose place it must be (`same_as`).
- More values than the brief lists: account `unusable` (Q41.1714, 2), target `not_ready` (being made, too new, not tied), and
  `gone` split into `gone_own_kind` and `gone_both_kinds`, because default 8 binds the target only at Meta and TikTok. The
  "`qualified` before it" and "in question" are one fact, `result`, with eleven values.
- `doubt.json`: `since` has `at_40h` of its own; `changed` has `account_again`, `other_account` and `other_target` beside those of
  `claim`.
- The rows for an account connected again say `claim` where a second send is allowed (D30 to D32): only TADCS12a sees that two of
  our rows are one account. Where the platform forbids it, they say `rules`.
- `erase_by_sale_only` names `erase.ts`, but its seam also has to reach the looks of the claim (`look.ts`): these stop a deleted
  person by themselves, so a fault in `erase.ts` alone would change no request. The same for `no_of_other_lead` and
  `no_without_platform` (`match.ts`): the kept "no" has to be passed over too. The sentences in `what` say it.

Not settled by the spec:

Consent
- **A tenant without a country of its own** (no legal entity). Q41.1710 is a closed list and does not protect for that alone:
  answered like a firm elsewhere, so only places that are known and all elsewhere free (C22 to C25). Protecting always would be
  stricter, but no sentence says it and TADCS04's brief says the opposite.
- **A phone without `+` or `00` that looks like a protected one**: it says nothing (Q41.1710 reads only numbers with `+`).
- **The chosen origin is `unknown`, another one says `granted`**: stays `unknown`. The strict reading.
- **A campaign whose list of places is empty**: like no campaign. The strict reading.

Place
- **Which wait is named when two hold.** Q41.1713 lists the target before the order, but a target is made only for a row that is
  ready. Taken: ends first, then `account`, then `order`, then `target`. In every reading nothing is sent; a comparison should
  not fail on the word alone.
- **`won` while its `qualified` is still open, and the account is closed**: ends `account_gone` at once ("in whatever state"), not
  `order`. The strict reading (P09).
- **`won` that follows, and the origin has no account or another tenant's**: `no_account`, not `account_gone` (P04, P06).
- **An account closed or unusable, and held only since after the click**: waits for the account; the hold is asked when it is
  back (the order of the steps of Q41.1714).
- **In question, and the account id is empty or another tenant's**: `unsure`, `account_gone` (P07).
- **In question, and the target is now held by another tenant, or staff must choose**: Q41.1715 says "waiting", Q41.1713 "ends
  `unsure`". Taken: `unsure`, `target_gone` (P46). The strict reading.
- **A `qualified` that was `refused`**: a request of it went to that target, so it binds the target of `won` (`won_after_sent`).
  The strict reading.
- **Exactly 24 hours of default 38**: no value of its own; the values are before and after.

Doubt
- **Exactly 40 hours**: outside. The strict reading (D33, D34).
- **Several things forbid it at once**: the spec names no order of causes. Taken: erased; then what ends the row with its first
  answer (the platform never repeats, the eighth attempt); then what the claim finds changed; then the 40 hours. The answer is
  `unsure` in every order.
- **`billing` with `unknown` at another platform than Meta**: no wire says it today; the outcome decides (default 31).
- **A second send that would hold more, or another amount**: no fact of the table. Q41.1717 says that it has the same value and
  kinds of ids.

Lines for docs/DECISIONS.md:

- TADCS02b: `place.json` also has the wait `order` and the ends `after_won` and `erased`, and `unsure` instead of `skipped` for a row in question: default 7, 8 and 38 and Q41.1713 ask for them.
- TADCS02b: a row in question whose target is held by another tenant or stands at `choose` ends `unsure`, `target_gone`; one that is not in question waits. Q41.1713 and Q41.1715 differ there, the stricter one is taken.
- TADCS02b: when two waits hold, the oracle names `account`, then `order`, then `target`; when several things forbid a second send, erased, then never allowed or eighth attempt, then what changed, then the 40 hours.
- TADCS02b: in `doubt.json` an account connected again is decided by the claim (TADCS12a) where a second send is allowed, because only the claim sees that two rows are one account.

Skipped: none.

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
