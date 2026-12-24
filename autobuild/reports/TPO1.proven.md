# TPO1: the suspicions about existing code, proven or refuted

Run on 826ba69e2 in a worktree of its own, on a database of its own (`erp_prove`); no real network was used. 06aa95fb6, the plan commit after it, changes nothing under packages, apps or tools.
A test asserts the RIGHT behaviour: **red = the defect is there**. Tests: `the patch autobuild/reports/TPO1.proven-tests.patch, folder packages/*/test/prove/`.
S = section 10 of the reading of sign-in and sending; H = section 8 of the reading of the platform half.

| Point | Verdict | Severity | Does TPO1 touch it? |
| --- | --- | --- | --- |
| S-P1 remove revokes for the other Google connection | **proven** (vendor side assumed, see below) | medium | yes: Q58.108, S08b, for posting connectors only |
| S-P2 the same across two companies | **proven** (vendor side assumed) | medium | yes, as an open point; its rule looks at one company |
| S-P3 token without an end, new sign-in just after the 401 | **proven**, harmless today | none today; medium once a 401 turns a channel | yes: S09 |
| S-P4 disabled during a refresh | fact true, **refuted as a defect** | none | S08 |
| S-P5 finish needs another grant than `customize` | fact true, **refuted as a defect** | none today | yes: `found`, `add` (S06) |
| S-P6 twenty sign-ins block the company | **proven** | low | yes: S06 |
| S-P7 broken-off sign-ins leave rows without bound | **proven** | low | yes: S06 (at most 5 a network) |
| H-P1 over 200 admins: the refusal is not marked | **proven** | medium, only companies with over 200 admins | yes: S09 caps this notice |
| H-P2 a claimed schedule is lost when the process dies | **proven** | low to medium | avoided for its own job only (12 hours, S09) |
| H-P3 a refresh run is cut off | **proven** (cut off); token loss needs the process to stop, **not run** | low to medium | no fix named in the S-briefs I searched |
| H-P4 `experiment_off` without a kind | fact true, **refuted as a defect** (no caller) | none | only as a pattern not to copy |
| H-P5 sweep writes an audit row after the tail | **refuted** for ordinary visits; **proven only in a forced race** | very low | S12 checks `deletionRunning` for its own sweep |
| H-P6 a warm process writes for a deleted company | **proven** | low to medium | its own writes have the same hole |
| H-P7 an unknown platform name stops the alarm rule | **refuted today**, **proven once 5801 opens the names** | medium after 5801 | yes: S02 point 4 |

## Sign-in and sending

**S-P1** `server/test/prove/revoke-reach.test.ts`. `google_ads` and `google_calendar` of one person; one is removed.
- Calendar removed: `["api p1","revoke p1","api dead","token dead"] not_sent sign_in_again`. Ads removed: `["api p1b","revoke p1b","api dead"] {"ok":false,"status":401}`. Both red.
- Who loses what: whoever removes one Google connection silently ends the other; advertising or the calendar stops until somebody signs in again.
- Assumed, not tested: the stand-in's `/revoke` ends every token of the person, as Google's page is quoted in docs/research/advertising-sign-in.md (line 33, point 8). The two connectors have separate client ids, so it also needs both in one Google project. Our side, that it always revokes and looks at no other connection, is proven.
- S08b keeps the revoke away only when one of the two is a posting connector: **`google_ads` beside `google_calendar`, or two `google_ads`, stay broken.**

**S-P2** same file. Tenants A and B, `google_ads`, same person; A removes: B gets `not_sent sign_in_again` (red). Control with another person: still answered 200 (green).
- Who loses what: an agency's person signed in for two customers; one customer's removal stops the other's advertising. No data is shown across companies. Same vendor assumption, but one client id, so one project for certain.

**S-P3** `server/test/prove/token-races.test.ts`. `{readsAfter401: 2, answer: 401, storedIsNew: true, nextCall: 200, refreshFailedAt: null}`.
- Today one call fails and the next works. If posting turns the channel on that 401, a good channel goes down: compare the token's generation under the lock (S09 says so).

**S-P4** `token-races.test.ts`, `oauth-start.test.ts`. The refresher does store into the disabled connection, but nothing is sent: `sendWire` `not_sent/no_account`, `callConnector` `connection_disabled`, 0 API requests in both.

**S-P5** `oauth-start.test.ts`. A member with `config.edit.workflows` alone finishes (`oauth=ok`), as the contract says; the grant taken between start and finish gives `oauth_no_grant`. `found` and `add` do not exist yet and were not tested.

**S-P6** `oauth-start.test.ts`. After 20 starts by one member a colleague gets 422 `oauth_state_limit`, and the colleague's connection row stays behind; another company gets 200.
- Who can do what: a member with `config.edit.workflows` blocks new sign-ins of their own company for up to 10 minutes.

