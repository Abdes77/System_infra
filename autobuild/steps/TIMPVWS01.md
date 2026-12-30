# TIMPVWS01 · The joints: one table type, the choice in a project, the state of a read

## Outcome

What the next steps stand on: the tables of sources have the type of `@erp/intake`; a project can be made with a source; the place of a read is one checked, bounded value; one function asks a source for a list, page by page, at its pace, and always comes to an end; one function says who reads a connection now. Nobody calls any of it yet, and nothing changes for a person.

The first step also confirms the SPEC's table "Used, not built anew": the report names, under `Rule 14:`, each row that is not true.

## Read

- autobuild/SPEC.md: "Requirements" (Q40.335, Q40.337, Q40.338, Q40.343), "Shared with other tracks", "Decisions taken by default"
- packages/server/src/intake/sources/{define,table,wait,cells,index}.ts; run.ts lines 60 to 130 (`SourceQuestions`, slices), 700 to 730 (`askSource`), 790 to 860 (`isState`)
- packages/server/src/intake/store.ts: `SourceConfig`, `createProject`, `saveProgress`, `saveCursor`, `RUN_STATE_MAX_BYTES`, `IntakeConflictError`; uploads.ts: `insertSource`
- packages/server/src/jobs/intake-sweep.ts: `marksOf`, `cutProgress` (what of a run outlives the sweep: marks without our other members; `cursor` stays), `STUCK`; intake/stage.ts: `columnsOf`, `keyOf`, `cleanText`
- packages/intake/src/table.ts; packages/server/test/intake/{table-types,projects,uploads}.test.ts; test/intake/sources/kit.ts: `startSource`, `StartedSource`, `kitClock`; test/intake/sources/airtable-harden.test.ts from line 165 and from 1690

## Owns

- `intake/connected/{state,ask,kind,reader}.ts` (new); `intake/sources/table.ts` (deleted) and the import line of each of its users in `intake/sources/`, `run.ts` and `define.ts` among them: that one line there, nothing else
- Lines in `intake/store.ts` and `intake/uploads.ts`
- `test/intake/connected/{state,ask,joints}.test.ts` (new); of existing tests: the set `KIT` of `microsoft-notices.test.ts`, the one `known gap:` test of the lists in `airtable-harden.test.ts`, additions to `projects.test.ts` and `uploads.test.ts`

## Do not change

`sources/wait.ts`, `stage.ts`, `collect.ts`, the contract. Other tracks work in `store.ts` and `uploads.ts` now: add single lines, move and format nothing else. **`state.ts` is frozen after this step**: S02, S03, S05 and S04a, S05a build on it side by side, so every member below must be there.

## Interfaces

**Table type.** `Cell`, `SourceTable` and `SourceBundle` come from `@erp/intake`; `sources/index.ts` goes on exporting them.
**store.ts.** `SourceConfig.account: { id: string | null; label: string | null } | null` (null: not asked yet); `createProject(db, actor, { …, source?: { connectionId: string; config: SourceConfig } })` writes `source_kind = 'connector'`, `connection_id` and `source_config` in the insert that is there, under its limit of projects. It checks nothing of the connection: S02 does.
**kind.ts.** `refuseUnlessFiles(project: Pick<IntakeProject, 'sourceKind'>): void` throws `IntakeConflictError('not_a_files_project')`; `insertSource` calls it after `refuseUnlessOpen`.
**reader.ts.** `readerOf(tx, connectionId, except?: runId): Promise<{ runId; projectId; claimedAt: string; notBefore: string | null } | null>`: a run of the kinds `collect` or `changes`, `running`, of a project of this connection, whose place has `claimedAt` and which moved within the last two hours; of several the earliest by `claimedAt`, then by run id. The one definition for S02 and S03.
**state.ts** (pure, no database):

