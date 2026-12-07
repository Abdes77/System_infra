# 012. The permission engine and every place it is enforced

**Status (7 December 2026): Superseded in part.** The core is built: roles as tenant data with two grants (`customize`, `manageMembers`), read, create, update and delete rules per record type with an optional condition, hidden and read-only fields, roles that add up, and enforcement in the record store only, the read condition inside the SQL of every query (`docs/contracts/permissions.md`; `docs/ARCHITECTURE.md` section 7; K2: 737 of 737 cases). Changed: a user with several roles sees the combination of their roles (`docs/REQUIREMENTS.md` section 4.1), which replaces the one profile at a time and the switch below; a home page per role, with an order the tenant sets for whose home page wins, is roadmap group F9. A tenant may create as many roles as it wants (section 4.1); this record sets no cap, but the MVP has built limits (20 roles per user, 20 roles per page or navigation item, 2,000 configuration objects per document) that the roadmap closes. Staff hold no access grants: they enter a tenant by support sign-in as one of its users (R22), and the admin app reads tenant configuration and the audit trail directly; from launch the tenant's admins get an email when a support sign-in starts and can read the list of staff accesses (checklist item 1.13; `docs/REQUIREMENTS.md` section 14, B5); time-limited grants with a reason, of which the admins are always told, and prior approval as an option on enterprise plans, are F12. The search index holds hidden fields too and tests every match again on the fields the reader may see (R63; `docs/contracts/permissions.md` section 5.2), in place of side-door rule 1. The owner's company is tenant number one. Not built yet: org units, rules that follow links, classification tags, finer rights, the explain tool and the delegation check (F10); history (F1); computed fields (F4); pre-computed totals (S9); the device copy (F17).

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** very hard. The model is stored in every tenant's roles, and the enforcement point is the spine of the server.
- **Covers:** roles, record-level and field-level rules, org scoping; enforcement in reports, exports, search, AI, the API and scripts; staff access to tenant data.

## In plain language

Each company defines its own roles and what each role may see and do. A rule can be as broad as "can use the CRM" or as narrow as "sales reps see only their own deals" or "only finance sees cost price". These rules are data that the tenant edits, not code. **All of them are enforced in one place on the server, the record engine, which every route to the data must pass through.** The database's own row-level security is kept for one job only: keeping tenants apart.

The independent review found that hiding a field in the main query is not enough: a hidden value can still leak sideways through search, through a record's history, through a calculated field that uses it, through the *name* of the field, or through a pre-computed total. Each of those side doors is now closed by a named rule below, and each has its own automated test.

## Options considered

1. **Express every rule as database row-level security.** The database would enforce everything. But rules are tenant-defined and change daily; this would mean generating and altering thousands of database policies at run time, or one generic policy calling a slow rule-evaluating function on every row. Field-level rules cannot be expressed this way at all for data inside JSONB documents. Rejected.
2. **An external authorization service** (Zanzibar-style products such as OpenFGA, WorkOS FGA, Oso Cloud). Strong at "who shared what with whom"; weak at filtering large lists by conditions on the record's own fields, which is the ERP's main need. Adds a vendor and a network hop to every query. Rejected for v1.
3. **An in-house engine that compiles rules into the same SQL the record engine already generates.** Chosen.

**What would change the choice:** per-record sharing becoming the main need (documents shared person to person, as in a file-sharing product) would favour option 2 alongside the in-house engine.

## Decision

### The model

- **Principals** (who is acting): a user, an API key, a workflow, a script, or the AI assistant acting for a user. Staff who enter a tenant act as a **staff principal**: the cell's API accepts a signed access-grant token from the control plane naming one tenant, one role inside it and an expiry of at most one hour (decisions 006 and 011; roadmap group F12; the MVP uses support sign-in, Status above). A staff principal is subject to exactly the same engine as everyone else, with the role on its grant.
- **Organisation structure:** legal entities and a tree of org units (branch, department, team) per tenant. Users are assigned to org units; records carry an owner, an org unit and a legal entity as real, indexed columns.
- **Roles** are tenant-defined configuration (versioned with everything else, shipped as defaults in templates). No role name is ever hard-coded; code checks *capabilities*, never role names. A role contains:
  - **capability grants** (manage users, see billing, use the API, use AI, and the five separate customization capabilities `config.edit.pages`, `config.edit.data`, `config.edit.workflows`, `config.edit.roles`, `config.publish` described in decision 011);
  - **record grants**, per record type: the allowed actions (read, create, update, delete, export, plus actions a module defines such as approve or post), an optional **row scope**, and **field rules**.
- **Row scope** is a condition written in the formula language, restricted to the subset that can be turned into SQL: comparisons on the record's fields, the user's identity and attributes, membership of the user's org units including sub-units, and one step through a relation ("contacts of accounts I own").
- **Field rules** mark fields as hidden, read-only or editable per role. Fields can carry **classification tags**: the built-in tags `personal`, `financial` and `secret`, plus tags a tenant defines (for example "salary"). A rule can target a tag, so a newly added field with the tag is hidden automatically.
- **Combination:** nothing is allowed unless granted; a user's roles add up (the result is the union of their grants). There are no "deny" rules in v1, which keeps the result explainable.
- **An explain tool** answers "why can (or can't) this user see this record or field" from the same engine.

