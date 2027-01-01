# Design of part 8: workflows, the gate for outgoing calls, connectors (F5 and part of F8)

Part 8 of `docs/plan/BUILD_ORDER.md`: work group F5 of `docs/plan/ROADMAP.md`, with the gate for
outgoing calls and the connectors of F8. Decision records: 016 (jobs and the workflow engine),
012 (whose rights a workflow uses), 018 and 025 (the gate), 009 and 011 (configuration objects,
builder permissions), 017 (formulas). Requirement ids `Q8.<n>`. Migration block `0800` to `0899`.

| Track | Holds | Needs | Steps | Migrations (tenant) | Spec |
| --- | --- | --- | ---: | --- | --- |
| T08A | The gate for outgoing calls (`@erp/egress`), connections with encrypted secrets, the connector registry, the Connections page | none | 15 | `0800`, `0801` | `autobuild/archive/T08A/SPEC.md` |
| T08B | The workflow format and its pure interpreter (`@erp/workflow`) | none | 8 | none | `autobuild/archive/T08B/SPEC.md` |
| T08C | Workflows in the configuration: the object kind, the `runWorkflow` action, formula checks, run-as rules, the service policy | T04, T07B, T08B | 9 | none | `autobuild/archive/T08C/SPEC.md` |
| T08D | The visual workflow editor in the builder | T08C, T08A, T07A | 11 | none | `autobuild/archive/T08D/SPEC.md` |
| T08E | The engine: triggers, steps, approvals, schedules, incoming calls, limits, run history | T02A, T03, T07A, T08A, T08C, T08D | 20 | `0820` to `0824` | `autobuild/archive/T08E/SPEC.md` |

Requirement ids per track: T08A `Q8.1` to `Q8.15`, T08B `Q8.20` to `Q8.27`, T08C `Q8.30` to
`Q8.38`, T08D `Q8.40` to `Q8.48`, T08E `Q8.50` to `Q8.69`; they are listed in the five specs.

No platform migration and no online step in this part. Free numbers `0802` to `0819` and `0825`
to `0899` stay for repairs inside the same tracks (T08A uses `08xx` below `0820`, T08E from
`0820`).

Words used below. A *workflow* is a configuration object that says "when this happens, do
these steps". A *trigger* is what starts it. A *run* is one execution of a workflow; a *step
run* is one step of one run. The *principal* of a run is whose rights it uses: the person who
triggered it, or a *service role* named on the workflow. The *gate* is the one piece of code
through which a tenant's configuration may call a server outside the platform. A *connector*
is a kind of outside system the platform has approved (code: what hosts, what operations); a
*connection* is one tenant's account with it (data: settings and encrypted secrets). A
*secret box* is a secret value encrypted with a key that belongs to one tenant.

## 1. What this part delivers, and what stays out

Delivered. Tenant administrators can build workflows in the builder with a visual editor:
a trigger (a record is created, changed or deleted, with a condition; a schedule; a button on
a page; a signed call from an outside system) and a tree of steps (condition, create a record,
update a record, send an email, notify people, ask for an approval, wait, call a connector).
Workflows are configuration, so they get draft, preview, publish, rollback and template
upgrades like everything else. A workflow runs as the person who triggered it or as a service
role that only someone holding all its rights can attach. Runs are executed by the job worker
of part 2, one job per step, with every wait stored as a durable row and every database effect
done exactly once. People get approvals in an inbox, with escalation after a due time.
Administrators see the run history with the reason of every failure, cancel and retry runs,
manage incoming endpoints, and see their usage against plan limits. Every call to an outside
system passes one gate that refuses private and internal addresses, allows only the hosts of
approved connectors, and adds secrets that no API ever returns.

Out of this part, each with its owner: loops and "for each" steps, branches that join again,
sub-workflows (not planned; a later step type); the AI step (F13, T13B); the staff script step
(F18, T19); the "API call" trigger (F6, T09A calls `workflows.start`); outgoing webhooks of F6
(T09A, through this part's gate); the query builder, saved views, data sources and scheduled
imports (rest of F8, T09B); connectors that need an OAuth sign-in with the outside system;
fixed outbound addresses for tenants who allow-list callers; approving by replying to an email;
a delete-record step.

## 2. Design decisions

Each entry: the fork, the choice, the reason, the rejected option.

### Tracks

**2.1 Five tracks, two of them start today.** The gate and the connections (T08A) need nothing
that is not merged: they touch new tables, a new package and new pages. The workflow format and
its pure interpreter (T08B) are a package that imports nothing of the workspace. Both start
today. Putting workflows into the configuration (T08C) must wait for part 4, which rewrites
`packages/config` and the builder procedures, and for the formula language (T07B), whose
checker validates every condition and value. The editor (T08D) and the engine (T08E) both need
T08C. The engine also needs the job worker (T02A), notifications (T07A) and record history with
repeat-safe saves (T03, see 2.4). Rejected: one track (it would wait for T03 before any line of
the gate is written, and run about 60 steps in a row); the gate and the connections as two
tracks (the connections' test call is the gate's first user; nothing would run in parallel).

**2.2 The engine needs the editor (T08E needs T08D).** The acceptance of the part is a person
building a workflow in the editor, publishing it, and seeing it run. That proof belongs to the
track that makes workflows run. T08D is short and starts when T08C, T08A and T07A are merged;
T08E also waits for T03, the longest chain in front of it, so the need is expected to cost no
time. Rejected: the full flow tested through the API only (nobody would have proven the editor
and the engine together); a test that runs "if the other track is merged" (a check that passes
by skipping is not a proof).

**2.3 T08C needs T07B, not T07D.** Conditions and values are formula texts checked by
`planFormula` of `@erp/records/formula` (T07B). Computed fields (T07D) are not used.

**2.4 T08E needs T03, for two reasons.** A trigger "when the stage changes" needs the value
before the change. The event payload is `{ typeId, id, version }` (records.md §6.12) and the
audit log is closed to the client role (tenancy.md §5.3); only the record history of T03
(`store.history`, `HistoryEntry.changes` with `[old, new]`) has it, read through the store of
the run's principal. And a step that creates or updates a record must happen once even when
its job runs twice: T03's `commandId` with `claimCommand` gives that, with the step run's own
command id. Rejected: a copy of old values in a workflow table (a second home of record data,
against `CLAUDE.md`); adding values to event payloads (records.md §6.12 says identifiers only,
for a good reason: payloads sit in the queue).

### The gate for outgoing calls (T08A)

**2.5 One package, `@erp/egress`, and one way out.** The gate is a server-only package that
imports Node built-ins only (`node:dns`, `node:https`, `node:net`, `node:crypto`). Everything a
tenant's configuration can make the server call (connector calls now; outgoing webhooks of F6,
push endpoints of T07A, data sources of F8 and staff scripts of F18 later) goes through
`egress.request`. A new check `egress-only` fails on any other outgoing call in server code
outside a short list of files that call the platform's own vendors at fixed hosts (Resend,
Stripe, Vercel, Anthropic, Sentry). Reason: decision 025 ("all tenant-configured outbound calls
leave through one gate") and decision 018. Rejected: a function inside `packages/server` (the
sandbox of F18 and the worker would have to import the whole server to reach it).

**2.6 The address that was checked is the address that is called.** The gate resolves the host
itself (`dns.lookup` with `all: true`), refuses the call when any address is not public, and
connects to the checked address through `https.request` with a `lookup` option that returns
that address, with the original host as TLS server name. Reason: a check of the name followed by
a second lookup at connect time can be turned around by a DNS answer that changes in between
(rebinding). The address classes come from `net.BlockList` (built in): every IPv4 and IPv6
special-purpose range (loopback, private, shared 100.64/10, link-local with the cloud metadata
address, multicast, documentation, benchmarking, reserved, unspecified), and for IPv4-mapped,
NAT64 (`64:ff9b::/96`) and 6to4 (`2002::/16`) addresses the embedded IPv4 address is checked
too. The list is written from memory: the step checks it against the IANA special-purpose
registries if they can be reached, otherwise keeps it and adds the line of section 8.

**2.7 What the gate refuses before any lookup.** A scheme other than `https`; a user name or
password in the URL; a host that is an IP literal (a connector always names a host); a port
other than 443 (a policy may allow others; no built-in connector does); a host that matches no
pattern of the call's policy; a host on the platform's block list (`EGRESS_BLOCKED_HOSTS`, a
comma list of host patterns read at start-up; an invalid entry is a start-up error); a host
under one of the platform's own domains (`APP_DOMAIN`, `TENANT_DOMAIN` and the fallback and
download domains when set), so a workflow cannot call the platform itself, its own incoming
endpoint included. Each refusal has its own code (section 4.1).

**2.8 Redirects, sizes and time.** A redirect is not followed unless the policy allows it, and
then each hop goes through the whole check again (at most 5). The request body is at most
256 kB, the response is read up to 1 MB (more is the error `response_too_large`), the whole
call ends after 10 seconds by default and never later than 15 seconds, which fits the job
limit of 20 seconds of part 2. Headers `host`, `connection`, `transfer-encoding`, `upgrade`,
`proxy-*` and `te` cannot be set by a caller. The gate sends `user-agent: ERP-Connector/1` unless
the connector sets one. Rejected: following redirects by default (a public host can redirect
to an internal one; the re-check makes it safe, but no built-in connector needs it).

**2.9 Secrets are added inside the gate and never come back.** A request may hold the
placeholder `{{secret:<name>}}` in header values and in the URL path or query. The gate replaces
placeholders with the values it was handed, after every check of the host, and never returns
the replaced request: the call record it returns has the placeholders. Any occurrence of a
secret value in the response body or headers is replaced with `[secret]` before the response
leaves the gate, so an outside system that echoes a header cannot leak it into a run. Rejected:
connectors building the final headers themselves (a bug in one connector would put a secret in
a log line).

**2.10 The gate ignores proxy settings.** It connects directly, because a proxy would make the
address check meaningless. In production (Vercel functions, the worker host) there is no proxy.
The build machine's proxy is not used: tests run against a local server through the test
factory of `@erp/egress/testing` (2.11), and the one live call is a `pnpm test:live egress`
check for a hosted machine (section 8).

**2.11 Tests can reach a local server, production never can.** `createEgress(opts)` takes a
resolver and a list of extra allowed addresses only through `@erp/egress/testing`
(`createTestEgress`). The package's default export `egressFromEnv(env)` has no such option and
reads no variable that opens one. A check (part of `egress-only`) fails when a file outside
`test` folders imports `@erp/egress/testing`. Server code reaches the gate through the adapter
`packages/server/src/adapters/egress.ts`, which uses a file-writing fake when
`FAKE_EGRESS_DIR` is set (browser suites and local development), like the fake inbox: with the
fake set by mistake in production, no call leaves the platform, which fails safe. Rejected: an
environment variable that allows loopback addresses (one wrong setting in production would
open the internal network).

### Connectors and connections (T08A)

