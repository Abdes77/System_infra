# TBLK4S04 · `device`, `email` and `schedule` are bound

## Outcome

Three modules that keep their settings in their own tables are declared: what the browser keeps on a device, the two addresses of the workspace's mail, and the meeting rules with the weekly hours. The values shown and written are exactly those of their procedures. Their pages of today do not change. (This step holds TBLK4S04 and S05 of the spec's outline: the same files, the same test.)

## Read

- autobuild/SPEC.md Q60.63; docs/design/part-60.md 4.6
- packages/settings-registry/src/bound.ts, test/bound.test.ts; packages/module-registry/src/settings/index.ts, src/catalogue-settings.ts (TBLK4S01)
- packages/api-contract/src/contract/{device,email,schedule}.ts (the settings procedures only), src/schemas/schedule.ts; packages/server/src/schedule/settings.ts; packages/server/src/email/senders.ts lines 85 to 100 (`plausibleAddress`)
- apps/client/src/views/settings/scheduling/model.ts lines 1 to 110 (why unknown members go back as they came); the texts those pages use: `device`, `email.settings`, `meetings.settings` in packages/i18n/locales/en.json
- packages/server/test/procedures/settings-module.test.ts (form of a test over procedures)

## Owns

- packages/module-registry/src/settings/{device,email,schedule}.ts and their lines in index.ts, src/catalogue.json (generated), test/bound-modules.test.ts (new)
- packages/server/test/settings-module/bound-modules.test.ts, packages/runtime/test/modules/bound-modules.test.tsx (new); docs/SETTINGS.md (generated)
- packages/server/test/isolation/part-60-bound-settings.test.ts and packages/permissions/test/matrix/part-60-bound-settings.test.ts (new; TBLK2 has other names of part 60 there), what the shared inputs of the two suites need
- texts that are missing (names of the modules under `shell:moduleSettings.modules`, labels no page has yet), ar-XB.json by its command; docs/DECISIONS.md

## Do not change

