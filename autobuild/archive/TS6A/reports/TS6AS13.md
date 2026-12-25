STATUS: BLOCKED

# TS6AS13 · Documents of track TS6A

All the documents are written. One "Done when" probe cannot pass: it flags a line in a test file this step may not change.

## The blocker

`node autobuild/steps/ts6a-checks.mjs nosecret` exits 1:

```
ts6a-checks nosecret: a database URL with a password: throw new Error('no answer from postgres://erp_client:made-up-word@db.example.test/p');
```

The line is `packages/server/test/feed/expire-job.test.ts:257`, added by the merge commit 6ce81225 (not on main 6befe96f). It is a made-up fixture that proves the log line scrubs a password, not a real secret. The probe allows only the local passwords and words such as `marker...`. The brief forbids changing any test, so I left it.

Fix (two words, same meaning of the test): in that file, replace `made-up-word` with `marker-word` on lines 257 and 268 (the probe allows `marker[\w-]*`). Then `nosecret` and `pnpm test packages/server/test/feed/expire-job.test.ts` should be run. Neither was run with the change.

## Done when

| Item | Command | Result |
| --- | --- | --- |
| typecheck, lint, check | `node tools/verify.mjs --only typecheck` / `lint` / `check` | exit 0 each (`verify: pnpm check ok in 80.5 s`) |
| documents | `node autobuild/steps/ts6a-checks.mjs docs` | `ts6a-checks docs: ok`, exit 0 |
| report | `node tools/checks/report.mjs` | `report: ok`, exit 0 |
| no secret | `node autobuild/steps/ts6a-checks.mjs nosecret` | **exit 1**, see above; it printed no other line |
| commands name real scripts | read `package.json` | `db:databases`, `db:migrate`, `db:setup`, `isolation:probe` exist |

## What was added

- `docs/ARCHITECTURE.md`: the registry, its columns (which `docs/contracts/tenancy.md` section 3 points at), credentials, placement and schema `hosting` (section 3); routing, pools and the hosting call (section 4); the two variables (section 18).
- `docs/HOWTO.md`: "Register a database and its credentials".
- `docs/RUNBOOK.md`: release order, "Rotate DATABASE_SECRET_KEYS", "What TENANT_MOVING and db.mismatch mean".
- `docs/HUMAN_TODO.md`: TS6A-1 and TS6A-2, the two lines of design section 8.
- `docs/BUILD_REPORT.md`: "Final build, track TS6A", with all three K3 comparison runs and the 64-round result.
- `.env.example`: the two comments.
- `docs/DECISIONS.md`: two lines.
- `docs/THREAT_MODEL.md`: unchanged, its TS6A rows already cover sealed credentials and the hosting check.

## Deviations

- The BUILD_REPORT suite table also has a `kpi:ai` row: `report.mjs` failed without it (another track's suite, whose row was missing). DECISIONS line.
- `TENANT_POOL_MAX` in `.env.example` does not name the operator's machine: `pnpm db:databases` never reads it. DECISIONS line.
- The documents say what the code does where it differs from Q30.8 or the design: a write calls `hosting.enter` in its second statement; `max_tenants` and `max_bytes` are recorded but placement does not read them; a new shared database gets tenants only while the named one is not accepting.
- The HOWTO and BUILD_REPORT also name the gaps the merge review left open (worker reaches only environment databases; the start-up role check misses sealed-only databases).

## Skipped

None. The documents need no live check.
