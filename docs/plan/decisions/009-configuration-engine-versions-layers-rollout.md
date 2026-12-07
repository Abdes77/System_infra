# 009. The configuration engine: versions, layers and rollout

**Status (7 December 2026): Superseded in part.** Built (`docs/contracts/configuration.md`; `docs/ARCHITECTURE.md` section 8): objects with permanent ids; a tenant pins template versions (one today) plus its own document; an override replaces a template object's body whole; one draft per tenant, preview, immutable versions, rollback to any earlier version, and staff upgrades of many tenants after a change list (R15 to R17, R38, R39). Changed: the builder is in the MVP (R14, R57), while templates are still files (`templates/crm/`, published by `pnpm seed:templates`). There is no platform base layer and there are no packages. Merging is by whole object; property-by-property merging, the three-way upgrade review and separate builder permissions are roadmap group F9. Every version is kept, not the last 20, and nothing is content-addressed. Publishes are not classified and no data job runs first (S1). The client learns of a new version from `configVersion` and `permissionsVersion` in `me.get`, not from a change feed (S3). Update policies, waves and change sets are S8. Per-role apps follow `docs/REQUIREMENTS.md` section 4.1: every role can have its own navigation, pages, home page and block layout, roles have no fixed limit, and a user with several roles sees the combination of their roles, which replaces the one-profile-at-a-time selection below. In the MVP, navigation items and pages can be limited to roles; a home page per role, with an order the tenant sets for whose home page wins, and blocks shown per role are F9. The MVP's limits (20 roles per page or navigation item, 2,000 objects per configuration document) are gaps the roadmap closes. The owner's company is tenant number one.

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** very hard. Every template, page and tenant customization will be stored in this form.
- **Covers:** `docs/REQUIREMENTS.md` sections 4, 4.1 and 5; how configuration is represented as versioned data; inheritance layers; draft, preview, publish, rollback, bulk rollout.

## In plain language

Everything that makes one client's app different from another's (menus, pages, record types, roles, workflows, print layouts, translations) is stored as **data**, not code. The data is kept in **three layers** stacked on top of each other: the platform's defaults, then the template the client was given, then the client's own changes. Each layer only records what it changes. Published versions are frozen and numbered, so the platform can always show what changed, preview it, and go back.

Three needs pulled against each other and are reconciled like this:

- *Editing a template leaves existing tenants untouched* because each tenant is **pinned** to a specific frozen version of the template.
- *A feature can be pushed to many tenants at once* by a **rollout** that moves a chosen list of tenants to a newer version, the owner's own company first.
- *A tenant's own customizations survive upgrades* because they live in the tenant's own layer as small overrides attached to stable identifiers, not as an edited copy of the template.

Two things were simplified after the independent review. Per-role app profiles and per-user preferences are no longer layers of their own (fewer layers means fewer ways for an upgrade to surprise anyone). And the first sellable version was to have no visual builder, with configuration written as files by Claude Code and published by a command-line tool through exactly the same checks; in the end the MVP shipped with the builder (Status above).

## Options considered

1. **Copy the template into the tenant at deployment and let it drift.** Simple, but there is then no reliable way to deliver later improvements: every tenant is a fork.
2. **Tenants always follow the live template.** Upgrades are free, but editing a template changes every tenant immediately, and tenants cannot customize.
3. **Pinned versions plus layered overrides.** Chosen. This is how mature platforms (packages in Salesforce, modules in Odoo) reconcile the same three needs.

Within option 3, the first draft of this record had five merge layers (platform, package, tenant, profile, user) and two bulk mechanisms (rollouts in waves and portable change sets) from the start. The reviewer judged that over-built for one person, and it was: every extra layer multiplies the cases the merge and the upgrade comparison must get right. The decision below keeps three layers and one simple bulk mechanism, and defers the rest until there are enough tenants to need them.

**What would change the choice:** tenants needing to differ per department in ways a profile selection cannot express would bring back a fourth layer; hundreds of tenants with overrides on the same template would bring forward waves and change sets.

## Decision

### Building blocks

