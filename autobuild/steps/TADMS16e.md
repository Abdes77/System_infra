# TADMS16e · "I have done it": one fresh look

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1231, Q41.1233, Q41.1265. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1231 Q41.1233
  Q41.1265`.

## Outcome

A customer who accepted our request for its Page, or linked its TikTok account, presses "I have done it" and we look again once,
soon, and say when; pressing it a hundred times costs one look, and it costs no other customer anything.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.18 6.22 6.33
  6.34 7.identity-rules 6.39 8`
- with `req`: Q41.1231, Q41.1233, Q41.1265; why it exists: autobuild/steps/TADMS34.md (moved to TADU1), "I have done it"
- `packages/api-contract/src/contract/advertising/managed.ts`, `packages/server/src/procedures/advertising/managed.ts` and their
  tests (TADMS11b); `packages/server/src/advertising/managed/{identity,identity-store,identity-rules,job}.ts` (TADMS16a, 16d)
- `packages/server/src/advertising/transport/pacing.ts`: the head comment (the window, a tenant's share, a stop of an account)
- docs/HOWTO.md: "React to an event", "Set `effect` on a new procedure"

## Owns

- `packages/api-contract/src/contract/advertising/managed.ts`, `packages/server/src/procedures/advertising/managed.ts`
- `packages/server/src/advertising/managed/look-again.ts`, `packages/server/src/advertising/managed/job.ts`
- `packages/server/test/advertising/managed/{look-again,details-procedures}.test.ts`
- `packages/permissions/test/matrix/part-41.test.ts`, `packages/server/test/isolation-inputs/advertising-tadm.ts`,
  `packages/server/test/isolation-jobs/advertising-tadm.ts`, `packages/server/test/billing-stage/matrix.test.ts` (rows)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **`advertising.details.lookAgain`** (change), a third tenant procedure of this track. Q41.1265 says there is no other; no
  procedure of the spec served the button, so this brief wins: one line in `docs/DECISIONS.md`. Input: `{ accountId }`, **our** id
  of the request's account, as `advertising.details.get` gives it with each open need; strict, so a platform's id, a code, a Page
  or anything a caller could shape a request with is refused. What is looked at follows from the request's row alone: our access
  to its Page (Meta, LinkedIn: `page_access`), its one linked TikTok account (`tiktok_link`).
- **Answer, in one call:** `{ state: 'looking' | 'open' | 'done', need: code | null, lookedAt: instant | null, nextLookAt: instant |
  null }`. `looking`: a look is asked for and not finished (`look_asked_at` later than `identity_looked_at`); `open`: "still open,
  looked at <time>"; `done`: nothing of that request waits for the tenant.
- **It queues; it does not ask the platform itself.** Reasons, all in the code of `main`: an answer has consequences that the job
  writes under its locks (`page_check`, the route, the proof, the stop), and a second reader beside it would race it; TikTok's
  list has a page for every hundred linked accounts of all customers, longer than a request may take; `takeSlot` can answer `paced`;
  and an event is queued only inside a write, so asking and counting are one transaction. So the call answers `looking` with the
  time of the last look, and the screen reads `advertising.details.get` again.
- One `commitChange`: the row of the request `for update`; no open need of `page_access` or `tiktok_link` at this request: `done`,
  and nothing is written; `lookAgainAt` says too early: nothing is written and the present state is answered with `nextLookAt`;
  else `noteLookAsked`, one audit row `advertising.details.look_asked` (platform and account id only) and the event
  `advertising.look.asked { platform, accountId }`, which wakes the job `advertising.accounts`. **`next_at` is not touched**: it
  holds the wait after a refused creation (Q41.1223), and a press must not end that. The job looks at every request whose
  `look_asked_at` is later than `identity_looked_at`, and at nothing else of it. No request goes out here, with or without a
  transaction open.
- **The bound:** one look in 5 minutes for a request, in 60 minutes when the need is older than a day; a tenant has at most five
  requests. `look_asked_at` survives another Page and a new round. The look is the job's **read** (`identityState`, or the one
  function for the linked account), its answer through `takeAccess` under the lease of TADMS16a, never `requestIdentity`: a
  stranger is not asked again by it.
- **A bound for the platform as a whole**, because one look at TikTok reads a list of all customers and a `rate` answer stops our
  manager's calls for everybody: looks that were asked for take their pages from a bucket of their own in `ads_pace`
  (`platform_api.ads_pace_take`, bucket `look`, a window of 60 seconds, null tenant): at most a tenth of `ADS_APP_RATE` for a
  minute, and one list at a time for a platform. None left: the request keeps its `look_asked_at`, the answer says `looking` with
  a `nextLookAt` a minute on, oldest first. The daily looks and the proofs do not take from this bucket.
- The job sends through `askManager` as always, with the tenant's own share of the platform's window. `paced`, a stop of the
  platform or of our manager, a sealed platform: nothing was looked at, `identity_looked_at` stays, the job tries again at the
  time it was given; no way round the pace, no `priority`. A look that is waiting is not asked a second time.
- The grant `config.edit.workflows` **and** a place in `tenantAdmins(tenantId)`, as `details.set`; feature `advertising.managed`;
  no API key.

## Done when

- `look-again.test.ts`: `one press, one look`: page accepted: `looking`, after the job `done`; not accepted: `open` with the new
  time; the same for a linked TikTok account
- `two calls at the same moment make one look`: 50 rounds, one event, one audit row, one read at the simulator; pressed every
  second for an hour: 12 reads, on the second day 1; with a new Page and a new round between two presses: still one
- `it cannot use up the window`: tenant A presses at five platforms until its share is gone: A's look waits, `lookedAt` does not
  move, B's look and B's pause leave in the same second; a `rate` answer to A's look follows Q41.1210 and is not repeated by A's
  next press
- `forty tenants press at once`: 40 tenants, 5,000 linked accounts in the list, pressed every 5 minutes for an hour: the pages of
  a minute never pass the bucket, balances, a deposit and a creation of others leave as without them, every tenant is looked at in
  the order of asking
- `a press does not start a creation`: a request that waits after `rate` keeps its `next_at`; `nothing open`: `done`, no row, no
  event
- `an unpaid account's look waits` (contract section 6, point 39; through the runner): asked for in `ok`, `restricted` before the
  job: nothing is read; `ok` again: one look
- a stopped platform, no manager, the seal: `looking`, nothing sent, and after its end one look
- attack cases: the id of tenant B's request, a platform's id, a random id and an id of A's earlier round are the same
  `NOT_FOUND`; no answer, audit row or event names a Page, a list or another customer; the job with B's account id under A's name
  does nothing
- the matrix: no grant, grant without admin, admin, API key, other tenant; with the feature off the procedure answers as every one
  of a switched-off feature and an event that is already queued sends nothing
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/look-again.test.ts packages/server/test/advertising/managed/details-procedures.test.ts
  packages/permissions/test/matrix/part-41.test.ts packages/server/test/isolation/jobs.test.ts`, `pnpm kpi:k1 --gate`, `pnpm
  kpi:k2 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS16e` exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS16e` (the full `pnpm verify`, contract
  section 1) ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The button (TADU1). Choosing a Page (TADS's `advertising.accounts.identity`). Papers for `verification`: staff see them, not we.

## Review

By an agent that did not see the work, on Opus at high effort. Make our manager slower for tenant B by pressing as tenant A: by many
calls, many requests, changes of the Page, rounds. A reviewer does not run the full `pnpm verify` (contract section 1).
