# TOF1S09ab · An offer without an end, with its amounts and kinds

**Waits for the other session's S07a, S07b, S08a and S08b in this branch**; the track session merges them first. If `packages/server/src/limits/offer-kinds.ts`, `packages/server/test/offers/small-plan.test.ts` or the seed's draft without an end is missing, change nothing and report `STATUS: BLOCKED: <what is missing>`. When this brief was written S07b was not finished and S08a and S08b did not exist: **it is checked again against the merged code before the step starts**.

Depends on: TOF1S09a, TOF1S07b, TOF1S08a, TOF1S08b. Requirements Q42.108 for an offer without an end, and the rest of Q42.107 and Q42.110.

## Outcome

Staff save and publish an offer without an end, and one that is limited to some kinds of record. A company on it has exactly the amounts and kinds it was shown, from the first use on. When it pays, every kind is there, also on the pages that colleagues have open.

## How this step is worked

- **A command the permission check refuses stays refused.** It is not tried in another form or by another tool; the report names it. Source files are changed with Edit and Write, never by a script that writes source text.
- **The repository is public:** no secret, no person's address, and nowhere (code, tests, comments, report, commit message) an account of how a limit could be passed. Say what the function does and what a customer gains.
- **No offer is special:** no branch, name or number in code comes from the trial or the free version. Tests make their own offers.
- **Only the stand-in for Stripe.** Nothing is bought, no key is asked for.
- **Long commands run detached**, one after another, output in `.tmp/`, and are not looked at every few minutes. Neither the builder nor the reviewer runs a whole `pnpm verify`. The gate runs all tests of `packages/{server,server-admin,api-contract,db}` in six parts (`autobuild/steps/tof1-gate.mjs`), about 65 minutes, so you do not run them all. Your own runs are `pnpm test packages/server/test/offers/ packages/server/test/limits/ packages/server/test/shell/ packages/server-admin/test/trials/ packages/api-contract/ apps/client/ apps/admin/ tools/seed/`.
- **They/them** for people. The checks in `autobuild/plan.json` stay as they are; no limit is raised, no test weakened. Where a test of today must change because the behaviour asked for here differs, the report names the test and the sentence of the specification.

## Read

