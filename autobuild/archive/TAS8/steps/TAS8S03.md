# TAS8S03 · Rule types, the check, and the first four groups

## Outcome

Each procedure of the client API gets one row that says how the assistant may use it. This step makes the types, the registry, the check that
no procedure is forgotten, and the rows of `records`, `comments`, `workflows` and `approvals` as the example the next two steps copy. No model is called.

**`packages/server/src/assistant/rules/types.ts`**

```ts
export type Grounds = Record<string, string[]>;            // record ids by record type id
export type ActionClass = 'read' | 'write' | 'always' | 'never';
export type CardOf = (ctx: TenantContext, input: unknown) => Promise<{ rows: CardRow[]; used: string[] } | 'hidden'>; // filled in by TAS8S07b
export type CoversOf = (permit: Permit | null, input: unknown) => number | null;                                      // filled in by TAS8S08b
export type ActionRule =
  | { class: 'read'; about: string; words?: string[]; grounds: 'none' | 'overflow' | ((output: unknown, input: unknown) => Grounds) }
  | { class: 'write' | 'always'; about: string; repeat: 'command' | 'safe' | 'once'; words?: string[]; card?: CardOf; covers?: CoversOf }
  | { class: 'never'; why: string; page?: string };
```

`words` are synonyms for finding. `CardRow` and `Permit` are declared here as well: `CardRow = { label?:
Record<string, string>; labelKey?: string; type?: string; value: CardValue; old?: CardValue }`, `CardValue = string | number | boolean | null |
{ amount: number; currency: string } | string[]`; `Permit = { source: 'words' | 'file'; changes: { kind: 'create' | 'update'; typeId: string;
recordId?: string; values: { fieldId: string; value: unknown }[]; used: boolean }[] }`. `Grounds` is declared here because `ai/grounds.ts`
of track T13D is not in the tree; leave one comment line for TAS1 to join the two.

**`rules/registry.ts`**: `defineRules(group, rows)` (`rows` keyed by the rest of the path: `list`, `settings.get`; a path given twice throws),
`ruleOf(path)`, `allRules(): ReadonlyMap<string, ActionRule>`. **`rules/grounds.ts`**: helpers for outputs (`rowGrounds`, `rowsGrounds`,
`idsOf(typeId, ids)`, `mergeGrounds`). **`rules/<group>.ts`**: one file per contract group. **`rules/index.ts`** imports every group file and re-exports the
registry. Files under `rules/` import nothing heavy (types and pure helpers only), so the check loads them without a server.

**`packages/server/src/assistant/text.ts`** and `locales/en.json`: what the server itself says, by the pattern of
`packages/server/src/print/text.ts` with `catalogText` of `emails/text.ts` (the server may not import `@erp/i18n`). The same texts stand in the new
namespace `assistant` of `packages/i18n/locales/en.json` for the screens (`ar-XB.json` by `pnpm i18n:test-language`; the namespace list of
`packages/i18n/test/i18n.test.ts` gets it; not `NAMESPACES` of `init.ts`: no screen reads it yet, as `knowledge`). A test keeps both equal.

**`tools/checks/assistant-actions.mjs`** `[root] [--only-groups=a,b]` (loads `packages/api-contract/src/index.ts` and
`packages/server/src/assistant/rules/index.ts` through `tsImport`, as `quota-sites.mjs` does). It fails for:
1. a procedure without a row (with `--only-groups` only those groups), and a row without a procedure;
2. a `read` row on a procedure whose `effect` is not `read` (a missing `effect` counts as `change`);
3. a class below `always` (`read`, `write`) for a procedure whose last name part starts with `remove`, `delete`, `send`, `publish`, `rollback`,
   `invite`, `pay` or `post`, or which has a `grant` and an effect other than `read`, or whose effect is `spend` even without a grant;
4. a `never` row without `why`; 5. any class but `never` for a procedure whose `scope` is not `tenant` or whose `access` is `lazy`;
6. a `write` row that is not in the closed list `WRITE_ROWS` of the check, today nine: `records.create`, `records.update`, `print.render`, `print.outputAttach`,
   `reports.export`, `notifications.archive`, `notifications.markRead`, `notifications.prefsSet`, `inbox.leads.markRead` (its message: a new one is added to the list with
   an independent review, because it can be saved without a question); 7. a row other than `records.create` and `records.update` that has `covers`.
