STATUS: DONE

# TFX2S02: tenant-host workspace tests (search beforeAll, F-14 logo only, support sign-in audit) made deterministic

All three keys failed on the old code. f14 failed under load with no aid. search and support-audit each passed 100 runs under load and failed only with an aid (a larger inbox). The shared lead held: `crmWorkspace()` spends its time in the five `signInAs` calls, and each call read and parsed every message in the shared fake inbox twice. `signInAs` now opens only the messages written since its send began. The repaired f14 proof then showed a second cause, in the same case (key `f14-other`): the fake provider wrote messages non-atomically, so a reader could open a half-written one. The provider now writes each message to a temporary file and renames it into place.

## Measurements (temporary instrumentation, since removed)

- **No load, search file, about 400 inbox files:**
  - each `readFakeInbox` call: 77–161 ms;
  - one workspace: 1408–1769 ms in all. The five members took 1220–1346 ms of that, `seedTenant` 142–286 ms, `seedTemplate` 33–103 ms and `commitVersion` 10–35 ms.
- **With the aid (4,383 inbox files), no load:**
  - each `readFakeInbox` call: 838–923 ms;
  - members 9240 ms, one workspace 9577 ms;
  - search `beforeAll` failed: `Hook timed out in 10000ms`.
- **A whole instrumented `pnpm test` run** (86 workspaces). The inbox grew from 238 to 824 files and was never pruned during the run. Each line is mean / median / p90 / max, in ms:
  - `readFakeInbox` (610 calls): 146 / 145 / 261 / 449
  - members (5 sign-ins): 1790 / 1817 / 2777 / 3879
  - `seedTenant`: 194 / 198 / 277 / 361
  - `seedTemplate`: 81 / 85 / 124 / 157. Of that, the advisory-lock wait was 22 / 18 / 42 / 155 and the locked part 36 / 34 / 50 / 76.
  - `commitVersion`: 17 / 17 / 26 / 41
  - whole workspace: 2082 / 2097 / 3201 / 4245
- **Conclusion:** the ten whole-inbox reads were about 70% of a workspace's time, and their cost grows with every message any file sends. The seed lock (22 ms mean wait) and `seedTenant` are not the cause, so `tools/seed/templates.mjs` is unchanged.
- **After the repair:** a whole file run of search under load passes in about 8 s (546 s for 66 runs, including vitest start-up). The aid's 4,000 extra messages no longer matter: 20 of 20 runs passed for each key.

## Per test

### search (`packages/server/test/search/search.test.ts`, top-level `beforeAll`, line 119)
- Reproduced search: forced
- Natural attempt search: `node autobuild/steps/tfx2-proof.mjs proof search-old --runs 100 --load -- pnpm test packages/server/test/search/search.test.ts` printed `search-old: 100 runs in a row passed under load (100 runs in all, every one passed; 2 whole background runs of the vitest suite finished, 589 files, the 1 under proof left out) ... (1400 s; last run: Tests 12 passed (12))`.
- Aid search: set-up `node <scratchpad>/aid/flood.mjs .tmp/inbox 4000`, which writes 4,000 messages for other addresses into `.tmp/inbox` in the format `sendEmail` writes (copies of a real sign-in message, each with its own address, id and `sentAt`, named `${Date.now()}-aid-flood-<uuid>.json`) and refreshes their mtime every 60 s so the 5-minute pruning spares them; failing run on the old code `node autobuild/steps/tfx2-proof.mjs proof search-aid-old --runs 20 -- pnpm test packages/server/test/search/search.test.ts`, which printed `search-aid-old: FAILED: ... run 1: exit code 1` with `HookTimeoutError: Hook timed out in 10000ms.` at `search.test.ts:119:1`; removal: the flood process was killed, `node <scratchpad>/aid/flood.mjs .tmp/inbox --remove` printed `removed 4000`, and `ls .tmp/inbox | grep -c aid` gave 0.
- Aid on repaired search: `node autobuild/steps/tfx2-proof.mjs proof search-aid2 --runs 20 -- pnpm test packages/server/test/search/search.test.ts` passed: `search-aid2: 20 runs in a row passed ... (156 s; last run: Tests 12 passed (12))`. It ran with the same 4,000-message aid set up again on the final code (inbox 4,615 files). The aid was removed afterwards (`removed 4000`).
- Cause search: the hook builds two CRM workspaces. Each has five `signInAs`, and each `signInAs` called `readFakeInbox` twice, which reads and parses every file of the shared `.tmp/inbox`. The hook's time therefore grew with the mail every other test file had sent. Near the end of a full run, or with a larger inbox, the two workspaces passed the 10 s hook limit.
- Product bug search: no
- Proof search: search: 20 runs in a row passed under load (66 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 590 files, the 1 under proof left out): pnpm test packages/server/test/search/search.test.ts (546 s; last run: Tests 12 passed (12))