- any procedure, contract, table or page (packages/server/src, packages/api-contract/src, apps); docs/contracts/**, packages/*/test/contract/**; autobuild/steps/tblk4*

## Interfaces

Keys are lower case with underscores (`KEY_PATTERN`); `pick` and `input` translate, `write.paths` names the member.

| Module | Procedures | Page | Keys and fields |
| --- | --- | --- | --- |
| `device` | `device.settingsGet`, `.settingsSet` | `/settings/device` | `mode`: choice `device`, `memory`. The table has no version: `version: null` |
| `email` | `emailSettings.get`, `.set` | `/settings/email` | `reply_to`, `alert_email`: a text or nothing. Counts and the pause that `get` also answers are no settings |
| `schedule` | `schedule.settings.get`, `.set` | `/settings/scheduling` | `time_zone` (text, default `UTC`); `meeting_minutes` 10 to 480, `slot_step_minutes` 5 to 240, `buffer_before_minutes` and `buffer_after_minutes` 0 to 240, all in steps of 5; `min_lead_hours` 0 to 720; `max_days_ahead` 1 to 180; `max_per_day` 1 to 50 or nothing (no limit); `weekly`: an object of the seven days, each a list of at most four `{ open, close }` times |

- **A field never refuses what the procedure accepts.** Where the registry's own pattern is narrower than the server's rule (an e-mail address, a zone), take the plain text and let the server refuse; its refusal lands on the field through `write.paths`. Limits, steps and defaults are held equal to the contract's schema by a test, not by a comment.
- An empty address is null. What `emailSettings.set` gets is both addresses and `expectedVersion`; what `schedule.settings.set` gets is all rules and `expectedVersion`, with members this browser does not know as they were read, in the rules, in `weekly` and in a time span.
- Labels and helps are the keys the pages use today where they say the same; no text is written twice.
- `canEdit` is left to the grant of the writing procedure.
- Nothing is offered to workflows or the assistant; `packages/server/src/assistant/rules/{device,emailSettings,schedule}.ts` stay.

This puts six procedures on the list a browser may call by name. Each keeps its feature and its grant; check in the catalogue that they stand there as in the contract's `meta`.
- Attack cases, by the names the catalogue gives (read and write each): as another tenant (the answer is the caller's own, the write changes the caller's own row only), without the grant, without the feature, as a portal user, in a read-only support session, with an old version. Each gets the refusal the procedure gives when it is called by hand, and writes nothing.

## Done when

- packages/server/test/settings-module/bound-modules.test.ts, per module with 500 random documents the procedure can really answer (made as its own code makes them, not only by the output schema; seeded, so that a failure can be repeated): `pick` gives values each field accepts, `input` of the untouched values passes the contract's input schema and is the same document; limits, steps, options and defaults equal those of the contract
- packages/module-registry/test/bound-modules.test.ts: members of a newer server come back unchanged from `input`, in every place (without the contract's schema, whose objects are strict)
- packages/runtime/test/modules/bound-modules.test.tsx: each of the three drawn by the block `settings` over the real declarations and a stand-in for the procedures, saved without a change and after one: what is sent is what was read, but for the change; the 500 documents of each module go through `pick`, the block's field drafts and `input`, 20 of them drawn whole
- in the server's test, against the real procedures: written by hand, read through `pick`, saved unchanged: the row holds the same values; an old version answers `CONFLICT` (email, schedule) and writes nothing; a wrong address, a wrong zone, a close before its open and an overlap come back at their key and place
- the two suites of attack cases above; `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` are not run here, their folders are
- `moduleSettingsFor(ctx)` throws for each of the three
- `pnpm settings:docs`, `pnpm modules:catalogue` and `pnpm i18n:test-language` leave no change behind
- the gate's commands exit 0; a whole run follows the review

## Commands

While you build, run this step's own tests: `pnpm test <files>` (add `VITEST_MAX_WORKERS=2` beside anything else). `pg_ctlcluster 16 main start` first if PostgreSQL is down. Give long calls `timeout: 600000`; what takes over nine minutes: `bash autobuild/steps/tblk4.sh run <name> '<command>'`, the same call again while it answers 3.
Last, when every file is final: this step's tests once more, then `bash autobuild/steps/tblk4.sh static` (typecheck, lint, check). After the review one whole run covers every test of the repository, on GitHub or here, and the step does not end before it is green; a red one costs an hour, so `grep -rl` who imports or lists what you changed and run those first. **You do not run `pnpm verify`.**
Never together: two commands of the browser stack (`test:e2e`, `test:a11y`: ports and database), two that write `apps/client/dist` (`tblk4.sh shell`, `bundle:report`, `kpi:k6`). Never raise a limit, never skip, loosen or narrow a test or a check.
In the report a line named above (`Shell:` and the like) starts at the first column, without markup; also `Rule 14:` (what existing code was used or searched) and `NOT FROM BLOCKS:` (or none).
The repository is public: a fault you find in code `main` already has, in permissions, sign-in, isolation or money, gets only number, area and severity in a file; the way to it goes into your last message as `PRIVATE FINDING`.

## For the reviewer

You did not see the work. Is a field narrower than the procedure in a way a random document does not show (an address or a zone the server takes)? Do the six new names on the catalogue's list carry the feature and grant of the contract? Is a text there twice?
You never run the whole verify and never wait for one. If you are called because a whole run of this code was red (`.tmp/tblk4/whole.log`, or the jobs the track session names): repair its cause, prove it with the test that failed, and add it to the review report. If you changed a file: this step's tests, then `bash autobuild/steps/tblk4.sh static` until it passes.

## Out of scope

- `/settings/device`, `/settings/email`, `/settings/scheduling` as pages of blocks (TBLK8, TBLK9); `design` (TBLK9); a new field for zones (TBLK5).
