# TAS8S06r · Running and finding actions

## Outcome

The second door to the API: server code can find the actions a signed-in user may use and run one of them as that user, behind the same gate and through the same
handler as a request. No model is called and nothing calls these functions yet (track TAS1 will). In `packages/server/src/assistant/`:

```ts
// run.ts
export type ActionResult =
  | { ok: true; output: unknown; grounds: Grounds | 'overflow' }
  | { ok: false; code: string; issues?: unknown };
export type Approval = 'none' | 'confirmed' | 'permit';
export interface RunDeps { router?: Router<never, RequestContext>; report?: ErrorReporter; holdsGrant?: GateDeps['holdsGrant']; mode?: typeof assistantMode }
export async function runAction(ctx: TenantContext, path: string, input: unknown, approval: Approval, deps?: RunDeps): Promise<ActionResult>;
export function forModel(output: unknown): string;
// find.ts
export interface FoundAction { path: string; title: string; about: string; class: 'read' | 'write' | 'always'; input: string }
export function findActions(ctx: TenantContext, q: { query: string; limit?: number }): FoundAction[];
```

**`runAction`**, in this order:
1. A support session (`ctx.actor.staffId` set), a request with a preview header (`PREVIEW_HEADER` or `PREVIEW_ROLES_HEADER` of `context.ts` present in
   `ctx.headers`, whatever its value) and a context without member, tenant or store (a portal visitor has none): `{ ok: false, code: 'FORBIDDEN' }`.
2. The row (`ruleOf(path)`). No row, or class `never`: `NOT_FOUND`, both alike, with no word on why (refused, not described).
3. The procedure's meta: `NOT_FOUND` when `meta.scope !== 'tenant'` or `meta.access === 'lazy'`. `rpcStage` tests the address before the part that became the gate, so
   the gate alone would let `tenants.mine` through.
4. **The approval, which every caller must name.** `none`: only a `read` row runs. `confirmed` (the user confirmed exactly this stored input): `read`, `write` and `always` run. `permit` (`decide` said `run`): `read` and `write`
   run, an `always` row never. Otherwise `{ ok: false, code: 'NOT_APPROVED' }`, before the handler and the gate. So a caller that forgets to ask cannot save by accident.
5. **The stop for all**: `await assistantMode()` of `assistant/mode.ts` (TAS8S09r, built before this step). `off`: `ASSISTANT_OFF` for everything; `read_only`: the same for every row that is not `read`; `ask_always`: `NOT_APPROVED` for `permit`.
   (The spec asks for `off`; the other two follow the same table of design 4.1, the stricter reading.)
6. `gateProcedure(ctx, meta, { holdsGrant })` of `middleware/gate.ts`: a refusal is `{ ok: false, code, issues: data }`.
7. `call(procedure, input, { context: ctx })` of `@orpc/server` (1.17) on the router's procedure (default `procedures` of `procedures/index.ts`).
8. An `ORPCError` below 500 becomes `{ ok: false, code, issues }` (for `VALIDATION` its issues; for an input the schema refuses, path and code of each issue,
   never the value sent). A `TenantBusyError` becomes `TENANT_BUSY` and is not reported: today the interceptor of `RPCHandler` in `rpc.ts` turns it, and `call` goes past
   that. Anything else, an `ORPCError` of 500 or more too, is reported as the request path does (`reportError` of `middleware/report.ts` by default, with `ctx.requestId`,
   never awaited, a failing reporter changes nothing) and answers `INTERNAL` without a message.
9. The output goes back whole. `grounds`: for a `read` row what the row says (`'none'` is `{}`); for every other row `'overflow'`, because its output can hold a record nobody named.

`runAction` trusts the word `approval`; that it is true is its caller's work (`decide` of TAS8S08br; track TAS1 stores and confirms). Say so in the head comment.

**`forModel(output)`**: the output as JSON text for a model: every text (keys too) through `neutral()` of `knowledge/model.ts` (add the word `export`; nothing
else there changes), a text cut to 500 characters, the whole to 8,000 with a mark that something is missing. Never half a surrogate pair at a cut.

**`findActions`**: at most 10 rows (`limit` 1 to 10) whose class is not `never`, whose procedure has scope `tenant` and normal access, and which the user passes
(`passesGate` of `middleware/gate.ts`: stage, feature, grant; the quota is not asked: it needs the database and answers when the action runs). What the user may not use is
absent, not "forbidden". For the contexts of point 1 of `runAction` the list is empty. Words of the query are matched over path, `about`, English title and the row's `words`: no
model, no table, no database. Better matches first (path and title before `about`), equal ones by path, so the order is stable. `input` is the procedure's
input schema as JSON Schema text cut to 4,000 characters. Build the word index and the schemas once per process.