- **Config object.** One unit of configuration: a navigation tree, a page, a record type, a role, a workflow, a print template, a translation catalogue, a numbering scheme, a theme. Each is a JSON document checked against a published schema. Every object and every node inside it (a block on a page, a field on a record type, a menu item) has a **permanent identifier**.
- **Keyed maps, not lists.** Anything a tenant may customize is stored as entries keyed by identifier with an *order key*, never as a positional list. "Insert a block between A and B" or "hide field X" is then a change to one entry and does not collide with unrelated changes.
- **Package.** A versioned set of config objects for one area (Core, CRM, Invoicing). Published package versions are immutable.
- **Template.** A named combination of package versions plus starter settings, used to create a tenant. This is what staff "deploy".
- **Tenant layer.** The tenant's own additions (new pages, new record types) and **overrides** (sparse documents with the same shape as the object they modify, containing only the changed properties; a null marks something hidden).
- **Effective configuration** = platform base → package versions → tenant layer, merged property by property. These are the only three merge layers. The merge is a pure function with no side effects, which makes it exhaustively testable.

Two things that look like layers but are not:

- **A profile is a selection, not a layer.** A tenant can define several *app profiles* (for example Sales, Warehouse, Management). A profile is an ordinary config object in the tenant layer (or shipped in a package) that names which navigation and which home page its holders get. Assigning profiles to roles, groups or users is data. This is how two people in one company see entirely different apps, without a fourth merge step. How a user with several roles gets one profile is settled in decision 012. Superseded in part: under `docs/REQUIREMENTS.md` section 4.1 a user with several roles sees the combination of their roles, not one profile (Status above).
- **Per-user preferences are not configuration.** Column widths, saved personal views and dashboard arrangement live in a plain table, `user_preference`, keyed by user and by the identifier of the thing they adjust. They are applied by the app on top of the published release, are never merged, never versioned, and cannot block or be broken by an upgrade (a preference whose target has gone is ignored).

### Who writes configuration, and when

- **Files and a tool.** Templates are written as files in the repository by Claude Code, checked against the schemas, and published by a command (in the MVP, `pnpm seed:templates` through the template store). The CRM template is authored this way (`templates/crm/`).
- **The visual builder** (decision 011) edits the same objects through the same checks, for staff and for tenant admins on eligible plans. Planned for a later phase, it is in the MVP.

The storage form and the checks are the same for both, so nothing authored as files has to be redone in the builder.

### Draft, preview, publish, rollback

