STATUS: DONE

# TAS8: second merge of main (b0f3c081f) into claude/final-build-tas8-f

Merge base b069e2035, ours 9ccd8b9ac. All 13 conflicts are resolved and everything is staged; nothing is committed.

## What a reviewer should look at first

1. `packages/server/src/middleware/procedure-errors.ts` (`busyRefusal`) and `failure()` in `packages/server/src/assistant/run.ts`: main's one change in the middleware, now asked by both doors.
2. `packages/server/src/assistant/names.ts`: `entity` reads `money.context` instead of `money.entities.list`; `registration` is new.
3. The classes marked "judgement" below: `finance.vat.check`, `finance.vat.history`, `inbox.conversations.replyOptions`.
4. `findRegistration` in `packages/server/src/finance/registrations.ts`: main's file, `registrationOf` split so that the card can read one registration.

## Middleware

Main changed one file of `packages/server/src/middleware`.

| Change of main | Where it is now |
| --- | --- |
| `procedure-errors.ts`: a save that ran out of time waiting for the workspace's locks (`isWriteHeldUp`) is `TENANT_BUSY`, 5 seconds, not reported | the same file, same place in the order (after `TENANT_MOVING`, before the report); the two lines are the function `busyRefusal`, which `runAction` asks as well |

No check of stage, feature, grant or quota changed place, so `gate.ts` is unchanged. In `limits/quota.ts`, which the gate calls, main gave a reading of the usage a time limit and shared it between callers; merged without a conflict. The new ceiling `portal.users` is judged in the handler of `portalUsers.invite`, so it holds for both doors.

## The other conflicts

- `tenant-tables.ts` and its test: both sides' tables. The counts are those of the merged list: 58 restore, 66 keep in all, 64 without T06A's two. Main had classified its three tax tables.
- `features.ts`, `contract.test.ts`, `client-role.extras.json`, `platform-api.ts`, `i18n.test.ts`, both catalogs, `DECISIONS.md`, `KPI_LOG.md`: both sides. `ar-XB.json` is generated again.
- `tools/contract-frozen.json`: main's hashes, and the track's for `permissions.md`, which main did not touch. `pnpm contract:record` answered "nothing to record": both sides changed no frozen file in common, so there is no merge record line.
- `autobuild/kpi.json`: main's readings; KAS1, KAS2 and KTAS8F measured again. `docs/acceptance/suites.json` equals main's.
- Findings: main did not change `docs/security`, so no number moved.

## Rule rows added (10)

The closed list of nine `write` rows is unchanged. 305 procedures have a row.

| Procedure | Class | Why |
| --- | --- | --- |
| `finance.tax.codes.list` | read, none | the pack's codes and rates |
| `finance.tax.settings.get` | read, none | codes only |
| `finance.tax.registrations.list` | read, none | no record in it; behind a grant, so its answer is `overflow` when it runs |
| `finance.tax.settings.set` | always, safe | money; the version guards a second call |
| `finance.tax.registrations.create` | always, safe | money; one per country, region and kind |
| `finance.tax.registrations.update` | always, safe | money; the version guards a second call |
| `finance.tax.registrations.remove` | always, safe | deletes |
| `finance.vat.check` | always, once (judgement) | asks the EU's service in the workspace's name; each call counts against the day, and one without an answer is not stored |
| `finance.vat.history` | read, overflow (judgement) | whose number it is can stand in a record |
| `inbox.conversations.replyOptions` | read, overflow (judgement) | the end of the window and of a hold are times of messages; the output does not name the conversation |

Main's other new procedures (`intakeProfiles.*`) belong to the staff contract, which the assistant does not offer.

Existing rows read again where main changed the handler: `portalUsers.invite` (new refusal, stays `always`), `limits.status` (two more counts, `none` holds), `money.packs.apply` (now also writes the tax settings, stays `always`, `safe`), `schedule.settings.set` (keeps what it cannot read), `inbox.messages.list` and `inbox.leads.timeline` (`senderProven`, `overflow` holds), `audit.list` (`never`). The record store's `list` and `get` changed how they page; they still only read. No `read` or `write` row gained a save, a send or a spend.

On the card, null says "all" (every code), "the default of the country pack" or "unlimited" (no last day).

## Reactions

None added. Main brought no reader of record events and no job that polls saved records: no new `onEvent`, `outboxHandlers` key or schedule in its code, and `finance.tax.changed`, `finance.vat.asked` and `finance.vat.checked` have no reader. The check agrees: 14 files, as listed.

## Tests changed

- `run.test.ts`: a save held up by the real lock answers the same through both doors, is not reported, and goes through once the lock is free.
- `card.test.ts`: the words for null; a registration by its name, hidden for another tenant's and for a member without the grant; an entity shown to that member.
- `rules.test.ts`: the new rows in the lists of `overflow`, `none` and `once`.
- `grounds.test.ts`: versions are read again before each `prepare`, because several now change the same entity; a seed for the VAT history; `EMPTY` names three lists that are rightly empty.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | on the final tree |
| `pnpm test packages/server/test/assistant packages/server/test/isolation packages/server/test/request-path packages/server-admin/test/assistant-switch.test.ts` | 0 | 120 files, 5515 tests |
| `pnpm test` of api-contract, api-contract-admin, config, db, i18n, server-admin, and server's billing-stage, billing, finance, packs, limits, procedures, money, inbox, portal, front-door, api-keys, network, routes, permissions, schedule, workflows, ai | 0 | 752 files passed, 3 skipped; 13962 tests passed, 11 skipped |
| `pnpm test tools/checks tools/contract tools/kpi` | 0 | 60 files, 1364 tests |
| `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate` | 0 | KTAS8F 1.801 ms, KAS2 0 of 12000 differ, KAS1 8752 of 8752 |
| `node tools/checks/findings.mjs --schema`, `--closed TAS8S11r` | 0, 0 | `--report --write` changed nothing |
| `git diff --name-only --diff-filter=U` | 0 | empty |

No test was red at the end, so nothing had to be compared with main. The full `pnpm verify` and the browser suites were not run. I did not look into which tests the 11 skipped ones are.

While the second test run was going, another process on this machine ran tests from a copy of the tree in the shared scratch folder. It was not mine and I left it alone.

## Deviations

- `names.ts`: the change of `entity` goes beyond the conflict. Main lets a member without the grant `customize` check a VAT number for an entity, and that card would have been hidden.

## Skipped

None.