### Users with several roles

- **What they may do** is the union of their roles' grants.
- **Which app they see** is the combination of their roles (`docs/REQUIREMENTS.md` section 4.1): every role can have its own navigation, pages, home page and block layout, and what a user who holds several roles sees is the combination of those roles. In the MVP, navigation items and pages limited to roles are shown when the user holds any one of those roles (`docs/contracts/configuration.md` section 2.4). A home page per role, with an order the tenant sets for whose home page wins, and blocks shown per role inside a page are roadmap group F9. This record first gave each user one *profile* at a time (navigation and home page, decision 009), chosen by a priority order, with a switch in the app's menu; for navigation and pages the owner's requirement replaced that. Either way, what is shown never changes what is permitted.

### You may only delegate what you hold

Nobody can hand out, by any route, more than they have themselves. Checked on the server at publish:

- **Roles:** a person editing roles (`config.edit.roles`) cannot put into a role a capability, a record action, a wider row scope or the visibility of a field that they do not hold.
- **Pages and data sources:** a page or saved query cannot make visible what its viewers' roles do not allow; it is always evaluated with the viewer's permissions, so there is nothing to delegate.
- **Workflows:** a workflow runs **as the user who triggered it**, or as a **named service role** that was attached when the workflow was published by an admin who personally holds every right in that role. The service role is shown to tenant admins on the workflow.
- **Incoming webhooks** (an outside system calling in to start a workflow): the call must carry a valid signature for that endpoint, and it runs as the **declared role** attached to the endpoint under the same rule.
- **Staff** inside a tenant are bound by the role on their access grant in the same way.

### The single enforcement point

For every operation the engine computes `(allowed?, row condition, field mask)` for the principal, then:

- adds the row condition to the SQL, so lists, page counts, totals and KPIs are correct by construction and never computed over rows the user cannot see;
- strips hidden fields before data leaves the server, and refuses hidden fields as filter, sort, group-by or aggregate inputs (otherwise their values could be inferred);
- checks writes field by field.

### Closing the side doors around hidden fields

| # | Side door | Rule |
| --- | --- | --- |
| 1 | **Search.** One shared search index per record would let a user find a record by a word in a field they cannot see. | Fields with a classification tag, and fields hidden from any role, are **excluded from the shared search index**. The publish step refuses a configuration that marks such a field searchable. They can still be filtered exactly by those allowed to see them. The MVP closes this door another way (Status above). |
| 2 | **History.** Old values live on in the record's change history. | History (`record_version`) is **masked when read**, with the reader's *current* field rules. A field hidden today is hidden in every past version. |
| 3 | **Calculated fields.** A formula such as "margin = price − cost" reveals cost. | A computed field **inherits the strictest classification of its inputs**. It is visible only to those who may see every field it reads. |
| 4 | **Formulas that look at other records** ("total of this customer's open invoices"). The stored result would be the same for every reader. | Such formulas are **computed at read time under the reader's permissions**, unless explicitly declared *stored*. A stored cross-record value carries the inherited classification of everything it reads and is shown only to those who may see all of it. |
| 5 | **Metadata.** The name of a hidden field ("termination date") can itself be sensitive. | Descriptions of record types, fields and pages are **trimmed per role set when served**. The names of hidden fields are never delivered to that user's browser. |
| 6 | **Pre-computed totals** (rollups, decision 022). A stored total was computed over all rows. | A rollup is used **only when the user's row scope maps exactly onto the rollup's dimensions and the measured field is visible to them**. Otherwise the query runs live through the engine, or is refused if too large. |

### Row scopes on large record types

On a record type with more than about 50,000 rows in one tenant (the same threshold as the unindexed-query guard, decision 007), every list and KPI carries the row scope, so the scope itself must be served by an index. On such types row scopes are restricted to these shapes:

- owner is the user, or a member of the user's team;
- org unit is one of the user's units, with or without the units below;
- legal entity is one of the user's entities;
- a comparison on a field marked indexed (its values kept in the shared index table added before launch; a *slot* field only if S1 builds slots, decision 007) with a constant or an attribute of the user;
- one step through a relation, when the relation field is indexed.

The publish check warns when a type approaches the threshold with a scope outside these shapes; beyond it, queries under such a scope are time-boxed and may be refused, exactly like unindexed filters. The explain tool shows which shape applied and why. Pre-computed totals may have only a few dimensions (the cap is set in decision 022), which is what makes rule 6 above checkable.

### Every route to data goes through it

