# Plan review of track TWS9

Three critics read the plan of 23 December 2026 (architecture, step design, cost). Each finding was checked against the code
before it was applied. All 39 were taken up; four in another form than proposed (A4, A12, C1, C13), as their lines say.

## Architecture

| # | Weight | Result |
| --- | --- | --- |
| A1 | MUST | Applied. S07 reads Stripe and merges before it reserves; S07's race test and S08's `refundedBeyond` count only hand refunds the stand-in had at that read. The one between read and send is tested with Stripe's limit on |
| A2 | MUST | Applied. A repeated command sends only while its row is `requested`, and looks first; `refundRef` matches only an untaken `requested` row of the same payment and amount, else a `provider` row and alarm `refund_double`; tests with `forgetKeys()` |
| A3 | MUST | Applied. `look_at` on the payment (S02b); `payments.daily` revives every overdue look, with or without a session; a line for every failure; time budget; tests with a hanging provider and a deleted job |
| A4 | MUST | Applied, changed. 403 `account_invalid` gives `revoked`. It closes the account only together with the signed `account.application.deauthorized`; alone it gives `limited` and an alarm, because a key of another platform would answer the same for every tenant at once. 401 changes nothing. Stand-in control `revokeAccess` |
| A5 | MUST | Applied. Always `account_onboarding`; the stand-in refuses `account_update`; listed as not confirmed |
| A6 | SHOULD | Applied. The key holds a hash of e-mail, name and country, and the UTC hour, without which the retry after `payments_liability` would still replay the old answer |
| A7 | SHOULD | Applied. `connect` refreshes first |
| A8 | SHOULD | Applied. Times are the platform database's (`asked_at`); `closed` always wins for the current account; false on a disconnect is an error |
| A9 | SHOULD | Applied. `for no key update` everywhere. Also found while checking: the unique indexes on `session_id` and `intent_id` must be partial, or updating them takes the stronger lock all the same |
| A10 | SHOULD | Applied. The stand-in replays a stored 500; code `replayed_failure`; S04 treats it like a refusal |
| A11 | SHOULD | Applied. S08 fixes the order at the end of a run |
| A12 | SHOULD | Applied by the coordinator's decision, not as proposed first: `payments.refund` names feature `core` and works while `payments.tenant` is off (DECISIONS line in S07). `account.*` stay on `payments.tenant`. A read-only or shut workspace is still refused; dashboard route in the RUNBOOK |

## Step design

| # | Weight | Result |
| --- | --- | --- |
| D1 | MUST | Applied. S10: plain `pnpm verify`, 2,400 s |
| D2 | MUST | Applied. All suites add up to exactly 16,200 s; S08b makes room by lowering measured suites; candidates and figures are in its brief |
| D3 | MUST | Applied. S09's gate runs K1, K2 and KWS20 through `accept:run --strict`; time budget for the attack file and the matrix |
| D4 | MUST | Applied. `paymentProvider({ budgetMs })`; last-attempt tests in S06 and S07; `payments.daily` revives refunds too |
| D5 | MUST | Applied. `types.ts` and `world.ts` in S07's Read and Owns; the gate looks for the swap |
| D6 | SHOULD | Applied. A person pays the two test pages; second run with `LIVE_STRIPE_CONNECT_SESSIONS` |
| D7 | SHOULD | Applied. `applySnapshot` has a result type and `after(tx, payment)` |
| D8 | SHOULD | Applied. S08 (harness, reading) and S08b (full run, planted mistakes, suite, repairs with product paths in Owns) |
| D9 | SHOULD | Applied. Lock file and BUILD_REPORT lines in S09's Owns |
| D10 | SHOULD | Applied. S01b corrects the sentence of 12.TWS9-1; its gate and S10b's look for the old one |
| D11 | SHOULD | Applied. The gate refuses a verify older than a changed file until the review report exists; tried with a stale file |
| D12 | SHOULD | Applied. Passed titles and matrix cases are counted from vitest's report; tried with 11 and 95 |
| D13 | SHOULD | Applied. `account.get` answers support sessions, as `billing.status` and `connections.list` do; the other three refuse |
| D14 | SHOULD | Applied. `stack.mjs` empties both variables; S07 owns the test files it changes |