Its messages name the procedure and where to add the row (`packages/server/src/assistant/rules/<group>.ts`, `docs/HOWTO.md` "Tell the assistant
about a new procedure"). It is **not** in `tools/checks/index.json` yet: two thirds of the rows are missing. TAS8S05 registers it. Fixtures
stay cheap, because each case folder is one process: `tools/checks/fixtures/assistant-actions/rows/` breaks **every** rule above at once, with one plain fake contract (objects with `~orpc.meta`, no
import of zod or oRPC, as `quota-sites` has), and its `expect.txt` is the whole sorted report, one line per rule and variant (grant with `change`, grant with `spend`, `spend` without grant, missing effect, public scope, lazy access, a tenth `write` row, `covers` on another row); `no-rules/` has no rules
folder. Later cases import the same fake contract file.

**`docs/HOWTO.md`**: new section "Tell the assistant about a new procedure" (row, class, title, grounds, the commands).

## The classes (design D4) and the rows of this step

| Class | Meaning | Asking on | Asking off |
| --- | --- | --- | --- |
| `read` | only reads | runs | runs |
| `write` | saves something inside the workspace that can be seen and changed back | asks | runs only with a permit and when nothing reacts to the save, else asks |
| `always` | deletes, sends, publishes, speaks in the user's name, concerns access, money, or everybody | asks | asks |
| `never` | not offered; the assistant opens the right page instead | refused | refused |

When in doubt the stricter class. `never` is above `always`.

| Group | Rows |
| --- | --- |
| records | `read`: list, get, totals (`overflow`), labels, computed, search, history, importStatus, uniqueStatus. `write`: create, update (`command`). `always`: remove (`command`), importCancel, uniqueRecheck. `never`: exportCsv, importCsv, importStart (mass data in one call) |
| comments | `read`: list. `always`: create, edit, remove (it speaks in the user's name) |
| workflows | `read`: check, list, runGet, runs. `always`: start, cancel, retry |
| approvals | `read`: get, list. `always`: decide |

- `about`: one English line for a model: what it does and when to use it, at most 160 characters, no ids, no promise.
- `repeat` (write, always): `command` when the input has a `commandId` (then the same id returns the first result); `safe`
  when running it twice gives the same state; else `once`.
- `grounds` (read): which record ids the output holds, by record type id. Look at the output schema in
  `packages/api-contract/src/contract/<group>.ts` and at the handler. `'none'` when it can hold no record id and no record's
  value; `'overflow'` when it holds records' values without naming every record they come from (totals, a rendered page).
  Use the helpers of `rules/grounds.ts`. TAS8S07a runs every row against data and fails for an id the row did not name.
- `never` has `why` (one line, the reason below) and `page` where a page exists. Pages are route paths of
  `apps/client/src/router.tsx`: `/builder`, `/billing`, `/settings/members`, `/settings/staff-access`, `/settings/navigation`,
  `/settings/design`, `/settings/organisation`, `/settings/groups`, `/settings/domain`, `/settings/device`, `/settings/email`,
  `/settings/connections`.
- A title for every row that is not `never`: `assistant.actions.<path>` in English, an infinitive ("Create a record"), in
  `packages/server/src/assistant/locales/en.json` and the same in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.

## Read

- `packages/api-contract/src/meta.ts`, `src/json.ts`, `src/contract/{records,comments,workflows,approvals}.ts`; the matching files of `packages/server/src/procedures/`
- `tools/checks/quota-sites.mjs` with its fixtures, `tools/checks/lib.mjs`, `docs/HOWTO.md` "Add a check"
- `packages/server/src/print/text.ts`, `packages/server/src/emails/text.ts`; `packages/i18n/test/i18n.test.ts` lines 15 to 60

## Rules

- Builder rule 14 (`autobuild/RULES.md`): before writing a generic piece, look for an installed package, then
  the npm registry, then GitHub. Only MIT, MIT-0, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL code (MPL-2.0
  for development tools). A copied file gets its row in `THIRD_PARTY.md`; nothing from n8n or the projects of
  `docs/SPEC.md` section 4. One short search; the report says what was looked at and what was used.
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/**`, `packages/server/test/assistant/{rules,texts}.test.ts`, `tools/checks/assistant-actions.mjs`, its fixtures,
  the catalogs, `packages/i18n/test/i18n.test.ts` (one name), `docs/HOWTO.md` (one section)

## Do not change

- `packages/api-contract/**` (the public contract and `ProcedureMeta` stay as they are), `tools/checks/index.json`, frozen files.

## Done when

- `node tools/checks/assistant-actions.mjs . --only-groups=records,comments,workflows,approvals` exits 0
- the same command without `--only-groups` exits 1 and lists only missing rows
- both fixtures fail with their `expect.txt` text (the gate loops over them)
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes: `rules.test.ts` (a path defined twice throws; every `page` is a
  route of the router file; `about` and `why` within their lengths), `texts.test.ts` (both catalogs equal; a title for every row that is not `never`)
- `docs/HOWTO.md` has the section, the closed list of `write` rows included
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S03.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S03.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Check each class against the table and the handler, not only the name; that the check cannot be passed by a `rules/<group>.ts` that no index imports; that every
rule has its line in the expected report; that the types fit design 4.1 (the second argument of `grounds` is this plan's addition: some outputs, such as
`records.labels`, name no type).

## Out of scope

- The other groups (TAS8S04, S05); cards (S07b); `covers` (S08b), reactions (S08d); running anything (S06).
