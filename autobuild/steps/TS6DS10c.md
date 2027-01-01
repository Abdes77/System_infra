# TS6DS10c · What a request answers while its workspace moves: sign-in and reads that write

Group 2. No move runs here: every case sets the hosting state of its own tenant.

## Outcome

A person whose workspace is being moved gets `TENANT_MOVING` (503, `Retry-After: 30`) with nothing half done, or a
right answer; never a bare 500 (Q30.56, Q30.61; TS6A-F10, F3 and F4 in `autobuild/FINDINGS.md`).

**Helper.** `assertTenantWritable(db, actor)` in `packages/server/src/hosting/writable.ts`: a `commitChange` that
ends itself in `validate` with a private error, so `hosting.enter` has decided and nothing is written (the
pattern: `closeConversation` in `ai/conversations.ts`). Refused, it throws the refusal of `@erp/db`.

**Sign-in** (`packages/server/src/auth/`).
- Before a code, password or second factor reaches the library on a tenant's host, the router reads once what the
  session hook will read there: the tenant's policy (`policyOf`) and, with `signin.network`, its network list. A
  refusal of the tenant's database (`incoming`, `moved` without a new route, `restored`) answers `TENANT_MOVING`
  there: **no code is used up**, no wrong password is counted, and the answer and its time are the same for known and
  unknown addresses. Today `methodOpen` skips that read while only the emailed code is deployed, and the hook
  (`signin-hooks.ts`, step 4, lines 338 to 350) then fails after the code is spent. `networkGate` already reads the
  list before the library, but its cache may end in between.
- The hook of main already makes its reads (features, policy, network list) inside `noting`; what is missing is that
  `noting` in `unavailable.ts` notes a hosting refusal (`hostingRefusal`) as it notes a lost connection: a call that
  changed nothing answers `TENANT_MOVING`; one that had changed something keeps the reported 500, as after a used-up
  code.
- `read_only`: signing in works, for a session is a platform row and the reads are served. The hand-off keeps its
  rule (`afterSpent`).
- **Member changes the library makes first** (accepting an invitation, leaving, `members.invite`,
  `members.revokeInvitation`): the library changes the sign-in rows and only then `recordChange` writes the
  tenant's audit row, which `read_only` refuses: the change is made, unrecorded, and the answer is a 500. They ask
  `assertTenantWritable` before the library is called. `grep -rn "recordChange" packages/server/src` lists
  them all (`auth/instance.ts` lines 719 to 913, `procedures/members.ts`, `scim/provision.ts`); `members.remove` and
  `setRoles` write to the tenant first and need nothing, which the changed `procedures/members.ts` must still show.
- **Single sign-on and the directory feed add and remove members too** (`addMembership` and `ensureMembership` in
  `sso/membership.ts`, `scim/provision.ts`, `scim/mapping.ts`): where a path can reach the library's membership change
  before any write to the tenant, it asks `assertTenantWritable` first.
