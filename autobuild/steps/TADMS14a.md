# TADMS14a · What an answer means: making, paying in, closing

- Mark: second free half (contract section 6, point 29). It uses TADH, TADT, which are in `main`, and nothing of TADS or TADY:
  no name, table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs
  one: `STATUS: BLOCKED` with the name.
- Requirements: Q41.1223, Q41.1241, Q41.1251, Q41.1210. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1223
  Q41.1241 Q41.1251 Q41.1210`.
- Beside: wave 2 (contract section 6, point 29)

## Outcome

For every answer our manager's door can give, it stands in one table what may have happened and what the request, the deposit or
the closing becomes, and what nobody foresaw counts as "may have happened".

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.17 6.21
  6.29 7.answers 8`
- `packages/server/src/advertising/transport/{index,wire-types}.ts` (`SendAnswer`, `WireError`)
- `packages/server/src/advertising/managed/{request,reasons,tasks,rules}.ts`
- the error codes: `packages/ads-wire-*/src/errors.ts`, `manager.ts` and the notes of `createAccount`, `moveBalance`,
  `closeAccount`

## Owns

- `packages/server/src/advertising/managed/answers.ts`
- `packages/server/test/advertising/managed/answers.test.ts`

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- `ManagerAnswer<T>` is the type of what `askManager` will answer (TADMS09 uses it unchanged): `ok`, `error` with the
  `WireError`, `not_sent` with its reason, `lost`, `refused` when building threw.
- `afterCreate`, `afterTransfer`, `afterClose` are data, one line for each case of Q41.1223, Q41.1241 and Q41.1251, and answer a
  state, a reason or `failed_how`, the task, how long to wait, whether to read back, and for a creation whether the place may be
  given back (`ads_slot_free` only in the cases of the last paragraph of Q41.1223).
- **The unknown line is the careful one**: a class or code that is not in the table, `outcome` `unknown`, `lost`: in doubt,
  never "not done", never sent again. `transient` and `rate` go back to `ready` only with `not_applied`.
- `billing` with `shared_portfolio` or `payment_portfolio` for a transfer: no deposit, the task `portfolio`. A Business Center
  without money: `ready` with the task `center_empty`. TikTok's `close_refused` names what is missing and is tried the next day.
- It classifies our manager's calls only. What TADS's `core/outcome.ts` says of an account's own changes is not repeated;
  TADMS09 has a test that the two never disagree on `lost` and `unknown`.
- `NotSentReason` is no exported name of `transport/`: derive it here from `SendAnswer` (`Extract<SendAnswer, { kind: 'not_sent'
  }>['reason']`), so that a reason that is added there makes the table fail to compile.

## Done when

- `answers.test.ts`: every line by name; every `WireErrorClass` with both outcomes for each of the three; every reason of
  `not_sent`
- a test reads the sources of the five wires and fails when a code that the tables name stands in none of them
- properties: no answer with `outcome` `unknown` ever gives `ready`, `failed` or a place back; no line sends a transfer again
- attack cases: a code that looks like a member of every object (`constructor`), an empty code, a message that says "not
  applied" beside `unknown`: the message is never read
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/answers.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS14a` exit 0; the report has the lines `Rule 14:`, `Provides:`. **In a lane (contract section 3) you do not run `save`**:
  the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS14a --report` when your work is joined. Only when you
  are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS14a` yourself, last, and copy
  its line `Verify: exit 0 in <s> s`

## Out of scope

- Sending, the door (TADMS09), the claims (TADMS14, TADMS19b), leaving (TADMS23a).

## Review

By an agent that did not see the work, on Opus at high effort. Read each table against its paragraph. Find the answer after
which an account or a transfer exists and our row says it does not. A reviewer does not run the full `pnpm verify` (contract
section 1).
