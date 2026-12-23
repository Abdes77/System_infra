# TADF2S11 · [after TADR] Connected accounts, Pages, managed accounts, with the real wire

Brief to be corrected from TADF2S05.

## Outcome

Connecting an account, choosing a Page and creating an account of ours run through the merged core with the real wire and a simulated Meta, over all pages, all refusals and all lost answers.

## Read

- `autobuild/steps/TADF2-common.md`; `docs/DECISIONS.md`, "TADF2: names that differ from the specs"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1505 Q41.1506 Q41.1551`
- `packages/server/test/advertising/platforms/shared/{connect,run,speaker}.ts` and its `cases/*.json` for these requirements; `packages/server/test/advertising/platforms/meta/speaker.ts`

## Owns

- `PT/connect.test.ts`, `PT/pages-run.test.ts`, `PT/managed.test.ts`, `PT/run/*.ts`, `PT/cases-run/*.json`
- `PT/speaker.ts`, `PT/speaker/*.ts` (repairs only, named in the report)

## Settled

- The runner is TADR's; `PT/run/` holds only Meta's own: the `look` into the simulated world, the asking of `refusalOf` before the world acts, a `ready` manager row with digits as id.
- The five points of Q41.1505; the points 2, 3, 4 and 6 of Q41.1551: 3944, `list_truncated`, five accounts and the sixth (`open_by_hand`), 3980 (no other account is tried), an answer lost before and after, an account not listed at once, two accounts with one marker.
- `opening.meta` stays false; a test sets it only in its own scratch world.

## Done when

- every shared case of these requirements runs for Meta or is listed as left out with its reason
- Meta's own cases above; a Page of another tenant's sign-in, of the request's text and of an account that is not connected is refused
- a Page call without the Page's token and with another Page's ends as Q41.1551, 2 says, and nothing exists afterwards
- `T` passes, and `node autobuild/steps/tadf2-checks.mjs tests` with the three test files
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S11` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Left out:`, `Provides:`

## Out of scope

- Changes and figures (S12), attacks (S13).
