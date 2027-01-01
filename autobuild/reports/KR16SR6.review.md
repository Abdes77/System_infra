# Keeper repairs 16, SR-6 and SR-7: the independent review

Reviewed by an agent that did not see the work, in three looks. First look: `git diff
claude/keeper-repairs-16-e...sr6-local` at `41f98a741`. Second look: the repairs up to `1494f2e16` (the
cookie `erp.browser` and `signin_browser_join`, the advisory lock of a sign-in, `GET /api/handoff/signin`).
Third look, at `6562a90cf8`: what was done about the low findings of the second look (part 1), and the new
repair SR-7, `procedureMethodStage` (part 2).

This file names areas, severities and verdicts only. The steps, the evidence and the suggested repairs
went to the chain session and are not written here, because the repository is public and some findings are open.
The builder shortened three entries about open points to area and severity before the push (rows 17 and 25, the
note of the fourth look); verdicts and severities are the reviewer's.

## Part 1: SR-6, signing out ends the whole sign-in of that browser

### Verdict

**Yes, it may land.** Nothing was found that lets one person join or end another person's sign-in, lock
somebody out, or stay signed in after a sign-out in the ordinary course of use. What is left over is
written in the row of `docs/THREAT_MODEL.md`; three low points are open.

### Findings of the first and second look

| # | Area | Severity then | State now |
| --- | --- | --- | --- |
| 1 | What counts as "the same sign-in in that browser" over time | medium to high | repaired |
| 2 | Locking between the sign-out and the making of sessions of the same sign-in | low to medium | repaired; tests fail when either lock is taken out |
| 3 | Row locks on sessions, seen from the other functions that end sessions | low | repaired; there are none |
| 4 | What the tests hold | low to medium | repaired but for findings 18 and 19 |
| 5 | The answer to a hand-off redeemed after the sign-out | low | repaired |
| 6 | The moment of the migration | low | repaired |
| 7 | Hand-offs that record no origin | low | written down |
| 8 | Documents | low | repaired |
| 9 | Locks of the migration | note | unchanged; acceptable at today's size |
| 10 | The contract comment at `ownCache` and `apps/client/test/shell-before-me.test.tsx` | note | accepted |
| 11 | The name a browser keeps of its sign-in: missing, not the person's, or not the first | low to medium | repaired for people who take turns and for several names; the case around the release is written down; one case is left, finding 17 |
| 12 | The name the picker takes along was not bound to the browser | low | narrowed to two minutes and signed; written down |
| 13 | A join that fails after the session exists | low | repaired; a test fails without it |
| 14 | Tests of the second look | low | five of the seven areas are held now; see findings 18 and 19 |
| 15 | Order of the two locks a sign-out can come to hold | note | unchanged; not reachable in normal use, and it ends in an error, not in a session |
| 16 | The migration file was changed in place | note | unchanged since the second look |

### Findings of the third look

| # | Area | Severity | State |
| --- | --- | --- | --- |
| 17 | The name a browser keeps of its sign-in | low | open, chain E |
| 18 | The attributes of the cookie as the sign-in routes set it (those of a redemption are held) | low | open; a test gap, the attributes themselves are right |
| 19 | The name in the narrower of the two refusals of `tenants.handoff` | low | open; a test gap |

The merge of the chain's state brought no new caller that creates a hand-off or a session, and no
migration that touches `auth.session`, `platform.handoffs` or `auth_session_insert`.

### Frozen files changed

