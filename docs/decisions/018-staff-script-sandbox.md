# 018. The sandbox for staff scripts

- **Status:** accepted, 5 December 2026
- **Reversibility:** medium. Scripts are plain TypeScript that call the platform's public API, so they can be moved to another sandbox; the script SDK they are written against should stay stable.
- **Covers:** Part 4 point 9 of the brief.

## In plain language

When a client asks for something no block, formula or workflow can do, the owner's staff can write a small script inside the admin app. A script is real program code, so it is treated as untrusted: it runs **on a different provider's machines, in a locked box** with no access to the platform's database, secrets or network. The only thing a script can do is call the platform's ordinary API with a short-lived pass that is limited to one tenant and one role. Tenants never write scripts.

The box is **Cloudflare Workers for Platforms**, a service built for exactly this: running other people's code safely, each script in its own *isolate* (a sealed, lightweight execution compartment of the kind web browsers use to keep tabs apart).

## Options considered (facts checked 5 December 2026)

| Option | Finding | Verdict |
| --- | --- | --- |
| **Cloudflare Workers for Platforms** | $25/month including 20 million requests and 1,000 scripts ($0.02 per extra script). Per-invocation limits on CPU time and outbound requests. Memory fixed at 128 MB. An *outbound Worker* intercepts every network call a script makes and can inject credentials so that "customer code never handles the credentials"; raw sockets are disabled. Sources: https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/reference/pricing/ , https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/custom-limits/ , https://developers.cloudflare.com/cloudflare-for-platforms/workers-for-platforms/configuration/outbound-workers/ | **Chosen.** Cloudflare is already the platform's edge provider, so this adds no vendor. |
| Cloudflare Dynamic Workers | Same technology, loads code on the fly. Open beta since March 2026, no general-availability notice found. https://developers.cloudflare.com/changelog/post/2026-03-24-dynamic-workers-open-beta | Not yet; natural successor |
| Vercel Sandbox (small virtual machines) | Generally available, strong network controls and credential brokering. About $740/month for a million short runs because of a one-minute billing minimum. https://vercel.com/docs/sandbox/pricing | Too costly for short scripts |
| E2B, Daytona, Modal (virtual-machine sandboxes) | Built for long AI-agent sessions; slower start, per-second pricing, weaker fit for JavaScript snippets. https://e2b.dev/pricing | Rejected |
| AWS Lambda with tenant isolation | Strong isolation, but no built-in outbound allow-list and one shared permission role for all tenants. https://docs.aws.amazon.com/lambda/latest/dg/tenant-isolation.html | Rejected |
| Deno Deploy / Subhosting | Being shut down around April 2027 after Deno's move to Cloudflare. https://deno.com/blog/cloudflare | Rejected |
| In-process sandboxes (quickjs-emscripten, isolated-vm) | Their own maintainers say they are unaudited or not a sufficient security boundary, and they would run inside the core's process. https://github.com/justjake/quickjs-emscripten , https://github.com/laverdet/isolated-vm | Rejected: same trust zone as the core |

## Decision

### Trust zones

```
 Platform core (API, worker, database)          Sandbox (Cloudflare)
 ─────────────────────────────────────          ────────────────────
 decides to run script S for tenant T    ──►    dispatcher starts S in its own isolate
 issues a 60-second token: tenant T,            S has: its input, the SDK, the token
   role R, script S                             S has no database, no secrets, no sockets
                                                every outbound call passes the outbound gate:
 public API  ◄── token ──────────────────────     - platform API: allowed
 (permission engine applies as role R)            - hosts on the script's allow-list: allowed,
                                                    secrets injected by the gate
                                                  - anything else: refused
```

### What scripts can be attached to

Scripts are the general escape hatch behind five named hooks: a **workflow step**, a **data source** (returns rows for blocks and reports), an **action** behind a button, an **inbound webhook handler**, and a **scheduled task**. So yes: scripts also power custom data sources and one-off integrations. They are **never** run inside the database transaction of a save; validation and computed values use formulas.

### Limits (defaults, adjustable per script by senior staff)

| Limit | Default |
| --- | --- |
| CPU time per run | 200 ms (hard ceiling 5 s) |
| Wall-clock time per run | 30 s |
| Memory | 128 MB (fixed by the provider) |
| Outbound calls per run | 50 |
| Input and output size | 1 MB each |
| Runs per tenant per minute | 60 |
| Destinations | Platform API plus an explicit per-script allow-list |

### Secrets

Secrets (keys for a client's other systems) are stored encrypted in the tenant's `integration_connection` table. A script refers to a secret by name; the outbound gate adds the real value to the outgoing request. The script's code and logs never contain it.

### Versioning and audit

- A script is a config object (decision 009): draft, test run against a sandbox tenant, publish, rollback. Published versions are immutable.
- Publishing requires the staff permission "publish scripts"; an optional second approver can be required.
- Every run writes a `script_invocation` row: tenant, script version, trigger, duration, API calls made, outcome. Console output is kept for 30 days.
- Each script and each tenant has a kill switch.

### Authoring

Staff write TypeScript in an editor inside the admin app against a typed SDK (`records.query`, `records.update`, `http.fetch`, `log`). The AI assistant can draft a script; it is still tested and published by a person.

## Consequences

- A faulty or malicious script cannot reach another tenant's data: its token is for one tenant, and the API enforces that as for any other caller.
- Scripts cost a network round trip per API call, so they suit integration and glue work, not tight loops over thousands of records. Bulk operations get dedicated API endpoints.
- 128 MB and 5 s of CPU are hard ceilings. A requirement beyond them is a signal that it needs a proper block, step type or module.
- Script payloads pass through Cloudflare's network. For tenants with strict residency requirements scripts can be disabled per tenant (see `OPEN_QUESTIONS.md`).

## When to revisit

- Dynamic Workers reaches general availability: it removes the per-script deployment step.
- Tier-2 tenants ask to write scripts: possible in the same sandbox with lower limits, but it changes the support and abuse picture and is a product decision.
