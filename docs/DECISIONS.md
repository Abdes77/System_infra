# Decisions

Decisions made without the owner, one line each, newest last. The owner's own decisions are in `docs/SPEC.md` sections 4 to 7.

- Delivery: one pull request at the end of the run, not merged by the run (SPEC 7.9).
- Model policy: `fable` is used only where SPEC section 6 permits it; `autobuild/ab.mjs validate` enforces this through `plan.fable_policy` (SPEC 9).
- The planner and the plan critics read only `docs/SPEC.md` from the owner's documents; the two `ERP-*.md` files in the repository root are not read by anyone in the run.
- PostgreSQL is started with `pg_ctlcluster 16 main start` in every session that needs it, because the container starts with it stopped (SPEC 9).

## Architecture and plan (planning agent, 5 December 2026)

- PLAN: The sign-in library's tables live in their own schema `auth`, where the client database role holds direct table privileges pinned by a frozen test; every other platform table is reached only through the `platform_api` functions. Why: the library reads its tables directly, and wrapping each in functions would not be a short list. The remaining risk goes to the threat model (S088).
- PLAN: Staff sign-in is a second sign-in instance on its own tables (schema `staff`), secret and cookie. Why: a client session can then never be an admin session.
- PLAN: Support sign-in is a one-time hand-off row redeemed on the tenant hostname, not the library's impersonation. Why: staff and tenant users are different tables, and the one-hour limit and audit of both identities stay in our code.
- PLAN: The same hand-off mechanism carries a session from `app.<domain>` to a tenant hostname (after signup and from the tenant picker). Why: sessions are per hostname.
- PLAN: The record store requires an `AccessPolicy` on every call and enforces it; `@erp/permissions` only computes the policy. `systemPolicy()` has an allow-list of importers. Why: one enforcement point without a package cycle.
- PLAN: `commitChange` in `@erp/db` is the only writable tenant transaction; reads run in read-only transactions. Why: the one write path is then enforced by the database, not by convention.
- PLAN: The four design steps write contract documents, stubs and frozen tests; frozen tests are skipped by `pnpm test` while listed in `tools/contract-pending.json` and always run by `pnpm test:contract`. Why: verify stays green between a design step and its build steps.
- PLAN: From S037 on, every frozen contract folder is protected for every step.
- PLAN: The outbox processor visits tenants one at a time from the platform's tenant list. Why: no role bypasses row-level security; a "dirty tenant" hint is a later optimization.
- PLAN: Typed-table storage is proven with one neutral table, `tenant.rt_sample`; typed tables are created by migrations only, tenant-created record types always use JSON storage.
- PLAN: One working draft per tenant; rollback and template upgrade each write a new immutable version; preview is a request header honoured only for users with the customize grant.
- PLAN: The builder edits exactly one configuration document at a time: a tenant's draft, or in the admin app a template draft.
- PLAN: Feature keys are defined in `@erp/config` and re-exported by the API contract. Why: blocks must name a feature key but may not import the API contract.
- PLAN: The data hooks are a React context defined in `@erp/blocks` and implemented by `@erp/runtime`. Why: blocks never import the runtime or the API client.
- PLAN: `locked` is computed on every read from `past_due_since` and the grace period. Why: no scheduled job can forget to lock or unlock.
- PLAN: Fake inbox = JSON files under `FAKE_INBOX_DIR`; payment mock = a local stand-in server in `tools/stripe-mock` with recorded webhook events.
- PLAN: Extras add feature keys that are off by default; which extras the paid plan includes is an owner decision listed in `docs/HUMAN_TODO.md`. The AI model id comes from `AI_MODEL`, with no default in code.
- PLAN: `tools/`, `e2e/`, `templates/` and `contracts/` are plain folders beside the fixed packages (scripts, browser tests, template data, API exports).
- PLAN: K3 is measured at the record store on database `erp_perf`; the shared index table is added only by S026 and only if the JSON table misses the target.
- PLAN: Test language code `ar-XB` (generated, right-to-left).
- PLAN: Model policy: design steps S006, S014, S020 at high and S028 at xhigh; threat model S088 at high; strongest-tier reviews on S008, S010, S022, S023, S069, S070; everything else on lower tiers.
- PLAN: The core acceptance S092 depends only on S086 and S087, and the final acceptance S100 only on S092. Why: a failed fix step or a failed extra must not suppress the report.
- PLAN: Every extra depends only on S092 and the extras milestone has no integrate step. Why: the extras are independent and the allowance may end between them.
- PLAN: M0 has no integrate step. Why: its five steps are tooling, each proven by its own self-test, and S002 is reviewed.
- PLAN: `plan.json` sets no `commit_trailer`; the build session adds its own attribution lines.