- Editing always happens in a **draft** of a layer. Nobody else sees it.
- **Preview** runs the real app against the draft for the person editing, with a visible banner. It uses that person's own live permissions and is read-only by default (decision 011).
- **Publish** validates the result (schemas, broken references, permission checks, block settings, and that no classified or hidden field is marked searchable, decision 012; that last check is not built, because the MVP's search replaced the rule it served: every match is tested again on the fields the reader may see, decision 012 Status) and compiles it into an immutable **release** for the tenant.
- **Every publish is classified** by comparing the new release with the one that is live:
  - **Instant.** Only screens, labels, menus, roles and similar change. Going live is a switch of the tenant's "live release" pointer in one step.
  - **Needs a data job.** The change requires work on existing data before it is safe to show: a field newly marked indexed needs its index entries filled (in the shared index table added before launch; a slot column only if S1 builds slots, decision 007), a new "must be unique" rule needs existing values checked, a changed stored formula needs recomputing. The release goes live **only after its data job has finished successfully**; if the job fails (for example duplicates exist), the release stays unpublished and the screen says why.
  
  The publish screen (and the command-line tool) states which kind a publish is, and for a data job roughly how many records it will touch, before anyone confirms.
- **How apps notice.** Each publish raises `config_epoch`, a counter kept on the tenant's row in `tenant_runtime`. Apps see the new value through the change feed and reload configuration at the next navigation. If the publish changed anything permission-relevant (roles, field rules, classification tags), the app also discards the business data it holds on the device, not only the configuration, because what the user may see has changed (decision 013). A change to one user's rights raises that user's `authz_epoch` with the same effect for that user.
- **Rollback** makes an earlier release live again. It is always safe for data because publishing never deletes data: removing a field hides it, and where a field is physically stored is tracked separately (decision 007). Rollback is classified like any publish, so it is not always instant. **A rollback that would loosen security** (give back a permission that was removed, un-hide a field, remove a classification tag) is not applied on a single click: the screen lists exactly those effects and asks for explicit confirmation, and the confirmation is written to the audit log.

### How releases are stored

- Compiled releases and package contents are **content-addressed**: each piece is stored under a fingerprint of its content, once, and every tenant with identical content points at the same stored piece. Five thousand tier-1 tenants on the same template version therefore share one compiled copy instead of holding five thousand.
- **The last 20 releases per tenant are kept** and can be rolled back to; older releases are removed, and pieces no longer referenced by any tenant are cleaned up. (The MVP keeps every published version and can roll back to any of them, R15.) The record of *who published what and when* is kept in the audit log regardless.

### Upgrades and local changes

- **Tenants with no overrides (all of tier 1) upgrade cleanly.** Applying a new package version means: pin the new version, compile, classify, publish. There is nothing to compare. This **clean-upgrade path is built in the MVP**, so the first paying tenants can receive improvements and fixes from day one.
- **Tenants with overrides** exist from the MVP, whose upgrade keeps every object the tenant overrode and names it in the change list (R17). The **three-way upgrade preview** is roadmap group F9. When such a tenant moves from package version N to N+1, the platform compares old base, new base and the tenant's overrides, and shows a report:
  - changes that apply cleanly;
  - overrides that still apply but where the base changed underneath (the tenant's value wins; staff can choose to adopt the new base value);
  - overrides whose target no longer exists (staff choose: drop, or keep as a tenant-owned item).

  Nothing is applied until the report is accepted.

### Bulk rollout

- Each tenant has an **update policy**: *automatic* (follows the template's release channel; default for tier 1) or *manual* (pinned until someone upgrades it; default for tiers 2 and 3).
- **Until S8, a rollout is deliberately simple:** it applies a new package version to a chosen list of tenants (by template, plan, region or an explicit list). The owner's own company (tenant number one) always goes first, and the rest follow only after it has run on the new version. Each tenant keeps its previous release, so any one of them can be rolled back.
- **Deferred to S8, when the number of tenants justifies them:**
  - *Rollouts in waves*: a small first wave, automatic health checks, then the rest, with a stop button.
  - *Change sets*: a portable list of configuration operations ("add this block to this page", "add this field") that can be applied to many templates or many tenant layers at once, with the same preview. Until then a feature reaches several templates by publishing a new version of the package they share.
- **Plan limits**: packages, pages, blocks and features can require an entitlement. The compiler leaves out anything the tenant's plan does not include.

### When a block type changes

Every block type declares a version number for its settings and supplies **migrations** (small upgrade functions) from each earlier version.

- Saved settings are upgraded **when they are loaded**: at compile time for a new release, and again by the runtime if it meets settings one version behind.
- The runtime accepts **the current and the previous settings version** of every block type (versions N and N−1). This matters during a deployment: for a few minutes some users run the new app code against a release compiled by the old code, or the reverse, and neither combination may break a page.
- Because of that rule, a block type's settings version may advance by only one step per platform release, and releases still live on an older version are recompiled in the background after each deployment.
- A test keeps a sample of settings from every past version and fails the build if any can no longer be upgraded. Retired block types show a placeholder to builders and a warning in previews; they never crash a page.

## Consequences

- Staff can answer "what exactly changed for this tenant, when, and who did it" from data.
- Publishing is honest about time: most publishes are instant, some wait for a data job, and the screen says which before the button is pressed. "Instant publish and rollback, always" is not promised.
- AI assistance for builders is safe by construction: the AI proposes changes to a draft, which are validated and previewed like any other.
- The merge, comparison and compile functions are core code that must be tested exhaustively, including with generated cases. Three layers instead of five keeps that test space manageable.
- Configuration authors must respect identifiers; the file tool and the builder handle this, and free hand-editing of identifiers is not supported.
- Profiles cannot override individual properties of a page for one role. A role that needs a different page gets a different page (pages are cheap to copy in the builder), or a block's visibility rule is used. (Now: the answer is blocks shown or hidden per role inside one page, roadmap group F9, so a role's own block layout needs no copy of the page (`docs/REQUIREMENTS.md` section 4.1). Until F9, a copy of the page limited to that role is the interim way, because a block's display condition cannot yet use the user's roles.)
- In this plan only 20 releases back could be restored per tenant, and older states only read from the audit trail. The MVP keeps every version.

## When to revisit

- Preview reports become too noisy for staff to act on: add finer-grained override rules per object kind.
- Tenants ask for a separate test copy of their app before publishing: add sandbox tenants (a cloned tenant with sample data); the release model already supports it.
- Many tenants need the same small difference per role that a profile selection cannot express: reconsider a profile merge layer.
- More than a few hundred tenants on manual update policy, or several templates sharing features that do not belong in a shared package: bring waves and change sets forward from S8.