## Cost

| # | Weight | Result |
| --- | --- | --- |
| C1 | MUST | Applied in the coordinator's form: plain `pnpm verify` with 2,400 s, run by the gate; the builder does not run it |
| C2 | MUST | Applied. Each suite once through `accept:run`; the gate reads the records, newer than the last code commit; code is protected. S10 has no review of its own (a second gate pass would repeat verify); S10b's opus reviewer compares its report with the records |
| C3 | MUST | Applied. S06 on opus, high |
| C4 | MUST | Applied. S09's Fable reviewer is told which steps it stands for; grants, fresh sign-in and support sessions added; pointer in the `why` of S01b, S02, S02b, S03, S04 |
| C5 | SHOULD | Applied by the second option: opus stays, the `why` names the row of section 13 |
| C6 | SHOULD | Applied. S09 runs the three once after the last repair, its reviewer only after changing code |
| C7 | SHOULD | Applied. No full verify in S10b |
| C8 | SHOULD | Applied. Planted mistakes on small `--dry` runs that record nothing |
| C9 | SHOULD | Applied. S01 greps the stand-in instead of reading it whole |
| C10 | SHOULD | Applied. Files named in S03 to S08b; S09 keeps the folder |
| C11 | SHOULD | Applied. A `grep -A` command and the S10 report |
| C12 | SHOULD | Applied. S10 and S10b carry a short block of rules |
| C13 | SHOULD | Not cut: one plain page per kind, without test cases of their own, so that a developer who follows an address lands somewhere |

## Still open

- Not provable here: Stripe's code after access was revoked, onboarding for a restricted account, the event names for accounts made
  with Accounts v2, the minimum amounts. All are lines of 12.TWS9-1.
- `kpi:k1` last took 218.8 of its 240 s. If the track's honest cases do not fit, S09 may let that suite's own limit follow the measured
  time, with room from other suites and the caps unchanged (precedent: DECISIONS, "T13C third closing merge").
- Only migration 4534 is free for a repair. If S08b and S09 both need one, S09 reports BLOCKED and the rescue decides.

After the review, track session: TWS9S09 may not raise the time limit of `kpi:k1` or `kpi:k2` (COORDINATION section 10, point 3). TWS9S10 has no review of its own; the reviewer of TWS9S10b, who saw neither, checks its report and recorded results.

## Replan of 23 December 2026

The design of part 45 was repaired after two independent reviews, when S01 to S08 were built and reviewed. What no longer fits is rebuilt in five new steps, TWS9S11 to TWS9S15, before TWS9S08b; what fits stays, with its tests. "Built" is the code at `f06ed25c3`.

### Requirement by requirement

