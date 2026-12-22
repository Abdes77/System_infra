No changes needed.

# TADFS05 review: what was checked

- **Spending never reads as less, or as 0.** A row without a readable `spend`, day or id makes the whole answer an error, as do a
  negative or exponent amount, one too large to hold, a row over several days, a missing `data`, and `paging.next` without a cursor.
  Spending is rounded up. A bare number is read like text.
- **Status filters.** The states per level were compared with the enums on Meta's saved pages of campaign, ad set and ad: all are there
  but `DELETED`. `findByMarker` sends all eleven states for every kind; that is the parameter's own enum and agrees with the fixtures.
- **A running campaign never reads as paused or removed.** Only `status` decides, a state taken over from a parent changes nothing,
  an unknown state is `active`, a missing one is an error.
- **Accounts.** Usable, payable and cap agree with Q41.712; a cap that cannot be read is an error, never "no cap".
- **Absent objects.** Only 803 gives null; 100/33 stays an error. Ids are digits, no request asks for a credential.
- **Tests.** Each tag's tests were read against its sentence in the brief. The changed test in `constants.test.ts` is not weaker: it
  compares the registry with `open.json` exactly. The runner and the fixtures are unchanged, and no frozen contract file changed.
- `src/answers.ts` and `test/answer.ts` are outside "Owns" but only hold what the step's three files share.

Known limits, no fault of this step (all follow the brief or the common file):
- Low: an action `lead` or `omni_purchase` without `value` counts as 0 (Q41.715). Spending is not touched. For the live check.
- Low: a campaign's `endDay` comes from `stop_time`, and Meta does not say how it merges the ends of the ad sets. It can lie in the past
  while an ad set still runs, so callers must not take it as proof that spending has ended (common file, section 2, point 7).
- Low: below the account, figures leave out deleted objects, so only the account level holds all spending.

Commands run, all passing: `tadf-checks.mjs` `cases s05`, `open s05`, `fixtures all`, `package`, `scope TADFS05`, `drift TADFS05`;
`pnpm test packages/ads-wire-meta` (15 files, 1120 tests); `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
The full `pnpm verify` was not run, as the common file's section "Reviewers" says.

Fixture corrections: none

Shared ground changed: none
