# Review of TIMPVHS02

One small problem, in the tests. Fixed. No product code changed, and no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) was changed by the step or by this review.

## Found and changed

1. **Minor. No test proved that a connector's own `label.pattern` is applied to an account name.** With that line removed from `account.ts`, all 41 tests of the three new files passed: every refused name in them is also refused by the check of the finished host. No host outside the constants could be reached that way, but a connector with a narrow pattern would have accepted names its vendor does not give. Added to `packages/server/test/connectors/account.test.ts`: "H02: a name the connector's pattern does not match as a whole is refused", with names that make a good host. It fails when the pattern is not applied, and when it is not bound to the whole name (`a|b` without its group).

## Checked, nothing to change

- **Hosts no test has**, tried in a temporary test, since removed, on a form whose pattern lets everything through: all 65,536 UTF-16 units alone, first, last, in the middle, before `sandbox` and after `a.sandbox`. Only names of `a-z`, `0-9`, an inner `-` and the listed second part give a host, and the URL parser gives back exactly that host. Also refused: `a.toString`, `a.length`, `evil.com/.sandbox`, and `$&`. A setting that changes between two reads is read once.
- **A path from a setting to a policy around `accountHosts`:** none found. `policyFor`, `hostOf` and `hostIssues` all go through it. In `callConnector` an operation's own policy cannot replace the hosts or ports, and the row is checked again after a refresh. The OAuth calls build a policy from their own URL, but OAuth with account hosts is still refused at definition. S03 must close that before it opens it.
- **Stored rows:** the settings column is always an object (database constraint), so no odd value ends in an unnamed error. The other readers of a row (data sources, the import runner) call through `callConnector`.
- **`updateConnection` on a changed row:** a rename keeps the box shut, new secrets without settings are sealed for a row that still calls nothing.
- **Do the tests bite?** Nine changes to the code, each restored: eight were noticed; the ninth is problem 1.
- **Scope:** no protected path, migration, contract or screen changed. The one file outside "Owns" (`connectors/types/index.ts`, one export) is needed by the staff list. The refusal of the fixed sign-in host's name as an account is right.

## For the later steps

- The pattern test of `defineConnector` is a list of samples, so an odd pattern can pass it (`[a-z]{5}[/]?` and `[a-z]+\.com` do). The finished host still refuses what such a pattern lets through. A vendor step should not take an accepted pattern as proof.
- "Before the token refresh" in `prepare` was checked by reading only, as the builder says. S03 can test it with a real refresh.
- A row without a secret whose settings and host were both moved to another fitting account still calls that account, with no secret. The builder names this in `docs/DECISIONS.md`; I agree that it cannot be told from a row the tenant made.

## Commands run after the last change

- `pnpm test` on the connector suites, `procedures/connections*`, the four named isolation files and `server-admin/test/connector-types`: 31 files, 874 tests passed
- `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- No full `pnpm verify`: the brief excludes it for the reviewer. `account.test.ts` is therefore newer than the builder's full run.
