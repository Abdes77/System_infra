# TADF2S11 · [after TADR] Connected accounts, Pages, managed accounts, with the real wire

Brief to be corrected from TADF2S05a.

## Outcome

Connecting an account, choosing a Page and creating an account of ours run through the merged core with the real wire and a simulated Meta, over all pages, all refusals and all lost answers.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1505 Q41.1506 Q41.1551`
- `packages/server/test/advertising/platforms/shared/{connect,run,speaker}.ts` and its `cases/*.json` for these requirements; `packages/server/test/advertising/platforms/meta/speaker.ts`

## Owns

- `PT/connect.test.ts`, `PT/pages-run.test.ts`, `PT/managed.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`
- `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/fixtures.ts` (repairs only)

## Settled

- The runner is TADR's; `PT/run/` holds only Meta's own: the `look` into the simulated world, the asking of `refusalOf` before the world acts, a `ready` manager row with digits as id.
- The five points of Q41.1505; the points 2, 3, 4 and 6 of Q41.1551: 3944, `list_truncated`, five accounts and the sixth (`open_by_hand`), 3980 (no other account is tried), an answer lost before and after, an account not listed at once, two accounts with one marker.
- `opening.meta` stays false; a test sets it only in its own scratch world.

## Done when

- **Paper, asked for by the gate word for word.** The full verify is made with the command of `TADF2-common.md`, section 3, and no other: its log is `.tmp/tadf2-verify-TADF2S11.log` and ends `TADF2-EXIT 0`. Before you hand in, `node autobuild/steps/tadf2-checks.mjs paper TADF2S11 <a copy of the report>` says `ok`. Each of these stands at the start of a line of the report, with an answer or "none": `Verify: exit 0` (alone on its line), `For the screens:`, `Rule 14:`, `Left out:`, `Provides:`
- every shared case of these requirements runs for Meta or is listed as left out with its reason
- Meta's own cases above; a Page of another tenant's sign-in, of the request's text and of an account that is not connected is refused
- a Page call without the Page's token and with another Page's ends as Q41.1551, 2 says, and nothing exists afterwards
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S11` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0

## Out of scope

- Changes and figures (S12), attacks (S13).
