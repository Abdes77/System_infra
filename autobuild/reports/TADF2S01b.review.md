# Review of TADF2S01b

## Found and changed

1. **An attack the spec names was missing (medium).** Q41.1552, 3 says that the door does not look at the `fields` of a connected account, and that a list there could show an agency's other clients. `attacks.json` had the way through `business{owned_ad_accounts}` for `one_manager` only, which is the side the door does refuse (`staysInAccount` on the branch of TADH). The report and `docs/DECISIONS.md` did not mention that the other side was left out.
   - Added to `cases/attacks.json`: `getAccount.account_in_request_through_business.one_sign_in`. There are now 276 cases.
   - `cases/attacks.test.ts` now asks for this case under both.
2. **One case could have been deleted without a test failing (low).** `manager.identityState.foreign_page.one_manager` was asked for by no test, because that request names our business alone. `cases/attacks.test.ts` now asks for it.

No frozen contract file changed, in the step or in this review.

## For later steps, nothing changed here

- **S13:** the new case is not stopped by the door. What finds it is the comparison with `fields.json` (S02b). It needs no edit of the door.
- **A lead of B in `sendResults`** has no case, as the builder's report says (its point 8). The door cannot see it. The spec of TADC has a measure for it: a result of another tenant, 0. TADC's code was not looked at.
- **The invoice group in `manager.createAccount`** (`billingId` `group:<digits>`) could be that of another tenant, who would then pay for A's ads. The brief's closed list of attacks has no kind for it, so there is no case. TADM chooses that id and should hold it to the tenant.

## Checked

- Five attacks named before the files were opened: a budget or status change on B's campaign; an ad set or ad under B's parent or with B's picture or video; B's Page with a wrong token or none; B's lead or lead form; B's dataset, or an answer that lists what is B's. Each has its cases.
- All attack cases were read, those of `one_sign_in` by comparing them with their twins of `one_manager`. The ids each request names were compared with the wire's code and Q41.1552, 1.
- All 161 error rows were read. Class and code of more than twenty were compared by hand with `src/errors.ts`, among them 190, 17/1885172, 3979, 613/1487632, 80014, 415, 3980, 299, 2000, 11, 368, 23007, 803, 100/33, 6202, 1/99, 2/1504041, 3902, -1, 300, 3910001 and 100/3858079. No difference. `person` agrees with the table of Q41.1553, 4; `leaves` with Q41.1510, Q41.1553 and Q41.1555, 2.
- `fields.json` against the wire's code and Q41.1544: no difference.
- The tests read the numbers from the text of `src/errors.ts` and check that no number was overlooked. None is skipped or empty.

## Run after the changes

- `tadf2-checks.mjs tests` with the three files: ok, 1,097 passed.
- `free`, `untouched`, `types`, `scope TADF2S01b`: ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run again: `autobuild/steps/TADF2-common.md`, 3 leaves it out for a review that changes only files below `PT`. The builder's full run is older than these two changed files.
