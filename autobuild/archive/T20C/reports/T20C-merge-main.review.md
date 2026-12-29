# T20C, merge of main: independent review

Reviewed on Fable at high effort, 24 December 2026, by an agent that did not see the work
(`docs/REQUIREMENTS.md` section 12; `autobuild/COORDINATION.md` section 13, item 1). Branch
`t20c-merge-prep`, HEAD `40db50979` (parents `a503f53ed` T20C and `dcf8366bc` main, base `3d3529be0`).
Read first: `git diff dcf8366bc HEAD -- packages tools`, both parents, the spec, tenancy §7, the threat
model. The author's report was read only after the findings below were formed.

**Verdict: approved after repairs.**

No fault of behaviour was found, in the merge or in T20C's steps 1 to 3. The repairs are three small
ones: two document sentences and two code comments the merge made wrong, and one acceptance time limit.
None changes behaviour, so none has a new test. They are in the working tree, not committed:
`docs/THREAT_MODEL.md`, `packages/server/src/portal/app.ts` (comments only), `tools/accept/suites.json`,
`docs/DECISIONS.md` (one line at the end). No frozen file (`packages/*/test/contract/**`,
`docs/contracts/**`) differs from main. Nothing was copied; `THIRD_PARTY.md` has only main's rows.

## A. The merge

### Findings

**A1. Low, accepted with a correction of the documents: the sign-in at the database cap.**
The decision: when the tenant's cap refuses the one transaction of a start or a verify, the start answers
`{ challengeId }` and the verify `CODE_INVALID`, where main answered `429 TENANT_BUSY` to everybody.

- It is safe. The place is taken before anything is read about the address (`commitChange`, then
  `authorize`), so one request is answered alike for every address under either choice. Without the two
  `TenantBusyError` catches the cases "with every database place taken…", `T20C attack 10` and
  `T20C attack 11` fail (tried one at a time, restored).
- It fits the design: part 20, 2.5 rule 2 says the answer is always `200 { challengeId }`.
- The reason given is weaker than written. (a) The refusal is hidden in the answer, not in its time:
  with four places held, a start answered after 2,008 ms (unknown address) and 2,007 ms (known), the
  cap's wait, not the floor. A stranger still sees that the tenant was full. (b) "A burst would meet the
  429 sooner for a portal user" was not reproduced: 50 and 400 starts of one address at once, default cap
  4, met no refusal for a known or an unknown address (50 at once: 248 ms against 97 ms in all; 400 at
  once: 636 against 624 ms). After five codes a known address is refused in `authorize` like nobody, so
  only about eight transactions an hour per address wait for the settings row.
- The price is real and stated honestly by the author: a person with the right code is told
  "The code is wrong or no longer valid. Ask for a new code.", and a person who asks for a code may get
  none, with no sign. No try is counted and the same code works again (`T20C attack 11`). The sign-in
  screen built later (spec Q20.37) cannot tell "busy" from "wrong code" on these two routes.
- Done: `docs/THREAT_MODEL.md`, residual risk of the cap: a sentence says that the time still shows the
  refusal. Nothing else changed. Both scratch measurements were removed after the run.

**A2. Low, repaired: sentences the merge made wrong.**
- `docs/THREAT_MODEL.md`, row "Enumeration of portal users (track T20A)": it said a refused write
  (`TENANT_MOVING`, `TENANT_BUSY`) is the same answer after the same floor. Since the merge the cap's
  refusal is never `TENANT_BUSY` on these routes. The sentence now names both answers.
- `packages/server/src/portal/app.ts`, head comment and the comment in `onError`: they named "a sign-in
  route" among the places that answer `429 TENANT_BUSY`. Now: the gate's settings read and the session
  read of a procedure or of the sign-out; the start and the verify never throw it.

