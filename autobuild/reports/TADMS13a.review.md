# Review of TADMS13a · The states of a request

One problem found and mended.

1. **Medium, correctness (an account in the row).** A member of `set` that is `undefined` was not written, but the check of the row
   read it as a value (`undefined !== null`). The types allow it (`exactOptionalPropertyTypes` is off), and
   `set: { externalId: answer.accountId }` is a likely call. So `waiting` to `leaving` went through for a request without an account
   (shown by the new test before the mend); `made` went through without `made_how`; and `sending` to `ready` after an answer without
   an id was refused with `account_exists`, which would leave the request in `sending`. Now `patchOf` drops undefined members first:
   the row that is checked is the row that is written.
   Test: `request.test.ts`, "takes a member that is undefined as not given".

Changed after the full run: packages/server/src/advertising/managed/request.ts, packages/server/test/advertising/managed/request.test.ts

What was checked:
- `TRANSITIONS` against the table of Q41.1220, row by row: the same 31 pairs and the first row; the order of the reasons and the
  four that are *hand*.
- An account left behind: `left` from `waiting`, `ready` and `refused`, a claim, `ready` after a call and a new round after
  `refused` are refused while `external_id` is set, and no move changes or clears that id. The one way to `left` with an id in the row
  and no leaving is `unknown` to `left` by staff: that is `force`, as Q41.1253 wants it.
- Beginning again while barred: only `beginAgain` begins a round, it reads `barred_at` under the lock, and only `wantRequest`
  clears it. A leaving is not cancelled while barred either.
- Tenant isolation: every statement names `tenant_id` from the transaction, and every exported function that takes an existing row
  is tried from another tenant (M1-11). Audit row and event hold only the named members (M7-6).
- `beginAgain` and the claim against contract section 6, points 17 and 18, column by column.
- No frozen contract file changed, nothing was copied, and no screen, feature key or permission was added.

Commands, all through `lane.sh main`: `tests` with both files (97 passed), `free`, `contract`, `attacks --step TADMS13a`,
`scope TADMS13a`: exit 0 each. `phases.sh`: typecheck, lint and check exit 0 each. No full `pnpm verify` (contract section 1).

For later steps:
- TADMS14, TADMS15b, TADMS15c: pass `sentAt` of your own claim with every answer of a call. It is optional in `moveRequest`, and
  without it a late answer can meet a later claim or round that has the same number of `attempt`. The briefs do not say it yet.
- TADMS13c, TADMS14: a request that goes `waiting` (`slot`) to `ready` and back to `waiting` (`slot`) gets a new `reason_since` each
  time, so the 24 hours of Q41.1217 (passed over) would never end. Try the slot again without leaving `waiting`.
- TADMS13c, TADMS23b, TADMS26: `wantRequest` and `barRequest` write no audit row or event themselves; the caller's change must.
- TADMS23a: a request that was `made`, then given up (`refused`) and is `leaving` goes back to `made` when a wish cancels the
  leaving, with an account that was not usable. Decide there whether such a leaving is cancelled or the wish waits for `left`.
- TADMS23b: `sending` has no way to `left`; `force` goes by `unknown`, and from `made`, `open` or a `refused` request with an
  account by `leaving`, as two moves in one transaction.
