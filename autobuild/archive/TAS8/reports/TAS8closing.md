STATUS: DONE

# TAS8: closing merge of main (1d977f9e2) into claude/final-build-tas8-f

Merge base 6dac108cf. Nine conflicts are resolved and everything is staged; nothing is committed. Main brings pull requests 222, 246, 247 (track TUI06), 248 and 251, and no migration.

One thing is red until the orchestrator runs the browser suite: `node tools/accept/run.mjs --floor` exits 1, "test:e2e: 212 passed, at least 216 required". See "suites.json" below.

## Conflicts

| File | How it was settled |
| --- | --- |
| `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/BUILD_REPORT.md`, `docs/ARCHITECTURE.md` | Both sides: main's lines first, then the track's. Compared line by line with both sides: none is lost. |
| `docs/acceptance/suites.json` | The newer reading of each suite: `test:a11y` is main's; `test:e2e`, `check:selftest`, `kpi:k1`, `kpi:k2`, `kpi:k4`, `kpi:k6` and `kpi:k1:selftest` are the track's. Every other entry is the same on both sides. |
| `autobuild/kpi.json` | Main's readings of K1 and K6 (`autobuild/CHAIN.md`, rule 5), then both measured again on the joined tree. |
| `packages/config/src/features.ts`, `packages/api-contract/test/contract.test.ts` | All three new keys: `assistant.core`, `assistant.autosave`, `lifecycle.auto_delete`. |
| `tools/contract-frozen.json` | Rebuilt with `pnpm contract:record`, which had nothing to record. |

`docs/contracts/configuration.md` changed on main only, `docs/contracts/permissions.md` on the track only. No frozen file needed a hand-made join, so there is no record line and nothing for `TAS8closing.review.md` to cover under the frozen rule.

**suites.json.** The newest reading of `test:e2e` is the track's: 212 passed at 12:24 UTC, before main's new browser tests were in this branch. Main raised the floor (`minPassed`) to 216 with its own run of 09:36. The floor stays 216. `pnpm accept:run --only test:e2e` on the joined tree records it again; a plain `pnpm test:e2e` does not write the entry. The entry of `kpi:k2` is the track's `fail` (stopped at 100 s), newer than main's `pass`.

## Rule rows

No new row. Main adds no procedure to the client contract; the check counts 305 procedures with a row, as before. Main brings no new webhook route and no new reader of record events; the check still counts 14 files.

Five rows changed: `importSchedules.create`, `.update`, `.resume`, `.runNow` and `.preview` keep class `never` and now name the page `/settings/imports`. Main built that page, and a `never` row names the page where a person does it when there is one.

Rows of procedures whose handler main changed, read again and kept:

| Procedure | Row | Why it stays |
| --- | --- | --- |
| `builder.rollback` | `always`, `once` | main only refuses more (`feature_off`) |
| `members.invite` | `always`, `once` | the seats and the day's number are now also counted where the row is written |
| `money.rates.set` | `always`, `safe` | a note that is not sent is now kept; twice still gives the same state |

## Semantic conflicts looked for

- **Gate order.** Main did not touch `packages/server/src/middleware` or `context.ts`. The order in `gate.ts` (stage, feature, access, grant, quota) still holds every check main has there. Main's new sign-in limits stand in the sign-in instance, before a session exists, and its seat rule where the row is written, so both hold through the assistant's door too.
- **`lifecycle.auto_delete`** is hidden from customers by main in `me.get` and the billing plans. No procedure of the client contract names it, so `findActions` cannot offer anything by it.
- **`testing.ts`**: main's exclusion of `lifecycle.auto_delete` and the track's `assistant.` prefix both stand.
- **`files/table.ts`, `screen-refs.ts`**: equal main's files.

## Code written by hand

- `packages/server/src/assistant/rules/importSchedules.ts`: the page in the five rows.
- `packages/server/test/assistant/rules.test.ts`, "name only pages the client has": it also reads the addresses in `data-in-pages.tsx`, where main put three routes, and asserts that the router takes the imports route. A page the client does not have still fails.
- Two lines at the end of `docs/DECISIONS.md`.

## Sign-in, permissions, tenant isolation

The join itself changed nothing in the three. Under `packages/server/src/auth`, `packages/server-admin/src/auth`, `sso`, `scim`, `network.ts` and `config-edit-rules.ts` every file equals main's; `middleware` and `context.ts` equal the track's. The five changed rows stay `never`.

## Commands

| Command | Exit | Result |
| --- | --- | --- |
| `pnpm install`, `pnpm db:setup`, `pnpm db:migrate` | done | 0 migrations to apply |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | run again after the last edit of code |
| `node tools/checks/findings.mjs --schema`, `node tools/checks/frozen.mjs`, `--reviewed` | 0, 0, 0 | 54 frozen files; `--reviewed` passes before the commit this time |
| `node tools/checks/assistant-actions.mjs` | 0 | 305 procedures, 14 files |
| `pnpm test` of packages/server's assistant, isolation, request-path, permissions, procedures, auth | 0 | 256 files, 7421 tests, before the edit of the five rows |
| `pnpm test packages/server/test/assistant`, after that edit | not read | 27 files, 1421 tests, all passed |
| `pnpm test` of config, api-contract, api-contract-admin, i18n, db, server-admin | 0 | 417 files passed, 3 skipped; 8479 tests passed, 8 skipped |
| `pnpm test` of packages/server's billing, billing-stage, health, sso, scim, security, network, csv, money, assistant-files, routes, ai; tools' accept and kpi | 0 | 179 files, 3659 tests |
| `KAS_STEP=TAS8closing pnpm kpi:assistant --gate` | 0 | findActions p95 1.55 ms; 0 of 12000 differ; 8752 of 8752 the same |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks in 4013 cases; 134 of 134 tables, 318 of 318 procedures, 69 of 69 jobs |
| `pnpm kpi:k6` | 0 | navigation p95 100.9 ms, shell 326.96 kB gzip; targets met |
| `node tools/accept/run.mjs --floor` | 1 | see "suites.json" |

I did not look into which tests the 8 skipped ones are.

## Deviations

- K1 and K6 were measured although the brief does not list them, because rule 5 of `autobuild/CHAIN.md` asks for it. I ran `pnpm kpi:k6` without `K6_STEP`, so its log row got the default name `S081`; I changed that one row to `TAS8closing`.
- The five rows and their test were changed although no procedure is new, for the reason above.

## Skipped

The full `pnpm verify`, `pnpm test:e2e` and `pnpm test:a11y` were not run, as the brief says.

## Closing checks on 69e9ed2f7 (added by the orchestrator, 25 December 2026)

- `pnpm verify`: exit 1 after 4609 s. 1 of 116,782 tests failed: `packages/server/test/permissions/harden-t12d.test.ts`, "cannot strip or raise anybody, in no preview of a draft that would allow it either", 5188 ms of its 5000 ms limit. The track does not change that test; order 783 of the board lists it as a random red of main.
- `pnpm accept:run --only test:e2e --strict`: stopped at its limit of 2400 s after test 209 of about 216, none failed. Recorded as `fail`, `timedOut`, in `docs/acceptance/suites.json`.
- `main` moved by 751 commits meanwhile (89761460390f), with new procedures and changes to `middleware/rpc.ts`. The checks are therefore run again after a second closing merge, not on this head.
