# TWEMS05 · Proof against TINB2's real routes

## Outcome

A test in the server's own suite runs the package's 19 contract cases and the client itself against TINB2's real routes and database. From then on
any change of the website chat's contract turns `pnpm test` red. Every difference found now is repaired in the client and its fake.

**Group B.** The run was paused until TINB2 was merged into this branch (its branch head `b9abb275c`, merge `c56cd73f2`; not from `main`), so `packages/server/src/routes/inbox-widget.ts` is there. Should it be missing, the pause was skipped: change nothing, write **no** report and
say so in your last message; the gate then counts no attempt.

## Read

- autobuild/steps/TWEM-common.md, TWEM-wire.md and TWEM-verify.md (its part for builders)
- packages/inbox-widget-client/src/testing/**, src/wire.ts, src/input.ts; autobuild/reports/TWEMS02.md ("Deviations") and TWEMS02.review.md ("For TWEMS05")
- `git diff 617c668335a82477c381f83552509a89dc92fcda HEAD -- packages/server/src/inbox/widget packages/server/src/routes/inbox-widget.ts packages/server/src/inbox/refusal.ts packages/server/src/middleware/route-limiter.ts packages/server/src/middleware/errors.ts packages/server/src/app.ts`
  (what changed since `TWEM-wire.md` was read; if that commit is unknown, read the files)
- packages/server/test/inbox/widget/http-support.ts (`widgetApp`, `widgetChannel`, `hostOf`, `address`, `releaseWidgetRoutes`), routes.test.ts, lines 1 to 88 (the set-up), service.test.ts, lines 159 to 175 (`postAndIngest`, `conversationOf`) and 546 to 590 (`outbound`)
- packages/server/test/inbox/support.ts, only `inboxTenant`, `grantFeatures`, `inChange`, `jobContext`, `rows`

## Owns

- packages/server/test/inbox/widget/client-contract.test.ts, packages/server/package.json (devDependency `@erp/inbox-widget-client`, `workspace:*`), pnpm-lock.yaml
- packages/inbox-widget-client/** (repairs: `src/wire.ts`, `src/input.ts`, `src/client.ts`, the fake, the cases, `INPUT_SAMPLES`, their tests); tools/build/test/widget.test.ts only if a repair reaches it; docs/DECISIONS.md (lines), autobuild/FINDINGS.md (only as TWEM-verify.md says)

## Do not change

- packages/server/src, packages/db, packages/api-contract, apps, templates, e2e, docs/contracts, TINB2's own tests and helpers, autobuild/steps/twem-checks.mjs

## Differences already seen (23 December 2026)

Found by reading `git diff 617c668335a b9abb275c` and by a throwaway version of this test on the real routes, which is not kept. A list to begin with, **not a proof and not the whole of it**: your test decides.

1. **Lengths are counted in code points, not in JavaScript `length`.** Zod 4.6.7's `.max()` and `.min()` count a surrogate pair once, so the server takes 2,000 emoji as a text and 80 as a name. The wire page misread this; it is
   no change of TINB2. It was the one case that failed: `W06` (text sample 10, 1,000 emoji and one letter, answered `200`), and `shapes:`. Touches `checkText` and `checkProfile` (`name`) in `src/input.ts`, through it the fake, the comment of `TEXT_MAX` in
   `src/wire.ts`, `INPUT_SAMPLES` (a bound in emoji on both sides, for `text` and for `name`, which has none), `W06`, `W07`, `samples:`, and `test/input.test.ts` ("refuses too long in code units"). Rule D5 stays; the client refused texts the server takes.
2. **No client address, no count** (`d2e6dc323`). A session call without an address is no longer counted against the 10 an hour; before, all such visitors shared one count. The fake still counts them together. Touches `newSessions` in the fake and
   `W14`, which always sends an address and so cannot see it: let it also start 11 sessions without one. `NEW_SESSIONS_PER_HOUR` and D2 stay. The host always sets an address, so a real visitor is still counted.
3. **Two small ones older than the diff.** With a readable cursor and no conversation yet the server gives that cursor back (the page and the fake say `""`; `W09` asks only unreadable ones; the client starts a new session without a cursor). The server does not look at
   `content-type`, the fake refuses all but JSON (the client always sends JSON).
4. **No change of the contract:** website chats use at most half of the workspace's daily AI requests (`57616f5c5`: past it a visitor gets no `ai` reply, no error); a visitor writes nothing to the lead record of a proven person; a reply to a lead never picks a website chat by itself (`reply` names the conversation, so it is
   not touched); migrations 3616 (`channel_kind`) and 3617 (an index); `hashIp` takes no `null`. Unchanged since the page was read: the route file, `contract.ts`, `refusal.ts`, `route-limiter.ts`, `errors.ts`, `app.ts`.

Seen to hold on the real routes: the other 18 cases, all constants, `client-real:`, and the three assumptions of TWEMS02's report. `W13` took 5 s. D1 to D12 seem untouched; say so in the report only after your own run.
Each difference you repair or accept gets its own line in the report and in `docs/DECISIONS.md`. **No case is loosened to fit**: it says what the server really does, as sharply as before, on both servers.

## Rules

- `ContractTarget` over the real app: `handle` is `widgetApp({ now }).fetch`, `now` is the real clock plus all that `advance` moved, `store` runs `ingestStaged(jobContext(t, messageId))`, `reply` uses `queueOutbound` (`src/inbox/outbound.ts`) with the store of `inboxRecords`, then sets the row's state with `inChange`, `fillMessages` calls `countWidgetMessage(tenantId, peekWidgetToken(token).sid)`, `closeConversation` sets `state = 'closed'` in the row of `tenant.inbox_threads` with that `conversation_id`.
  Imports from `@erp/inbox-widget-client/testing` and `src/wire.ts` by path pass typecheck and `check:imports` without a new rule. Import what `http-support.ts` and `support.ts` export. `outbound`, `postAndIngest` and `conversationOf` are local to `service.test.ts` and cannot be imported: small versions of these three may stand in your file. The app's own per-address limiter
  stays on. Both `429` counters run on real time, not on `now`. If a case needs something else of a server, add a member to `ContractTarget` that both servers implement.
- A case is changed only where the real server proves it wrong. Then: the case, the fake, the client and their tests change together, and `docs/DECISIONS.md` gets `- TWEMS05: contract drift: <what>, <file>`. Do not edit `TWEM-wire.md`.
- A real fault of the server (not a difference from the page): do not repair it. Write it under `For the chain session:` in the report and assert what is there.
- The test costs under 60 s; share one tenant. Cases stay under the usual 5 s; only `W13` and `shapes:` may name a longer limit of their own (at most 30 s).

## Done when

- `pnpm test packages/server/test/inbox/widget/client-contract.test.ts` passes with titles `real W01` to `real W19`, and these tags:
  `constants:` (each constant of `src/wire.ts` against the server's own export: `INBOX_WIDGET_SESSION_PATH`, `INBOX_WIDGET_MESSAGES_PATH`, `WIDGET_TEXT_MAX`, `WIDGET_LIST_LIMIT`, `WIDGET_TOKEN_TTL_SECONDS`, `WIDGET_TOKEN_MAX_LENGTH`, `WIDGET_KEY_PATTERN`, `WIDGET_SESSION_LIMIT`, `WIDGET_MESSAGE_LIMIT`, `WIDGET_VISIBLE_AUTHORS`, and the session row of `OPEN_ROUTE_LIMITS`),
  `shapes:` (every `INPUT_SAMPLES` value: `WidgetSessionBody` and `WidgetMessageBody` agree with `src/input.ts`),
  `client-real:` (the client through `browserFetch`: start, send, reply received, reload with the token, expiry in a browser starts one new session)
- `node autobuild/steps/twem-checks.mjs code TWEMS05` and `pnpm test packages/server/test/inbox/widget` exit 0
- **Drift is caught.** One at a time, change in the server for a moment: `expiresAt` renamed; `WIDGET_TEXT_MAX` 1,000; the token's life 12 h; `after` renamed; CORS headers on the refusal; an extra member in a listed message. Each turns the new test red. The report line `Drift proof:` names for each the red titles. Then take each back:
  `git status --porcelain packages/server/src packages/db` prints nothing
- the report has the lines `Contract drift:` (each difference, or `none`), `For the chain session:` (or `none`), `Plan changes needed:` (what TWEMS06 to TWEMS08 say that is no longer so, or `none`) and the `Verify:` line or lines of TWEM-verify.md

## Out of scope

- TINB2's own behaviour and limits; the security review (TWEMS06)
