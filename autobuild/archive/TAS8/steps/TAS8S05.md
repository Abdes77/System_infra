# TAS8S05 · Rows, second half: `limits` to `workflowHooks`; the check goes live

## Outcome

Every procedure of the 21 contract groups below has its row; then all 223 procedures of the contract have one, and `assistant-actions` joins `pnpm check`, so a new
procedure without a row fails from now on. TAS8S03 built the types, the registry, the check and the first rows; TAS8S04 the first half. Copy
their form exactly: `packages/server/src/assistant/rules/<group>.ts` with `defineRules`, one import line in `rules/index.ts`, titles in the two catalogs.

## The classes (design D4)

| Class | Meaning | Asking on | Asking off |
| --- | --- | --- | --- |
| `read` | only reads | runs | runs |
| `write` | saves something inside the workspace that can be seen and changed back | asks | runs only with a permit and when nothing reacts to the save, else asks |
| `always` | deletes, sends, publishes, speaks in the user's name, concerns access, money, or everybody | asks | asks |
| `never` | not offered; the assistant opens the right page instead | refused | refused |

When in doubt the stricter class. `never` is above `always`. The table is settled; the builder decides only `about`, `words`, `repeat`, `grounds`, titles.

| Group | `read` | `write` | `always` | `never` (reason) |
| --- | --- | --- | --- | --- |
| limits | status | | | |
| me | get | | | |
| members | list | | invite, remove, revokeInvitation, setRoles | |
| money | context, currencies.list, entities.list, rates.list, rates.table | | currencies.set, entities.create, .setArchived, .setDefault, .update, rates.remove, rates.set | |
| notifications | defaultsGet, list, prefsGet | archive, markRead, prefsSet | defaultsSet, test (it sends) | |
| offline | devices, devicesAll, policy, settingsGet | | deviceRevoke, settingsSet, workingSetRemove, workingSetSet | enroll (gives a device a key; `/settings/device`) |
| org | groupsList, membershipGet, unitsList | | groupMembersSet, groupSave, membershipSet, unitSave | |
| people | list | | | |
| portalDomains | list | | remove, request, verify | |
| portalSettings | get | | set | |
| portalUsers | list | | disable, enable, invite, remove, resendInvitation, sessionsEnd, update | |
| print | emailPreview, outputGet, outputList, preview, templates | outputAttach, render | | outputDownload (a link that works by itself) |
| push | | | | subscribe, unsubscribe (belong to a device) |
| reports | | export | | |
| schedule | bookings.upcoming, settings.get, slots | | book, cancel, settings.bind, settings.set, calendly.connect, calendly.disconnect | |
| settings | module.get | | module.reset, module.set | |
| signin | | | | all seven (sign-in, sessions and their rules) |
| signup | | | | start, status, verify (sign-up) |
| staffAccess | list | | | |
| tenants | | | | handoff, mine (changing workspace) |
| workflowHooks | list | | remove | create, rotate (return a secret) |

- `about`: one English line for a model: what it does and when to use it, at most 160 characters, no ids, no promise.
- `repeat` (write, always): `command` when the input has a `commandId` (then the same id returns the first result); `safe`
  when running it twice gives the same state; else `once`.
- `grounds` (read): which record ids the output holds, by record type id. Look at the output schema in
  `packages/api-contract/src/contract/<group>.ts` and at the handler. `'none'` when it can hold no record id and no record's
  value; `'overflow'` when it holds records' values without naming every record they come from (totals, a rendered page).
  Use the helpers of `rules/grounds.ts`. TAS8S07ar runs every row against data and fails for an id the row did not name.
- `never` has `why` (one line, the reason below) and `page` where a page exists. Pages are route paths of
  `apps/client/src/router.tsx`: `/builder`, `/billing`, `/settings/members`, `/settings/staff-access`, `/settings/navigation`,
  `/settings/design`, `/settings/organisation`, `/settings/groups`, `/settings/domain`, `/settings/device`, `/settings/email`,
  `/settings/connections`.
- A title for every row that is not `never`: `assistant.actions.<path>` in English, an infinitive ("Create a record"), in
  `packages/server/src/assistant/locales/en.json` and the same in `packages/i18n/locales/en.json`, then `pnpm i18n:test-language`.

`print.preview` and `print.emailPreview` render a record's values without naming every record: `overflow`. If a `read` output turns out to hold a secret or a
link that works by itself, the row is `never` with that reason; say so in the report.

Then register the check: `"assistant-actions"` in `tools/checks/index.json` right before `"selftest"`. `pnpm check:selftest` runs its fixtures from now on.

## Read

- `packages/server/src/assistant/rules/{types,registry,grounds,index,records,inbox}.ts`; `tools/checks/assistant-actions.mjs` (head comment)
- `packages/api-contract/src/contract/<group>.ts` of each group (`portal-users.ts` holds `portalSettings` and `portalUsers`); a handler in
  `packages/server/src/procedures/` only where the schema does not say which records an output holds
- `docs/HOWTO.md` "Tell the assistant about a new procedure", "Add a check"

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/rules/<group>.ts` of these groups, `rules/index.ts` (imports), `rules/grounds.ts` (a helper if needed), the catalogs
  (`packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json`, `ar-XB.json` by its command), `tools/checks/index.json` (one line)

## Do not change

- `rules/types.ts`, `rules/registry.ts`, the rows of TAS8S03 and S04, the check and its fixtures, `packages/api-contract/**`, every other check.

## Done when

- `node tools/checks/assistant-actions.mjs` exits 0 without options, and `tools/checks/index.json` names it (so `--only check` runs it and its fixtures)
- the time of `pnpm check:selftest`, run once on its own, stands in the report as a line `Selftest: <seconds> s`: at most 55 (its limit
  is 60; it took 43 to 49 before the track). Above that make this step's fixtures cheaper, never the limit larger
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes
- the report has one line per group: how many rows of each class (98 rows in this step, 223 in all when the contract is as it was on 23 December 2026)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S05.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S05.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Read every row of class `read` and `write` against its handler: a `read` that saves, sends or returns a secret; an `about` that would mislead a model;
`repeat: 'safe'` on something that is not; `grounds: 'none'` on an output that can hold a record or its value. Compare every class with the
table above. Prove that the check is live: take one row out, `pnpm check` fails and says where to add it; put it back.

## Out of scope

- Cards, running, reactions; the part of the check about readers of record events (TAS8S08dr).