```ts
export const READ_MAX = { objects: 200, restarts: 3, saveFailures: 3, idleSlices: 20, waitSeconds: 3_000, marksBytes: 262_144, gone: 250_000, noticeCodes: 10, listItems: 250_000,
  listPages: { objects: 20_000, fields: 2_000, pipelines: 2_000, users: 2_000, files: 200_000 } } as const;
/** Codes a decision hangs on: what is kept for the next read, and who may be missing without being gone. They keep their name, whatever else came. */
export const DECIDING_NOTICES = ['changes_not_kept', 'too_many_folders', 'default_folder_unknown', 'list_may_be_short', 'mark_not_kept', 'deleted_not_kept',
  'folder_gone', 'group_gone', 'parent_cut', 'parent_gone', 'rows_gone', 'rows_moved', 'rows_not_compared', 'row_without_id', 'deleted_without_id'] as const;
export interface Since { at: string; mark: string | null; account: string | null }
/** `connectedAt`: `integration_oauth.connected_at`, the last sign-in by a person; null for a pasted token. */
export interface Binding { connector: string; host: string; pin: string; account: string | null; connectedAt: string | null }
export interface ObjectProgress { state: 'waiting' | 'reading' | 'done' | 'left_out'; rows: number; gone: number; restarts: number; notices: Record<string, number>; code?: string; since?: Since }
export type ListKind = 'objects' | 'pipelines' | 'users' | 'files';
/** `intake_runs.progress`: what the person is told, and `since` for the next read. */
export interface ReadProgress { v: 1; order: string[]; objects: Record<string, ObjectProgress>; lists: Partial<Record<ListKind, { state: ObjectProgress['state']; items: number; notices: Record<string, number>; code?: string }>> }
/** `staged`: the rows the table held after our last commit, as `stagePage` answered; another number later means that somebody else wrote. */
export interface ObjectPlace { object: string; part: 'fields' | 'begin' | 'rows' | 'end'; startedAt: string; from: Since | null; asking: Asking; read: ReadState | null; size: number | null; staged: number; failures: number; seq: number }
export interface ListPlace { list: ListKind; asking: Asking; restarts: number; failures: number; seq: number }
/** `intake_runs.cursor`. `rev` goes up with every save; `waits`: refused turns in a row; `found`: keys of the list `objects` that will be read, while nobody chose. */
export interface ReadPlace { v: 1; rev: number; binding: Binding | null; checkedAt: string | null; claimedAt: string | null; waits: number; paused: boolean; idle: number; notBefore: string | null; found: string[]; now: ObjectPlace | ListPlace | null }
export function stateOf(progress: JsonObject, cursor: JsonObject): { progress: ReadProgress; place: ReadPlace };
export function jsonOf(state: { progress: ReadProgress; place: ReadPlace }): { progress: JsonObject; cursor: JsonObject };
/** Whether the sweep cut this run down to its marks: `progress` without `v` while it or `cursor` holds something. */
export function isSwept(progress: JsonObject, cursor: JsonObject): boolean;
export function sinceOf(progress: JsonObject, object: string): Since | null; // of a whole and of a swept state
export function noticed(into: Record<string, number>, notices: readonly SourceNotice[] | undefined): Record<string, number>;
export function keepSince(progress: ReadProgress, object: string, since: Since): boolean; // false: over marksBytes, not kept
```

- `stateOf({}, {})` is a new read. Anything else it cannot have written itself throws `ReadStateError`; who may meet a swept state asks `isSwept` first or uses `sinceOf`. Object keys are the vendor's words: no key may reach a prototype.
- Both values stay under `RUN_STATE_MAX_BYTES` with 200 objects whose keys have the longest length in characters of three and of four bytes, the longest cursor and mark, and all codes of notices: those of `DECIDING_NOTICES` always by name, of the others at most 10 for each object or list, the rest added up as `other`. Before you write the list, look through the notices of all eight sources for one more that says that rows may be missing. A code is that of `NOTICE_CODE` in `sources/run.ts` (40 characters); others count as `other`.

**ask.ts**, the only file of `packages/server/src` that calls `askSource(`:

```ts
export interface Asking { cursor: string | null; kept: string | null; pages: number; tries: number; firstRefusedAt: string | null; notBefore: string | null }
export const firstAsking: Asking;
export type AskedPage<T> =
  | { state: 'page'; items: T[]; notices: SourceNotice[]; next: Asking | null }     // null: that was the last page
  | { state: 'wait'; next: Asking; afterSeconds: number; code?: SourceErrorCode }
  | { state: 'stopped'; code: SourceErrorCode | 'too_many_items' };
export async function askPage<K extends 'fields' | ListKind>(open: OpenSource, source: IntakeSource, what: K, q: …, at: Asking, now: Date): Promise<AskedPage<…>>;
export function askAccount(open: OpenSource, source: IntakeSource): Promise<Outcome<{ id: string | null; label: string | null }>>;
```

- Before `notBefore` it answers `wait` without a call. After a page the next one waits `pace.maxCalls * pace.minIntervalMs`. After `rate_limited` or `unavailable` it goes by `nextWait` with the count of refusals. A page that works ends the count. `cursor_expired` is answered as it is; the caller restarts and counts.
- A cursor equal to the one just used, or to `kept` (replaced after 1, 2, 4, 8 … pages, so that any circle is found), is `bad_answer`. More pages than `READ_MAX.listPages[what]` are `too_many_items`: an honest long list must not be called a bad answer (`airtable.ts:76, 172` bounds its own at 20,000 and 200,000).

**Known gap.** `airtable-harden.test.ts` has a test named `known gap: lists refused … (turn round when repaired)`: it wants a caller that waits and ends with `quota_spent`. Drive the list through `askPage` with a clock, expect the waits and the code, take `known gap` out of the name, and expect the callers of `askSource` to be `intake/connected/ask.ts` alone. Weaken no other test of that file.

## Working on this machine

- 4 processors, 15 GB, one PostgreSQL for all worktrees (`pg_ctlcluster 16 main start` first). **Tests run only through the gate**, which waits until no other test run
  is at work: `node autobuild/steps/timpvw-gate.mjs tests [--slow] <files or folders, comma between> 1`; other commands that test: `node autobuild/steps/timpvw-gate.mjs locked <command>`. When it says that nothing was run,
  start it again. Never `pnpm test` by hand, never `--project`. No foreground command over ten minutes: start it detached and read its log. A script you write to measure ends within about a minute.
- Format with `pnpm exec biome check --write <paths>`. `node autobuild/steps/timpvw-gate.mjs static` runs typecheck, lint and check; it may run beside tests.
- **No whole run.** Neither builder nor reviewer starts `pnpm verify`: the track session does, on the commit that holds this step.
- Lines for `docs/DECISIONS.md` go into a section of their own, "## Final build, track TIMPVW", before the last section of the file, never at its end; each line begins with the step's id.
- A test that changes something process-wide (environment, a registry, module mocks) undoes it at its end. Never touch `tools/test/count-baseline.json`. Never weaken a test or a check.
- Only the fakes: no live account, no real address, no secret. The repository is public: comments and reports describe no attack step by step.
- The report `autobuild/reports/TIMPVWS01.md` has `Rule 14:` (what of this repository was looked for and used), `Deviations:` and `Skipped:` ("none" is an answer).
- **Reviewer:** for each refusal take its check out once, see its test fail, put it back. After a change: the tests of "Done when" and `static`; the review names every file changed.

## Done when

- Tests named `round trip:`, `damaged:` (each member wrong once), `marks:`, `swept:` (what `marksOf` makes of a written state: `isSwept`, and `sinceOf` gives the same as before), `largest:` (the deciding codes, 10 others and `other` on each object), `deciding:` (they keep their name after 10 others, also in a list) pass (state)
- `paced:`, `refused:`, `bounded:` (repeated cursor, two and three cursors taking turns, too many pages) pass (ask); `source:` (created with a source, the limit of projects still counts), `files refused:`, `reader:` (none, one, one that stood still, two at once) pass (joints), with the changed tests above
- `intake/sources/table.ts` is gone and `grep -rn "sources/table" packages` finds nothing; `run.ts` and `define.ts` changed in one line each, `store.ts` got at most 14 lines, `uploads.ts` 3
- `static` exits 0

## Out of scope

Procedures (S02), the collector (S03), what a run does with `cursor_expired` (S04).