| Route | How it is covered |
| --- | --- |
| App screens (blocks) | Blocks can only obtain data through declared data needs, which the runtime sends to the record engine. Blocks receive data and metadata already trimmed (decision 010). |
| Public API | Same endpoints as the apps. An API key is bound to a role. |
| Outgoing webhooks | Payloads are built as the subscription's role, which is attached under the delegation rule. |
| Incoming webhooks | Signed; run as the endpoint's declared role. |
| Reports, KPIs, exports | Run as record-engine queries for the requesting user. Export is its own action and is audited. Rollups only under rule 6. |
| Search | Search lives in PostgreSQL and runs through the record engine, so the same row rules apply; classified and hidden fields are not in the index (rule 1; the MVP indexes them and tests every match again on the visible fields, Status above). |
| Record history | Read through the engine and masked with current field rules (rule 2). |
| AI | The assistant has no database access. Its tools are the same record-engine operations, run on the server with the permissions of the user it serves; confirmation is required before any write. |
| Workflows and automations | Run as the triggering user, or as a named service role attached at publish by an admin who holds those rights. |
| Staff scripts | Receive a short-lived credential bound to a declared role in one tenant; call the public API only. |
| Staff support access | A staff principal under an access grant, through the cell's tenant API (below). |
| Print and PDF | Rendered on the server from record-engine queries as the requesting user. |
| Local copy in the browser | Holds only what the server already returned to that user, encrypted with a key the server issues per session and that is held only in memory; fields with a classification tag are never written to the device; purged when the user's permissions change (decision 013). |
| Change feed | Carries identifiers and change kinds only, never field values; the client re-reads through the engine. |
| Emails and notifications | Content is rendered as the recipient where the recipient is a user, otherwise as the workflow's role. |

### When rights change

- Each user has a counter, `authz_epoch`, raised whenever anything about that user's rights changes: a role is assigned or removed, their org units change, they are suspended. A publish that changes roles, field rules or classifications raises it for every affected user (and raises the tenant's `config_epoch`, decision 009).
- The server applies new rights on the next request, because it evaluates rights on every request (a per-session cache of the evaluated rights lives at most 60 seconds).
- The app sees the new counter through the change feed and **discards the data it holds on the device**, then reads again under the new rights (decision 013).

### Staff access

- Staff identities live only in the control plane. Staff roles use the same grant model over control-plane resources.
- To see or change a tenant's data, a staff member opens an **access grant**: tenant, reason, a role inside that tenant (read-only support by default), and an expiry of **at most one hour**. Tenants on eligible plans can require their own approval first.
- The control plane signs an access-grant token; **the cell's tenant API** verifies it and serves the staff member as a staff principal with that role. Staff never reach tenant data through the admin API or a database login: the admin server holds no credential for tenant databases (decision 011). (Not what the MVP built; Status above.)
- Tenant admins are notified. Every action under a grant is written to both the platform audit log and the tenant's audit log, which the tenant can read. The screen shows a permanent banner for the whole visit.
- Not all staff can open grants; that right is itself a staff permission.
- The owner's own company (tenant number one, with a `staff` entitlement, in the client app) is an ordinary tenant: its people are members with tenant-defined roles and pass through the same engine.

### How it is tested

- **A permission matrix**: tables of role × record × field → expected outcome, run against every route in the table above (API, export, search, report, history, AI tool calls, PDF, webhooks, local copy). **All six side-door rules are rows in the matrix**: a hidden field's value must not be findable by search, readable in history, derivable from a computed or cross-record field, named in metadata, or reflected in a rollup served to a scoped user.
- **Delegation tests:** attempts to publish a role, workflow or webhook endpoint that grants more than its author holds must be refused.
- **Staff-principal tests:** an expired grant token, a token for another tenant, and a token with a tampered role must be refused by the cell's API.
- **Generated tests** that create random roles and records and check that list results always equal the row-by-row answer of a deliberately simple reference implementation.
- **Mutation testing** on the engine (decision 006). (Target, not built: the MVP has no mutation testing, decision 026 Status.)

## Consequences

- One place to reason about, test and audit. A new block type or module cannot bypass permissions.
- Row scopes are limited to what compiles to SQL, and on large record types to the indexed shapes listed above. Exotic rules need a core change (listed in decision 010).
- **Free-text search finds a record through a field only for readers who may see that field.** As built, the search index holds every text field, hidden ones included, and every match is tested again on the fields the reader may see, so a match found only through a hidden field is dropped (`docs/contracts/permissions.md` section 5.2; `docs/ARCHITECTURE.md` section 10). This record first kept classified and hidden fields out of the index, so that nobody could find them by free-text search.
- Formulas across records cost time at every read unless declared stored; a stored one is visible to fewer people. The builder explains the trade when the formula is written.
- Field-level rules cost a little on every response; the mask and the trimmed metadata are cached per role set and configuration release.
- A user with several roles sees the combination of their roles (`docs/REQUIREMENTS.md` section 4.1); this record first planned one profile at a time, with a switch.
- Per-record manual sharing ("share this one deal with Anna") is not in v1; the model leaves room for a `record_share` table.

## When to revisit

- Customers need per-record sharing or deny rules.
- Tenants need free-text search inside classified fields: add a second, permission-partitioned search index for those fields. (Superseded: the built index already holds every text field and tests each match again on the fields the reader may see, so readers allowed to see a field can find records through it; Status above.)
- The v2 portal introduces external users (a tenant's customers and suppliers). They are **tenant-scoped identities**, existing only inside that tenant and never as global people in the platform's directory, and they fit the model as principals with their own roles. Row scopes of the form "records linked to my company" should be reviewed for performance then.
