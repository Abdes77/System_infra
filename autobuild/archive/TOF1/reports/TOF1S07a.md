STATUS: DONE

# TOF1S07a · Kinds of record, held by the access policy

While a company is on an offer that names kinds of record, every policy a record store is given for it allows adding, changing and named actions but export for those kinds only. Reading, searching, exporting and deleting stay for all. A company without such an offer gets the policy, the configuration and the key of before.

## What was built

- **`limitWrites(policy, typeIds)`** in `@erp/permissions`: pure; each rule of the result is the one of `policy` or `{ allow: false }`. A policy with `all` gets the listed types written out.
- **The loaders** (`packages/config/src/server/{loader,portal,portal-link}.ts`) take `recordTypes` with each request, find the types by key in the schema they have, and resolve with the narrowed policy. The list, sorted and each key once, is a part of `resolvedKey`. Without a list the key is the one of today, byte for byte.
- **`packages/server/src/limits/offer-kinds.ts`:** `offerKinds`, kept 30 seconds per company and process, one reading at a time. A failed reading keeps the last answer; without one it throws. It never counts as "all".
- **Applied** in `context.ts`, `shell/locks.ts`, `access-explain.ts`, `procedures/data-sources.ts`, `procedures/portal-links.ts`, `portal/{access,link}.ts`, `role-access.ts`, `inbox/records.ts`, `schedule/records.ts`.
- **Two queues that would have tried without end:** `inbox.sweep` starts no run for a company whose offer leaves out a kind it needs, and a delivery of Calendly is refused before its time is held.
- **Documents:** `docs/contracts/permissions.md` §2.15 (new), its frozen record, five lines in `docs/DECISIONS.md`.

## What happens to a message or a booking meanwhile

- **A received message** stays `staged` as it arrived. Nobody is told, and a message of a visitor of the site is shown to no member. When the company has the kinds it needs, the sweep files it as any other. A word that asks for no more messages is worked on then too, not before.
- **A booking** is refused and its time is free again. The booking page still offers times. A customer cannot move or cancel a booking that exists while bookings are not in the offer; a member with the right can remove it.
- **Calendly** sends a refused delivery again for a day, then stops.
- **Sending a message and the reply of the assistant** have a finite number of attempts, as before. A reply of the assistant spends its call of the model at each of them.

No start offer of the design has inbound mail or bookings together with kinds that leave them out.

## Runs

| Run | Result |
|---|---|
| `pnpm test packages/permissions/ packages/config/ packages/server/test/{portal,workflows,inbox,schedule}/`, before the repairs of the review | 25,459 tests passed, 1 failed: the text pinned in `harden.test.ts`, see below; it passes since |
| `pnpm test packages/server/test/{offers,procedures,permissions,shell,limits,print,csv,background} …/ai/actions.test.ts`, before the repairs | exit 0, 190 files, 2,586 tests |
| After the repairs: `pnpm test packages/server/test/{schedule,inbox,offers,portal}/` | exit 0, 111 files, 1,718 tests |
| After the repairs: `packages/config/test/server/{offer-kinds,portal-link}.test.ts` | pass (57 tests) |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each, after the repairs |
| `node tools/checks/frozen.mjs` | exit 0, 54 frozen files match |

**The long gate**, once for TOF1S07a and TOF1S07b together, on `1903671be1` (the reviewed TOF1S06aa joined) and databases made anew, alone on the machine, 1 January 2027, 07:10 to 08:13 UTC:

| Run | Result |
|---|---|
| `node autobuild/steps/tof1-gate.mjs 1/6` to `6/6` | parts 1, 2, 3, 5 and 6 exit 0; **part 4 exit 1**. Together 45,468 tests passed, 1 failed, 81 skipped |
| `pnpm test packages/permissions/ packages/config/ packages/records/` | exit 0, 27,663 tests, 4 skipped |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |

The one failure was `packages/db/test/platform/limits-zero.test.ts`: it listed the new switch `limits.enforce_quotas` among the numbers whose 0 once meant "not set". The switch is now in its list of switches, beside the two that were there; what the test asserts is unchanged. It passes alone; part 4 was not run a second time, as nothing but this test file changed.

**Not run:** part 4 again, and no whole `pnpm verify`.

## Existing tests that changed

- **`packages/server/test/workflows/harden.test.ts`:** it pins the line that builds the policy of a workflow. The line is now `await withinOffer(db.tenantId, buildServicePolicy(roles), schema)`. The brief: "Where it is applied: … `role-access.ts` (workflows, API keys, the assistant's keys)".
- **`packages/server/test/schedule/calendly-race.test.ts`:** its stand-in for the schedule's store hands on the whole answer of the real one, which has the member `offered` now. No expectation changed. The brief: "If a queue would do so, that is repaired here."

## Done when

- The laws and the table (`limit-writes.test.ts`), the two lists and the unchanged key (`offer-kinds.test.ts`), every caller and the existing records (`kinds.test.ts`), the change after a payment with a set clock (`reader.test.ts`, `kinds.test.ts`), the list of callers (`store-callers.test.ts`): hold.
- **Not in this branch:** the refusal `not_yet` of `recordTypes` in `packages/server-admin/src/procedures/trials.ts`, and the test that `trials.offers.save` takes kinds. The chain session gave that file to the other half of the track.

Whole run: GitHub's run on the draft pull request, owed after the review of TOF1S07a

Deploy: `pnpm db:migrate` before the new server: the server calls `platform.tenant_offer_kinds` (4201) at the first request of a company, and answers an error where the function does not exist. This step has no migration of its own.

## For the last reviewer

Open first `packages/server/test/offers/store-callers.test.ts` (each store and why it is right), then `withinKinds` and `resolvedKey` in `packages/config/src/server/loader.ts`, then `packages/server/src/limits/offer-kinds.ts`.

## Deviations

- **A link rule that asks for the right to change the linked record** admits nothing while that record's kind is not in the offer, as under `readOnlyPolicy`. `docs/DECISIONS.md` says what it means for the CRM template.
- **A stored conversation of the assistant closes** when the kinds change, as with any other change of access.
- **`permissionsVersion` does not change with the kinds,** as it does not with the features of a plan: an open screen follows at its next load of the configuration.
- **`docs/contracts/configuration.md` is unchanged:** the loaders' input is not frozen there.

Existing code (rule 14): not searched; permissions and offers are specific to this platform.

Skipped: none. Nothing needed an account or a key.

## Closing block

For S07b, S08b, S09a and S09b.

```ts
// @erp/permissions
limitWrites(policy: AccessPolicy, typeIds: readonly string[]): AccessPolicy
// @erp/config/server: LoadAccessInput, the portal's and the links' input
recordTypes?: readonly string[] | null          // keys; null or absent: all
// packages/server/src/limits/offer-kinds.ts
offerKinds(tenantId): Promise<readonly string[] | null>
forgetOfferKinds(tenantId): void                 // S09b: call it where a company takes an offer
withinOffer(tenantId, policy, schema): Promise<AccessPolicy>
```

- **Who adds a call of `createRecordStore`** names it in `store-callers.test.ts` with its reason and passes its policy through `withinOffer`.
- **S08a and S09a:** an offer that names kinds and has inbound mail or bookings should name their kinds too; else see "What happens to a message or a booking meanwhile".
