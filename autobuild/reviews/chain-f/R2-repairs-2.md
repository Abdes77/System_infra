# Review R2: chain F's repairs 2 (seats, CSV, amounts, script sandbox)

Independent review of `claude/chain-f-repairs-2` at `9ba12ae6d` against `origin/main` `fccd63fb6`
(`git diff origin/main...HEAD`, 29 files). The reviewer did not see the work being made and judged
from the code, not from the commit messages. Sign-in is touched, so this is the review
`docs/REQUIREMENTS.md` section 12 asks for. The checkout `/home/user/rev2` was changed only to plant
faults and was restored after each finished run; nothing was committed or pushed. The checkout
was removed by the coordinator, too early, while the third fault run waited for the shared lock; it
was put back at the same head and the five faults lost then were run in a second part (faults 9 to
13 of section 5). At the end `git status` of the checkout is clean.
Test runs went through the shared lock, single files, against the shared test database (the branch
has no migration). Throw-away scripts are in `/tmp/claude-0/s/418002599696/scratchpad/r/`.

## Verdict: APPROVED

Nothing in the diff must change before it ships. The four repairs do what they say, each is held by
at least one test that turned red when the repair was taken out (thirteen faults planted, twelve red;
one more red only in a test this review adds), no test was removed or loosened, no limit was
raised and no frozen file was touched. Six findings follow, none of them introduced by the branch
and none of them lets one tenant reach another: two medium (R2-1, R2-2) that should get tracks of
their own, four low.

| # | Severity | Where | In one line |
| --- | --- | --- | --- |
| R2-1 | medium (on main too) | `packages/server/src/billing/change.ts:128` | Lowering the paid seats counts without the seat lock: an invitation and its acceptance during the call to Stripe leave more members than seats paid. |
| R2-2 | medium (on main too) | `packages/script-sdk/runtime/core.mjs`, `finally` of `runText` | The runtime hands the platform's unguarded `fetch` to a setter the script put on `globalThis.fetch`; proven. |
| R2-3 | low, answer to the open question | `packages/script-sdk/runtime/worker.mjs`, `tools/script-sandbox/cloudflare/dispatch.mjs` | A later run in a reused isolate is seen by state an earlier run left; it is always the same script version, so the same tenant. Nothing outside the database ties a deployment to its tenant. |
| R2-4 | low | `packages/blocks/src/fields/format.ts:41` | `2,500` is now refused where a comma is the decimal sign by habit (Tunisian dinar); `2.500` typed with a point between thousands is still read as 2.5. |
| R2-5 | low | `packages/server/src/sso/membership.ts:95`, `auth/seats.ts:80` | "Holds an open invitation" is read before the lock; an invitation revoked in between lets open invitations plus members pass the limit by one. Members never pass it. |
| R2-6 | low | tests | Two gaps: no test writes a log line after the script replaced `JSON.stringify` (planted fault 2 stayed green); the directory (SCIM) has no test of its own at one moment (fault 9 stayed green there; the test is written, section 5). |

## 1. Seats

