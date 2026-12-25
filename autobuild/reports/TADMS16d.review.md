# TADMS16d · review

Five problems found and mended in the working tree, each with a test; one belongs to later steps. Reviewed in lane 5, before the join. No full `pnpm verify` was run.

## Problems

1. **High. `use` without any proof.** `accessStep` answered `use` when a Page was granted after a request of ours, though nobody had proved whose it is; the very next read of the same facts said `prove`. Three ways led there: (a) a Page that was open or pending before we asked (`page_check`), then a pressed request, or Meta's 3944, which means that we had access already: the question to staff was gone; (b) a Page withdrawn, another Page named, the first one named again, and its new owner agrees to our request; (c) an owner agrees to a request for a Page the customer only claimed. The caller is to end the stop on `use`, so (b) would have opened an account on a sold Page. Now `use` needs a proof, or staff's `allow` for a Page that was never withdrawn. An accepted request alone is `prove`.
2. **High if a caller got it wrong. The order of the facts.** Only a paragraph in the builder's report said that the proof is asked of the row after `noteAccess` and the rest of the row before. The other order opens a sold Page on a proof from while it was closed. This is not safe to leave to a caller. New function `takeAccess` in `identity-store.ts` takes the row itself, writes the answer and gives back the step. The tests go through it; before, the right order stood only in a test helper.
3. **Medium. The "small known gap" harms more than a delay.** A Page that was only found closed read as "was ours" after any later change of the row. The window is not one hour: at TikTok nobody can be asked, and an unpaid account asks nobody, so it stays open for weeks. Another tenant that names the same Page then made it `withdrawn` (stop and `lost_access`) and after 30 days `lost` (the Page cleared). No new column was needed: a Page that was looked at and never was ours is `asked`, and `none` with a look is left to a withdrawn one. `wasGranted` reads two columns instead of four.
4. **Medium. An old `allow`.** The test helper took any `identity_staff_at` as staff's answer, also one from before another tenant named the same Page: `use`, while the row itself said `asked`. `takeAccess` counts only an answer later than `identity_changed_at`; otherwise `page_check` comes again.
5. **Low. A clock that went back.** `identity_changed_at` could be earlier than the proofs it has to end. It is now never earlier than they are, as `afterChange` of TADMS16c does it.

## The questions of the prompt

- **Tenant A on a Page of B:** after the changes no order of calls I tried gives `use` without a proof or an `allow` later than the last change. The store holds no route: two tenants can each have the same Page in their own row, and both then get `page_check`. That only one of them keeps it is the route `page` (TADMS16a).
- **Withdrawn and granted again:** `prove`, also after our own second request, after `pending`, after A, B and A again, and with a proof made while it was closed. What stays is in the spec: one single `none`, then no readable answer for days, then `granted`, is no withdrawal, because Q41.1232 wants two reads. An `allow` of staff (180 days) goes on counting then.
- **Locks and the real `deleteTenant`:** the functions lock one row, the tenant's own request, and nothing of the platform. Both orders were run with a scratch test, taken out again: six deletions with three writers each, and one deletion started while our transaction held the row. No deadlock; every deletion ended; a writer that came later got "the tenant has no request there"; no row was left.
- **Writes, audit, events:** the functions take the caller's transaction and write no audit row, event, task or log line, so nothing leaks here; the audit row and the event are the caller's. In `src` only `identity-store.ts` imports `write` of `request.ts`.
- **A request with a lost answer counts as asked:** right, against the letter of the brief. The owner may have the request; the other way he is asked twice.
- **The same Page named again clears nothing:** right, with one exception that the code now names: when the route had gone meanwhile (staff's release, "Lost" half done), the hold has ended, and whoever claims the route anew calls `clearIdentity` first. A test holds that nothing old is left then.
- **`noteAccess` writes `identity_state` and `identity_changed_at`:** right, no other function may.

## Tests that were changed, and why

- `identity-rules.test.ts`: the table's line "granted because we asked" expects `prove` instead of `use` (problem 1); "staff allow" now covers asked and not asked; the test of `wasGranted` follows its two columns.
- `identity-store.test.ts`: `look` calls `takeAccess`; one expected state is `asked` instead of `none` (problem 3). Seven tests are new.

## For the steps after this one

- **TADMS16a:** use `takeAccess` with `proved: (row) => proofOf(row, now) !== null`. It replaces "The order for one answer" in the builder's report. On `prove` nothing starts and the proof is asked for, also at the first use.
- **TADMS16a:** `ask_once` is the answer to every look until the request is noted. Two workers that look at the same moment would both ask, so one job at a time per tenant must be held there, with a test.
- **TADMS16a, 16b:** the same Page named again after its route had gone: `clearIdentity`, then `setIdentity`.
- **All readers:** `identity_state` `asked` does not say that we sent a request; `identity_asked_at` does.
- **Contract section 7**, `identity-store.ts`, gets one name more: `takeAccess(tx, { platform, identityId, access, askedAt, now, proved }): Promise<AccessStep | null>`; null: the answer is dropped.

Lines for docs/DECISIONS.md: beside the builder's lines, which stay right:

- TADMS16d (review): an owner who agrees to our request proves nothing; `accessStep` says `use` only with a proof or staff's `allow` for a Page that was never withdrawn.
- TADMS16d (review): a Page that was looked at and never was ours has `identity_state` `asked`, whether or not we asked; `none` with `identity_looked_at` means withdrawn.

In the builder's report no longer true: "The first read after our own request was accepted says `use` without a proof", "A known gap, small", and "`none`" as the state of a Page only found closed.

Changed after the full run: no full run was made yet; changed by this review: packages/server/src/advertising/managed/identity-rules.ts, packages/server/src/advertising/managed/identity-store.ts, packages/server/test/advertising/managed/identity-rules.test.ts, packages/server/test/advertising/managed/identity-store.test.ts

Frozen files: none changed. Copied files: none, so no row in `THIRD_PARTY.md`.

Ran: all in lane 5, on the code as it stands now

- the two test files of the step: 88 tests, pass; `request.test.ts`, `free-half.test.ts` and `tasks.test.ts`: 149 tests, pass
- `phases.sh`: typecheck, lint and check exit 0; `needs tadh`, `apart`, `contract`, `scope TADMS16d`, `report TADMS16d 'Rule 14:' 'Provides:'`: ok
- the scratch test against the real `deleteTenant`, and two tenants naming and reading one Page at once: 3 tests, pass
- 17 planted faults, one at a time, 17 caught by a test, all taken out (the hashes of both files are as before): an allow opens a withdrawn Page, an agreed request is a proof, no question for a Page open before us, a withdrawal forgotten, one read is a withdrawal, another Business Center, another Page keeps the columns, an answer for another Page, late answers, back is no change, the clock back, a closed Page stays `none`, the proof before the answer, an old allow, two `none` keep the proofs, open means ours, a request not noted

Read: the brief, TADM-contract sections 1 to 4, 6 (points 10, 17, 18, 22, 27, 29, 34), 7 and 8, Q41.1230 to Q41.1234, the builder's report

- in full: `identity-rules.ts`, `identity-store.ts`, `request.ts`, `look-times.ts`, both test files, `support.ts`, the briefs of TADMS16a; `ads-tasks-races.test.ts`; `page-proof-rules.ts` of lane 7
- in part: `4120_ads_managed.sql` (the columns and checks of the Page), `attacks/pages.json` (M3-1 to M3-8), the briefs of TADMS16b, 16c and 16e, the notes of the wires of Meta and LinkedIn on `requestIdentity`; every use of the new names and of `identity_state` in the repository, by search
