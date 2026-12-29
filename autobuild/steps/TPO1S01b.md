# TPO1S01b · Repairs in the one sender, before posting uses it

## Outcome

No renewal that a send starts leaves for a sealed vendor, no caller can widen what the gate allows, and the sender has the members the door of posting needs.

## Read

- autobuild/SPEC.md Q58.101, Q58.106; autobuild/steps/TPO1S01.md ("Two hooks per attempt"); autobuild/reports/TPO1S01.md
- packages/server/src/connectors/send/*.ts; packages/server/src/connectors/oauth/refresh.ts, its head (what a refusal means) and lines 105 to 121 (`RefreshOptions`), 202 to 346 and 348 to 615; packages/server/src/advertising/transport/managers.ts lines 105 to 150 and 580 to 685, managed.ts lines 64 to 100
- packages/server/test/connectors/send/{hooks,importers,moved}.test.ts; packages/server/test/adapters/max-request-bytes.test.ts, its last part

## Owns

- packages/server/src/connectors/send/{send,page,token,outcome,pacing,index}.ts; one optional member of `RefreshOptions` in packages/server/src/connectors/oauth/refresh.ts, one of `managerAccess` in packages/server/src/advertising/transport/managers.ts, its use in managed.ts, and the vendor that connected.ts hands to `connectionSource`
- packages/server/test/connectors/send/{hooks,importers}.test.ts, a new repairs.test.ts there, and **five rows** of moved-golden.json (below)

## Do not change

- Every other row of moved-golden.json, and moved.test.ts; the tests of advertising and of OAuth; packages/egress; `max-request-bytes.test.ts`: the word it looks for stands in no file of connectors/send, nor in a comment.
- What a request holds, the order slot, seal, hook, and every answer of advertising.

## What to build

**1. The seal before a renewal.** Today `exchange` asks `source.after` right after a 401, and `source.first` renews too: a seal put on meanwhile (a leaked app secret) does not hold the request that carries this very secret.
- **It is asked at the last moment and only when a token request is about to leave**, not at the start of `first()` or `after()`: a living token needs no question (`hooks.test.ts` and advertising's tests count them), a token without an end keeps its 401 as the answer, and a renewal can wait 5 s for another process.
  So `RefreshOptions` gets an optional member that `refreshConnection` asks under the lease, right before its request to the token endpoint: in `attempt`, after `ensureRefreshLease` and before the gate. It refuses: `attempt` returns an answer of its own there, never through `refused()` or `pauseRefresh`, so the last lines of the function give the lease back. Nothing leaves, and the refusal is none of the vendor's: nothing is marked as failed, nor marked again (`stillMarked`), **nothing is paused or counted** (`pauseRefresh`, `refresh_tries`, `refresh_retry_at`), no note goes to staff (`oauth_client_refusal_note`, `oauth_refresh_outcome_note`). A renewal that is paused, or whose token is marked dead, is answered before the lease as today (`paced`, `sign_in_again`) and asks nobody. A sign-in marked `oauth_refresh_refused` is asked again when its `refresh_retry_at` is over, and `claimRefreshLease` itself sets the next one: under a seal that one column moves for it, the mark stays. The refresh job and the other callers give none and stay as they are. A DECISIONS line of the merge of `main` 67c333883 says that the seal is asked "never inside `refreshConnection`": yours says that it is now, for a caller that hands it in, and that it still neither pauses nor counts.
- `token.ts` gives it: first `sealOf(vendor)`, then the caller's own **`beforeRenewal()`**, a new optional member of `Connection`: null, or a `Refusal` that comes back as it stands; one that throws or answers anything else is `not_available`, as in `beforeAttempt`. `connectionSource` therefore learns the vendor. This is the only place where the door of posting asks status and switch before a renewal (TPO1S07): `beforeAttempt` comes after it.
- **Our manager's credential** (`managerSource`) the same way, through `managerAccess`, with the seal alone; the managers' job gives none.
- **Exactly these five rows of `moved-golden.json` change**, all named "401, then the seal" (DECISIONS line): "ends, a change at Meta", "ends, a read at Meta on the tenant's share", "ends, discovery at Microsoft", "ends, our manager at Google", "ends, the read of a Page's token". In each the second entry of `sent` (the token endpoint) goes, the app's count in `pace`, and `share` where it stands, falls from 2 to 1; the answer stays `platform_stopped`.
  "ends, our manager at Meta" and "ends, the call of a Page" have the same name and **stay**: there is no renewal, so their 401 is the answer. Write them by hand; the recording is not made again. The step's check compares the file with its last commit before this step (it was written once more after the merge of `main` a6d7bb39b).

**2. The gate's policy is the sender's.** `call.bodyPolicy` is spread after `hosts`, `maxRedirects` and `timeoutMs`, and its type stops fresh literals only: a variable of the type `EgressPolicy` compiles and wins at run time. One that has `hosts`, `ports`, `maxRedirects`, `timeoutMs` or `maxResponseBytes`, own or inherited, is a `TypeError` in `exchange` before the token is read. A type test says that `BodyPolicy` has one member, so that a new one of the gate is decided on here. The place of the spread stays: the recording holds the order of the keys. `sendAsPage` makes the same check itself before its read, because the read goes out with an empty `bodyPolicy`; a test sends each of the five members through it: `TypeError`, no token read, no slot, nothing at the gate.

**3. Who may take which part.** `posts/transport.ts` and `posts/uploads.ts` get from connectors/send **`index.ts`, `request.ts` and `page-tokens.ts` only**: `exchange` (the uncleaned answer), `gateSecrets` and the rest of `send.ts`, `secrets.ts` and `token.ts` never. A table in the scan, one row a file, any other path and one put together at run time is a finding; TPO1S07d and S07e add their rows. The case that lets posting take `exchange` from `send.ts` becomes a finding for these two files. The head of `index.ts` no longer calls `secrets.ts` free to take.

**4. Which attempt a hook hears of.** Both hooks get `purpose`: `'page_token'` for the read inside `sendAsPage`, `'request'` for the request itself (`beforeAttempt({ purpose })`, a member of `AttemptOutcome`). The sender sets it, no caller can. Else an answered read looks like the post carried out, and TPO1S11 books by these hooks.

**5. The key of pacing.** A key that is no text, is empty or is `*` (the row that stops a whole vendor) is a `TypeError` in `exchange`, before the token is read, and in `takeSlot`. `noteAnswer` and `noteRate` come after a request has left, so they **throw nothing**: they write no row and one log line. `noteRate` with `key: null` still stops the vendor.

**6. Two optional members for TPO1S07**, which advertising does not give: `sendAsPage` takes `pageRefused(status, code, subcode)`, called where it answers `no_account` or `sign_in_again` from an **answer** of Meta (code and subcode null when there are none), and one that throws changes nothing; `Call.timeoutMs`, a whole number from 1 to 15,000, else a `TypeError`; left out it is 15 s as today. It holds for each attempt, and for the read of a Page's token too.

## Verify on this machine

- First `pg_ctlcluster 16 main start`. **You never run the full verify and never wait for one**, whatever `autobuild/RULES.md` says: the track session runs it for the group (`autobuild/RUN.md`, "One full verify for a group") and puts its line in.
  Run the commands this step's gate has and the tests of every package you touched, and write in the place of that line, alone on its line, `Verify: shared, not run by the builder`.
- A new test file that mocks, stubs, spies, sets an environment variable or changes module state starts and ends with the undo block of `packages/server/test/connectors/social-connectors.test.ts`; `pnpm test tools/test/vitest-projects.test.ts` proves it. The count baseline is the session's.
- While you work, run independent quick suites together. A test or script of yours should end in about a minute where it stays reliable.
- A failing test this step can have caused is repaired in the code. One it cannot touch, and that passes alone, and is of a known kind (order 591), is named in the report, for the session's run. Known:
  `packages/server/test/limits/import-start.test.ts` on a fresh `erp_test` (run `pnpm test tools/seed/platform.test.ts` once before). No limit is raised, no test loosened,
  skipped, dropped or retried. Leave no process running.
- You may add lines to `docs/DECISIONS.md`, at the end, under `## Final build, track TPO1`: `- TPO1S01b: <choice and why>`.
- Your report has these lines, each starting its line, repeated for each item, with `none` when there is nothing: `Open points:`, `For Fable:`, `For the live check:`, `Plan changes needed:`. Later
  steps read only them.

## For the reviewer

- You have not seen the work. Read the diff against this brief. For what the whole-branch review (TPO1S18, Fable) should look at again, write one line each: `For Fable: …`. This code holds the tokens of every company, advertising's too. Compare `moved-golden.json` with the one of the commit that made it: exactly the five rows named here may differ, and only as named. Put the seal on at each await between a 401 and the second request: does a request to a token endpoint leave? Can a caller widen the gate's policy, stop a whole vendor by a key, or get the uncleaned answer? Does advertising do anything else than before?
- **You do not run the full verify either.** If you changed something, run this step's commands and the tests of the packages you touched, and write one line into `autobuild/reports/TPO1S01b.review.md`: `Verify: not run, <the commands you ran>`.
- List every changed frozen file by its full path, with your verdict. Write `Open points:` and `For Fable:` lines into your report too, each starting its line.

## Done when

- **the seal goes on while the first answer, a 401, is on its way: 0 requests at the token endpoint, 1 at the vendor**, `platform_stopped`, the token, `refresh_failed_at`, `refresh_tries`, `refresh_retry_at` and `refresh_refused_since` as before, no row for the connector in `platform.oauth_client_refusals` or `platform.oauth_refresh_outcomes`, the lease free; the same for a sign-in marked `oauth_refresh_refused` whose wait is over, `refresh_retry_at` apart; while another process holds the lease: 0 requests of ours at the token endpoint, 1 at the vendor, and the lease stays the other's; the answer is `paced` when the holder brings no token (we wait at most 5 s and ask nothing), and `platform_stopped` at the repeat when it stored one; all this for a tenant's connection, the read of a Page's token and our manager at Google; without a seal one renewal and one repeat, as today
- a connection whose renewal is paused: `paced`, the seal and `beforeRenewal` not asked for it; a token that is about to end, and a seal between the start and the renewal: 0 requests anywhere; a living token asks the seal once a request, as today
- `beforeRenewal` refuses, throws, answers `undefined`: no token request, the refusal word for word or `not_available`, before the first try and after a 401; not asked for a living token, nor for one without an end, whose 401 is the answer
- the five rows of `moved-golden.json` changed as named and no other; `moved.test.ts`, advertising's and the OAuth tests pass unedited
- a `bodyPolicy` with each of the five members, own and inherited: `TypeError`, no token read, no slot; advertising's larger body still leaves
- the scan: `exchange` from `send.ts`, `secrets.ts`, `token.ts`, a folder path and one put together are found in both files of posting; `index.ts`, `request.ts` and `page-tokens.ts` are not
- a Page call: each hook hears `page_token`, then `request`; a repeat after a 401 keeps its purpose; no caller can set it
- keys `''`, `*` and no text: `TypeError` and nothing at the gate; `noteAnswer` and `noteRate` with them: no throw, no row of any vendor held; `noteRate` with null: the vendor is held
- `timeoutMs` 5,000 reaches the gate in both requests of a Page call, 0, 15,001, 1.5 and NaN are refused, left out it is 15,000; `pageRefused` hears codes 190/463, 190/492, 200, 10 and status 200 without the field, not 500; one that throws: the same answer; advertising's answers to these are as before

## Out of scope

- Who registers the seal in production (TPO1-F7 in FINDINGS.md); the other renewals that ask no seal: the refresh job, the managers' job, `callConnector`, the intake (TPO1-F8); anything under `packages/server/src/posts/`.
