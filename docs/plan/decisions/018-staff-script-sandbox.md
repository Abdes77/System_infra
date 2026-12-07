# 018. The sandbox for staff scripts

**Status (7 December 2026): Holds, with changes.** Nothing of it is built (the MVP runs no code supplied by anyone, R48). The sandbox is roadmap group F18, after workflows (F5), the public API (F6) and data sources (F8); it also relies on passkeys for staff (F11) and time-limited access grants for staff (F12), neither built yet. The outbound gate below is built earlier, with workflows (F5, `docs/plan/BUILD_ORDER.md` part 8), because workflows call outside systems from then on; F18 routes scripts through it. Two things changed around it: Cloudflare is not part of the stack the platform keeps, so Workers for Platforms would be a new vendor (`docs/plan/ROADMAP.md`, "Where the MVP's stack runs out"); and there is no human reviewer of any kind (`docs/REQUIREMENTS.md` sections 1 and 12), so flagged single-person publishes are checked by an independent Claude review, not by a person. The owner decided that scripts may run for tenants with strict data-location rules, with a per-tenant switch that turns them off where a contract requires (`docs/REQUIREMENTS.md` section 14, B6).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** medium. Scripts are plain TypeScript that call the platform's public API, so they can be moved to another sandbox; the script SDK they are written against should stay stable.
- **Covers:** staff scripts (`docs/REQUIREMENTS.md` section 4).

## In plain language

When a client asks for something no block, formula or workflow can do, the owner's staff can write a small script inside the admin app. A script is real program code, so it is treated as untrusted: it runs **on a different provider's machines, in a locked box** with no access to the platform's database, secrets or network. The only thing a script can do is call the platform's ordinary API with a short-lived pass that is limited to one tenant and one named role. Tenants never write scripts.

The box is **Cloudflare Workers for Platforms**, a service built for exactly this: running other people's code safely, each script in its own *isolate* (a sealed, lightweight execution compartment of the kind web browsers use to keep tabs apart).

Three things were tightened after the independent review:

- **A script cannot do more than the person who published it.** It runs under a role that is written down in advance, and that role may not contain any right its author does not hold in that tenant.
- **Putting a script live is a guarded act.** It needs a second person's approval. While the company has only one person, it needs a fresh passkey check (passkeys for staff come with roadmap group F11; today staff confirm with an authenticator app) and leaves a specially marked entry in the audit log. The tenant's own administrators can see every script that exists for them and every run.
- **The sandbox is designed now but built later,** when the first tier-3 customer actually needs a script (roadmap group F18). Until then nothing of it runs in production.

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Cloudflare Workers for Platforms** | $25/month including 20 million requests and 1,000 scripts ($0.02 per extra script). Per-invocation limits on CPU time and outbound requests. Memory fixed at 128 MB. An *outbound Worker* intercepts every network call a script makes and can inject credentials so that "customer code never handles the credentials"; raw sockets are disabled. Sources: https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/reference/pricing/ , https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/custom-limits/ , https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/outbound-workers/ | **Chosen.** When chosen, Cloudflare was to be the platform's edge provider, so this added no vendor. The platform now keeps the MVP's stack, so it would add Cloudflare as a vendor (named in `docs/plan/ROADMAP.md` for F18). |
| Cloudflare Dynamic Workers | Same technology, loads code on the fly. Open beta since March 2026, no general-availability notice found. https://developers.cloudflare.com/changelog/post/2026-03-24-dynamic-workers-open-beta | Not yet; natural successor |
| Vercel Sandbox (small virtual machines) | Generally available, strong network controls and credential brokering. About $740/month for a million short runs because of a one-minute billing minimum. https://vercel.com/docs/sandbox/pricing | Too costly for short scripts |
| E2B, Daytona, Modal (virtual-machine sandboxes) | Built for long AI-agent sessions; slower start, per-second pricing, weaker fit for JavaScript snippets. https://e2b.dev/pricing | Rejected |
| AWS Lambda with tenant isolation | Strong isolation, but no built-in outbound allow-list and one shared permission role for all tenants. https://docs.aws.amazon.com/lambda/latest/dg/tenant-isolation.html | Rejected |
| Deno Deploy / Subhosting | Being shut down around April 2027 after Deno's move to Cloudflare. https://deno.com/blog/cloudflare | Rejected |
| In-process sandboxes (quickjs-emscripten, isolated-vm) | Their own maintainers say they are unaudited or not a sufficient security boundary, and they would run inside the core's process. https://github.com/justjake/quickjs-emscripten , https://github.com/laverdet/isolated-vm | Rejected: same trust zone as the core |

