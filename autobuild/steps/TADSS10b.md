# TADSS10b · The one door

- Mark: needs TADK and TADH. Exactly: `sendWire`, `sendWireAsPage`, `noteRate`, `SendAnswer`, `AccountRef` of the transport;
  `Change` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged
  code wins over this brief.
- Requirements: Q41.1107, Q41.1108, Q41.1109. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1107 Q41.1108
  Q41.1109`

## Outcome

Every answer has one meaning, every id in a request is proven to be this tenant's, and nothing else in the product can send a change
to a platform.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADS-part-a.md, A: `onError`, `namedAs`, `ErrorVerdict`, points 1, 3, 4, 7, 8
- packages/server/src/advertising/transport/{index,pacing}.ts (contracts and comments), core/{steps,owned,assets,facts,alarm}.ts,
  binding.ts
- packages/server/test/advertising/sim/
- packages/ads-wire-meta/src/errors.ts lines 20 to 70
- autobuild/archive/TADH/reports/TADHS13.review.md

## Owns

- packages/server/src/advertising/core/{send,outcome}.ts
- packages/server/test/advertising/{send,outcome,door-imports}.test.ts
- packages/server/test/advertising/seams.test.ts (added)

## Do not change

- `transport/**`; its import test.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `core/send.ts` as Q41.1107: `runStep`, `readWire`, `callWire` with its closed list, a table of name to condition; `tieConversion`
  is one of them, taken from the binding, its two ids through `sourcesOf`. (`linkBilling` is not: its conditions read TADM's rows,
  which do not exist yet; TADG2 adds its line.) `readWire` and `callWire` take a **`ReadEnv`** `{ db, actor, account, binding, now()
  }`, smaller than `ApplyEnv`, and a last optional argument `{ pageId? }` that sends through `sendWireAsPage` (the Page is one of
  `owned`). They answer `{ kind: 'ok', value }`, `{ kind: 'error', error: WireError }`, `{ kind: 'not_sent', reason, retryAfterMs }`
  with every reason of the door, or `{ kind: 'lost', code }`; they throw only for our own mistake.
- `core/outcome.ts`: the table of Q41.1109 as data, one test per line.
- **Meta's 613/1487632 and 613/4841018 are never given to `noteRate`** (NOTES section 8, TADH): they are the limit of one object.
  The change goes `sending → waiting`, reason `edit_rate`, for the wait it names, the account goes on, and pausing and lowering stay
  possible at once. `perObjectRate(platform, code)` holds the two codes; every other `rate` calls `noteRate({ platform, accountId:
  <the platform's id>, retryAfterMs })`, never with null.
- A `TypeError` thrown by `sendWire` itself means nothing was sent: `failed`, `our_mistake`. `not_sent` `wrong_account` was counted
  by the door: `failed`, no second alarm. `not_sent` `platform_stopped`, `feature_off`, `not_available`: again after 10 minutes
  whatever time the door names.
- Codes a wire refuses with are not listed in our code (Google has `gender_not_supported`, `keyword_not_supported`,
  `currency_not_valid`, `lead_form_not_supported`, `phone_not_supported`, and more will come): class `invalid` decides, the code is
  kept.
- A build that throws because the body is over 262,144 bytes is `failed`, class `invalid`, code `too_large`, nothing sent, never
  `unknown`.
- `account.load` reads `accounts/rows.ts` with the tenant's `db`; `objects` is passed with **every** request whose `objectIds` is
  not empty, also when it names the account (else the door answers `objects_missing`), and **for every request of a managed account
  at every platform, and at Microsoft for all, an empty list too** when it names nothing (TADHS16: without it nothing leaves for a
  managed account, and an alarm is raised). It is `makeOwned` of the `names` of `sourcesOf` (TADSS10a), with the binding's `namedAs`
  and the ids this change recorded; an id without a source: `wrong_account`, nothing sent. For the kinds of Q41.1519, 8 only ids
  that reads of **this run** gave count; for a create and a cap those of an earlier run too. An id no table can know is not in
  `objectIds`, and the request must name the account.
- `door-imports.test.ts` reads every source file: who imports `sendWire`, `sendWireAsPage`, `sendDiscovery` (only
  `accounts/discover.ts`), `applyChange` (only `changes/apply-job.ts` and `pause-job.ts`), and that every `effect: 'change'`
  operation throws in `readWire` and, but for the names of its table, in `callWire`.
- **`onError`** (Q41.1519, 3 and 7) is asked by `readWire`, `callWire` and `applyChange` through one function in `core/outcome.ts`,
  `readError`: first `fineWhen`, then `onError`, then the table by class. Only for errors that are `not_applied` and of class
  `invalid`, `permission`, `policy`, `notFound`, and for an `AdsRefusal`; **never for `auth`, `billing`, `rate`, `quota`,
  `conflict`**. `not_the_account` only for `permission`. For a lowering request its answer decides nothing but whether the error
  counts toward `lost_access`; none of the three verdicts ever counts.
- `fineWhen` with `transient`: as `checkStep` of TADSS09a allows it; a tie that fails with it is done and the create goes on; a lost
  one is sent again (`repeat`).
- A need that a read or `callWire` got is written to the account (`needs`, `needs_who`, `needs_from` = the operation) when it has
  none, or one from the same operation, and ends when that operation works again.
- An `AdsRefusal` is no mistake: no alarm `our_mistake`, not counted by the breaker, class `invalid` with its own code.
- **`feature_off` and what lowers**: the door lets no change but a pause and a removal out without the feature (TADHS16e; contract
  section 8). A lowering request that is no pause (budget, end day, cap) and gets `feature_off` is not asked again: the answer is
  `pauseInstead`.

**From the finished steps (23 December 2026, chain C):**

- `noteAccessWorked(db, actor, { accountId, now, namedAs })` wants the `namedAs` of the binding (review of TADSS11a).
- `makeOwned` accepts only the very array `sourcesOf` returned, and only for that tenant and account (review of TADSS10a): a copy or a merged list is refused. Make it anew for each request, never keep it. `recorded` holds only ids that answers to requests of this very change gave: test that no id from an action or a payload gets in. The limit of 200 counts parts too: one request names at most about 100 ids of two parts.

**Replan of 25 December 2026** (it wins over the lines above):

- `objectIds` have kinds: `runStep`, `readWire` and `callWire` ask `sourcesOf` with them, and `idsOfInput` (TADSS10d) compares the input
  before anything is built. `tieConversion`: the ad group as `ad_group`, the conversion as `conversion`.
- The `WireContext` comes from `core/context.ts` (TADSS10d) alone.
- `setSendObserverForTests` (contract section 15): right before each request, and never what the platform is sent: no body, header or token.
- **A wrong pair of currency and digits is an error of the read, never a value** (TADT2, point 6): class `invalid`, alarm `our_mistake`,
  once a day and account; `readWire` answers `error`, and no caller may take it for "no budget" or for an empty list.
- **Wrong digits are ours, never the platform's** (TADG): on a change Google's build throws a `TypeError` without a `WireError` as cause, on a read its answer is of class `unknown`. Both end as `our_mistake`: nothing written, alarm, **no retry**. `wireContext` (TADSS10d) refuses such a currency before the request, so a real `unknown` keeps its retries.
- **A stop leaves whatever the currency** (review of TADSS10d, contract sections 8, 12, 13, 15; attack case A4-22 holds it): `wireContext` refuses an account in a currency its wire does not take, for every request. For `setStatus` to `paused` or `removed`, and for nothing else, the door builds with `stopContext(account, now)` (`core/context.ts`: the same context with digits `NaN`, so an amount in the request throws), proves the built request with `onlyReduces` before it leaves, and reads the answer back with `wireContext`; without one (the currency again) the change stays `unknown` and is settled by the read-back, never taken for failed.
- **A step named as an operation of the contract holds that very operation of the wire** (same review): a closure such as Google's `accountCapFor(ids)` carries ids past `idsOfInput` and `unlistedId`. Its step is named `accountCapFor` and its input is `{ ids, value }`; a step whose operation is not the wire's own is refused as `our_mistake`.

**Replan of 29 December 2026:**

- `ReadEnv` gets `readBackOf?: string`, the id of our change (TADSS07e), and `readsFigures?: true` (TADSS07e); `readWire` hands them to `sendWire` as they are. `readWire` alone does; `callWire` and a changing request never have one. The first is given by TADSS17 and 19c alone, the second by TADSS22b alone. A case for each: given, it arrives at the door; left out, it is not there.

## Done when

- **a managed request the door refuses because it could leave the account** (`staysInAccount`), through the core: exactly **one** alarm `wrong_account` in `platform.ads_alarms` (the door's own; the core notes none), nothing left, the change ends `failed` with the step named and never counts as sent. Planted fault: a second note by the core turns it red
- a tie with its two ids swapped sends nothing; the observer sees tenant, account, change, step key and `objectIds` of every request, in order, and throws outside `APP_ENV=test`
- a binding that answers a verdict for everything: pauses, a lost sign-in and the billing hold work as before; `permission` on
  `tieConversion` with `not_the_account`: the account keeps its access
- ids: an ad of another row under this group, a budget of another campaign, a swapped budget without this run's read: nothing is
  sent; with the read it is; `tieConversion` with a foreign conversion: nothing
- `outcome.test.ts`: every line of the table; the two Meta codes leave `ads_holds` empty and a pause of the same account goes out at
  once
- `send.test.ts`, on every simulated platform with a managed row: `runStep`, `readWire` and `callWire`, with ids and with none, pass
  the door; `door-imports.test.ts`; the attack cases of group `door` and the leak of a platform message are run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/send.test.ts
  packages/server/test/advertising/outcome.test.ts packages/server/test/advertising/door-imports.test.ts
  packages/server/test/advertising/seams.test.ts packages/server/test/advertising/context.test.ts` passes, and so do the
  other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10b` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Carrying a change out (TADSS10c). The claim and the journal (TADSS15c, TADSS16).

## Review

By an agent that did not see the work, on Fable at high effort. Isolation of ids, and every way round the door, dynamic imports and
re-exports included. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the door (`send.ts`), the reading of outcomes and the import rules (isolation, money), whose object a request names, and what `onError` may decide. The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10b | second look at the door (`send.ts`), the reading of outcomes and the import rules (isolation, money), whose object a request names, and what `onError` may decide (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10b'` |
```