**`pnpm kpi:assistant`** (`tools/kpi/assistant.mjs`, script in `package.json`): a table of ids, each with its test file, the line it prints, its target and its pass rule. This step adds `KTAS8F` ("findActions at most 5 ms at p95 over all procedures", line `KTAS8F_RESULT`); TAS8S08br adds `KAS2`, TAS8S10ar `KAS1`, track TAS1 its own.
It runs the test files once with `KAS_FULL=1`, writes each reading with `record` of `tools/kpi/lib.mjs` to `autobuild/kpi.json` (`{ value, target, pass, detail }`) and one row to `docs/KPI_LOG.md` (`logRow` of `tools/kpi/k3.mjs`, step from `KAS_STEP`). `--only <ids>`, `--gate` (exit 1 on a missed target). A missing line or a failed test is an error, never a pass.

## Read

- `packages/server/src/middleware/gate.ts`, `packages/server/src/middleware/rpc.ts` (the interceptor in `rpcStage`), `middleware/errors.ts` (`reportable`, `tenantBusyError`), `middleware/report.ts`
- `packages/server/src/assistant/rules/{types,registry,records}.ts`, `assistant/text.ts`; `packages/server/src/knowledge/model.ts` (`neutral`)
- `packages/api-contract/src/json.ts`; `packages/server/src/procedures/base.ts`; `packages/server/src/context.ts` lines 40 to 60
- `packages/server/test/procedures/support.ts` (`crmWorkspace`), `packages/server/test/request-path/one-reporter.test.ts` (reporting); `packages/server/src/assistant/mode.ts`
- `tools/kpi/lib.mjs`, `tools/kpi/k6.mjs`, `tools/kpi/test/kdep1.test.ts` (form of a KPI command)

## Rules

- Builder rule 14 (`autobuild/RULES.md`): before writing a generic piece, look for an installed package, then
  the npm registry, then GitHub. Only MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL code (MPL-2.0
  for development tools). A copied file gets its row in `THIRD_PARTY.md`; nothing from n8n or the projects of
  `docs/SPEC.md` section 4. One short search; the report says what was looked at and what was used.
  (Here: the matching of words. A ranked search over about 125 short rows may be small own code; say what you looked at.)
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/{run,find,index}.ts`, `packages/server/src/knowledge/model.ts` (one word); `tools/kpi/assistant.mjs`, `tools/kpi/test/assistant.test.ts`, `package.json` (one script)
- `packages/server/test/assistant/{run,find,for-model}.test.ts`, `packages/server/test/assistant/support.ts` (a real `TenantContext` of a member: capture it with a
  router whose `me.get` hands out its context, through `testApp({ router })`)

## Do not change

- `rules/**` except a wrong title or synonym; `middleware/**`; `packages/api-contract/**`; frozen files.

## Tests to write

- `run`: a read, a create and an update give what the same call over HTTP gives; a row-less path, a `never` path, `tenants.mine`, `branding.get`, `changes.since` give
  `NOT_FOUND` and are equal to each other; feature off, missing grant, `restricted`, used-up quota give the codes of the request path; support session, both preview headers,
  a portal-like context are refused before anything is read; bad input gives issues without the value; `TenantBusyError` gives `TENANT_BUSY` and no report; a handler
  that throws gives `INTERNAL`, one report, no text of the error; another tenant's record id gives what HTTP gives. **Approval**: each class with each of the three words (12 cases), no handler call on a refusal.
  **Mode**: each of the four modes with a `read`, a `write` and an `always` row. `assistant.settingsSet` and `settingsGet`: `NOT_FOUND`.
- `find`: roles see only what they may run; `never` rows never appear; limit; stable order; "delete a record", "move a deal" and three more plain questions find the right
  row; the schema is cut at 4,000. **Time**: 50 queries over all procedures, 20 rounds after a warm-up; the test only **prints** `KTAS8F_RESULT {"p95Ms":<n>,"queries":<n>}` (a busy machine must not fail it); the limit of 5 ms at p95 is judged by `pnpm kpi:assistant --gate`, which runs alone.
- `for-model`: `<`, `>`, a lone surrogate, a text of 501 characters, an output of 9,000 characters, nested keys.

## Done when

- `pnpm test packages/server/test/assistant packages/server/test/knowledge tools/kpi/test/assistant.test.ts` passes
- `KAS_STEP=TAS8S06r pnpm kpi:assistant --gate` exits 0 and `autobuild/kpi.json` has `KTAS8F`
- `pnpm test packages/server/test/request-path/one-reporter.test.ts` passes unchanged
- the report names each of the nine points with the test that proves it
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S06r.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S06r.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
This is a second door to every procedure: look for any way a caller gets past points 1 to 6 (a path with a slash, a prototype name such as `constructor`, a
different case), for an answer that tells a `never` row from an unknown one, for a context that is changed for the next caller, and for an error text or an input value in a result or a log.

## Out of scope

- Grounds proven on data (TAS8S07ar), cards (S07b), `decide` (S08b); the comparison of both doors for every procedure (S10a).
