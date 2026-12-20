# TOAUS10 · Independent review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` and repairs what it
finds, so the track's changes to tenant isolation, a sign-in-like flow and token handling have
their independent review (`docs/REQUIREMENTS.md` section 12) before the merge. You are that agent:
you start fresh, with this brief only. This review would have run on Fable; under the owner's rule
of 9 December 2026 (`autobuild/CHAIN.md`, "Fable reviews wait for the owner") it runs on Opus at
high and a Fable pass is owed.

Before your own reading, spot-check TOAUS09's attack cases: choose three cases of
`packages/server/test/isolation/oauth.test.ts` yourself — one about the state, one about tokens,
one about the redirect — and prove each with one scratch script outside the repository (back up
the guarded file, remove the guarding line, run the file with `-t 'TOAU attack <n>:'`, restore
with `cp`, print one line per case). A case that still passes is a finding: make it assert what
its title says. No test waits for a real timeout or sleeps.

Then examine, in this order, each with its code path:

1. The state (`packages/db/migrations/platform/3741_oauth_states.sql`,
   `packages/server/src/connectors/oauth/{state,start,callback}.ts`): 32 random bytes, only the
   SHA-256 stored, peek consumes nothing and neither peek nor take answers for a tenant that is
   not active, one take under a race, 10 minutes, the tenant only from
   the row, the per-tenant limit.
2. PKCE (`oauth/pkce.ts`, `oauth/flow.ts`): S256 only, the verifier sealed for its own state hash
   and never in an answer, a URL, a row in clear or a log.
3. The redirects (`packages/server/src/routes/oauth-callback.ts`): the callback forwards only to
   a host of the state's tenant (the sealed host only when `resolveWorkspace` still names that
   tenant), the finish only to its own host; no open redirect through any parameter or header; a
   vendor's text never reflected; every answer of both hops (each `400` and `302`) carries
   `Referrer-Policy: no-referrer` and `Cache-Control: no-store`, and neither logs the query
   string (state, code).
4. The session binding decided by the plan review (RFC 6749 §10.12; `autobuild/SPEC.md`
   "Decisions taken by default"; DECISIONS line of TOAUS05): check, do not redesign — the finish
   takes the state only for the starter's own signed-in session, with the grant, on an active
   workspace whose stage allows changes; every refusal before the take leaves the state; nothing
   on the app host can complete a flow.
5. Token handling (`oauth/store.ts`, `oauth/refresh.ts`, `oauth/revoke.ts`,
   `packages/server/src/connectors/call.ts`, `store.ts`): tokens only in the box sealed for the
   row's `boxOwner`; the lease; a stale update cannot write old tokens back; the refresh token
   never handed to the gate; no transaction open during a vendor call.
6. The schedule (`packages/server/src/jobs/connections-oauth-refresh.ts`): its own tenant only,
   bounded, failed connections skipped, notification only to administrators and only once.
7. The registry member (`packages/server/src/connectors/registry.ts`): every URL a token or the
   client secret can go to is a fixed host of the connector; the reserved names.
8. Secrets anywhere: no token, code, verifier, client secret or vendor text in an answer, an
   audit row, an outbox payload, an error, a job failure, a notification or a log line.
9. Duplicates: any code that repeats what main already had (builder rule 15) is a MUST: replace
   it with the existing code.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair here goes to `docs/security/findings.json` (format of
`docs/HOWTO.md` "Close a security finding"; `"step": "open"` with a reason naming its
`docs/HUMAN_TODO.md` item), with one item in `docs/HUMAN_TODO.md` and
`node tools/checks/findings.mjs --report --write` run afterwards. Each finding you repair is
recorded with `"step": "TOAUS10"` and `closedBy` naming the test file that contains its id, and
`docs/security/findings.lock.json` gets the same step. Problems outside this track go into your
report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7). Finally
append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TOAU | TOAUS10 | independent whole-track review (state, PKCE, redirect, token handling, refresh races) done on Opus at high; Fable second look owed | autobuild/archive/TOAU/FABLE_OWED.md |`.

## Read

- `autobuild/SPEC.md` (all of it is short); `docs/design/part-37.md` M2 and section 5
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/connectors/**`, `packages/server/src/routes/oauth-callback.ts`,
  `packages/server/src/jobs/connections-oauth-refresh.ts`, `packages/db/migrations/**/374*` (only
  as a new additive migration `3742_…` or `3743_…`, never an edit of an applied file), with tests
  under `packages/server/test/**`, `packages/db/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only
  through `node tools/checks/findings.mjs --report --write`), `docs/HUMAN_TODO.md` (one item per open finding)

## Do not change

- The paths under `protect`; the attack cases of TOAUS09 (add cases, never loosen one).

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TOAUS10`, `--schema` and `--report` exit 0
- `pnpm test packages/server/test/isolation/oauth.test.ts packages/server/test/connectors` passes
- (the gate also runs `pnpm kpi:k1 --gate`; you need not)
- `autobuild/FABLE_OWED.md` has the TOAUS10 row
- your report has exactly this shape: a heading per point, `## 1. State` … `## 9. Duplicates`
  (one per point above, numbered, with what you checked and found), then `## Spot-check` (the
  three script lines), then a line `For the chain session:` (followed by the items, or "none")
- if you added a migration: `pnpm db:migrate --target test && pnpm check:migrations` pass

## Out of scope

- New features; style changes; the acceptance run (TOAUS11).

## For the reviewer (a fresh agent; scope: this step's own diff)

Review only the repairs this step made (its diff since TOAUS09's commit): each is correct, has a
test that fails without it, weakens no earlier test, and every finding entry is honest. Do not
read `autobuild/reports/TOAUS10.md` before you have formed your own findings.