- the closing blocks of S07a, S07b, S08a, S08b and S09a, and its line `For TOF1S09ab:`; `autobuild/handoff/TOF1/S07.md`
- `docs/design/part-42.md` 3.5, 4.4, 7
- `packages/server/src/limits/offer-kinds.ts` (`offerKinds`, `forgetOfferKinds`), what S07b made for `limits.enforce_quotas` and the exact count, `packages/server/test/offers/{support.ts,small-plan.test.ts,kinds.test.ts}`, `packages/server/test/offers/no-end.test.ts`
- `apps/client/src/views/shell.tsx` (`useConfigFollows`: `personal` and `stage` are the pattern), `apps/client/test/shell-personal.test.tsx` ("several reasons in one answer of me lead to one reading"), `packages/server/src/procedures/me.ts` (`buildMe`), `packages/api-contract/src/contract/me.ts`, `packages/api-contract/test/contract.test.ts` ("answers me.get with every member the table lists")
- `packages/server-admin/src/procedures/trials.ts` (the last lines of the check of an offer's content), `packages/server-admin/test/trials/versions.test.ts` (the cases with `not_yet`), `packages/api-contract-admin/src/contract.ts` (`trials.offers.save`: the remarks on `days` and `recordTypes`), `apps/admin/src/routes/trials/**`, `en.json` (`admin.trialsPage`)

## Owns

- `packages/api-contract/src/contract/me.ts`, `packages/server/src/procedures/me.ts`, `apps/client/src/views/shell.tsx` and a case in `apps/client/test/shell-personal.test.tsx` or a new file beside it: one value; `docs/ARCHITECTURE.md`: the row `me` of section 10, which the contract test reads
- the refusals `not_yet` of `days` and of `recordTypes` in `packages/server-admin/src/procedures/trials.ts`, their cases in `packages/server-admin/test/trials/versions.test.ts`, the two remarks in `packages/api-contract-admin/src/contract.ts`, and the text on the staff page with its tests
- `packages/server/test/offers/no-end-limits.test.ts` (new)
- `packages/i18n/locales/en.json` (and `ar-XB.json` by its command), `tools/contract-frozen.json` by `pnpm contract:record`; lines at the end of `docs/DECISIONS.md`

## Do not change

- Every migration; `middleware/allowance.ts`, `procedures/signup.ts`, `views/signup/**` and the limits themselves. If a case below is red because S07a, S07b or S09a is wrong there, the smallest repair is allowed and the report names it with its reason; a change of a migration is `BLOCKED`.
- `procedures/billing.ts`, `views/billing/**` (S09b, S09c); what a trial with an end does; `permissionsVersion`.

## Interfaces

- **Pages that are open follow the kinds.** `me.get` carries one more optional value, `kindsKey`: a short text that is the same as long as the kinds are the same, in whatever order they are stored, absent when all are allowed. It comes from `offerKinds`, which the access policy of the same request uses too: no second reading of the database, and never another answer than the policy's. `useConfigFollows` reads the configuration anew when it changes, also from a text to none, once for several changes in one answer, as for the stage. A server that never sends it changes nothing. `permissionsVersion` stays as it is: shared pages and files are kept by it.
- **`trials.offers.save`** takes `days` null and a list of `recordTypes`. Both lines with `not_yet` go, with the remarks in the contract and the text "Offers without an end cannot be saved yet." on the staff page. `required` (with a card), `no_export`, `out_of_range` and every other refusal of the kinds stay as they are.
- **Amounts and kinds** need no code here: S07a and S07b go by the offer that `billing_state` and `tenant_offer_kinds` answer, and S09a made both answer it. This step proves it.

## Tests of today that change

- `versions.test.ts`, "…and for now every kind: not_yet" and "…and for now always: not_yet": only the lines that expect `not_yet`. They become saves that succeed and are read back; the other refusals in both cases stay. Q42.107 and Q42.108; the code says of these lines "Nothing enforces these two yet".
- S08a's case of the text at the length, and a case of S08b that expects an offer without an end to be refused or given to nobody, if there is one: the same sentence. The seed's draft stays a draft.

## Done when

- `offers/no-end-limits.test.ts`, with the values of S07b's small plan (its helpers are used, not copied) on an offer without an end, for a company that came through the signup: the same refusals hold as in `small-plan.test.ts` (one person more than allowed, one record more, a kind that is not in the offer, the assistant), by every way `small-plan.test.ts` covers, and the same first use holds
- paid: at the next request that reads anew the plan holds, with every kind; what was made before is there unchanged; cancelled and over: as any cancelled company, and the offer's kinds do not come back
- a test saves, publishes and reads an offer without an end and one with kinds, and one with both; `not_yet` is in no file of the offers any more, and neither is its text; the staff page saves both in its component tests
- a page of a colleague that is open reads the configuration anew when the kinds change after a payment, once, and not when nothing changed; two changes in one answer are one reading
- `me.get` with and without kinds makes as many readings of the database as before this step
- the frozen record, the DECISIONS lines and every short command of this step in `autobuild/plan.json` (exit 0); the report `autobuild/reports/TOF1S09ab.md` holds `Whole run: owed until TOF1S09c`, `Deploy:` (no migration; what an older page or server does with the new value) and `## Closing block`

## For the reviewer

You did not see the work. From here on staff can offer what S07a, S07b and S09a built, so ask whether anything of it is still open: read the three closing blocks for what they left to others, and look for each point where it was done. Does `kindsKey` ever differ from what the access policy of the same request allows? Does a page that stays open after a payment, or after staff changed the offer, show what the server decides? Is there a case in which a company gets an amount or a kind it was not shown, or is refused one it was? This is reviewed a last time before the merge as a change of permissions and money.

## Out of scope

- Going on with the next offer (S09b), what `/billing` says (S09c), such an offer in a browser from the staff page to the workspace (S10), an offer after a cancelled plan (TOF3).
