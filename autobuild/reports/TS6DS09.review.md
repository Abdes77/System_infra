# TS6DS09: review

No changes needed.

Reviewed: `git diff 926a3dc238bb60002ee657a40119db041576fb15 78e017aba2145410f2679a94a2654ef25925c254`
(`packages/db/src/copy/hooks.ts`, `copy/index.ts`, `src/index.ts`, `src/move-rules.ts`, `test/copy/hooks.test.ts`,
`test/write-path/exports.test.ts`, one line of `docs/DECISIONS.md`, the step report), with the callers around it:
`copy/turn.ts` (`refusalsOf`), `copy/move.ts` (`start`, `prepare`, `open`, `onSource`, `guarded`), `copy/window.ts`
(`closeWindow`), `copy/switch.ts` (the region of the switch, `stats.hooks`), `copy/session.ts` (`readTenant`).

## What was checked

- **The list.** `registerMoveHook` keeps the order, refuses a second name (the built-in name `region` too) with a
  `TypeError`, and its remover takes its own hook once only (a later hook of the same name stays). `moveHooks()` puts
  the region rule first. A run takes its list once, when it opens the move, so `handled` and the hooks called are
  the same list.
- **The region rule.** Called at `preflight` (start, every resumed run, and again when the window opens) and at
  `beforeSwitch`. Regions are read from `platform.databases` at each call; the source is asked only when they
  differ; `crossRegion: true` of any hook of the run lifts it. The thrown code `cross_region` passes `codeOfHook`.
  A registered hook still gets `log` and `signal` only; the look at the source is handed to the built-in hook alone.
  The rule has no `afterSwitch`, so it leaves nothing in `stats.hooks`.
- **`tenantHasFiles`.** One statement, both tables, each with its own `tenant_id` condition on top of row-level
  security. The claim "without a tenant set it fails, and does not answer no" was tried by hand on the test database
  as `erp_client`, `erp_admin` and `erp_migrator`, in a session that never had the setting (`unrecognized
  configuration parameter`) and in one after a committed transaction that had it (`invalid input syntax for type
  uuid`), with index scans allowed and switched off: it fails each time, already when the statement is planned.
- **`move-rules.ts`** imports a type of `contract.ts` only, nothing of `copy/`; the two functions are exported from
  `@erp/db` and listed in `ENTRY_FUNCTIONS` with their reasons. `move.ts`, `window.ts` and `switch.ts` are not in
  the diff.
- **Tests.** `pnpm test packages/db/test/copy/hooks.test.ts`: 8 of 8 pass; the slowest case takes 756 ms (limit 5 s).
  Every "Done when" case is there and asserts the thing itself: the order, a removed hook, a second name;
  `cross_region` with `refusals: [{ code, detail: ['region'] }]` for a file object and for a `tenant.files` row, the
  tenant's route and region unchanged; a file given at `source read_only` reaches `hooks beforeSwitch`, never
  `state switching`, and the move is `ready` with the source `active` again; with a `crossRegion` hook the tenant
  with a file moves; a tenant without files ends as `b ca`. `hasFiles()` is read `false` before and `true` after the
  insert, for a new tenant in a database where an earlier case left another tenant's file, so the answer is the
  tenant's own. `beforeEach` and `afterAll` assert that only the built-in hook is left. The file works on its own
  `scratchMulti('hooks')`; the changed region is in that scratch platform database.
- **Other rules.** No frozen contract file is changed. Nothing is copied from elsewhere (no `THIRD_PARTY.md` row
  needed). No key, no new dependency, no migration, no job, no screen. The decision line is the last line of
  `docs/DECISIONS.md`, under `## Final build, track TS6D`. No `URL.canParse`, no `postgres(` call added.
  `ps -ef | grep -c "[v]itest"` prints 0.

## Notes for later steps (nothing to change in this step)

- Low. An error of the rule's own look at the source (the connection cannot be opened, say) is treated as every
  hook's throw is (TS6DS07b, out of scope here): the code `hook_failed`, which at the first preflight ends the move
  as `failed` and in the window gives it up. It fails closed, and only for a move between two regions; staff
  schedule the move again.
- Low. `callHooks` knows the built-in hook by the object itself. A caller that passes `deps.hooks` with a copy of
  it (`{ ...hook }`) would get `hook_failed` for every move. Nothing passes `deps.hooks` outside tests today;
  TS6DS08b and TS6DS11a should pass the list of `moveHooks()` as it is, or none.
- For TS7B. `crossRegionRefusal` takes `handled` from its caller. The staff API cannot import `@erp/db/copy`, so
  once TS7B registers a `crossRegion` hook, `moves.schedule` needs another way to know it, or it refuses at
  scheduling what the engine would allow.

The builder's full `pnpm verify` (exit 0, 2371 s) stands: this review changed no file but this report.
