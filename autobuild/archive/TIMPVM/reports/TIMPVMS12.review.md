# Review of TIMPVMS12 (documents)

**Verdict: good after corrections.** No sentence sent anybody the wrong way about who gets the key. Nine points corrected,
two of medium weight. No code but the one description. No frozen contract file was changed. Nothing was checked against
Microsoft.

## Findings

| # | Severity | Finding | Done |
| --- | --- | --- | --- |
| 1 | medium | TIMPVM-F3's "smallest repair" would have broken three existing tests: `oauth-refresh.test.ts`, `oauth-job.test.ts` and `isolation/oauth.test.ts` assert the mark for these codes on client-credentials connections. It also did not say that a read would then stop with `refused` (`CODES_OF_CALLS`), nor that nobody would be told | FINDINGS: for the code flow only, with what else the repair decides, the precedent of TADHS09, and TIMPVHS04 as the planned step that changes the file |
| 2 | medium | TIMPVM-F3 was read in the code, not run | proven (below); FINDINGS says so |
| 3 | low | 12.TIMPVM-6 could not be followed: only the name of a procedure for the sign-in | who calls it, with what, where the address is opened, within 10 minutes |
| 4 | low | 12.TIMPVM-1: nothing for an app that 12.TSCH2-2 already made; "both places" named no variable; "its person signs in" though any holder of the grant can | reworded, points to RUNBOOK |
| 5 | low | 12.TIMPVM-5: with one app for both connectors the administrator's address asks for writing calendars too (from memory) | added, marked as from memory |
| 6 | low | 12.TIMPVM-6 (L4): did not say where to read the code or with which account | callback address, "preserve log", a work account |
| 7 | low | THREAT_MODEL stated as known what 404 means at Microsoft (from memory) and that there is no address to take back a grant (our notes) | marked, source named |
| 8 | low | THREAT_MODEL: a copied refresh token sounded usable by itself; it also needs the secret box's key and our client secret. A marked connection works on until its access token ends | added |
| 9 | low | L2's two duties stood only in THREAT_MODEL and DECISIONS | "For TIMPVW" in ARCHITECTURE (end the connection after an import), "Screens owed" in BUILD_REPORT (where the person removes the app) |

The description of `intake.microsoft_contacts` was reordered so that "them" is clear. It is shown to staff only (admin app:
Plans, a tenant's plan), written to `platform.features` by the seed, and compared by the connector's test (its ending) and
the seed's test. It names TIMPVH, so TIMPVH has to take the words out: a line in DECISIONS.

## Where each finding of the outside reading ends

| Finding | Where |
| --- | --- |
| M2 | 12.TIMPVM-6, the description, part-40-sources, THREAT_MODEL, ARCHITECTURE; closing it is TIMPVH's |
| M3 | TIMPVM-F3 (open), 12.TIMPVM-1 |
| L1 | built, TIMPVMS11 (`microsoft-signin.test.ts`) |
| L2 | not built, with reasons (DECISIONS); written in THREAT_MODEL and the two places of point 9 |
| L3 | built, THREAT_MODEL |
| L4 | bound not raised, with reason (DECISIONS); 12.TIMPVM-6 |
| N3 | refused for source and kit, with reason (DECISIONS); TIMPVW's, in ARCHITECTURE, FINDINGS and THREAT_MODEL |

## Proof of TIMPVM-F3

A scratch test beside the connector's tests, removed after the run: a `microsoft_contacts` connection on the kit's made-up
vendor, with the real `refreshOAuthConnections` and `callConnector`; the token answer was replaced. Final run: exit 0,
3 tests passed (`invalid_client` with 401, `unauthorized_client` and `temporarily_unavailable` with 400). Each shows:

1. the job meets the refusal once and marks the connection with that code; a call still works on the token held;
2. the secret is put right: neither the job nor a call asks the vendor again, and once the token has run out the call ends
   in `oauth_refresh_failed`;
3. a new sign-in clears the mark and the next refresh succeeds.

The first run failed at step 3 by a fault of the scratch test (it had spent the made-up refresh token). Not repaired, as told.

## Commands, after my last change to a document or to code

With TIMPVMS13's unfinished work in the tree; nothing was red because of it.

- `node tools/verify.mjs --only check`: exit 0 (214 fixtures of 40 checks)
- `node tools/verify.mjs --only typecheck`: exit 0 (48 of 48 tasks, 31 from the cache)
- `pnpm exec vitest run packages/config packages/api-contract`: exit 0, 71 files, 1,817 tests passed
- `pnpm exec vitest run` of `microsoft-connector`, `oauth-refresh`, `oauth-job` and `tools/seed/platform` (`.test.ts`):
  exit 0, 4 files, 167 tests passed

Not run: the full `pnpm verify`, lint, `isolation/oauth.test.ts` (read only), browser tests, any live check.

## Stays open

- TIMPVM-F3 in `refresh.ts` (TOAU); TIMPVH; TIMPVW's duties.
- BUILD_REPORT says TIMPVMS13 "is being repaired": it needs that step's result when it closes.
- From memory, never tried: two secrets valid side by side, `invalid_client` for an expired secret, what a token carries of
  earlier permissions, what the administrator's address asks for, long codes for work accounts, the meanings of a 404.
- `docs/RUNBOOK.md`, "an OAuth refresh failed", does not say that putting the secret right heals no code-flow connection;
  the file is outside this step.

No process of mine is running (the database cluster was running before).
