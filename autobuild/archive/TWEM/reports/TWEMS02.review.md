# Review of TWEMS02

Four contract cases were looser than the contract; all are fixed. No fault found in the fake or in `browserFetch`. For each hole a server with that fault was written first as a `bite:` test and seen to slip through the old cases.

## Found and fixed

All in `packages/inbox-widget-client/src/testing/contract-cases.ts`, tests in `packages/inbox-widget-client/test/contract.test.ts`.

1. **Medium, `W18`.** It passed a server with a limit of 30 calls, and one that counts `OPTIONS` and `POST` separately (20 each, so 40 pass). The brief's bounds of 20 and 40 stay. A run that lets more than 20 through is now repeated once with a new address, because only a minute turning over explains that, and not twice in a row. Two new `bite:` servers.
2. **Medium, `W05`.** "One body" was not compared for an expired token, a refused parameter, a text or a start form that does not fit. A server that says "expired" or "unknown parameter" in its `401` passed. These four are now in the list, and also a message from another allowed site and from the origin `null`. Two new `bite:` servers.
3. **Medium, `W02`.** It read the new `expiresAt` but never proved it. A server whose resumed token dies with the first one passed. The case now moves 5 minutes past the first token's end: the first is dead, the second still lists the conversation. One new `bite:` server.
4. **Low, error shape.** A `200` that is no JSON threw a bare `SyntaxError`, not the plain `Error` with expected and seen that the brief asks for. Fixed, with one `bite:` server.
5. **Low, missing test.** Nothing proved that a correct server passes `W14`, `W15` and `W18` when a window turns over in the middle. Added, with a fake clock.

`docs/DECISIONS.md` has two new lines (`TWEMS02 (review)`), for `W18` and for `W02` with `W05`.

## Checked, no change needed

- Fake against `TWEM-wire.md`: tokens and their own ends, resume, one refusal, both `429`s, preflight, the waiting cursor, 100 items, closed conversations, the switches. Body limit before address limit is also the order in `packages/server/src/app.ts`.
- `browserFetch` against each sentence of the brief, and its tests.
- `INPUT_SAMPLES` against section 1 of the wire page; both sides of each bound are there.
- Scope: only owned files changed, no name of a TINB2 file, no `vitest` in `src`, no copied code, no frozen contract file changed.
- The builder's `Verify:` line has no `outside red`.

## For TWEMS05

- `W02` and `W05` now advance the target's clock by about 24 hours each, like `W03`. The target must move tokens and sessions together.
- The builder's list of assumptions about the real server stands (`{ text: 5 }` refused, a closed conversation still listed while there is no newer one, an unreadable `after`). So do the fake's two recorded gaps: no 60 ms floor on a `401`, IPv6 counted whole.

## Commands run after the fixes, all exit 0

- `node autobuild/steps/twem-checks.mjs code TWEMS02` (278 tests in 6 files)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- `node tools/checks/egress-only.mjs`

No full `pnpm verify`, as `TWEM-verify.md` tells reviewers. The builder's record of the full run is from before these fixes.