- `docs/contracts/tenancy.md`: the clauses of SR-6 (§1, the row of the sign-in functions; §3,
  `signin_handoff_from`, `signin_sign_out`, `signin_browser_join`; §6.1; §6.3) are as at the second look and
  still say what the code does. **Accepted.** The same file also changed in §1.4 and §2.5 through the merge
  (another track's table); that change is not part of this review and has its own record.
- `packages/db/test/contract/client-role.allow.json`: unchanged since the second look; three `EXECUTE`
  lines for `platform_api.signin_handoff_from`, `platform_api.signin_sign_out` and
  `platform_api.signin_browser_join`, which match the catalog. **Accepted.**

## Part 2: SR-7, a procedure answers `POST` only

### Verdict

**Yes, it may land.** The claim was true: with the stage taken out, a request without `POST` and without an
origin ran a procedure that takes no input, with the session's cookie. With the stage, no method, override,
or spelling of the path that was tried reaches a procedure of the client, the portal or the staff API, and
nothing of ours that calls a procedure was found broken.

### Findings

| # | Area | Severity | State |
| --- | --- | --- | --- |
| 20 | Procedures of the client API, the workspace's own address, the portal and the staff API by any method but `POST`, with method overrides, doubled, encoded and odd paths | — | not broken; each of the three apps has a test that fails when its stage is taken out or loosened |
| 21 | `POST` from another site, from a sibling address and with the origin `null` | — | refused as before |
| 22 | The public API with a cookie and no key | — | refused as before; it reads no cookie |
| 23 | Other routes that answer `GET` or `HEAD` with a session | note | none found that changes something for the session without a check of its own (a signed or one-time value, the starter's own session, or the fetch-site header); the two that remain are the ones the threat model names |
| 24 | The hosting in front of the apps | note | one rewrite to one function per app, no method is changed on the way; every deployed app is built by one of the three factories that mount the stage |
| 25 | Hand-off | note | older than this work and not part of it; with the chain session |
| 26 | A manual check in `docs/HUMAN_TODO.md` that requests a procedure's address without naming the method | note | to be read as `POST` |

### Fourth look, by reading only: the portal's check behind the counts (`f475e56682`)

In the portal the method is now asked directly in front of the one call that runs a procedure, and the
answer is `405`. **Accepted; it may land.** No procedure, and nothing else of the portal that changes
something, is reached without `POST`: every way out of the stage ahead of the check is a refusal. What runs
ahead of it for a request of another method is reading only (the session, the link, the access) and
counting (the request buckets of the tenant, the person or the link, and the usage); the one thing kept
besides is the process's own note that a session was read, which only ever helps that session's own
sign-out. The row of `docs/THREAT_MODEL.md` and the comment at `procedureMethodStage` say this truly. One low
note went to the chain session. That
`from` belongs to the refusal of `tenants.handoff` alone changes
nothing for the picker. Nothing was run for this look; the portal's test was read, not planted.

### Frozen files

SR-7 changes none.

## Ran and read

Ran, in the third look, in a worktree and on a database of the reviewer's own, two workers at most:
`packages/server/test/auth/sign-out-browser.test.ts` (27 passed), `sign-out-answer.test.ts`,
`signin-handoff.test.ts`, `signin-second-factor.test.ts`, `packages/server/test/sso/oidc-flow.test.ts`,
`packages/server/test/security/F-16-procedure-method.test.ts`, `packages/server/test/portal/signout.test.ts`,
`packages/server-admin/test/security/F-07-08-09-admin-api.test.ts`,
`packages/server/test/isolation/client-functions.test.ts`, `packages/db/test/contract/client-role.test.ts`,
`packages/db/test/security/definer-functions.test.ts`, `apps/client/test/outgoing.test.tsx`,
`e2e/picker.spec.ts` (5 passed), `node tools/checks/frozen.mjs --reviewed`; scratch tests of the reviewer
(removed again); fifteen planted faults (thirteen red, two green: findings 18 and 19), each taken back, and
the functions of the test database compared afterwards.

Read: `packages/server/src/auth/signin-browser.ts`, `signin-step.ts`, `handoff.ts`, `instance.ts`;
`routes/handoff.ts`, `routes/sso.ts`, `routes/oauth-callback.ts`, `routes/audit-export.ts`, `routes/files.ts`;
`middleware/common.ts`, `middleware/rpc.ts`, `app.ts`, `portal/app.ts`, `portal/rpc.ts`, `api-keys/stage.ts`;
`packages/server-admin/src/app.ts`; the entry and hosting files of `apps/client`, `apps/admin`,
`apps/workspace` and `apps/portal`; the callers of a procedure's address in `apps`, `tools` and `docs`; the
rows of `docs/THREAT_MODEL.md` and the lines of `docs/DECISIONS.md` for both repairs.
