VERDICT: ok

Independent look at the join of TIMPVG, TIMPVM and main, HEAD a34641293, 25 December 2026. Nothing in the code, catalogs, registrations or tests is lost, doubled or misplaced. Four sentences are no longer true once the two tracks stand together (one is about secrets). None blocks the merge; repair them in the same pull request.

## What I looked at

- All three merges (d060fa818, 10ed01d0f, HEAD) and the repair 2ceb8a7a9. For each file that both sides changed (15, 20 and 2 files) I counted every line: base + what each side added - what each side removed, against the result. The only differences:
  - the title of the key list in `contract.test.ts` (one longer title, in the right order);
  - `autobuild/kpi.json` is main's;
  - `docs/acceptance/suites.json`: main's in the places of the conflict, TIMPVG's newer `check:selftest` entry kept.
- Files changed by one side only: all are that side's version. Four files the tracks still had are gone because main deleted or moved them (`packages/tax/src/starter.ts` and its test, two files in `autobuild/wip`). Right.
- Catalogs, read with a parser that reports doubled keys: none doubled in `en.json`, `ar-XB.json` and the server's `en.json`. Every text of the two tracks and of main is there unchanged (51 of TIMPVG, 31 of TIMPVM, 385 of main). No notice name is used by two sources, so no text naming Google can show for Outlook, or the reverse.
- Read: the joined code files whole; the changes in THREAT_MODEL, HOWTO, HUMAN_TODO, FINDINGS, FABLE_OWED and most of BUILD_REPORT; parts of ARCHITECTURE; of DECISIONS and KPI_LOG only the places and a search for sentences that count or contradict. Order is main, TIMPVG, TIMPVM everywhere. No new item number is doubled in HUMAN_TODO. The table rows of HOWTO stand in the right table.
- Feature keys: the three new ones say "off unless granted" and stand in no plan, seed or template; only the connectors and sources name them.
- `git diff 81f121ef7 HEAD -- packages/server/src/connectors/call.ts packages/egress` is empty (main changed neither).
- Frozen contract files: none differs from main; `frozen.mjs --reviewed` exit 0 (54 files).

## Findings

1. **Low to medium, `docs/BUILD_REPORT.md` line 7747 (TIMPVM, "Not verified").** It says a token sent back "in `\u` escapes reaches a page". TIMPVG's cleaning in `call.ts` closed that; the same file (line 7681), THREAT_MODEL and FINDINGS (TIMPV1-F2) say so. Tried: with the access token also echoed in escapes, the H11 tests of `microsoft-harden.test.ts` stay green (3 passed).
   Proposal: "- A token sent back split, in base64 or in another form than JSON escapes reaches a page (as for TIMPV1; `docs/THREAT_MODEL.md`)."
2. **Low, `packages/server/test/intake/sources/microsoft-harden.test.ts` lines 1833-1834 and 1853, and `autobuild/handoff/TIMPVM/HANDOVER.md` lines 45-46.** The comment calls the escaped access token "a known limit of every connector", and the test leaves that form out. No longer true.
   Proposal: in `echoing`, replace the mark by `${escaped(oauthRefreshToken)} ${escaped(oauthAccessToken)}`; `const all = 10`; comment: "Both tokens also stand there in escapes, which only the cleaning of the parsed answer finds." Comment above `all`: "Four forms of each of the two values, and each in escapes." I ran this change: green. In HANDOVER write that S10c is in and the form is covered.
3. **Low, `docs/ARCHITECTURE.md` line 12102.** "The second vendor on the source interface" is false: Pipedrive and Google stand before it.
   Proposal: "Another vendor on the source interface: ...".
4. **Low, the gap until TIMPVH is told per track, not for all three keys.** `docs/design/part-40-sources.md` lines 263-265 name only `intake.microsoft_contacts`; THREAT_MODEL "The workflow gap, until TIMPVH" (from line 1420) names only the two Google sources as sign-in connections.
   Proposal: in part-40-sources add "`intake.google_sheets` and `intake.google_contacts` are granted to no workspace before it, a test workspace included." In THREAT_MODEL add "For `microsoft_contacts` see 'Data from a person's Outlook address book (track TIMPVM)'."
   For the chain to know: the two rules differ. Google: no workspace, not even a test one (12.TIMPVG-1). Outlook: no customer, but a test workspace with made-up contacts is allowed (12.TIMPVM-6). That was so in the tracks; it is not a fault of the join.
5. **Note, BUNDLE.md, "Only `pnpm lint` says so".** Not right: two tests turn red as well (table, c and c2). They are run by `pnpm verify`, so the trap is caught twice.

## Planted faults (each restored)

"Narrow set": config, api-contract, i18n, both `registry.test.ts`, `microsoft-notices.test.ts`. For c, c2, d1, d2 and e2 also the "built-in texts" tests of `google-harden.test.ts`. Other tests could be red too; they were not run.

| Fault | What turned red |
| --- | --- |
| a1 `intake.google_contacts` removed from features.ts | `contract.test.ts` "feature keys"; 10 more test files do not load, both registry tests among them |
| a2 `intake.google_sheets` moved behind the Outlook key | `contract.test.ts` "feature keys" only |
| b1 `./google_contacts.ts` removed from sources/index.ts | sources `registry.test.ts` "holds exactly the built-in sources, in registration order" |
| b2 `./microsoft_contacts.ts` removed | the same test; `microsoft-notices.test.ts` does not load |
| c doubled `importNotices` in en.json only | biome `noDuplicateObjectKeys`; `i18n.test.ts` "ar-XB is up to date"; `google-harden.test.ts` "every notice code in the two sources has a sentence in both languages" |
| c2 doubled in en and ar-XB, as git merged them | biome on both files; the same two tests |
| d1 Google text `link_not_valid` removed from en | biome green; the same two tests |
| d2 Outlook text `folder_gone` removed from en | biome green; `i18n.test.ts` "ar-XB is up to date"; `microsoft-notices.test.ts` "every code has one sentence in en" and "NOTICES.md has the same codes" |
| e1 `./google.ts` removed from connectors/types/index.ts | connectors `registry.test.ts`, 5 tests |
| e2 the `google_contacts` names removed from the server's en.json | narrow set green; `google-harden.test.ts` "the two objects of contacts have the same names in the server and for a screen" |

No planted fault stayed unseen.

## What I ran, on HEAD

| Command | Result |
| --- | --- |
| the vitest run named in the task | exit 0, 120 files, 4,578 passed, 0 failed, 607 s, first try |
| `verify.mjs --only lint`, `check`, `typecheck` | exit 0 each (typecheck took 0.7 s, so probably from its cache) |
| `frozen.mjs --reviewed`, `e2e-gate.mjs --reviewed` | exit 0 each |

## Not checked

- The full `pnpm verify`, `pnpm test:e2e`, `test:a11y`, every KPI (K1 too) and the live tests were not run on this HEAD.
- The tracks' own code was not reviewed, only how it was joined. TIMPVM's own S13 repair still wants its second look.
- The archive reports, step files and plans of the tracks were not read. The recipe in BUNDLE.md for making the join again was not repeated.
- BUNDLE.md does not cover the last merge (main 8a8fd3a7b); I checked it from the commits: DECISIONS and HUMAN_TODO are whole.
