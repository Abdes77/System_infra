# TINB2S15b · Uniform refusals of the hooks, and the poll keeping `inbox_route_taken`

## Outcome

Two more of the points TINB left open (`autobuild/SPEC.md`, "Must-close points handed over by
TINB", items 2 and 5) are closed, each with a test. Requirements QINB.37 and QINB.38.

1. **Uniform refusals (item 2).** New `packages/server/src/inbox/refusal.ts`, the one helper every
   open inbox route uses (the Meta route of TINB2S06 and the widget routes of TINB2S18 reuse it):
   - `INBOX_REFUSAL_FLOOR_MS`, one exported constant chosen above the known path's p99 on this
     machine (state the measurement in `docs/DECISIONS.md`); every refusal is sent no earlier than
     this after the request started. Valid requests are never delayed (KINB1's 150 ms answer
     target).
   - a dummy channel box, sealed once at module load with `sealChannelSecrets` for a nil channel,
     opened on the unknown path as the known path opens the channel's.
   - a test seam `refusalHooks.floorMs: number | null` (null: the constant), settable only under
     `APP_ENV=test`; the shared inbox test helpers (`packages/server/test/inbox/support.ts`, and
     the isolation world if it posts to the hooks) set it to `0`, so no other test file sleeps the
     floor; only `hooks-timing.test.ts` and the timing attack of TINB2S11 use the real floor.
   `POST /api/inbox/hooks/test` (`packages/server/src/routes/inbox-hooks.ts`) refuses an unknown
   account, a refused tenant (TINB2S15a), a channel or tenant that takes no hooks and a bad
   signature with the same status, headers (apart from `x-request-id`) and body, the same work
   (one box opened, one HMAC) and the floor.
2. **The poll keeps `inbox_route_taken` (item 5).** `packages/server/src/inbox/email/poll.ts`
   (around line 623) never sets a channel in `error` with `last_error_code = 'inbox_route_taken'`
   (`ROUTE_TAKEN_CODE` of `inbox/routes.ts`) back to `active`; only the reconcile's successful
   claim does. Test in `packages/server/test/inbox/email/poll.test.ts`: a good poll of such a
   channel leaves it in error and notifies nobody again.

Tests: `packages/server/test/inbox/hooks-timing.test.ts`: by default, through the seam, both paths
open one box and compute one HMAC and each refusal waits for the floor (a fake clock or a recorded
target, no real sleep beyond a few requests); with `INBOX_KPI=1`, 100 refusals of each kind
(unknown account, known account with a bad signature, refused tenant) whose medians differ by less
than 5 ms, printed as `TINB2 refusal timing ...`. `hooks-test.test.ts` and `kpi.test.ts` keep
passing and take no longer than before.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): extend TINB's hook and poll; reuse
`sealChannelSecrets` and `openChannelSecrets`; nothing to port. A second signature or refusal helper
is a MUST finding for the reviewer. Write in `docs/DECISIONS.md`: "TINB2S15b: reuse existing test
hook and channel secret box for uniform refusals instead of port (the source has no equal-time
refusal); INBOX_REFUSAL_FLOOR_MS = <n> because <measurement>".

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit. The report gives the duration of each
new test file.

## Read

- `autobuild/archive/TINB/reports/TINBS10.review.md` ("Timing (low)"), `TINBS12.review.md` (item 3), `TINBS14.md` lines 30–45
- `packages/server/src/routes/inbox-hooks.ts` (whole), `inbox/channels/secrets.ts`, `inbox/email/poll.ts` lines 600–660
- `packages/server/test/inbox/{hooks-test,kpi}.test.ts` (setup), `packages/server/test/inbox/support.ts`

## Owns

- `packages/server/src/inbox/refusal.ts`, `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/inbox/email/poll.ts`
- `packages/server/test/inbox/{hooks-timing,hooks-test,email/poll}.test.ts`, `packages/server/test/inbox/support.ts`, `docs/DECISIONS.md` (lines)

## Do not change

- Every frozen file; the database functions of TINB2S15a; `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/hooks-timing.test.ts packages/server/test/inbox/hooks-test.test.ts packages/server/test/inbox/email/poll.test.ts packages/server/test/inbox/kpi.test.ts` passes
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/hooks-timing.test.ts` passes and prints the three medians
- `pnpm kpi:k1 --gate` passes (in the background)
- the report names, for items 2 and 5, the test that fails without the change, and the floor's measurement

## Out of scope

- The Meta and widget routes (they reuse `refusal.ts` later); the mailbox proof (TINB2S16).

## For the reviewer (independent: you did not see the work)

The open route's isolation (`docs/REQUIREMENTS.md` section 12). Check: every refusal path does the
same work and waits for the floor, the answers are identical apart from `x-request-id`, no valid
request waits, the seam cannot change the floor outside `APP_ENV=test`, the poll never undoes
`inbox_route_taken`; a duplicate of existing code is a MUST. Do not read
`autobuild/reports/TINB2S15b.md` first. Runs on Opus at high instead of Fable; append to
`autobuild/FABLE_OWED.md`, with the step's commits:

    | TINB2 | TINB2S15b | independent review of the uniform refusals of the inbox hooks and the poll's route_taken rule done on Opus at high; Fable second look owed | `git log --oneline --grep '^TINB2S15b:'`: <commit hashes> |

