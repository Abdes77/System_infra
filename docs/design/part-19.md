# Design of part 19: staff scripts and the staff workspace (F18)


> **Correction (owner, 9 December 2026).** The owner's staff need no customer permission to
> enter a workspace: the time-limited grant with a reason and every approval step described in
> this design are dropped. Every staff access is recorded in the tenant's audit log and the
> tenant's admins are told. See the current `autobuild/archive/T12G/SPEC.md` and
> `autobuild/specs/T12H/SPEC.md` (and, for part 19, the `memberId` in place of a grant in
> `autobuild/archive/T19A`, `T19B`, `T19C`), which win over the sections of this design that
> describe grants.

Part 19 of `docs/plan/BUILD_ORDER.md`: work group F18 of `docs/plan/ROADMAP.md` (staff scripts,
the staff-only workspace, and a console layout per staff role). Decision records: 018 (the
sandbox), 011 (the admin boundary, the third app), 012 (whose rights a script uses, the
delegation rule), 025 (the gate for outgoing calls), 009 (draft, publish, rollback), 016 (jobs).
Requirement ids `Q19.<n>`. Migrations and online steps: block `1900` to `1999`. The code was read
on `claude/final-build` (the MVP plus track T00); the designs of parts 2, 4, 5, 8, 9, 11, 12, 20
and 34 were read for what they build first.

| Track | Holds | Needs | Steps | Migrations | Spec |
| --- | --- | --- | ---: | --- | --- |
| T19A | The sandbox adapter and its local stand-in, the script runtime and SDK, the compiler, the Cloudflare worker sources, the script tables and their two platform functions | none (starts today) | 13 | platform `1900`, `1901`; tenant `1910` | `autobuild/archive/T19A/SPEC.md` |
| T19B | The staff side of scripts: authoring, versions, approval and step-up, activation by the script tick, kill switches, the tenant switch, the staff screens | T19A, T12H, T08A, T08C | 14 | none | `autobuild/specs/T19B/SPEC.md` |
| T19C | Running scripts in the tenant: the run token, `runScript`, connector calls from scripts, the workflow step and the data source kind, test runs, the tenant's Scripts page, meters, cleanup | T19B, T08E, T09A, T09F | 15 | none | `autobuild/specs/T19C/SPEC.md` |
| T19S | The console layout per staff role: staff block types, the host hook, the console document with draft, publish and rollback, the console editor, every console screen rebuilt as a block | T19B, T12I, T06B, T09A, T09C | 16 | platform `1940` | `autobuild/specs/T19S/SPEC.md` |
| T19W | The staff workspace: the third app `apps/workspace` for tenant number one, its address, the split of `blocks-staff`, the first workspace block | T01A, T01C, T04 | 9 | none | `autobuild/archive/T19W/SPEC.md` |

Requirement ids per track: T19A `Q19.1` to `Q19.12`, T19B `Q19.20` to `Q19.34`, T19C `Q19.40`
to `Q19.56`, T19S `Q19.60` to `Q19.75`, T19W `Q19.80` to `Q19.88`. Repair numbers: T19A `1902`
to `1909` and `1911` to `1919`, T19B `1920` to `1929`, T19C `1930` to `1939`, T19S `1941` to
`1949`, T19W `1950` to `1959`. No online step in this part.

Words used below. A **script** is a small TypeScript program written by the owner's staff for
one tenant. A **version** is one saved text of a script; a published version never changes. The
**declared role** is the tenant role a script runs as. A **run** (an *invocation*) is one
execution of a version. The **sandbox** is the service where runs execute, outside the
platform's trust zone (decision 018: Cloudflare Workers for Platforms). The **stand-in** is a
local imitation of it for development and tests. A **run token** is the 60-second credential a
run uses to call the platform's public API. The **script tick** is the bounded staff-side pass
that does what needs a tenant database (activation, test runs, notices). **Cover**: a holder
covers a role when it holds every right the role gives (`coverIssues(holder, role)` is empty;
part 8 2.25, part 12 2.13). The **console** is the staff app at `admin.<domain>`; its **layout**
is the configuration document that says which navigation, pages and blocks each staff role sees.
The **workspace** is the third app: tenant number one's own app with its staff-only blocks.

## 1. What this part delivers, and what stays out

Staff can write a script for one tenant in the admin app, save versions, run a test against
that tenant's data read-only, and publish a version. Publishing needs the permission to publish
and a second staff member's approval; while only one person holds that permission, a fresh
authenticator code instead, and the publish is flagged for the independent review. A published
script runs in the sandbox, never inside the platform: it reaches the platform only through the
public API with a run token bound to one tenant, one run and the script's declared role, and
reaches outside systems only through the tenant's approved connections, which pass the gate of
part 8 with secrets the script never sees. The declared role can never exceed what the author
held in that tenant under an access grant, and a script's results reach only people and
workflows that themselves cover that role. Scripts are used as workflow steps and as data
sources; buttons, signed incoming calls and schedules reach them through workflows. Every run
is recorded in the tenant, with short-lived logs; the tenant's administrators see every script,
publish and run. Each script, each tenant and the tenant's contract switch (B6) can stop runs at
once. The staff console's screens become staff block types laid out by a console document,
so each staff role gets its own navigation, pages and home page through the shared builder,
draft, publish and rollback, while the staff API keeps checking each permission. Tenant number
one gets a third app at its own address, built from the client app plus staff-only block types
that never ship in the client app.

Out of this part: tenant-written scripts (`docs/REQUIREMENTS.md` section 4); AI drafting of
scripts (decision 018 allows it; F13 builds no script tool); scripts inside a save (decision
018: never); a script as a block type (only data sources, through blocks that exist); OAuth or
raw-socket access from scripts; per-script outside hosts that are not connections (2.5); a
passkey step-up (2.15); Cloudflare Dynamic Workers (decision 018, "when to revisit"); a business
module for the owner's company in the workspace beyond the first block (2.33); a configurable
sign-in page, account page, template editor or console editor (2.37).

## 2. Design decisions

Each entry: the fork, the choice, the reason, the rejected option.

### Tracks

**2.1 Five tracks; T19A starts today.** The sandbox adapter, the runtime file, the compiler and
the script tables need nothing that is not merged: two new packages, Cloudflare sources under
`tools/`, three migrations. The staff side (T19B) needs the world after part 12: staff permissions
as rows (T12A), access grants (T12G) and the ops role that alone reaches tenant databases from
the staff side (T12H); it needs part 8's connections (T08A) and `coverIssues` (T08C). Running
scripts (T19C) needs the workflow engine (T08E), the public API with its credential registry
(T09A) and the data source kinds (T09F). The console (T19S) needs every track that adds a console
screen, so that it converts each screen once. The workspace (T19W) is independent of scripts.
Rejected: one track (about 67 steps in a row behind the longest chain of part 12); a separate
"data" track (the tables are small and fit T19A, which starts today).

