# Spec of track T15V: VIES and Peppol adapters

Part 15 of `docs/plan/BUILD_ORDER.md`, the two outside services of work groups L2 and M2 of
`docs/plan/ROADMAP.md`. The design is `docs/design/part-15.md` (D13, D18, sections 4.3, 8, 9);
it holds the exact names and this spec points at them. Step ids are `T15VS01` to `T15VS09`. No
migration, no online step. Branch `claude/final-build-t15v`. Needs: nothing; the track starts on
`main` as it is.

Words: *VIES* is the European Commission's service that says whether an EU VAT number is
registered. A *Peppol access point* carries e-invoices over the Peppol network; the planned
vendor is Storecove. A *stand-in* (here called the *fixture* source) answers like the vendor
without the network, so local work, tests and browser suites never call out.

## Where the track starts

- `main` holds the MVP and track T00. Adapters live in `packages/server/src/adapters/` and are
  exported from its `index.ts` (see `email.ts`, `hosting.ts`); a source is chosen by an
  environment variable read at call time, with a stand-in as the default outside production.
  `.env.example` lists the variables.
- Live checks are files `packages/server/test/live/*.live.test.ts` run by `pnpm test:live <name>`
  (`tools/test/live.mjs`); they are never part of `pnpm verify`.
- No tenant table, procedure or job is added here: the VAT-check table and procedure are T15K's,
  sending is T15S's.
- If track T08A has merged when this track merges `main`, `tools/checks/egress-allow.json` exists:
  add both adapter files to it (rule 10 of `autobuild/CHAIN.md`).

## Requirements

- **Q15.20 VIES adapter.** `packages/server/src/adapters/vies.ts` with `ViesQuery`, `ViesAnswer`,
  `ViesAdapter`, `viesAdapter(env?)` (design 4.3): `VIES_SOURCE` `vies` (default in production),
  `fixture` (default otherwise), `off`; `VIES_URL`; timeout 8 s; a member-state error, timeout or 5xx
  is `unavailable`, never `invalid`; the fixture rules of design 4.3. The request and answer are
  checked against the Commission's VIES technical documentation when it can be reached; otherwise
  written from memory with the HUMAN_TODO line of design section 8.
- **Q15.21 Access-point adapter.** `packages/server/src/adapters/einvoice.ts` with `SenderInput`,
  `EInvoiceAdapter`, `EInvoiceError` (`code`, `transient`), `einvoiceAdapter(env?)` (design 4.3):
  `EINVOICE_SOURCE` `storecove`, `fixture` (default everywhere), `off`; `STORECOVE_URL`,
  `STORECOVE_API_KEY`; timeout 15 s; responses at most 1 MB; no redirect to another host; the key
  never appears in a log line or an error message; the fixture rules of design 4.3. Storecove's
  paths and fields are checked against its API documentation when reachable; otherwise written
  from memory with the HUMAN_TODO lines.
- **Q15.22 Tests.** `packages/server/test/adapters/vies.test.ts` and `einvoice.test.ts`: the fixtures;
  the live sources against a local HTTP stand-in started by the test (valid, invalid, member-state
  error, timeout, 5xx, a redirect to another host, an oversized answer, a 401 with the key absent
  from the error).
- **Q15.23 Live checks.** `packages/server/test/live/vies.live.test.ts` (one known number, shape of
  the answer) and `einvoice.live.test.ts` (sandbox: lookup and status only; skipped without
  `STORECOVE_API_KEY`).
- **Q15.24 Wiring.** Both adapters exported from `packages/server/src/adapters/index.ts`; the
  variables in `.env.example`; the egress allow-list lines when the file exists.
- **Q15.25 Documents.** `docs/ARCHITECTURE.md` (the adapters), `docs/HUMAN_TODO.md` (the T15V lines of
  design section 8), `docs/THREAT_MODEL.md` (two outside services: what leaves the platform, the
  API key as a secret), `docs/BUILD_REPORT.md`.

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| KV1 adapter cases | 100 % of the cases of Q15.22 | `pnpm test packages/server/test/adapters/vies.test.ts packages/server/test/adapters/einvoice.test.ts` |
| K1 isolation | 0 leaks (nothing tenant-related changes) | `pnpm kpi:k1 --gate` |

## What changes for people using the app

Nothing. The adapters are called by T15K (VAT checks) and T15S (Peppol).

## Frozen clauses changed

None.

## Out of scope

- The VAT-check table, procedure and cache (T15K); sender registration rows, sending, delivery
  status (T15S); receiving e-invoices.
- Opening a vendor account (the owner, design section 8).

## Decisions taken by default

- Storecove as the first access point behind an adapter that carries UBL built by the platform
  (design D18).
- The fixture is the default until the owner opens the account; production uses VIES live.
- `unavailable` is a distinct answer and never counts as invalid (design D13).

## Step outline

Tier and effort are suggestions. No step changes tenant isolation, sign-in or permissions. Each
step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T15VS01 | VIES adapter | build | `vies.ts` with both sources; the fixture tests. Proven by `pnpm test packages/server/test/adapters/vies.test.ts` | sonnet, high | opus, medium | Q15.20 |
| T15VS02 | VIES against a local stand-in | test | The live source's failure cases against a local HTTP server. Proven by the same test | sonnet, high | opus, medium | Q15.22 |
| T15VS03 | Access-point adapter | build | `einvoice.ts` with both sources; the fixture tests. Proven by `pnpm test packages/server/test/adapters/einvoice.test.ts` | opus, high | opus, high | Q15.21 |
| T15VS04 | Access point against a local stand-in | test | The Storecove source's cases, the secret never logged. Proven by the same test | sonnet, high | opus, medium | Q15.22 |
| T15VS05 | Wiring and live checks | build | Index exports, `.env.example`, the two live files, the egress lines if T08A is merged. Proven by `pnpm verify` and `pnpm test:live vies` skipping cleanly offline | sonnet, medium | sonnet, medium | Q15.23, Q15.24 |
| T15VS06 | Harden | harden | What the reviews left open. Proven by both adapter tests | opus, medium | opus, medium | Q15.20 to Q15.24 |
| T15VS07 | Integration | integrate | The adapters imported through `@erp/server` from a scratch test, no other code path changed. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.24 |
| T15VS08 | Acceptance | accept | `pnpm accept:run --only verify,check:selftest,kpi:k1 --strict`; KV1 in the report | sonnet, medium | none | all |
| T15VS09 | Documents | docs | The lines of Q15.25. Proven by `pnpm verify` | sonnet, medium | sonnet, medium | Q15.25 |

Order: T15VS01 and T15VS03 may run in either order; T15VS02 after T15VS01; T15VS04 after
T15VS03; then T15VS05 to T15VS09 in order.
