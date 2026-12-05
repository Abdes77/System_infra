# 009. The configuration engine: versions, layers and rollout

- **Status:** accepted, 5 December 2026
- **Reversibility:** very hard. Every template, page and tenant customization will be stored in this form.
- **Covers:** Part 4 point 6 of the brief; how configuration is represented as versioned data; inheritance layers; draft, preview, publish, rollback, bulk rollout.

## In plain language

Everything that makes one client's app different from another's (menus, pages, record types, roles, workflows, print layouts, translations) is stored as **data**, not code. The data is kept in **layers** stacked on top of each other: the platform's defaults, then the template the client was given, then the client's own changes, then per-role and per-user adjustments. Each layer only records what it changes. Published versions are frozen and numbered, so the platform can always show what changed, preview it, and go back.

Three needs pulled against each other and are reconciled like this:

- *Editing a template leaves existing tenants untouched* because each tenant is **pinned** to a specific frozen version of the template.
- *A feature can be pushed to many tenants at once* by a **rollout** that moves many tenants to a newer version, or applies one **change set** to many templates or tenants, in waves, with a preview first.
- *A tenant's own customizations survive upgrades* because they live in the tenant's own layer as small overrides attached to stable identifiers, not as an edited copy of the template.

## Options considered

1. **Copy the template into the tenant at deployment and let it drift.** Simple, but there is then no reliable way to deliver later improvements: every tenant is a fork.
2. **Tenants always follow the live template.** Upgrades are free, but editing a template changes every tenant immediately, and tenants cannot customize.
3. **Pinned versions plus layered overrides plus change sets.** Chosen. This is how mature platforms (packages in Salesforce, modules in Odoo) reconcile the same three needs.

## Decision

### Building blocks

- **Config object.** One unit of configuration: a navigation tree, a page, a record type, a role, a workflow, a print template, a translation catalogue, a numbering scheme, a theme. Each is a JSON document checked against a published schema. Every object and every node inside it (a block on a page, a field on a record type, a menu item) has a **permanent identifier**.
- **Keyed maps, not lists.** Anything a tenant may customize is stored as entries keyed by identifier with an *order key*, never as a positional list. "Insert a block between A and B" or "hide field X" is then a change to one entry and does not collide with unrelated changes.
- **Package.** A versioned set of config objects for one area (Core, CRM, Invoicing). Published package versions are immutable.
- **Template.** A named combination of package versions plus starter settings, used to create a tenant. This is what staff "deploy".
- **Tenant layer.** The tenant's own additions (new pages, new record types) and **overrides** (sparse documents with the same shape as the object they modify, containing only the changed properties; a null marks something hidden).
- **Profile layer.** A tenant can define several *app profiles* (for example Sales, Warehouse, Management), each with its own navigation and page set, assigned by role. This is how two people in one company see entirely different apps.
- **User layer.** Personal preferences only: saved views, column choices, dashboard arrangement.
- **Effective configuration** = platform base → package versions → tenant layer → profile layer → user layer, merged property by property. The merge is a pure function with no side effects, which makes it exhaustively testable.

### Draft, preview, publish, rollback

- Editing always happens in a **draft** of a layer. Nobody else sees it.
- **Preview** runs the real app against the draft for the person editing, with a visible banner.
- **Publish** validates the result (schemas, broken references, permission checks, block settings), compiles it into an immutable **release** for the tenant, and switches the tenant's "live release" pointer in one step. Clients notice through the change feed and reload configuration at the next navigation.
- **Rollback** switches the pointer back to an earlier release. It is always safe for data because publishing never deletes data: removing a field hides it, and where a field is physically stored is tracked separately (decision 007).

### Upgrades and local changes

When a tenant moves from package version N to N+1, the platform performs a three-way comparison (old base, new base, the tenant's overrides) and shows a **preview report**:

- changes that apply cleanly;
- overrides that still apply but where the base changed underneath (the tenant's value wins; staff can choose to adopt the new base value);
- overrides whose target no longer exists (staff choose: drop, or keep as a tenant-owned item).

Nothing is applied until the report is accepted. Tier-1 tenants have no overrides, so their upgrades are always clean and can be automatic.

### Bulk rollout

- Each tenant has an **update policy**: *automatic* (follows the template's release channel; default for tier 1) or *manual* (pinned until someone upgrades it; default for tiers 2 and 3).
- A **rollout** targets a set of tenants (by template, plan, region or an explicit list), computes the preview report for each in the background, shows the totals (clean, with warnings, blocked), then applies in waves (a small first wave, then the rest) with a stop button and per-tenant rollback.
- A **change set** is a portable list of configuration operations ("add this block to this page", "add this field"). It can be applied to many templates or many tenant layers at once, with the same preview. This is how one feature reaches many different templates.
- **Plan limits**: packages, pages, blocks and features can require an entitlement. The compiler leaves out anything the tenant's plan does not include.

### When a block type changes

Every block type declares a version for its settings and supplies **migrations** from each earlier version. Saved settings are upgraded when a release is compiled. A test keeps a sample of settings from every past version and fails the build if any can no longer be upgraded. Retired block types show a placeholder to builders and a warning in previews; they never crash a page.

## Consequences

- Staff can answer "what exactly changed for this tenant, when, and who did it" from data.
- AI assistance for builders is safe by construction: the AI proposes a change set, which is validated and previewed like any other.
- The merge, comparison and compile functions are core code that must be tested exhaustively, including with generated cases.
- Configuration authors must respect identifiers; the builder handles this, hand-editing is not supported.

## When to revisit

- Preview reports become too noisy for staff to act on: add finer-grained override rules per object kind.
- Tenants ask for a separate test copy of their app before publishing: add sandbox tenants (a cloned tenant with sample data); the release model already supports it.
