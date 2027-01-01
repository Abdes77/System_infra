Changes needed.

# TOF1S07a: independent review

Review of a change of permissions (`docs/REQUIREMENTS.md` section 12) by a reviewer who did not see the work. Read against the brief `autobuild/steps/TOF1S07a.md`, design part 42 (4.4, 4.5, 7) and `docs/contracts/permissions.md`. The change read is `git diff 00164761ed -- . ':!autobuild'` at head `8f824d9b`, with a clean working tree. The builder's report `autobuild/reports/TOF1S07a.md` did not exist yet, and the removal of the `not_yet` refusal in `packages/server-admin/src/procedures/trials.ts` is not in this branch; both were known and are not findings.

## The frozen file

`docs/contracts/permissions.md` is the one frozen file this step changes: two lines added, clause §2.15 and its paragraph "Who applies it"; nothing else in the file moved. Its hash in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md` is the hash of the file as it stands (`1ea3eb5e…`, computed here).

Verdict on §2.15: what it says of `limitWrites` (which entries are kept, what is closed, what `all` becomes, that the argument is not changed), of `recordTypes` as an input of the three loaders, of the key of a kept configuration, of `withinKinds`, of previews, of the three places in the server that narrow a policy themselves and of what is not narrowed, matches the code. Its last sentence, on a link rule that asks for the right to change the linked record, is true and fails closed. One sentence of the clause is stated more widely than the record store holds it: one finding, given to the builder. The clause is not accepted as written until that is settled, by a guard or by other words; either way the hash and the record line follow.

## Findings

Every finding was given to the builder with its place and its case. Here only their number and kind.

- 1 MUST: a test of `packages/server/test/offers/kinds.test.ts` does not assert what its title says. Shown by running. The code it is meant to hold is right by reading.
- 4 SHOULD: one on the wording of §2.15 against the record store (shown by running); one on a side effect of a changed policy outside the record store (by reading, one part by running); one on what a delivery of the booking service does when the store refuses it, and on a sentence of `docs/DECISIONS.md` about it (by reading); one on what the report of the step owes about received messages and bookings (by reading).
- Notes: what tests do not reach, and small matters of wording. None blocks.

No finding is a path by which a record of a closed kind is added or changed.

## Checked by reading

From the writes, not from the diff.

- Every call of `createRecordStore` in `packages/*/src`: the fifteen of `packages/server/src` (the list of `store-callers.test.ts` is complete and each reason is true) and the one of staff in `packages/server-admin`, which is left as decided. No other package and no app builds a store. No statement in `packages/server/src` writes a record table beside the store; the three importers of `@erp/records/system` are those of §6.1.
- Each writer to its policy: members and administrators (`context.ts`, `accessFor`), previews (read-only, draft, as roles), API keys and the assistant's keys (`role-access.ts`), imports (direct through the request's store and its `freshAccess`; the job of a started import and a planned one through `recipientAccess`, read anew in every slice), offline commands (the request's store), workflows as a person and as a role (`workflows/principal.ts`, built anew for every step), the assistant (proposing and confirming use the store of the request that confirms), printing (`actionPolicy`, and the attach through the caller's store), the intake runs (the owner's access, anew in every slice), the portal (`portal/access.ts`, with its pre-commit check), public links (read-only), the inbox's and the schedule's system stores and everything that calls them, notifications and shares (read only). None holds an access across a change for longer than one request or one slice of a job, and none takes a policy from elsewhere.
- `limitWrites` against `readOnlyPolicy`, `namedRule` and the way the store resolves an entry (`types[id] ?? all`); `withinKinds` and how keys become ids (keys of a tenant's own types carry the tenant prefix, live keys are unique).
- The kept configuration: `resolvedKey`, `resolvedFor`, `ownShape`, `policyShape`, `withinMember`. Every input of the answer is in the key; without a list the key and the path are those of before. The facts kept per version in `portal-link.ts` depend on the roles as written or hang on a resolved configuration, which is keyed by the list.
- Other things kept by policy: the shared totals memory and stored totals (read rule and hidden fields, which narrowing leaves), the change feed, `permissionsVersion`, the digests of devices, printing and shares.
- `limits/offer-kinds.ts`: the time is counted from the start of a reading, one reading per company, a forgotten reading is not kept, a failed reading gives the last answer and never one that was forgotten, without an answer it throws, and no path goes on with "all" after a failure. `tenant_offer_kinds` (4201) answers null or a list that is never empty.
- The queues: `inbox/ingest.ts`, `inbox/sweep.ts`, `inbox/send/job.ts`, `inbox/outbound.ts`, `inbox/ai/reply/job.ts`, `inbox/handoff/locks.ts`, `schedule/book.ts`, `schedule/calendly-events.ts`, `routes/schedule-hooks.ts`, `schedule/sweep.ts`. Nothing is tried again without end by this server. A received message of a company without all three kinds is left as it arrived and is started by the first sweep after the kinds are there. A member's message that the store refuses gives its reservation back. A sent message is not sent twice because of a refused write of its records.
- `access-explain.ts`: the narrowed rights are shown, no refusal of a role is named for an action the offer leaves out, and its store only asks.
- The lines of `docs/DECISIONS.md` and the edit of `packages/server/test/workflows/harden.test.ts`: the pinned line changed with the code it pins; the test is not weaker. No other existing test changed.

## Run

One file at a time, while no other run used the machine.

- `pnpm test packages/server/test/offers/kinds.test.ts`: 14 passed.
- `pnpm test packages/server/test/offers/reader.test.ts`: 7 passed.
- `pnpm test packages/server/test/offers/store-callers.test.ts`: 4 passed.
- `pnpm test packages/permissions/test/limit-writes.test.ts`: 17 passed.
- `pnpm test packages/config/test/server/offer-kinds.test.ts`: 10 passed.
- `pnpm test packages/server/test/workflows/harden.test.ts`: 9 passed.
- Three scratch scripts under `.tmp/`, run with `tsx` and deleted: one for the MUST, two for two of the SHOULD findings. No database was used by them.

Not run: `pnpm verify`, the gate, any whole suite.

## Looked at and left

- The link rule with `action: 'update'` through a kind that is closed (told to the coordinator before this review): described truthfully in the clause and in `docs/DECISIONS.md`, and fail-closed. It is wider than the one example of the CRM template in that line: any kept rule that is reached only through such a branch, reading included, admits nothing while the kind is closed, and the configuration may still offer the action. Left as decided.
- A reading of the kinds that keeps failing gives the last answer for as long as it fails, so one process can differ from another for longer than 30 seconds during such a failure. The brief asks for this.
- The kinds are no part of `permissionsVersion`: an open page keeps the buttons it drew until it reads the configuration anew. The server decides.
- `store-callers.test.ts` reads text: a store built under another name would pass it.
- The note in `docs/contracts/configuration.md` that lists the input of `loadAccess` names neither `attributes` nor `recordTypes`; it is not owned by this step.

## For the last reviewer before the merge

Open in this order:

1. `packages/permissions/src/policy.ts` (`limitWrites`) beside `packages/records/src/store/condition.ts` (`compileRule`, `targetRule`), and §2.15 of `docs/contracts/permissions.md` with what became of the finding on it.
2. `packages/server/src/limits/offer-kinds.ts`, then `packages/config/src/server/loader.ts` (`withinKinds`, `resolvedKey`, `loadAccess`, `resolvedFor`).
3. `packages/server/test/offers/store-callers.test.ts` against a fresh search for `createRecordStore(` and for the loaders in `packages/*/src`: a caller added by a track merged since then is the likeliest gap.
4. `packages/server/test/offers/kinds.test.ts`, the test of the assistant, after its repair.
5. `packages/server/src/inbox/records.ts`, `inbox/ingest.ts`, `inbox/sweep.ts` and `packages/server/src/schedule/calendly-events.ts`, with what the builder's report says a message and a booking do.
6. `packages/server-admin/src/procedures/trials.ts`, which the other half of the track changes: that kinds can be saved only together with this narrowing in the same release.
