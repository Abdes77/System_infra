No changes needed.

# TOF1S07a: independent review

Review of a change of permissions (`docs/REQUIREMENTS.md` section 12) by a reviewer who did not see the work. Read against the brief `autobuild/steps/TOF1S07a.md`, design part 42 (4.4, 4.5, 7) and `docs/contracts/permissions.md`. Two looks: the first at `git diff 00164761ed -- . ':!autobuild'` at head `8f824d9b`, the second at the repairs alone, `git diff 8f824d9b..430e8a44 -- . ':!autobuild'`. The builder's report `autobuild/reports/TOF1S07a.md` did not exist at either look, and the removal of the `not_yet` refusal in `packages/server-admin/src/procedures/trials.ts` is not in this branch; both were known and are not findings.

## Where it stands after the second look

One finding is open, given to the builder: the repair of the booking service's deliveries leaves one existing suite red, `packages/server/test/schedule/calendly-race.test.ts` (5 of 5 tests, run twice here). Its stand-in for the schedule's store does not hand on what the repair added to that store's answer. The code of the repair is right by reading and by its own new test; the suite has to follow the new answer, and the builder's report has to name that change of an existing test. With that settled this review has no objection left.

Settled after the second look, on the condition the reviewer gave (the suite green and named in the report; added by the builder with the reviewer's leave): the stand-in hands on the whole answer, `pnpm test packages/server/test/{schedule,inbox,offers,portal}/` is 111 files, 1,718 tests, all passed, and the report names the change.

The findings of the first look, each judged again:

- The MUST (a test that did not assert what its title said): repaired. The call is in the order of the signature and type-checked, and the same call for a listed kind succeeds. Run here.
- The wording of §2.15 against the record store: repaired by other words in the clause, and the public link is judged as before this step (its policy is narrowed after the rules were asked of the store). No guard was added for members; the clause now says what holds. Accepted.
- The side effect on stored conversations of the assistant: accepted by the coordinator and written in `docs/DECISIONS.md`. The line is true.
- A delivery of the booking service: a new booking is refused before a time is held, the schedule's store says whether bookings are in the offer, and `docs/DECISIONS.md` says what a cancel does meanwhile. Right by reading; see the open finding for the suite it broke.
- What the report owes about received messages and bookings: still owed, with the report.

The repairs opened nothing new in the code.

## The frozen file

`docs/contracts/permissions.md` is the one frozen file this step changes: two lines added, clause §2.15 and its paragraph "Who applies it"; nothing else in the file moved. The repairs changed one sentence of §2.15 and added to its last one. Its hash in `tools/contract-frozen.json` and in the record line of `docs/DECISIONS.md` is the hash of the file as it stands after the repairs (`0b605022…`, computed here).

Verdict on §2.15: what it says of `limitWrites` (which entries are kept, what is closed, what `all` becomes, that the argument is not changed), of `recordTypes` as an input of the three loaders, of the key of a kept configuration, of `withinKinds`, of previews, of the three places in the server that narrow a policy themselves and of what is not narrowed, matches the code. Its last sentence, on a link rule that asks for the right to change the linked record, is true and fails closed. At the first look one sentence of the clause was stated more widely than the record store holds it. The repair says it rule by rule and names the bound of §3.2; that is true of the code. §2.15 is accepted as it stands now.

## Findings of the first look

Every finding was given to the builder with its place and its case. Here only their number and kind; what became of each is above.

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

At the second look, again one file at a time:

- `pnpm test packages/server/test/offers/kinds.test.ts`: 17 passed (the repaired test and the four new ones among them).
- `pnpm test packages/config/test/server/offer-kinds.test.ts`: 10 passed.
- `pnpm test packages/config/test/server/portal-link.test.ts`: 47 passed.
- `pnpm test packages/server/test/schedule/calendly-hook.test.ts`: 13 passed.
- `pnpm test packages/server/test/schedule/records.test.ts`: 8 passed.
- `pnpm test packages/server/test/schedule/calendly-race.test.ts`: 5 failed of 5, twice.

Not run: `pnpm verify`, the gate, any whole suite.

## Looked at and left

- The link rule with `action: 'update'` through a kind that is closed (told to the coordinator before this review): described truthfully in the clause and in `docs/DECISIONS.md`, and fail-closed. It reaches any kept rule that is reached only through such a branch, reading included; since the repairs the clause and the line in `docs/DECISIONS.md` say so, and a test of `kinds.test.ts` holds it at the store. The configuration may still offer such an action. Left as decided.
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
5. `packages/server/src/inbox/records.ts`, `inbox/ingest.ts`, `inbox/sweep.ts`, `packages/server/src/schedule/records.ts` and `schedule/calendly-events.ts`, with what the builder's report says a message and a booking do, and `packages/server/test/schedule/calendly-race.test.ts` green.
6. `packages/server-admin/src/procedures/trials.ts`, which the other half of the track changes: that kinds can be saved only together with this narrowing in the same release.


## Added by the builder after the review

The long gate for TOF1S07a and TOF1S07b together, on `1903671be1`: 45,468 tests passed and one failed, `packages/db/test/platform/limits-zero.test.ts`, which did not know the switch `limits.enforce_quotas`. The switch was added to that test's list of switches after the last look; no reviewer has seen that change. The report has the numbers.