**2.12 A connector is code; a connection is tenant data.** Connector types are registered in
`packages/server/src/connectors/registry.ts` with `defineConnector` (the "integration" extension
point of `docs/plan/ARCHITECTURE.md`): key, feature key, allowed hosts, settings, secret names,
operations. A connection is a row of `tenant.integration_connections`: which connector, its
host, its settings and its secret box. Reason: secrets must never sit in a configuration
document (documents are copied into versions, templates, previews and exports), and an
account with an outside system belongs to one tenant's environment, not to a template.
Rejected: connections as configuration objects (rolling back a configuration would roll back a
credential; a template would carry one tenant's account).

**2.13 Two connectors to start with.** `http` (feature `connectors.http`): calls to one HTTPS
host that the tenant enters (`baseUrl`), with no authentication, a bearer token, a user name
and password, or a key in a named header; operation `request` (method, path under the base
URL, query, JSON body, expected JSON output fields). `slack` (feature `connectors.slack`): a
packaged connector with a fixed host `hooks.slack.com` and the secret `webhookPath`; operation
`post_message` (`text`). Slack proves that a packaged connector with fixed hosts works; its
request shape is written from memory, so the step checks Slack's documentation if it can be
reached and otherwise adds the line of section 8. The platform "approves" a connector by
shipping it in code and by staff turning its feature key on for a plan or tenant
(`docs/REQUIREMENTS.md` section 14, C6: tier 2 and above to start with, which is a plan
assignment, not code). Rejected: more packaged connectors now (each needs a vendor account to
prove it); OAuth connectors (a redirect flow per vendor; later).

**2.14 One key per tenant, derived, never stored.** `TENANT_SECRETS_KEYS` holds one or more
master keys (`<kid>:<base64 of 32 bytes>`, comma-separated; the first seals, all open). The key
of tenant T is HKDF-SHA256(master, salt `erp-tenant-secrets-v1`, info `T`). A secret box is
`{ v: 1, kid, iv, tag, data }` (AES-256-GCM, 12-byte random iv, base64 parts) over the JSON map
of secret names to values, with additional data `<tenant id>:<owner id>` so a box copied to
another row or tenant does not open. The variable is set on the client API and the worker,
never on the admin API, so the staff side can read the ciphertext of a tenant table (today it
can reach tenant tables) but cannot open it. Without the variable, sealing fails with
`secrets_unavailable` and nothing is stored. Reason: decision 018 and DATA_MODEL ("encrypted with
a per-tenant key"); deriving the key needs no key table and no key service for now. Rejected: a
key table per tenant (a second secret to protect, and the master key still needed to wrap it);
a key-management service (a new vendor; when F12 adds one, `kid` lets the boxes move).

**2.15 Secrets are write-only.** No procedure returns a secret value. `connections.list` names
the secrets and says whether each is set. An update sets a value, clears it (`null`) or leaves
it. A planted secret is searched for in every output, log line, audit row, event payload and
call record by a test (KW2).

**2.16 Who manages connections.** The grant that edits workflows: `config.edit.workflows` when
`GRANT_KEYS` holds it at the time the step is built (T04 merged), else `customize`; T08C
changes it to `config.edit.workflows` if T08A was built first. `customize` implies all builder
grants after T04 (part-04 design 4.3), so no tenant loses access. Reason: a connection is only
useful in a workflow; one grant keeps "who can make the platform call outside" in one place.

**2.17 A call record for every call.** `tenant.connector_calls` keeps method, host, path with
placeholders (never the query, which may hold data), status, error code, duration and sizes,
the source (`test` or `workflow`) and the run and step. No body is stored. Administrators see
the last calls of a connection. Deleting old records (90 days) is a job of T08E, because T08A
has no job system to rely on.

### The workflow format (T08B)

**2.18 The steps form a tree.** Each step has at most one step before it; a condition has a
`then` and an `else` branch, an approval an `approved` and a `rejected` branch; branches never
join again. Reason: a tree cannot loop, its length is bounded by its size, the editor can draw
it as nested lists that work with a keyboard and a screen reader, and "what is known at this
step" is simply what the steps above it produced. Rejected: a general graph (needs cycle
checks, join semantics for variables and a canvas that is hard to make accessible); a step
that loops (decision 016's loop limit stays unused until such a step exists).

**2.19 At most 100 steps, and a run executes at most 200.** Decision 016's default of 100 steps
per run is the size limit of a workflow; the run limit of 200 is a guard that a tree never
reaches. Chain depth (a workflow's write triggering another workflow) is at most 5 (2.33).

**2.20 Formulas everywhere, never code.** Every condition and value is a formula text of part 7
(`{ formula: "…" }`), checked with the purposes `condition` and `value` of
`@erp/records/formula`. A text that goes to people (email subject and body, approval title) is a
*template*: language map of text with `{{ formula }}` placeholders (at most 20 per text). A
notification title and body and an approval title are *author text* in the sense of part 7
(2.4 there): only the placeholders `{record}`, `{actor}`, `{count}`, never formulas, because a
notification stores no record data and is drawn for each reader. `@erp/workflow` parses
templates and knows the shapes; it does not parse formulas (T07B is not merged when T08B is
built): checking goes through an injected checker (4.2a).

**2.21 What a formula can name.** In a workflow triggered by a record or by a button on a record
type: the fields of that record (the *trigger record*), as of when the step runs. Variables:
`old` (the trigger record before the change; record triggers that include `updated`),
`trigger_user` (a user; empty for schedules and incoming calls), `input` (an incoming call's
declared inputs), and the `saveAs` name of every step above: a created record (a record of that
type, its own fields only, no further dots) or a connector call's declared outputs. A
`deleted` trigger stands alone and names no field: the record is gone. Names are checked
against the tree: a variable from another branch is `unknown_name`.

### Workflows in the configuration (T08C)

**2.22 A workflow is a configuration object of kind `workflow`.** Decided by decision 016 and
009; not decided again. Format 2 of part 4 gains the kind without a new format version, as
part 4 added `theme` and parts 3 and 7 added members: no stored document changes, and a build
from before part 8 refuses a document with a workflow as `invalid_shape`, failing closed. The
body is validated by `@erp/workflow` (`workflowBodySchema`); `@erp/config` imports it, as it
imports `@erp/permissions` for roles. `resolveConfig` does not put workflows in its result
(only the kinds of §5 are there): no browser ever receives a workflow except the builder,
through the draft. Rejected: a table of workflows outside the configuration (no draft, no
rollback, no templates: decision 016 chose configuration for these).

**2.23 A button runs a workflow through a sixth action.** `ACTION_KINDS` gains `runWorkflow`:
`{ do: 'runWorkflow', workflowId, recordId?: Operand }`. Any block that binds events to actions
(the button first) can start a workflow; the server decides who may (4.5). An older client
ignores an action it does not know, with a console warning (`packages/runtime/src/actions.ts`
today). Rejected: a special block type with the workflow in its opaque settings (every block
that wants a "run" would need its own copy, and the reference would be invisible to the
missing-reference check).

**2.24 Problems show in the draft.** `stackIssues` reports a workflow's problems at
`objects.<id>` with the codes of 4.3 (`invalid_formula`, `missing_ref`, `run_as_required`, and
the others), so publishing is refused while one remains (configuration.md §4.5). The editor
gets the detail (step path, character positions) from `workflows.check`. Formula plans are
cached by the schema object and the hash of the body, so a draft read does not parse twice.

**2.25 A service role can be attached only by someone who holds all of it.** Decision 012:
"a named service role attached when the workflow was published by an admin who personally
holds every right in that role". The delegation check of F10 (part 12) is not built. Choice: a
pure, conservative function `coverIssues(holder, role)` in `@erp/permissions` (4.3): every grant
of the role is held; for every record type and action the role allows, the holder allows it
with no condition or with a deep-equal condition; every field the holder cannot see is hidden
for the role; every field the holder cannot change is read-only for the role (or hidden). It
refuses whenever it is not sure. It runs at `builder.publish` and `builder.rollback` for every
workflow with a service role whose body, or whose role's definition, differs from the
currently published one, with the acting user's published policy and grants; a refusal is
`VALIDATION` `{ path: 'objects.<id>', code: 'run_as_exceeds' }`. Template objects that a tenant
did not change, and staff upgrades, are not checked: staff wrote them. Part 12 replaces the
function's body with its general delegation rule, keeping the name. Rejected: no check until
F10 (any member with the workflow grant could run anything as an all-powerful role).

**2.26 Formulas can name only what their author can see.** At publish and in
`workflows.check`, formulas are checked with the fields hidden from the acting user removed
from the environment (`formulaEnv`'s `hidden` option), so a hidden field is `unknown_name`.
Reason: a condition on a field hidden from its author would let them learn its value by
watching what runs. Template objects the tenant did not change are exempt.

**2.27 A service role runs without a user.** `buildAccessPolicy(roles, { id: null })` gives
nothing (permissions.md §2.1). New pure function `buildServicePolicy(roles)`: the policy those
roles give a user, with every condition that names `user.id` made false (a run as a service
role has no "own records"). The actor of such a run has `userId: null`, so records it creates
have no owner. Rejected: a made-up user id for each workflow (it would appear as an unknown
person on records, in history and in the audit log).

**2.28 Run as the triggering person, or as a role.** `runAs: { kind: 'trigger' }` uses the
policy of the person who caused the trigger, loaded exactly as a request of theirs would be
(T07A's `recipientAccess` path). Schedules and incoming calls have no person: such a workflow
must name a service role (`run_as_required`). A record change made by the system (a link
cleared on delete, a number filled) has no person either: a `trigger` workflow is skipped for it
(reason `no_user`).

**2.29 Edit, publish and feature keys.** `builder.draftApply` needs `config.edit.workflows` for an
operation on a workflow (part 4's kind table gains the row). Features, checked as part 4
checks its own (`feature_off` at `ops.<index>`): any workflow needs `workflows.core`; a schedule
trigger `workflows.schedule`; an incoming-call trigger `workflows.incoming`; an approval step
`workflows.approvals`; a connector step `workflows.connectors` (and, at run time, the
connector's own key). What a published configuration already holds keeps running only while
its keys are on: a run whose key is off when a step starts fails with `feature_off`.

### The engine (T08E)

**2.30 One job per step, one transaction per effect.** Decision 016: each step runs as one job on
queue `automation` (job `workflows.step`, payload `{ runId, stepRunId }`). A step reads in one
short transaction, does its outside work (a connector call, an email) with no transaction
open, and records its outcome, the next step run and the next job in one `ctx.commit`. Record
writes go through the record store of the principal, with `commandId` = the step run's
`command_id`, so a repeated job replays the same write (T03). A connector call or an email can
happen twice after a crash between the call and its record; the `http` connector sends
`idempotency-key: <step run id>`, and an email step claims its row as part 7's emails do
(`sending`, then `sent`). Rejected: running the whole workflow in one job (a wait or an
approval would hold it; one failure would repeat everything before it).

**2.31 Waits, schedules and escalations are delayed jobs, and those are durable.** Part 2 keeps a
delayed job as an outbox row with `available_at` (`enqueueJob(…, { runAt })`), which survives a
rebuilt queue, and `cancelJob` removes it. So decision 016's `workflow_wait` and
`schedule_state` are adapted: a wait is a step run with `status = 'waiting'`, `wake_at` and the
`outbox_id` of its job; a schedule is a row of `tenant.workflow_schedules` with `next_at` and the
`outbox_id` of its next firing. Both stay visible in the run history and the settings page.
Rejected: a polling schedule per tenant every minute (1,000 tenants would mean 17 jobs a second
for nothing).

**2.32 A run is pinned to its definition.** Decision 016. The body at the start of a run is kept
once in `tenant.workflow_definitions` (keyed by workflow id and the sha256 of the canonical
body), and the run names that hash. Each step plans its formulas against the current schema; a
field removed since the run started fails the step with `definition_stale`. Reason: part 4
stores versions per object, and "load version V of one object" would be a new store path;
one row per distinct body is cheaper and needs nothing of the store. A published change, a
disabled or a removed workflow does not touch runs that already started; `workflows.cancel`
ends them.

**2.33 Triggers are found in a job, not in the save.** `onEvent('record.*', workflowsTrigger)` on
queue `automation`. A save gains no statement (K3 untouched). The job returns at once for a
tenant without `workflows.core`, and otherwise looks up the published workflows with a record
trigger on the type from a per-process index keyed by tenant and configuration version. Chain
depth: a record written by a step carries the step run's `command_id` in its history row;
`commandIdOf(db, typeId, recordId, version)` (new, in `@erp/records`) gives it, and the run that
owns that command id gives the depth. A run would start at depth 6: it is not started and the
day's `skipped_chain` count rises.

**2.34 A trigger starts a run once.** Each run has a `trigger_key`, unique per workflow:
`rec:<outbox id of the event>`, `sch:<scheduled time>`, `btn:<command id>`, `hook:<receipt
digest>`. The insert of the run uses `on conflict do nothing`, inside the same `ctx.commit` as
the job's completion.

**2.35 What the trigger condition sees.** The `fields` filter and `old` come from the history
entry of the event's version, read through the principal's store (hidden fields are not
there). The trigger record's other values are those of when the job runs, normally within
seconds of the save. Rejected: rebuilding the record at the event's version from all later
history entries (costly; a stale value seconds old is what every other reader sees too).

**2.36 The principal is checked at every step.** A `trigger` principal who is no longer a member
fails the run with `principal_gone`. A service role that no longer exists fails it with
`role_gone`. A record the principal cannot read is "not found" for the step. A button run
needs the clicking person to read the record (and, when the trigger lists roles, to hold one),
also when the run itself uses a service role.

**2.37 Approvals.** An approval step resolves its approvers to people when it starts (named
users, holders of named roles, user fields; at most 200), writes `tenant.workflow_approvals`
and one assignee row each, and notifies them (kind `workflow.approval`, link
`/approvals/<id>`). Mode `any`: the first decision decides. Mode `all`: every assignee
approves, or the first rejection rejects. After `dueHours` the escalation job adds the
`escalateTo` people and notifies them (kind `workflow.approval_escalated`); the task stays open.
A decision archives the notifications, finishes the step and queues the branch. Only an
assignee decides. Rejected: approvals stored as notifications (a notification is per person
and can be archived by them; an approval is shared state).

**2.38 Emails go to addresses; people get notifications.** The `email` step sends to addresses
computed by formulas (a contact's email field), rendered as the run's principal, through
today's `sendEmail` with the platform's sender (F15, part 9, changes the sender). People of the
workspace are reached by the `notify` step, which uses part 7's `notify()`: each person gets
inbox, email or push by their own preferences, rendered with their own rights (decision 012:
"rendered as the recipient where the recipient is a user"). Rejected: an email step to users
(it would bypass their preferences and render as the workflow).

**2.39 Incoming calls.** An endpoint is a row of `tenant.workflow_hooks` with its own secret box.
The URL is `https://<tenant host>/api/hooks/<hook id>`; the tenant comes from the host, as for
every tenant route, so a hook id of another tenant is "not found". The caller signs
`<unix seconds>.<raw body>` with HMAC-SHA256 under the secret and sends
`x-erp-signature: t=<seconds>,v1=<hex>`. Accepted when the time is within 300 seconds, the
signature matches (constant-time compare), the body is JSON of at most 64 kB, and the
signature's digest has not been seen in the last 10 minutes (`workflow_hook_receipts`); at
most 120 calls a minute per endpoint (429 after). The declared inputs of the trigger
(`inputs: { name, type }[]`, types `text`, `number`, `boolean`, `date`) are read from the top
level of the body; other members are dropped; the kept values are the run's `input`. The
answer is `202 { runId }`. A missing, disabled or feature-off endpoint and a bad signature both
answer `404` with the same body, so the route says nothing to a prober. Rejected: a
platform-wide URL with the tenant in the path (one more way to name a tenant than the host).

**2.40 Limits per plan, counted per day.** Limit keys in the plan's limits map (the map that
carries `seats` and part 4's keys; staff raise them per tenant with the existing override):
`workflows.runsPerMonth` (default 2,000), `workflows.callsPerMonth` (5,000),
`workflows.emailsPerDay` (200), `workflows.active` (enabled workflows, 50, checked at
`builder.publish`). Counts live in `tenant.workflow_usage`, one row per day, written in the
same commit as what they count. A trigger over the month's run limit starts no run and adds to
`skipped_limit`; a step over its limit fails with `limit_calls` or `limit_emails`. The settings
page shows the month against the limits. Rejected: counting in `platform.usage_daily` (written
once at the end of a request; jobs have no request).

**2.41 A tenant that cannot write.** A step that writes (records, emails, notifications,
approvals, calls) in a tenant whose runtime is read-only or locked (part 1's states) is put
back with `again: { afterSeconds: 3600 }` and its run shows `paused`; nothing is lost and it
continues when the tenant can write again. Triggers of such a tenant start no run.

**2.42 Failures.** A step error is *transient* (a connector timeout, 5xx or 429, a stale record
version, a database error): the job throws and part 2 retries it (5 attempts on `automation`,
30 seconds doubling to one hour); the last attempt fails the step. Or it is *permanent*
(forbidden, not found, a validation refusal, a formula error, a limit, a missing connection):
the step and the run fail at once with the code. Every code is in the catalog and shown in the
run history. `workflows.retry` starts the failed step again with a new command id.

**2.43 Retention.** Step runs and connector call records are deleted 90 days after their run
ended (DATA_MODEL section 8), runs after 400 days, hook receipts after a day, usage rows after
25 months; job `workflows.cleanup`, once a day per tenant, 1,000 rows per slice.

**2.44 Push leaves through the gate.** Part 7 limits push endpoints to `PUSH_HOSTS` and calls
them directly. T08E moves `sendPush` onto `egress.request` with the policy `PUSH_HOSTS`, as part
7 asked ("Part 8's gate for outgoing calls takes this list over"), and removes the file from
the `egress-only` allow-list.

## 3. Data

All tables are in schema `tenant`, start their primary key with `tenant_id`, call
`select tenant_fn.protect('<table>')` and keep its default grants. Each gets a Drizzle
description in `packages/db/src/schema/tenant.ts`, a row factory in
`packages/db/test/tenant-rows.ts` and a line in `packages/db/test/client-role.extras.json`
(`docs/HOWTO.md`, "Add a migration"). Ids come from `newId()`. Times are `timestamptz`, UTC.
Existing tenants get empty tables; nothing is converted; every feature key starts off. Tenant
purge and export read the table list from the catalog and need no change; the secret boxes in
an export cannot be opened without `TENANT_SECRETS_KEYS`.

### 3.1 T08A

**`0800_integration_connections.sql`**: `tenant.integration_connections`.

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id` | `uuid not null` | |
| `id` | `uuid not null` | |
| `key` | `text not null` | check `key ~ '^[a-z][a-z0-9_]{0,39}$'`; names the connection in the editor |
| `name` | `text not null` | check `char_length(name) between 1 and 100` |
| `connector` | `text not null` | a registered connector key, at most 60 characters |
| `host` | `text not null` | lower-case host the calls go to (fixed by the connector or from `baseUrl`), at most 253 characters |
| `settings` | `jsonb not null default '{}'` | non-secret settings of the connector; check `jsonb_typeof = 'object'` and `octet_length(settings::text) <= 8192` |
| `secret_box` | `jsonb` | `{ v, kid, iv, tag, data }` (2.14); null when no secret is set |
| `secret_names` | `text[] not null default '{}'` | names that have a value |
| `status` | `text not null default 'active'` | check in `('active','disabled')` |
| `version` | `int not null default 1` | check `>= 1`; rises with each update |
| `created_at`, `updated_at` | `timestamptz not null default now()` | |
| `created_by`, `updated_by` | `uuid` | |
| `last_test_at` | `timestamptz` | |
| `last_test_ok` | `boolean` | |
| `last_test_code` | `text` | an error code of 4.1 or `http_<status>` |

Primary key `(tenant_id, id)`; unique `integration_connections_key_idx on (tenant_id, key)`.

**`0801_connector_calls.sql`**: `tenant.connector_calls`: `tenant_id`, `id uuid not null`,
`connection_id uuid not null`, `source text not null` (check in `('test','workflow')`; later
tracks widen the check with an additive migration), `run_id uuid`, `step_run_id uuid`,
`method text not null`, `host text not null`, `path text not null` (with placeholders, no
query, at most 500 characters), `status int`, `error_code text`, `duration_ms int not null`,
`request_bytes int not null default 0`, `response_bytes int not null default 0`,
`at timestamptz not null default now()`. Primary key `(tenant_id, id)`. Indexes
`connector_calls_connection_idx on (tenant_id, connection_id, at desc)`,
`connector_calls_at_idx on (tenant_id, at)`,
`connector_calls_run_idx on (tenant_id, run_id) where run_id is not null`.

### 3.2 T08E

**`0820_workflow_runs.sql`**: three tables.

`tenant.workflow_definitions`: `tenant_id`, `workflow_id uuid not null`, `hash text not null`
(sha256 hex of the canonical JSON of the body, keys sorted), `body jsonb not null` (check
`octet_length(body::text) <= 262144`), `created_at`. Primary key `(tenant_id, workflow_id, hash)`.
Default grants: the code never updates a row; the cleanup job deletes rows that no run names.

`tenant.workflow_runs`:

| Column | Type | Notes |
| --- | --- | --- |
| `tenant_id`, `id` | `uuid not null` | |
| `workflow_id` | `uuid not null` | |
| `def_hash` | `text not null` | names `workflow_definitions` |
| `config_version` | `int not null` | the published version the run started from |
| `trigger_kind` | `text not null` | check in `('record','schedule','button','webhook')` |
| `trigger_key` | `text not null` | 2.34; at most 200 characters |
| `type_id`, `record_id` | `uuid` | the trigger record |
| `record_version` | `int` | the event's version (record triggers) |
| `event` | `text` | check in `('created','updated','deleted')` |
| `started_by` | `uuid` | the person who caused the trigger, if any |
| `started_by_staff` | `uuid` | the staff member of the support session in which that person caused it, if it was one (migration 0826, chain F repair F4): part of the actor of what a run with `principal_kind = 'user'` writes |
| `principal_kind` | `text not null` | check in `('user','role')` |
| `principal_user_id`, `principal_role_id` | `uuid` | one of them set, by `principal_kind` (check) |
| `depth` | `smallint not null default 1` | check between 1 and 5 |
| `status` | `text not null` | check in `('running','waiting','paused','done','failed','cancelled')` |
| `error_code` | `text` | |
| `error_step_id` | `uuid` | the step (definition id) that failed |
| `vars` | `jsonb not null default '{}'` | values of `saveAs` names: record ids and connector outputs; check `octet_length <= 32768` |
| `input` | `jsonb` | an incoming call's kept inputs; check `octet_length <= 65536` |
| `steps_done` | `int not null default 0` | check `<= 200` |
| `started_at`, `updated_at` | `timestamptz not null default now()` | |
| `finished_at` | `timestamptz` | |

Primary key `(tenant_id, id)`. Unique `workflow_runs_trigger_idx on (tenant_id, workflow_id, trigger_key)`.
Indexes `workflow_runs_list_idx on (tenant_id, workflow_id, started_at desc, id)`,
`workflow_runs_open_idx on (tenant_id, status) where status in ('running','waiting','paused')`,
`workflow_runs_age_idx on (tenant_id, finished_at)`,
`workflow_runs_record_idx on (tenant_id, record_id) where record_id is not null`.

`tenant.workflow_step_runs`: `tenant_id`, `id uuid not null`, `run_id uuid not null`,
`step_id uuid not null` (the step's id in the definition), `seq int not null` (1, 2, … in the
run), `status text not null` (check in `('queued','running','waiting','done','failed','skipped','cancelled')`),
`command_id uuid not null`, `outbox_id uuid` (the queued job, for `cancelJob`), `wake_at timestamptz`,
`email_state text` (check in `('none','sending','sent')`, default `'none'`), `output jsonb not null default '{}'`
(identifiers, branch taken, connector status and declared outputs; check `octet_length <= 16384`),
`error_code text`, `error_detail text` (at most 500 characters, never a record value),
`started_at timestamptz`, `finished_at timestamptz`. Primary key `(tenant_id, id)`. Unique
`(tenant_id, run_id, seq)`; unique `workflow_step_runs_command_idx on (tenant_id, command_id)`.

**`0821_workflow_approvals.sql`**: `tenant.workflow_approvals`: `tenant_id`, `id`, `run_id`,
`step_run_id`, `workflow_id`, `type_id uuid`, `record_id uuid`, `title jsonb not null` (author
text: a language map with `{record}`, `{actor}`, `{count}` only), `mode text not null` (check
in `('any','all')`), `state text not null default 'open'` (check in
`('open','approved','rejected','cancelled')`), `due_at timestamptz`, `escalated_at timestamptz`,
`escalate_outbox_id uuid`, `created_at`, `decided_at`. Primary key `(tenant_id, id)`; indexes
`(tenant_id, run_id)`, `(tenant_id, state, due_at)`.
`tenant.workflow_approval_assignees`: `tenant_id`, `approval_id uuid not null`, `user_id uuid not null`,
`added_by text not null` (check in `('step','escalation')`), `decision text` (check in
`('approve','reject')`), `comment text` (check `char_length <= 1000`), `decided_at`. Primary
key `(tenant_id, approval_id, user_id)`; index
`workflow_approval_assignees_open_idx on (tenant_id, user_id) where decision is null`.

**`0822_workflow_schedules.sql`**: `tenant.workflow_schedules`: `tenant_id`, `workflow_id uuid not null`,
`rev int not null` (the object's `rev` it was armed for), `spec jsonb not null` (the trigger),
`next_at timestamptz not null`, `outbox_id uuid`, `last_fired_at timestamptz`. Primary key
`(tenant_id, workflow_id)`.

**`0823_workflow_hooks.sql`**: `tenant.workflow_hooks`: `tenant_id`, `id`, `workflow_id uuid not null`,
`secret_box jsonb not null`, `created_at`, `created_by uuid`, `rotated_at`, `disabled_at`.
Primary key `(tenant_id, id)`; index `(tenant_id, workflow_id)`.
`tenant.workflow_hook_receipts`: `tenant_id`, `hook_id uuid not null`, `digest text not null`
(sha256 hex of the signature header), `received_at timestamptz not null default now()`,
`run_id uuid`. Primary key `(tenant_id, hook_id, digest)`; index `(tenant_id, hook_id, received_at)`.

**`0824_workflow_usage.sql`**: `tenant.workflow_usage`: `tenant_id`, `day date not null` (UTC),
`runs int not null default 0`, `steps int not null default 0`, `calls int not null default 0`,
`emails int not null default 0`, `skipped_limit int not null default 0`,
`skipped_chain int not null default 0`. Primary key `(tenant_id, day)`. Written with
`insert … on conflict (tenant_id, day) do update set <col> = <col> + excluded.<col>`.

### 3.3 Configuration (T08C)

No table. Format 2 gains the object kind `workflow` and the action `runWorkflow` (4.3). Every
format-2 document stays valid. A fixture `packages/config/fixtures/v2/tenant-workflows.json`
(a tenant document on the CRM fixture with one workflow of each trigger kind) is added to the
current format's folder, which §11.5 allows while `v2` is current.

## 4. Server, API, client

Every new tenant procedure is added to `packages/api-contract/src/contract/<group>.ts` (one line
in `contract/index.ts`), has its handler in `packages/server/src/procedures/<group>.ts` (one
line in `procedures/index.ts`) and its inputs in `packages/server/test/isolation-inputs/<group>.ts`.
Scope `tenant`. Procedures set the member `effect` (`read` or `change`) when `ProcedureMeta` has
it at the time of the step (T01A); otherwise the track's hardening step sets it after merging
`main`. Changes run through `commitChange`. Errors use the existing codes (`VALIDATION` with
`{ path, code }`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`).

Feature keys (all off; `packages/config/src/features.ts`):

| Key | Track | Covers |
| --- | --- | --- |
| `connectors.core` | T08A | `connections.*`, the Connections page |
| `connectors.http` | T08A | the `http` connector |
| `connectors.slack` | T08A | the `slack` connector |
| `workflows.core` | T08C | workflows in the builder, record and button triggers, every step but the two below, run history |
| `workflows.schedule` | T08C | schedule triggers |
| `workflows.incoming` | T08C | incoming-call triggers, `workflowHooks.*`, the route |
| `workflows.approvals` | T08C | approval steps, `approvals.*`, the Approvals page |
| `workflows.connectors` | T08C | the connector step (with `connectors.core` and the connector's key) |

### 4.1 T08A: the gate (`packages/egress`, `@erp/egress`)

New package; added to `tools/checks/layout.mjs`, to the folder list and the rules of
`.dependency-cruiser.cjs` (it imports no workspace package; `packages/server` and, later,
`apps/worker` may import it; nothing browser-side may). Dependencies: none beyond
`typescript` and `vitest` for tests.

```ts
// @erp/egress
export type EgressMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export interface EgressPolicy {
  hosts: readonly string[];          // 'api.example.com' or '*.example.com' (one label or more)
  ports?: readonly number[];         // default [443]
  maxRedirects?: number;             // default 0, at most 5; each hop checked again
  timeoutMs?: number;                // default 10_000, at most 15_000
  maxResponseBytes?: number;         // default 1_048_576
}
export interface EgressRequest {
  method: EgressMethod;
  url: string;                                   // may hold {{secret:<name>}} in path and query
  headers?: Readonly<Record<string, string>>;    // values may hold {{secret:<name>}}
  body?: string | Uint8Array;                    // at most 262_144 bytes
  secrets?: Readonly<Record<string, string>>;    // injected inside the gate only
}
export interface EgressCallRecord { method: EgressMethod; host: string; path: string } // placeholders kept, no query
export interface EgressResponse {
  status: number;
  headers: Record<string, string>;   // lower-case names; secret values replaced with [secret]
  body: Uint8Array;                  // secret values replaced
  address: string;                   // the address connected to
  ms: number;
  call: EgressCallRecord;
}
export type EgressErrorCode =
  | 'scheme' | 'credentials_in_url' | 'ip_literal' | 'port' | 'host_not_allowed' | 'host_blocked'
  | 'self_host' | 'dns_failed' | 'address_not_public' | 'header_not_allowed' | 'secret_unknown'
  | 'body_too_large' | 'response_too_large' | 'timeout' | 'connect_failed' | 'tls'
  | 'too_many_redirects';
export class EgressError extends Error { readonly code: EgressErrorCode; readonly call?: EgressCallRecord }
export interface Egress {
  /** Checks the URL against the policy without any network (no DNS). */
  check(url: string, policy: EgressPolicy): { ok: true; host: string } | { ok: false; code: EgressErrorCode };
  request(req: EgressRequest, policy: EgressPolicy): Promise<EgressResponse>;
}
export function egressFromEnv(env?: Record<string, string | undefined>): Egress; // EGRESS_BLOCKED_HOSTS, APP_DOMAIN, TENANT_DOMAIN, FALLBACK_EMAIL_DOMAIN, FILES_DOMAIN
export function addressClass(ip: string): 'public' | 'loopback' | 'private' | 'shared' | 'link_local'
  | 'multicast' | 'documentation' | 'reserved' | 'unspecified' | 'benchmarking' | 'invalid';
export function isPublicAddress(ip: string): boolean;
export function hostMatches(host: string, pattern: string): boolean;
export function redactSecrets(text: string, secrets: Readonly<Record<string, string>>): string;
// @erp/egress/testing (tests only; the egress-only check enforces it)
export function createTestEgress(opts: { resolve: Record<string, string[]>; allowAddresses?: string[]; blocked?: string[]; selfDomains?: string[] }): Egress;
export function startTestServer(handler: (req) => { status: number; headers?: Record<string, string>; body?: string }): Promise<{ url: string; port: number; requests: RecordedRequest[]; close(): Promise<void> }>; // HTTPS with a self-signed certificate the test egress trusts
```

Order inside `request`: parse; scheme, credentials, IP literal, port, header names, body size;
host against the block list, the self domains, then the policy; DNS; every address public;
connect to the first address with the pinned `lookup`; inject secrets (an unknown placeholder
name is `secret_unknown`, raised before connecting); send; read up to the limit; on a 3xx with
redirects allowed, repeat for the `location` against the same policy. Host comparison is on the
lower-case ASCII (punycode) form with any trailing dot removed.

`packages/server/src/adapters/egress.ts`: `egress(): Egress` (one instance per process from the
environment, or the fake when `FAKE_EGRESS_DIR` is set: the fake runs `check`, writes
`{ request with placeholders, policy }` to a JSON file, and answers from
`<FAKE_EGRESS_DIR>/responses.json` by host and path, default `200 {}`); `readFakeEgress()`.
Exported from `packages/server/src/adapters/index.ts`.

Check `tools/checks/egress-only.mjs` (entry in `tools/checks/index.json`, fixtures for
`pnpm check:selftest`): in `packages/*/src`, `apps/*/server`, `apps/worker` it fails on a call
of global `fetch(`, an import of `node:http`, `node:https`, `http`, `https`, `node:net`,
`node:tls`, `undici`, `axios`, `got` or `node-fetch`, outside `packages/egress/src` and the
files of `tools/checks/egress-allow.json` (each with a reason: today
`packages/server/src/adapters/email.ts`, `packages/server/src/adapters/hosting.ts`,
`packages/server/src/middleware/report.ts` and the billing and model adapters as found; the
step lists exactly what it finds and why each calls a fixed vendor host); and on any import of
`@erp/egress/testing` outside test folders. Browser code (`apps/*/src`, `packages/blocks`,
`packages/runtime`, `packages/i18n`) is not scanned: it calls only the platform's own API.

### 4.2 T08A: connectors and connections (`packages/server/src/connectors/`)

```ts
// registry.ts
export interface ConnectorField { name: string; type: 'text' | 'url' | 'number' | 'boolean' | 'choice' | 'json';
  labelKey: string; required?: boolean; options?: string[]; max?: number }
export interface ConnectorOperation {
  key: string; labelKey: string;
  input: ConnectorField[];                       // what a workflow step fills
  output: { name: string; type: 'text' | 'number' | 'boolean' | 'date'; labelKey: string }[] | 'declared'; // 'declared': the step declares JSON pointers (http)
  build(conn: { host: string; settings: JsonObject }, input: JsonObject): EgressRequest & { policy?: Partial<EgressPolicy> };
  read(res: EgressResponse, declared?: { name: string; pointer: string; type: string }[]): Record<string, Json>;
}
export interface ConnectorDef {
  key: string; feature: FeatureKey; nameKey: string;
  hosts: { fixed: string[] } | { fromSetting: 'baseUrl' };
  settings: ConnectorField[];
  secrets: { name: string; labelKey: string }[];
  operations: ConnectorOperation[];
  test?: { operation: string; input: JsonObject };
}
export function defineConnector(def: ConnectorDef): ConnectorDef;
export function connectorTypes(): readonly ConnectorDef[];
export function getConnector(key: string): ConnectorDef | undefined;
// types/http.ts, types/slack.ts: the two definitions of 2.13; index.ts registers them.
// secret-box.ts
export function sealSecrets(tenantId: string, ownerId: string, values: Record<string, string>): SecretBox;
export function openSecrets(tenantId: string, ownerId: string, box: SecretBox): Record<string, string>;
export class SecretsUnavailableError extends Error { code = 'secrets_unavailable' }
// store.ts (all through getTenantDb and commitChange)
export function readConnection(db: TenantDb, id: string): Promise<ConnectionRow | null>;
// call.ts
export function callConnector(db: TenantDb, actor: Actor, c: {
  connectionId: string; operation: string; input: JsonObject;
  declared?: { name: string; pointer: string; type: string }[];
  source: 'test' | 'workflow'; runId?: string; stepRunId?: string; idempotencyKey?: string;
  features: readonly string[];
}): Promise<{ ok: true; status: number; output: Record<string, Json>; ms: number }
         | { ok: false; code: string; status?: number; ms: number; transient: boolean }>;
```

`callConnector`: reads the connection in one read; refuses `connection_missing`,
`connection_disabled`, `connector_off` (its feature key not in `features`); opens the secrets;
builds the request with the policy `{ hosts: [connection.host] }` (fixed-host connectors: their
`fixed` list); calls `egress().request` with no transaction open; writes the call record with
`commitChange` (`connector.call`, object `{ kind: 'connection', id }`, detail
`{ source, status, code }`, event `connector.called` `{ connectionId, callId }`). `transient` is
true for `timeout`, `connect_failed`, `dns_failed`, status 429 and 5xx.

`http` operation `request`: input `method` (choice of the five), `path` (text starting with `/`,
no `..`, no `//`, no scheme), `query` (json object of text), `body` (json), `headers` (json
object of text, names checked by the gate); settings `baseUrl` (an `https` URL whose host,
port and path prefix bound every call: the path is appended to its path), `auth` (`none`,
`bearer`, `basic`, `header`), `authHeader` (for `header`); secrets `token`, `username`,
`password`; output `declared` (`status` is always there; each declared output reads a JSON
pointer of the response body and is converted to its type, else empty); header
`idempotency-key` from `idempotencyKey`; test: `GET` of the base URL, success on any status
below 500. `slack` operation `post_message`: `POST https://hooks.slack.com{{secret:webhookPath}}`
with `{ "text": … }`; `webhookPath` must start with `/services/`; test: a message with the
catalog text `connectors:slack.testMessage`.

Procedures (`packages/api-contract/src/contract/connections.ts`; feature `connectors.core`;
grant per 2.16):

| Procedure | Effect | Input | Output |
| --- | --- | --- | --- |
| `connections.types` | read | none | `{ types: { key, name, enabled, hosts: { fixed: string[] } \| { fromSetting: 'baseUrl' }, settings: ConnectorField[], secrets: { name, label }[], operations: { key, label, input, output }[] }[] }` (labels from the catalog in the caller's language) |
| `connections.list` | read | none | `{ items: { id, key, name, connector, host, status, version, secrets: { name, set }[], lastTest: { at, ok, code } \| null, updatedAt }[] }` |
| `connections.create` | change | `{ id, key, name, connector, settings, secrets?: Record<string, string> }` | `{ id, version }` |
| `connections.update` | change | `{ id, expectedVersion, name?, settings?, secrets?: Record<string, string \| null>, status? }` | `{ version }` |
| `connections.remove` | change | `{ id }` | `{ ok: true }` |
| `connections.test` | change | `{ id }` | `{ ok, status?, code?, ms }` |
| `connections.calls` | read | `{ id, cursor?, limit? (1 to 50, default 20) }` | `{ items: { id, at, source, method, path, status, code, ms }[], nextCursor }` |

Validation codes at `{ path }`: `unknown_connector`, `connector_off`, `key_taken`,
`invalid_setting` (path `settings.<name>`), `host` (the gate's `check` code in `message`, path
`settings.baseUrl`), `unknown_secret` (path `secrets.<name>`), `secret_too_long` (over 4,096
characters), `secrets_unavailable`, `rate_limited` (more than 10 tests of one connection in an
hour). Audit actions `connection.create`, `connection.update` (detail names changed settings and
secrets, never values), `connection.remove`, `connection.test`; events of the same names with
`{ connectionId }`. `id` is made by the client with `newId()`; a repeated create with the same
id answers `CONFLICT`.

Staff (in the staff packages only): admin procedure `connectorTypes.list` (feature
`admin.core`, staff permission `tenants.read`) returning the registry with feature keys and
hosts, in `packages/api-contract-admin/src/contract.ts` and
`packages/server-admin/src/procedures/connector-types.ts`; page
`apps/admin/src/routes/connectors.tsx` ("Connectors": each type, its key, its hosts, its
operations). Staff see no tenant's connections.

Client: `apps/client/src/views/settings/connections.tsx`, route `/settings/connections` (shown
with the feature and the grant): the list; "Add connection" with a type picker and a form drawn
from the type's fields; secret fields are password inputs that show "Set" or "Not set" and
never a value; "Test" with the result; "Recent calls" in a drawer. Catalog namespace
`connectors`. Link in the settings menu.

### 4.2a T08B: the workflow format (`packages/workflow`, `@erp/workflow`)

New package; layout list and dependency rules as for `@erp/egress`, browser-safe, imports no
workspace package. Dependency `zod` (catalog). `@erp/config`, `@erp/builder`, `packages/server`
may import it.

```ts
export type LocalizedText = Record<string, string>;      // `en` always present
export interface Formula { formula: string }              // at most 4,000 characters
export type Template = LocalizedText;                     // text with {{ formula }} placeholders
export type AuthorText = LocalizedText;                   // {record}, {actor}, {count} only

export type Trigger =
  | { kind: 'record'; typeId: string; on: ('created' | 'updated' | 'deleted')[]; fields?: string[]; when?: Formula }
  | { kind: 'schedule'; every: 'hour' | 'day' | 'week' | 'month'; minute: number; hour?: number;
      weekday?: 1 | 2 | 3 | 4 | 5 | 6 | 7; monthDay?: number; timeZone: string }
  | { kind: 'button'; typeId?: string; roles?: string[] }
  | { kind: 'webhook'; inputs: { name: string; type: 'text' | 'number' | 'boolean' | 'date' }[] };

export interface Recipients { users?: string[]; roles?: string[]; userFields?: Formula[] }
interface StepBase { id: string; name?: LocalizedText; next?: string }
export type Step =
  | (StepBase & { type: 'condition'; when: Formula; then?: string; else?: string })
  | (StepBase & { type: 'createRecord'; typeId: string; values: Record<string, Formula>; saveAs?: string })
  | (StepBase & { type: 'updateRecord'; target: { kind: 'trigger' } | { kind: 'var'; name: string }
                    | { kind: 'formula'; typeId: string; id: Formula }; values: Record<string, Formula> })
  | (StepBase & { type: 'email'; to: Formula[]; subject: Template; body: Template })
  | (StepBase & { type: 'notify'; to: Recipients; title: AuthorText; body?: AuthorText; record?: 'trigger' | { var: string } })
  | (StepBase & { type: 'approval'; approvers: Recipients; mode: 'any' | 'all'; title: AuthorText;
                    dueHours?: number; escalateTo?: Recipients; approved?: string; rejected?: string })
  | (StepBase & { type: 'wait'; hours?: number; until?: Formula })
  | (StepBase & { type: 'callConnector'; connectionId: string; operation: string;
                    input: Record<string, Formula | Template>; outputs?: { name: string; pointer: string; type: 'text' | 'number' | 'boolean' | 'date' }[];
                    saveAs?: string });

export interface WorkflowBody {
  name: LocalizedText;
  description?: LocalizedText;
  enabled: boolean;
  trigger: Trigger;
  runAs: { kind: 'trigger' } | { kind: 'role'; roleId: string };
  start?: string;            // the first step; absent: no step (allowed while drafting, refused at publish)
  steps: Step[];             // at most 100
}
export const WORKFLOW_LIMITS = { steps: 100, stepsPerRun: 200, chainDepth: 5, recipients: 200,
  emailTo: 20, templatePlaceholders: 20, formulaChars: 4000, webhookInputs: 20, outputs: 20,
  waitHoursMax: 8760, dueHoursMax: 2160 } as const;
export const workflowBodySchema: z.ZodType<WorkflowBody>;          // shape only, strict objects
export interface StepTypeDef { type: string; schema: z.ZodType; branches(step): string[]; // 'next' plus branch members
  refs(step): { kind: 'record_type' | 'field' | 'role' | 'user' | 'connection'; id: string; typeId?: string }[];
  formulas(step): { path: string; formula: string; purpose: 'condition' | 'value'; expect?: ExpectType }[];
  templates(step): { path: string; text: LocalizedText; kind: 'template' | 'author' }[];
  declares?(step): ScopeEntry | null;
  feature: string }
export function defineStepType(def: StepTypeDef): StepTypeDef;     // the extension point
export function stepTypes(): readonly StepTypeDef[];
export type WorkflowIssue = { path: string; code: string; from?: number; to?: number; message?: string };
export function treeIssues(body: WorkflowBody): WorkflowIssue[];   // shape, ids, tree, limits, names
export function scopeAt(body: WorkflowBody, stepId: string): ScopeEntry[]; // trigger vars + ancestors' declarations
export function parseTemplate(text: string): { ok: true; parts: (string | { formula: string; from: number; to: number })[] } | { ok: false; issues: WorkflowIssue[] };
export type FormulaChecker = (f: { path: string; formula: string; purpose: 'condition' | 'value'; expect?: ExpectType; scope: ScopeEntry[] }) => WorkflowIssue[];
export function workflowIssues(body: WorkflowBody, checker: FormulaChecker): WorkflowIssue[]; // treeIssues + every formula and template placeholder through the checker
export function workflowRefs(body: WorkflowBody): { kind; id; typeId?; path }[];
export function nextStep(body: WorkflowBody, stepId: string, outcome: 'next' | 'then' | 'else' | 'approved' | 'rejected'): string | null;
export function nextRunAt(trigger: Extract<Trigger, { kind: 'schedule' }>, after: Date): Date; // next local wall time in timeZone, as UTC; DST: a skipped time moves to the next valid minute, a repeated time fires once
export function canonicalJson(value: unknown): string;             // sorted keys, for the definition hash
export function simulate(body: WorkflowBody, outcomes: Record<string, 'next' | 'then' | 'else' | 'approved' | 'rejected' | 'fail'>): { path: string[]; end: 'done' | 'failed' | 'limit' };
export function workflowFeatureUnits(body: WorkflowBody): string[]; // the feature keys the body needs (2.29), sorted
// A type a formula must have where the format fixes it; 'field' means "the type of the field it fills".
export type ExpectType = 'boolean' | 'text' | 'user' | 'date_or_datetime' | { field: string; typeId: string } | { record: string };
// What a formula at a place may name besides the trigger record's fields.
export type ScopeEntry =
  | { name: 'old'; kind: 'record'; typeId: string }
  | { name: 'trigger_user'; kind: 'user' }
  | { name: 'input'; kind: 'inputs'; inputs: { name: string; type: string }[] }
  | { name: string; kind: 'record'; typeId: string; from: string }       // createRecord saveAs; `from` = step id
  | { name: string; kind: 'outputs'; outputs: { name: string; type: string }[]; from: string }; // callConnector saveAs
```

`treeIssues` codes: `invalid_shape` (path of the member), `duplicate_step`, `unknown_step` (a
`next` or branch names no step), `step_reached_twice` (a step is the target of two members),
`unreachable_step`, `start_missing` (steps exist without `start`), `too_many_steps`,
`invalid_name` and `name_taken` (`saveAs` against the reserved names `old`, `input`,
`trigger_user`, `id`, and other `saveAs`), `deleted_alone` (`deleted` with another event),
`old_without_updated` is not a code: `old` simply is not in scope; `invalid_schedule`
(`minute` 0 to 59, `hour` 0 to 23, `weekday` with `week`, `monthDay` 1 to 28 with `month`,
`timeZone` known to `Intl`), `invalid_template` (unclosed `{{`, too many placeholders),
`author_text_formula` (`{{` in author text), `too_large`. Paths: `trigger.when`,
`steps.<step id>.values.<field id>`, `steps.<step id>.to.0`. The step types of 2.18 are
registered in `src/steps/<type>.ts`, listed in `src/steps/index.ts`.

`docs/WORKFLOWS.md` is the format document: every member with an example, the scope rules, the
template syntax (`{{ … }}`, a literal `{{` written as `{{"{{"}}`), and the limits. Examples in
`packages/workflow/test/corpus/*.json` run as tests; the corpus only grows.

### 4.3 T08C: the configuration kind

`packages/config` (format 2 of part 4; files as part 4 left them):

- `contract.ts`: `OBJECT_KINDS` gains `'workflow'` (last); `ObjectBodies.workflow: WorkflowBody`
  (type from `@erp/workflow`); `ACTION_KINDS` gains `'runWorkflow'`; `Action` gains
  `{ do: 'runWorkflow'; workflowId: string; recordId?: Operand }`.
- `format/schema.ts`: the kind's body schema is `workflowBodySchema`; the action schema gains
  the new form. Units for patches (part 4, 3.2): every top-level member of the body is one
  unit except `steps`, which is one unit per step id (existence and whole step) plus one unit
  for `start`.
- `format/refs.ts` (§4.3): a workflow references the record type of `trigger.typeId`, the
  fields of `trigger.fields` (of that type), the role of `runAs.roleId`, the roles of a button
  trigger and of recipients, each step's `typeId` and the fields in the keys of its `values`
  (of that type); an action `runWorkflow` references a workflow. Users and connections are
  tenant data and are not references.
- `format/stack.ts` (§4.2): for each live workflow, `workflowIssues(body, checkerFor(schema))`,
  each mapped to `{ path: 'objects.<id>', code }` with these codes: `invalid_formula` (any
  formula issue), `invalid_workflow` (any `treeIssues` code but those below),
  `run_as_required` (schedule or webhook trigger without a role), `start_missing`,
  `trigger_needs_type` (a `record` trigger whose type is not live). `checkerFor` lives in a new
  file `packages/config/src/workflow-check.ts`: it builds the environment of 2.21 with
  `formulaEnv` of `@erp/records/formula` and checks with `planFormula`'s checker; results are
  cached per schema object and body hash (at most 500 entries).
- `.dependency-cruiser.cjs`: `packages/config` may import `packages/workflow` and the subpath
  `formula` of `packages/records`.

`packages/permissions` (new file `src/service.ts`, exported from the entry):

```ts
export function buildServicePolicy(roles: RoleDef[]): AccessPolicy;
// The policy of buildAccessPolicy(roles, { id: <any uuid> }) with every condition that names
// the variable user.id replaced by a condition that is never true (permissions.md new §2.10).
export interface CoverIssue { kind: 'grant' | 'action' | 'hidden' | 'readonly'; grant?: string; typeId?: string; action?: 'read' | 'create' | 'update' | 'delete'; fieldId?: string }
export function coverIssues(holder: { policy: AccessPolicy; grants: Grants }, role: RoleDef): CoverIssue[];
// Rules of 2.25; holder.policy.all covers everything; empty: the holder holds all of it (new §2.11).
```

`packages/server`:

- `src/workflows/publish-check.ts`: `workflowPublishIssues(ctx, before: EffectiveConfig | null, after: EffectiveConfig): ConfigIssue[]`:
  2.25 and 2.26 for each workflow that is live in `after`, enabled, and whose body or (with a
  role) whose role's definition differs from `before` (the published version); a template
  object that the tenant document does not hold is skipped. Also `too_many_active`
  (`workflows.active`). Called by `builder.publish` and `builder.rollback` before the
  version is written; a non-empty result is a `ValidationError` with those issues.
- `src/procedures/builder.ts` (part 4's file): the kind table of `draftApply` gains
  `workflow` → `config.edit.workflows`; the feature rules of 2.29 (pure helper
  `workflowFeatureUnits(body)` in `@erp/workflow` returns the keys a body needs); the two calls
  above.
- `src/workflows/env.ts`: `workflowEnv(schema, body, stepId | 'trigger', opts?: { hidden?: (typeId, fieldId) => boolean }): TypeEnv`
  (shared by `workflow-check.ts`'s server twin and the engine).
- Procedure `workflows.check` (`packages/api-contract/src/contract/workflows.ts`, feature
  `workflows.core`, grant `config.edit.workflows`, effect read): input
  `{ id: string, body: unknown }`; checks the body against the caller's **draft** schema with
  2.26's hidden fields and returns `{ issues: WorkflowIssue[], features: string[] }`
  (`features`: the keys the body needs and which of them are off).
- The grant of `connections.*` becomes `config.edit.workflows` if T08A used `customize`.

### 4.4 T08D: the editor (`packages/builder/src/workflow-editor/`)

- `WorkflowList.tsx`: the workflows of the draft (name, trigger summary, enabled, issue count),
  "New workflow" with five starting points (record created, field changes, schedule, button,
  outside call), duplicate, remove.
- `WorkflowEditor.tsx`: name, description, enabled; `RunAsPicker.tsx` (the triggering person or
  a role of the draft, with the text that only someone holding all of a role's rights can
  publish it); `TriggerForm.tsx` (one form per kind; record type and field pickers from the
  draft schema; the schedule as plain choices with the computed "next runs" from `nextRunAt`;
  webhook inputs; for webhooks a note that endpoints are made in Settings, Workflows);
  `StepTree.tsx`: the steps as nested lists, each step a card (a button that opens its form in
  the drawer of `@erp/ui`), "Add step" between cards and at the end of each branch (a menu of
  the step types whose feature is on), "Move up", "Move down" within a branch, "Remove" (with
  the branch under it, after a confirmation that names how many steps go). Branch lanes carry
  headings ("If true", "Otherwise", "Approved", "Rejected"). Indentation with logical
  properties only.
- `steps/<type>.tsx`: one form per step type; `FormulaInput.tsx` (a text area; issues of its
  path from `workflows.check`, called 400 ms after the last key, shown under it with
  `aria-describedby`; a "Functions" list from `functionList()` of `@erp/formula/functions`);
  `TemplateInput.tsx` (per language, placeholders highlighted as text); `AuthorTextInput.tsx`;
  `RecipientsPicker.tsx` (people from `people.list` of T07A, roles of the draft, user fields of
  the trigger type); `ConnectionPicker.tsx` (`connections.list`, `connections.types`, the
  operation's input form, declared outputs for `http`).
- The action form of a block event (part 4's `packages/builder` action editor) gains "Run a
  workflow": a picker of the draft's workflows with a button trigger, and the record operand.
- Saving: every change becomes `builder.draftApply` operations (`add`, `update`, `remove` of
  kind `workflow`) through the builder's existing draft source and `rev` handling; issues of
  the draft show at the workflow; a publish refusal `run_as_exceeds` opens the workflow and
  says which rights are missing (the `CoverIssue`s are in `message` as a JSON list).
- The builder shows the section with `config.edit.workflows` and `workflows.core`.
- Catalog namespace `workflowEditor`. No new procedure, no new table.
- `.dependency-cruiser.cjs`: `packages/builder` may import `packages/workflow`, and the subpath
  `functions` of `packages/formula` if T07B's rules do not already allow it.

### 4.5 T08E: the engine (`packages/server/src/workflows/`)

Files: `index.ts` (registration), `principal.ts`, `runs.ts`, `triggers.ts`, `steps/<type>.ts`
(one runner per step type, listed in `steps/index.ts`), `approvals.ts`, `schedules.ts`,
`hooks.ts`, `usage.ts`, `plans.ts` (formula plans per schema and text, at most 1,000),
`render.ts` (templates).

```ts
// principal.ts
export interface RunPrincipal { kind: 'user' | 'role'; userId: string | null; roleId: string | null;
  store: RecordStore; policy: AccessPolicy; actor: Actor }   // actor.requestId 'wf:<run id>:<step run id>'
export function principalFor(db: TenantDb, run: RunRow, stepRunId: string): Promise<RunPrincipal>; // throws RunFailure('principal_gone' | 'role_gone')
// runs.ts
export function startRun(db: TenantDb, tx: TenantWriteTx | null, s: {
  workflowId: string; trigger: { kind: 'record'; typeId: string; recordId: string; version: number; event: string; outboxId: string }
    | { kind: 'schedule'; at: Date } | { kind: 'button'; recordId?: string; commandId: string }
    | { kind: 'webhook'; receiptDigest: string; input: JsonObject };
  startedBy: string | null; depth: number }): Promise<{ runId: string } | { skipped: 'limit' | 'chain' | 'disabled' | 'feature_off' | 'read_only' | 'no_user' | 'duplicate' }>;
export function cancelRun(db: TenantDb, actor: Actor, runId: string): Promise<void>;
export function retryRun(db: TenantDb, actor: Actor, runId: string): Promise<void>;
// steps/index.ts — the runtime half of the extension point
export interface StepContext { job: JobContext; run: RunRow; stepRun: StepRunRow; step: Step; body: WorkflowBody;
  principal: RunPrincipal; evaluate(formula: string, purpose, expect?): Promise<FValue | null>; features: readonly string[];
  limits: Readonly<Record<string, number>> }
export type StepOutcome = { kind: 'done'; branch?: 'then' | 'else' | 'approved' | 'rejected'; output?: JsonObject; vars?: JsonObject }
  | { kind: 'wait'; until: Date } | { kind: 'hold' }      // hold: an approval waits for a decision
  | { kind: 'fail'; code: string; detail?: string };     // throw for a transient error
export function defineStepRunner(type: string, run: (ctx: StepContext) => Promise<StepOutcome>): void;
```

Jobs (one file each under `packages/server/src/jobs/`, listed in `registerServerJobs()`):

| Job | Queue | Started by | Does |
| --- | --- | --- | --- |
| `workflows.trigger` | `automation` | `onEvent('record.*')` | 2.33 to 2.35; per matching workflow `startRun` |
| `workflows.step` | `automation` | `startRun`, the previous step, a wait | runs one step run (2.30); queues the next |
| `workflows.arm` | `automation` | `onEvent('config.published')` | for every enabled schedule workflow: (re)arms `workflow_schedules` (`cancelJob` of the old `outbox_id`, `enqueueJob('workflows.fire', { workflowId, at }, { runAt: next_at })`); deletes rows of workflows gone or disabled |
| `workflows.fire` | `automation` | `workflows.arm`, itself | if the row's `rev` and `next_at` still match: `startRun` (key `sch:<at ISO>`), then arms the next time from now |
| `workflows.escalate` | `automation` | an approval with `dueHours` | 2.37 |
| `workflows.cleanup` | `bulk` | `defineSchedule({ name: 'workflows.cleanup', everySeconds: 86400 })` | 2.43, connector call records included, 1,000 rows per slice, `again` until done |

Step runners: `condition` (evaluate, branch); `createRecord` (values by field; `store.create`
with `commandId`; `vars[saveAs] = { id }`); `updateRecord` (resolve the id; read; skip when
every value already equals; `store.update` with the read version and `commandId`; a
`CONFLICT` is transient); `email` (limit `workflows.emailsPerDay`; at most 20 addresses, each a
valid email, else `invalid_address`; claim `email_state`; `sendEmail` with the rendered subject
and body, idempotency key the step run id; then `sent`); `notify` (resolve people; part 7's
`notify(tx, { kind: 'workflow.notify', userIds, actorUserId: principal user, typeId, recordId,
text, dedupeKey: <step run id> })` in the step's commit); `approval` (2.37; outcome `hold`);
`wait` (`until` = now + `hours`, or the formula's date or date-time; a past time continues at
once); `callConnector` (limit `workflows.callsPerMonth`; `callConnector` of T08A with
`source: 'workflow'`, the step run id as idempotency key; output `{ status, … declared }` into
`vars[saveAs]`).

Notification kinds (`packages/server/src/notifications/kinds.ts`): `workflow.notify` (author
text, feature `workflows.core`, defaults inbox on, email `instant`, push off),
`workflow.approval` (feature `workflows.approvals`, link `/approvals/<id>`, inbox on, email
`instant`, push on), `workflow.approval_escalated` (same).

Route: `packages/server/src/routes/hooks.ts`, stage `host`, `POST /api/hooks/:hookId`, one line
in `routes/index.ts`; 2.39. No session is read. It is the only route of this part.

Procedures (feature as named; grant `config.edit.workflows` unless "member"):

| Procedure | Feature | Effect | Input | Output |
| --- | --- | --- | --- | --- |
| `workflows.list` | `workflows.core` | read | none | `{ items: { id, key, name, triggerKind, enabled, runs7d, failed7d, open }[], usage: { month: { runs, calls, skippedLimit, skippedChain }, today: { emails }, limits: Record<string, number> } }` |
| `workflows.runs` | `workflows.core` | read | `{ workflowId?, status?, cursor?, limit? (1 to 50) }` | `{ items: RunItem[], nextCursor }` |
| `workflows.runGet` | `workflows.core` | read | `{ runId }` | `{ run: RunItem, steps: { id, stepId, name, type, status, startedAt, finishedAt, errorCode, waitUntil, output }[] }` |
| `workflows.cancel` | `workflows.core` | change | `{ runId } \| { workflowId }` | `{ cancelled: number }` |
| `workflows.retry` | `workflows.core` | change | `{ runId }` | `{ ok: true }` (`VALIDATION` `not_failed` otherwise) |
| `workflows.start` | `workflows.core`, member | change | `{ workflowId, recordId?, commandId }` | `{ runId }`; `FORBIDDEN` (record not readable, or a preview that changes nothing), `NOT_FOUND` (not a published, enabled button workflow, or none of its roles held), `VALIDATION` `limit_runs` |
| `workflowHooks.list` | `workflows.incoming` | read | `{ workflowId }` | `{ items: { id, url, createdAt, rotatedAt, disabled }[] }` |
| `workflowHooks.create` | `workflows.incoming` | change | `{ id, workflowId }` | `{ id, url, secret }` (the secret only here) |
| `workflowHooks.rotate` | `workflows.incoming` | change | `{ id }` | `{ secret }` |
| `workflowHooks.remove` | `workflows.incoming` | change | `{ id }` | `{ ok: true }` |
| `approvals.list` | `workflows.approvals`, member | read | `{ filter: 'open' \| 'decided', cursor?, limit? }` | `{ items: ApprovalItem[], nextCursor, open: number }` |
| `approvals.get` | `workflows.approvals`, member | read | `{ id }` | `ApprovalItem & { assignees: { id, name, decision, decidedAt }[] }` |
| `approvals.decide` | `workflows.approvals`, member | change | `{ id, decision: 'approve' \| 'reject', comment?, commandId }` | `{ state }`; `CONFLICT` when no longer open; `NOT_FOUND` for a non-assignee |

`RunItem = { id, workflowId, workflowName, triggerKind, status, depth, startedAt, finishedAt, errorCode, errorStep, record: { typeId, recordId, label } | null, startedBy: { id, name } | null }`;
the record and its label are given only when the caller's store reads it, else `record: null`.
`ApprovalItem = { id, title, createdAt, dueAt, state, workflowName, record: … | null, myDecision }`;
`title` is the author text drawn for the caller. Audit actions `workflow.run.start`,
`workflow.step.finish`, `workflow.run.cancel`, `workflow.run.retry`, `workflow.hook.create`,
`workflow.hook.rotate`, `workflow.hook.remove`, `approval.decide`, `approval.escalate`; events of
the same names with identifiers only. `me.get` gains the optional `approvals?: { open: number }`
(feature `workflows.approvals`, counted up to 100).

`packages/records`: `src/store/history.ts` (T03's file) exports
`commandIdOf(db: TenantDb, typeId: string, recordId: string, version: number): Promise<string | null>`
(one indexed read of `record_versions.command_id`; no value of the record).

Client:

- `packages/runtime/src/actions.ts`: case `runWorkflow` → `env.runWorkflow(workflowId, recordId)`;
  `ActionEnv.runWorkflow` calls `workflows.start` with `commandId = newId()` and shows the toast
  "Workflow started" or the error. Blocks are unchanged.
- `apps/client/src/views/approvals/ApprovalsPage.tsx` (route `/approvals`, tabs Open and
  Decided, the record link, Approve and Reject with an optional comment, a confirmation for
  Reject) and `ApprovalDetail.tsx` (route `/approvals/$id`); "Approvals" with the open count in
  the user menu (`views/shell.tsx`, one line) when the feature is on.
- `apps/client/src/views/settings/workflows.tsx` (route `/settings/workflows`: the list with
  runs and failures of the last 7 days, usage against limits, endpoints of webhook workflows:
  create, showing the URL and the secret once with a copy button and the signing recipe;
  rotate; remove; "Cancel all runs") and `workflow-runs.tsx` (route `/settings/workflows/runs`,
  filters, a run drawer with its steps, Cancel and Retry).
- Catalog namespace `workflows` (texts of pages, statuses, error codes, notification kinds).
- `apps/admin/src/views/tenants/plan.tsx`: the four limit keys of 2.40 join part 4's list.

`packages/server/src/adapters/push.ts` (T07A's file): `sendPush` calls `egress().request` with
policy `{ hosts: PUSH_HOSTS }` (2.44).

## 5. Isolation, sign-in and permissions

Sign-in does not change. The incoming-call route reads no session and creates none.

What changes:

- New tenant tables (two in T08A, nine in T08E): each in K1's table census, each with its row
  factory, each refused across tenants by row-level security.
- New tenant procedures: seven `connections.*` (T08A), `workflows.check` (T08C), the thirteen
  of 4.5 (T08E); each with isolation inputs.
- New jobs (T08E): six, each with its K1 case `tenant job <name>: …` (part 2's rule).
- New permissions code (T08C): `buildServicePolicy`, `coverIssues`, the publish check, the
  kind row of `draftApply`. New ways to act (T08E): a run's principal, approvals, button starts,
  incoming calls.
- A new outward path (T08A): the gate and the secret boxes.

Attack cases for K1 (`packages/server/test/isolation/`), each must fail to leak:

1. Tenant B lists, reads, updates, removes, tests or reads the calls of a connection of A (by
   id): `NOT_FOUND`, no row of A changed.
2. A secret planted in A's connection never appears in any output of any procedure, any log
   line, `audit_log.detail`, an outbox payload, a `connector_calls` row or a run's `vars` (KW2).
3. A secret box of A copied into a row of B (as the migrator) does not open for B
   (`secrets_unavailable`), nor for another connection of A.
4. A workflow of A with a record trigger never starts for a record event of B (two tenants,
   same type key, same record ids by construction).
5. B reads A's runs, step runs, approvals, hooks or usage through every procedure of 4.5:
   nothing.
6. An approval of A cannot be decided by a member of A who is not an assignee, nor by a member
   of B with the same user id in both tenants.
7. `POST /api/hooks/<A's hook id>` on B's host: `404`, no run in A or B; on A's host with B's
   secret: `404`.
8. A replayed signed call (same signature) within 10 minutes starts no second run; a call 301
   seconds old is refused.
9. `tenant job workflows.trigger`, `workflows.step`, `workflows.arm`, `workflows.fire`,
   `workflows.escalate`, `workflows.cleanup`: each, given a payload naming ids of the other
   tenant, touches nothing of it.
10. A connection whose `baseUrl` points at `127.0.0.1`, `169.254.169.254`, a private name, a
    name that resolves to a private address, or a name that resolves to a public and a private
    address, makes no connection (the gate's test server is never reached) (KW1).

Attack cases for the gate (`packages/egress/test/attacks.test.ts`, KW1): every special-purpose
range in both families; IPv4-mapped, NAT64 and 6to4 forms of a private address; decimal,
octal and hex IPv4 spellings in the URL (refused as IP literals or after parsing); a DNS answer
that changes between check and connect (the pinned address is used); a redirect to a private
address with redirects allowed; a redirect when not allowed; credentials in the URL; a port
other than 443; a host with a trailing dot or upper case that matches a blocked pattern; the
platform's own domains; a secret placeholder in the host; a header that tries `host` or
`transfer-encoding`; a response that echoes the secret; a response over 1 MB; a server that
never answers.

Permission cases (K2, new file `packages/permissions/test/workflow-principal-matrix.test.ts`,
added to `tools/kpi/k2.mjs` beside part 4's file): for every role of the frozen matrix's
fixture and every case of the matrix, `buildServicePolicy([role])` decides as
`buildAccessPolicy([role], user)` does for a user who owns nothing; `coverIssues` is empty for a
holder that holds the role itself, and non-empty when the role widens any one action, condition,
hidden field, read-only field or grant (generated cases, at least 200).

Procedure cases (`packages/server/test/workflows/permissions.test.ts`):

1. A member with only `config.edit.pages` adds a workflow through `draftApply`: `FORBIDDEN`.
2. A member with `config.edit.workflows` and `config.publish` publishes a workflow whose service
   role reads a type they cannot read, or sees a field hidden from them, or holds
   `manageMembers` they lack: `run_as_exceeds`; the version is not written.
3. The same member widens the role of an already published workflow through `config.edit.roles`
   and publishes: `run_as_exceeds`.
4. A rollback to a version whose workflow uses a role the acting user does not cover:
   `run_as_exceeds`.
5. A condition naming a field hidden from the publisher: `invalid_formula`.
6. A button start on a record the clicker cannot read, with a service-role workflow:
   `FORBIDDEN`, no run.
7. A `trigger` workflow updating a record its triggering user cannot update: the step fails
   `forbidden`; nothing is written.
8. A run as a service role creates a record: `created_by` and owner are empty; a rule
   "own records" of that role matched nothing.
9. A member without the grant reads runs or creates hooks: `FORBIDDEN`.
10. A workflow whose feature key was switched off after publishing: the next step fails
    `feature_off`; `workflows.start` answers `NOT_FOUND`.

What the independent reviewer examines:

- T08A: the address classification and every path to a socket in `@erp/egress` (one
  `lookup`, pinned; no proxy; redirects re-checked); that `@erp/egress/testing` cannot reach
  production code; the secret box (key derivation, additional data, nonce, no value in any
  log or error); that no procedure returns or logs a secret; the `egress-only` check.
- T08C: `buildServicePolicy` and `coverIssues` against permissions.md, including what
  "conservative" refuses; the publish and rollback checks, and every way a role or a workflow
  can change without them (template upgrade excepted by design); the hidden-field rule of 2.26.
- T08E: that every record effect goes through the principal's store with a command id; that
  the principal is built as a request would be and re-checked at each step; the approval
  decision path; the route (tenant from the host only, constant-time compare, replay window,
  same answer for every refusal); every job against the other tenant; the push change.

`docs/THREAT_MODEL.md` gains lines for: server-side request forgery through connectors (the
gate), stolen connector secrets (per-tenant boxes, key only on two projects), a workflow as a
way to act beyond one's rights (principal, cover check), forged incoming calls (signature,
replay window), runaway automations (limits, chain depth).

## 6. Frozen contract clauses changed

Standing consent applies. Each changed file gets a `- CONTRACT` line in `docs/DECISIONS.md` (the
form of `docs/design/part-00.md`), `pnpm contract:record` updates the manifest, the step is
independently reviewed, and `node tools/checks/frozen.mjs --reviewed` passes at acceptance. New
sentences are appended; clause numbers do not move. T08A, T08B, T08D and T08E change no frozen
file. No frozen test file is edited in this part.

T08C:

| File | Clause | New wording (in substance) | Why |
| --- | --- | --- | --- |
| `docs/contracts/configuration.md` | §1.2 | `OBJECT_KINDS` also holds `workflow` (after the kinds part 4 added). | 2.22 |
| | new §2.10 (after part 4's last body clause) | `workflow`: the body of `WorkflowBody` in `@erp/workflow`, shape checked by `workflowBodySchema`; the format document is `docs/WORKFLOWS.md`. | 2.22 |
| | §2.7 | A sixth action, `runWorkflow`: `workflowId`, `recordId?` (an operand). | 2.23 |
| | §4.2 | The codes `invalid_formula`, `invalid_workflow`, `run_as_required`, `start_missing`, `trigger_needs_type` at a workflow. | 2.24 |
| | §4.3 | The references of a workflow and of `runWorkflow` (4.3). | 4.3 |
| | §5.9 | Workflows are not part of the result. | 2.22 |
| `docs/contracts/permissions.md` | new §2.10 (after part 4's §2.9) | `buildServicePolicy(roles)`. | 2.27 |
| | new §2.11 | `coverIssues(holder, role)`: what "holds all of a role" means until part 12. | 2.25 |

`format.test.ts` keeps refusing `kind: 'widget'` (§1.2); `resolve-cases.json` is unchanged
(no case holds a workflow, and the result has none). If a step finds another frozen test
failing, it stops and reports.

## 7. What people notice

Nothing until a feature key is switched on; tenant number one first, then plans
(`docs/REQUIREMENTS.md` C6: tier 2 and above to start with). With the keys:

- Administrators get Settings, Connections (add an account of an outside system, test it, see
  its recent calls; secrets show only as "Set") and, in the builder, Workflows: a list and an
  editor with a trigger, a run-as choice and a tree of steps.
- Publishing a workflow that runs as a role can be refused with a list of the rights the
  publisher lacks.
- Buttons on pages can start a workflow; the person sees "Workflow started".
- People asked to approve get a notification and an Approvals page (also in the user menu).
- Administrators get Settings, Workflows: runs, failures with their reason, cancel and retry,
  incoming endpoints (the secret is shown once), and usage against the plan's limits.
- A workflow acts seconds after the change that triggered it, not at once; a record updated by
  a workflow shows the person who triggered it (or nobody, for a role) in its history.
- In a read-only workspace, workflows pause and continue when it can write again.

Release: additive migrations only, no online step, no refresh prompt (old clients ignore the
new action; the new pages are routes a new build brings). K4 is run by T08A and T08E.

## 8. Stand-ins and `docs/HUMAN_TODO.md` lines

| Stand-in | Used when | Line for `docs/HUMAN_TODO.md` |
| --- | --- | --- |
| `createTestEgress` and `startTestServer` | every gate and connector test | none |
| Fake egress (`FAKE_EGRESS_DIR`) | browser suites, local development | none; section 12 note: "Connector calls from a local stack go to the fake unless `FAKE_EGRESS_DIR` is unset." |
| No `TENANT_SECRETS_KEYS` on a hosted machine | until set; connections refuse secrets | Section 5: "Create `TENANT_SECRETS_KEYS` with `pnpm secrets:key` (prints `k1:<base64>`) and set it in the client API and worker projects only, never in the admin project. Keep a copy in the password manager: without it no connection secret can be read." |
| Address ranges from memory | T08A step 1 | Section 11 (only if the IANA registries could not be reached): "Check the special-purpose ranges in `packages/egress/src/ranges.ts` against the IANA IPv4 and IPv6 special-purpose address registries." |
| Slack request shape from memory | T08A | Section 11 (only if Slack's documentation could not be reached): "Check the Slack incoming webhook request in `packages/server/src/connectors/types/slack.ts`." Section 9: "Live check: `pnpm test:live slack` with a real incoming webhook URL." |
| No live outbound call from the build machine | always | Section 9: "Live check from a hosted machine: `pnpm test:live egress` (calls `https://example.com` through the gate and confirms that `http://169.254.169.254` is refused)." |
| No outbound fixed address | always | Section 12: "Workflow and connector calls leave from the hosting provider's shared addresses; a customer that allow-lists caller addresses needs a fixed outbound address (a paid hosting option), not built." |

`pnpm secrets:key` is `tools/secrets/key.mjs` (T08A). `pnpm test:live egress` and `slack` follow
the existing `test:live` pattern.

## 9. Tests and measurements

Suites named here are new.

- T08A: `packages/egress/test/{ranges,check,request,redirects,secrets,attacks}.test.ts`;
  `packages/server/test/connectors/{secret-box,registry,http,slack,call}.test.ts`;
  `packages/server/test/procedures/connections.test.ts`; `packages/db/test/connections-tables.test.ts`;
  K1 cases 1 to 3 and 10; check `egress-only` with fixtures; `e2e/connections.spec.ts`,
  `e2e/a11y/connections.spec.ts`; `e2e/admin/connectors.spec.ts`.
- T08B: `packages/workflow/test/{schema,tree,scope,template,schedule,simulate,corpus}.test.ts`
  (the schedule test covers DST in `Europe/Stockholm`, `America/New_York` and a zone without
  DST; `simulate` is run on 1,000 generated trees: every path ends, no path exceeds the step
  count).
- T08C: `packages/config/test/workflow-kind.test.ts` (shape, refs, issues, units, the fixture);
  `packages/permissions/test/service.test.ts`, `cover.test.ts`,
  `workflow-principal-matrix.test.ts`; `packages/server/test/workflows/{publish-check,check-procedure,permissions}.test.ts`
  (cases 1 to 5 of section 5).
- T08D: `packages/builder/test/workflow-editor/*.test.tsx` (tree editing keeps `treeIssues`
  empty, ops produced, branch removal counts); `e2e/workflow-editor.spec.ts`,
  `e2e/a11y/workflow-editor.spec.ts`.
- T08E: `packages/server/test/workflows/{triggers,steps,approvals,schedules,hooks,limits,principal,retention,exactly-once,chain,latency}.test.ts`;
  `packages/server/test/procedures/{workflows,approvals,workflow-hooks}.test.ts`; K1 cases 4 to 9;
  procedure cases 6 to 10; `e2e/workflows.spec.ts` (through the editor: build a "deal won"
  workflow with a condition, an update, a notify and an approval; publish; change a record; the
  approver decides on the Approvals page; the run shows done; a button workflow started from a
  page; a webhook workflow called with a signed request from the test), `e2e/approvals.spec.ts`,
  `e2e/a11y/{approvals,workflow-settings}.spec.ts`.

KPIs touched: K1 (every track that adds a table, procedure or job: T08A, T08C, T08E), K2 (T08C,
T08E), K3 (not worse: the save path gains nothing; proven by a statement count in
`triggers.test.ts`), K4 (T08A, T08E add migrations), K6 (not worse: every new page is a lazy
route and the editor sits in the builder bundle), K5, K7 (T08C adds a fixture; not worse).

Measures of this part:

| Id | What | Target | Command |
| --- | --- | --- | --- |
| KW1 | Gate attack cases refused | 100 %, 0 connections to the test server | `pnpm test packages/egress/test/attacks.test.ts` |
| KW2 | Planted secret found anywhere outside the gate | 0 | `pnpm test packages/server/test/connectors/leak.test.ts` (T08A) and `packages/server/test/workflows/leak.test.ts` (T08E) |
| KW3 | Duplicate database effects with crashes injected between every effect and its record | 0 in 200 runs | `pnpm test packages/server/test/workflows/exactly-once.test.ts` |
| KW4 | Save to first step finished, worker running in the test process | p95 at most 3 s over 100 saves | `pnpm test packages/server/test/workflows/latency.test.ts` |
| KW5 | Extra statements in a record save with workflows switched on | 0 | `pnpm test packages/server/test/workflows/triggers.test.ts` |
| KA, KB | Browser and accessibility suites | 100 % pass; 0 serious or critical findings | `pnpm test:e2e`, `pnpm test:a11y` |

## 10. Interfaces other parts rely on, and assumptions

### 10.1 Stable from T08A (for T09A, T09B, T19, T08E)

- `@erp/egress`: everything in 4.1, unchanged in shape. Outgoing webhooks of F6 (T09A) call
  `egress().request(req, { hosts: [<endpoint host>] })` from the adapter; they sign their own
  payload and pass no secret through the gate, or pass the signing secret as a header
  placeholder. A new caller adds nothing to the allow-list of `egress-only`.
- `callConnector(db, actor, { …, source })` and the registry functions of 4.2. A new `source`
  value (`'datasource'` for T09B, `'script'` for T19) is added by that track with an additive
  migration widening the check of `connector_calls.source`.
- `defineConnector` is the extension point for a packaged connector: a file under
  `packages/server/src/connectors/types/`, a line in its `index.ts`, a feature key, catalog
  keys in `connectors`. Recipe in `docs/HOWTO.md` ("Add a connector").
- `sealSecrets`, `openSecrets` (`packages/server/src/connectors/secret-box.ts`): any tenant
  secret (T08E's hooks, T09A's webhook secrets) uses them with its own owner id.
- `tenant.integration_connections`, `tenant.connector_calls` as in 3.1.

### 10.2 Stable from T08B (for T08C, T08D, T08E, T09B, T13B, T15, T19)

- `WorkflowBody`, `Step`, `Trigger`, `workflowBodySchema`, `WORKFLOW_LIMITS`, `treeIssues`,
  `workflowIssues`, `workflowRefs`, `scopeAt`, `parseTemplate`, `nextStep`, `nextRunAt`,
  `canonicalJson`, `simulate`, `workflowFeatureUnits`.
- `defineStepType` is the definition half of the "workflow step type" extension point: a new
  step type (T13B's `ai`, T19's `script`, a step of T15) adds `src/steps/<type>.ts` with its
  schema, references, formulas, templates, declarations and feature key, and a line in
  `src/steps/index.ts`; T08E's `defineStepRunner` is the other half; T08D's
  `steps/<type>.tsx` the form. Recipe in `docs/HOWTO.md` ("Add a workflow step type").
- `nextRunAt` is for any scheduled thing (T09B's scheduled imports).

### 10.3 Stable from T08C

- Object kind `workflow`; action `runWorkflow`; the issue codes of 4.3.
- `buildServicePolicy`, `coverIssues` (part 12 replaces the body of `coverIssues` with its
  delegation rule and keeps the name and the result shape); `workflowPublishIssues`;
  `workflowEnv`; procedure `workflows.check`.
- Feature keys of section 4.

### 10.4 Stable from T08E (for T13B, T15, T19)

- `startRun` with a `button` trigger is how anything outside the engine starts a workflow on a
  person's behalf: T13B's AI calls it after the person confirmed, with the person's actor and a
  new command id, exactly as `workflows.start` does (or calls `workflows.start` itself).
- `defineStepRunner(type, run)` and `StepContext`; `StepOutcome`. A step runner does its record
  writes through `ctx.principal.store` with `commandId: ctx.stepRun.command_id`, and outside
  calls through `callConnector` or `egress()`.
- `commandIdOf` in `@erp/records`.
- Templates of invoicing (T15) ship workflows as ordinary objects of their template documents;
  a service role in a template is not cover-checked (2.25).
- Notification kinds `workflow.notify`, `workflow.approval`, `workflow.approval_escalated`;
  events `workflow.run.start`, `approval.decide` (identifiers only).
- Limit keys `workflows.runsPerMonth`, `workflows.callsPerMonth`, `workflows.emailsPerDay`,
  `workflows.active`.

### 10.5 Assumed of parts not built yet

- T02A (`docs/design/part-02.md` section 10): `defineJob`, `onEvent` with a prefix,
  `defineSchedule`, `enqueueJob` with `runAt`, `cancelJob`, `JobContext.commit`, `again`, queues
  `automation` and `bulk`, the 20-second limit, `runJobsUntilIdle`, the K1 rule for jobs.
- T03 (`docs/design/part-03.md` section 10): `store.history`, `HistoryEntry` with `actor` and
  `changes`; `commandId` on create and update; `record_versions.command_id`.
- T04 (`docs/design/part-04.md` section 10): format 2; `GRANT_KEYS` with
  `config.edit.workflows`; `ctx.grants`; `ProcedureMeta.grant` as a list; the kind table and
  feature checks of `builder.draftApply`; `previewDoc`; the limits map with part 4's keys;
  permissions.md §2.9 as the last clause of §2; `tools/kpi/k2.mjs` running more than one file.
- T07A (`docs/design/part-07.md` 4.1, 10.1): `notify`, `archiveNotifications`,
  `defineNotificationKind` with `authorText` and `link`, `recipientAccess`, `listPeople`,
  `isMember`, `people.list`, `PUSH_HOSTS`, `sendPush`.
- T07B (`docs/design/part-07.md` 4.3, 4.4, 10.1): `planFormula`, `formulaEnv` with `vars` and
  `hidden`, `evalOnRecords`, `evaluatePlan`, `functionList`, the purposes `condition` and
  `value`, record variables as functions from field id to value.
- T01A: `effect` on procedures; the tenant's read-only and locked states, read from the tenant
  runtime as the request path reads them.

If an assumption does not hold when a step starts, the step stops and reports; it does not
rebuild the other track's interface.

### 10.6 Shared files

All additions are single lines or one new case; none rewrites.

| File | Tracks of this part (and others) | What |
| --- | --- | --- |
| `tools/checks/layout.mjs`, `.dependency-cruiser.cjs` | T08A, T08B, T08C, T08D (T07B, T02A) | package names, rules |
| `packages/config/src/features.ts` | T08A, T08C (T03, T04, T07A, T07C, T07D) | keys |
| `packages/db/src/schema/tenant.ts`, `packages/db/test/tenant-rows.ts`, `client-role.extras.json` | T08A, T08E | tables |
| `packages/api-contract/src/contract/index.ts`, `packages/server/src/procedures/index.ts` | T08A, T08C, T08E | groups |
| `packages/api-contract/src/contract/workflows.ts`, `packages/server/src/procedures/workflows.ts` | T08C creates, T08E adds | procedures |
| `packages/config/src/contract.ts`, `format/schema.ts`, `format/refs.ts`, `format/stack.ts` | T08C (T07D, T03 add members) | kind, action, issues |
| `packages/server/src/procedures/builder.ts` | T08C (part 4's file; expected by part 4's 10) | kind row, feature rule, publish check |
| `packages/runtime/src/actions.ts` | T08E | one case |
| `packages/builder/src/…` action editor | T08D | one choice |
| `packages/server/src/notifications/kinds.ts`, `adapters/push.ts` | T08E (T07A, T07C) | kinds; the gate |
| `registerServerJobs()`, `routes/index.ts` | T08E | jobs, route |
| `apps/client/src/router.tsx`, `views/shell.tsx`, settings menu | T08A, T08E (T04, T07A) | routes, one menu line each |
| `apps/admin/src/views/tenants/plan.tsx`, admin router | T08A, T08E (T04) | page link, limit keys |
| `tools/kpi/k2.mjs` | T08C (T04) | one file |
| `tools/checks/index.json`, `tools/checks/egress-allow.json` | T08A (later: any track calling a vendor) | the check |
| `packages/i18n/locales/*` | T08A (`connectors`), T08D (`workflowEditor`), T08E (`workflows`) | own namespaces |
| `docs/ARCHITECTURE.md`, `HOWTO.md`, `RUNBOOK.md`, `HUMAN_TODO.md`, `THREAT_MODEL.md`, `DECISIONS.md`, `BUILD_REPORT.md`, `.env.example` | all | added lines only |

## 11. Corrections

To `autobuild/tracks.json`:

- Replace T08 (one track, 22 steps, needs T07A and T07B) by five: **T08A** "Gate for outgoing
  calls and connectors" (part 8, groups "F8: gate, connectors", needs `[]`, 15 steps);
  **T08B** "Workflow format" (F5, needs `[]`, 8); **T08C** "Workflows in the configuration" (F5,
  needs `["T04", "T07B", "T08B"]`, 9); **T08D** "Workflow editor" (F5, needs
  `["T08C", "T08A", "T07A"]`, 11); **T08E** "Workflow engine, approvals, run history" (F5,
  needs `["T02A", "T03", "T07A", "T08A", "T08C", "T08D"]`, 20). Total 63 steps; the roadmap's
  middle estimate (8.5k and 1.9k lines of code for F5 and the F8 part, 6.8k of tests) gives 22
  at the MVP's pace, and this part adds a package of security code, a second package and five
  sets of pages. T08A and T08B start today.
- T09A needs **T08A** as well: its outgoing webhooks call tenant-chosen hosts and must pass the
  gate (decision 025).
- T09B needs **T08A and T08B** (connections and the gate for HTTP data sources; `nextRunAt` for
  scheduled imports), not "T08".
- T13B needs **T08E** (in place of "T08").
- T15 needs **T08E** (in place of "T08").
- T19 needs **T08A and T08E** (in place of "T08").

To `docs/plan/BUILD_ORDER.md` and `docs/plan/ROADMAP.md`: part 8 and F5 also need F1 (record
history and repeat-safe saves, 2.4) and F9 (the configuration format and the builder grants
part 8 builds on); they need only the formula language of F4, not its computed fields. Part 8's
size is about 63 steps, not 22.

To `docs/plan/DATA_MODEL.md` (for whoever next edits it): `workflow_wait` and `schedule_state`
are built as step-run columns and `tenant.workflow_schedules` over part 2's durable delayed
jobs (2.31); `integration_connection` is `tenant.integration_connections`.
