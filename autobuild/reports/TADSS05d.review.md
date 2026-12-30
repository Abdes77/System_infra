# Review of TADSS05d: alarms

Independent: the reviewer did not make the step. Reviewed: 9022e9270b.

Review model: Opus. The brief plans this review on Opus at high effort.

Fable owed: none. The plan gives this review to Opus, which is final (contract section 2); the step changes no code that moves or limits money.

Full run with the repair in it, made by the session after this review: `Verify: exit 0 in 5348 s (3845 test files, 174294 tests)`, as line 5 of the step's report has it. The step's files in cf10706cac differ from the reviewed commit by the repair below alone.

## Findings

BLOCKER, HIGH: none.

1. **MEDIUM, repaired: a listener that never answers held its caller for ever.** `adsAlarm` waited for it without a limit, and `readBalance`, `needsOf`, `platformStatesOf` and `holdsLeadTask` now wait for `adsAlarm`, so one hanging listener would have stopped them all. It now waits 5 seconds at most (`LISTENER_LIMIT_MS`), then writes `ads.alarm_not_heard` with `ListenerTimeout`. What the listener throws later is caught. New test in `alarm.test.ts`; without the limit it fails by its time limit. A sentence in `docs/ARCHITECTURE.md` and the count baseline (one test more) follow.
2. **LOW, left: the count has no time limit of its own.** `ads_alarm_note` waits for the tenant's row, as the door's and TADY's calls do. A caller that holds that row in an open transaction would wait for itself, and the database cannot see it. The rule "never inside a transaction" is all that prevents it, so the reviews of TADSS13b and TADSS15c must look for it. No source calls it so today.
3. **LOW, left: the form of an id is all that is checked.** A key or a phone number of letters and digits up to 64 long would pass as `ref`, `accountId` or `changeId`. The brief settles this form; callers must pass ids only.

## The builder's additions to the brief

`all` in the platforms of `fleet/ads-rules.ts` and in the list of `alert-rules.test.ts` is a right repair, not a loosened check. `adsAlarm` may leave the platform out, and the rule reads every platform of `wrong_account`; a value outside its params would make it throw for all tenants. The test still compares the whole list exactly.

## What was checked

- **Counts.** One call of the database for each alarm, no retry, so none is doubled; a failed one is a line. The day is that of the database's clock (UTC) at the count: an alarm raised after midnight for something before it counts on the new day. `ClaimCheckError` carries the ids, and the check itself counts nothing.
- **Tenant.** An alarm without a tenant's uuid is neither counted nor told to the listener; an id of no tenant writes nothing. The nil id stays with `stripe`.
- **Texts.** Unknown members are dropped, wrong ids are named by member only, errors of others by class only. An error of the database is scrubbed.
- **Transactions.** Read all callers in the sources: `cap_units` and `claim_check`, which belong to the claim's transaction, write the line alone.
- **Migration 4177 against 4173.** The six codes of TADY stand under `stripe` unchanged; both new checks allow all that the old ones did, so existing rows hold; the function is not touched. The schema mirror and `ADS_ALARM_CODES` hold the same 37 codes.
- No frozen contract file changed; no file was copied.

## Commands

- Before the repair, the advertising, fleet, alarm and isolation tests of the step, all projects: 129 files, 6387 tests, green.
- After it, `phases.mjs` with the touched tests beside it: typecheck, lint and check exit 0. The tests: 6396 of 6397. The one red, `text-lengths.test.ts` "that a plan may have is one that the wire of Meta sends", passed its 5 seconds beside lint and check; it does not touch alarms. Run again with `alarm.test.ts`, without that load: 55 of 55. The whole set was not run a second time.
- `attacks --step TADSS05d`: ok.
- **`scope`: FAILED, not by this step.** It names `autobuild/handoff/TADS/saved/cap-9.patch`, which is not in 9022e9270b. Left alone as told; the session had to settle it before the gate, and reports that the gate has passed since.
- Not run by the reviewer: `pnpm test packages/db` whole and `pnpm kpi:k1 --gate` (the builder's report has both; the repair touches neither), and the full `pnpm verify`.