### f14 (`packages/server/test/security/F-14-logo-only.test.ts`, both cases)
- Reproduced f14: natural
- Natural failure: `node autobuild/steps/tfx2-proof.mjs proof f14-old --runs 100 --load -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` printed `f14-old: FAILED: ... under load (57 runs in all, the last failed; 0 whole background runs of the vitest suite finished, 589 files, the 1 under proof left out): run 58: exit code 1`. The vitest output was `× F-14: a file of kind 'attachment' answers 404 on its own host, ... 5010ms` and `TestTimeoutError: Test timed out in 5000ms.` at `F-14-logo-only.test.ts:14:3`.
- Aid f14 (extra evidence; the failure was already natural): set-up and removal as for search (`node <scratchpad>/aid/flood.mjs .tmp/inbox 4000`, then kill and `--remove`, `removed 4000`); failing run on the old code `node autobuild/steps/tfx2-proof.mjs proof f14-aid-old --runs 20 -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` failed at run 1, both cases timed out (`5004ms`, `5001ms`, `Test timed out in 5000ms`).
- Aid on repaired f14: `node autobuild/steps/tfx2-proof.mjs proof f14-aid2 --runs 20 -- pnpm test packages/server/test/security/F-14-logo-only.test.ts` passed (`20 runs in a row passed ... (96 s; last run: Tests 2 passed (2))`).
- Cause f14: each case builds one CRM workspace in its 5 s body. Its ten whole-inbox reads took 1.5–4 s under load, even with the proof's bounded inbox of about 500–800 files. Together with the case's own work, that passed 5 s.
- Product bug f14: no
- Proof f14: f14: 20 runs in a row passed under load (100 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 590 files, the 1 under proof left out): pnpm test packages/server/test/security/F-14-logo-only.test.ts (560 s; last run: Tests 2 passed (2))

### f14-other (same file, case "F-14: a file of kind 'attachment' answers 404 …", a different failure)
- Reproduced f14-other: natural. This was the first `proof f14 --load` on the inbox-reader repair alone (before the provider change). It printed `f14: FAILED: ... under load (44 runs in all, the last failed ...): run 45: exit code 1`, with `SyntaxError: Unexpected end of JSON input` at `readInbox packages/server/src/adapters/email.ts:227` ← `signInAs` ← `crmWorkspace` ← `F-14-logo-only.test.ts:15`.
- Cause f14-other: the fake email provider wrote each message with a plain `writeFile` to its final `.json` name, which creates the file first and writes it afterwards. A reader listing the shared inbox in between, here `signInAs` while another test file was sending, opened an empty or partly written message and `JSON.parse` failed. The race was already there in the old whole-inbox reader too.
- Product bug f14-other: yes. The fake (development and test) email provider in `packages/server/src/adapters/email-provider.ts` let readers see half-written messages. It now writes `.<name>.json.tmp` and renames it into place. Every reader lists `.json` names only, and the name, folder and format of a message are unchanged. New test: "the fake provider puts a message in the inbox whole" in `packages/server/test/adapters/fake-inbox.test.ts`. It fails on the old provider (`× puts a message in the inbox whole ...`) and passes on the new one.
- Proof f14-other: the same file proof as f14 (it covers both cases): f14: 20 runs in a row passed under load (100 runs in all, every one passed; ...).

