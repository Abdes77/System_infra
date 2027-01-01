# Review of TINB4S08

Two problems found and fixed, each with a test that was red on the reviewed code; one missing test added.

**This review is not fully independent.** The brief forbids opening the builder's report before the reviewer's own findings
are written down. I printed `autobuild/reports/TINB4S08.md` in my first command, together with the brief, so I had read it
before the diff. I worked from the code and the tests after that, and neither problem below is in the builder's report. Whoever
does the second look owed for this step (or the review of TINB4S09) should count these procedures as reviewed by someone who
had seen the builder's account.

## Found and fixed

1. **A decision on a listed pair could reach a lead the member never saw** (serious: permissions and privacy).
   `accept` and `dismiss` name only the suggestion. When a merge of B into C ended after the list was read, the open suggestion
   (A, B) became (A, C) under the same id. `accept { id, keepId: A, strangersConfirmed: true }` then joined A and C, with a
   confirmation given for A and B, after which the AI may use both sides' messages; `dismiss` refused A and C for good. The rights
   on C were checked, so nothing crossed a permission. Fix: `repointSuggestions` (`packages/server/src/inbox/leads/merge.ts`,
   TINB4S04's file) gives an open suggestion a new id with its new pair, so the old one is `NOT_FOUND`. Dismissed ones keep their
   id, as a test of TINB4S04 requires. A job queued under the old id finds nothing, and `finishMerge` queues the new one, as before.
   Test: "a decision on a listed pair does not reach the lead that took one of the two in since".
2. **The next cursor of `suggestions.list` told of hidden pairs** (minor: existence only, no id or time). A full page had a cursor
   as soon as any row followed, so a cursor to an empty page meant that pairs exist the caller may not read. Fix: option `quiet`
   of `scanReturned`, used by the suggestions only: a cursor only when a returned row follows, looked for within the same 1,000
   rows. A cursor still names only a returned row. After 1,000 rows the page ends with a cursor, as the brief has it; that sign is
   left. Test: added lines in "pages newest first ...".
3. **Missing test:** nothing proved that parallel `assessNow` calls stay within the limit. The code was right (one atomic upsert).
   Test: "calls at the same time do not pass the limit together" (14 at once: 10 queued, 4 refused, 10 events).

Also changed: the comments of the contract, the row of `docs/ARCHITECTURE.md` section 10, two lines at the end of `docs/DECISIONS.md`.

## Checked, no change needed

- `inbox.leads.list` with `unreadOnly`: compared with the loop before the step; same rows, cursor format, chunk sizes and end.
  The new option is off for it.
- Rights: each member procedure reads every lead through the caller's store, then checks `mayWrite` on each, before any count,
  write or job. Missing, foreign and unreadable leads or suggestions are all `NOT_FOUND`.
- `assessment.get`: values only from the caller's row; the exact time is withheld when its field is hidden.
- `assessNow`: rights and binding come before the count, so a refused call costs nothing; the quota is checked before the handler.
- `startMerge` and `dismissMerge` take the same locks of the two leads as the end of a merge; whether two are strangers is
  read inside that change.
- `bindLeads`, the shared settings get and set, `effect`, feature and grant of all nine procedures, the quota site, the
  isolation inputs, the audit details (no values), the three `UI_DEFERRED:` lines.
- The new setup in `isolation/inbox.test.ts` changes no assertion; TINB4S09 already has the case it leaves open.

## Left as it is, for TINB4S09 and the screens

- `strangersConfirmed` is a yes or no about the two leads as they are when the call arrives. If the lead that stays in the pair took
  in a third one after the list was read, the yes covers it too. Closing that needs a version in the input, which the brief does
  not have.
- `betweenStrangers` is per suggestion, the refusal per pair: an open `member` row beside an `unverified_channel_key` row of the
  same pair is listed `false` and still refused until confirmed. That errs on the safe side; the screen should handle the refusal.

## Runs

- Reviewed code with the new tests: 2 failed (problems 1 and 2), 18 passed.
- After the fixes: `inbox-leads.test.ts`, `packages/server/test/inbox/leads`, `procedures/inbox.test.ts`, `inbox/kpi.test.ts`: 416
  passed. Isolation, billing-stage, quota, request-path, `packages/api-contract` and the other inbox procedure tests: 3,021 passed.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks, 2614 cases, procedures 238 of 238.
- Full verify (typecheck, lint and check in it): 58,655 tests passed, 27 files skipped as before. `inbox-leads.test.ts` took
  16.8 s of its 20 s in it, 3.9 s more than the builder measured; there is little room for more cases in that file.
- No frozen contract file changed, no file copied, no server left running.

Verify: exit 0 in 1720 s
