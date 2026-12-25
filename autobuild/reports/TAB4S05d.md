STATUS: DONE

Verify: exit 0 in 3717 s

`bash autobuild/steps/tab4-verify.sh start TAB4S05d`, then `wait`: `Test Files 2646 passed | 34 skipped (2680)`, `Tests 114662 passed | 63 skipped (114725)`, `VERIFY-END exit 0 in 3717 s`. No code changed after that run.

It was the second full run. The first ended with exit 1 after 4,015 s with one red test, and that one was caused by this step: `packages/server-admin/test/tenant-access/logged.test.ts`, the exact list of files that import the folder `experiments/`. See "Deviations".

## Done when

`T` is `packages/server-admin/test/experiments/propose`. The gate's own command, `node autobuild/steps/tab4-checks.mjs tests --attacks '13,18,19' packages/server-admin/test/fleet packages/server-admin/test/playbooks packages/server-admin/test/experiments`, printed `646 tests passed, with every story, attack and count asked for`.

- **runner.test.ts, always through `runProposalTick`: holds.** 41 cases, on the real database with a scripted model:
  - another version comes into use while the model answers: version `a` is the one that was asked about;
  - `current` null, `current` that throws, content that is no JSON, `facts` that throw and `facts` that are silent: no reservation, no row left, the next `due` row is asked;
  - five `written` rows that throw get `enter_after` a day later; the sixth goes on in the next pass;
  - stopped before the request: `not_asked`, cost 0; stopped during it: `stopped`, the dollar stays; a 400: `failed`, cost 0; a time limit: `timed_out`, the dollar stays;
  - a good answer is `written` with cost, model and tokens; malformed twice is `refused` with `shape`; a repeat of the version in use and of a tested version is `tried_before`, its cost counted, and the next pass goes on;
  - no key, the month's amount used up, the AI switched off (three cases): no slot, the `due` row unchanged, nothing chosen, the tenants' function called, the lost row closed, the `written` one handed to `afterWritten`, no request;
  - a `due` row whose subject got an open test goes away, and so does one of a kind nobody registered.
- **`SIGKILL` between `begin` and `finish`; two loops at once: holds.** A real child process is killed while its model is asked: the row is closed as `lost`, a dollar is counted, no second request, also not the next day. Two passes at once on one `due` row: one request.
- **`TAB4 attack 13`: holds.** Three cases: an aborted call and an answer of the wrong shape; an answer with usage and then one that broke off; a 503.
- **`TAB4 attack 18`: holds.** The mark is in the prompt, in a malformed answer, in the provider's 400 and in an error of a kind's `facts`. It is not in the console, the reporter, `staff_audit`, `experiment_events`, `alerts`, nor in `experiment_proposals`.
- **`TAB4 attack 19`: holds.** A held promise, the clock moved on by two minutes: five fleet ticks each ran the part `experiments` without an error.
- **`pnpm test packages/server-admin/test/{fleet,playbooks,experiments}`: holds.** The gate's command above.
- **docs/DECISIONS.md: holds.** Four lines; `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'the AI is asked in a loop of its own'`: `docs/DECISIONS.md has 1 texts`.
- **The three phases and one full `pnpm verify`: hold.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; the full run above.
- The gate's `verified` and `report` read this file, so they were not run.

Rule 14: no search outside the repository; the loop and its rules belong to this product. Reused: `startFleetTicks`, `answerOf`, `reportFailure`, `chooseToday`, `factsOf`, `mayAsk`, `askProposal`, `roomFor`, the platform home, and in tests `countStatements`, `storedPlatformTest` and the scripted model of `packages/server/test/experiments/propose/support.ts`.

