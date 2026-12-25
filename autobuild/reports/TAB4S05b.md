STATUS: DONE

Verify: exit 0 in 4112 s

A tenant with `experiments.core` gets at most one question a week about its own things, on its own route. `tenantHome` (propose/tenant-store.ts) stores it in `tenant.experiment_proposals`, `nextTenant` (propose/tenants.ts) says whose turn it is, and the turn itself is `askTenant` in propose/runner.ts.

Done when (T = packages/server-admin/test/experiments/propose):
- Attacks 1, 2, 14 and 20: `node autobuild/steps/tab4-checks.mjs tests --attacks '1,2,14,20' packages/server-admin/test/experiments packages/server-admin/test/tenant-access/logged.test.ts packages/server/test/isolation/experiments.test.ts` printed `tab4-checks: 609 tests passed, with every story, attack and count asked for`. Attacks 1 and 2 are in T/isolation.test.ts, 14 and 20 in T/tenants.test.ts.
- Attack 1: both tenants stand in `facts` at the same time, in the choice and in the question, and both requests are held together.
- Attack 2: every table of schema `platform` and of the other tenant is searched as whole rows. In the tenant itself only `tenant.experiment_proposals` holds the mark, so no audit row and no event does.
- Attack 14: `modelHooks.languageModel` is unset; environment and `fetch` are stubbed.
- A tenant without the feature, closed, switched off or deleted: each tested before the turn, while `facts` is read and while the model is held (T/tenants.test.ts, "a tenant that may not be asked for"). The EU route granted while `facts` is read, and the AI switched off between `roomFor` and `reserve`, are there too.
- Killed between the two databases, a lost lease, `tried_before` settled once, and the tenant with yesterday's question, no key and an empty month: T/tenant-store.test.ts. `pnpm test:split packages/server-admin/test/experiments/propose/tenant-store.test.ts` printed `Tests  21 passed (21)`.
- docs/DECISIONS.md: `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'no job of a tenant asks the model'` printed `docs/DECISIONS.md has 1 texts`; four lines were added.
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: each `verify: ok`, exit 0. The full run was green the first time.
- The tests see the faults they are for: with each of five parts taken out in turn (the second claim, the reading before `begin`, the one after the answer, the one before `afterWritten`, settling once), between one and six cases went red. The code was restored each time.

Rule 14: nothing generic is implemented here, so no package was searched for. Used from the repository: `claimPage`, `answerOf`, `reportFailure`, `commitChange`, `routeOf`, `askProposal`, `chooseSubjects`, `questionOf`, `askHeld`.

Settled details:
- "Switched off" is read as: testing is off for the tenant or the kind. `routeNow` therefore asks `experiment_off` beside `tenant_runtime` each time the runtime is read again. The brief names only the runtime there, but its "Done when" names a tenant switched off in the middle of its turn.
- The code `off` replaces only a written version. A failure or a refusal keeps its own code, because it has no words, and `not_asked` must not count as a question.
- A question counts as settled from the start of the call that settles it, once per holder in the home of the turn. When that call fails, the whole dollar may stay counted; the month never holds less than was paid.
- A tenant that is gone: `finish` finds no row, settles the money and answers null. So `ProposalHome` needed no new member. The pass then says `asked=tenant lost`.
- The 20 seconds are measured with the clock of the pass and looked at between two tenants, not inside a turn. A tenant with many subjects whose `facts` are silent (5 s each) can hold one pass longer. Cutting its choice short would keep such a tenant from ever being asked.
- `answerOf` guards the first read of the tenant's database (`lastAsked`), as `closeAndLook` does; later reads have the limits of `getTenantDb`.
- The audit row holds kind, state, codes, test id and rev; the event holds proposal id, state and rev. The subject is in neither, because it may be a tenant's word.

For later steps:
- `tenantHome(db, actor?)`: `move` refuses a `tx` (`wrong_home`). An actor who is a person of the tenant is refused (`ForbiddenError`).
- `ProposalPass` has a new member `mayGoOn(kind)`: always true for the platform, read anew for a tenant. `goOn` asks it before each `afterWritten`; a row it stops stays `written`.
- TAB4S04a, TAB4S04b: `declineExpired` and `afterWritten` are now called with the home of a tenant too. `home.read.scope` tells which one it is.
- home.ts: `proposalReads(rows)` holds the seven reads of both homes, `saveAnswer` the second try as `tried_before`, `unlessGone` the code `gone`. money.ts: `booked(spent)`.
- Tests: T/tenant-support.ts (tenants, kinds, what may happen to a tenant, `answering`), T/tenant-faults.ts (`@erp/db` with a runtime row or a database that fails), `killWhileItWaits` in T/child.ts.

Findings: none

Deviations:
- store.ts was changed although it is not under "Owns": its reads, the second try and the money columns moved to home.ts and money.ts, so that the tenant's home is no second copy. No case of store.test.ts was changed.
- home.ts, `ownErrors`: `TenantNotFoundError` and `ForbiddenError` pass as they are (they hold at most an id), so that a tenant that is gone is told from a database that failed.
- `@erp/server/experiments` exports `mustBeAllowed` beside `routeOf`, so that the rule who may write is not copied. The exact list in kinds.test.ts grew by both names; in packages/server/src/experiments/tenant-store.ts only the word `export` and the comment changed.
- walk.ts exports `FEATURE`; in choose.ts `proposes` takes anything with a `scope`.
- packages/server-admin/test/tenant-access/logged.test.ts: one `exempt` entry for the new `getTenantDb` line, as the brief asks. Please look at it in the review.
- store.test.ts and store-child.ts: the helper that kills a waiting process moved to child.ts, and the child also serves a tenant.

Skipped: none. No request went to a real model. The last gate command (`report TAB4S05b …`) was not run, because it reads this file and writing it is the last action.
