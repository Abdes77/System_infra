## Second security reading of TPO1S01 (the one sender) — result

**Verdict: no blocking finding.** I found no way for a token to leave for another tenant, connection or host, and no token, app secret or vendor text in an answer, error, log or hook. The move changed no reachable behaviour. One older gap is real (the seal does not hold the renewal request), one small hardening gap is new, and the rest are notes for TPO1S07/S11.

Read-only: nothing edited, no tests, servers or database commands run. Old-vs-new copies were extracted with `git show` into the scratchpad only. Compared `5f5d6ccc7^` (before) with `90db5d00a` (after); `pacing.ts` judged at HEAD, not the working tree.

**Independence:** I did not open `autobuild/reports/` or the review commit's message. I did see the review commit's subject line in `git log --oneline` and its code diff to `connectors/send/page.ts` (the `isPageId` check and comment) plus the stat line for `hooks.test.ts` (+28), because the tree I judged includes them. `docs/DECISIONS.md` not opened.

### Findings

**F1 — The seal does not hold the token renewal. Low to medium. Predates the move. Proven.**
- Where: `packages/server/src/connectors/send/send.ts:224` (`source.after` runs before the repeat's seal check at `send.ts:151`); `token.ts:87-107` (`refresh` → `refreshConnection`); `connectors/oauth/refresh.ts` asks no seal.
- Order of events:
  1. The first try is answered 401.
  2. Staff put the seal on (a leaked app credential).
  3. `tokenAfter` → `refreshConnection` posts `client_secret` and the refresh token to the vendor's token endpoint and stores the new token.
  4. Only then does the repeat's `tryOnce` take a second app slot and answer `platform_stopped`.
- Proof: the committed recording, `moved-golden.json` → "ends, a change at Meta" / "401, then the seal": `sent[1]` is `POST …/oauth/access_token … client_secret={app secret}`, `pace` is "meta app 2", answer `platform_stopped`.
- Same shape for `source.first()`: the seal is asked in `mayLeave`, then the renewal runs unasked (a narrow race).
- Test gap: `hooks.test.ts:558-578` asserts only `world.api` length 1, never `world.tokens`, so it passes either way.
- Smallest fix: in `exchange`, before `send.ts:224`, `const sealed = await sealOf(call.vendor); if (sealed !== null) return done(sealed, token);`. This changes the recording for the "401, then the seal" rows, so it is a decision, not part of a pure move.

**F2 — `bodyPolicy` can override hosts, redirects, ports and timeout at the gate. Low. New with the move. Proven by reading; no caller does it today.**
- Where: `send.ts:155-163`. `...call.bodyPolicy` is spread after `hosts`, `maxRedirects: 0` and `timeoutMs`.
- `BodyPolicy` is an `Omit<EgressPolicy, …>`, which only stops fresh object literals. A caller that passes a variable typed `EgressPolicy` compiles, and at run time its `maxRedirects`, `hosts`, `ports` and `timeoutMs` win.
- The old code copied `maxRequestBytes` alone. Advertising's `callOf` passes `{}` or `{ maxRequestBytes }`, so nothing is affected now; the exposure starts with the second caller.
- With `maxRedirects > 0` the gate would follow redirects, re-checking each hop against the hosts — which that same object could also have replaced.
- Smallest fix: copy the one member at the same position, `...(call.bodyPolicy?.maxRequestBytes === undefined ? {} : { maxRequestBytes: call.bodyPolicy.maxRequestBytes })`. Do not move the spread to the front: the recording pins the key order of the policy.

**F3 — The import scan lets posting take `exchange` by the direct path. Low, test gap. New. Proven by reading.**
- Where: `test/connectors/send/importers.test.ts`, `problems()`: `may` is true for `posts/transport.ts` and `posts/uploads.ts` for every part of the folder.
- The case "leaves its doors and other modules alone" even asserts that `import { exchange as go } from '…/send/send.ts'` in `posts/transport.ts` is no problem.
- `hooks.test.ts:534-537` ("the door hands out nothing that answers or makes the values of a call") looks only at the keys of `index.ts`.
- So the rule "the uncleaned answer and `gateSecrets`/`appSecretOf` never reach a caller" would still pass its tests if posting imported `send.ts` or `secrets.ts` directly. No effect today: the posts files do not exist.
- Smallest fix: for the two posting files allow only `connectors/send/index.ts` and the pure parts (`request.ts`, `page-tokens.ts`); plant `exchange` from `send.ts` there as a finding.

**F4 — A hook cannot tell the Page-token read from the request itself. Low now, design risk for TPO1S07/S11. New, as the brief asks. Inferred.**
- Where: `page.ts:45-48`. The read copies the call with both hooks; `AttemptOutcome` carries only kind, status and `tokenSince`.
- Order of events: read → `afterAttempt({answered, 200})`; the main call is then paced or refused → the answer is `not_sent`. A hook that books "answered 2xx" as "carried out" (the reservation of TPO1S11) is wrong about the post.
- `hooks.test.ts:417-426` pins exactly this shape.
- Smallest fix: give both hooks one extra member, for example `purpose: 'page_token' | 'request'`.

**F5 — The sender accepts `*` as a pace key. Low. Old code, new exposure. Inferred.**
- Where: `pacing.ts:54,122,155-159` (HEAD). `*` is the row that stops a whole vendor. `takeSlot`/`noteAnswer` take any key.
- Advertising refuses it at its own door (`ACCOUNT_ID` in `advertising/transport/index.ts`). A second caller that passes `*`, or an unvalidated id, lets one 429 stop the vendor for every tenant.
- Smallest fix: `TypeError` in `takeSlot` and `noteAnswer` for a key that is empty or `*`.

**F6 — The seal has one slot, the last registration wins, and nobody registers it in production. Low. Predates the move. Proven by grep.**
- Where: `seal.ts:8-18`.
- `registerPlatformStop` is called by no file under `packages/*/src` or `apps/`; only definitions and re-exports exist. Today nothing is ever sealed outside tests.
- When a second sender registers its own check, it silently replaces the first.
- Smallest fix: throw when a non-null check replaces a non-null one.

**F7 — A hook refusal comes after the slot, so it spends Meta's 30-second object window. Info. Inferred.**
- Where: `send.ts:139-152`. A refused change of an object makes the next change of it, a pause included, `paced` for up to 30 seconds.
- No effect today (advertising gives no hooks). The order is the brief's. Related: `beforeAttempt` runs after the seal check, so a slow hook widens the gap between seal check and send.

**F8 — Differences from before the move, none with a security effect. Info. Proven by diff.**
- The `TypeError` text for an unbuilt platform through the old `takeSlot` path changed from `pacing: unknown platform` to `pacing: unknown vendor`. No old test pinned it.
- `sendAsPage` now throws for a non-Meta vendor or a non-digit Page id before the fake is asked. Advertising checks both earlier.
- `callOf` (`advertising/transport/connected.ts:135-145`) computes `changedObject` before the fake and the token; unreachable difference after `checkRequest`.
- `isPlainMetaRead` answers false where the old one threw `Unreadable`; unreachable, because `named()` flags the same input first.
- `send.ts:105` accepts `NaN` or a negative `retryAfterMs` from a hook.

### Checked and found sound
- **Whose token:** `readToken` reads through the tenant's `db`, checks connector, status and box, and does so again after every renewal. `tokenAfter` handles a token rotated by another process.
- **Renewal features:** asked at the renewal, as before.
- **Hosts and redirects:** `maxRedirects: 0` makes the gate return a 3xx as an answer; nothing is followed. `too_many_redirects` cannot occur.
- **The repeat:** only after an answered 401, once, with the seal, slot and hook asked again.
- **Leaks:** every error text is fixed and carries no cause. Hooks hear kind, status and a time only. Log lines carry a key and the vendor only. `cleaned` covers the token, proof, app secret, refresh token and, for a Page call, every value of the read. The read's answer is never returned.
- **Sent or not:** `timeout`, `connect_failed`, `response_too_large` and unknown errors are `lost`; refusals before the socket are `not_sent`. `afterAttempt` is told on every path after `beforeAttempt` passed. `noteAnswer` cannot throw.
- **Equivalence:** `request.ts`, `secrets.ts`, `pacing.ts`, `page.ts`, `token.ts` and `exchange`/`tryOnce` match the old code line for line apart from the arguments. `closedFor` keeps its order. `managed.ts`, `discovery.ts`, `index.ts`, `reduces.ts` and `fake.ts` are untouched.
- **Tests that do bite:** hook order (`hooks.test.ts:297`), gate codes (`:344`), Page id (`:428`), and the import scan's plants.

### Not reached
- The uncommitted `pacing.ts` and `vendors.test.ts` (TPO1S02), by instruction.
- Re-making the recording from the parent commit; `moved.test.ts` and `rules.test.ts` in full.
- The bodies of `managed.ts`, `managers.ts`, `reach.ts`, `accounts.ts` beyond the moved lines.
- The database functions of migration 4100, the guard of `fake.ts`, and `packages/egress` beyond its error and redirect paths.

Files: `/home/user/System_infra/packages/server/src/connectors/send/{send,token,seal,page,pacing}.ts`, `/home/user/System_infra/packages/server/src/advertising/transport/connected.ts`, `/home/user/System_infra/packages/server/test/connectors/send/{hooks,importers}.test.ts`, `/home/user/System_infra/packages/server/test/connectors/send/moved-golden.json`.