**2.2 T19B before T19C and T19S.** Runs need published versions; the staff side defines them.
Test runs are started from T19B's screen but executed by a handler T19C adds to T19B's tick
(`defineScriptOperation('test', …)`), so T19C adds no staff screen. T19S converts T19B's script
screens into blocks. With T19B first, T19C and T19S run side by side and touch different files.
Rejected: T19C first (no version could be published, so its acceptance would rest on rows
inserted by hand); T19S in parallel with T19B (each would rebuild the other's screens).

**2.3 T19W needs T01A, T01C and T04.** The workspace aliases its address to tenant number one's
host in the host stage that T01A rewrites (custom-domain safety, the tenant domain) and is only
for a tenant holding the feature `staff`, which T01C adds. It mounts the client app with an
injected block registry, in files part 4 rewrites (`apps/client/src/views/builder.tsx`,
`views/shell.tsx`, the runtime). Building it before them would rebuild the same files twice.

### The sandbox, the runtime and the compiler (T19A)

**2.4 Cloudflare Workers for Platforms, behind an adapter.** Decision 018 chose it and is not
decided again. `@erp/script-sandbox` exposes `ScriptSandbox` (`deploy`, `run`, `remove`) with two
implementations: `cloudflare` and the local stand-in. `sandboxFromEnv()` picks one from
`SCRIPT_SANDBOX` (`cloudflare` | `local`); unset gives the `unavailable` sandbox, whose runs fail
with `sandbox_unavailable` (fail closed). The vendor's API paths, binding names and limits in
4.1 are written from memory: the step that builds the adapter checks Cloudflare's documentation
if it can be reached, and otherwise keeps them and adds the line of section 8. Rejected:
Dynamic Workers (still beta in decision 018); Vercel Sandbox and in-process isolates (decision 018).

**2.5 A script calls nothing but the platform; outside systems through connections.** Decision
018 let the sandbox's outbound gate allow listed outside hosts and inject secrets there. That
needs a second home for tenant secrets at Cloudflare. Choice: the outbound Worker allows exactly
one host per run, the tenant's own API host; every outside call is the public procedure
`scriptApi.connector` (4.3), which calls `callConnector` of T08A with `source: 'script'`, so the
one gate of part 8 checks the address, injects the connection's secrets and records the call.
A version names the connections it may use by key; activation records each connection's host
(2.16), and a call through a connection whose host changed since is refused
(`connection_changed`). Decision 018's "allow-list of outside hosts" becomes this list of
connections; "attaching a secret" is adding a connection to it. Reason: decision 025 ("all
tenant-configured outbound calls leave through one gate"), secrets never leave the platform,
the roadmap's own line for F18 ("its outgoing calls pass the gate built with F8"). Rejected:
secrets copied into Cloudflare (a second store to protect and rotate); free outside hosts per
script (a call the tenant's connection list does not show).

**2.6 One runtime, used by both sandboxes.** A script is a module whose default export is
`async (ctx) => output`; it imports nothing (2.7). The code around it is plain JavaScript in
`packages/script-sdk/runtime/`: `core.mjs` builds `ctx` (the SDK of 4.1), wraps `fetch` so only
the run's API base is reachable and every call is counted, captures `console.*` and `ctx.log`,
enforces the output size, then loads the script with the literal `await import('./script.mjs')`;
`worker.mjs` is the Workers entry (a `fetch` handler), `node.mjs` the stand-in's entry (one JSON
request on standard input, one JSON answer on standard output). The same `core.mjs` runs in both,
so a test against the stand-in tests the code that runs at Cloudflare. Types for authors are
`@erp/script-sdk` (types only). Reason: a script that works locally works in the sandbox.
Rejected: bundling an SDK into every script (a bundler at publish time, and an SDK version frozen
into each script).

**2.7 Compile with `@swc/core`, check the shape, no type check at publish.** TypeScript 7.0.2
(the catalog's) ships no compiler library, so `compileScript(source)` uses `@swc/core` 1.16.30
(Apache-2.0, already in the catalog): `parseSync` with the TypeScript syntax, then a walk that
refuses (`diagnostics`, each with a code, a message and a line and column): any `import` other
than `import type … from '@erp/script-sdk'` (`import_not_allowed`), `import()` and
`require(` (`dynamic_import`), any export other than one `export default` of a function
(`export_shape`), `eval`, `Function` used as a callee or constructor (`eval_not_allowed`;
Workers refuse them anyway), a source over 100 kB (`too_large`). Then `transformSync` to ES2022
and a second size check (compiled at most 200 kB). Type errors are not checked at publish: the
author gets the SDK's types, and the corpus of example scripts is type-checked by the repository's
own `pnpm typecheck` (`packages/script-sdk/examples/`). Reason: the sandbox, not the type checker,
is the safety boundary; a native compiler library is what the catalog has. Rejected: a type
check by spawning `tsc` at publish (a heavy process in the staff API); esbuild (not a direct
dependency; swc is already pinned).

**2.8 The local stand-in is a separate process and never runs in production.** `local` deploys a
version by writing `core.mjs`, `node.mjs` and `script.mjs` into `SCRIPT_SANDBOX_DIR/<name>/` and
runs it with `child_process.spawn(process.execPath, [<permission flag>, '--allow-fs-read=<that
folder>', '--max-old-space-size=128', 'node.mjs'])` (the flag is `--permission`, or
`--experimental-permission` where that is what the running Node accepts), a wall-clock kill at
the run's limit, and at most 1 MB read from its output. It is not a security boundary (a script
can open sockets locally) and says so: `sandboxFromEnv()` throws `ScriptSandboxConfigError` at
start-up when `SCRIPT_SANDBOX=local` and `APP_ENV` is `production` or unset, or `VERCEL_ENV` is
`production`, the same rule as the preview tenant (tenancy §4.2). Nothing in the platform's own
process loads a script: the rule "no `eval`, `new Function` or dynamic import from data" holds
for the platform, and the stand-in is a development tool like `FAKE_EGRESS_DIR`. Rejected:
`isolated-vm` or QuickJS in process (decision 018: same trust zone); Docker per run (not
available on the build machine).

**2.9 Limits.** Per version, in `limits` (defaults; staff with `scripts.publish` may raise up to
the ceiling): CPU 200 ms (ceiling 5,000), wall clock 10 s (ceiling 15 s), memory 128 MB (fixed),
calls 50 per run (ceiling 200; API and connector calls together), input and output 1 MB each
(fixed), logs 200 lines of at most 2 kB and 16 kB in all (fixed). Per tenant: 60 runs a minute
(`scripts.runsPerMinute`) and a monthly quota (`scripts.runs_month`, default 50,000, metric
`script_runs`). The run token lives 60 seconds. Decision 018's 30-second wall clock is lowered
to 15 because a workflow step runs inside a job cut at 20 seconds (part 2) and a data source
inside a request; a longer task is a signal for a proper step type (decision 018,
"Consequences").

### Data (T19A)

**2.10 Scripts live on the platform, not in the tenant's configuration.** Decision 018 calls a
script a configuration object. Choice: `platform.scripts` and `platform.script_versions`, written
only by the staff API, read by the tenant side through two platform functions that never return
code. Reasons: staff author scripts in the admin app and the code is not shown to the tenant
(decision 018); after T12H the staff API cannot reach tenant databases at all; a configuration
object would reach the tenant's builder, drafts, previews and exports with its code, and would be
edited in the client builder, which would put staff authoring code in the client app. What decision
009 wanted is kept: versions, immutability once published, rollback (2.13). Rejected: a
configuration kind `script` (the reasons above); a tenant table written by the ops tick (every
edit would wait for a tick).

**2.11 Runs are tenant data.** `tenant.script_invocations` holds one row per run (4.3), written
through `commitChange`, so each run start and end leaves an audit row the tenant reads (decision
018: "every run"). Logs are kept 30 days, a saved output one day, the row 90 days (DATA_MODEL
section 8), by the job `scripts.cleanup`. Rejected: runs on the platform (the tenant could not
read them, and deletion and export of the tenant would miss them).

**2.12 The run token names its run and dies with it.** `erps1_<tenant id, 32 hex>_<invocation id,
32 hex>_<secret, 43 base64url>`. Stored is `token_hash`, the hex SHA-256 of the secret, on the
invocation row, with `token_expires_at` = start + 60 s. A token is accepted only while that row is
`running`, before its expiry, for the host's tenant, and while the script is not killed and the
tenant not blocked (read through `script_run_target`, cached 15 seconds per process). Finishing the
run clears `token_hash`. One indexed read per API call, as for API keys (part 9 2.11). Reason:
decision 018's "60-second key bound to that tenant, that role and that script version"; binding it
to the run row also ends it the moment the run ends. Rejected: a signed stateless token (it could
not be ended early, and a kill would wait for its expiry).

### The staff side (T19B)

**2.13 The life of a version.** `draft` (editable; at most one open version per script) → `submitted`
(by an author holding a started `write` grant for the tenant) → `approved` (by a publisher, 2.14)
→ `active` (after the script tick's activation, 2.16) → `superseded` when a later version becomes
active. Side states: `refused` (activation failed, or a publisher rejected it, with a code),
`withdrawn` (the author took it back). A rollback is `scripts.restore`: a new draft copying an
earlier version, which goes the same way. Reason: one guarded path; a rollback can give a script
other rights than today's, so it is guarded too. Rejected: switching the active pointer back
without approval (an old version's role may exceed what anyone now holds).

**2.14 The guarded act is publishing a version.** Code, declared role, connections and limits are
all members of a version, so decision 018's three guarded acts (publish, change the outside hosts,
attach a secret) are one: approving a version. The approver needs `scripts.publish` and sees the
code, the role, the connections with their hosts as of submission, the limits and the diff against
the active version. **Two-person mode** is on from the first moment two active staff users hold
`scripts.publish` (`platform.script_settings.two_person_since` is set then and never cleared, so
it cannot be switched off): the approver must not be the author (`same_person`). Before that, the
author may approve their own version with a step-up (2.15); the version is then `flagged`, the
staff audit row says so, and `scripts.flagged` and `pnpm scripts:flagged` list every flagged
publish for the independent review (decision 018, decision 027). Rejected: a setting that turns
two-person mode on (decision 018: "cannot be switched off").

**2.15 Step-up is a fresh authenticator code.** `staff.stepUp({ code })` checks the code against
the staff member's authenticator (the helpers of `packages/server-admin/src/auth/totp.ts`), at most
5 tries in 15 minutes (`rate_limited`), and writes the verification value `staff-step-up-<session
id>` valid 300 seconds. `assertStaffStepUp(session)` consumes it (one use). Every staff member has
an authenticator (R21); passkeys stay optional (part 5 2.14), and a passkey step-up needs a
library flow part 5 did not design. Rejected: "a sign-in younger than 5 minutes" (a long session
started with a code 5 minutes ago is not a fresh check of the person).

**2.16 Activation checks the author's rights in the tenant.** Decision 018: "the declared role may
not contain any capability, record grant or field right that the publishing staff member does not
hold in that tenant under their current access grant". After T12H a grant names a member to act as
(part 12 2.24). So the script tick, with the tenant database opened as `'ops'`: loads the tenant's
published configuration; finds the declared role by key (`role_gone`); loads the access of the
grant's member as a request of theirs would; requires the grant to have been `started`, `write`,
for this tenant and this author, and not ended at the version's `submitted_at` (`grant_invalid`);
requires `coverIssues(member, role)` to be empty (`run_as_exceeds`, issues in `refused_detail`);
reads each named connection (`connection_missing`, `connection_disabled`) and records its host;
records `role_id` and `role_hash` = hex SHA-256 of `canonicalJson` of the role's body. A run
whose role's body no longer has that hash is refused with `role_changed` and the staff alert
`script_role_changed` is raised: a tenant who edits the role pauses the script until staff publish
again. That is decision 018's "again whenever the role's definition is changed". Rejected: letting
a widened role flow into the script (a script would gain rights nobody covered).

**2.17 Script operations have their own table and tick.** `platform.script_operations` (kinds
`activate`, `test`, `notice`) and `runScriptTick({ budgetMs, now })` in
`packages/server-admin/src/scripts/`, called by the staff worker every 5 seconds and by the admin
cron route once a minute (T02A), and opening tenant databases as `'ops'` (the `ops-role` check of
T12H gains this folder). Reason: T11F's `platform.tenant_operations` allows one open operation per
tenant and kind and its tick claims one operation per pass, so a test run would wait behind an
export; part 12's section 10 offers that table, it does not require it. Rejected: running
activation inside the staff request (T12H forbids staff requests any tenant database).

**2.18 The tenant is told.** Activation writes, in the tenant and through `commitChange`, the audit
row `script.publish` (detail: key, name, purpose, version number, declared role key, connection keys
and hosts, how it was approved, author and approver names). Kill, revive and the tenant switch queue
a `notice` operation that writes `script.kill`, `script.revive` or `script.policy`. The tenant's
Scripts page (T19C) lists installed scripts from the platform. No email: decision 018 asks that the
tenant can see, and the audit log is readable by its admins after T12G. Rejected: notices by email
(a new email kind for a rare staff act).

**2.19 Three switches.** A script's kill switch (`scripts.kill`, permission `scripts.publish`;
`scripts.revive` needs the step-up like an approval); the tenant's switch (`scripts.policySet`,
permission `scripts.policy`, a reason of at least 10 characters), which is the B6 contract switch
and also the emergency stop for a whole tenant; and the feature key `scripts.core`, off by
default, which staff turn on per tenant when a script is sold. Each is read at every run start and
every token check (15-second cache). Rejected: the feature key as the B6 switch (a plan change
could switch scripts back on for a tenant whose contract forbids them).

**2.20 Staff permissions.** `scripts.read` (lists, code, operations, flagged publishes),
`scripts.write` (create, edit drafts, submit, withdraw, restore, test), `scripts.publish` (approve,
reject, raise limits, kill, revive), `scripts.policy` (the tenant switch). `owner` holds them by
definition (part 12 2.2); `support` gets none. Rejected: one permission (decision 018 separates
writing from publishing).

**2.21 Deployment.** The tick deploys a version to the sandbox when it activates it, under the name
`erp-s-<version id without dashes>`, and records it in `platform.script_deployments` (no foreign
key: it outlives the tenant). Once an hour the tick removes from the sandbox every deployment whose
version is not active and was superseded or refused more than 7 days ago, or whose tenant is gone.

### Running scripts (T19C)

**2.22 Five hooks through two.** Decision 018 names five: a workflow step, a data source, a button
action, an inbound webhook handler, a scheduled task. Choice: two hooks are built, the workflow step
type `script` (T08B's `defineStepType`, T08E's `defineStepRunner`, T08D's form) and the data source
kind `script` (T09F's `defineDataSourceKind`); a button runs a workflow (`runWorkflow`, part 8
2.23), a signed incoming call starts a workflow (T08E 2.39: signature, timestamp, replay window,
`404` to a prober), a schedule is a workflow trigger. Each then has a script step. Reason: the
engine already has the safe triggers; a second webhook endpoint or scheduler would duplicate them.
Rejected: a `runScript` page action (it would bypass the workflow's principal rules).

**2.23 A script's results reach only those who cover its role.** A script reads as its declared
role, which may see more than the person whose click or page caused the run. Choice, one rule for
every way out: the run's principal must cover the script's role. A workflow step fails with
`script_exceeds_principal` when the run's principal (the triggering person, or the workflow's
service role) does not cover it; `dataSources.rows` of a script data source answers `NOT_FOUND`
when the caller does not; a run's logs are shown only to a member with `manageMembers` who covers
it (2.24); a test run's output and logs go to staff only when their grant's member covers it.
Rows of a script data source are never cached (`cacheSeconds` must be 0, issue
`script_no_cache`). So nothing a script produces reaches someone whose own store would refuse
what the script read, and permissions §5.2 (the copy rule) gets one added sentence (section 6).
Rejected: decision 018's "the block is available only to roles that can read those types" (a type
can be readable with hidden fields; the role check would leak them); caching rows (a copy of
record data outside the store).

**2.24 Logs are shown by the cover rule, not masked.** Decision 018 masked secrets and tagged
fields in logs. Secrets never reach a script (2.5), and the gate already replaces an echoed secret
with `[secret]` (part 8 2.9). Masking tagged values would need the API to mark them in every
answer to a script and could not catch values a script rebuilds. Choice: logs are kept 30 days
and shown only under 2.23. Staff read them under an access grant whose member covers the role,
which is decision 018's "only staff holding an access grant", made exact. Rejected: masking
(incomplete, and a false promise).

**2.25 The run token is a credential kind of the public API.** T19C registers
`defineApiCredentialKind({ prefix: 'erps1_', … })` (part 9 2.14). The principal is
`{ kind: 'script', id: <script id>, name: <script key>, roleId: <declared role id>, rate: { kind:
'key', id: <script id> }, meter: 'script_api_calls', requestIdPrefix: 'script:<invocation id>',
readOnly, feature: 'scripts.core', quota: null }`. The stage then applies everything else: host,
public procedures only, `chargeRate`, the service policy of the role (`buildServicePolicy`).
`readOnly` (a test run) applies T04's `readOnlyPolicy` and refuses every procedure whose effect is
`change` with `FORBIDDEN` reason `script_read_only`. `feature` and `quota` are two optional members
T19C adds to `ApiCredentialKind` if T09A did not (default `'api.keys'` and `'api.calls_month'`):
a script tenant need not buy API keys, and scripts have their own quota. Every change a script
makes carries the request id `script:<invocation id>:<new id>`, so record history and the audit
log name the script as the route (decision 018). Rejected: a stage of its own (part 9 built the
registry so that this part reopens nothing).

**2.26 A test run is read-only and calls nothing outside.** Started by staff (T19B's screen), run
by T19C's `test` handler in the script tick, as the version's declared role with `readOnly`, with
`scriptApi.connector` refused (`test_no_calls`). The tester must hold a started grant for the
tenant (any level) whose member covers the role (`test_exceeds_grant`). Output (at most 64 kB) and
logs go into the operation's `result` for the staff screen; the invocation row keeps the summary.
A draft version is deployed to the sandbox for its test under its own name and removed by the
hourly sweep. Rejected: tests against a separate test tenant (it would not hold the tenant's
records or roles, so the test would prove little).

**2.27 A repeated step reuses a finished run.** A job may run twice (part 2). The step runner first
looks for an invocation with `trigger_ref = '<run id>:<step run id>'`: `ok` gives its saved output
(kept one day) without running again; `running` and younger than the token's 60 seconds puts the
job back (`again` after 15 seconds); older is marked `lost` and the script runs again. A script
that writes should be repeatable: `ctx.run.attempt` and `ctx.run.key` (the step run id) are given
for that. Rejected: exactly-once (the sandbox cannot take part in the platform's transaction).

**2.28 Failures.** Transient (the step's job retries): `sandbox_unavailable` from a 5xx or a
network error of the sandbox, `rate_limited` (runs per minute). Permanent: `feature_off`,
`scripts_blocked`, `script_killed`, `script_missing`, `role_gone`, `role_changed`,
`script_exceeds_principal`, `limit_runs` (the month), `timeout`, `limit` (memory, CPU, calls,
output), `script_error` (the script threw; its message, at most 500 characters, in
`error_detail`), `output_invalid` (not JSON). Each code is in the catalog namespace `scripts`.

### The console layout (T19S)

**2.29 The layout is a format-2 document on the platform.** The console document uses part 4's
format 2 with three kinds only: `nav_item`, `page`, `role`. A `role` object is a **profile** whose
`key` is a staff role key; its body holds `homePageId` and `order` and no rules or grants. Draft,
publish, versions and rollback as for tenants, in `platform.console_layout_draft` and
`platform.console_layout_versions`. The first `console.get` on a platform with no version stores
version 1 built by `defaultConsoleDoc()` from the English admin catalog (ids from `newId()`), which
lays out every console block for everyone. A staff role without a profile sees the pages and
navigation items that name no profile. Reason: the roadmap asks for "the same builder, draft,
publish and rollback as any other app"; part 4's format already carries per-role navigation,
pages and home page. Rejected: a format of its own (a second editor); storing the console in the
template store (a template can be applied to a tenant).

**2.30 Staff blocks get data through a host hook of `@erp/blocks`.** `CLAUDE.md`: blocks get data
only through the hooks of `@erp/blocks`. `BlockRuntime` gains the optional member `host`
(`HostCalls`), and `@erp/blocks` the hooks `useHostQuery(path, input, options?)` and
`useHostMutation(path, options?)`, which throw `NO_HOST` without it. `AppRuntime` takes a `host`
prop; the client and the workspace pass none; the admin app passes an adapter over its oRPC
client and TanStack Query. Blocks in `packages/blocks-staff/src/console/` may `import type` from
`@erp/api-contract-admin` (a type-only edge the dependency rules allow, 4.4) to type their calls,
and never a value. Reason: one data path for every block; no fetch client in a block. Rejected:
console blocks that call the oRPC client (breaks the rule); a hook per staff procedure in
`@erp/blocks` (staff procedure names would ship in the client's files).

**2.31 Visibility follows permissions, the API decides.** Each console block type lists the staff
procedures it calls (`CONSOLE_BLOCKS` in `@erp/api-contract-admin`, `{ type, reads, writes }`). The
admin app removes from the resolved layout every block whose `reads` include a procedure whose
permission the member lacks, and a page or navigation item left empty; a button of a write
procedure the member lacks is not shown. The staff API checks every call as today, whatever the
layout (BUILD_ORDER, "What interrupts people"). A layout can therefore only hide; it can never
grant. Rejected: permissions written into the layout (a wrong layout would decide access).

**2.32 One block per screen, with the screen's own component.** Each hand-built screen becomes one
staff block type (`console.<screen>`), its component moved into `packages/blocks-staff/src/console/`
with its data calls rewritten to the host hooks and its links rewritten to `openPage` actions on
pages named in its settings (an `x-widget: page` setting, filled in the default layout). Tabs of
the tenant page become separate blocks placed in a `tabs` block. Reason: the smallest change that
makes every screen placeable; the layout decides where. Rejected: finer blocks (twice the work for
no asked need).

**2.33 What stays hand-built.** The sign-in page, the staff member's own account page (passkeys,
language), the template editor (`/templates/$templateId/edit`) and the console editor
(`/console/edit`): full-screen editors and the way in are not screens a role lays out. The check
`console-routes` (4.4) keeps it so: a route outside this list, or a call of the oRPC client outside
the allowed files, fails `pnpm check`. Old addresses (`/tenants`, `/tenants/$tenantId`, `/templates`,
`/templates/$templateId`, `/upgrades` and each route a part 11, 12, 6, 8, 9 track added) redirect to
the first page of the member's layout that holds the corresponding block, with the id as a page
parameter.

**2.34 The console editor is the shared builder.** `/console/edit` hosts `Builder` of
`@erp/builder` with a `DraftSource` over `console.*`, the console block registry, a preview that
renders with the live host adapter in read-only mode (mutations answer `PREVIEW_READ_ONLY` without
a call), and editors limited to navigation and pages (`DraftSource.kinds`). A **Profiles** panel
beside it lists staff roles, adds or removes a profile and sets its home page and order through
`console.draftApply`. Permission `console.layout`.

### The staff workspace (T19W)

**2.35 A third app on its own address.** Decision 011 ("add a third build: the client shell plus
selected staff blocks, still without control-plane features") and the roadmap. Choice:
`apps/workspace`, a hosting project of its own at `WORKSPACE_HOST` (in production
`work.vanyretechnologies.com`), serving tenant number one only. It mounts the client app through a
new entry `@erp/client/app` (`mountClientApp({ root, registry, kind })`), with a registry made of
the standard blocks and `registerWorkspaceBlocks` of `@erp/blocks-staff/workspace`. The builder in
it offers those blocks; tenant number one's roles get their own apps there exactly as in the client
app (part 4). Reason: staff-only block types are absent from the client's files, not hidden
(decision 011). Rejected: a path on the client project (its files would hold the blocks); building
the workspace into `apps/admin` (the admin project serves the control plane).

**2.36 The workspace address is an alias, set only in the workspace deployment.** `createApp`
takes an option `workspace: { host, tenantHost }`, set by `apps/workspace/server/index.ts` from
`WORKSPACE_HOST` and `WORKSPACE_TENANT_HOST` (tenant number one's own host). With it, the host
stage answers `404` for any hostname but `host`, and resolves `host` with the frozen
`resolveTenant(tenantHost)`; the tenant-state stage answers `404` unless the tenant's features
hold `staff`. The client deployment never sets it, so the name resolves nowhere else. Sessions are
host-only cookies of the workspace host, issued as today with the resolved tenant (tenancy §6.1
gets one sentence, section 6). Sign-in methods that run on the host itself work there (email code,
password, authenticator); passkeys and Google or Microsoft hand off to the tenant's own host (part
5), which is stated on the workspace's sign-in page. Reason: like part 20's portal address, no
platform table and no change to `resolve_host`. Rejected: a `workspace` kind in `tenant_domains`
(the frozen `resolve_host` and T01A's rule "no custom name under the platform's domains" would
change).

**2.37 The boundary.** `packages/blocks-staff` gets two entries: `.` (console blocks; its marker
`STAFF_ONLY::blocks-staff::7f3a`, as today) and `./workspace` (`src/workspace/`, its own marker
`STAFF_WORKSPACE::blocks-staff::7f3a`, importing neither `../console` nor `../marker`).
`apps/workspace` has its own marker `STAFF_WORKSPACE::workspace::7f3a`. The `markers` check also
builds `apps/workspace` and fails when a `STAFF_ONLY::` marker is in its files, or a
`STAFF_WORKSPACE::` marker is in `apps/client/dist`. `apps/workspace` holds no staff-only code of
its own (a shell and a registry), so `CLAUDE.md`'s four staff packages stay four; the dependency
rules say who may import the workspace entry (4.5). Rejected: a fifth staff package in
`CLAUDE.md` (the audit expected it; it is not needed when the app only composes).

**2.38 The first workspace block.** `staffws.note` (feature `staff`): an internal note in Markdown
with a tone (`info`, `warning`). It proves the path end to end and is useful as a banner in tenant
number one's own pages. Business modules of the owner's company are added later as further
workspace blocks ("Add a workspace block" in `docs/HOWTO.md`).

## 3. Data

Platform tables follow ARCHITECTURE §3 (default grants: `erp_admin` reads and writes, `erp_client`
nothing); each gets a Drizzle description in `packages/db/src/schema/platform.ts`. The tenant
table is in schema `tenant`, starts its key with `tenant_id`, calls `select
tenant_fn.protect('script_invocations')`, and gets a Drizzle description in
`packages/db/src/schema/tenant.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a line
in `packages/db/test/client-role.extras.json` (`docs/HOWTO.md`, "Add a migration"). Ids come from
`newId()`; times are `timestamptz`, UTC. Existing tenants get an empty table and nothing changes
for them: `scripts.core` is off and no script exists. Tenant purge and export read the table list
from the catalog and need no change.

### 3.1 T19A

**`platform/1900_scripts.sql`**:

```
platform.scripts (
  id uuid primary key,
  tenant_id uuid not null references platform.tenants (id) on delete cascade,
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (char_length(name) between 1 and 100),
  purpose text not null check (char_length(purpose) between 1 and 1000),
  active_version_id uuid,
  killed_at timestamptz, killed_by uuid, kill_reason text,
  version int not null default 1 check (version >= 1),
  created_at timestamptz not null default now(), created_by uuid not null,
  updated_at timestamptz not null default now(), updated_by uuid not null,
  unique (tenant_id, key)
)
platform.script_versions (
  id uuid primary key,
  script_id uuid not null references platform.scripts (id) on delete cascade,
  tenant_id uuid not null,
  number int not null check (number >= 1),
  state text not null check (state in ('draft','submitted','approved','active','superseded','refused','withdrawn')),
  source text not null check (octet_length(source) <= 102400),
  compiled text check (compiled is null or octet_length(compiled) <= 204800),
  sha256 text,                                  -- hex of compiled
  diagnostics jsonb not null default '[]',
  sdk_version int not null default 1,
  role_key text,                                -- declared role, by key, at submit
  role_id uuid, role_hash text,                 -- set at activation
  connections jsonb not null default '[]',      -- [{ key, host }]; host set at activation
  limits jsonb not null default '{}',
  author_id uuid not null, author_name text not null,
  grant_id uuid, submitted_at timestamptz,
  approval text check (approval in ('second_staff','step_up')),
  approved_by uuid, approved_name text, approved_at timestamptz,
  flagged boolean not null default false,
  activated_at timestamptz,
  refused_code text, refused_detail jsonb,
  restored_from uuid,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (script_id, number)
)
unique index script_versions_open_idx on (script_id) where state in ('draft','submitted','approved')
index script_versions_tenant_idx on (tenant_id, script_id)
platform.script_tenant_policy (
  tenant_id uuid primary key references platform.tenants (id) on delete cascade,
  blocked boolean not null, reason text not null check (length(btrim(reason)) >= 10),
  set_by uuid not null, set_at timestamptz not null default now()
)
platform.script_settings (id int primary key check (id = 1), two_person_since timestamptz)
  -- the migration inserts (1, null)
platform.script_deployments (
  name text primary key, tenant_id uuid not null, version_id uuid not null,
  deployed_at timestamptz not null default now(), removed_at timestamptz
)
index script_deployments_live_idx on (deployed_at) where removed_at is null
platform.script_operations (
  id uuid primary key, tenant_id uuid not null, script_id uuid, version_id uuid,
  kind text not null check (kind in ('activate','test','notice')),
  state text not null default 'queued' check (state in ('queued','running','done','failed')),
  requested_by uuid not null, payload jsonb not null default '{}', cursor jsonb not null default '{}',
  result jsonb check (result is null or octet_length(result::text) <= 131072),
  error_code text, attempts int not null default 0, lease_until timestamptz,
  created_at timestamptz not null default now(), started_at timestamptz, finished_at timestamptz
)
index script_operations_due_idx on (state, created_at)
index script_operations_tenant_idx on (tenant_id, created_at desc)
```

`script_deployments` has no foreign key: it outlives a deleted tenant, so the hourly sweep (2.21)
can still remove the sandbox copies. Deleting a tenant removes `scripts` (and by cascade
`script_versions`) and `script_tenant_policy` by cascade; `script_operations` has no foreign key
either, and T19B adds it to the platform rows that `deleteTenant` removes, because a test run's
`result` holds tenant data.

**`platform/1901_script_api.sql`**: two functions in `platform_api` (tenancy §3 style: `SECURITY
DEFINER`, `set search_path = pg_catalog, platform`, owned by `erp_migrator`, `EXECUTE` to
`erp_client` and `erp_admin`, arguments `p_<name>` by position; they trust the caller with the
tenant id and never return `source` or `compiled`):

| Function | Returns | Behaviour |
| --- | --- | --- |
| `script_run_target(p_tenant_id uuid, p_script_id uuid, p_key text)` | row `script_id uuid, key text, name text, version_id uuid, number int, deployed_as text, role_id uuid, role_key text, role_hash text, connections jsonb, limits jsonb, killed boolean, blocked boolean` | The script of that tenant with that id (when `p_script_id` is not null) or that key. `version_id` and the version's members are those of the `active` version, null when none. `deployed_as` is `erp-s-<version id hex>` when a live `script_deployments` row exists, else null. `blocked` from `script_tenant_policy`. Unknown script or another tenant's: no row. |
| `scripts_of_tenant(p_tenant_id uuid)` | setof row `key text, name text, purpose text, role_key text, hosts text[], number int, approval text, activated_at timestamptz, killed boolean, blocked boolean` | Every script of the tenant that has or had an active version, by key. `hosts` from the active version's connections. |

**`tenant/1910_script_invocations.sql`**:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `script_id`, `version_id` | `uuid not null` | |
| `script_key` | `text not null` | at most 40 characters |
| `number` | `int not null` | the version's number |
| `trigger` | `text not null` | check in `('workflow','datasource','test')` |
| `trigger_ref` | `text` | `<run id>:<step run id>`, `<data source id>`, `<operation id>`; at most 100 characters |
| `started_by` | `uuid` | the person who caused the run, if any |
| `read_only` | `boolean not null default false` | test runs |
| `status` | `text not null default 'running'` | check in `('running','ok','error','timeout','limit','refused','lost')` |
| `error_code` | `text` | 2.28 |
| `error_detail` | `text` | check `char_length <= 500`; the script's own message, never a record value written by the platform |
| `token_hash` | `text` | hex SHA-256 of the run token's secret; null once finished |
| `token_expires_at` | `timestamptz` | |
| `started_at` | `timestamptz not null default now()` | |
| `finished_at` | `timestamptz` | |
| `duration_ms`, `cpu_ms` | `int` | |
| `api_calls`, `connector_calls` | `int not null default 0` | |
| `hosts` | `text[] not null default '{}'` | outside hosts called through connections |
| `input_bytes`, `output_bytes` | `int not null default 0` | |
| `output` | `jsonb` | workflow runs only (2.27); check `octet_length <= 1048576`; null after one day |
| `logs` | `jsonb` | array of strings (2.9); null after 30 days |

Primary key `(tenant_id, id)`. Indexes `script_invocations_list_idx on (tenant_id, script_id,
started_at desc, id)`, `script_invocations_time_idx on (tenant_id, started_at)`,
`script_invocations_ref_idx on (tenant_id, trigger_ref) where trigger_ref is not null`.

### 3.2 T19S

**`platform/1940_console_layout.sql`**:

```
platform.console_layout_versions (
  version int primary key check (version >= 1),
  doc jsonb not null check (octet_length(doc::text) <= 2097152),
  published_at timestamptz not null default now(), published_by uuid not null,
  note text check (note is null or char_length(note) <= 200), restored_from int
)
platform.console_layout_draft (
  id int primary key check (id = 1), doc jsonb not null check (octet_length(doc::text) <= 2097152),
  base_version int, rev int not null default 1,
  updated_at timestamptz not null default now(), updated_by uuid not null
)
```

### 3.3 Nothing else

T19B, T19C and T19W add no table. The workflow step and the data source kind are members of
configuration bodies that part 8 and part 9 made extensible (T19C widens `DataSourceBody.kind`
and adds the step type without a new format version; a document without them stays valid).
`tenant.connector_calls.source` already allows `script` (T09F's `0951`). No online step: there is
no existing data to convert.

## 4. Server, API and client

Tenant procedures: contract file `packages/api-contract/src/contract/<group>.ts` (one line in
`contract/index.ts`), handler `packages/server/src/procedures/<group>.ts` (one line in
`procedures/index.ts`), isolation inputs in `packages/server/test/isolation-inputs/`, scope
`tenant`, `effect` set. Staff procedures: `packages/api-contract-admin/src/contract.ts`, handlers
in `packages/server-admin/src/procedures/`, feature `admin.core`, one staff permission, a
`platform.staff_audit` row for every procedure not in `READ_ONLY_PROCEDURES`. Built-in text from
the catalog; `start`/`end` only.

Feature keys (`packages/config/src/features.ts`, off): `scripts.core` (T19C: runs, the run token,
`scriptApi.*`, the Scripts page, the step type and the data source kind). The console blocks name
`admin.core` (no tenant ever holds it, so the client would render them as nothing); the workspace
block names `staff`. No other key.

Limit keys (plan limits, raised per tenant with `overrides.setLimit`; defaults in
`packages/config/src/fair-use.ts`): `scripts.runsPerMinute` (60), `scripts.runs_month` (50,000,
quota of T06C with metric `script_runs`).

### 4.1 T19A: `@erp/script-sdk`, `@erp/script-sandbox`, the Cloudflare sources

**`packages/script-sdk`** (`@erp/script-sdk`; types and plain runtime files; imports no workspace
package; in the layout list and the dependency rules; browser-safe types):

```ts
// src/index.ts (types only; what an author writes against)
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export interface ScriptContext {
  input: Json;
  tenant: { id: string };
  run: { id: string; key: string; attempt: number; trigger: 'workflow' | 'datasource' | 'test'; readOnly: boolean };
  records: {
    list(typeId: string, query?: Json): Promise<Json>;     // POST /records/list, the input of records.list minus typeId
    get(typeId: string, id: string): Promise<Json | null>;
    create(typeId: string, values: Record<string, Json>, opts?: { id?: string }): Promise<Json>;
    update(typeId: string, id: string, expectedVersion: number, values: Record<string, Json>): Promise<Json>;
    remove(typeId: string, id: string, expectedVersion: number): Promise<void>;
    search(text: string, opts?: Json): Promise<Json>;
    totals(typeId: string, query?: Json): Promise<Json>;
  };
  connectors: { call(connection: string, operation: string, input: Record<string, Json>): Promise<{ status: number; output: Record<string, Json> }> };
  api(path: string, body: Json): Promise<Json>;           // any public procedure, e.g. 'publicApi.schema'
  log(...values: unknown[]): void;
  newId(): string;                                       // a UUID v7, as the platform makes them
}
export type ScriptMain = (ctx: ScriptContext) => Json | Promise<Json>;
export const SDK_VERSION = 1;
export class ScriptApiError extends Error { readonly code: string; readonly status: number; readonly issues?: { path: string; code: string }[] }
```

Runtime files (plain JavaScript, `packages/script-sdk/runtime/`; read as text by the sandbox
adapters through `runtimeFiles(): { 'core.mjs': string; 'worker.mjs': string; 'node.mjs': string }`
exported from `@erp/script-sdk/runtime`):

- `core.mjs`: `export async function runOnce(request)`, with `request = { input, token, apiBase,
  limits, run: { id, key, attempt, trigger, readOnly } }`. Replaces `globalThis.fetch` with a
  wrapper that refuses any URL whose origin is not `apiBase`'s and counts calls up to
  `limits.calls` (then throws `ScriptLimitError('calls')`); builds `ctx`, whose `records.*`,
  `connectors.call` and `api` send `POST <apiBase>/<group>/<name>` with `authorization: Bearer
  <token>` and JSON, and turn an error answer into `ScriptApiError`; captures `console.log`, `info`,
  `warn`, `error` and `ctx.log` into lines (values through `JSON.stringify` with a cycle guard,
  each line cut at 2 kB, at most 200 lines and 16 kB, then `[log truncated]`); loads
  `await import('./script.mjs')`; calls its default export; checks the output is JSON and at most
  1 MB. Answers `{ status: 'ok' | 'error' | 'limit', output?, logs, calls, hosts: [], errorCode?,
  errorMessage? }`. Never reads an environment variable.
- `worker.mjs`: `export default { async fetch(request, env) }`: reads the JSON request, calls
  `runOnce`, answers JSON. Only the dispatch Worker reaches it (Workers in a dispatch namespace
  have no public route).
- `node.mjs`: reads standard input to the end, calls `runOnce`, writes the answer to standard
  output, exits 0.

`packages/script-sdk/examples/*.ts`: four scripts (read and summarise, create a record, call a
connector, a data source returning rows), type-checked by `pnpm typecheck`, compiled and run in
the stand-in by T19A's tests and used by T19C's.

**`packages/script-sandbox`** (`@erp/script-sandbox`; server-only; imports `@erp/script-sdk`
and Node built-ins; dependency `@swc/core` from the catalog; `packages/server` and
`packages/server-admin` may import it, nothing browser-side):

```ts
export interface ScriptLimits { cpuMs: number; wallMs: number; calls: number }   // fixed ones are constants
export const DEFAULT_LIMITS: ScriptLimits;    // { cpuMs: 200, wallMs: 10_000, calls: 50 }
export const LIMIT_CEILINGS: ScriptLimits;    // { cpuMs: 5_000, wallMs: 15_000, calls: 200 }
export const FIXED_LIMITS: { memoryMb: 128; ioBytes: 1_048_576; logLines: 200; logLineBytes: 2048; logBytes: 16_384; sourceBytes: 102_400; compiledBytes: 204_800 };
export function effectiveLimits(stored: Partial<ScriptLimits>): ScriptLimits;   // defaults, then stored, clamped to ceilings
export interface CompileDiagnostic { code: string; message: string; line: number; column: number }
export function compileScript(source: string): { ok: true; js: string; sha256: string; diagnostics: CompileDiagnostic[] }
                                               | { ok: false; diagnostics: CompileDiagnostic[] };
export interface RunRequest { name: string; input: Json; token: string; apiBase: string; limits: ScriptLimits;
  run: { id: string; key: string; attempt: number; trigger: 'workflow' | 'datasource' | 'test'; readOnly: boolean } }
export interface RunResult { status: 'ok' | 'error' | 'timeout' | 'limit'; output?: Json; logs: string[];
  calls: number; cpuMs: number | null; wallMs: number; errorCode?: string; errorMessage?: string }
export interface ScriptSandbox {
  readonly kind: 'cloudflare' | 'local' | 'unavailable';
  deploy(name: string, js: string): Promise<void>;     // idempotent for the same name and code
  run(req: RunRequest): Promise<RunResult>;            // throws SandboxUnavailableError (transient) on 5xx or network failure
  remove(name: string): Promise<void>;                 // a missing name is not an error
}
export class SandboxUnavailableError extends Error { readonly code = 'sandbox_unavailable' }
export class ScriptSandboxConfigError extends Error {}
export function sandboxFromEnv(env?: Record<string, string | undefined>): ScriptSandbox; // cached per process
export function deploymentName(versionId: string): string;   // 'erp-s-' + 32 hex
// @erp/script-sandbox/testing (tests only; the check of 4.4 enforces it)
export function createLocalSandbox(opts: { dir: string; nodeFlags?: string[] }): ScriptSandbox;
```

Variables: `SCRIPT_SANDBOX` (`cloudflare` | `local`), `SCRIPT_SANDBOX_DIR` (local; default
`.tmp/script-sandbox`), `CF_ACCOUNT_ID`, `CF_API_TOKEN`, `CF_DISPATCH_NAMESPACE`,
`SCRIPT_DISPATCH_URL`, `SCRIPT_DISPATCH_SECRET` (at least 32 bytes). A missing Cloudflare variable
with `SCRIPT_SANDBOX=cloudflare` is a `ScriptSandboxConfigError` at the first use; the runs then
fail `sandbox_unavailable`. All in `.env.example` with comments.

`cloudflare` (written from memory; checked as 2.4 says):

- `deploy`: `PUT https://api.cloudflare.com/client/v4/accounts/<CF_ACCOUNT_ID>/workers/dispatch/
  namespaces/<CF_DISPATCH_NAMESPACE>/scripts/<name>`, multipart: part `metadata`
  (`{ "main_module": "worker.mjs", "compatibility_date": "<pinned date>" }`) and the modules
  `worker.mjs`, `core.mjs`, `script.mjs` (`application/javascript+module`); bearer `CF_API_TOKEN`.
- `remove`: `DELETE` of the same path.
- `run`: `POST <SCRIPT_DISPATCH_URL>/run` with the request as JSON and the header
  `x-erp-dispatch: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>" under
  SCRIPT_DISPATCH_SECRET>`; the platform's own timeout is `wallMs + 2,000` ms.
- Every call uses global `fetch` in `packages/script-sandbox/src/cloudflare.ts`, a fixed vendor
  host: the file joins `tools/checks/egress-allow.json` with that reason (whichever of T19A and
  T08A merges second adds the line, `autobuild/CHAIN.md` rule 10).

`tools/script-sandbox/cloudflare/` (deployed by the owner, `docs/HUMAN_TODO.md`): `dispatch.mjs`
(checks `x-erp-dispatch` within 300 seconds in constant time, then
`env.DISPATCHER.get(name, {}, { limits: { cpuMs, subRequests: calls }, outbound: { apiHost } })`
and `fetch` of the request with `AbortSignal.timeout(wallMs)`; maps a limit error to `status:
'limit'` and a timeout to `'timeout'`), `outbound.mjs` (passes a request only when its host is
the run's `apiHost` and its scheme `https`; anything else `403`), `wrangler.dispatch.toml`,
`wrangler.outbound.toml` (the namespace binding, the outbound service with parameter `apiHost`,
Workers Logs off so the provider keeps no console output), `README.md` (the steps of section 8).

### 4.2 T19B: staff procedures, the script tick, the screens

Staff permissions added to `STAFF_PERMISSIONS`: `scripts.read`, `scripts.write`,
`scripts.publish`, `scripts.policy` (2.20). Group `scripts` in
`packages/api-contract-admin/src/contract.ts`, handlers in
`packages/server-admin/src/procedures/scripts.ts` and `staff-step-up.ts`:

| Procedure | Permission | Input | Output, refusals |
| --- | --- | --- | --- |
| `scripts.list` | `scripts.read` | `{ tenantId?, filter?: 'active' \| 'open' \| 'killed', cursor?, limit? (1 to 50) }` | `{ items: { id, tenantId, tenantName, key, name, active: { number, activatedAt } \| null, open: { id, number, state } \| null, killed, blocked }[], nextCursor }` |
| `scripts.get` | `scripts.read` | `{ id }` | `{ script: { id, tenantId, tenantName, key, name, purpose, version, killed: { at, by, reason } \| null }, versions: { id, number, state, authorName, submittedAt, approval, approvedName, flagged, activatedAt, refusedCode }[], policy: { blocked, reason } \| null, twoPerson: boolean }` |
| `scripts.create` | `scripts.write` | `{ id, tenantId, key, name, purpose }` | `{ id }`; `key_taken`, `invalid_key`, `tenant_not_found` |
| `scripts.update` | `scripts.write` | `{ id, expectedVersion, name?, purpose? }` | `{ version }`; `CONFLICT` |
| `scripts.versionGet` | `scripts.read` | `{ versionId }` | the version with `source`, `diagnostics`, `roleKey`, `connections`, `limits`, `refusedDetail`, and `activeSource` (for the diff) |
| `scripts.draftSave` | `scripts.write` | `{ scriptId, source, roleKey, connections: string[] (at most 20 keys), limits?: Partial<ScriptLimits> }` | `{ versionId, number, compiled: boolean, diagnostics }`; creates the draft when none is open; `open_version` (a submitted or approved one exists), `limits_need_publish` (above defaults without `scripts.publish`), `limit_too_high`, `invalid_key` |
| `scripts.draftDiscard` | `scripts.write` | `{ versionId }` | `{ ok: true }` (drafts only; the row is deleted) |
| `scripts.restore` | `scripts.write` | `{ versionId }` | `{ versionId }`: a new draft copying source, role, connections and limits, `restored_from` set; `open_version` |
| `scripts.submit` | `scripts.write` | `{ versionId }` | `{ state: 'submitted' }`; `not_compiled`, `role_required`, `grant_required` (no `started` `write` grant of the caller for the tenant, read from `platform.staff_grants`), `scripts_blocked` |
| `scripts.withdraw` | `scripts.write` | `{ versionId }` | back to `draft` |
| `scripts.approve` | `scripts.publish` | `{ versionId }` | `{ operationId }`; `not_submitted`, `same_person` (two-person mode and the caller is the author), `step_up_required` (not two-person mode and no step-up consumed); sets two-person mode when two active staff users hold `scripts.publish`; queues `activate` |
| `scripts.reject` | `scripts.publish` | `{ versionId, reason (10 to 500 characters) }` | state `refused`, `refused_code = 'rejected'` |
| `scripts.test` | `scripts.write` | `{ versionId, input: Json (at most 1 MB) }` | `{ operationId }`; `not_compiled`, `grant_required` (no `started` grant of the caller for the tenant), `busy` (an open test of that version) |
| `scripts.operation` | `scripts.read` | `{ operationId }` | `{ kind, state, result, errorCode, createdAt, finishedAt }` |
| `scripts.kill` | `scripts.publish` | `{ scriptId, reason (10 to 500) }` | `{ ok: true }`; queues a `notice` |
| `scripts.revive` | `scripts.publish` | `{ scriptId }` | `{ ok: true }`; `step_up_required`; queues a `notice` |
| `scripts.policyGet` | `scripts.read` | `{ tenantId }` | `{ blocked, reason, setBy, setAt } \| null` |
| `scripts.policySet` | `scripts.policy` | `{ tenantId, blocked, reason }` | `{ ok: true }`; queues a `notice` |
| `scripts.flagged` | `scripts.read` | `{ cursor? }` | `{ items: { versionId, scriptKey, tenantName, number, authorName, approvedAt }[], nextCursor }` |
| `staff.stepUp` | the permission of `staff.me` on `main` | `{ code: string }` | `{ until }`; `invalid_code`, `rate_limited` |

Read-only: `list`, `get`, `versionGet`, `operation`, `policyGet`, `flagged`. Staff audit rows
never hold source text or test input (the version id and the sha256 stand for them).
`scripts.draftSave` compiles with `compileScript` in the request.

`packages/server-admin/src/scripts/`:

- `store.ts`: SQL on the script tables as `erp_admin` (platform only).
- `rules.ts` (pure): `canApprove({ authorId, approverId, twoPerson, steppedUp })`,
  `validLimits(limits, canRaise)`.
- `tick.ts`: `runScriptTick({ budgetMs, now })`: claims due operations (`for update skip locked`,
  lease 60 s, at most 3 attempts, then `failed`), runs the handler of the kind, and once an hour the
  deployment sweep (2.21). `defineScriptOperation(kind, handler)`; T19B registers `activate` and
  `notice`; `test` fails with `not_available` until T19C registers it.
- `activate.ts`: phases in `cursor.phase`: `check` (2.16, as `'ops'`) → `deploy`
  (`sandbox.deploy`, `script_deployments` row) → `audit` (`commitChange` in the tenant: action
  `script.publish`, object `{ kind: 'script', id: <script id> }`, actor `{ userId: null, staffId:
  <approver>, requestId: 'script-op:<operation id>' }`, event `script.published` `{ scriptId,
  versionId }`) → `activate` (platform: the version `active` with `role_id`, `role_hash`, hosts,
  `activated_at`; the previous active `superseded`; `scripts.active_version_id`). A failed check
  sets the version `refused` with the code and details; it never reaches `deploy`.
- `notice.ts`: writes `script.kill`, `script.revive` or `script.policy` in the tenant.
- `step-up.ts` (in `packages/server-admin/src/auth/`, where SQL on schema `staff` may live):
  `recordStepUp`, `assertStaffStepUp`.
- Alert rules (T11D's `defineAlertRule`, `packages/server-admin/src/fleet/rules.ts`):
  `script_activation_failed` (warning, per refused activation of the last 24 hours) and
  `script_role_changed` (warning, raised by T19C's runs through the meter of 4.3).
- Calls: `apps/admin/server/worker.ts` runs the tick every 5 seconds; the admin cron route calls it
  once per minute; `tools/checks/ops-role` allows `'ops'` in `packages/server-admin/src/scripts/`.
- `tools/scripts/flagged.mjs` (`pnpm scripts:flagged`): prints every flagged publish with its diff
  to the previous active version, for the independent review; exit 0.

Screens (`apps/admin/src/routes/scripts/`, components in `packages/blocks-staff/src/console/scripts/`
so T19S can place them, catalog `admin:scripts.*`): **Scripts** (`/scripts`: list, filters,
"New script" with tenant picker), **Script** (`/scripts/$scriptId`: details, kill and revive,
versions with states and flags, the tenant switch shown read-only with a link), **Version**
(`/scripts/$scriptId/versions/$versionId`: the source in a monospace editor with line numbers,
compile diagnostics listed with their lines, declared role key, connection keys, limits, Save,
Submit, Withdraw; "Test run" with a JSON input box and the result: status, output, logs, duration;
for a publisher, the review view: the diff against the active version, role, connections with hosts,
limits, and Approve or Reject; the step-up dialog when needed), **Flagged publishes**
(`/scripts/flagged`), and the tenant page's **Scripts** tab (the tenant's scripts and the switch
with its reason, for `scripts.policy`). The editor is a `textarea` with a line-number gutter (no
new dependency).

### 4.3 T19C: running scripts in the tenant

`packages/server/src/scripts/`:

```ts
// target.ts
export interface ScriptTarget { scriptId: string; key: string; name: string; versionId: string | null; number: number | null;
  deployedAs: string | null; roleId: string | null; roleKey: string | null; roleHash: string | null;
  connections: { key: string; host: string }[]; limits: ScriptLimits; killed: boolean; blocked: boolean }
export function scriptTarget(tenantId: string, by: { key: string } | { scriptId: string }): Promise<ScriptTarget | null>; // 15 s cache
export function clearScriptTargetCache(): void;
// token.ts
export const SCRIPT_TOKEN_PREFIX = 'erps1_';
export function mintRunToken(tenantId: string, invocationId: string): { token: string; tokenHash: string };
export function parseRunToken(text: string): { tenantId: string; invocationId: string; secret: string } | null;
// credential.ts — registers the kind (2.25) from registerScriptCredential(), called where T09A registers erpk1_
// cover.ts
export function coversScriptRole(holder: { policy: AccessPolicy; grants: readonly string[] }, effective: EffectiveConfig, roleId: string): boolean;
export function roleHash(effective: EffectiveConfig, roleId: string): string | null;   // hex sha256 of canonicalJson(role body)
// run.ts
export function runScript(db: TenantDb, s: {
  tenantId: string; key?: string; versionId?: string;       // versionId only for test runs
  trigger: { kind: 'workflow'; runId: string; stepRunId: string } | { kind: 'datasource'; dataSourceId: string } | { kind: 'test'; operationId: string };
  input: Json; startedBy: string | null; readOnly?: boolean; attempt?: number;
  principal?: { policy: AccessPolicy; grants: readonly string[] };   // checked by 2.23 unless a test run
  features: readonly string[]; limits: Readonly<Record<string, number>>;
}): Promise<{ ok: true; invocationId: string; output: Json; ms: number }
          | { ok: false; invocationId: string | null; code: string; detail?: string; transient: boolean }>;
```

`runScript`, in order: feature `scripts.core` (`feature_off`); target (`script_missing`,
`script_killed`, `scripts_blocked`; no active version or deployment: `script_missing`); the
effective published configuration (the draft never); role exists (`role_gone`) and its hash
matches (`role_changed`, and one `script_role_changed` added to the meter of the day); the principal
covers the role (`script_exceeds_principal`); runs in the last minute below `scripts.runsPerMinute`
(`rate_limited`, transient) and `checkQuota('scripts.runs_month', 1)` (`limit_runs`); input at
most 1 MB (`input_too_large`); one `commitChange` inserting the invocation (`running`, token hash,
expiry; audit `script.run`, event `script.run` `{ invocationId, scriptId }`); `sandbox.run` with no
transaction open and `apiBase = https://<tenant's primary host>/api/v1` (the host T02A's
invitation job builds links from); one `commitChange` finishing it (status, times, counts, hosts
from `connector_calls` of this run, logs, the output for workflow runs; `token_hash` null; audit
`script.run.end`); `usage_add` of `script_runs` and, on failure, `script_errors`.

`SandboxUnavailableError` finishes the row `error` with `sandbox_unavailable` and is transient.

Credential (2.25): `verify(text, tenantId)`: parse; tenant part equals the host's; read the
invocation; `running`, `token_expires_at > now()`, hash match (constant time); target by script
id: not killed, not blocked; principal as 2.25. Anything else: `null` (`401`).

Procedures:

| Procedure | Contract file | Feature, grant | Effect | Input | Output, refusals |
| --- | --- | --- | --- | --- | --- |
| `scripts.installed` | `contract/scripts.ts` | `scripts.core`; grant `manageMembers` or `config.edit.workflows` | read | none | `{ items: { key, name, purpose, roleKey, hosts, number, approval, activatedAt, killed, blocked }[] }` |
| `scripts.runs` | same | `scripts.core`; `manageMembers` | read | `{ scriptKey?, status?, cursor?, limit? (1 to 50) }` | `{ items: { id, scriptKey, number, trigger, status, errorCode, startedAt, durationMs, apiCalls, connectorCalls, hosts, startedBy: { id, name } \| null }[], nextCursor }` |
| `scripts.runGet` | same | `scripts.core`; `manageMembers` | read | `{ id }` | the item, `errorDetail`, `logs: string[] \| null`, `logsHidden: 'role' \| 'expired' \| null` (2.23, 2.24) |
| `scriptApi.connector` | `contract/script-api.ts`, `publicApi: true` | `scripts.core` | change | `{ connection: string, operation: string, input: JsonObject }` | `{ status, output }`; `NOT_FOUND` unless `ctx.apiKey?.kind === 'script'`; `VALIDATION` `connection_not_allowed`, `connection_changed`, `test_no_calls`, `limit_calls`, and the codes of `callConnector` |

`scriptApi.connector` reads the target and the invocation (by the request id prefix), counts this
run's `connector_calls` plus its API calls against `limits.calls`, and calls `callConnector(db,
actor, { connectionId, operation, input, source: 'script', runId: <invocation id>,
features })`. It is regenerated into the OpenAPI document (`pnpm api:openapi`) with a description
that it answers only to script runs.

Workflow step (T08B, T08E, T08D):

- `packages/workflow/src/steps/script.ts`: `{ type: 'script', script: string (a script key),
  input: Record<string, Formula>, outputs?: { name, pointer, type: 'text' | 'number' | 'boolean' |
  'date' }[], saveAs?: string }`; at most 20 inputs and 20 outputs; formulas of purpose `value`;
  declares `saveAs` with its outputs like `callConnector`; feature `scripts.core`.
- `packages/server/src/workflows/steps/script.ts`: 2.27, then `runScript` with the run's principal,
  `trigger: { kind: 'workflow', … }`, `attempt` from the job; outputs read by JSON pointer and
  converted to their type, else empty; `vars[saveAs] = { status: 'ok', …outputs }`.
- `workflowPublishIssues` gains: the key is among `scripts_of_tenant` with an active version
  (`script_missing` at `steps.<id>.script`).
- `packages/builder/src/workflow-editor/steps/script.tsx`: a script picker from
  `scripts.installed`, formula inputs, outputs.

Data source kind (T09F): `DataSourceBody` gains `{ kind: 'script', script: string, input: Json,
rows: { pointer: string }, columns, params, cacheSeconds: 0 }`; issue `script_no_cache` when
`cacheSeconds` is not 0, `script_missing` at publish. `defineDataSourceKind({ kind: 'script',
feature: 'scripts.core', rows })`: substitutes params into `input`, refuses `NOT_FOUND` unless the
caller covers the role (2.23), runs the script as `trigger: datasource`, reads the array at
`rows.pointer` and each column by its pointer, at most 500 rows. The data source editor offers the
kind when the feature is on.

Job `scripts.cleanup` (`packages/server/src/jobs/scripts-cleanup.ts`, queue `bulk`, feature
`scripts.core`, `defineSchedule` every 86,400 s): sets `output` null after one day and `logs` null
after 30 days, deletes rows after 90 days, marks `running` rows older than 10 minutes `lost`;
1,000 rows per `ctx.commit`, `again` until done.

Staff (staff packages): `packages/server-admin/src/scripts/test-run.ts` registers the `test`
operation: checks the tester's started grant and cover (2.26), deploys a draft under its own name,
calls `runScript` with the tenant database opened as `'ops'`, `readOnly: true`, and writes
`{ status, output, logs, ms, errorCode }` to the operation's `result`. Meters `script_runs`,
`script_errors`, `script_api_calls`, `script_role_changed` appear on the tenant's usage view; the
alert rules `script_failures` (more than 20 errors in a day for a tenant) and `script_role_changed`
read them.

Client: `apps/client/src/views/settings/scripts.tsx`, route `/settings/scripts` (feature
`scripts.core`, grant `manageMembers`): installed scripts (name, purpose, role, outside hosts,
version, how approved, published, stopped or not); runs with filters; a run drawer with logs when
shown. One line in the settings menu. Catalog namespace `scripts`.

### 4.4 T19S: the console

**`@erp/blocks`** (`packages/blocks/src/hooks.ts`, `contract.ts`):

```ts
export interface HostQueryState<T> { status: LoadStatus; data: T | undefined; error: BlockDataError | null; refetch(): void }
export interface HostCalls {
  useQuery<T>(path: string, input: unknown, opts?: { enabled?: boolean; refetchMs?: number }): HostQueryState<T>;
  useMutation<I, T>(path: string, opts?: { invalidates?: readonly string[] }): { run(input: I): Promise<T>; status: LoadStatus | 'idle'; error: BlockDataError | null };
}
// BlockRuntime gains: host?: HostCalls
export function useHostQuery<T>(path: string, input: unknown, opts?): HostQueryState<T>;    // throws NO_HOST without host
export function useHostMutation<I, T>(path: string, opts?): { run(input: I): Promise<T>; … };
```

`@erp/runtime`: `AppRuntimeProps.host?: HostCalls`, passed into `BlockRuntime`.

**`@erp/api-contract-admin`**: `src/console-blocks.ts`: `CONSOLE_BLOCKS: readonly { type: string;
reads: readonly AdminPath[]; writes: readonly AdminPath[] }[]` and `consoleVisibleBlocks(permissions,
meta)`; the console procedures:

| Procedure | Permission | Effect | Input | Output, refusals |
| --- | --- | --- | --- | --- |
| `console.get` | the permission of `staff.me` on `main` | read | none | `{ version, doc }`; stores version 1 from `defaultConsoleDoc()` when none exists (`insert … on conflict do nothing`) |
| `console.draftGet` | `console.layout` | read | none | `{ doc, rev, baseVersion }` (the draft, else a copy of the newest version) |
| `console.draftApply` | `console.layout` | change | `{ rev, ops }` (part 4's draft operations) | `{ rev, issues }`; `CONFLICT` on a stale `rev` |
| `console.draftDiscard` | `console.layout` | change | none | `{ ok: true }` |
| `console.publish` | `console.layout` | change | `{ rev, note? }` | `{ version }`; `VALIDATION` with the issues of `consoleIssues` |
| `console.versions` | `console.layout` | read | `{ cursor? }` | `{ items: { version, publishedAt, publishedBy, note, restoredFrom }[], nextCursor }` |
| `console.rollback` | `console.layout` | change | `{ version }` | `{ version }`: a new version copying it, `restored_from` set |

`packages/server-admin/src/console/`: `store.ts`, `validate.ts` (`consoleIssues(doc, { staffRoleKeys
})`: `parseConfigDoc` and `stackIssues` of `@erp/config`; `kind_not_allowed` for any kind but the
three; `unknown_block` for a node type outside `CONSOLE_BLOCKS` and the layout types `text`, `tabs`,
`button`; `role_rules_not_allowed` for a profile with rules or grants; `unknown_staff_role` for a
profile whose key is no staff role), `default.ts` (`defaultConsoleDoc()`: the navigation groups
Tenants, Templates and rollouts, Billing, Operations, Integrations, Scripts, Staff; a page per
screen; the tenant page with a `tabs` block; labels `{ en: <catalog text> }` from
`packages/i18n/locales/en.json`, `admin` namespace; `server-admin` may read `@erp/i18n` catalogs,
one rule in the dependency table). New staff permission `console.layout` (`owner`).

**`packages/blocks-staff/src/console/`**: one folder per block type (`console.tenants`,
`console.tenantHeader`, `console.tenantOverview`, `console.tenantMembers`, `console.tenantPlan`,
`console.tenantBilling`, `console.tenantUsage`, `console.tenantHealth`, `console.tenantAccess`,
`console.tenantLifecycle`, `console.tenantScripts`, `console.templates`, `console.template`,
`console.rollouts`, `console.rollout`, `console.changeSets`, `console.plans`,
`console.billingPolicies`, `console.trials`, `console.limits`, `console.credits`,
`console.alerts`, `console.fleetHealth`, `console.operations`, `console.connectors`,
`console.email`, `console.staffRoles`, `console.staffUsers`, `console.scripts`, `console.script`,
`console.scriptVersion`, `console.scriptsFlagged`; the planner takes the exact list from the
routes of `apps/admin/src/router.tsx` when the track starts, one block per screen or tab).
Each: `feature: 'admin.core'`, settings for the pages it opens (`x-widget: page`), its component
calling `useHostQuery`/`useHostMutation` only. `registerConsoleBlocks(registry)`;
`registerStaffBlocks` registers console and workspace blocks (the admin app).

**`apps/admin`**: `src/console/host.ts` (the `HostCalls` adapter: path to oRPC function, TanStack
Query keys `['host', path, input]`, invalidation by prefix; in preview, mutations refused),
`src/console/runtime-api.ts` (`RuntimeApi` whose `me.get` maps `staff.me`, records procedures
answer empty), `src/console/resolve.ts` (resolve the layout for the member's role key, then
`consoleVisibleBlocks`), `src/console/ConsoleShell.tsx` (the runtime's navigation with a staff
header: account, language, sign out, "Edit layout" with `console.layout`), `src/console/legacy.ts`
(old addresses to pages, 2.33), `src/routes/console-edit.tsx` (2.34). Router: `/login`, `/account`,
`/templates/$templateId/edit`, `/console/edit`, `/p/$pageId`, `/` (the member's home page), and the
redirects.

**Checks**: `tools/checks/console-routes.mjs` (2.33; fixtures for `pnpm check:selftest`); the
`imports` rules: `packages/blocks-staff/src/console/**` may import `@erp/api-contract-admin` with
`import type` only.

### 4.5 T19W: the workspace

- `apps/client/src/app.tsx` (new entry `@erp/client/app` in `apps/client/package.json` `exports`):
  `mountClientApp({ root, registry, kind: 'client' | 'workspace' })`; the registry reaches the
  shell, the runtime and the builder through a React context (`RegistryProvider`) in place of the
  module-level `registry` of `views/shell.tsx`; `src/main.tsx` calls it with the standard
  registry; the workspace kind registers no service worker and no manifest.
- `packages/blocks-staff`: `exports` `.` and `./workspace`; `src/workspace/index.ts`
  (`registerWorkspaceBlocks`, `STAFF_WORKSPACE_MARKER`), `src/workspace/note/` (`staffws.note`:
  settings `{ markdown: string (x-widget markdown, at most 5,000 characters), tone: 'info' |
  'warning' }`, rendered with the Markdown renderer the `text` block uses).
- `apps/workspace`: `package.json` (`@erp/workspace`), `index.html`, `vite.config.ts` (the client's
  `locales()` plug-in), `src/main.tsx` (standard blocks plus `registerWorkspaceBlocks`, then
  `mountClientApp` with `kind: 'workspace'`), `src/marker.ts`, `server/index.ts` (`createApp({
  routes, workspace: { host: WORKSPACE_HOST, tenantHost: WORKSPACE_TENANT_HOST } })` and
  `assertSafeDbRole('client')`; refuses to start when either variable is missing), `api/index.ts`,
  `vercel.json` (region `fra1`, `/api/*` to the function, every other path to `index.html`, the
  client's headers plus `X-Robots-Tag: noindex, nofollow`, no cron).
- `packages/server`: `createApp`'s option `workspace` (2.36) in `middleware/host.ts` and the
  tenant-state stage; `HostInfo.workspace: boolean`.
- Dependency rules: `apps/workspace` may import `@erp/client/app`, `@erp/blocks`,
  `@erp/blocks-staff/workspace`, `@erp/ui`, `@erp/i18n`, `@erp/server` (server entry only), `@erp/db`
  (`/id`, and the server entry for `assertSafeDbRole`); never `@erp/blocks-staff` (main entry),
  `@erp/api-contract-admin`, `@erp/server-admin`, `apps/admin`. `packages/blocks-staff/src/workspace/**`
  imports only `@erp/blocks`, `@erp/ui`, `@erp/i18n`. `apps/client` imports neither
  `apps/workspace` nor any `blocks-staff` entry. `tools/checks/layout.mjs` lists `apps/workspace`.
- Development: `pnpm dev:workspace` (port 5175, API 3005, `WORKSPACE_HOST=work.localhost:5175`);
  `tools/dev/stack.mjs` starts it; the browser suite's set-up too.

## 5. Isolation, sign-in and permissions

What changes:

- **A new tenant table** (`tenant.script_invocations`, T19A): in K1's table census with its row
  factory; protected; read through tenant procedures only.
- **A new credential on `/api/v1`** (T19C): the run token. It names its tenant and its run; the
  run's row decides its life.
- **Two platform functions** callable by the client role (T19A), returning no code.
- **Staff side** (T19B): four permissions; publishing needs two people or a step-up; the tick
  reaches tenant databases as `'ops'` only from `packages/server-admin/src/scripts/`.
- **A third host serving a tenant** (T19W) and a second bundle of staff-only code.
- **The console** (T19S): layout hides, the API decides; a host hook in `@erp/blocks`.

Cases added to the isolation suite (K1, `packages/server/test/isolation/`), each named for the
K1 census:

1. `scripts.installed`, `scripts.runs`, `scripts.runGet` of tenant A from tenant B's host and
   session: nothing of A (`NOT_FOUND` or empty).
2. A run token of tenant A sent to tenant B's host: `401` before any read of B.
3. A token after 60 seconds; after its run finished; with a changed secret; with another run's id
   and its own secret: `401`.
4. A token whose script was killed, or whose tenant was blocked: `401` within 15 seconds (the
   test clears the cache).
5. A token on `/api/rpc`: `401` (part 9 2.7). A token for a procedure without `publicApi`: `404`.
6. The script principal reads only what its role reads: a type outside the role is
   `NOT_FOUND`; a hidden field is absent; records it creates have no owner.
7. `scriptApi.connector` by an API key (`erpk1_`): `NOT_FOUND`; a connection not on the version's
   list: `connection_not_allowed`; a connection whose host changed: `connection_changed`; the 51st
   call of a run: `limit_calls`.
8. A test run's token: every `change` procedure `FORBIDDEN` (`script_read_only`); `scriptApi.connector`
   `test_no_calls`.
9. As `erp_client`: `select` on every `platform.script*` table is `42501`;
   `script_run_target(B, …)` from A's process returns B's row (the functions trust their caller,
   tenancy §3), so the test proves the server always passes the host's tenant.
10. `tenant job scripts.cleanup`: the job of tenant A touches no row of B.
11. Workspace (T19W): the client deployment does not resolve `WORKSPACE_HOST`; the workspace
    deployment answers `404` for any other host, `404` on every route for a tenant without
    `staff`, and refuses a session cookie issued for tenant one's own host (its `host` differs,
    T01A) and a session of another tenant.
12. Script results (2.23): a member who does not cover the role gets `NOT_FOUND` from a script
    data source and `logs: null` with `logsHidden: 'role'`; a workflow whose principal does not
    cover the role fails its step with `script_exceeds_principal` and stores no output.

The permission matrix (K2, `tools/kpi/k2.mjs`): `scripts.installed`, `scripts.runs`,
`scripts.runGet` against every role kind of the matrix, with and without `manageMembers`.

The staff matrix (part 12's `packages/server-admin/test/staff-roles/matrix.test.ts` and
`coverage.test.ts`): every `scripts.*`, `staff.stepUp` and `console.*` procedure against
`owner`, `support` and a custom role. Guarded publish (`packages/server-admin/test/scripts/`):
the author cannot approve in two-person mode, even after a step-up; alone, approval without a
consumed step-up is refused and with it is flagged; a step-up is used once and expires after 300
seconds; two-person mode stays on after the second publisher is disabled; a role wider than the
grant's member is refused at activation with `run_as_exceeds`; an ended grant before
`submitted_at` is `grant_invalid`; a support user cannot read a script's source.

Sandbox (T19A, `packages/script-sandbox/test/`): the compiler refuses its corpus of forbidden
shapes; the runtime refuses a `fetch` to any origin but `apiBase` and counts calls; the stand-in
stops at the wall clock, refuses more than 1 MB of output, keeps at most 200 log lines; the
stand-in throws at start-up in production; no file outside `test` folders imports
`@erp/script-sandbox/testing` (part of the check `script-sandbox`, which also fails on any
`child_process` import in `packages/server`, `packages/server-admin` or apps outside
`packages/script-sandbox/src/local.ts`).

Console (T19S): a published layout that puts `console.staffRoles` on the `support` profile shows
nothing of it to `support` and every call of it is `403`; `console.publish` refuses an unknown
block type, a record type, and a profile with rules; preview mutations make no call.

Bundles: `pnpm check:markers` (T19W extends it): no `STAFF_ONLY::` marker in `apps/workspace/dist`,
no `STAFF_WORKSPACE::` marker in `apps/client/dist`.

**What the independent reviewer must examine** (a Claude review that did not see the work, per
`docs/REQUIREMENTS.md` section 12):

- T19A: the two platform functions (trust of the tenant id, no code returned, grants); the token
  format; the stand-in's start-up refusal and that no platform process loads a script; the runtime's
  `fetch` guard; the dispatch Worker's signature check and the outbound Worker.
- T19B: approval rules and the stickiness of two-person mode; step-up storage and single use;
  activation's grant and cover check reading the right member; that the tick's `'ops'` reach is
  limited to what activation and notices need; that no staff audit row holds source text.
- T19C: the credential's `verify` (each refusal); `readOnly`; the cover rule at every way out
  (2.23); `scriptApi.connector`'s list and host checks; the request ids that mark script changes;
  the permissions §5.2 sentence against the code.
- T19W: the host alias (only in the workspace deployment, only `WORKSPACE_HOST`, only a tenant
  with `staff`), sessions on the workspace host, the bundle boundary.
- T19S: the host hook adds no path around the staff gate; the type-only import rule;
  `consoleVisibleBlocks` can only hide.

## 6. Frozen contract clauses changed

Standing consent applies (`docs/DECISIONS.md`, `OWNER:` line D11). Each changed file gets a
`- CONTRACT` line in `docs/DECISIONS.md` (the form of `docs/design/part-00.md`), `pnpm
contract:record` updates the manifest, the step is independently reviewed, and `node
tools/checks/frozen.mjs --reviewed` passes at acceptance. New sentences are appended; clause
numbers do not move. No frozen test file is edited: new behaviour gets tests in new files
(`packages/db/test/platform-api-scripts.test.ts`, `packages/server/test/scripts/*`).

| Track | File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- | --- |
| T19A | `docs/contracts/tenancy.md` | §3, the function table | Two rows: `script_run_target(tenant_id, script_id, key)` and `scripts_of_tenant(tenant_id)` with the returns and behaviour of 3.1; "neither returns a script's source or compiled code". | 2.10 |
| T19A | `packages/db/test/contract/client-role.allow.json` | §1 | `EXECUTE` on the two functions, only if this file (not `client-role.extras.json`) lists function grants when the step runs. | 2.10 |
| T19C | `docs/contracts/tenancy.md` | new §6.5 (after part 9's §6.4) | "A script run token `erps1_<tenant>_<run>_<secret>` is accepted under `/api/v1` only while its run is `running`, before its 60-second expiry, for the tenant of the hostname, and while the script is not stopped and the tenant's scripts are not blocked. It acts as the script's declared role through `buildServicePolicy`; a test run's token is read-only." | 2.12, 2.25 |
| T19C | `docs/contracts/permissions.md` | §5.2 | Appended: "A script's logs and saved outputs (part 19) are shown only to a principal whose rights cover the script's declared role (`coverIssues` empty), and script rows are never cached; so nothing reaches a caller that its own store would refuse." | 2.23 |
| T19C | `docs/contracts/configuration.md` | the workflow body clause (part 8) and the data source body clause (part 9) | The step type `script` and the data source kind `script` with their members (4.3). | 2.22 |
| T19W | `docs/contracts/tenancy.md` | §6.1, new §4.4 | §6.1 appended: "In the workspace deployment the hostname `WORKSPACE_HOST` stands for `WORKSPACE_TENANT_HOST`." §4.4: the alias of 2.36 and that no other deployment resolves it. | 2.36 |

T19B and T19S change no frozen file. `packages/blocks/test/contract/*` stays green: `host` is an
optional member and the hooks are new exports.

## 7. What people using the app notice, and how it is kept small

- **Tenants:** nothing until staff switch `scripts.core` on for them and publish a script. Then a
  Scripts page in settings, script steps in the workflow editor, script data sources, and audit
  rows `script.*`. A tenant who edits a role used by a script pauses that script (`role_changed`)
  until staff publish again; the Scripts page and the run say so.
- **Tenant number one:** a second address, the workspace, with the same app plus staff-only
  blocks. Its users sign in there once; passkeys and Google or Microsoft continue on the tenant's
  own address.
- **Staff:** the console is rebuilt from blocks (BUILD_ORDER, part 19). It looks the same: the
  default layout reproduces today's screens and each role sees what its permissions allow.
  Addresses become `/p/<page>`; old addresses redirect. Publishing a script takes up to a minute
  (the tick) and asks for an authenticator code while the company has one publisher.

## 8. Stand-ins, and lines for `docs/HUMAN_TODO.md`

Stand-ins: the local sandbox (2.8) for every test and the local stack; the fake egress of part 8
for connector calls; a fake dispatch server (`packages/script-sandbox/test/fake-dispatch.ts`) for
the Cloudflare adapter's tests. The Cloudflare request shapes are written from memory (2.4).

Lines (section "Part 19: staff scripts and the staff workspace"):

1. Open a Cloudflare account and subscribe to Workers for Platforms (about $25 a month, decision
   018); create the dispatch namespace `erp-scripts`. Confirm in the dashboard.
2. Deploy `tools/script-sandbox/cloudflare/outbound.mjs` and `dispatch.mjs` with Wrangler as its
   `README.md` says; set the dispatch Worker's secret `SCRIPT_DISPATCH_SECRET`; turn Workers Logs
   off for both and for the namespace (decision 018: the provider keeps no console output).
   Confirm: `pnpm test:live scripts` (deploys a no-op script, runs it against the hosted staging
   tenant, checks that a call to another host is refused, removes it).
3. Create an API token limited to "Workers Scripts: Edit" on that account; set on the client
   project, the admin project and the worker host: `SCRIPT_SANDBOX=cloudflare`, `CF_ACCOUNT_ID`,
   `CF_API_TOKEN`, `CF_DISPATCH_NAMESPACE=erp-scripts`, `SCRIPT_DISPATCH_URL`,
   `SCRIPT_DISPATCH_SECRET`.
4. Re-read decision 018's vendor facts (prices, limits, Dynamic Workers) and note the date in the
   decision record. If a request shape in `packages/script-sandbox/src/cloudflare.ts` was not
   verified by the build, verify it now with step 2's live check.
5. Switch `scripts.core` on for a tenant only when a script is sold; set `scripts.runs_month` per
   tenant if the default does not fit.
6. Workspace: create the hosting project `workspace` from `apps/workspace` (region Frankfurt) with
   the client project's database settings, `TENANT_SECRETS_KEYS`, `RESEND_API_KEY`, `EMAIL_FROM`,
   `APP_DOMAIN`, `TENANT_DOMAIN`, `SENTRY_DSN`, `WORKSPACE_HOST=work.vanyretechnologies.com`,
   `WORKSPACE_TENANT_HOST=<tenant one's subdomain>.vanyreapp.com`; add that domain. Confirm:
   `https://work.vanyretechnologies.com/api/health` answers 200 and the sign-in page shows tenant
   one's logo.
7. Before the first flagged publish is relied on, run `pnpm scripts:flagged` and have it
   reviewed independently (decision 027), then again after every flagged publish.

## 9. Tests and measurements

| Track | Suites | KPIs |
| --- | --- | --- |
| T19A | `packages/script-sandbox/test/{compile,limits,local,cloudflare,config}.test.ts`, `packages/script-sdk/test/runtime.test.ts` (the runtime under Node with a fake API server), `packages/db/test/platform-api-scripts.test.ts`, migration tests, K1 census for the table | K1, K4 (migrations), KS1 (compiler corpus 100 %), KS2 (stand-in limits) |
| T19B | `packages/server-admin/test/scripts/{rules,procedures,approve,step-up,activate,tick,sweep}.test.ts`, the staff matrix, `e2e/admin/scripts.spec.ts` (write, test is "not available", submit, step-up, approve, activation refused for a role beyond the grant, then accepted) | staff matrix, KA, KB, K7 |
| T19C | `packages/server/test/scripts/{token,credential,run,connector,cover,cleanup,step,datasource}.test.ts`, the K1 cases of section 5, K2 lines, `packages/server-admin/test/scripts/test-run.test.ts`, `e2e/scripts.spec.ts` (end to end: staff publish, a button workflow runs the script, the record appears, the tenant sees the run, staff kill it, the next click fails) | K1, K2, KS3 (attack suite 0 escapes), KS4 (one indexed read per token check), KA |
| T19S | `packages/blocks/test/host.test.tsx`, `packages/server-admin/test/console/{store,validate,default}.test.ts`, `apps/admin/test/console/{resolve,visible,legacy}.test.ts`, the staff matrix, `e2e/admin/console-layout.spec.ts`, every existing `e2e/admin/*` spec passing through the new screens | KA, KB, K7, K4 (migration), KS5 (default layout equals the hand-built console: every screen reachable for `owner`, `support` sees the same screens as before) |
| T19W | `packages/server/test/workspace/{host,session}.test.ts`, the markers check, `apps/client/test/app.test.tsx`, `e2e/workspace/workspace.spec.ts` | K1 (case 11), K6 (client shell not larger), KA |

Track KPIs (defined in the specs): KS1 to KS5 are test suites run by `pnpm accept:run --only …`.

## 10. Interfaces other parts rely on, and assumptions

### 10.1 For TF14 (languages)

- Catalog namespaces added: `scripts` (tenant, T19C), `staffws` (workspace, T19W), and in the
  admin catalog `admin:scripts.*` (T19B), `admin:console.*` (T19S, the console's chrome, the
  profile panel, the default layout's labels) and `admin:stepUp.*` (T19B). Every text of a console
  block lives in the admin catalog under the block's own prefix (`admin:<screen>.*`, as today).
- The console layout is a format-2 document of kinds `nav_item`, `page`, `role` whose labels are
  language maps; it adds no object kind, so `LABEL_MEMBERS` needs no entry. Its labels are edited
  in the console editor (`/console/edit`); TF14's label editor may offer the console document as a
  further target through `console.draftGet` and `console.draftApply` (staff permission
  `console.layout`). `defaultConsoleDoc()` writes `{ en: … }` only.
- TF14's two language screens are staff blocks: `console.languages` and `console.language` in
  `packages/blocks-staff/src/console/`, entries in `CONSOLE_BLOCKS`, pages in `defaultConsoleDoc()`
  ("Add a console block" in `docs/HOWTO.md`); the tenant tab `console.tenantLanguages`. The routes
  `/languages` and `/languages/$tag` are legacy redirects (2.33). The `console-routes` check refuses
  hand-built routes.
- The staff member's language: `LanguageMenu` sits in the console's staff header
  (`apps/admin/src/console/ConsoleShell.tsx`) and on the login page; `apps/admin/src/locale.ts`
  stays where TF14 puts it.
- The workspace mounts the client app through `@erp/client/app`, so TF14's client changes
  (`LocaleGate`, `remote(tag)`, the `locales()` plug-in) reach it when made in `apps/client/src`;
  `apps/workspace/vite.config.ts` uses the same plug-in.
- Not translated: script logs, compile diagnostics (from swc and staff code), a script's
  `error_detail`.

### 10.2 For later parts

- "Add a console block" (`docs/HOWTO.md`): a folder in `packages/blocks-staff/src/console/`, an
  entry in `CONSOLE_BLOCKS`, a page in `defaultConsoleDoc()`, catalog keys; never a route.
- "Add a workspace block": a folder in `packages/blocks-staff/src/workspace/`, feature `staff`.
- `useHostQuery`, `useHostMutation`, `HostCalls` of `@erp/blocks`.
- `runScript` and `ScriptTarget` for a further hook; `defineScriptOperation`;
  `ApiPrincipal.kind === 'script'` and the request id prefix `script:`.
- `@erp/script-sdk` `SDK_VERSION` 1: a later SDK adds members only; a breaking change is version 2
  beside 1 (each version records `sdk_version`).

### 10.3 Assumed of parts not built (the planner checks each against the code)

- T02A: the staff worker and the admin cron route; `defineJob`, `defineSchedule`, `ctx.commit`,
  `again`; the K1 rule for jobs; the tenant's primary host for links from jobs.
- T04: `readOnlyPolicy`, `GRANT_KEYS` with `manageMembers` and `config.edit.workflows`,
  `ProcedureMeta.grant` as a list, format 2, `DraftSource` (T19S adds `kinds` if absent), the
  draft operations, `resolveConfig` per role, the registry used by the builder.
- T05: `totpCode` and the staff authenticator rows reachable from `packages/server-admin/src/auth/`.
- T06C: `checkQuota`, `defineQuota`, `fair-use.ts`, `chargeRate`.
- T08A: `callConnector` with `source`, `tenant.integration_connections` with `key` and `host`.
- T08B, T08D, T08E: `defineStepType`, the editor's `steps/<type>.tsx`, `defineStepRunner`,
  `StepContext` with the principal's policy and grants, `workflowPublishIssues`.
- T08C, T12D: `coverIssues(holder, role)` (part 12 keeps the name and shape).
- T09A: `defineApiCredentialKind`, `ApiPrincipal`, `withKeyAccess`, the `/api/v1` stage; T19C adds
  `feature`, `quota` and `readOnly` to the kind or principal when absent (one line each in the
  stage).
- T09F: `defineDataSourceKind`, `DataSourceBody`, the data source editor.
- T11D: `defineAlertRule`, `raiseAlert`, the usage view of a tenant.
- T12A, T12G, T12H: `STAFF_PERMISSIONS` with `owner` holding all; `platform.staff_grants`
  (columns of part 12 3.x); `'ops'` and its check; no tenant database in staff requests.
- T01A, T01C: the host stage after 1.11 and the `staff` feature key; `auth.session.host`.

If an assumption does not hold when a step starts, the step stops and reports; it does not rebuild
the other track's interface. Where a name on `main` differs, the code on `main` is right.

### 10.4 Shared files

All additions are single lines or one new case; none rewrites.

| File | Tracks (and others) | What |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T19A, T19S, T19W (T08A, T08B, T20) | packages, rules |
| `tools/checks/index.json`, `tools/checks/egress-allow.json` | T19A (T08A, T09C) | the `script-sandbox` check; the adapter file |
| `tools/checks/markers.mjs` | T19W (T20) | the workspace build |
| `packages/blocks-staff/package.json`, `src/index.ts` | T19W, T19S, T19B | exports; registrations |
| `packages/blocks/src/hooks.ts`, `contract.ts` | T19S (T09F, T10B) | `host` |
| `packages/runtime/src/AppRuntime.tsx` | T19S (T04) | the `host` prop |
| `packages/api-contract-admin/src/contract.ts`, `roles.ts` | T19B, T19S (parts 11, 12, 34) | groups, permissions |
| `packages/server-admin/src/procedures/index.ts`, `audit.ts` | T19B, T19S | handlers, read-only list |
| `apps/admin/server/worker.ts`, the admin cron route | T19B (T11D, T11E, T11F) | the tick |
| `packages/server-admin/src/fleet/rules.ts` | T19B, T19C (T11D, T11E, T11F) | alert rules |
| `packages/db/src/schema/platform.ts`, `tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T19A, T19S | tables |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T19C | groups |
| `packages/config/src/features.ts`, `fair-use.ts` | T19C | key, limits |
| `packages/server/src/api-keys/credentials.ts`, `stage.ts` | T19C (T09A) | the kind; `feature`, `quota`, `readOnly` |
| `packages/workflow/src/steps/index.ts`, `packages/server/src/workflows/steps/index.ts`, `packages/builder/src/workflow-editor/steps/` | T19C (T08B, T08E, T08D, T13B) | the step type |
| `packages/server/src/datasources/kinds.ts`, `packages/config` data source body | T19C (T09F) | the kind |
| `packages/server/src/jobs/index.ts` | T19C | the job |
| `packages/server/src/app.ts`, `middleware/host.ts`, the tenant-state stage | T19W (T01A) | the alias |
| `apps/client/src/main.tsx`, `views/shell.tsx`, `views/builder.tsx`, `package.json` | T19W (T04, T13A) | the registry context, the entry |
| `apps/client/src/router.tsx`, the settings menu | T19C | one route, one line |
| `apps/admin/src/router.tsx` | T19B, T19S | routes; then the console's router |
| `packages/i18n/locales/*` | all | own namespaces |
| `docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `HUMAN_TODO.md`, `THREAT_MODEL.md`, `DECISIONS.md`, `BUILD_REPORT.md`, `.env.example`, `THIRD_PARTY.md` | all | added lines only |

## 11. Corrections

To `autobuild/tracks.json`:

- Replace T19 ("Staff scripts and the staff workspace", 11 steps, needs T08A, T08E, T09A, T09F,
  T11C, T11D, T11E, T11F, T12A, T12H) by five tracks, part 19, branch
  `claude/final-build-<id in lower case>`:
  - **T19A** "Script sandbox, SDK and script tables" (F18, needs `[]`, 13 steps);
  - **T19B** "Staff scripts: authoring, approval, activation" (F18, needs `["T19A", "T12H", "T08A",
    "T08C"]`, 14);
  - **T19C** "Scripts run in the tenant: workflow steps and data sources" (F18, needs `["T19B",
    "T08E", "T09A", "T09F"]`, 15);
  - **T19S** "Console layout per staff role" (F18, needs `["T19B", "T12I", "T06B", "T09A",
    "T09C"]`, 16);
  - **T19W** "The staff workspace app" (F18, needs `["T01A", "T01C", "T04"]`, 9).
  Total 67 steps. T19A starts today. Why the needs differ from the old list: T11C to T11F, T12A and
  T12H are reached through T12H and T12I (part 12 needs part 11); T09F and T08E only for running;
  the console needs every track that adds a console screen (parts 6, 9, 11, 12), the workspace
  needs none of them.
- **TF14** needs `T19B`, `T19C`, `T19S`, `T19W` in place of `T19` (each adds catalog text; T19S
  holds the console blocks its two screens become).

To `docs/plan/BUILD_ORDER.md`, part 19: "Needs first" also F9 (part 4: per-role apps, the builder,
the draft operations), S2 (the job worker and the staff worker), S4 (quotas), S5 and S8 (part 11:
every staff screen the console converts); size about 67 steps and 9 / 7 thousand lines, not 11
steps: the roadmap counted neither the conversion of the console screens parts 6 to 12 add nor the
staff side after part 12 (activation through the ops role). "What the owner has to do": also a
hosting project and a domain for the workspace.

To `docs/plan/ROADMAP.md`, F18: outside calls of scripts go through the tenant's connections and
the gate of part 8, not through an allow-list of hosts in the sandbox (2.5); the five hooks are two
plus workflows (2.22); the third app is `apps/workspace`, which holds no staff-only code of its own,
so `CLAUDE.md`'s four staff packages stay four (2.37).

To `docs/plan/decisions/018-staff-script-sandbox.md` (for whoever next edits it): the wall clock is
15 seconds at most (2.9); logs are shown by the cover rule instead of masked (2.24); a test runs
read-only in the target tenant (2.26); a rollback is a new version through approval (2.13); the
step-up is an authenticator code (2.15); scripts are platform data, not a configuration kind (2.10).

To `autobuild/audit/code-facts-and-contracts.md`, row F18: "the CLAUDE.md rule changes with a third
app" does not hold (2.37); F18 changes tenancy §3, §4, §6 and permissions §5.2 (section 6).

To `docs/plan/DATA_MODEL.md`: `script` is `platform.scripts` with `platform.script_versions`;
`script_invocation` is `tenant.script_invocations`.

Not settled, and what was chosen:

- The Cloudflare request shapes, binding names and limit names are from memory (2.4); the step
  checks the documentation, else the live check of section 8 settles them.
- The per-tenant defaults (60 runs a minute, 50,000 a month) and the per-script defaults are
  decision 018's where it has them and the designer's otherwise; staff change them as data.
- The exact list of console blocks follows the routes on `main` when T19S starts (2.32).
