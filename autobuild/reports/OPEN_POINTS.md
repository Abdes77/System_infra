# Open points of track T18L, step by step

Written by the orchestrator from each closed step's report and review; read by T18LS20, T18LS21 and T18LS26.

- T18LS01: T18LS02 must show that the real posting trigger passes `ledger_balances_guard`; so far only a temporary trigger shows it.
- T18LS01: the guard's trigger-depth condition holds only while the app roles have no `TEMP` privilege (migration 0095, `packages/db/test/security/temp-privilege.test.ts`).
- T18LS01: decision and CONTRACT lines go under the last heading of `docs/DECISIONS.md` ("Final build, track T18L (steps)"): `frozen.mjs` counts the last record line of a file.