## Why this is kept, and when it is built

The independent review asked whether a script sandbox is too much for a solo builder and should be cut. It is kept in the design for two reasons. The requirements ask for it by name (`docs/REQUIREMENTS.md` section 4: small sandboxed scripts written inside the admin app, for the owner's staff only). And deciding now where such code will run is what keeps it out of the core: without a named place for it, the first urgent client request would be answered by adding client-specific code to the platform itself, which is the outcome this whole architecture exists to prevent.

What changed is the timing. **The sandbox is built only when the first tier-3 customer needs it, as roadmap group F18.** Nothing before that depends on it. Until it exists, tier-3 requests are met with what is already there: formulas (F4), workflows (F5), HTTP connectors (allow-listed calls to outside systems, F8) and, where the need is general, a new block type or workflow step added to the platform through the normal delivery pipeline. Building the sandbox is a contained piece of work because scripts use only the public API (F6), which F18 needs first.

The vendor facts in the table above were read on 5 December 2026 and must be read again before the sandbox is built.

## Decision

### Trust zones

```
 Platform core (API, worker, database)          Sandbox (Cloudflare)
 ─────────────────────────────────────          ────────────────────
 decides to run script S for tenant T    ──►    dispatcher starts S in its own isolate
 issues a 60-second key: tenant T,              S has: its input, the SDK, the key
   declared role R, script S                    S has no database, no secrets, no sockets
                                                every outbound call passes the outbound gate:
 public API  ◄── key ────────────────────────     - platform API: allowed
 (permission engine applies as role R)            - hosts on the script's allow-list: allowed,
                                                    secrets injected by the gate
                                                  - anything else: refused
```

A script never holds a database connection. None of the platform's database roles (four in decision 006; three in the MVP) is ever issued to the sandbox, and the sandbox has no network route to any database. Everything a script reads or writes goes through the public API, where the permission engine treats it like any other caller.

### Who a script acts as

- **A declared service role.** Each script names one role (decision 012) that it runs as, for example "Stock import". The role is ordinary configuration: it lists which record types and fields the script may read and write. It is shown on the script's page in plain words.
- **You may only delegate what you hold.** The declared role may not contain any capability, record grant or field right that the publishing staff member does not hold in that tenant under their current access grant (decision 012; access grants are roadmap group F12). The check runs when the script is published and again whenever the role's definition is changed; a publish that would give a script more than its author holds is refused. A script is therefore never a way to reach data its author could not reach by hand.
- **A short-lived, scoped key.** For each run the platform issues a key valid for 60 seconds and bound to that tenant, that role and that script version. It is the only credential the script ever sees, it works only against the public API, and it is useless for any other tenant.
- **Identifiers in, data through the API.** The job that starts a script carries identifiers only (tenant, script, the record or event concerned), like every background job (decision 016). The script fetches the fields it needs through the API as its declared role. The one exception is an inbound webhook, whose body is by nature the input.

### What scripts can be attached to

Scripts are the general escape hatch behind five named hooks: a **workflow step**, a **data source** (returns rows for blocks and reports), an **action** behind a button, an **inbound webhook handler**, and a **scheduled task**. So yes: scripts also power custom data sources and one-off integrations. They are **never** run inside the database transaction of a save; validation and computed values use formulas.

Two of the hooks need extra care:

- **Inbound webhook handler.** The sender must sign each request with a secret agreed when the endpoint is created; the platform checks the signature and a timestamp (to stop replays) before any script starts. An unsigned or wrongly signed request never reaches the sandbox. The handler runs as the script's declared role, not as any user.
- **Data source and button action.** These are started by a user, but the script still runs as its own declared role, so its results could include rows that user may not see. A script-backed data source therefore states which record types its output is drawn from, and the block that shows it is available only to roles that can read those types. This is checked at publish.

### Limits (defaults, adjustable per script by senior staff)

| Limit | Default |
| --- | --- |
| CPU time per run | 200 ms (hard ceiling 5 s) |
| Wall-clock time per run | 30 s |
| Memory | 128 MB (fixed by the provider) |
| Outbound calls per run | 50 |
| Input and output size | 1 MB each |
| Runs per tenant per minute | 60 |
| Destinations | Platform API plus an explicit per-script allow-list of outside hosts |
| Lifetime of the run's key | 60 seconds |

### Secrets

Secrets (keys for a client's other systems) are stored encrypted in the tenant's `integration_connection` table. A script refers to a secret by name; the outbound gate adds the real value to the outgoing request. The script's code and logs never contain it.

### Publishing, approval and audit

- A script is a config object (decision 009): draft, test run against a test tenant, publish, rollback. Published versions are immutable.
- **Three acts are guarded:** publishing a script version, changing its allow-list of outside hosts, and attaching or changing a secret it may use. Each needs the staff permission "publish scripts" **and a second approver**, a different staff member who sees the code change, the declared role, the allow-list and the secrets by name.
- **While the company has one person** there is no second approver. The guarded acts then require *step-up sign-in* (a fresh passkey check at that moment, even though the person is already signed in; passkeys for staff are roadmap group F11) and write a **flagged** entry to the audit log, so that every unreviewed publish can be listed later for the independent Claude review and, if certification is pursued, for auditors (decision 025). When a second staff member exists, the approver rule switches on and cannot be switched off for scripts.
- **Visible to the tenant.** The tenant's administrators see, in their own audit log, every script installed for them (name, purpose, declared role, outside hosts it may call), every publish and approval, and every run. They do not see the code unless staff share it. Nothing a script does to their data is invisible to them: each change it makes is recorded in record history with the script as the route (decision 007).
- Every run writes a `script_invocation` row: tenant, script version, trigger, duration, API calls made, outside hosts called, outcome.
- **Logs are redacted and short-lived.** Console output is collected by the platform, not left at the sandbox provider, and stored with the run in the tenant's own database. Before storing, the values of secrets and of fields carrying a classification tag (`personal`, `financial`, `secret` or tenant-defined) are masked: the API marks such fields in its responses to script keys and the SDK's `log` function prints a mask in their place. Redaction of free text a script builds itself cannot be perfect, so logs are also treated as tenant data: readable only by staff holding an access grant for that tenant (F12), kept 30 days, then deleted. Whether the sandbox provider can be set to keep no copy of console output is to be confirmed before the sandbox is built.
- Each script and each tenant has a kill switch.

### Authoring

Staff write TypeScript in an editor inside the admin app against a typed SDK (`records.query`, `records.update`, `http.fetch`, `log`). The AI assistant can draft a script; it is still tested and published by a person, under the guarded-publish rule above.

### How it is proven (when built)

- A script whose declared role exceeds its author's rights is refused at publish.
- A run's key is refused for another tenant, after 60 seconds, and for any endpoint outside the public API.
- A call to a host that is not on the allow-list is refused by the outbound gate; a secret never appears in script input, output or logs.
- An unsigned inbound webhook starts nothing.
- The canary-data scan of decision 006 covers script output, logs and outbound requests.

## Consequences

- A faulty or malicious script cannot reach another tenant's data: its key is for one tenant, and the API enforces that as for any other caller. Inside its tenant it cannot exceed its declared role, and that role cannot exceed its author.
- With one person in the company, "second approver" is replaced by step-up sign-in and a flagged audit entry. That is a record, not a review. The independent Claude review (`docs/REQUIREMENTS.md` section 12) can list and check those entries, but no person does: the owner decided on 7 December 2026 that there is no human reviewer, and accepts that an AI reviewer can miss what the AI author missed.
- Tier 3 is on sale before the sandbox exists only as "staff customization through configuration and connectors". Script-based customization is promised to a customer only once F18 is scheduled.
- Scripts cost a network round trip per API call, so they suit integration and glue work, not tight loops over thousands of records. Bulk operations get dedicated API endpoints.
- 128 MB and 5 s of CPU are hard ceilings. A requirement beyond them is a signal that it needs a proper block, step type or module.
- Script payloads pass through Cloudflare's network. For tenants whose contract requires it, scripts are turned off per tenant (`docs/REQUIREMENTS.md` section 14, B6).

## When to revisit

- Before building (F18): read the provider's documentation again; prices, limits and the status of Dynamic Workers will have moved.
- Dynamic Workers reaches general availability: it removes the per-script deployment step.
- Tier-2 tenants ask to write scripts: possible in the same sandbox with lower limits, but it changes the support and abuse picture and is a product decision.