- **The other ways in** answer `TENANT_MOVING` already; this step proves that nothing one-time is lost.
  `routes/sso.ts`: an assertion (`sso/replay.ts`) and a link code (`sso/identity.ts`) are spent in the tenant's
  database, so a refused try leaves them usable. `routes/scim.ts`: 503 with `Retry-After`, nothing half made.
  `api-keys/stage.ts`: a good key is never called bad. Cases that exist (`test/sso/entry.test.ts`, "a workspace on the
  move"; `test/api-keys/unavailable.test.ts`) are named in the report, not written again.

**Reads that also write, in `read_only`.** Decided:

| Read | Answer |
| --- | --- |
| `records.exportCsv`, the audit export (`routes/audit-export.ts`) | `TENANT_MOVING`, before a byte of the file leaves: an export that is not recorded is not given. As built; this step adds the cases |
| `dataSources.rows` | rows kept in memory are answered. Otherwise `assertTenantWritable` before the outside system is called (`load` in `procedures/data-sources.ts`): `TENANT_MOVING`, no call made, none counted; today the call is made and counted, and then its record is refused |
| `ai.conversationGet`, `ai.conversationList` | answered; a conversation whose access changed is shown as closed and is written closed by the next read after the move (`closeQuietly`). As built; a case |
| `ai.converse` (it writes the answer afterwards) | `assertTenantWritable` before the model is asked: `TENANT_MOVING`, no tokens spent, the daily count unchanged; it also writes proposals (`tenant.ai_proposals`), covered by the same question. If the window opens while the model answers, the answer is lost and the same `messageId` may be asked again |
| `ai.ask` | answered; it writes nothing in the tenant's database |

## Read

- `packages/server/src/auth/{router,unavailable,signin-hooks,changes}.ts`, `instance.ts` lines 700 to 930;
  `packages/server/src/middleware/{network,hosting}.ts`, `network-policy.ts`
- `packages/server/src/procedures/{data-sources,ai,members}.ts`, `csv.ts` lines 300 to 350 (`exportCsv`)
- `packages/server/src/sso/{membership,replay,identity}.ts`, `packages/server/src/scim/{provision,mapping}.ts`,
  `packages/server/src/routes/{sso,scim}.ts`, `packages/server/src/api-keys/stage.ts` (where each first writes)
- `packages/server/test/request-path/tenant-moving.test.ts` (the pattern),
  `packages/server/test/auth/signin-policy.test.ts`, `packages/server/test/network/`

## Owns

- the files named under "Outcome"; `packages/server/src/hosting/writable.ts`;
  `packages/server/test/hosting/{signin-moving,read-only-reads}.test.ts`; `packages/server/test/auth/census.json`
  only if its own test asks

## Interfaces

- Provides `assertTenantWritable`; TS6DS10d and TS6DS12 use the answers of the table.

## Done when

- `pnpm test packages/server/test/hosting packages/server/test/auth packages/server/test/network
  packages/server/test/request-path packages/server/test/ai packages/server/test/datasources
  packages/server/test/procedures packages/server/test/csv packages/server/test/sso packages/server/test/scim
  packages/server/test/api-keys` passes; no case over 5 s:
  - the right code, a wrong code and an unknown address in `incoming`, `moved` and `restored`, with
    `signin.policy` on and only the emailed code deployed: `TENANT_MOVING` with `Retry-After`, not reported, equal
    answers; **the same code signs in once the tenant is `active`**. The report shows this case red before the
    repair; the same with `signin.network` and a list, with the list's cache empty, and for a password
  - `read_only`: a sign-in works; each member change of the list answers `TENANT_MOVING` and leaves no row changed
  - single sign-on (SAML, OIDC, a link code) and the directory feed (a new person, a removed one, a group) in
    `read_only` and `incoming`: `TENANT_MOVING`, no session, no membership and no audit row missing for one; the same
    code, and the same assertion while it is valid, work once the tenant is `active`; an API key likewise
  - a case per row of the table: status, what was called outside (0 calls), what was counted, what was written
  - the refusals of an active tenant (a wrong code, an address outside the list) are as before
- `pnpm kpi:k1 --gate` exits 0
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- The portal's sign-in (it answers `TENANT_MOVING` already); jobs (TS6DS07e); a real move (TS6DS10d).

## Rules of every step of this plan

- Orders of 25 December 2026. (679) No `URL.canParse` in code you add or change: `new URL` in a try. (685) The repository is
  public: a fault of sign-in, permissions, isolation or money that is not yet repaired in `main` is written in reports,
  documents and commits only as number, area, severity and who repairs it, never with the steps to use it. (684) A new job
  names what it does in an account that does not pay (`account: 'waits' | 'drops' | 'records'` of `defineJob`) if that field
  exists; if not, its report says the wanted value.
- Known red in `main`, not this track's (run that file once more alone, name both results, weaken nothing):
  `records/test/totals-tenant-parallel`, `records/test/rollup/store-answer`, `records/test/owner/stored-totals`,
  `server/test/billing-stage/states`, `intake/test/plan-size`, `server/test/isolation/resolved-cache` (set-up),
  `export-delete.test.ts` and `isolation/cross-cutting.test.ts` (sign-in cases at 5,000 ms), KINB9,
  `ads-text/test/hardening`, `server/test/knowledge/profile`, `tools/db/prune-test-tenants` (120 s),
  `server-admin/test/plans/billing-policies`, `server/test/isolation/experiments.test.ts` (TAB1 attack 6),
  `server/test/assistant-files/readers.test.ts` (2 s), `server-admin/test/restore/import-schedules.test.ts` (A10),
  `server/test/isolation/schedule.test.ts` (TSCH2 attack 13).
- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database.
- Run tests only as `pnpm test <path>` from the repository root: vitest started inside a package folder leaves
  files behind that break lint.
- After your last change, one full `pnpm verify` to its end (about 2,300 s since main was merged), in the background
  with a timeout of 3,600 s (3600000 ms), and wait for it. It contains typecheck, lint, check and all tests: after it
  passed, run none of them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line,
  and below it `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If
  tests fail that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red
  twice is `STATUS: BLOCKED`.
- Run on their own, the independent checks go at the same time in one call (`pnpm typecheck`, `pnpm lint`, `pnpm
  check`; read each exit code). Two vitest processes never run at once: a full verify, `pnpm test` and `pnpm kpi:k1`
  each are one.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was
  checked. One who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit
  0` alone on its line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- No new screen and no new browser test: this track's two screens were put off before 23 December 2026 and are built
  by part 59 (TUI20, TUI24).
- Every `postgres(` call names `types: JSON_TYPES` (`packages/db/src/json-types.ts`; the check `json-types`; `connect`
  of `migrate.ts` has them). A JSON text given for `$n::jsonb` is stored as the document: encode once, and a test reads
  `jsonb_typeof`. Every `fc.assert` of an async property is awaited.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track
  TS6D`.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.

## For the reviewer

Fable, high: sign-in is touched. Check that no request reaches the library that did not before, that a refusal says
nothing about an address, spends nothing and opens nothing, that the network list is still asked for every sign-in
(single sign-on too), and that a failed read never lets a person in. **If the account's Fable usage is 70 % or more**,
an Opus high review covers these points and runs the cases of `packages/server/test/{auth,network,sso,scim}` against
the diff; the orchestrator then adds the line to `autobuild/FABLE_OWED.md`.
