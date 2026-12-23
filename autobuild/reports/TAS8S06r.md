STATUS: DONE

Verify: exit 0 in 1621.6 s

One full run, nothing changed after it; log `.tmp/verify-TAS8S06r.log`, `Tests 62451 passed | 48 skipped (62499)`.

## Done when

- **Own tests.** `pnpm test packages/server/test/assistant packages/server/test/knowledge tools/kpi/test/assistant.test.ts`: `Test Files 14 passed (14)`, `Tests 227 passed (227)`.
- **KPI.** `KAS_STEP=TAS8S06r pnpm kpi:assistant --gate`: exit 0, `KTAS8F: findActions p95 1.682 ms over 50 queries; target met`. `autobuild/kpi.json` has `KTAS8F` with `pass: true`. I ran the command twice, so `docs/KPI_LOG.md` has two rows (1.673 and 1.682 ms).
- **Reporter.** `pnpm test packages/server/test/request-path/one-reporter.test.ts`: `Tests 9 passed (9)`, file unchanged.
- **The nine points of `runAction`**: next section.
- **Phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; `check` includes the self-test (`selftest ok: 205 fixtures of 38 checks`).
- **Full `pnpm verify`**: exit 0, above.

## The nine points and their tests (`packages/server/test/assistant/run.test.ts`)

1. Support session, both preview headers, no member, tenant or store: "point 1: who the assistant does nothing for" (six contexts, no handler call, the mode not read).
2. No row, or `never`: "no row, a never row, a wrong address and a lazy procedure answer the same" (15 paths by three approvals; includes `constructor`, `__proto__`, `records/list`, another case, both assistant settings).
3. Scope and lazy access: "the address and the lazy access are judged by themselves, not by the row". `tenants.mine`, `branding.get` and `changes.since` have `never` rows, so point 2 hides point 3; this test gives them a stand-in `read` row and every feature.
4. Approval: "point 4: the approval" (12 cases, unknown words, and that it comes before the gate).
5. Mode: "point 5: the mode staff set for everyone" (four modes and an unknown word with a read, a write and an always row; before the gate).
6. Gate: "point 6: the gate, with the codes of the request path" (feature off, missing grant, read-only workspace, used-up quota, each compared with HTTP).
7. The call: "the same call over HTTP and through runAction" (create, read as four roles, update, conflict, list, totals, another workspace's record id, the audit row).
8. Errors: "points 7 and 8: the handler and its errors" (input issues without the value, `VALIDATION`, `TENANT_BUSY` from handler and gate, `INTERNAL` with one report, failing reporters).
9. Output and grounds: in the tests of point 7 (records by type for a read, `{}` for `none`, `overflow` for a save and for totals).

I broke `run.ts` in seven ways one at a time (no copy of the context, no lazy check, no scope check, the roles header ignored, the schema's own error passed on, `permit` allowed in `ask_always`, a `never` row let through); each made at least one test fail. The lazy check did so only after I corrected its test. The file was restored each time.

## Reuse (rules 14 and 15)

- **Reused:** `gateProcedure`, `passesGate`, `reportable`, `tenantBusyError`, `reportError`, `neutral`, `assistantText`, `contractToJson`, the rows, and `call`, `getRouter`, `isProcedure` of `@orpc/server`; for the KPI `record`, `kpiVerdict`, `logRow`.
- **Word matching:** no search library is installed (looked for minisearch, flexsearch, fuse.js, lunr in the lockfile). On npm I looked at `minisearch` only (MIT, 7.3.0, maintained). Not used: ranking about 180 short rows is a few lines of own code, and it needs no new dependency. No file was copied.

## Deviations

- **`ask_always` with `permit`** refuses a `read` row too, as the brief's words say. TAS1 must run reads with `none`; the head comment and `docs/DECISIONS.md` say so.
- **Meta** comes from the contract, as in `rpcStage`, not from the injected router.
- **A run of the KPI command without a reading** writes `value: null, pass: false` over the older reading and exits 1.
- **"move a deal"**: added the synonym "move" to `records.update`. It comes first for a salesperson; for a user with every grant and feature `org.membershipSet` ties with it and stands before it by path. "add a new company" likewise puts `records.create` first for a salesperson, but for such a user only within the ten.
- **`TENANT_BUSY`** carries `issues: { retryAfterSeconds }`, the data HTTP gives.

## For later steps

- `runAction` charges no request rate and does not set the tenant's cap on database work; the request that carries it does. The features and roles are those of the given context.
- The mode and the default reporter are stand-ins in `run.test.ts`, because another test file changes the shared mode row.

Skipped: none.
