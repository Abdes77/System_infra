# TBLK3S01 · The action in the configuration

## Outcome

A page can bind an event of a block to `runOperation`, the eighth action. Every document of today reads exactly as before and the format stays 2. Nothing runs it yet, and the refusal of a draft without the feature `blocks.general` is TBLK3S08.

## Read

- autobuild/SPEC.md Q60.40, "Frozen clauses changed"; docs/design/part-60.md sections 4.4 and 6
- packages/config/src/contract.ts lines 180 to 232, format/schema.ts lines 50 to 127, format/refs.ts lines 1 to 70, format/document.ts lines 80 to 100, link-config.ts lines 90 to 125, index.ts
- packages/config/test/workflow-action.test.ts (the example: how the seventh action was proven), test/contract/format.test.ts and resolve.test.ts where actions stand
- docs/contracts/configuration.md clauses 2.7, 4.3; docs/HOWTO.md "How to change a frozen contract"
- packages/module-registry/src/names.ts; .dependency-cruiser.cjs lines 159 to 166 and 283 to 298

## Owns

- packages/config: src/contract.ts, src/format/{schema,refs,document}.ts, src/link-config.ts, src/index.ts, package.json; test/operation-action.test.ts (new), test/workflow-action.test.ts, test/gen.ts, and the frozen test/contract/format.test.ts and resolve.test.ts
- packages/api-contract/src/schemas/config.ts (one member of `actionSchema`); the one case `newAction` needs in packages/builder/src/forms/ActionEditor.tsx so that it compiles (TBLK3S07 does the rest)
- docs/contracts/configuration.md, tools/contract-frozen.json, docs/DECISIONS.md, .dependency-cruiser.cjs (one line), pnpm-lock.yaml

## Do not change

