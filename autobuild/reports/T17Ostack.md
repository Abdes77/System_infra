# The stack of the closing line, track T17O

Branch `t17o-stack` in `/home/user/t17o-s03`, on `5448e51f49`. Nothing is pushed. This is the second making; the first is the local branch `t17o-stack-1` (a18dd73606). They differ in `part-03.test.ts`, `inbox.test.ts` and two lines of DECISIONS (T17OS07a, T17OS10): the reason about 200 passes was outdated since main 6a237231cf. No test, no database command, no K1, K2, `pnpm check` or `pnpm verify` ran: every test of the stack is unproven on this base.

| Commit | Subject | Files |
| --- | --- | --- |
| 27259daf96 | T17O closing line: the check of personal tables knows the folder purchasing | 3 |
| 2de607ef20 | T17OS07a: Calculation, the contract group and the recalculation job (closing line) | 36 |
| ce32e46106 | T17O closing line: the isolation cases of a procedure prepare a swapped call and name its refusal | 3 |
| e39cc37cef | T17OS08: Placing, closing and cancelling an order (closing line) | 25 |
| 71f6f219bb | T17OS10: Goods receipts: from an order, posting, reversing (closing line) | 34 |
| ec1ab39017 | T17OS11: Consistency, concurrency and latency (KP2 to KP4), the hook member, the upgrade test (closing line) | 17 |
| 1c733ba0b3 | T17OS14: Isolation cases (K1) and permission matrix (K2) of purchasing (closing line) | 7 |
| 006a0d4903 | T17OS17: The whole flow through the API, rule 10, and hardening (closing line) | 24 |

## One check of plan.json is red, and no code of ours should cure it

T17OS14 asks for the four titles `part 17 K2 case 1:` to `case 4:` in `packages/permissions/test/matrix/part-17.test.ts`. Case 1 is in `part-17-procedures.test.ts` since the repair of its review (S9, two files so that two workers share them). So the check fails for case 1, on the building line as well. The tests exist; the check looks in one file only. I did not put the words into a comment to pass it. The plan's check should look in `part-17*.test.ts` (yours: the plan is guarded).

## Commits of their own

- 27259daf96: `purchasing` joins `ACCESS_CODE` of `tools/checks/personal-tables.mjs` and both folder lists of its test. `tools/checks` is protected in every step.
- ce32e46106: `procedure-cases.ts` (protected in every step) with `swapRefusal` and `prepareSwapped` in `isolation-inputs/types.ts`, which the inputs of T17OS08 and T17OS10 use.

## Per step: conflicts and adjustments

