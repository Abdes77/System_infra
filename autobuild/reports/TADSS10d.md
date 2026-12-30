STATUS: DONE

Verify: exit 0 in 5385 s (3383 test files, 148528 tests)

Run by the session on databases made anew, on this step's code with `main` 79c123d8e2 and d4d0c906cd merged in; two earlier starts were stopped red on tests of `main` (TADS-F16; `revenue/deletion.test.ts`).

Size: about 470 changed lines of code + about 1,570 of tests and attack cases (without the count baseline)

## Done when

All commands ran on the final code. `node autobuild/steps/tads-checks.mjs tests` with owned, lead-task-port, named-ids, context and linear: 5 files, 241 tests, all passed.

- **The attack cases of order 456, each with a managed and a connected account**: `lead-task-port.test.ts` runs A2-26 (another tenant), A2-27 (another account), A2-28 (another form, two forms, no form), A2-29 (never held, forgotten since), A2-30 (from another call's answer), A2-31 (no port, a port that throws or gives another answer). In A2-26 the finished request for the file also goes through `checkAccount`: refused with a foreign task and with `[]`.
- **The same text under every other kind: refused**: A2-32 in `owned.test.ts`, one test for each of the 19 kinds, stored and `recorded` as all the others.
- **At all five platforms a tie and a picture/ad swapped: refused by the source and by `idsOfInput`**: A2-33 and A2-34, five platforms each. A2-33 also shows that LinkedIn's door alone lets the swapped tie through.
- **The list cannot fall behind**: `named-ids.test.ts` gives the recorded requests of the five wires' fixtures to `named()` (floors in the test: Google 200, Meta 80, Microsoft 120, TikTok 70, LinkedIn 60) and wants a kind for each object and identity, by member and by the operation's input. `MEMBERS` is read as text: fewer than 60 names fail, and a planted member is missed at Google, Meta, TikTok and LinkedIn (not planted at Microsoft). Left out by name, each with a test of its own or a reason in the file: calls of our manager; Microsoft's `listAccounts` (discovery alone sends it; the tenant's door refuses it); one Microsoft fixture that names a product.
- **`call_to_action` of another tenant and of another account: refused; none stored: no**: A2-35. The table refuses the kind until 4198, so in the test a stored `lead` stands for it: the real statement runs, and a wrapper changes only the kind's word on its way in and out. It is not a test on a real `call_to_action` row.
- **Every operation of `wire.ts` with an example; an id three levels down: refused**: `named-ids.test.ts`, "every operation" (the names are read from `wire.ts`), and A2-36.
- **`context.test.ts`**: every code with its digits; a currency a wire would refuse is refused here, compared with the wires' tables and with a budget built by each real wire; a recorded answer of each wire is read in every currency let through; small letters and unknown codes are refused before the door is asked; no second maker of `currencyDigits`. LinkedIn's table is no file, so there only the building proves it.
- **A2-1 to A2-6 pass unchanged but for the kind**: in `owned.test.ts`.
- `node autobuild/steps/tads-checks.mjs needs tadk tadh`, `scope`, `attacks --step TADSS10d`: exit 0 (11 cases asked for, all run). `attacks --complete`: exit 0.
- `node autobuild/steps/phases.mjs`, last: exit 0 (typecheck, lint, check).
- `save` and `verified`: left to the session.

Beside these, all of `packages/server/test/advertising` ran: changes, report, sync, attacks and the files of the folder itself on the final code (26 files, 752 tests, passed); transport, platforms, accounts and limits (37 files, 3,268 tests, passed) before the last edit, which changed one type import of `core/context.ts`. That import had failed `binding.test.ts` ("one AdsPlatform"); it was corrected and the test passes.

## Rest

Rule 14: no search; this is tenant isolation of our own and small tables. Used: `@erp/money` (`isCurrency`, `currencyDigits`, `CURRENCY_CODES`), `routeText`, `AdsRefusal`, `noteMistake`, the door's `named()`. No new package.

Provides: `core/owned.ts`, `core/lead-task-port.ts`, `core/named-ids.ts`, `core/context.ts`:

- `sourcesOf(db, { accountId, ids: readonly ObjectId[], recorded: readonly ObjectId[], namedAs? }): Promise<{ ok: true; names: string[] } | { ok: false; id: ObjectId }>`; `makeOwned(names)` as before.
- `interface LeadTaskPort { holds(db: TenantDb, asked: { accountId: string; formId: string; taskId: string }): Promise<boolean> }`, `registerLeadTasks(port: LeadTaskPort): void`, `leadTasks(): LeadTaskPort | null`, `holdsLeadTask(db, asked): Promise<boolean>` (never throws).
- `idsOfInput(operation: string, input: unknown): ObjectId[]`; `unlistedId(operation, input, objectIds): ObjectId | null` (the first id that is not in the step's `objectIds` as its kind; null: go on). Both throw a `TypeError` that names operation and member, never a value.
- `wireContext(account: ContextAccount, now: string): WireContext`; throws `AdsRefusal` `currency_unknown` or `no_account`. An `AdsAccountRow` is a `ContextAccount`.

For the next builders:

- TADSS10b calls `unlistedId` before `sourcesOf` and before `build`. An id that is not in the input (the identity of the context, the task in TikTok's cursor, the picture in LinkedIn's upload address) must still be in `objectIds`; the door refuses the request otherwise, by its text alone.
- Google's `accountCapFor(ids)` holds its two ids in the operation. Its step is named `accountCapFor`, with the input `{ ids, value }` and an operation that hands `value` on. Under another name with a line, such as `setAccountCap`, the two ids would not be seen here.

Deviations:

- `ads_accounts.bindings` does not exist (4110 has `bindings` on `ads_settings` alone), so an `account_budget` has a source only in `recorded`. **Whoever needs one from an earlier change has to add the column and the source.**
- The replan's note says `idsOfInput` must name `campaign` and `conversion` for LinkedIn's tie. It names `ad_group` and `conversion`: LinkedIn's campaign is our ad group, as the table of the brief and TADSS10b say.
- `wireContext` refuses at Meta all but 59 and at TikTok all but 96 of the 176 currencies, for every request of such an account, a pause included.
- TWD at Meta and TikTok, and BHD, KHR and OMR at TikTok, pass although the platform's smallest amount is larger than ours: TikTok's wire still refuses a finer amount (`amount_precision`), so the binding has to round.
- The lines of the extras that the wires already have in `main` are in the table now, because their recorded requests are part of the proof. Microsoft's `criterionId` is a `target`.
- `cases.test.ts` got two items, and `tools/test/count-baseline.json` the entries of the five test files whose tests changed. Choices are in docs/DECISIONS.md, six lines TADSS10d.

Skipped: nothing; the step has no live check.