- The meaning of any other action, clause 2.6, `CONFIG_SCHEMA_VERSION`; packages/server/** (TBLK3S08).

## Interfaces

**The action**: `{ do: 'runOperation'; operation: string; args?: Record<string, Operand>; ask?: string[]; then?: … }`, strict. `operation` matches `PART_NAME_PATTERN` of `@erp/module-registry/names`, which `@erp/config` exports again under the same name; it is checked for form only, so a name nobody knows is valid. The keys of `args` and the entries of `ask` match `NAME_PATTERN`; at most 40 of each, `ask` has at least one entry and none twice; an arg may stand in both (its value then starts the field). `then` is one `openPage`, `openDrawer`, `openModal` or `setVariable` action and nothing else, never another `runOperation`.
- `ACTION_KINDS` ends with it. `actionRefs` gives the reference inside `then`. The rule of `document.ts` that a `setVariable` names a variable of the same page holds inside `then` too, with the same issue. `LINK_ACTIONS` says `'left out'`: a shared link never runs an operation.
- `packages/config` may import only the entry `names` of the registry: `T('module-registry', { subs: ['names'] })` in the block of `packages/config`, the dependency in package.json, then `pnpm install --offline`. That entry imports nothing, so the client's first load grows by the pattern alone.

**Decisions of the plan**, one line each at the end of docs/DECISIONS.md, besides your own: `max_attempts` is 2 in this track (autobuild/CHAIN.md says 4) and `ab.mjs retry` is never used, because both would put a build on Fable; the acceptance TBLK3S12 has no review, its table is compared with the records by the reviewer of TBLK3S13; the defaults of autobuild/plan.json, note "Defaults taken", with the step that builds each.

**The clauses** get exactly the wording of the three configuration rows of design section 6. Then `pnpm contract:record`; append its three lines at the end of docs/DECISIONS.md with clause, reason and `review: autobuild/reports/TBLK3S01.review.md`.

## Done when

- `pnpm test packages/config` passes with new cases: the good forms; the bad ones (another member, a name of another form, an operand of another form, `ask` twice, empty or over 40, `then` with each action it may not hold, `then` naming a variable the page lacks); `referencedIds` and `missing_ref` for a page inside `then`; an unknown operation publishes and resolves; a shared link leaves the action out (packages/api-contract/test/link-config.test.ts, packages/config/test/server/portal-link.test.ts)
- every fixture of packages/config (`fixtures/v1`, `fixtures/v2`, the golden file) parses to the same bytes as before this step: say in the report, in the line `Old documents:`, how many were compared and with what command
- `node tools/checks/frozen.mjs` passes; docs/DECISIONS.md has the three CONTRACT lines and the lines on the plan; no other file of docs/contracts changed
- the test "is the last of ACTION_KINDS" of workflow-action.test.ts is corrected, not removed: say it in the report
- `tblk3.sh static`, `tests` and `shell` exit 0 with the paths below

**Existing code first** (builder rule 14): platform code (our own format): nothing to search for. The pattern is `runWorkflow`. The report says it in the line `Rule 14:`.

## Commands

`bash autobuild/steps/tblk3.sh static`: typecheck, lint and check, whole, at the same time (about four minutes, less when only few packages changed).
`bash autobuild/steps/tblk3.sh tests packages/config packages/api-contract packages/api-contract-admin packages/print packages/site packages/ui packages/blocks packages/blocks-staff packages/runtime packages/builder apps/admin apps/client packages/server/test/procedures packages/server/test/permissions`: every test of the packages this step touches and of those that use them.
`bash autobuild/steps/tblk3.sh shell`: the size of the first load.
The rest of packages/server, and packages/server-admin, use packages/config too: their tests are in the whole run the gate of the review asks for.
While you build, run only this step's own test files (`pnpm test <file>`); before the report both commands above, one after the other, and every command under "Done when" once more. Give long calls `timeout: 600000`. `tests` takes about 14 minutes, longer than one call may: `bash autobuild/steps/tblk3.sh run tests 'bash autobuild/steps/tblk3.sh tests <the paths above>'`, given again until it shows `RUN-END`; the same for anything else that takes over nine minutes.
Never at the same time: `static`, `tests`, a browser suite, `pnpm bundle:report` and a kpi command; they share four CPUs, the test database, ports or `apps/client/dist`. PostgreSQL down: `pg_ctlcluster 16 main start`.
A script you write to check something ends within about a minute, unless a sound result needs longer (say why). Never raise a limit, and never skip, loosen, narrow or repeat less of a test or a check.
**Nobody in this step runs `pnpm verify`.** **This step carries a whole run**: after the review the orchestrator gives `tblk3.sh publish TBLK3S01`, waits with `tblk3.sh await TBLK3S01` and only then gives the gate, which asks for it (`tblk3.sh whole TBLK3S01`), because `packages/server` and `packages/server-admin` use `packages/config` and their tests are two thirds of all.
A line the gate looks for in the report starts at the first column, without markup.

## For the reviewer

You did not see the work. You are also **the independent reviewer of the frozen contract**: your report lists by full path `docs/contracts/configuration.md`, `packages/config/test/contract/format.test.ts` and `packages/config/test/contract/resolve.test.ts`, and says for each what changed and why it takes nothing from anybody. If you change one, run `pnpm contract:record` again and correct the hash in its line. Is there a stored document of today, or one of an older client, that now reads differently, is refused, or loses its action? Can an action of another kind hide inside `then`? Changes of an earlier try of this review may be committed already: read `git log -p <the commit under review>..HEAD -- packages apps tools e2e docs` too.
You never run the whole verify and never wait for one. If you changed a file: this step's tests, then `tblk3.sh static` and `tblk3.sh tests` with the paths above, until they pass.
A fault that `main` has too goes into no file and no commit (the repository is public): name it in your last message to the orchestrator only.

## Out of scope

- Running the action and `openablePages` (TBLK3S02b); drawing or hiding a button (TBLK3S06); the refusal of a draft (TBLK3S08); the choice in the builder (TBLK3S07).
