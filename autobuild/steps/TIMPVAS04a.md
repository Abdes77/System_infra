# TIMPVAS04a · Harden: signing in, refreshing, switches, tenants, the direct call

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named under "Interfaces", none failed, skipped or todo, all tests of sources and connectors, a type check of the test file, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`. Run the gate's `tsc` line too.
No full `pnpm verify` here: TIMPVAS04 follows and the run at its end covers this step's files too, on one commit (order 159). Say so in the report.

**Reviewer: independent, Fable at high.** You saw neither the build nor this step. Start from the declaration of `airtable_signin` in types/airtable.ts and follow it through the OAuth code to every caller. Run the tests even if you change nothing, take each repair out and see red, plant faults of your own, and list what you ran and what you read. Rows for which the builder only wrote down today's behaviour: is it really today's, and is anything worse than the row says?
**For the orchestrator.** If this account's Fable usage of the week is above 70 %, the review runs on opus at high, so that nothing waits, and autobuild/FABLE_OWED.md gets a line: track TIMPVA, step TIMPVAS04a, "independent review of the Airtable sign-in, refresh, scopes and switches, done on Opus at high; Fable second look owed", the commits (COORDINATION.md section 13).

## Outcome

It is known, by a test each, what somebody gets who tampers with the sign-in, the refresh, the scopes, the switches or another tenant's ids. What was wrong in this track's files is repaired; what lies in closed files is pinned as a known gap and handed on by name.

## Read

- autobuild/SPEC.md Q40.266, Q40.271; autobuild/steps/TIMPVAS02.md "Interfaces" (keys, entries, what the direct call can do); the reviews of TIMPVAS02, TIMPVAS03 and TIMPVAS03b, and the reader's notes on H10, H11, H13 and H15 if there are any
- packages/server/src/connectors/types/airtable.ts, whole; packages/server/src/connectors/oauth/ (flow.ts from `readTokenAnswer` on; refresh.ts, above all the steps 7 to 9 and `refusal`); registry.ts lines 295 to 316; call.ts `prepare`; store.ts `createConnection`; intake/sources/run.ts lines 262 to 320
- packages/server/test/connectors/oauth-fake.ts; packages/server/test/intake/sources/harden.test.ts lines 1 to 215 (the pattern of A1: another tenant); kit.ts lines 640 to 705 and run.test.ts lines 1156 to 1230 (`tokenFor`, a gate wrapped with `setEgressForTests`)
- docs/THREAT_MODEL.md, its lines on connectors and OAuth

## Owns

- packages/server/test/intake/sources/airtable-signin-harden.test.ts (new)
- repairs with a test each in packages/server/src/connectors/types/airtable.ts, packages/server/src/intake/sources/airtable.ts, the fake and their tests
- `- TIMPVAS04a:` lines in docs/DECISIONS.md

## Do not change

`connectors/oauth/`, `call.ts`, `registry.ts`, `store.ts`, `run.ts`, everything of auth and permissions, oauth-fake.ts, the kit, tools/checks. A fault there is not repaired here: it goes into the report with file and line as **kind 1** for the orchestrator, who has it repaired and reviewed on Fable.

## Interfaces

Try each row and give the report a table `| H10 | what was tried | the test |`. Each row has a describe that starts with its name and a space (`H10 sign-in`). A test that only states a gap has a name beginning `known gap:`, and its comment says who closes it. The numbers H1 to H9, H12 and H14 are those of TIMPVAS04.

- **H10 sign-in**, from start to finish with the real definition: start, the browser's way back, finish, a read. Exactly the two scopes, S256, Basic, the exact addresses (assert Airtable's address, then send it on to the fake's `/token`); a wrong and a used `state`; **fewer** scopes than asked: what the person sees.
  **More** scopes than asked: the token answer also names `data.records:write`. `readTokenAnswer` stores whatever comes back and nobody compares it, so a person who edits `scope=` in the address could seal a token that writes under a connector that only reads: `known gap:` with today's behaviour, and that even then our operations build nothing but a GET. The report names it for the owner of the OAuth code; 12.TIMPVA-2 has only the two read scopes registered.
  The page writes `base64url(id:secret)`, our flow and Airtable's own example plain base64: say in the report for which secrets the two differ.
- **H11 refresh**: the pair changes with every use and the new one is stored; two reads at once with a dead access token make **one** refresh, since Airtable answers 409 to the second and may end a grant refreshed wrongly too often; `invalid_grant`, 409, 401 for the client, a token that dies in the middle of a read: a code a screen can explain, no second try with the used token.
  A refresh that **times out after Airtable took it**: refresh.ts counts it as passing and gives the lease back, the next try sends the same refresh token, Airtable has ended that pair and answers 409 or `invalid_grant`, and the connection is signed out until a person signs in again. The lease does not help here. `known gap:`, for docs/THREAT_MODEL.md and TIMPVW ("signed out" may come without anybody's doing; TIMPVAS05 writes both).
- **H13 switches and tenant**, for both entries. Through the source: with `intake.airtable` off nothing is called; with it alone a token connection is `connection_off`; the sign-in needs `connectors.core` and `connectors.oauth` besides. A key switched off between two slices ends the read at the next `openSource`, not in the middle of a slice.
  Tenant B opens the **connection id of tenant A**: `connection_off`, no request, no call record in B (as `A1` of harden.test.ts). B gives A's object key and A's cursor to its own connection: only what B's own token may see, or a refusal. Nothing of one connection stays in a module for the next.
- **H15 who can call directly**, all `known gap:`, all closed by TIMPVH for `import_*`: a workflow step can call `import_page` on a connection a colleague signed in; with `intake.airtable_token` alone and `intake.airtable` **off**, a token connection can be made, tested, and read by a workflow step, which is the very use the terms forbid. Data sources and scheduled imports are refused today, for every operation of both entries (an ordinary test).
  Therefore the rule for docs/HUMAN_TODO.md, which TIMPVAS05 writes: neither key is granted before TIMPVH, and `intake.airtable_token` never without `intake.airtable`.

## Done when

- the report has `## Looked at` with the rows H10, H11, H13, H15, `## Findings` (severity, repair, test), `## For TIMPVH and TIMPVW`, `Known limits:` and the line `Open at high: 0`
- airtable-signin-harden.test.ts and all tests under packages/server/test/intake/sources and packages/server/test/connectors pass; the figures of the source stay at 0
- the three phases pass

## Out of scope

The rows of TIMPVAS04; a change of the OAuth code or of the call path; the live service.
