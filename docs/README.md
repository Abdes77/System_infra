# Map of the documents

Each subject has one home. If two documents disagree, the one higher in this order wins, and the other one is wrong and should be fixed:

1. `docs/REQUIREMENTS.md` and the `OWNER:` lines at the end of `docs/DECISIONS.md`: what the owner wants and has decided.
2. `docs/OPEN_QUESTIONS.md`: what the owner has not decided yet, with the default that applies until then.
3. What is built: the code itself, then the documents that describe it: `docs/ARCHITECTURE.md` and `docs/contracts/` (how it works), `docs/BUILD_REPORT.md` (what was measured), `docs/RUNBOOK.md` (how it is operated), and the rows of the plan marked "Built". `docs/SPEC.md` is the input the MVP was built from: where the build departs from it, `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` say so, and where the owner's requirements changed since, `docs/REQUIREMENTS.md` wins.
4. What comes next: `docs/plan/`. The plan keeps the stack the MVP was built on and changes only what that stack cannot do (`docs/plan/STACK.md`).

The launch checklist, `docs/HUMAN_TODO.md`, is work to do that follows from levels 1 to 3; if it disagrees with them, it is the one to fix.

## For the owner

| Document | What it is for |
| --- | --- |
| `REQUIREMENTS.md` | What the platform must do. |
| `OPEN_QUESTIONS.md` | Decisions still open, each with a default (today two owner questions and the checks with vendors). |
| `ACCOUNTS.md` | Accounts and keys already connected, where they are kept, and what is still missing. |
| `HUMAN_TODO.md` | The launch checklist: one ordered list, with how to confirm each step. |
| `BUILD_REPORT.md` | What the MVP build delivered and measured. |
| `RUNBOOK.md` | Day-to-day operations after launch: deploy, roll back, restore. |
| `plan/ROADMAP.md` | What is left to build after the MVP, in groups, with sizes. |
| `plan/BUILD_ORDER.md` | The order of that work, in parts that each leave a usable app, as the owner adopted it; what each part interrupts for people using the app; what the audit of 7 December 2026 found. |
| `plan/COSTS.md` | Monthly running cost at 100, 1,000 and 5,000 tenants. |
| `plan/RISKS.md` | The largest risks and their mitigations. |
| `samples/` | Sample files to look at or validate, such as the six e-invoices of `samples/einvoice/` (`pnpm einvoice:samples`). |

## For Claude Code (building and changing the platform)

| Document | What it is for |
| --- | --- |
| `../CLAUDE.md` | The short rules every build step follows. |
| `HOWTO.md` | How to add a block, record type, feature key, migration, online step or check. |
| `SPEC.md` | The MVP's requirements R1 to R63 and the fixed choices it was built with. |
| `ARCHITECTURE.md` | How the built platform works. |
| `FORMULAS.md` | The formula language as built: syntax, types, functions, money, limits and error codes. |
| `contracts/` | The exact rules of tenancy, records, permissions and configuration, pinned by frozen tests. |
| `API.md` | The public API: operations, authentication, limits, errors and the versioning rule. |
| `BLOCKS.md` | The block types and their settings. |
| `WORKFLOWS.md` | The workflow format: every member, what formulas may name, templates, limits and issue codes. |
| `DECISIONS.md` | Choices made while building, one line each; the owner's launch decisions at the end. |
| `../autobuild/CHAIN.md` | How the unattended build from the MVP to the final version runs: one run per part of `plan/BUILD_ORDER.md`, what is measured, how a part is merged, and where the chain is. |
| `THREAT_MODEL.md`, `security/` | Security findings and the inventory they were checked against. |
| `KPI_LOG.md`, `acceptance/` | Measured readings of the build. |
| `research/` | Background research kept for its sources. |
| `plan/ARCHITECTURE.md` | The target design of the finished platform, one level above the roadmap. |
| `plan/DATA_MODEL.md` | The target data and configuration model. |
| `plan/STACK.md` | One row per layer: the choice, what was rejected, limits, exit path. |
| `plan/decisions/` | One record per major design decision for the finished platform. |
