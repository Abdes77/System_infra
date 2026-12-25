# TAS8S09r · The user's switch and the stop for all

(Built after TAS8S05 and before TAS8S06r, because `runAction` asks the mode.)

## Outcome

1. **A user's own switch.** Contract group `assistant` (`packages/api-contract/src/contract/assistant.ts`), feature `assistant.core`, scope `tenant`, no grant:
   `assistant.settingsGet` (effect `read`) gives `{ askBeforeSaving: boolean; speakAnswers: boolean }`, without a row the defaults `true` and `false`;
   `assistant.settingsSet({ askBeforeSaving?, speakAnswers? })` (effect `change`, a strict object with at least one member) gives the same object after the change.
   Only the caller's own row (`t.user.id`; no user id in any input), through `commitChange` (action and event topic `assistant.settings`, object kind `assistant_settings`, detail: the booleans it changed; nothing when nothing changes). Two sets at once keep both members (`insert … on conflict do update` of only the given columns). A support session
   (`t.actor.staffId`) and a preview are refused `FORBIDDEN` on `settingsSet`: nobody switches another person's asking off.
2. **Both are class `never`** in `packages/server/src/assistant/rules/assistant.ts` (why: "The assistant cannot change its own switch").
3. **The stop for all.** `assistantMode(now?: number): Promise<'on' | 'ask_always' | 'read_only' | 'off'>` in `packages/server/src/assistant/mode.ts`: `platformApi().assistant_mode()` (TAS8S02r), cached 5 s per process, one read at a time. When the read fails: the last known value for at most 5 minutes since it was read, then `off`; never read before: `off`; an unknown word: `off`.
   It never throws and does nothing at start-up, so no app is kept from starting. A change by staff therefore reaches every process within 10 s. Clock and reader are injectable for tests. The file imports nothing else of `assistant/`.
4. **Staff procedures** in the staff packages only: `assistantSwitch.get` gives `{ mode, reason, setBy, setAt }`; `assistantSwitch.set({ mode, reason })` (reason 3 to 500 characters, trimmed) updates the one row of `platform.assistant_switch`, inserting it when it is missing, in one transaction with its `platform.staff_audit` row, which holds mode and reason.
   Both need the existing staff permission `jobs.manage`. Model: `packages/server-admin/src/procedures/design.ts`. `assistantSwitch.get` joins `READ_ONLY_PROCEDURES` of `packages/server-admin/src/audit.ts`.

Around them: the contract's index and the handlers' index; case inputs in `packages/server/test/isolation-inputs/assistant.ts`; `assistant.settingsGet` in the list of reads of `packages/server/test/billing-stage/matrix.test.ts`; a row `assistant` (feature `assistant.core`) with both names in the procedure table of `docs/ARCHITECTURE.md` section 10, which
`packages/api-contract/test/contract.test.ts` compares with the contract; one line for the staff screen in `autobuild/UI_DEFERRED.md`: `| TAS8 | TAS8S09r | Staff: show and change the mode with a reason | assistantSwitch.get, assistantSwitch.set |`. No screen and no browser test is built.

## Read

- `packages/server/src/procedures/notifications.ts` (`prefsSet`), `packages/server/src/procedures/preview-guard.ts`, `packages/server/src/procedures/device.ts` (a small group); `docs/ARCHITECTURE.md` lines 2245 to 2300
- `packages/server-admin/src/procedures/{design,index,base}.ts`, `packages/server-admin/src/audit.ts` lines 1 to 70, `packages/api-contract-admin/src/contract.ts` lines 850 to 870 (`jobs.manage`)
- `packages/db/migrations/tenant/4600_assistant_settings.sql`, `packages/db/migrations/platform/4601_assistant_switch.sql`; `packages/server/src/assistant/rules/{index,settings}.ts`
- `docs/HOWTO.md` "Set `effect` on a new procedure", "Tell the assistant about a new procedure"

## Rules

- A write of tenant data only through `commitChange`; the tenant only from the request; staff-only code only in the four staff packages.
- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- the files named above; `packages/server/src/procedures/assistant.ts`, `packages/server-admin/src/procedures/assistant-switch.ts`, `packages/server/test/procedures/assistant.test.ts`, `packages/server/test/assistant/mode.test.ts`,
  `packages/server-admin/test/assistant-switch.test.ts`

## Do not change

- Frozen files; the two migrations (a mistake there is repaired by an additive `4602` or `4603`); `apps/**`.

## Tests to write

- Settings: defaults without a row; set one member keeps the other; the colleague's and the other tenant's row are untouched and unread; feature off is `NOT_FOUND`; stage `restricted` refuses the set; an empty input and an unknown member (`userId`) are refused; support session and preview are refused; the audit row and the event exist once; the same value again writes nothing; two sets at once keep both.
- Mode, with an injected clock: 4.9 s and 5 s; ten calls at once make one read; a failed read at 4 min 59 s and at 5 min; no value ever; an unknown word; a recovered read is used at once.
- Staff: `support` role without `jobs.manage` refused, with no audit row; the change is in the table, in `assistantMode()` after the cache and in the audit with its reason; a missing row is written again; a reason of 2 or 501 characters refused. The shared switch row is put back to `on` after every case, also after a failure.

## Done when

- `pnpm test packages/server/test/procedures/assistant.test.ts packages/server/test/assistant packages/server-admin/test/assistant-switch.test.ts` passes
- `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/billing-stage/matrix.test.ts packages/api-contract/test` passes
- `pnpm kpi:k1 --gate` passes; its seconds stand in the report as a line `K1: <seconds> s`, and beside it the seconds of the cases this step added
  (from the JSON report of the suite): at most 10 s together. There is no ceiling on the whole run in this step: the unchanged code takes 250 to 364 s
  on this machine (reports/TAS8S02.md), so the whole time says nothing about the step. The 240 s of the `kpi:k1` suite in `tools/accept` is not touched. Its detail counts the two new procedures
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S09r.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

**Read the change without the build's own reports:** add `-- . ':!autobuild'` to the `git diff` of your prompt (first with `--stat`). The plain diff shows the builder's report before you have formed your own findings. Open the report only afterwards.

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S09r.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
This changes permissions. Look for any way to write another user's row (input, support session, preview, a race on the first insert), for a way a tenant's code reaches the staff's switch, for a failure that leaves the mode at `on` for longer than 5 minutes, and for a start-up that now depends on the database or a variable.

## Out of scope

- Asking the mode before an action (TAS8S06r) or before a step of a turn (TAS1); the screens; the runbook (TAS8S12r).