| Subject | Built | The new spec | Result | Step |
| --- | --- | --- | --- | --- |
| Q45.901 table | `payment_accounts` keyed by tenant, and `payment_account_owners` with every account ever had | One table keyed by account, one open row a tenant, closed rows stay | **change**: one table, the second goes; functions, locks and clocks keep | S11 |
| Q45.901 rights | `erp_admin` may update both tables; deleting a tenant frees its account ids | An account never moves | **change**: `erp_admin` reads and deletes only. Freed ids stay freed, with the reason and a test | S11 |
| Q45.902 connecting | Creates the account, stores its id, then asks for the page; no id in the return address; key from tenant, number, hour and input | The same; key from tenant and number | **keep**: the longer key does more (a corrected input, a stored failure) | – |
| Q45.902 `ready` | Cards active and Stripe carries the losses | May take payments **and pay out** | **change**: `payouts` | S11 |
| Q45.903 payments | `opens_until`, `expires_at`, `dispute_count`, `dispute_state`, a table of tokens | `pay_token_hash`, `pay_until`, `received_minor`, `dispute`, `waiting`, `differs` | **change**, in the files of 4531 to 4533. Kept beside the spec's columns: `session_url`, `expired_at`, `look_at`, `looked_at`, `alarm_code`, `updated_at`; new beside them: `received_currency`, `waiting_at` | S12, S13 |
| Q45.903 `email` | Emptied when the payment leaves `started` | Emptied with its order | **keep** (it is earlier) and **add** `forgetPayer` for `eraseSitePerson` | S12 |
| Q45.904 token | 32 random bytes, a new one at every repeat, at most ten | HMAC over tenant and payment, key of `SITES_SIGNING_KEY`, the same address again | **change** | S12 |
| Q45.904 refusals | Throws `payments_off`, `payments_not_ready` | Answers `account_not_ready`, `tenant_restricted`, `pay_key_missing`; a repeat is answered first | **change**. Feature off is `account_not_ready` | S12 |
| Q45.904 page | One page at Stripe from the stored row, payment id as key, stored under the lock, browser sent after | The same; 1 hour; otherwise a sentence and the way back | **keep** the opening, **change** 22 hours to 1 and the redirects to a small page | S12 |
| Q45.904 strangers, addresses | A limiter in the process; any https address | `countDoor`; active addresses of the tenant's own sites | **add**, through two seams | S12 |
| Q45.905 way of an event | Signature, account, tenant, payment; the event only says where to look; id, state and handler in one change | The same; asks Stripe only when an event comes too early | **keep**: always asking does more | – |
| Q45.905 table | `disputed` is a state; an unpaid session stays `started`; another sum is an alarm; other types are ignored | `waiting`, `differs`, `dispute` beside the state, six handlers, admins told, other types noted | **change** and **add**. Noted are events about a payment of ours that our tables name; the rest leaves nothing | S13 |
| Q45.905 refunds in the table | Rows for refunds by hand, the sum of our rows, a handler per refund, `refund.failed` an alarm | Stripe's total, the handler gets the difference, negative too, admins told; `charge.refunded` | **change** | S13, S14 |
| Q45.905 access taken away | Account `closed`; looks refused daily, alarm after 14 days | Open payments `expired` after a day; a refund is `account_closed` | **add** | S13, S14 |
| Q45.906 looking again | After 31 minutes, daily for three days, revives lost jobs | 30 minutes, yesterday's | **keep**; also for `waiting` | S13 |
| Q45.907 refunds | Look at Stripe, reserve under the lock with a job, send at once, look before every later sending; `requested`, `pending`, `succeeded`, `failed`; no try after 7 days | `asked`, `done`, `failed`; a job sends; look first after 20 hours; `done` and the total in one change; until Stripe answers | **keep** the way (it does more); **change** states, limit, total by a new look after sending, tries without end | S14 |
| Q45.908 never | No key, token or event in logs, audit, answers; two shared refusals without `no-store` | Also the route by its pattern and both headers on every answer; token looked for in log and error report | **keep**, **add** headers and test | S12 |
| Q45.909 switched off | `payments.refund` ignores the feature, not the stage | Refunds and `acceptPayment` ask neither | **change**: `lockExempt` | S14 |
| Q45.910 tax | `inclusive` only with Stripe Tax on | Always; three countries | **change** | S11 |
| Q45.911 nobody opens | Ends after 23 hours, under the lock | After `pay_until` (1 hour) | **change** of the time | S12 |
| Q45.912 accepting | – | `acceptPayment` | **add** | S14 |
| Contract for callers | Three handlers, lines without `kind`, no `acceptPayment` | Six handlers, `kind`, a result with codes | **change** | S12 to S14 |
| Audit rows and events | Sums and currency in rows and events caused by Stripe; a reference of any text | Ids and codes only | **change**: no sums, the reference has the form of an id. What a member asks for (a refund) keeps its amount | S12, S13 |
| KWS20 | Repeated, late, lost, swapped, foreign, kills, refunds and disputes by hand | Also methods that pay later, differing sums, failed refunds | **add**; each of S12 to S14 keeps the harness running | S15 |

