# TOAUS09 · Hardening: the attack cases of Q37.66 and of the session binding, threat-model rows

## Outcome

The track's isolation, sign-in-like and token promises are each pinned by an attack case that
fails when the guarding line is removed (`autobuild/SPEC.md` Q37.66 and "Decisions taken by
default"; `docs/design/part-37.md` section 5). New file `packages/server/test/isolation/oauth.test.ts`
in the K1 suite. Keep it fast: one `createWorld` (`./world.ts`, tenants A, B, C with
`oauthConnectionId`) in `beforeAll`, one completed flow of A shared by the cases that need a
connected connection, the fake vendor of `packages/server/test/connectors/oauth-fake.ts`, ages and
expiries moved by `UPDATE` as the migrator, no sleep, no real timeout; an `afterEach` deletes
the tenants' `platform.oauth_states` rows as the migrator so `OAUTH_STATE_LIMIT` is never reached. Each case is written
`it('TOAU attack <n>: …'` (the check counts that form), numbered 1 to 20:

1. A state started by A completes in A whether the callback is called on the app host or on B's
   host; B's rows (connections, `integration_oauth`, audit) are unchanged.
2. B makes a connection with the very id of A's OAuth connection (ids are the client's); A's
   state still writes only A's row; B's box and row are unchanged.
3. A state finishes once: the second finish answers `oauth_state_invalid` and changes nothing.
4. A state whose row is 11 minutes old: callback `400`, finish `400`; nothing written in A.
5. A forged state, a state's SHA-256 passed as the state, two `state` parameters: `400`, same body.
6. The code verifier never leaves the server: not in the start answer, not in clear in
   `platform.oauth_states`, not in any row of A, B or C, not in captured log output; a verifier
   box copied by the migrator onto another state row does not open (nothing stored).
7. Tokens appear nowhere else: after a full flow, a refresh and a client-credentials call, no
   form of the access or refresh token (`packages/server/test/connectors/needles.ts`) is in any
   answer of `connections.*` and `connections.oauth.*` for A or B, in any audit or outbox row,
   `connector_calls` row, notification, job failure or captured log line.
8. A member of A without `config.edit.workflows` gets `FORBIDDEN` from start and status; no state row.
9. A's start or status naming B's `oauthConnectionId`: `NOT_FOUND`; no state row names B.
10. `connections.oauth.refresh` run for A while B and C hold rows expiring within the hour:
    nothing of B or C changes; no `/token` request carries B's or C's refresh token.
11. B's sealed box copied by the migrator into A's OAuth connection does not open
    (`secrets_unavailable`); no request reaches the fake vendor with B's token.
12. A vendor `error` holding markup or a long text: the forward and the redirect carry only a
    code; no answer reflects it.
13. Callback and finish redirect only to A's hosts, whatever the request's `host`,
    `x-forwarded-host` or extra query parameters say.
14. A tenant closed after start (run on a tenant of its own, not A, B or C; closed as the
    migrator): the callback answers `400` (peek answers nothing), finish too; nothing written.
15. Finish with another member's session of A: `oauth_wrong_user`, no token stored, the state
    left; the starter can still finish.
16. Finish after the starter lost `config.edit.workflows`: `oauth_no_grant`, nothing stored.
17. Finish on a workspace whose billing stage refuses changes: `tenant_locked`, nothing stored.
18. A box sealed with a `host` that names B: the callback forwards to A's subdomain host, never to B's.
19. The callback consumes nothing (called twice, the state still finishes once); A's state on
    B's finish route: `400`, and A's state stays usable.
20. Finish with no session: `oauth_not_signed_in`, the state left, nothing stored.

**Mutation proof in one script, not case by case.** Write a scratch script (outside the
repository, e.g. under `/tmp`) that for each case: copies the guarded source file to a backup,
removes the guarding line, runs `pnpm test packages/server/test/isolation/oauth.test.ts -t 'TOAU
attack <n>:'`, restores the file with `cp`, and prints one line `<n> <file>:<line> failed|PASSED`.
Run it once (in the background if long); every case must print `failed`; a case that printed
`PASSED` is not done until it asserts what its title says. Paste the lines into your report.
Check afterwards that `git diff` shows no change left in `packages/server/src`.

Then add, in their format, rows to the table under "## Boundaries" of `docs/THREAT_MODEL.md`
(added lines only; the proof is the test path): "OAuth callback and finish (track TOAU)" (a state
finishing in another tenant or another person's browser, reuse, age, forged states, open
redirect), "OAuth tokens (track TOAU)" (a token or verifier in an answer, log, audit or outbox row,
or reaching another tenant), "OAuth refresh (track TOAU)" (two refreshes losing a rotated token;
the schedule of one tenant touching another), and "OAuth client credentials (track TOAU)": a
client-credentials connector uses the platform's OAuth app, so a connector that chooses the
vendor account by a tenant-typed setting (for example TINT2's ServiceTitan) could reach another
customer's account; control: such a connector is not built on platform client credentials
without its own review, per-connection client credentials are TINT2's to add (proof:
`docs/DECISIONS.md`). Add that line to the end of `docs/DECISIONS.md` as `TOAUS09: …`.

Also read the combined diff of TOAUS01–TOAUS08 (`git diff origin/main --stat` first) for seams
between the steps; repair a seam with a test, and write what you found in the report.

## Read

- `autobuild/SPEC.md` Q37.66 and "Decisions taken by default"; `docs/design/part-37.md` section 5
- `packages/server/test/isolation/connectors.test.ts` lines 1–140 (helpers to copy: `as`, `asMigrator`, `rowsOf`, needles), `packages/server/test/isolation/world.ts` (how A, B, C are made)
- `packages/server/test/connectors/oauth.test.ts`, `packages/server/test/connectors/oauth-fake.ts`
- `docs/THREAT_MODEL.md` lines 56–66

## Owns

- `packages/server/test/isolation/oauth.test.ts` (new); `docs/THREAT_MODEL.md` (rows); `docs/DECISIONS.md` (one line); repairs of seams in `packages/server/src/connectors/oauth/**`, `packages/server/src/routes/oauth-callback.ts`, each with a test

## Do not change

- The paths under `protect`; the other files of `packages/server/test/isolation/` except `world.ts` where a case needs a seed.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/oauth.test.ts` passes, with the 20 cases written `it('TOAU attack <n>: …'`
- the report holds the 20 lines of the mutation script, each `failed`, and `git diff packages/server/src` shows only intended repairs
- `node tools/checks/findings.mjs --schema` and `pnpm check:selftest` exit 0 (the gate also runs `pnpm kpi:k1 --gate`; you need not; K2 is run by TOAUS11)

## Out of scope

- New features; the independent review (TOAUS10); acceptance (TOAUS11).
