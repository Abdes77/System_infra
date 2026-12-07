# Map of the documents

Each subject has one home. If two documents disagree, the one higher in this order wins, and the other one is wrong and should be fixed:

1. `docs/REQUIREMENTS.md`: what the owner wants. The `OWNER:` lines of `docs/DECISIONS.md` hold the owner's decisions on the launch checklist.
2. `docs/OPEN_QUESTIONS.md`: what the owner has not decided yet, with the default that applies until then.
3. What is built: `docs/SPEC.md` (the input the MVP was built from), `docs/ARCHITECTURE.md` and `docs/contracts/` (how it works). These describe the code as it is.
4. What comes next: `docs/plan/`. The plan keeps the stack the MVP was built on and changes only what that stack cannot do (`docs/plan/STACK.md`).

## For the owner

| Document | What it is for |
| --- | --- |
| `REQUIREMENTS.md` | What the platform must do. |
| `OPEN_QUESTIONS.md` | Decisions still open, each with a default. |
| `HUMAN_TODO.md` | The launch checklist: one ordered list, with how to confirm each step. |
| `BUILD_REPORT.md` | What the MVP build delivered and measured. |
| `RUNBOOK.md` | Day-to-day operations after launch: deploy, roll back, restore. |
| `plan/ROADMAP.md` | What is left to build after the MVP, in groups, with sizes and an order. |
| `plan/COSTS.md` | Monthly running cost at 100, 1,000 and 5,000 tenants. |
| `plan/RISKS.md` | The largest risks and their mitigations. |

## For Claude Code (building and changing the platform)

| Document | What it is for |
| --- | --- |
| `../CLAUDE.md` | The short rules every build step follows. |
| `HOWTO.md` | How to add a block, record type, feature key, migration, online step or check. |
| `SPEC.md` | The MVP's requirements R1 to R63 and the fixed choices it was built with. |
| `ARCHITECTURE.md` | How the built platform works. |
| `contracts/` | The exact rules of tenancy, records, permissions and configuration, pinned by frozen tests. |
| `BLOCKS.md` | The block types and their settings. |
| `DECISIONS.md` | Choices made while building, one line each; the owner's launch decisions at the end. |
| `THREAT_MODEL.md`, `security/` | Security findings and the inventory they were checked against. |
| `KPI_LOG.md`, `acceptance/` | Measured readings of the build. |
| `research/` | Background research kept for its sources. |
| `plan/ARCHITECTURE.md` | The target design of the finished platform, one level above the roadmap. |
| `plan/DATA_MODEL.md` | The target data and configuration model. |
| `plan/STACK.md` | One row per layer: the choice, what was rejected, limits, exit path. |
| `plan/decisions/` | One record per major design decision for the finished platform. |
