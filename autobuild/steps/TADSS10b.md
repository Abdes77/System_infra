# TADSS10b · The one door

- Mark: needs TADK and TADH. Exactly: `sendWire`, `sendWireAsPage`, `noteRate`, `SendAnswer`, `AccountRef` of the transport;
  `Change` of `@erp/ads`. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged
  code wins over this brief.
- Requirements: Q41.1103, Q41.1107, Q41.1108, Q41.1109. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1103
  Q41.1107 Q41.1108 Q41.1109`

## Outcome

A change is carried out step by step through one function, every answer has one meaning, and nothing else in the product can send a
change to a platform.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/transport/{index,pacing}.ts (contracts and comments), core/{steps,owned,assets,facts,alarm}.ts,
  binding.ts
- packages/server/test/advertising/sim/
- packages/ads-wire-meta/src/errors.ts lines 20 to 70
- autobuild/reports/TADHS13.review.md or autobuild/archive/TADH/reports/TADHS13.review.md

## Owns

- packages/server/src/advertising/core/{send,outcome,apply}.ts
- packages/server/test/advertising/{send,outcome,apply,door-imports}.test.ts

## Do not change

- `transport/**`; its import test.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `core/send.ts` as Q41.1107: `runStep`, `readWire`, `callWire` with its closed list. `readWire` and `callWire` take a **`ReadEnv`**
  `{ db, actor, account, binding, now() }`, smaller than `ApplyEnv`, and a last optional argument `{ pageId? }` that sends through
  `sendWireAsPage` (the Page is one of `owned`). They answer `{ kind: 'ok', value }`, `{ kind: 'error', error: WireError }`, `{
  kind: 'not_sent', reason, retryAfterMs }` with every reason of the door, or `{ kind: 'lost', code }`; they throw only for our own
  mistake. `core/apply.ts`: `applyChange(env, change)` of Q41.1103; it stores each finished step before it builds the next, asks
  `stillMine` (TADSS15a) with the claim's `attempt` before each, and starts none with less than 17 s left.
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
- `account.load` reads `accounts/rows.ts` with the tenant's `db`; `owned` is TADSS10a's with `sameId` and the ids of earlier steps;
  `objects` always at Microsoft.
- `door-imports.test.ts` reads every source file: who imports `sendWire`, `sendWireAsPage`, `sendDiscovery` (only
  `accounts/discover.ts`), `applyChange` (only `changes/apply-job.ts` and `pause-job.ts`), and that every `effect: 'change'`
  operation throws in `readWire` and, but for three, in `callWire`.

## Done when

- `outcome.test.ts`: every line of the table; the two Meta codes leave `ads_holds` empty and a pause of the same account goes out at
  once
- `apply.test.ts` on all five simulated platforms: every action kind, a crash between any two steps goes on without a repeat, time
  running out
- `send.test.ts`, `door-imports.test.ts`; the attack cases of group `door` and the leak of a platform message are run
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/send.test.ts
  packages/server/test/advertising/outcome.test.ts packages/server/test/advertising/apply.test.ts
  packages/server/test/advertising/door-imports.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS10b` exit 0; last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS10b` (the full `pnpm verify`;
  contract section 1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- The claim and the journal (TADSS15c, TADSS16).

## Review

By an agent that did not see the work, on Opus at high effort. Isolation of ids, and every way round the door, dynamic imports and
re-exports included. A reviewer does not run the full `pnpm verify` (contract section 1).

**Fable owed.** The reviewer (not the builder) adds this one line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS10b | second look at `applyChange`, the reading of outcomes and the import rules (isolation, money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS10b'` |
```