### support-audit (`packages/server/test/support/support-signin.test.ts`, "a change made in a support session" › "is audited with the user and the staff member", line 259)
- Reproduced support-audit: forced
- Natural attempt support-audit: `node autobuild/steps/tfx2-proof.mjs proof support-audit-old --runs 100 --load -- pnpm test packages/server/test/support/support-signin.test.ts` printed `support-audit-old: 100 runs in a row passed under load (100 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 589 files, the 1 under proof left out) ... (831 s; last run: Tests 10 passed (10))`.
- Aid support-audit: set-up and removal as for search (`node <scratchpad>/aid/flood.mjs .tmp/inbox 4000`, then kill and `node <scratchpad>/aid/flood.mjs .tmp/inbox --remove`, `removed 4000`); failing run on the old code `node autobuild/steps/tfx2-proof.mjs proof support-audit-aid-old --runs 20 -- pnpm test packages/server/test/support/support-signin.test.ts` failed at run 1 with `× is audited with the user and the staff member 5004ms` and `TestTimeoutError: Test timed out in 5000ms.` at `support-signin.test.ts:259:3` (`Tests 1 failed | 9 passed (10)`).
- Aid on repaired support-audit: `node autobuild/steps/tfx2-proof.mjs proof support-audit-aid2 --runs 20 -- pnpm test packages/server/test/support/support-signin.test.ts` passed (`20 runs in a row passed ... (141 s; last run: Tests 10 passed (10))`).
- Cause support-audit: the same as f14. One CRM workspace in the 5 s case body, whose ten whole-inbox reads grew with the shared inbox.
- Product bug support-audit: no
- Proof support-audit: support-audit: 20 runs in a row passed under load (84 runs in all, every one passed; 1 whole background runs of the vitest suite finished, 590 files, the 1 under proof left out): pnpm test packages/server/test/support/support-signin.test.ts (576 s; last run: Tests 10 passed (10))

## Repair
- **`packages/server/src/adapters/email.ts`:** adds the tests-only reader `readFakeInboxSince(to, since)`. It lists the inbox and opens only the files whose name starts with a send time (`Date.now()`) at or after `since`; a name without a send time is still read. `readFakeInbox(to)` is unchanged in behaviour and signature; both share one private `readInbox`.
- **`packages/server/src/testing.ts`:** `signInAs` takes `since = Date.now()` before it asks `authRouter()` for the code. It then takes the newest message for the address from `readFakeInboxSince(email, since)` and signs in with that code through `authRouter()`, as before. Signature and result are unchanged.
- **`packages/server/src/adapters/email-provider.ts` (fake driver only):** writes each message to a temporary file, then renames it into place.
- **`tools/db/global-setup.mjs`:** `pruneFakeInbox` also removes old `.json.tmp` temporaries; its comment is updated. The 5-minute windows are unchanged.
- **New and changed tests:**
  - `packages/server/test/adapters/sign-in-inbox.test.ts` (new). `signInAs` signs in, twice, with 200 earlier unparseable messages and a stale code for the same address in the inbox. On the old `signInAs` it fails with `SyntaxError`.
  - `packages/server/test/adapters/fake-inbox.test.ts`: adds `readFakeInboxSince` (opens only mail written since, plus undated names) and the provider's whole-message write.
  - `tools/db/global-setup.test.ts`: adds the removal of an old temporary.
- **Unchanged:** the three test files, `crmWorkspace`, `seedTenant`, `seedTemplate` and the inbox files, folder and format.

## For TFX2S05 (one sentence per key)
- search: the two workspaces of the hook spent most of their time in `signInAs`, which read and parsed the whole shared fake inbox twice per sign-in; `signInAs` now opens only the inbox files written since its send began (`readFakeInboxSince`).
- f14: each case's workspace hit the same whole-inbox reads; the same `signInAs` repair removes them.
- f14-other: the fake email provider wrote messages in place, so a reader could open a half-written message; it now writes a temporary file and renames it into place.
- support-audit: the case's workspace hit the same whole-inbox reads; the same `signInAs` repair removes them.
- Other test files that build two or more CRM workspaces in one hook, and so shared the cause:
  - `packages/server/test/ai/ai.test.ts` (4)
  - `packages/server/test/csv/csv.test.ts` (2)
  - `packages/server/test/device/mode.test.ts` (2)
  - `packages/server/test/device/open.test.ts` (3)
  - `packages/server/test/device/settings.test.ts` (3)
  - `packages/server/test/domains/deactivation.test.ts` (2)
  - `packages/server/test/domains/domains.test.ts` (3)
  - `packages/server/test/procedures/connections.test.ts` (2)
  - `packages/server/test/procedures/email-senders.test.ts` (3)
  - `packages/server/test/procedures/email.test.ts` (5)

