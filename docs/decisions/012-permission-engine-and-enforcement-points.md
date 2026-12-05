# 012. The permission engine and every place it is enforced

- **Status:** accepted, 5 December 2026
- **Reversibility:** very hard. The model is stored in every tenant's roles, and the enforcement point is the spine of the server.
- **Covers:** roles, record-level and field-level rules, org scoping; enforcement in reports, exports, search, AI, the API and scripts; staff access to tenant data.

## In plain language

Each company defines its own roles and what each role may see and do. A rule can be as broad as "can use the CRM" or as narrow as "sales reps see only their own deals" or "only finance sees cost price". These rules are data that the tenant edits, not code. **All of them are enforced in one place on the server, the record engine, which every route to the data must pass through.** The database's own row-level security is kept for one job only: keeping tenants apart.

## Options considered

1. **Express every rule as database row-level security.** The database would enforce everything. But rules are tenant-defined and change daily; this would mean generating and altering thousands of database policies at run time, or one generic policy calling a slow rule-evaluating function on every row. Field-level rules cannot be expressed this way at all for data inside JSONB documents. Rejected.
2. **An external authorization service** (Zanzibar-style products such as OpenFGA, WorkOS FGA, Oso Cloud). Strong at "who shared what with whom"; weak at filtering large lists by conditions on the record's own fields, which is the ERP's main need. Adds a vendor and a network hop to every query. Rejected for v1.
3. **An in-house engine that compiles rules into the same SQL the record engine already generates.** Chosen.

## Decision

### The model

- **Principals** (who is acting): a user, an API key, a workflow, a script, or the AI assistant acting for a user. Staff who enter a tenant act as a staff principal under an access grant.
- **Organisation structure:** legal entities and a tree of org units (branch, department, team) per tenant. Users are assigned to org units; records carry an owner, an org unit and a legal entity as real, indexed columns.
- **Roles** are tenant-defined configuration (versioned with everything else, shipped as defaults in templates). No role name is ever hard-coded; code checks *capabilities*, never role names. A role contains:
  - **capability grants** (use the builder, manage users, see billing, use the API, use AI);
  - **record grants**, per record type: the allowed actions (read, create, update, delete, export, plus actions a module defines such as approve or post), an optional **row scope**, and **field rules**.
- **Row scope** is a condition written in the formula language, restricted to the subset that can be turned into SQL: comparisons on the record's fields, the user's identity and attributes, membership of the user's org units including sub-units, and one step through a relation ("contacts of accounts I own").
- **Field rules** mark fields as hidden, read-only or editable per role. Fields can carry classification tags (cost, salary, personal data), and a rule can target a tag, so a newly added cost field is hidden automatically.
- **Combination:** nothing is allowed unless granted; a user's roles add up. There are no "deny" rules in v1, which keeps the result explainable.
- **An explain tool** in the builder answers "why can (or can't) this user see this record or field" from the same engine.

### The single enforcement point

For every operation the engine computes `(allowed?, row condition, field mask)` for the principal, then:

- adds the row condition to the SQL, so lists, page counts, totals and KPIs are correct by construction and never computed over rows the user cannot see;
- strips hidden fields before data leaves the server, and refuses hidden fields as filter, sort, group-by or aggregate inputs (otherwise their values could be inferred);
- checks writes field by field.

### Every route to data goes through it

| Route | How it is covered |
| --- | --- |
| App screens (blocks) | Blocks can only obtain data through declared data needs, which the runtime sends to the record engine. |
| Public API and webhooks | Same endpoints as the apps. An API key is bound to a role. Webhook payloads are built as the subscription's role. |
| Reports, KPIs, exports | Run as record-engine queries for the requesting user. Export is its own action and is audited. |
| Search | Search lives in PostgreSQL and runs through the record engine, so the same row and field rules apply. |
| AI | The assistant has no database access. It calls the same API with the user's token; confirmation is required before any write. |
| Workflows and automations | Run as a declared service role chosen at design time and shown to the tenant admin, or as the triggering user. |
| Staff scripts | Receive a short-lived token bound to a declared role in one tenant; call the public API only. |
| Print and PDF | Rendered on the server from record-engine queries as the requesting user. |
| Local cache in the browser | Holds only what the server already returned to that user; purged when the user's permissions change (decision 013). |
| Change feed | Carries identifiers and change kinds only, never field values; the client re-reads through the engine. |
| Emails and notifications | Content is rendered as the recipient where the recipient is a user, otherwise as the workflow's role. |

### Staff access

- Staff identities live only in the control plane. Staff roles use the same grant model over control-plane resources.
- To see or change a tenant's data, a staff member opens an **access grant**: tenant, reason, a role inside that tenant (read-only support by default), and an expiry (default one hour). Tenants on eligible plans can require their own approval first.
- Every action under a grant is written to both the platform audit log and the tenant's audit log, which the tenant can read. The screen shows a permanent banner during impersonation.
- Not all staff can open grants; that right is itself a staff permission.

### How it is tested

- **A permission matrix**: tables of role × record × field → expected outcome, run against every route in the table above (API, export, search, report, AI tool calls, PDF).
- **Generated tests** that create random roles and records and check that list results always equal the row-by-row answer of a deliberately simple reference implementation.
- **Mutation testing** on the engine (decision 006).

## Consequences

- One place to reason about, test and audit. A new block type or module cannot bypass permissions.
- Row scopes are limited to what compiles to SQL. Exotic rules need a core change (listed in decision 010).
- Field-level rules cost a little on every response; the mask is cached per role set and configuration release.
- Per-record manual sharing ("share this one deal with Anna") is not in v1; the model leaves room for a `record_shares` table.

## When to revisit

- Customers need per-record sharing or deny rules.
- The v2 portal introduces external users: they fit the model as principals with their own roles, but row scopes "records linked to my company" should be reviewed for performance.
