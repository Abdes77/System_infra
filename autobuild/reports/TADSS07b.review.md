# Review of TADSS07b

Three findings, none severe: one gap in the interface and two holes in the guard tests. All three are repaired. No runtime behaviour was changed.

Changed after the full run: packages/server/src/advertising/binding.ts, packages/server/test/advertising/binding-setup.ts, packages/server/test/advertising/binding.test.ts, packages/server/test/advertising/wrapped-only.test.ts
Fable owed: none

## Found and changed

1. **Medium: `GroupPlaces.adGroupId` did not say whose id it is.** `ApplyFacts` holds both our ids and the platform's, so TADSS09b (which fills it) and the bindings (which read it) could have chosen differently. The brief leaves it open. Chosen: the platform's id (`externalId` of the row), as `adGroupId` is everywhere in `wire.ts` and in `tieConversion`; null means still to be made. Comments of `adGroupId` and `planKey` in `binding.ts`, and a line "TADSS07b (review)" in `docs/DECISIONS.md`. No test: only the comments changed, not the types.
2. **Low: the source tests overlooked code behind a comment.** `withoutComments` dropped every line that begins with a comment, so `/* once */ registerAdsBinding(google);` was not seen by `wrapped-only`, `seams` or the platform test. Now only the comment goes. New test in `wrapped-only.test.ts` with four calls and three mere comments.
3. **Low: a second way to `AdsPlatform` was not found.** `import type * as wire from '../wire.ts'` and `export * from './wire.ts'` bring the wire's type in without naming it. Now refused outside `transport/`; three planted cases in `binding.test.ts`.

## Checked

- **Interface, member by member, with comments**: Q41.1103, Part A (Q41.1519), the replan of the brief, contract sections 11 to 15. All members are there; the 19 kinds of `ObjectIdKind` are the brief's list. The comments that differ are those the report names, and each follows the replan.
- **Start-up refusals**: every one the brief lists throws, and the bounds themselves are accepted. An undefined lag or delay in `capTraits` fails closed.
- **`AdsObjectRow`** against `tenant.ads_objects`: names, null or not, and the closed lists of the checks agree.
- **`leads.subscription`** against `packages/ads-wire-meta/src/page-fields.ts` on `claude/final-build-tadf2`: `seen: unknown` carries the wire's whole reading. In this checkout `subscribeLeads` still takes `{ identityId }` alone, as the report says.
- **A managed start on paper, from `facts` alone.** Nothing is missing for any of the five:
  - Google, Meta: budget and end day (`campaignRow`, `adGroupRows`), `places`, `cap`, `account.shareLeftMinor`.
  - Microsoft: the same, and the ad groups' ids for its reads of places. This is where finding 1 showed.
  - TikTok: budget and end day of campaign and ad groups, `places` with country. Its balance is the core's to judge.
  - LinkedIn: `campaignRow`, the one ad group with budget, end day and `ours`, `done` of this run, `ctx.now`.
- **A platform type declared once more in the server**: none outside `wire.ts`, searched by hand too. None of the types compared in `ONE_PLATFORM` is `any`, so the comparison says something.
- **Decision lines** of 25a, its review, 02d and 02c: as their reports have them.
- **Security**: no secret, no query, no route in this step. The test seam throws unless `APP_ENV` is `test`, like the two older seams.

## Commands, after the changes

- `tads-checks.mjs tests` with the six files: 6 files, 116 tests passed.
- `phases.mjs`: typecheck, lint and check exit 0. `tads-checks.mjs scope`: ok.
- `pnpm test packages/server/test/advertising/transport`: 18 files, 1,268 tests passed; `tads-checks.mjs contract`, `attacks --step TADSS07b`, `needs tadk tadh`: ok; `pnpm install --offline --frozen-lockfile`: exit 0. These ran before the last correction of the pattern in `binding-setup.ts` and a formatting of `binding.test.ts`, which none of them reads.
- Not run: the full `pnpm verify` (contract section 1); the rest of `test/advertising` and `test/connectors`, for which the builder's run stands.

## Noted, not changed

- `docs/ARCHITECTURE.md` line 11261 and `docs/HOWTO.md` line 2818 still say that `wire-types.ts` is byte for byte the contract file. It is now a re-export of `wire.ts`, which is. These are TADH's lines; a closing step may correct them.
- A joined change has no `effect` of its own in the facts. TADRS05b plans for it and takes null, the strict side.

Frozen contract files changed: none. Protected paths changed: none. `THIRD_PARTY.md`: no row needed, nothing was copied.