### Decisions

- **Migrations: 4530 to 4533 are rewritten in place.** They exist on this branch only. The migrator compares checksums (`packages/db/src/migrate.ts`, `MigrationChangedError`), the migration check runs `squawk` on every file and compares nothing with the past, and no list freezes the files. Changing them through 4534 would mean dropping two tables, several columns and a primary key, which that check refuses, and every new database would build the old shape first. A hosted database or a database of GitHub's runs never saw them; from the merge into `main` on they are never edited again. 4534 stays free.
  Local databases: `node autobuild/steps/tws9-db.mjs` (tried on 23 December: about a second). It drops the track's tables and functions and their four lines in `meta.schema_migrations` wherever a checksum differs, and migrates `dev`, `test` and `split`. It is in every gate and at the start of the full verify, so a retry of a step on older files works too. This also ends "only 4534 is free for a repair" above: S08b and S09 repair in place.
- **Seams** (`packages/server/src/tenant-payments/seams.ts`, S12): `countStranger` (TWS18 puts `countDoor` there) refuses, and `isActiveSiteAddress` (TWS1) says no, until they are filled. Nothing else waits for other tracks. Not provable here: the count over all processes and that a real address of a site passes (both Q45.904). Until both are filled a hosted deployment starts no payment, so `payments.tenant` stays off.
  Seen on `origin/claude/final-build-tws18` at `2316240c4`: `countDoor` does not exist there, nor platform 4578; the door still counts with `countRequest`, by the older spec of TWS18. The chain session answered: TWS18 plans again and builds both in new steps. The seam stays as designed.
- **Q45.911 "under the lock the pay route takes before it opens a session"**: no transaction stays open while Stripe is asked. The route decides under the lock when Stripe has answered, sends nobody anywhere before that, and the job waits 5 minutes longer than an opening can take. Same effect.
- **A differing sum that was partly given back stays `differs`**; the table of events says `partly_refunded`. Nobody has decided about the goods yet. Accepted by the coordinator, as is `received_currency`.
- **A differing currency**: `received_minor` alone does not say which. `received_currency` is stored and handed to the caller.
- **Admins are told** from a job: by a notice when the tenant has `notifications.inbox`, else by a platform mail to each of `tenantAdmins` (finding 4 below).

### Notes of earlier reviewers

| Note | Settled in |
| --- | --- |
| S02: deleting a tenant frees its account ids; `erp_admin` can update the owners table | S11 |
| S02b: `session_url` can still change | S12 (set once) |
| S04: the limiter's 429 and the host stage's 404 without `no-store` | S12 |
| S06: a spy in hook.test.ts that proves nothing | S13 |
| S07: two senders of one command, one refused; `refund_stuck` overwritten; the comment in jobs.ts | S14 |
| S08: 355 and 424 s for 1,000 histories, more than the 200 s of S08b's brief | S15 shortens it; S08b's limit follows the measured time, with room from the candidates it names |

### Models and gates

S11 to S14 are tenant isolation or money: built on Opus, reviewed on Fable (`autobuild/COORDINATION.md` section 13). S15 changes no product code: reviewed on Opus. S09 stays the Fable review of the whole and covers S01b, S03, S06 and what S11 to S14 kept of S02, S02b and S04. A Fable review starts only while the account's Fable usage is under 70 %; above it the rule of section 13 holds (Opus now, a line in `autobuild/FABLE_OWED.md`, Fable after the reset).
The gates are the ones of before; typecheck, lint, check and a dry run of KWS20 (a database of its own) run at the same time (`tws9-par.sh`), and the check of the full verify's record is a file (`tws9-verified.mjs`). No test was taken out.

