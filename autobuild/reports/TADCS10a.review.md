# Review of TADCS10a

Four problems were found in `nextTargetStep` and mended there; three behavioural ones have a test each. `nextTie`, `tieAfter`,
`mayMakeTarget`, `routeIdOf`, the names and `showsResults` hold against the brief and needed no change.

## Found and mended

1. **Serious: a second target of ours after an account was connected again.** Our name holds our account id, so it changes when a
   closed account is connected again (default 15). The list was searched for the name of today, not for the one in the row. Order:
   `createConversion` lost, account closed and connected again, two lists that show the target under the old name: `make`. Now
   the row's name counts once there is a row. The caller has to send `row.name` too.
2. **Serious: a certain refusal, or a request held back for a time, never ended.** The wait was counted from `now` at every call,
   so with the same answer `nextTargetStep` said `wait` for ever. `TargetRow` has a new optional `nextAt` (column `next_at`, as at
   the tie): when it is reached the step is `make`, with `lostBefore` kept.
3. **Medium: a taken name at TikTok was not seen as one.** Its wire gives a name that exists the class `invalid`, code 40002
   (`packages/ads-wire-tiktok/test/fixtures/createConversion/error-name-exists.json`, not confirmed by TikTok). The step waited 24
   hours again and again, and staff were never asked. A name is all we send there, so `invalid` at TikTok is now handled like
   `conflict`: next number, at most 3 times, else `choose`. Another fault TikTok calls `invalid` also ends at staff.
4. **Small, comment only:** the comment on `list` asked for a list read after a *lost* request. It is needed after a refused one
   too: an old empty list would lead to the next number beside a target that stands there.

## The two questions of the brief

- **Two targets of ours for one kind.** Besides 1, these orders remain:
  - Lost, two lists 60 seconds apart without the name, made again, and the platform accepts the name twice: the brief's own rule.
  - Lost, made again, name taken, staff asked, staff choose `new`, name taken, empty list: the next number. This is a decision of
    staff and was left: keeping `lostBefore` there would ask them for ever. Results go only to the target taken.
  - The caller gives a list from before the lost request: the 60 seconds then begin too early. Only TADCS10b can prevent it.
- **A target that is not ours.** None is taken except one with exactly our name, as the brief says; the route decides on that one.

## For TADCS10b

- Fill `nextAt` from `next_at`, and empty `next_at` when `making` is committed. An old instant left there makes the request again at
  once after a refusal.
- Look for, send and store `row.name`; `targetName` is for a new row or a new number.
- After a taken name with other targets in the list, `new` sends the same name again and staff are asked again (the brief: "as any
  other"). `chooseTarget` with `new` should then take the next number.
- The points 1 to 5 under "What TADCS10b has to keep to" in the builder's report stay valid.

Lines for docs/DECISIONS.md:
- TADCS10a: `nextTargetStep` looks for the name in the row, not the one of today, and takes the row's `next_at`, so that a refusal is asked again when its wait is over.
- TADCS10a: `invalid` from TikTok's `createConversion` is handled like a taken name, because TikTok names no code for it.

## Checked

- `tadc-checks.mjs free`, `tests` (both files, 31 passed), `attacks TADCS10a`, `scope TADCS10a`: ok
- `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- The full `pnpm verify` was not run (TADC-common.md section 1).
- No frozen file, attack case or oracle was changed; no test was loosened; nothing was copied, so `THIRD_PARTY.md` needs no row.

Changed after the full run:
- `packages/server/src/advertising/results/targets-rules.ts`
- `packages/server/test/advertising/results/targets-rules.test.ts`