**A3. Low, repaired: `portal:signin` had less than 1.5 times its time.**
- The two limits the merge lowered hold the rule of `autobuild/CHAIN.md` ("Room in the acceptance time
  budget"): `check:selftest` 56 s for 28.7 and 25.5 s (author) and 23.9 s (this review);
  `egress:attacks` 20 s for 9.6 and 10.3 s (author) and 9.8 s. The measurements are in the report and in
  a DECISIONS line. No suite dropped (110 to 111), `minPassed` unchanged (191, 29), core 12,600 of
  12,600 s, all 15,855 of 16,200 s. `portal:rate`: 22.5 s of 40 s.
- But `portal:signin` runs `signin.test.ts`, which now holds T20C's cases (34 titles on main, 44 here):
  21.5 s (author), 21.7 and 22.4 s (this review) of the 30 s main gave it for 18.8 s. The author's report
  names this and left it.
- Done: `portal:signin` 30 to 34 s; `egress:attacks` 20 to 16 s (five readings, the longest 10.3 s; 1.5
  times is 15.5 s). Core and total unchanged; `pnpm test tools/accept/test` 37 of 37. One line at the end
  of `docs/DECISIONS.md`.
- Not changed, to know: `check:selftest` was raised to 70 s on 23 December for a reading of 45.4 s
  (TAB1S10). Its 56 s is 1.5 times today's readings, not that one.

**A4. Low, not repaired: in observe, the gate's charge of a moving tenant writes on its own.**
`portal/state.ts` charges a `503 TENANT_MOVING` of the settings read before the usage stage has opened
the request's counters. In observe, each such request over `rate.tenant` makes `over` send one
`usage_add` of its own that nothing waits for. The member API does the same on the change feed's path.
Only a tenant in a move, in observe, above 6,000 requests a minute. Left as it is.

**A5. Low, not repaired: `limits.status` and a workspace without the portal.**
Main now leaves `api.calls_month` out for a workspace without `api.keys`. The two portal ceilings are
listed whether or not the workspace has the feature `portal`. The spec (Q20.36) says the status lists
both keys, so nothing was changed; a later screen may want the same rule as main's.

**A6. Note: two statements of the author's report are past.** It says the merge is uncommitted and
`frozen.mjs --reviewed` exits 1 until the commit. HEAD is the merge commit now:
`node tools/checks/frozen.mjs --reviewed` answers "frozen ok: 54 frozen files".

### Checked and found right

- **Nothing of either side was lost.** Every line each parent added to the 13 source files both
  touched is in the merge or replaced by the reconciled form (compared by script, each difference read).
  No test title of either parent is missing in 12 test files; main's cases lost only two import lines and
  a comment. Main's `tenant-moving.test.ts` and `service-unavailable.test.ts` got a bucket that stands
  still; no assertion changed, and `rate.test.ts` proves with a counting store that a start of a known
  address is one hit of the tenant.
- **Sign-in (`portal/signin.ts`).** Main's one write transaction for everybody is kept; T20C's repairs
  live inside it: the id before the transaction, the unstorable address refused in `authorize`, the
  issued events counted in `issue` under the settings row's lock. A move still answers
  `503 TENANT_MOVING` to all (main's cases pass, one more address added).
- **No access check of T20B was weakened, moved or skipped.** `portal/rpc.ts`: session, the visitor's
  charge, tenant state, feature, stage, `withPortalAccess`, handler; the member API also charges before
  the state and the feature. `portalUsers.invite`: the roles are judged first, then the ceiling, so a
  refused role counts no `over.portal.users` and a run repeated after a publish counts it once. With the
  ceiling put before the roles the new case fails.
- **Lock order.** Hosting and records locks (every write, first), role assignments (only with roles),
  the tenant's portal users (only `invite`), then the insert. Nothing else takes the ceiling's lock, and
  an invitation locks no existing row, so no cycle with `update`, `disable`, `remove`, the start, the
  verify, `setUserRoles` or the pre-commit check of a portal write.
- **Charging of what main brought.** Every procedure of the portal contract, T20B's included: one hit
  of the tenant and one of the visitor (the new case). `503 TENANT_MOVING` of the gate, of the session
  read and of a sign-in: one hit, with the headers; without `hostingRefusal` in the gate's catch the new
  case fails. `apps/portal/server/index.ts` serves `createPortalApp` and nothing else.
- **The ceiling and a move.** `invite` is the only statement that adds a portal user (searched in
  `packages`, `tools`, `apps`, `templates`, the migrations). A write holds the hosting lock a move takes
  exclusively, and the destination counts its own rows.
- **Observe refuses nothing:** buckets, cap (never waits), ceiling. The 5 and 200 codes an hour are not
  fair-use limits and always hold, as designed.

## B. Second look at T20C's steps 1 to 3

No new finding. Each defence was taken out alone, the tests run, and the file restored:

| Taken out | Went red |
| --- | --- |
| the visitor's id in the bucket key (`portal/rate.ts`) | `rate.test.ts` (3 cases), `T20C attack 1` |
| `portalShutStage` put before `portalRateStage` | both "a shut tenant…" cases |
| the portal's own usage stage | `T20C attack 13`, `14` |
| the charge of a hosting refusal in the gate | the `503 TENANT_MOVING` case |
| the advisory lock of the ceiling | "three invitations at once…", `T20C attack 20` |
| the ceiling after the roles | "invitations with and without portal roles…" |
| the count of issued events | `T20C attack 9`, `22` |
| the unstorable address | `T20C attack 8`, `23` |
| the id made before the address is read (a fresh one for nobody) | `T20C attack 23` |
| the cap's refusal answered like nobody, start; verify | "with every database place taken…", `attack 10`; `attack 11` |

**Step 1, charging.** The tenant is charged once per request in a stage before any body or session is
read; `chargeRate` remembers the tenant per request, so `rpc.ts` adds only the visitor. The visitor's
key is `[tenant, 'portal', 'u:<id>']` with the id from the session row of the host's tenant. The
sign-in routes, the bootstrap, the logo and unknown paths charge the tenant only. The gate's 404s,
`/api/health` and what is answered before the host is known charge nobody. The 429 of the tenant's
bucket comes before the body and without the floor, one body for every address.

**Step 2, the ceiling.** Count and insert under one advisory lock of the tenant, in a read-committed
transaction, held to the commit; `used < limit` lets the invitation through, so the 1,000th is made and
the 1,001st refused; a disabled user counts; `enforce` answers 402 with the tenant's own numbers and
writes nothing; `limits.status` reads the tenant's own rows and needs `manageMembers`.

**Step 3, hardening, and the repair of the challenge id.** One id for every address, made before the
transaction, used as the code row's id. The address is trimmed and lower-cased by the same code that
stores it. The events of issued codes are kept 14 days (the hour is counted), their ids come from
`newId()`, so the lower bound by id is sound, and the count runs under the settings row's lock.

**Still open, as recorded, not repaired here:**

- T20C-F7 (open): a deadlock or a wait past the transaction limit inside the write answers 500, and only
  a known address gets there. The lock orders were read again (settings, user, codes and sessions; the
  member's writes take the user's row first and never the settings row): no way was found for a
  stranger to cause either.
- T20C-F8 (open): ids count up inside a millisecond. Tried here: a steady stream of about three ids a
  millisecond around one start, four times each for a known and an unknown address: no gap seen. The
  cause is `packages/db/src/id.ts`, shared code outside the track.
- T20C-F9 (accepted): the answer waits for the mail, so a slow send tells a known address by time.

## Commands

| Command | Result |
| --- | --- |
| `pnpm test packages/server/test/portal packages/server/test/isolation/portal.test.ts packages/server/test/limits/status.test.ts packages/config/test/fair-use.test.ts tools/accept/test` (after the repairs) | 24 files, 443 tests passed |
| `node tools/verify.mjs --only typecheck` | exit 0 (40 s) |
| `node tools/verify.mjs --only lint` | exit 0 (15 s) |
| `node tools/verify.mjs --only check` | exit 0 (88 s; 40 checks, 214 fixtures) |
| `node tools/checks/frozen.mjs --reviewed` | frozen ok: 54 frozen files |
| `node tools/checks/findings.mjs --schema` | findings ok |
| `pnpm check:selftest`; `pnpm test packages/egress/test/attacks.test.ts` (3 times); `portal:signin` (2 times); `portal:rate` | 23.9 s; 9.8, 8.5, 9.2 s; 21.7, 22.4 s; 22.5 s |

Not run, as told: the full `pnpm verify`, e2e, any KPI measurement. Nothing was committed, pushed or
stashed; the branch was not changed.

## Note of the track session (24 December 2026)

The limit change of A3 (`portal:signin` 30 to 34 s, `egress:attacks` 20 to 16 s) was taken back before the commit: no
limit is raised, and the suite passes inside 30 s (`docs/DECISIONS.md`, "T20C merge, review"). All other repairs stand.

## Second independent reading, before the push (25 December 2026, on Fable at high, read-only, at 8bcbf0c96)

By an agent that had not seen the work: `limits/quota.ts`, `fair-use.ts`, `procedures/limits.ts`,
`tools/kpi/limits-child.ts`, the use of the ceiling in `procedures/portal-users.ts`, and every commit after 542bc8da8.
**Verdict: safe to push, no MUST.** SHOULD, all low: A1 `limits.status` lists the portal ceilings also without the
feature (decision line, code unchanged); A2 KL3's portal part times less than the path runs (T20C-F12); B1 to B6
sentences in BUILD_REPORT, FABLE_OWED, RUNBOOK (what 0 does), DECISIONS, the brief for chain F (a lock order) and the
merge report: corrected. Found right: the ceiling's count, lock and refusal; no second way to create portal users; no
number of another tenant read; T20C's code equal to the reviewed merge; nothing of main lost; main brought no code
that meets T20C's.

## Third independent reading, the merge that is pushed (25 December 2026, on Fable at high, read-only, at d08fa217b)

By another agent that had not seen the work, given the merge and its parents (main 9d38f8b31, the track a503f53ed).
**Verdict: safe to push, no MUST.** SHOULD: 1 the last merges were not recorded (done); 2 a row of FABLE_OWED said the
plan review had a Fable look (corrected); 3 low, a write held up by the tenant's locks answers 500 in the portal
sign-in, as on main (T20C-F13, not repaired here); 4 one sentence of THREAT_MODEL was wider than the code (corrected).
Found right: main's one transaction with T20C's repairs inside it; no way seen to tell an address apart in a move, at
the cap or at a limit; one charge per request and visitor; the ceiling; both sides of `quota.ts`; no test title of
either side lost; the suite lists and `coord.mjs` main's; no line of either side lost in the documents.