### Independent review of the replan (23 December 2026)

One critic, reading only: 4 MUST, 7 SHOULD. Each finding was checked against the code first; all eleven hold and are applied, three of them with a difference.

| # | Weight | Checked | Result |
| --- | --- | --- | --- |
| 1 | MUST | `markLooked` (look.ts) and `storeFacts` with a mismatch (apply.ts) both write `looked_at`; `resumeRefund` decides on `mergeFacts` | Applied, S13 and S14. `merged_look_at`, written only when facts were merged, orders the looks; `looked_at` is only "last tried". Whether a refund is at Stripe already is read from the snapshot. S14 has the walk of a refund, 15 places to stop, most of them again with forgotten keys, a failed look or mismatch between, and a newer look first, each a test with the stand-in's limit off. Kept: a refund that names our row with **another amount** is one by hand, as today; an amount cannot be edited at Stripe, a reference can |
| 2 | MUST | `work()` takes three days, and rows `requested` or `pending` | Applied, S14 and S15. Kept on the payment, not on the refund's row, because refunds by hand have no row: `refund_pending`, `refunded_at` (30 days), and rows changed within three days |
| 3 | MUST | S12 has no state `waiting`, S13 did not own the page | Applied, S13 |
| 4 | MUST | Both features are "off unless granted" | Applied, S13: `sendEmail({ platform: true, tenantId, idempotencyKey })` to `tenantAdmins`, as domain-events.ts, staff-access.ts and jobs/billing-notice.ts do. Without a mail provider the operators get an alarm and nothing is called sent |
| 5 | SHOULD | refunds.ts calls `readPayment` and `applySnapshot` and compares the state `disputed` | Applied, S12 (index.ts) and S13 (refunds.ts and the files of 3) |
| 6 | SHOULD | The brief of `acceptPayment` read our row alone | Applied, S14: one look before the lock, refused while a dispute is open or lost, with a DECISIONS line. Without a key or an answer nothing is accepted, which is stricter than the critic's "when a key is configured" |
| 7 | SHOULD | `isRevoked` gives a `refused`, so `settleRefused` runs today | Applied, S14: a refused sending is `failed`; a refused look keeps the row `asked`, tells the admins once and ends the tries when the account is `closed`, since it never opens again |
| 8 | SHOULD | S10b put the filling into the closing merge | Applied, S10b: a step of its own with a Fable review; `payments.tenant` stays off until both seams are real |
| 9 | SHOULD | The sentence left out what was kept | Applied, S09 |
| 10 | SHOULD | No `protect` in S15; ab.mjs guards it for the builder only | Applied: `protect`, and a gate command that also holds for the reviewer |
| 11 | SHOULD | `settleRefused` writes `amountMinor` twice | Applied, S14 |

Track session, after TWS9S12: `acceptPayment` refuses money in another currency (board order 50) in TWS9S14 and TWS9S15; the header rule for `/api/pay/` in apps/client/vercel.json in TWS9S13 (note of the reviewer of TWS9S12).

Track session, after TWS9S13: TWS18's reviewed `countDoor` (6c3259f7) is merged without that track's run files, and TWS9S16 fills the seam before the independent review of TWS9S09 instead of after it. Not reviewed by a critic of its own: one seam, in one package, by an interface TWS9S12 fixed.

Track session, after TWS9S08b: the builder and the reviewer of TWS9S08b both confirmed a race in `isBehind` that makes the total given back too high or too low until the next look. TWS9S17 repairs it before the independent review, because 4531 can be changed in place only until the merge. Not reviewed by a critic of its own; its Fable review is TWS9S09.

Track session, after TWS9S09: `main` was 3,648 commits ahead, so it is merged before the acceptance instead of at closing (the merge of CHAIN.md step 6 b, done once); TWS9S18 proves the merged tree, and its Fable review covers the merge itself.
