STATUS: DONE

# Preview repair, revision: a preview draws the draft's new fields, empty

Worktree `/tmp/claude-0/s/682069266898/scratchpad/main-fix2`, uncommitted, to be folded into fdf2998ed.
The record store, its policy, its schema, the attributes and the version are untouched: still the published ones.

## What changed

Server
- `packages/config/src/resolve.ts`: `resolvePreview` returns `{ config, drawn }`. `config` is what the repair gave. `drawn` also has the fields only the draft has, on the published types the previewer sees: only ids that no live published object has (any kind, hidden or moved included), only where the draft's own rules show them to the drawn roles. Each is `readonly: true, unpublished: true` with id, key, typeId, type, name, order, options and targetTypeId only (no required, default, formula, number pattern, show-when). `drawn.views` may name them.
- `loader.ts`, `server/src/context.ts`, `middleware/context.ts`: carry `drawn` beside `config`, for a preview only. `procedures/config.ts` is its only reader, so print, reports, exports and the assistant work with the configuration exactly as in the repair.
- `ResolvedField.unpublished?: true` in `packages/config/src/contract.ts` and the zod output schema.

Browser
- Why it is needed: the blocks send such a field in filter, sort, groupBy, measures, CSV export and saves; the store answers 422 `unknown_field`, which the user sees as "The records could not be loaded."
- `packages/runtime/src/data/unpublished.ts` (new), used once in `AppRuntime`: when a field is marked, the API client leaves it out of `records.list/totals/exportCsv/create/update` and asks as if the field were empty on every record (a condition is decided as for null). With no marked field the client is the very object given, so nothing changes outside a preview.
- `packages/blocks/src/blocks/list/query.ts`: no sort and no filter offered on such a field. Forms and boards already respect `readonly`.

Contract and documents: configuration.md §5.8, §8.3 and the §5, §8.3 entry of Deviations; manifest and the two CONTRACT lines (new hashes, clause, reason); DECISIONS lines corrected and one added; HUMAN_TODO 11.PREVIEW-1, THREAT_MODEL and ARCHITECTURE corrected.

Tests
- `preview-rights.test.ts`: all 7 cases kept, 3 added, on both storages (20 tests): the field is drawn, marked, only where the draft's rules show it; no value in list, get, totals, history, exportCsv, also for a re-added id that held a value; a `live` create or update that sends it answers 422 and stores nothing.
- New: `packages/config/test/resolve-preview.test.ts`, `packages/runtime/test/data/unpublished.test.tsx` (list, form, detail, board, figure, chart and calendar against an API that refuses the new fields as the store does). One case added to the list block's `definition.test.ts`.

## Proof (all with `PGPORT=5433`)

| What | Result |
|---|---|
| `preview-rights.test.ts` with `resolve.ts`, `loader.ts`, `context.ts` of 691aa9ae | 20 of 20 fail; restored, 20 pass |
| `unpublished.test.tsx` with the client wrapper taken out of `AppRuntime` | the page test fails ("The records could not be loaded."); restored, passes |
| `pnpm test:e2e e2e/builder- e2e/a11y/role-apps.spec.ts` (all 9 builder specs and role-apps, unchanged) | 21 passed |
| `builder-flow` and `builder-preview` again at the end (only a comment and tests had changed) | 3 passed |
| vitest: `packages/{config,builder,runtime,blocks,api-contract}/test`, server permissions, contract and the six named procedures files | 194 files, 3,314 tests passed |
| vitest: `packages/server/test/workflows` and the four isolation files | 374 passed, 2 skipped, 2 failed, see below |
| `pnpm typecheck`, `pnpm lint`, `pnpm check` | exit 0 |

The 2 failures were both in `isolation/print.test.ts`: the `print.render` job case ran into its 5 s limit, and the next case then found that case's late writes in tenant B. The file passed alone (17 of 17) and again with the other three isolation files (60 of 60 together with the runtime test). I read it as a timeout on the shared, loaded machine, not as an effect of this change; I did not reproduce it.

## Deviations

- One assertion of a frozen case changed: "promises in `config.resolved` no right, type or field of the draft" compared the whole `recordTypes` with the published ones. It now compares them without the marked fields, and its title no longer says "or field". Unavoidable, since the field is now given.
- `config.test.ts` and `builder.test.ts` expected the draft field to be absent (changed by the repair itself); they expect it again, `config.test.ts` also as marked.

## Not checked, or left

- `autobuild/reports/previewmain.review.md` describes the repair before this revision (for example "`recordTypes` equal the published ones", "a draft-only column is left out", "14 of 14"). The CONTRACT lines name it as told, but it has not reviewed this revision: an independent review is still needed (CLAUDE.md).
- Print pages, e-mails and reports the server draws in a preview still leave a new field out, as in the repair.
- A chart or total grouped by a new field shows one empty group: on a type without records that is one group instead of none, and above 10,000 records its count stops at 10,000 (the ungrouped count of the store).
- Importing a CSV file whose column is a new field is still answered by the server as an unknown column; not tested.
- `pnpm verify` and the full browser suite were not run, as told.

No server is left running; nothing committed.