Settled details:
- One pass asks at most one question. Rows that cannot be asked about are dropped on the way, and the next one is taken in the same pass.
- A `due` row with an `at` later than the start of the pass is left to the next pass. In tests this also keeps a pass that works in the past away from rows of other files.
- `not_asked` counts as "nothing was asked", so the tenants get their turn in the same pass. `too_long` counts as a question, so they do not.
- A pass that is stopping begins nothing more: a version saved during `stop()` stays `written` and the next pass goes on with it; the tenants are not called.
- A failure to save is tried once more. A version that still cannot be saved (a character the database does not store) becomes `refused` with `failed` and its true cost. When the second try fails too, or the lease is over, the result is `lost` and `closeLost` closes the row with the whole dollar.
- Facts that cannot be written as JSON make `askProposal` throw before its first request: `not_asked`, the dollar back.
- A repeat keeps its versions and the reason, with `sha256` null. For this, `answered` in home.ts writes null when the codes hold `tried_before`, and `finish` uses the same function for the later one of two.
- "Without a registered kind that has `propose`" is taken literally: a kind of family `automation` or of scope `tenant` with `propose` starts the tidying too, though the platform part never asks about it.
- `limits`, `earlier` and `forecast` are read before the reservation.
- The runner says nothing at its start when it has no model.

For later steps:
- All in packages/server-admin/src/experiments/propose/runner.ts.
- TAB4S04a: `declineExpired(home, id, now): Promise<void>`, called for each row of `home.expired(now, 20)`; one that throws is reported and the next follows.
- TAB4S04b: `afterWritten(home, id, now): Promise<void>` (exported). It is called for each row of `toEnter`, and right after a fresh answer. A row it leaves `written` without an `enter_after` comes again every pass and takes one of the five places, so give it an `enterAfter` when it has to wait. When it throws, the runner reads the row again and sets `enter_after` a day later.
- TAB4S03c, TAB4S04b: `earlierOf(home, kind, subject): Promise<readonly EarlierTest[]>`, `limitsOf(home, kind): Promise<readonly ShownLimit[]>`, `forecastOf(home, kind, subject): Promise<ShownForecast | null>`. One that throws drops the row before a dollar is reserved.
- TAB4S05b: `askTenants(pass: ProposalPass): Promise<Asked | null>`. `pass` holds `now`, `clock`, `cursorPrefix`, `tenantIds`, `askTimeoutMs`, `signal`, `afterWritten` and `counts`. `askNextDue(home, route, pass)` in the same file takes any home and any route; it does not ask `stepsModelReady(route)` or `roomFor`, so the caller does that first.
- Options that only tests use: `afterWritten` and `askTenants` replace the two functions, beside `tenantIds`, `clock` and `cursorPrefix`. `askTimeoutMs` is at most 540,000.
- choose.ts now exports `proposes(home, kind)`, `knownOf(home, kind, subject)` (version in use and facts, each within 5 s; null when nothing is in use) and `fault(code)`.
- Tests: `child.ts` (`startChild(file, app, input)`, `killChildren()`), `runner-kinds.ts` (`defineRunnerKind`); `MARK`, `refusedBy`, `hangs` and `heard` are exported by `packages/server/test/experiments/propose/support.ts`. That file imports vitest, so a child process cannot use it.

Findings: none

Deviations:
- `packages/server-admin/test/tenant-access/logged.test.ts` (a guard of tenant access): its exact list of importers of `experiments/` grew by `index.ts`, because the brief asks for the export there. I added three checks beside it: `index.ts` names no unit of the fleet part, it exports only the four names of the runner from that folder, and no other file of `src/` names the runner. Please look at this one in the review.
- Outside "Owns": choose.ts. The reading of `current` and `facts` was taken out of `canBeAsked` into `knownOf`, so that the runner has no second copy; its behaviour is the same.
- Outside "Owns", tests only: `startChild` moved from store.test.ts into `child.ts`, and four helpers moved from ask.test.ts into `support.ts`, so that both are used and not copied. No case was changed. New helper files: `child.ts`, `runner-child.ts`, `runner-kinds.ts`.
- `ProposalHome` lacked no member.

Skipped: none.
