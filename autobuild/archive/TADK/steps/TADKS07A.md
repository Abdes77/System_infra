# TADKS07A · Two contract members, and the pause of a dropped account

## Outcome

The chain session changed two types of design 14.5 on 22 December 2026 (section 11, points 21 and 22). The
kernel's types follow, and `planChanges` pauses by itself what still runs in an account that a new plan
version no longer names. Until now it only named such a campaign, and it would have gone on spending
until its end day if the caller forgot it.

## Read

- autobuild/steps/TADK-common.md
- docs/design/part-41.md, section 11 points 21 and 22 (`grep -n "^2[12]\. \*\*"`), and in 14.5 the types
  `LiveObject` and `GuardItem` (`grep -n "endDayMoved\|interface LiveObject"`)
- autobuild/SPEC.md lines 167 to 202 (Q41.108)
- packages/ads/src/change.ts, src/guard.ts, src/diff.ts; test/plans.ts, test/apply.ts, test/pairs.ts,
  test/diff-change.test.ts lines 340 to 420; `grep -n "fc.assert(" packages/ads/test/*.ts`

## Owns

- packages/ads/src/change.ts and src/guard.ts (one member each), src/diff.ts; packages/ads/test/** but the
  files below; docs/DECISIONS.md (new lines at the end)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, test/fixtures/keys.json, any other package
  or tool. No assertion gets weaker.

## Interfaces

- `LiveObject.platform: AdsPlatform`, after `accountId`. The design writes `Platform`; the kernel's name for
  this type is `AdsPlatform` (14.4). `GuardItem.since` is
  `{ day: string; previousMaxMinor: number; endDayMoved?: true } | null`. Nothing reads the second one yet.
- `planChanges`: every change of an object that exists carries the object's own `platform`. What still runs
  and is not in the plan is paused with `plan_pause` also when no campaign of the plan is in its account; of
  a campaign that stops nothing under it is named, as before. Only `ours` objects of this plan.
- `account_unknown` with `reason: 'still_runs'` stays only for an object whose `platform` is none of the six
  (a wrong row of a database): it cannot be placed, and the caller must stop it.
- A live campaign whose `platform` differs from the plan's under one key in the same account is now visible:
  `changed_in_place` with `params.reason: 'platform'`, and it is left alone as one in another account is
  (Q41.108).
- `fc.assert` of fast-check 5 gives a promise. Wait for it (`await`, the test `async`) in change.test.ts,
  diff-create.test.ts, landing.test.ts and wherever else it stands alone; show with a broken property that
  the failure then carries the test's name. The gate looks for it from now on.
- The comments in `src/diff.ts` that speak of the missing platform are put right.

## Done when

- two fixed cases: the new version drops an account's last campaign (one `plan_pause` with that account and
  its platform, no problem; applied and asked again: nothing); the account's only campaign is not ours
  (nothing planned, no problem). And: the dropped account's campaign is already paused; it belongs to
  another plan; two dropped accounts at two platforms
- the test that expected `still_runs` for a known platform now expects the pause; one with an unknown
  platform keeps it. The property over 2,000 pairs (`test/pairs.ts`) also drops whole accounts, and after
  applying nothing of ours outside the plan runs
- `node autobuild/steps/tadk-checks.mjs types`, `... signatures planChanges`, `... exports TADKS07A` and
  `... time 9` pass; typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- What `endDayMoved` costs and who writes it (TADKS09, TADKS10).

For the reviewer: look for an active object of ours that is neither in the plan, nor paused, nor named.
