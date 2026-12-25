VERDICT: APPROVED

# T15K, review of merge 4 (1d4eb7db5: 8d5fe3181 and main f1fd90d20, base 84d043c3e)

By an agent that did not see the work (order 231 form). Nothing of main or of the track is lost.

1. **Text.** Every file in conflict compared with both parents, line by line. Lines of main missing are only the track's own
   changes; no section or row stands twice; DECISIONS, KPI_LOG, FINDINGS and FABLE_OWED hold every row of main.
2. **Isolation.** `world.ts` is main's file with one registration fixture. The three tax tables run in the slices of the frozen
   SQL isolation test ("tables 101 to 120"): 30 of 30 with row security on, 4 red for each table with it off (scratch databases).
3. **Meaning.** Restore kinds 58/58, feature lists, billing stages, quota sites, floating promises and webhook topics cover the track.
4. **Frozen clause.** `tenancy.md` is main's text and the clause on `tenant.tax_vat_checks`; `frozen.mjs --reviewed` exits 0.
5. **Audit repair 3afc35b69 holds against main's audit code.** `packages/server/test/procedures/audit.test.ts`, "shows a reader
   without customize nothing of them, in the list and the export": green; without the repair red for the list and for the export.

| Audit action of the track | Object kind | Who reads its detail in the tenant's log |
| --- | --- | --- |
| `finance.tax.registration.create`, `.update`, `.remove` | `tax_registration` | `manageMembers` with `customize`; without it the row has the detail `{}` |
| `finance.vat.asked`, `finance.vat.checked` | `vat_check` | the same |
| `finance.tax.settings.set` | `legal_entity` | with `customize` all; without it `{ changes: {} }` (every member reads the settings themselves anyway) |

No detail holds a VAT number, a name or an address. The staff log shows ids and status; other values are `[hidden]`.

Findings, all low: the merge line named its documents inexactly (corrected); ARCHITECTURE still says the tax package is
unused (T15KS10a corrects it); no test pins which keys a test plan lacks (also for `webhooks.core`, older than the merge);
`isolation/reports.test.ts:303` passed its 5 s limit once under load, 5 of 5 alone (both: `autobuild/FINDINGS.md` T15K-F8).

Faults planted: 15, 12 red. Not caught: `finance.tax` and `webhooks.core` in every test plan (above), and `UPDATE` in
`client-role.extras.json` (the revoke itself has its cases in `tax-tables.test.ts`).

**Ran**: `pnpm check`, biome, typecheck (server, db, contract, permissions, packs, tax without cache); `pnpm test` on 84 files
(3,450 passed) and on all isolation, matrix 14 and 15, finance, money, webhooks and others (13,746 passed, 2 failed, above);
`pnpm test:split` (2,143 passed); `frozen.mjs --reviewed`.

**Only read**: the diffs, `audit-export.ts`, the staff log reader, the other readers of the log. Not run: full verify, KPIs, browser.
