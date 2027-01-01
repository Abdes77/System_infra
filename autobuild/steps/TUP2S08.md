# TUP2S08 · Own values in the client's data layer, and KUP6

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S08, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** KUP6 is a check of the gate: run it alone, nothing beside it. 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
When a permission check refuses a command, do not make the same change by another tool, not even when the check looks mistaken: stop, report what was refused (`STATUS: BLOCKED` when the step cannot go on without it), and the track session decides (order 1256). Edit source files with the edit tool from the start, never with a script that writes source text.
Report `autobuild/reports/TUP2S08.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `First load:` (kB before and after, of 350), `KUP6:` (each number). `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

A block or screen can ask for the own values of the records it shows, in batches, without a request for whoever has no own field there. Reading stays fast at 5,000 workspaces and five million rows.

## Read

- autobuild/SPEC.md Q47.209 and the KUP6 row with their lines "Plan:"
- packages/runtime/src/data/timeline.ts (a hook beside the record cache), keys.ts, RuntimeDataProvider.tsx (`RuntimeApi`, how a hook reaches the API, tenant and `ownCache`), feed.ts (`useFeedSubject`), packages/runtime/src/device/persist.ts (`shapeOf`: only keys that start with `records`, `me` and `config` are stored)
- apps/client/src/api.ts around lines 160 and 311 (`personal-refused`; the answer of `config.resolved` under the key `['config']` holds `personal`)
- packages/runtime/test/timeline.test.tsx (form); packages/api-contract/src/contract/personal/fields.ts
- tools/kpi/personal/kup4.mjs and shared.mjs; packages/records/src/personal/values.ts (its exported statement)

## Owns

- packages/runtime/src/personal/values.ts (new; the folder is new unless TUP1 or TUP3 made it), its exports by name in packages/runtime/src/index.ts, one key function in data/keys.ts, one optional member of `RuntimeApi`
- packages/runtime/test/personal/values.test.tsx (new)
- tools/kpi/personal/kup6.mjs (new), a child file if needed, tools/kpi/test/personal-measures.test.ts; **packages/records/src/personal/values.ts only when KUP6 misses its target**: the statement is made better there, with its tests of TUP2S03 green and the reading before and after in the report; the order "`getMany`, then the rows", the limits and what is answered do not change. An index the tables lack needs a migration, which is not this step's: then `STATUS: BLOCKED` with the plan of the statement; docs/DECISIONS.md (`- TUP2S08:`)

## Interfaces

```ts
export interface PersonalValuesState { fields: readonly PersonalAnswer['fields'][number][]; valuesOf(recordId: string): Readonly<Record<string, FieldValue>>; pending: boolean; error: RuntimeDataError | null; set(recordId: string, values: Record<string, FieldValue | null>): Promise<void> }
export function usePersonalValues(typeId: string, recordIds: readonly string[]): PersonalValuesState;
```
- `fields`: the caller's own fields of that type, from the member `personal` of the configuration the runtime holds, by position. If TUP1's runtime already hands `personal` on, take it from there; else read the query `['config']` without starting it. No `personal`, `can.fields` false or no field of the type: **no request**, `valuesOf` is `{}`.
- Batches of at most 200 ids, each id once, sorted, so that the same page asks once. Key `['personal', tenantId, 'values', typeId, ids]`: a tenant or user change never reads the former's, and **it does not start with `records`, so the device copy never stores it**; a case runs the persister over a cache that holds it and finds no mark.
- In memory only; dropped with the rest at another user (`ownCache`); every call through the asker of `own.ts`, so nothing is sent in the next person's name.
- Read again when the feed names the subject `personal`, and when a record of the type changes as the lists do (reach may have changed). `NOT_FOUND` or `FORBIDDEN` drops what is held at once and shows nothing; another error keeps what is there.
- `set` shows the new value at once and takes it back when the server refuses, with the refusal thrown on. No retry by itself.
- Own values are never merged into a record's `values`, a list, a total or an export. No hook of `@erp/blocks` changes; TUP6 draws.

**First load** is at its limit (342 kB of 350 on 30 December): the file must not enter the shell's chunk. Nothing of the shell imports it; `pnpm bundle:report` before and after.

**KUP6** (`id: 'KUP6'`; target "5,000 tenants, 5,000,000 rows: the statement of values.get for 200 records p95 at most 15 ms, index scans only"): on `onDatabase`, filled by `insert … select generate_series` as the superuser in one go of 1,000 rows a tenant (10 users, 100 records), then `analyze`; the measured user has 20,000 rows of their own. As `erp_client` with the tenant set, the exported statement with 200 random ids of 20,000, 600 times after 50 warm ones; p95. Then `explain (analyze, format json)` once with 200 ids and once for a user with few rows: every scan of a personal table is an index scan or index-only scan, no sequential and no bitmap heap scan over the tenant. The count of rows is read from the database and must be 5,000,000 or more. Write the seconds of the filling; if the measure takes over 6 minutes, fill in four parallel connections. A test in personal-measures.test.ts gives the reading function a sequential scan, 14.9 and 15.1 ms, and too few rows.

Tests, `own values hook <n>: ...`, at least 14: each rule above with a fake API that counts calls.

## Done when

- `pnpm test packages/runtime/test/personal packages/runtime/test/timeline.test.tsx packages/runtime/test/device tools/kpi/test/personal-measures.test.ts` passes, `own values hook` with at least 14 cases
- `node tools/kpi/personal.mjs --only KUP6 --gate` passes
- was values.ts changed: `pnpm test packages/server/test/personal/own-values.test.ts packages/server/test/personal/own-procedures.test.ts` passes
- `pnpm bundle:report` exits 0 and the shell is not larger than before by more than 0.2 kB
- typecheck, then lint, then check pass
- the report has the lines named in the gate note

## What must not change

The record hooks, the device copy, `personalSchema`, any block, any screen.

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S08.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: the key under `records`; no check for an own field of the type; ids not split at 200; a refusal that keeps the old values shown; the answer of the former user kept; KUP6 with the superuser as the measured role.
Read besides: could a value stay visible after the record went out of reach, and for how long? Is the measured statement the very one `values.get` sends?

## Out of scope

- Drawing own fields, forms, sorting by them, offline editing of them.
