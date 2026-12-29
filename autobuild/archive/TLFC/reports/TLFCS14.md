STATUS: DONE

# TLFCS14: Norway's register

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `packages/server/src/finder/catalogue/register.ts`: `registerFormOf`.
- `packages/server/test/finder/catalogue/register.test.ts`: 63 cases; a stand-in HTTPS server behind the real gate. The register was never called; only its documentation page was read.
- `packages/server/package.json`: `@erp/einvoice`; `pnpm-lock.yaml`: that entry only (3 lines).
- Decision lines: `.tmp/decisions/TLFCS14.md`.
- Reused: `egress()`, `participantOf` of `@erp/einvoice`, `foldText`, `createTestEgress` and `startTestServer`. No new package; no search outside the repository (a connector to one register, beside its documentation).

## Done when

`pnpm test packages/server/test/finder/catalogue/register.test.ts`: `Test Files 1 passed (1)`, `Tests 63 passed (63)`.

- The cases: `SE` (and `DK`, `no`, empty) without a call; a good number; a wrong check digit and other malformed numbers fall back to the name; one match by the business address; one by the postal address alone; one unit found by both searches; two units of the name, one by each address; one search good and the other failed, refused, cut or late; the same name with another postal code; `æ`, `ø`, `å` and capitals; a deleted unit; 404, 410, 500, a timeout, a redirect, text instead of JSON, an answer over the limit; a full page of 50 units; a name with more hits than one page.
- Each case checks what the stand-in saw: host, path, query, method, the policy, one request for a number and two for a name, none where nothing is asked.
- A name with `&`, `#`, `%` and a line break changes only the value of `navn`.
- The page size: the invented unit with every field of the documentation's example is 3,833 bytes (the example's own values: 3,832), held by the test; 100 such units are over the limit, 50 are under three quarters of it.
- `pnpm exec biome check --write` on the three files: `No fixes applied.` `node tools/checks/egress-only.mjs`: ok.
- The three phases and the full verify: not run here, by order; they run once for all steps.

`pnpm test packages/server/test/finder` (the brief's line), with the other steps' files of this tree and a load average of 15: `Tests 1 failed | 221 passed (222)`. The one failure is `catalogue/count.test.ts`, "is never lower than a plain loop, and equal where it is exact: 300 searches", `Test timed out in 5000ms` (it took 5,018 ms). It is not of this step and was not touched; run alone right after: `Tests 18 passed (18)`. That case is close to the 5 s limit under load.

## Not confirmed:

- How `navnMetodeForSoek=FORTLOEPENDE` matches (case, punctuation, word order, `æ`, `ø`, `å`). A unit spelt differently from the input (Bo, Bø) may not be among the hits.
- Whether a search returns deleted units, and the body of a deleted unit: the code takes `slettedato` or `respons_klasse: SlettetEnhet` as deleted.
- Whether `_embedded` is left out with no hit (accepted only with `totalElements: 0`).
- The real size of a page: the figure is from the documentation's example, as compact JSON. Indented JSON or long free texts could put a full page of 50 over 262,144 bytes; the answer is then null.
- That each of the two address filters is honoured: from the page, not tried.

For `docs/HUMAN_TODO.md` (written by TLFCS16): Norway's register was never called. Before launch, look up one known business by number and by name from a machine with access, and compare the field names, a deleted unit's answer and the size of a 50-hit search with `packages/server/src/finder/catalogue/register.ts`.

## Deviations:

- `size=50` where the brief says `size=100` (ordered by the coordinator; the measurement above). "Both searches complete, else null" is unchanged.
- The request sends an `Accept` header naming version 2 of the register's answers; the brief does not mention one.
- `pnpm install --offline` failed on missing package metadata while the step was drafted; `pnpm install --prefer-offline` wrote the lockfile entry.

Skipped: the live call to the register (see `Not confirmed:`).
