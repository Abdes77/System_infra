# TAB1S12b · Repair of KTB 4: a fresh list of open tests that callers share

## Outcome

Asking for a version takes at most 10 ms at p95 also when the caller wants the list of open tests read now. TAB1S12 measured 24.42 ms with `fresh` (2.77 ms with the kept list). The meaning of `fresh` does not change.

## Read

- autobuild/steps/TAB1-common.md; autobuild/reports/TAB1S12.md ("Why KTB 4 misses", "For later steps")
- packages/server/src/experiments/{open,units,row}.ts; packages/server/test/experiments/open.test.ts
- `KTB4` in tools/kpi/experiments.mjs and tools/kpi/experiments-child.ts (how it is timed; not to change)

## Owns

- packages/server/src/experiments/open.ts, packages/server/test/experiments/open.test.ts; the rows the KPI commands write; lines in docs/DECISIONS.md

## Do not change

- the harness (tools/kpi/experiments*), what it times, its sizes, its limit; `experiments_open` and every migration (track TAB3 replaces that function in its 4323); the exported names and types of open.ts; the frozen stories

## What must hold, whatever you choose

- `fresh` answers a list whose read **began after the caller asked** (its `readAt` is not earlier than the moment of the call), or throws. A caller never joins a read that had already begun.
- A failed fresh read throws for every caller that waited for it, and the next caller begins a new one. A read that hangs does not hold up callers for ever who come after it: say what the limit is, and test it.
- Without `fresh` all stays as it is: one read per process and 10 seconds, the old list with its old `readAt` after a failure. Lists stay frozen; nothing of one tenant is ever answered to another (the same rule per tenant's slot).

- Agreed with track TAB3, whose branch has moved this cache into a file of its own and carries your rule over: keep the rule in **one place** of open.ts (where a fresh read begins), and write the cases in open.test.ts against the exported functions, not against inner parts, so that they pass there unchanged. The rule must also work when a single caller gives up waiting after a time limit while the read goes on for the others, and reads stay numbered in the order they began, so an older answer never replaces a newer one. TAB3's `experiments_open` adds one short text column.

## The first idea to try

Fresh callers that ask while a read is running wait together for **one** next read, which begins when the running one ends; so at most one read runs and one waits per slot. If that alone does not reach the target, find by measuring where the rest goes (parsing all tests although most rows did not change, freezing, the pool of 4 connections) and repair that, for example by reusing the parsed test of a row whose `id` and `rev` are the same, if you can show that every column a caller sees changes only together with `rev`. No change that makes the answer older or less complete.

## Done when

- `open.test.ts` has a case for each sentence of "What must hold", with the clock and the reads in the test's hand: many fresh callers at once give at most two reads; a caller during a running read gets a later one; a failure; a hanging read; two tenants
- `pnpm test packages/server/test/experiments packages/server/test/isolation/experiments.test.ts` passes
- after the last change of code both ran to their end: `KTB_STEP=TAB1S12b node tools/kpi/experiments.mjs --only KTB3 --gate` and `KTB_STEP=TAB1S12b node tools/kpi/experiments.mjs --only KTB4 --part ask --gate` (about 13 minutes together, in the background, not at the same time as anything else). Never repeat a run until it passes: a run is repeated only after a change of code, or when something disturbed it, and the report lists every run with its figure
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `KTB3: <value> …, target met` (or `target missed`), `KTB4: …` in the same form, `Exit codes: KTB3 <n>, KTB4 <n>`, `Seed:`, `Disk:`, `Rule 14:`, `Settled details:`, `For later steps:` (a line `TAB3:` with what changed in open.ts). If the target is still missed, the report says so plainly, with the cause; that is an honest end of this step

## For the reviewer

Look first for a caller of `fresh` that gets a read begun before it asked, a promise nobody handles, and a slot that stays stuck after a hanging or failed read. TAB3's guard relies on `fresh` for its 0 late challengers.
