# TAB4S05d · The loop that asks

## Outcome

A loop of the staff worker tidies up, goes on with what was answered, chooses once a day, and asks the model about one thing after the other. It saves what came back and never asks twice, while the fleet tick, which returns and watches versions, goes on undisturbed. Until a kind has `propose`, nothing happens and nothing is read.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,money,choose}.ts; packages/server/src/experiments/propose/ask.ts
- packages/server-admin/src/playbooks/runner.ts and apps/admin/server/worker.ts: the loop, the exemplar
- packages/server-admin/test/playbooks/work.test.ts, lines 495 to 530; packages/server-admin/src/experiments/tick.ts (`experimentsPart`)

## Owns

- packages/server-admin/src/experiments/propose/runner.ts, its exports in packages/server-admin/src/experiments/index.ts and packages/server-admin/src/index.ts; one line in apps/admin/server/worker.ts, before `startPlaybookRunner()`, and its comment
- packages/server-admin/test/experiments/propose/runner.test.ts; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `runProposalTick(options): Promise<ProposalTickResult>` (`options`: `clock?: () => Promise<Date>`, `proposalClock` by default, asked each time `now` is read; `cursorPrefix`, `'fleet'` by default, handed on to `chooseToday` and to the tenants; `tenantIds`, only for tests; times; `signal`) and `startProposalRunner()`: a pass every 30 s, never two at once in a process. Without a registered kind that has `propose`: idle, no query. **The order of a pass never changes:**
  1. **Tidy** (`tidy(home, now)`), which needs no model: `closeLost`; the decline after 30 days, of `home.expired(now, 20)` (TAB4S04a fills it: one named function, today it does nothing).
  2. **Enter** what is `written` and due (`home.toEnter(now, 5)`), each through `afterWritten(home, id, now)`, the one place where a proposal goes on. TAB4S04b fills it; today it does nothing. So a proposal whose process died after the answer, or that could not start yesterday, is picked up here, also without a model and also when nothing new may be asked.
  3. **Ask for the platform**, only when `stepsModelReady('default')` **and** `roomFor('platform', now)` is `ok`. Else no slot is claimed, no `due` row is written, nothing is asked, and the pass goes on with 4: a tenant on the EU route has a key of its own. Then `chooseToday`; `nextDue()`; `mayAsk(facts, now, its id)` again: when it says no now, `dropDue` (it was never asked, so nothing is lost and the subject is chosen again another day). **Then `current` and `facts`, each through `answerOf` of ../walk.ts (5 s), before anything is reserved**: one throws, is silent, or `current` is null: reported by a code, `dropDue`, no dollar and no question. `begin`; ask (time limit 480 s, the lease 600 s); `versionsTried(kind, subject, inUse)`; `finish` with that same `inUse` (TAB4S02b); then `afterWritten`.
  4. When nothing of the platform was asked, for whatever reason: the tenants (TAB4S05b), through one named function that does nothing today.
- **One bad row stops nothing.** Each row and each of the four parts is caught by itself and reported by a code: a `written` row that throws gets `enter_after` a day later (`home.move` without a state) and the next one follows; when a part throws, the next part still runs; a `due` row of a kind nobody registered is dropped and the next one is taken.
- **Tried before**: when the hash of the answer is in `versionsTried`, it is saved as `refused`, code `tried_before`, `sha256` null. So a repeat never reaches the unique index inside `finish`, where it would undo the settling too. Two processes with the same answer at once: `finish` itself saves the later one so (TAB4S02b).
- **Each of the four failures ends the row** as `refused` with its code: `unavailable`, `timed_out`, `stopped`, `failed`. With `spent.requests` 0 a failure's code is `not_asked` instead (`too_long` of TAB4S03a keeps its own code and counts as a question, else the subject would come again every day): nothing went out, so `mayAsk` and `lastAsked` do not count it. `stop()` aborts the question and answers only when the row is saved. `begin` answers `amount_used` or `off`: nothing was asked, the row stays `due` until it is a day old.
- `now` comes from `options.clock`: once at the start of a pass, again before `begin` and before `finish`.
- `earlier`, `limits` and `forecast` of the question are empty until TAB4S03c and TAB4S04b fill them, each through one function named in `For later steps:`.
- `afterWritten` and the tenants' function can be replaced through options that only tests use; the report names them.
- A log line holds codes and counts only.

## Done when

- runner.test.ts, always through `runProposalTick`: another version comes into use while the model answers: version `a` of the proposal is the one that was asked about; `current` null, `facts` that throw and `facts` that are silent: no reservation, no row left; five `written` rows that throw and a sixth that does not: the sixth goes on in the next pass; stopped before the request (`not_asked`, the dollar back) and during it (`stopped`, the dollar stays), a 400 (`failed`, the dollar back); a good answer is `written` with cost, model and tokens; malformed twice `refused`; a repeat of a tried version is `tried_before`, its cost counted, and the next pass goes on; no key for the default route, and in a second case the platform's amount used up: no slot, no row written or changed, the function of the tenants is still called, and a lost row is closed and a `written` one is handed to `afterWritten`; the AI switched off: no question either; a `due` row whose subject got an open test goes away
- `SIGKILL` of a real child between `begin` and `finish`: the row is closed as `lost`, a dollar is counted, no second request; two loops at once: one request
- `TAB4 attack 13: …` an aborted call and an answer of the wrong shape: the month's cost has grown; a first answer with usage and a second one cut off: the whole dollar stays; a 503: it is given back
- `TAB4 attack 18: …` a planted mark in the facts and in a malformed answer, the provider answers 400: no mark in `console`, the reporter, `platform.staff_audit`, `platform.experiment_events`, `platform.alerts`
- `TAB4 attack 19: …` a model that answers after 60 s (fake clock or a held promise): the fleet tick runs its part `experiments` every time meanwhile
- `pnpm test packages/server-admin/test/{fleet,playbooks,experiments}` passes
- docs/DECISIONS.md: "the AI is asked in a loop of its own" (the gate's words) instead of inside the fleet part, and the order of a pass
- the three phases and one full `pnpm verify` exit 0

## Out of scope

- Tenants (TAB4S05b); the forecast, the limits, making and starting a test.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --attacks '13,18,19' packages/server-admin/test/fleet packages/server-admin/test/playbooks packages/server-admin/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'the AI is asked in a loop of its own'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S05d`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05d 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
