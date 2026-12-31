No changes needed.

# TADGS14: review

I read the brief, the spec, section 6 of the research document, the fixtures and the whole diff, and changed no code, test or document. No frozen contract file, fixture or `THIRD_PARTY.md` row was changed by the step; nothing was copied.

## The points of the brief

1. **Can the cap be raised beyond spent + more, by the first budget too, set on another account, or lose its limit?** Not by the wire itself.
   - The limit is `spentMinor + moreMinor`, both whole and not negative, the sum safe and at least 1, written in millionths with `BigInt`. A first budget with a `spentMinor` other than 0 is a `TypeError`, and so is a missing `accountBudgetId` (only exactly null makes a budget).
   - Every resource name is made from `ctx.accountId`, and ids must be plain numbers. A proposal or a billing setup of another account in the answer is `unknown`.
   - No request holds a limit type or `INFINITE`. `UPDATE` carries the mask, `CREATE` none (C13).
   - Reading follows C14, also for a credit above the amount served, an adjusted limit below the approved one, and `INFINITE`. A limit with neither member is unreadable, never "no limit".
   - Two limits remain that the wire cannot close, both in the builder's report: a caller that passes a `spentMinor` that is too high raises the cap, and a credit larger than `moreMinor` or than the amount served leaves more than was meant (C14).
2. **Can a lost answer of `createAccount` lead to a second account?** Only if the caller asks again without looking. A cut or empty body, 302, 408, 499, 5xx, and a 200 that does not name a new account all give outcome `unknown`. An empty `findAccounts` is no proof either, because no page says how soon a new account is listed. `TADGS15a` has to put this into `WIRE_NOTES` or wherever the notes are written.
3. **Does a request with our manager's rights touch another account than `accountOf` names?** No. All three operations address `ctx.accountId`; a manager above it is only the login. `closeAccount` never puts the customer's id into its request.
4. **Does anything claim that a cap is in force?** No. The comments in `cap.ts` say that `{ ok: true }` means proposed, and `readAccountBudget` gives the limit that still holds, with `pending`. A first budget that waits for approval reads as null; the builder's report asks for that note.

## Other checks

- **Pages of `findAccounts`:** the cursor's id is checked again, ids must rise, the cursor counts rows that are left out, and the marker is compared again with its capitals.
- **C17:** `TOO_MANY_ACCOUNTS_AT_MANAGER` is `quota`, with a test.
- **Honest tests:** I put 18 faults into `cap.ts` and `manager.ts`, one at a time, and restored the files after each. The tests caught 17. The other one changed the `build` of `closeAccount`, which never runs because `operation` answers the refusal first, so behaviour stayed the same.
- **Deviations in the builder's report:** each is right. Amounts are read with `BigInt` and not `numberOr0`, because a float is not exact beyond 2^53; absent spending is still 0.

## Commands

- `pnpm test packages/ads-wire-google`: 32 files, 2772 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Typecheck took 0.4 s, so it probably used its cache; the code is the same as in the builder's verify.
- The full `pnpm verify` was not run, as the brief says. The builder's log `.tmp/TADGS14.log` ends with `exit 0 in 1639 s`.
- No page of Google was opened: there is no fixture correction. The shapes marked `confirmed: false` stay unconfirmed until a live check (research, section 7).
