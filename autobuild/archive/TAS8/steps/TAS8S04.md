# TAS8S04 · Rows, first half: `ai` to `knowledge`

## Outcome

Every procedure of the 20 contract groups below has its row, so the assistant's list of actions is right for them. TAS8S03 built the types, the
registry, the check and four example groups; copy their form exactly: `packages/server/src/assistant/rules/<group>.ts` with `defineRules`, one
import line in `rules/index.ts`, titles in the two catalogs.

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
| ai, aiBuilder | | | | ask, propose (the assistant itself) |
| billing | plans, preview, status | | | change, checkout, portal (paying for the subscription; page `/billing`) |
| branding | | | | get (not of scope `tenant`) |
| builder | versions | | draftApply, draftDiscard, publish, rollback | draftGet (the whole draft and its layers in one call), themeUpload (takes the bytes of a file); `/builder` |
| changes | | | | since (mass data; lazy access) |
| config | | | | resolved (the whole configuration in one call) |
| connections | calls, list, types, oauth.status | | test, remove | create, update (take a secret), oauth.start (gives a link that works by itself); `/settings/connections` |
| design | settingsGet | | settingsSet | |
| device | | | | open (returns a key), settingsGet, settingsSet; `/settings/device` |
| domains | list | | remove, request, verify | |
| emailDomains | list | | add, check, remove | |
| emailLog | list | | | |
| emailSenders | list | | create, remove, update | |
| emailSettings | get | | sendTest, set | |
| emailSuppressions | check | | remove | |
| files | info, pending | | | download, uploadStart, uploadComplete (self-working links, bytes) |
| formulas | check, functions, plans, status | | retry | |
| inbox | ai.settings.get, channels.list, conversations.get, conversations.list, leads.list, leads.timeline, messages.list, settings.get | leads.markRead | ai.settings.set, channels.remove, channels.test, conversations.assign, .release, .setStatus, .takeOver, messages.approveDraft, .discardDraft, .retry, .send, settings.bind, test.receive | channels.create, channels.update (take a secret) |
| knowledge | items.list, search, sources.list | | items.archive, .create, .pin, .update, sources.add, .crawl, .remove | |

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

If a `read` output turns out to hold a secret or a link that works by itself, the row is `never` with that reason; say so in the report.

## Read

- `packages/server/src/assistant/rules/{types,registry,grounds,index,records,comments,workflows,approvals}.ts`
- `packages/api-contract/src/contract/<group>.ts` of each group (`email.ts` holds the five email groups, `ai-builder.ts` `aiBuilder`); a handler in
  `packages/server/src/procedures/` only where the schema does not say which records an output holds
- `docs/HOWTO.md` "Tell the assistant about a new procedure"

## Rules

- Builder rule 15 (`autobuild/RULES.md`): reuse what this repository has, never a second copy; the report
  names what was reused. Never edit `autobuild/RULES.md`, the plan or a brief; no commit.

## Owns

- `packages/server/src/assistant/rules/<group>.ts` of these groups, `rules/index.ts` (imports), `rules/grounds.ts` (a helper if needed), the catalogs
  (`packages/server/src/assistant/locales/en.json`, `packages/i18n/locales/en.json`, `ar-XB.json` by its command)

## Do not change

- `rules/types.ts`, `rules/registry.ts`, the rows of TAS8S03, the check and its fixtures, `tools/checks/index.json`, `packages/api-contract/**`.

## Done when

- `node tools/checks/assistant-actions.mjs . --only-groups=ai,aiBuilder,billing,branding,builder,changes,config,connections,design,device,domains,emailDomains,emailLog,emailSenders,emailSettings,emailSuppressions,files,formulas,inbox,knowledge` exits 0
- `pnpm test packages/server/test/assistant packages/i18n/test/i18n.test.ts` passes
- the report has one line per group: how many rows of each class (94 rows in all when the contract is as it was on 23 December 2026)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`check` includes the self-test of the checks)
- then, once, when everything above passes: one full `pnpm verify` to its end, exit 0. It takes about 20 to 27 minutes: start it
  in the background with its output in `.tmp/verify-TAS8S04.log`, wait with single commands of at most 9 minutes, print only its
  last lines. The report holds, at the start of a line, `Verify: exit 0 in <seconds> s`; the gate reads that line and runs
  the three phases, not the full command

## For the reviewer

The reviewer is an agent that did not see the work: form your own findings before you read
`autobuild/reports/TAS8S04.md`. Repair what you find here, each with a test that fails without the repair. Run this step's
commands and the three `--only` phases; **no full `pnpm verify`, unless you changed product code (then once)**. This replaces the
sentence of your prompt about keeping `pnpm verify` passing, and reviewer rule 4 where it asks for the verify command.
Read every row of class `read` and `write` against its handler: a `read` that saves, sends or returns a secret; an `about` that would mislead a
model; `repeat: 'safe'` on something that is not; `grounds: 'none'` on an output that can hold a record or its value. Compare every class with the table above.

## Out of scope

- The groups of TAS8S05; registering the check; cards.