## Done when
- **`pnpm verify` exits 0.** Final tree: `Test Files 578 passed | 13 skipped (591)`, `Tests 22122 passed | 22 skipped (22144)`, `verify: ok`, `exit 0`. An earlier verify failed at `check failed: no-eval`: the formatter had split a dynamic `import('…')` in `fake-inbox.test.ts` over three lines. It is now on one line, and `node tools/checks/run.mjs` printed `check ok: ... no-eval ...`.
- **Each key shown failing on the old code:** search and support-audit forced, f14 and f14-other natural (details above).
- **Forced keys pass with the aid on the repaired code:** `search-aid2` and `support-audit-aid2` each printed `20 runs in a row passed`.
- **The three gate proofs** each printed `20 runs in a row passed under load` (the Proof lines above, on the final code). After them, one more change was made, to `fake-inbox.test.ts` only (the no-eval fix: one import line). It is not one of the three files and not code they run.
- **Guards:**
  - `node autobuild/steps/tfx2-proof.mjs owned TFX2S02`: `owned: every changed file of TFX2S02 is within its paths (9 files)`.
  - `loosen TFX2S02`: `loosen: no added line waits a fixed time, waits longer, sets a limit, retries or skips (TFX2S02)`.
  - `kept TFX2S02`: `kept: every case, title, expect call and fact of ... search.test.ts, ... F-14-logo-only.test.ts, ... support-signin.test.ts is still there, no weak matcher added; 3 other changed test files keep their cases and expect calls`.
  - `report TFX2S02`: run on this report.
- **`pnpm kpi:k1 --gate`:** `K1: 0 leaks (1012 cases, 0 failed; tenant tables covered 32 of 32; tenant procedures covered 79 of 79; tenant jobs covered 8 of 8)`, exit 0.
- **`pnpm kpi:k2 --gate`:** `K2: 100% (6627 of 6627 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890))`, exit 0.
- **`pnpm test:e2e e2e/support.spec.ts e2e/members.spec.ts`:** `4 passed (1.4m)`, exit 0. The browser side still signs in from the inbox files.

## Other required facts
- **Generalises: yes.** The repair is in the shared helper `signInAs` and in the fake provider, so every one of the about fifty files that call `crmWorkspace`, and every other `signInAs` caller, no longer pays for other files' mail. Other tests that call `readFakeInbox(to)` directly still read the whole inbox; they make one or two reads, not ten per workspace.
- **Second vitest run: not needed.** f14 failed naturally under the proof, whose own runs prune the inbox at each start (it stayed at about 500–800 files). The aid fails at run 1 with no second vitest run beside it. In a single full run (`pnpm verify`), nothing prunes the inbox during the run, so it only grows (238 to 824 files in my instrumented run).
- **What `main` did:** `git log --oneline HEAD..origin/main -- <the files named in the brief>` lists `1930114c Track T08C: merge origin/main` and `7522e757 T08CS06: ...`. Their only change to these files is in `packages/server/src/testing.ts`: the test plans leave out the new `workflows.*` feature keys. That has no bearing on this cause. I did not merge `main`.
- **SENSITIVE paths changed: yes**, two:
  - `packages/server/src/adapters/email.ts`: a new tests-only reader, with no change to sending or to `readFakeInbox`.
  - `packages/server/src/adapters/email-provider.ts`: the fake driver's file write only. The Resend driver, idempotency markers and domains are unchanged.
  - Their review is the independent review of `docs/REQUIREMENTS.md` section 12. No sign-in, permission or isolation logic changed; `signInAs` still signs in through `authRouter()` with the emailed code.
- **Rule 14:** no generic code was needed (a test helper and a file write). Nothing was searched for, nothing copied, no dependency added.
- **Other flaky tests seen:** none. Every background round of the load passed (`Test Files 577 passed | 13 skipped (590)`).

Deviations:
- The brief points at `seedTemplate` and `seedTenant` as possible causes. I measured them and they were not the cause, so they are unchanged (see `docs/DECISIONS.md`).
- The provider change is a product bug outside the brief's named files. It is in the fake driver of `packages/server/src/**`, which the brief allows for real product bugs, and it has a test.

Skipped: none.

UI deferred: none (no screen in this step).
