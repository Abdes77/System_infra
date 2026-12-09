# Plan review of track T09C

One round, three read-only critics (model and cost; step design; completeness), 8 December 2026.
All findings were applied except where a reason is given. `node autobuild/ab.mjs validate`: 0 errors.

## Rule for the orchestrator (C1)

`ab.mjs` moves a retried build to the top tier in `models` (fable) on attempts 3 and 4 and on
`retry` rescues. The plan cannot prevent that without dropping fable from `models`, which would
also drop the independent reviews the rules require. So: **any build attempt or rescue that
`ab.mjs` sends to fable runs on opus at high instead. A review, or a retried review, runs on fable
only for T09CS01, T09CS04, T09CS05, T09CS06, T09CS11 and T09CS13; every other review runs on opus at
high at most.** While Fable is at its usage limit, those six reviews run on opus at high and are
listed as owed (`autobuild/CHAIN.md`, "When Fable is at its usage limit").

## Model and cost

- C1 MUST: applied as the rule above.
- C2 MUST: applied. T09CS11's review is fable/high. The `deleteTenant` lines moved to T09CS01, which already has a fable review (D12). Its export-delete test asserts another tenant's rows survive in all three tables.
- C3: applied. T09CS13's reviewer also reads the `email*` procedures and the job `email-daily`. The builder gets item 9.
- C4: applied. T09CS13 reads the Deviations and product diffs of T09CS09 and T09CS12. T09CS09's review is lowered to opus/medium.
- C5: applied. T09CS06 "For the reviewer" names `verifyEvent` and `parseEvent` (both drivers).
- C6: applied. T09CS06 re-checks the scheme only if T09CS03 recorded it as unconfirmed.
- C7: applied. T09CS01 effort is high.
- C8: applied. T09CS14 is sonnet/high; product code is protected, so a product cause means BLOCKED.
- C9: applied through D9 (T09CS12 can repair product code).
- C10: applied. T09CS15 has review null; it is docs only, with an added-lines check, fact greps and the report check.
- C11: applied. The separate KC5 check is dropped in T09CS05 and T09CS13; their test-folder checks run the same files. KC5 stays in "Done when" and in T09CS14.
- C12: answered below.

## Step design

- D1 MUST: applied. T09CS07, T09CS16 and T09CS08 each add their own row to the section 10 procedure table of `docs/ARCHITECTURE.md` (added lines only), and their checks run `packages/api-contract/test`.
- D2 MUST: applied. The type cases live in `packages/server/src/adapters/email.type-cases.ts`, which `pnpm typecheck` compiles. `union.test.ts` asserts that file and its three cases exist.
- D3 MUST: applied. The earlier steps' source files are no longer protected in T09CS07 and T09CS08 (additive exports only); their tests stay protected.
- D4: applied.
  - `email.domains` is appended to the key list of `contract.test.ts` and left out of `TENANT_FEATURES`, like `domains.custom`; tests switch it on through overrides.
  - The K1 world has every key.
  - `billing/support.ts` stays as it is unless a test there fails.
- D5: applied. T09CS07 now holds domains and DMARC (opus, the exemplar). New step T09CS16 holds senders, settings and the test message (sonnet, opus review). Dependencies are repointed: T09CS08, T09CS09 and T09CS10 now depend on T09CS16.
- D6: applied. Read paths are now `packages/api-contract/src/meta.ts` and `src/errors.ts`.
- D7: applied. `createWorld` plants a domain row and a send row for both A and B, with the provider id derived from the tenant id. The reading functions are trusted for that id; the writing ones use values that refuse.
- D8: applied. `email_tenant_pause` returns boolean (a DECISIONS line records the change from the design's `void`). T09CS06 alerts only on true, with a test case.
- D9: applied. T09CS12 may repair product bugs in the track's own email files, with tests; its review is now opus/high. A cause anywhere else is BLOCKED.
- D10: applied. `.env.example` gets uncommented `KEY=` lines, each with a comment above (T09CS03).
- D11: applied. `runOrphans` takes an injectable provider; its test runs end to end against the test platform database.
- D12: applied. The three `deleteTenant` lines and their test moved to T09CS01; `delete.ts` is protected in T09CS11.

## Completeness

- A1 MUST: applied through D9.
- A2 MUST: applied. `dmarc.ts` uses a fake resolver whenever the fake provider is active. The real lookup has a 3 s timeout that maps to `invalid`. Tests cover both.
- A3 MUST: applied. The Resend driver refuses every event while `EMAIL_WEBHOOK_SECRET` is unset; the public test secret is accepted only by the fake. Tested in T09CS03 and T09CS06.
- A4: same as D3, applied.
- A5: applied. `email-daily` re-checks domains whatever the feature, because `sender.ts` uses verified domains whatever the feature; the choice goes in DECISIONS (T09CS08).
- A6: applied (T09CS05). A repeat after a `failed` row rethrows a permanent error without sending; an `invalid` message looks up its key and writes one row.
- A7: applied. The meter counts only `sent`, and the test asserts no meter for any refusal or `failed` row (T09CS05).
- A8: applied. T09CS13 checks the email browser specs and the members spec.
- A9: applied. Fake domains are stateless with ids `fake_<domain>` (T09CS03).
- A10: same as D10, applied.
- A11: applied. `emailSettings.get` adds `limited30d` (T09CS16); the page shows it (T09CS10).
- A12: applied. `emailOps.domains` returns `total` and `byStatus`; the page shows them.
- A13: applied. The K1 `prepare` adds and checks a domain listed in `EMAIL_FAKE_VERIFIED` (set in `.env.test` and `.env.test.split`) (T09CS16).
- A14: applied. `test:split` is in the strict command. `live:email` is in the second command, recorded skipped without its keys.
- A15: applied. The ARCHITECTURE section is unnumbered; the check reads the heading text only.

## Validator warnings

- "The last step should be accept": the track rules (`autobuild/CHAIN.md`, step 3) put the documents refresh after the acceptance run, as in T11B. T09CS15 changes documents only and its checks prove it.
- "M1 has 4 steps but no integrate step": its steps meet only at the send union. T09CS05 integrates them (the tenant path uses all four), and T09CS13 reads the whole track end to end.
- "M2 has 6 steps but no integrate step": T09CS09 (K1 over every new table, procedure and the job) and T09CS13 (harden, end to end, with its browser check) do the integration work; a separate step would repeat them.