Conflicts were only in `docs/DECISIONS.md`, `docs/contracts/permissions.md`, `docs/THREAT_MODEL.md`, the hash manifest, and three files main already has in its own form (`packages/db/src/testing.ts`, `packages/db/test/hold-lock.test.ts`, `packages/server/src/testing.ts`: this base's form is kept).

- **T17OS07a**: `countLines` is in `orders.ts` here, for the job needs it (it came with T17OS08 before); its DECISIONS line says so. Contract: thirteen entries.
- **T17OS08**: fourteen entries.
- **T17OS10**: fifteen entries, and the words of its repairs in 6.2 and 4.2. The two CONTRACT lines for `permissions.md` are one. Taken from later: the label `expectedLines` (i18n and the assistant's catalog), the app without a kept role in `receipt-refusals.test.ts`, the copied rule in `adminWithout`.
- **T17OS11**: `purchasing-upgrade.test.ts` makes its features itself, as T15I's `invoicing-upgrade.test.ts` does. The comment of `AGAIN_MAX` in `concurrency.test.ts` says what T15IS17a changed. The comment on `hidden_field` in `packages/blocks/src/hooks.ts` came with T17Ohidden, but that folder is protected in T17OS17: it stands here, and is wholly true only from T17OS17 on.
- **T17OS14**: the matrix asserts what the code of this commit does; the hidden state comes in T17OS17. Taken from later, set-up only: what a refusal leaves is counted anew after each change of roles (`leavesNothing`), and `records.formulas` and `access.rules` are on for case 3. Taken out here: the removal with `version + 7` that wanted `document_posted`; since T15IS17a it is `CONFLICT`. The removal with the right version stays exact. `leftIn` of T17OS11 is unchanged, `asOwner` keeps the database of a tenant.
- **T17OS17**: with all of T17Ohidden (its two lines and its CONTRACT line in DECISIONS). `docs/THREAT_MODEL.md`: both sides' sections stay, ours is last. TPO-1 now says that a write to a placed order is refused with `document_posted`, or `CONFLICT` for a version that is not the stored one. One row of ours in `autobuild/UI_DEFERRED.md`.

Not brought over, yours: reports, reviews, `FINDINGS.md`, `HANDOVER_T17O.md`, `saved-t17o`, `stack-check-t17o`, the 88 changed lines of `autobuild/steps/t17o-checks.mjs`, and our one row (T17Ohidden, review) of `autobuild/FABLE_OWED.md`.

Compared with the building line at the end: in the code and tests of purchasing only the two adjustments of T17OS11 differ. In shared files no line this track added is missing, but for the three files of main named above, the joined 6.2 and TPO-1. `operational-lines.test.ts` and `crm-financial-tags.test.ts` are as on 5448e51f4.

## permissions.md 6.2: is the joined text true of both codes?

By reading: yes. T15I's words are whole and in their place. They say that a refusal that rests on a value hidden from the poster says only `hidden_field`; `forPoster` does that and more: with the invoice's `status` hidden it hides every `VALIDATION`, conflict and `FORBIDDEN` inside the call, and `FORBIDDEN` stays for who has `post` nowhere. Our sentences speak of orders and receipts only. Both codes hide every refusal once `status` is hidden, what is said of the command id too. Ours goes further only because a receipt has two states, its own and that of its order: where one is hidden and the rule of `post` names a hidden field, all is hidden.

## T15IS17a and our expectations

- `place`, `close` and `receipts.test.ts`, saves beside a command: take `CONFLICT` or `document_posted`. Hold.
- `recalc.test.ts` (`document_parent`) and `flow.test.ts` (reads the version just before): hold.
- `concurrency.test.ts`: a removal with an older version is `CONFLICT` now and is sent again, at most 10 times. By reading about 4 to 5 are needed; only a run can say.
- `part-17.test.ts` case 2: corrected, see T17OS14.
- No test of ours uses `invoicing.documents.calculate` or a figure that `service_place` changes.

## What ran

- On each commit: the hashes of the 54 frozen files, the last heading of DECISIONS, the last CONTRACT line of each contract file against the manifest, the protect list of the step, the static checks of `tools/checks/index.json` one by one, and `tsc` of the touched packages: all green. Not among them: `selftest`, `deploy-build`, `migrations`, `licences`, `markers`, `script-sandbox`. For T17OS08, T17OS10, T17OS11, T17OS14 and T17OS17 the static checks and `tsc` ran on the staged state just before its commit; afterwards only one CONTRACT line of T17OS10 changed.
- The greps of plan.json that do not read a report: green, but for the one above. The checks `ready`, `verified` and those of report lines were not run: they need the reports.
- `node tools/checks/findings.mjs --closed T17OS17`: ok, with the FINDINGS.md of this base.
- On the last commit: `pnpm typecheck` 63 of 63, `pnpm lint` exit 0 (62 warnings; the one in a file of ours, the unused import `Values` in `packages/blocks/src/hooks.ts`, is older than the stack).
- The changed tests were type-checked too: two errors in `packages/server/test/isolation-jobs/purchasing.ts` line 34 (`get` may answer null), the same on the building line. No package's `tsc` reads that file.

## To run, by commit, likeliest red first

- **27259daf96**: `tools/checks/test/personal-tables.test.ts`.
- **2de607ef20**: `packages/server/test/isolation/{jobs,part-03,inbox}.test.ts` (the job answers every record event; `part-03` and `inbox` are the files of 5448e51f4 again, with one call of `runJobsUntilIdle` for each tenant), `packages/server/test/billing-stage/matrix.test.ts`, `packages/server/test/purchasing`, `packages/server/test/assistant/{rules,grounds,reactions}.test.ts`, `packages/server/test/isolation/{procedures,procedures-2,procedures-valid}.test.ts`, `packages/api-contract`, `packages/i18n/test/i18n.test.ts`, `packages/permissions/test/contract`.
- **ce32e46106**: `packages/server/test/isolation/{procedures,procedures-2,procedures-valid}.test.ts`.
- **e39cc37cef**: the same three, `packages/server/test/purchasing/{place,place-stock,close}.test.ts`, `packages/server/test/assistant/{card,run}.test.ts`, `packages/api-contract/test/purchasing-schemas.test.ts`, `packages/permissions/test/contract`, `packages/i18n/test/i18n.test.ts`.
- **71f6f219bb**: `packages/server/test/purchasing/{receipts,receipt-refusals,receipt-stock,no-stock,rules,close,place}.test.ts`, and all of the line above; `packages/api-contract` also for `openapi/v1.json`.
- **ec1ab39017**: `packages/server/test/purchasing/concurrency.test.ts` (removals sent again, see above), `post-latency.slow.test.ts` (`ERP_SLOW_TESTS=1`; its time on a busy machine), `consistency.test.ts`, `packages/server-admin/test/{purchasing-upgrade,crm-upgrade}.test.ts`, `packages/runtime`, `packages/blocks/test/purchasing`, and the users of `packages/server/test/support/statements.ts`.
- **1c733ba0b3**: `packages/permissions/test/matrix/part-17.test.ts` (case 4 in this in-between form never ran anywhere), `part-17-procedures.test.ts`, `packages/server/test/isolation/part-17.test.ts`; K1, K2.
- **006a0d4903**: `packages/permissions/test/matrix` (`actions-oracle.ts` serves T15I's matrix too), `packages/server/test/purchasing`, `packages/server/test/purchasing/posting-limit.slow.test.ts` (`ERP_SLOW_TESTS=1`), `packages/server-admin/test/lifecycle/purchasing-documents.test.ts`, `packages/server/test/crm-template.test.ts`, `packages/db/test/documents`; K1, K2, then `pnpm verify`.

`tools/test/count-baseline.json` and `shard-durations.json` are protected and not changed. The case in our tests that counts two statements for each event changes when the outbox writes one.

## For T15I

1. The folder `invoicing` is not in `ACCESS_CODE` of `tools/checks/personal-tables.mjs`, though its code decides what a caller is told and given, as ours does.
2. `docs/contracts/permissions.md` 6.2 does not say what their code does since T15IS17 and T15IS17a: with a hidden `status`, a wrong version and a right missing on this invoice are `hidden_field` too, and `already_voided` of a payment is told only where the right to pay goes by nothing hidden. Nothing in it is false; the frozen text says less than the code.
