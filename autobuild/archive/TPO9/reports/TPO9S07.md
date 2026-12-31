STATUS: DONE

`slotsBetween` and `slotRoom` are in `packages/posts/src/slots.ts`. `src/time.ts` has `offsetOf`, built on `tzOffset` of `@date-fns/tz`.

Done when:
- 10,000 generated plans over 3 weeks, in five tests (same answer twice, `min(perWeek, slotRoom)` in weeks without a change of clocks, 3 hours apart, at most 3 a day, inside the hours as judged with `Intl`, a cut span gives the same): `pnpm test packages/posts/test/slots.test.ts` -> 40 passed.
- Written cases with UTC instants (Stockholm, New York, Lord Howe, Troll, Kathmandu, New Year, 00:00-23:59 on five days and on one): same run, passed.
- Every zone of `Intl.supportedValuesOf('timeZone')` in the 2027 weeks where its offset changes: same run, passed.
- 200 ids give at least 100 different first minutes: same run, passed.
- Gate: `node autobuild/steps/tpo9-checks.mjs step TPO9S07` -> "tpo9 step TPO9S07: ok"; `pnpm install --frozen-lockfile` exit 0; `pnpm test tools/checks` -> 420 passed, exit 0 (vitest also prints that Vite servers keep it from exiting); `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` -> exit 0.

Package tests: 10 s (`pnpm test packages/posts`, 1249 passed). Full `pnpm verify` not run, as the brief says.

Search (rule 14): the brief fixes `tzOffset` of the installed `@date-fns/tz` (MIT, in the catalog). Nothing else was searched or copied.

Deviations:
- `test/surface.test.ts`: the dependency list is now four (adds `@date-fns/tz`, which the brief asks for).
- A slot is compared with the nine pattern slots before it, not only the last one. The result is the same for ordinary clock changes; it also keeps the order right for a zone that skips a whole day. A slot that a gap at midnight carries into a day that already has 3 is left out too.
- `slots.ts` counts days from the milliseconds and needs no `Date`. A bare offset such as `+01:00` is refused as a zone.
- The rule `posts-core` named in the brief was not found under `tools/`; `test/pure.test.ts` holds the purity.

Skipped: none.
