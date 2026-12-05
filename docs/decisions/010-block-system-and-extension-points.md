# 010. The block system and the named extension points

- **Status:** accepted, 5 December 2026
- **Reversibility:** hard for the block contract (every block type and every saved page depends on it); easy for individual block types.
- **Covers:** Part 4 point 3 of the brief; the block contract; loading block code on demand; how blocks on a page talk to each other.

## In plain language

A *block* is a pre-built, configurable piece of screen: a list, a form, a KPI tile, a chart, an AI chat. Pages are assembled from blocks. The promise "any client request can be met without reworking the core" is only credible if "anything" is turned into a short list of **named places where new things plug in**, each with clear rules. This record defines that list, the contract every block must follow, and what would still need core work.

## The six extension points

| # | Extension point | Who adds one | How it is added | Limits |
| --- | --- | --- | --- | --- |
| 1 | **Block type** | Developer (Claude Code) | A new folder in a blocks package that fulfils the block contract; registered automatically | Runs in the browser. Gets data only through declared data needs and actions. Cannot call the network directly or touch another block's internals. |
| 2 | **Data source** | Staff in the admin app; tenants for saved queries | Configuration: a saved query over records (visual query builder), an HTTP connector to an outside system, or a staff script that returns rows | Record queries pass through the permission engine. HTTP connectors run on the server through an allow-list of destinations. No raw SQL in v1. Row and time limits per call. |
| 3 | **Formula function** | Developer | A pure function registered with a name, typed arguments and documentation | Must be deterministic and free of side effects. No network, no clock unless declared "volatile". |
| 4 | **Workflow step type** | Developer; staff through a script step | A step definition with a settings schema and an idempotent `run` | Must be safe to retry. Time limit per step. Fan-out and loops are bounded. |
| 5 | **Staff script** | Owner's staff only | TypeScript written in the admin app, published as a version | Runs in a separate sandbox (decision 018). Reaches the platform only through the public API with a scoped token. CPU, memory, time and network limits. |
| 6 | **Integration** | Developer for packaged connectors; staff for one-offs via HTTP connector or script | Inbound webhooks, outbound webhooks, scheduled syncs | Secrets are stored encrypted and injected, never shown. Per-tenant rate limits. |

Two further things are configuration rather than code and need no extension point: **record types and fields**, and **templates and packages**.

### What still requires core work

Stated plainly, these cannot be delivered by adding a block, a template or a script:

- a new *kind* of storage or integrity guarantee (for example a new financial ledger with its own posting rules) — that is a new system record type and its service code;
- a new *way of presenting* the whole app (for example the v2 customer portal shell, or offline mode);
- a new enforcement rule in the permission engine (for example a new type of sharing);
- a new field data type with its own storage and indexing behaviour;
- country-specific legal logic (tax rules, e-invoicing formats), which is delivered as module code plus bought services;
- anything that must run inside the database transaction of a save, beyond formulas and validation rules.

## The block contract

Every block type is a module exporting a manifest and lazily loaded components:

- **Identity:** `type`, `version`, category, icon, description for the builder.
- **Audience and entitlement:** `client` or `staff`; the feature key a plan must include.
- **Settings schema:** a typed schema. The builder generates the settings form from it, so most blocks need no custom builder code.
- **Settings migrations:** from each older version to the current one (decision 009).
- **Data needs:** a function from settings and page state to a declarative list of queries, aggregates or data-source calls. Because the block *declares* what it needs instead of fetching it, the runtime can combine all blocks' needs on a page into one request, prefetch them before navigation, cache them, check permissions centrally, and render the block for print without a browser session of its own.
- **Inputs and outputs:** the page variables it reads, the variables it sets, the events it emits, the actions it offers.
- **Required permissions:** capabilities without which the block is not shown.
- **Translatable settings:** which settings are human text, so they are collected into translation catalogues.
- **Renderers:** the screen component (loaded on demand); an optional print/PDF variant, or a declaration that the block prints automatically or not at all.
- **Responsive behaviour:** minimum width, how it reflows on a phone.
- **Accessibility:** a checklist the block's tests must pass (keyboard operation, labels, contrast).

A generator command creates the skeleton, tests and documentation page for a new block, so adding a block type is a repeatable recipe.

## Loading block code on demand

The runtime ships with a small index of block types (names and versions only). The code for a block type is a separate file that the browser downloads the first time a page needs it, then keeps. The app's initial download therefore does not grow as block types multiply. The service worker (the background script that makes the app installable) keeps downloaded block files for later sessions.

## How blocks on the same page talk to each other

- Each page has a small **state store** of named, typed variables (for example `selectedCustomerId`, `dateRange`). URL parameters are variables too, so a page state can be linked to and survives reload.
- A block **sets** variables or **emits events**; other blocks **bind** their settings to variables through formulas (for example a list's filter bound to `selectedCustomerId`).
- A block can expose **actions** (refresh, open, export) that buttons and workflows can call by name.
- Blocks never reference each other directly. Removing one block cannot break another; at worst a binding resolves to empty, and the builder flags it.

## Consequences

- "Can the platform do X?" becomes "which of the six extension points does X use?", which keeps scoping honest.
- A new block type cannot weaken permissions or isolation, because it cannot fetch data except through the runtime.
- The contract is more ceremony than writing a free-form component. That is intentional: it is what makes blocks printable, translatable, prefetchable and safe.

## When to revisit

- Several block types need the same capability that the contract lacks: extend the contract once, with a version bump, rather than letting blocks work around it.
- Tenants ask to write their own blocks: this would need a browser-side sandbox and is out of scope for v1 and v2.