**S-P7** `oauth-start.test.ts`. 30 of 30 unfinished rows stay, and no field of the list says "unfinished". Today a person makes each row on purpose and can remove it.

## Platform

**H-P1** `server/test/prove/refresh-admins.test.ts`. The vendor refuses the renewal; three refresh calls each.
- 200 admins: `failedAt set: true told: 200 asked the vendor: 1` (green). 201: `threw ValidationError userIds too_many` three times, `failedAt set: false told: 0 asked the vendor: 3` (red).
- Who loses what: a company with more than 200 people holding `manageMembers` is never told that a sign-in died, and each refresh asks the vendor again.
- By reading only, not run: `inbox/signals.ts:339`, `inbox/routes.ts:265` and `inbox/email/poll.ts:670` also take all admins uncut; `experiments/staff-read.ts:53` cuts at the limit.

**H-P2** `jobs/test/prove/schedule-kill.test.ts` (with its child process). Killed with SIGKILL at its first send, after the claim: `{"claimed":true,"hours_to_next":"24"}`, next process `{"claimed":0,"sent":0}`, jobs of the tenant: 0 (red).
- Who loses what: every company not yet sent misses that period, a whole day for the daily jobs (clean-ups, checks of totals). Nothing records it. Needs a process to die in that short moment.

**H-P3** `server/test/prove/refresh-slices.test.ts`, real time, 3 due connections, the vendor rotates at once and answers late.
- 9 s, limit 20 s (the example of the list): two calls, ends itself after 18.1 s, nothing lost (green).
- 7.4 s, limit 20 s: third call starts at about 14.8 s, run cut off, `failed` after 20.0 s; the third rotated token is not stored at that moment, but is 4 s later because the process lives on (red).
- 7.4 s, limit 12 s (the most the drain of the cron route gives a job; passed to `runJob` directly, not through the route): cut off in the **second** call, same picture (red).
- Who loses what: a slow vendor makes the run count as failed. **Not run:** that the token is lost when the process is stopped or frozen between the cut and the answer. It follows from the token existing only in memory then; that connection would need a new sign-in.

**H-P4** `server/test/prove/switch-null.test.ts`. `{"named":true,"none":false}`: without a kind the switch is not seen. No code in packages/*/src or apps/*/src calls the function besides its adapter, the type asks for a string, and the existing isolation test expects this.

**H-P5** `server-admin/test/prove/late-writes.test.ts`, a real deletion with a running test and 5,001 old units.
- Visits of the sweep from each of the phases retain, objects, purge, platform on, at every stop: 0 audit rows lost in all four (green). It does write into the company being deleted, but before the tail is kept; afterwards it finds nothing to do.
- Forced: a slice that read its units before the purge and is held until after the tail writes `experiments.purge_units {"deleted":0}`, which is not in the kept files (red). The row itself is gone at the end.
- Who loses what: one audit line saying that nothing was deleted, and only if a slice hangs through the whole purge.

**H-P6** same file. Warm `getTenantDb`, tenant deleted, then `commitChange`: `written`; left: 1 `tenant.audit_log`, 1 `tenant.outbox`, while `platform.tenants` has 0 rows. Same for the roles client and admin (red). With the clock 61 s on: `TenantNotFoundError`.
- Who loses what: up to a minute after a deletion, a process that knew the company can leave rows with its content behind, after the certificate says all is gone. I found no clean-up of such rows in the lifecycle code (by search). So 2.7 of the list needs it too.
- The `hosting.tenants` row that stays after every deletion is a recorded decision (id and state only), no finding.

**H-P7** `server-admin/test/prove/alarm-unknown.test.ts`.
- Today the table's check refuses the name (`23514`), so the rule cannot meet it (green).
- With the check taken off, as 5801 will, one row `google_business` beside one `meta`: `opened: 0`, `alert.rule_failed ... param platform ... does not fit its kind`; without that row `opened: 1` (red).
- Who loses what: staff get no alarm of a wrong account for any platform. The names of the rule must open in the same step as 5801 (S02).

## Not settled

- What Google really does on a revoke (S-P1, S-P2): only a live check can show it.
- The loss of the token when the process stops at the limit (H-P3).
- `found`, `add` and the turning of channels (S-P3, S-P5): not built yet.

## How to run them again

In a separate worktree: apply `proven/own-database.patch` (it renames the test databases to `erp_prove...`), copy `proven/packages` and `proven/vitest.prove.config.ts` in, run `mkdb.mjs` (it names the old worktree's path) and `pnpm db:migrate --target test`, then `npx vitest run -c vitest.prove.config.ts <one file>`.
`alarm-unknown.test.ts` takes a check off a platform table and puts it back: never on a shared database.
