STATUS: DONE

- `pnpm verify`: exit 0 ("verify: ok").
- `pnpm test tools/kpi/test/k3-ready.test.ts`: 8 passed, 0 skipped.
- `node tools/kpi/k3-ready.mjs --db erp_k3ready_absent`: exit 2, stderr `k3-ready: cannot check: psql failed: ... database "erp_k3ready_absent" does not exist`.
- Live: `pnpm perf:seed && pnpm db:migrate --target perf && pnpm db:online --target perf` ok; `node tools/kpi/k3-ready.mjs` exit 0; `RECORD_INDEX=off` exit 1.
- Proof checks owned/loosen/kept/report: run by me last (see final message).

- Reproduced k3-ready: natural
- Old command k3-ready: `ready="$(su postgres -c \"psql -d erp_k3ready_hand -Atc 'select count(*) filter (where ready) = count(*) and count(*) > 0 from tenant.record_index_fields'\" 2>&1)"` (stderr shown instead of /dev/null) printed `su: invalid option -- 'd'` / `Try 'su --help' for more information.`, on <a scratch database with one ready row>
- Old code under the new test k3-ready: case 7 with the old command: failed `AssertionError: expected 1 to be +0 // Object.is equality`
- Cause k3-ready: inside `$( )` the `\"` stay literal quotes, so `su` receives `-c '"psql'` then `-d` and fails with an invalid option, hidden by `2>/dev/null`, leaving `ready` empty.
- Test k3-ready: `pnpm test tools/kpi/test/k3-ready.test.ts`, `Tests  8 passed (8)`, passed
- Live k3-ready: `k3-ready: ready (3003 of 3003 index fields ready, fields status, amount, day)`, ready; RECORD_INDEX=off: exit 1 (`k3-ready: not ready: RECORD_INDEX=off`)

Deviations: none. Rule 14: small glue, no search done.
Skipped: none.
