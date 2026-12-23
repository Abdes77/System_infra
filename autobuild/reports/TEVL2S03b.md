STATUS: DONE

TEVL2S03b: `packages/server/test/inbox-eval/checks.ts` provides `INBOX_CHECKS` (`GENERIC_CHECKS` of `@erp/ai-evals` plus ten domain checks), with `checks.test.ts` beside it.

## Done when

1. A full `pnpm verify` exited 0.
   Run detached as in the common file, section 1 (log `.tmp/tevl2-verify-TEVL2S03b.log`):
   `verify: pnpm check ok in 95.1 s`, `verify: pnpm test ok in 1262.6 s`, `verify: ok in 1262.8 s`,
   `Test Files  1501 passed | 26 skipped (1527)`, `exit 0 in 1263 s`.

Verify: exit 0 in 1263 s

2. `pnpm test packages/server/test/inbox-eval/checks.test.ts` passes with the cases of the brief.
   `Test Files  1 passed (1)`, `Tests  38 passed (38)`. The cases include a pass and a fail conversation for every check of `INBOX_CHECKS` and the source's case "has a failing case below for every check that exists".

3. A case reads `checks.ts` and finds no use of the guard.
   The case "read no guard: the file uses none of its functions, nor the reply turn" passes.
   `grep -cE 'guardReply|allowedAmounts|statedAmounts|decideTurn' .../checks.ts` prints `0`.

4. `THIRD_PARTY.md` has rows for `checks.ts` and `checks.test.ts`.
   `grep -cE '^\| packages/server/test/inbox-eval/checks(\.test)?\.ts ' THIRD_PARTY.md` prints `2`.

5. `docs/DECISIONS.md` ends with the two lines.
   `tail -n 2 docs/DECISIONS.md`: `- TEVL2S03b: reuse existing GENERIC_CHECKS of @erp/ai-evals and moneyAmounts of @erp/knowledge instead of port ...` and `- TEVL2S03b: checks left out, ...`.

6. The file takes under 10 s.
   The run of item 2: `Duration  6.90s` (imports included, global setup apart); in the full verify: `checks.test.ts (38 tests) 217ms`.

## Existing code (builder rules 14 and 15)

Used: `GENERIC_CHECKS` and the check helpers of `@erp/ai-evals`; `moneyAmounts` of `@erp/knowledge`; `currencyDigits` of `@erp/money`; `findPhoneNumbersInText` of the installed `libphonenumber-js`; `optOutWordOf`, `inboxText`, `fillTemplate` and `REPLY_MAX_MESSAGES` of the inbox. No new dependency.

Note: the machine restarted during a first full verify run of this attempt and killed it (no failing test in its log up to that point). The run quoted above is a new one, started after the restart and completed.

Deviations: `emergency_safety_first` also has safety openings for the evaluation's own dangers (a damaged roof, an allergic reaction), beyond those of the core prompt's emergency part; recorded in `docs/DECISIONS.md`.

Skipped: none (no live check in this step).

UI deferred: none (this step has no screen).
