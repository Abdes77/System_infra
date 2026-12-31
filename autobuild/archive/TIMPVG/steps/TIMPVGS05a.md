# TIMPVGS05a · Repairs of the two Google connectors

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate wants a passing test in every describe named
under "Done when", none failed, skipped or todo, a type check, and the three phases. Run them as the gate does, two at once:
`(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then
`node tools/verify.mjs --only check`.
The repository's typecheck leaves test files out, so check yours as the gate does (add every other test file you change):
`mkdir -p .tmp && printf '%s' '{"extends":"../tsconfig.base.json","compilerOptions":{"types":["node"]},"files":["../packages/server/test/intake/sources/google-connectors.test.ts"]}' > .tmp/google-ts-TIMPVGS05a.json && pnpm exec tsc --noEmit -p .tmp/google-ts-TIMPVGS05a.json`

**No full `pnpm verify` in this step**: the full run of TIMPVGS07, which owns other files, covers this one too and its gate
looks for this step's test file in it. Run instead, once, last: every test file under `packages/server/test/connectors`,
`packages/server/test/intake/sources`, `packages/server/test/procedures` and `packages/server/test/workflows/connector-step.test.ts`.
Write its counts in your report. Raise no limit. Stop what you started.

**Reviewer.** You did not see the work and you are asked to break it, not to agree with it. A stronger reading found M1, M2, M3
and N1 below in code that two short reviews had passed. So: run the step's tests yourself; read
`connectors/oauth/flow.ts`, `store.ts` and `revoke.ts`, `connectors/call.ts` to its end, `procedures/connections.ts` (the sign-in, the test and
the removal) and `workflows/steps/callConnector.ts`; follow each operation of both connectors to **everyone** who can call it; take each
regular expression, shared object and address in google.ts and try an input against it in a throwaway test that you delete; undo each repair for a
moment and see that a test turns red. Write in your report what you ran, what you read and what you tried that held.

## Outcome

A token of any form Google may use reaches Google unchanged; removing a connection ends that connection only; no two answers
share an object; and who else can call an `import_*` operation is written down truly and held by a test.

## Read

- packages/server/src/connectors/types/google.ts and the files named for the reviewer above
- docs/THREAT_MODEL.md "Data from a connected platform (track TIMPV1)", its paragraph "The workflow gap, until TIMPVH"
- google-sheets-connector.test.ts, google-contacts-connector.test.ts, fakes/google-contacts.ts lines 370 to 600, workflows/connector-step.test.ts (how a step is run in a test)

## Owns

- packages/server/src/connectors/types/google.ts; packages/server/test/intake/sources/google-connectors.test.ts (new)
- changes in google-contacts-connector.test.ts, google-sheets-connector.test.ts and the three fakes `google*.ts` with their tests, where a repair asks for them
- the paragraph "The workflow gap, until TIMPVH" of docs/THREAT_MODEL.md (the chain session asked for this correction); two new lines in docs/HUMAN_TODO.md, section "Part 40:
  switching in (imports)", after 12.TIMP-9; `- TIMPVGS05a:` lines in docs/DECISIONS.md, and there the correction of this track's own lines that this step makes untrue

## Do not change

The workflow engine, `connectors/call.ts`, `registry.ts`, `oauth/`, `store.ts`, `procedures/`, and every file of TIMPV1 beside that one paragraph.

## Interfaces

**M3, the token.** `TOKEN` refuses characters a token may hold, and then no second page is ever read. Take every printable
ASCII character but the space and the two braces: `/^[!-z|~]{1,16384}$/`. The braces stay out because the gate fills `{{secret:…}}`. The value still goes in only through
`URLSearchParams`, as one parameter on the fixed host. The fake of Contacts gets a switch with which its page tokens and sync tokens hold
`& = # ? % / + ^ " < > \ |` and take its own form back; the default stays. Correct the head of google.ts and the tests that call such a token a fault.

**M2, the removal.** Ruling: neither connector has a `revokeUrl`. At Google a revoke ends the person's whole grant to our app, so removing one connection would sign out that
person's others, in other workspaces too. Removing one deletes our tokens and says nothing to Google. The host `oauth2.googleapis.com` stays (the token address). This leaves
Q40.246, which asks for the revoke address: one DECISIONS line says so, with the reason, and replaces the "known limit" line about it. The line also keeps the words
for the later screen: "Removed here. To take back the access at Google too, open your Google Account, Security, Third-party connections. That ends it for every workspace that uses it."
(from memory; not checked). Correct the head of google.ts.

**M1, somebody else's sign-in.** A person who may build workflows can call an `import_*` operation of a connection that another person signed in, and keep
a page of that person's contacts or sheets in the run. `build` is not told who calls, so google.ts cannot refuse it, and the engine
is not ours: do not try. Instead:
1. a **tripwire** test: a real workflow step calling `import_page` on such a connection is answered today. Its name and comment say that it states a gap, not a
   wish, and that TIMPVH turns it into the refusal (`connector_refused`, no request made). Prove the same way what is refused today, a data source and a scheduled import
   (no `rows`), with a test for all operations of both connectors.
2. THREAT_MODEL: the sentence that the `http` connector gives the same ability today is not true for a sign-in: there the builder uses a key the workspace entered; here it is the
   personal grant of a colleague, who never agreed to it. Write what is so, what the person can reach, and the rule of 3.
3. the rule, in DECISIONS and as `12.TIMPVG-1` of HUMAN_TODO with a `Confirm:` line: **`intake.google_sheets` and `intake.google_contacts` are granted to no workspace,
   a test workspace included, before TIMPVH is in main.**

**L3, one quota.** As `12.TIMPVG-2` of HUMAN_TODO with a `Confirm:` line: one Google project means one quota for all workspaces together, and the platform has no pace of its own over them;
before customers get it, look at the quota in the Google Cloud console and ask for more if needed. The same in one DECISIONS line as a note for TIMPVH.

**N1, the shared answer.** `readingOr({ rows: [], … })` gives every empty answer the same array. Make the value fresh for each call, in every
operation of both connectors (a function in place of the value); a test changes one answer and reads the next.

## Done when

- google-connectors.test.ts has the describes `tokens` (through the real gate: `& = # ? % / + ^` arrive as one parameter, unchanged, for page tokens and sync tokens, over two pages; braces, space,
  control characters, non-ASCII and 16,385 characters are refused with no request made), `removal` (through the real procedure or the functions it calls: no request to Google, outcome `none`, no
  row and nothing of either token left in the store, another connection of the same person untouched), `who can call` (the tripwire and the refusals) and `fresh answers`
- the threat model, HUMAN_TODO and DECISIONS have their texts; no line of another track is changed beside the one paragraph
- the type check and the three phases pass

## Out of scope

The refusal itself (TIMPVH), a pace over all workspaces, any screen, the sources.