**What the code does.** Every row of `auth.member` and every invitation of `members.invite` that the
client instance writes goes through `create` of `adapter-functions.ts`. When a rule is set for it
(`seats.ts`), the adapter takes `pg_advisory_xact_lock(hashtextextended('auth.seats:' || tenant))`,
counts with the functions of migration 0107/0126 as separate statements, and inserts, in one
transaction (its own, or the library's when the library opened one). The rule for a membership is
set by the library's `membershipLimit` call, which `acceptInvitation` and `addMember` both always
make (read in `better-auth` 1.7.29, `crud-invites.mjs` and `crud-members.mjs`); a call outside a
scope throws instead of writing unchecked, and a rule of another tenant throws.

**Ways in, one by one.**

- Invite: `used + 1 > seats` and the 50 a day, under the lock. Red without it (fault 8).
- Accept: `members >= limit` under the lock in the library's transaction. Red without it (fault 8).
- First single sign-on and the directory (create and reactivate both end in `provisionUser`):
  `members >= limit`, then members plus open invitations against the limit `requireSeat` read. Red
  without the open invitations for single sign-on (fault 9) and without the rule (fault 13). The
  directory takes the same step and the step is right, but no test of the branch sees it: with
  fault 9 `scim/harden.test.ts` and `scim/deprovision.test.ts` stayed green. The test that was
  missing is written (R2-6, section 5): green on the branch, red with fault 9.
- Role change: takes no seat; `auth_member_count` counts every member row whatever the roles.
- Un-suspend: the product has no suspended member; a person the directory deactivated loses the
  row and comes back through `provisionUser`.
- Provisioning the owner, staff restore of a tenant: no limit by design; not ways in for a stranger.
- **Lowering the seats (R2-1).** `checkPlanChange` reads `seatsInUse()` and compares, then
  `applyPlanChange` calls Stripe and only afterwards stores the lower number. Neither takes the
  lock nor counts again. Scenario: 10 seats paid, 5 used; the owner asks for 5 seats; while Stripe
  answers, an administrator invites five people who accept at once (limit still 10). Result: 10
  members on 5 paid seats. It needs the tenant's own administrator and scripted timing, and costs
  revenue only. By the comment at `applyPlanChange`, only this process's cached tenant states are
  dropped after the change, so other processes may invite against the old number a little longer.
  Smallest repair: where the lower number is stored, take the same lock, count again,
  and put the subscription back (or refuse before Stripe under the lock held on a connection of its
  own) when the count is above the new number.

**The lock.** Each transaction that takes it takes it first and holds it for a count and one insert
(on acceptance also one update of the person's own session row); none of them takes another
advisory lock or waits for a second connection while holding it, so no cycle with the other locks
of the code base (all have other key texts) and no wait for the pool of four. The limit is read
before the transaction for that reason. Requests that reach the lock are bounded: a full workspace
is refused before it (the library's count, `requireSeat`, the look in `members.invite`), an
invitation needs `manageMembers` and stops at 50 a day, an acceptance needs an invitation, a first
sign-on a valid assertion. A stranger cannot hold it. One tenant can make three of the four
connections wait for a few milliseconds, as any burst of sign-in work does. Not bounded: the lock
wait has no `lock_timeout`; a holder whose connection hangs keeps the tenant's waiters until the
connection dies (low, as every other advisory lock of the code base).

**A failure after the library's own writes.** Acceptance: the library marks the invitation
`accepted` outside the transaction, then opens one for the member and the session; when the rule
refuses (or anything else throws) the transaction rolls back and the library's own `catch` puts the
invitation back to `pending`. The test "the others keep their invitation" holds it. A process that
dies between the two leaves an accepted invitation without a member, as on main. Invitation: the
only write is the insert itself. Single sign-on: the roles are written before the membership on
purpose (comment in `ensureMembership`); a refused person keeps role rows without a membership, as
on main. Single sign-on and the directory clear such rows before they give roles; whether an
accepted invitation does was not checked.

**What a refusal tells.** Nothing new. `members.invite` answers `SEAT_LIMIT {used, limit}` to a
member who may manage members and sees both numbers in `members.list`; acceptance answers the
library's own `ORGANIZATION_MEMBERSHIP_LIMIT_REACHED`, the same body as its count before the lock;
single sign-on `seat_limit` and SCIM the one 403 text, both as before.

**What stays, as the branch itself records** (`docs/DECISIONS.md`): between the library's
`accepted` and its member row an invitation can be made that counts one seat too few. Confirmed,
and R2-5 is a second pair of the same kind that the record does not name: `asked.invited` is read
in `requireSeat` before the lock. Smallest repair for R2-5: let the rule ask "does this person hold
an open invitation" through the transaction, beside `counts.open()`.

## 2. CSV

- `restore(neutralise(t)) === t` for every text: checked by exhaustion for all 1,948,717 texts of
  up to six characters over `' = - ; tab LF CR " a space ,` (0 differences), and argued: an
  apostrophe is inserted only where the next characters are `'*` and a sign and the one before is
  not `'`; `restore` removes exactly an apostrophe in that place.
- No cell starts a formula: in the same exhaustion no piece after a split at `;`, tab, CR or LF
  begins (after its opening quotes) with `= + - @`, and no text begins with tab or CR. A text that
  begins with `"=` is left alone and is safe: the writer doubles and wraps the quote, and a cell at
  the start of a field is read as quoted by every program; between two of our cells there is
  always our comma. Both expressions run in linear time (200,000 quotes or apostrophes: under 10 ms).
- Import of our own export: all three places that read a cell (`csv-import.ts` 285, 379, 726) call
  `restore` before they parse or split, and the lists are joined before `neutralise`, so a list
  item that begins with a sign comes back too. Numbers, booleans, money amounts and ids are written
  without the apostrophe and are unchanged by `restore`.
- Kept as before, not findings: a file somebody else wrote loses an apostrophe in front of a sign
  after `;`, tab or a line break as well as at the start (the price of the wider rule); a sign
  after leading spaces is not guarded (no program named runs it). Not opened in a real Excel,
  LibreOffice or Google Sheets (none on the machine): judged from how they split and unquote.

## 3. Amounts

`majorToMinor` now answers `NaN` for `^-?[1-9]\d{0,2},\d{3}$` before anything else. For currencies
with 0 or 2 minor digits such a text was refused already (three decimals), so only the seven
currencies with three or four digits change. `2,5`, `0,500`, `1234,500`, `2.5`, `2.500` are read
as before. No wrong amount is newly taken.

R2-4, both halves by the product's own choice ("the point is the decimal one always"), recorded
here because the question was asked per language: (a) in Tunisia amounts are written `2,500` with
all three millimes; every such amount under a million is now refused and must be typed `2.500`;
(b) a person who separates thousands with a point (German, Spanish, Italian, Dutch, Turkish) and
types `2.500` in KWD, BHD, OMR, JOD or TND still stores 2.5 where 2500 was meant, the mirror of the
repaired case. Smallest repair for both: give `majorToMinor` the language's decimal sign
(`Intl.NumberFormat(lang).formatToParts`) from its three callers and refuse only the reading that
language does not have. Unchanged and not new: digits other than 0-9 and any grouping are refused.

## 4. Script sandbox

**Forging.** In the Worker entry the answer now leaves `runText` as text built from primitives with
`JSON.stringify` taken at load, on objects without a prototype, handed over by a call; the response
carries an own `then` of `undefined`. Tried against it: `toJSON` and `then` on prototypes, replaced
`Promise.prototype.then` with a changed `constructor`, setters on array indexes, replaced `JSON`,
`Array.prototype.map/join`, `Object.*`. None changes the answer; the worst a script gets is its own
run reported as `crashed`. Dynamic import of `worker.mjs` (whose default export is a mutable
object) is refused by the compiler (`dynamic_import`). Outside the process, `claims.ts` holds logs
(200 lines, 2 kB, 16 kB), `calls` (at most the limit), output (1 MB), error code and text, and drops
an error beside `ok`; the dispatch Worker passes on no time, no CPU figure and no `timeout` from the
user Worker; the adapter caps the answer it reads. So: time and `timeout` cannot be forged; `ok` or
`error`, the logs and a `calls` below the truth still can, by a script that controls its process
(a later run of a patched isolate, or locally `process.stdout`). The branch says so at `RunResult`
and in `docs/ARCHITECTURE.md`. The true count of calls and the use of the run token must therefore
be kept where the token is checked (design part 19, section 5 case 7); that code is not built.

**R2-3, the open question: a reused isolate.**

- Is it so? Yes, proven with the runtime files of this head, two requests through `worker.mjs` in
  one process (`scratchpad/r/iso/`): the second run's code read the first run's input from module
  state, and a `String` the first run had replaced was handed the second run's token inside
  `createCtx` before the script was called. It needs no trick at all: the module is loaded once per
  isolate, so anything a run keeps in a variable is there for the next. An earlier run that is
  still alive past its wall clock and the grace shares the same globals.
- Can the later run be another tenant's? Not as built. A user Worker is one script version
  (`deploymentName`, `erp-s-<version id>`); a version belongs to one tenant
  (`platform.script_versions.tenant_id`), and `platform_api.script_run_target` answers a deployment
  name only for a version of the tenant it was asked for (migration 1901). So the later run is the
  same code, for the same tenant, under the same role. What crosses is only between runs of one
  script: a run started as a test (read-only) leaves state that a live run meets, and an input
  given by one caller can be shown to the next caller of the same script.
- What does the token allow? By design, the tenant's `/api/v1` and connector calls as the
  version's role, for 60 seconds and no longer than its run, read-only for a test run. The earlier
  run gains nothing from it that the later run, the same code, is not handed anyway. Today it
  allows nothing: no code in `packages/*/src` mints or checks an `erps1_` token, and nothing
  outside `packages/script-sandbox` calls a sandbox (track T19C is not built).
- On main as well? Yes, unchanged: main loads the script the same way and has the same globals.
- Smallest repair. None is needed for tenant isolation. Two things keep it so when T19C is built:
  (1) the rule "one deployment, one tenant" lives only in the database function; make it a property
  of the door by putting the tenant's 32 hex digits into the deployment name and letting
  `dispatch.mjs` refuse a run whose token (`erps1_<tenant>_…`) names another tenant than the name
  (a comparison of two substrings, outside the script's reach); (2) write at `ctx` in the SDK's
  documentation that module state outlives a run, so no script keeps one caller's data in it.
  Fresh isolates per run cannot be asked of Workers for Platforms.

**R2-2, the unguarded `fetch` (proven, same script folder).** At the end of a run `runText` does
`if (globalThis.fetch === guard) globalThis.fetch = previousFetch`. A script that turned
`globalThis.fetch` into an accessor whose getter answers the guard receives `previousFetch`, the
platform's own `fetch`, in its setter. In the run, the second request then called it: the request
left the runtime for another origin and the answer said `"calls":0`. The origin check and the call
count of `core.mjs` (one of the things design part 19 asks the reviewer to examine) are gone for
every later run of that isolate; in the first run the setter itself can already send. What still
stands on Cloudflare is the outbound Worker (only the run's API host) and the `subRequests` limit,
both outside the script, both marked "not verified" against Cloudflare in `dispatch.mjs`. On main
the line is the same. Smallest repair: never write the platform's `fetch` back. The run sends
through `nativeFetch` taken at load, so the `finally` can leave the closed guard in place (it
refuses every call) and drop `previousFetch`; add the accessor script to `entries.test.ts`.

## 5. Tests

**Planted faults** (each in the product code of `/home/user/rev2`, then restored):

| # | Fault | Test that turned red |
| --- | --- | --- |
| 1 | `worker.mjs`: the response without its own `then` | red: `entries.test.ts`, "answers the real result when the script replaces then on Object.prototype" |
| 2 | `core.mjs`: a log line written with the global `JSON.stringify` | **green** (R2-6): the forging scripts log before they replace it |
| 3 | `claims.ts`: `calls` not held to the run's limit | red together with 4: `cloudflare.test.ts` "keeps its own limits for logs, calls and texts the script may have written", `local.test.ts` "keeps its own limits for an answer the script wrote itself" |
| 4 | `claims.ts`: an error code beside `ok` passes | red together with 3 (the single runs were lost with the checkout) |
| 5 | `dispatch.mjs`: any status and the user Worker's `cpuMs`/`wallMs` passed on | red: `dispatch.test.ts`, "passes on only what a run answers, never a measure the script claims" |
| 6 | `format.ts`: the line that refuses `2,500` removed | red: `money-text.test.ts`, six "refuses a comma that may separate thousands in …" and "is incomplete while it has two readings" |
| 7 | `csv-import.ts`: the line feed taken out of the separators of `FORMULA_START` | red: `csv-formulas.test.ts`, four tests ("Acme\n=1+1;x" split at ";", "Acme\r\n-1+1\tx" split at tab, both property tests) |
| 8 | `adapter-functions.ts`: the row written without `holdSeats` | red: `members-seats-race.test.ts`, all three (12 of 12 invited where 2 seats were free; 8 of 8 on the day's number; 9 members where 3 were allowed) |

Faults 1 to 6 ran in one run, 7 and 8 in a second; the tests named are the only ones that failed
(11 of 168, 7 of 13). All suites passed unchanged before the first plant (168 of 168 for the five
files of faults 1 to 6); the three server files were not run unchanged by the reviewer.
That first unchanged run went without the shared lock, by mistake: the reviewer took the five files
for database-free, and the global setup of vitest does touch the database (it applied no migration).

Second part, after the checkout was put back (three runs under the lock; 9 with 10, 11 alone, 12
with 13):

| # | Fault | Test that turned red |
| --- | --- | --- |
| 9 | `seats.ts`: the open invitations dropped from the rule of a membership (`asked` ignored) | red: `sso/session.test.ts`, "sign-ons at one moment take the one free seat once, open invitations counted" (4 added where 1 was allowed). **Green for the directory**: all of `scim/harden.test.ts` and `scim/deprovision.test.ts` passed |
| 10 | `csv-import.ts`: `restore` put back to the old rule (first character only) | red: `csv-formulas.test.ts`, 9 tests, among them "keeps an apostrophe a person wrote" and "is read back as it was" |
| 11 | `seats.ts`: the advisory lock removed, the counts kept | red: `members-seats-race.test.ts`, 2 of 3 (4 members where 3 were allowed; 3 invitations where 2 were left of the day). "gives out the free seats and no more" passed in this run: without the lock the outcome is a matter of timing |
| 12 | `members.ts`: the day's number dropped from the rule of `inviteMember` | red: `members-seats-race.test.ts`, "keeps the number of invitations a day" (8 of 8) |
| 13 | `instance.ts`: `limitMembers` removed from `membershipLimit` | red: `members-seats-race.test.ts`, "takes as many members as the limit allows" (9 members where 3 were allowed), and the single sign-on test of fault 9 |

**The missing test, written.** `/tmp/claude-0/s/418002599696/scratchpad/r/scim-seats-race.test.ts`
(meant for `packages/server/test/scim/`): one open invitation, the seat limit one above the seats
in use, four `POST /Users` of different people at once; it expects one 201 and three 403. Run in
the checkout under a throw-away name and removed again: green on the branch, red with fault 9
(`[201, 201, 403, 403]`). The branch should take it in; the product code needs no change for it.

Faults 3 and 4 were not run singly. The fault scripts are kept in the scratch folder (`E1.py`,
`E2.py`, `E3.py`, `B1b.py`).

**Removed or loosened.** `git diff origin/main...HEAD` over all test files has no removed line; no
file was deleted; no vitest, Playwright or check configuration changed; no limit constant was
raised (the branch adds refusals only). No file under `packages/*/test/contract` or
`docs/contracts`, and neither manifest, is in the diff. `node tools/checks/frozen.mjs` exits 0
("54 frozen files match the manifest").

**`node tools/checks/frozen.mjs --reviewed` exits 0** ("54 frozen files match the manifest and are
reviewed"). In the first part it exited 1 with 32 lines "no merge commit holds …", for main and the
branch alike, because the repository on this machine was a shallow clone then; with the full
history it has nothing to object to.

## 6. Not looked at

- No real Excel, LibreOffice or Google Sheets, and no real Cloudflare: the outbound Worker, the
  `subRequests` limit and whether `WebSocket` or sockets pass the outbound Worker were not tried.
- `pnpm verify` and the browser suites were not run (shared machine); only the files named above.
- D2 and D3 of the same reviews (reverted on this branch, chain E's track TINB4).
- The local stand-in beyond its answer path: it is refused at start-up in production.
- The billing change beyond the lines cited in R2-1; the staff restore of a tenant.
- The texts of `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` were compared with the code for the
  claims cited here only.
