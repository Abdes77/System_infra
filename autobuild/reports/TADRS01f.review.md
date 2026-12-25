# TADRS01f: review

Verify: exit 0

(Run again over the reviewed code: 2,960 s; 2,487 test files passed, 34 skipped; 110,605 tests passed, 63 skipped. An earlier run of this review was killed by a restart of the container and counts for nothing.)

## Found and changed

1. **Medium, `withContractNames` broke a speaker that keeps notes by object.** `say` and `refusalOf` got a renamed copy of what the speaker had heard. TikTok's speaker, on its branch, finds its notes by the very object `hear` returned (`WeakMap<Heard, …>` in `speaker-change.ts`, `speaker-read.ts` and `speaker-leads.ts`) and throws "not heard here" for any other in the first two. Its own extra operations carry the full names already, so it needs no table today and nothing was broken yet; the next speaker with bare names and such notes would have been. `PS/names.ts` now hands back the original object. A copy made by somebody else still gets the bare name, as before.
2. **Low, a name outside the table could come back as another one.** With a table that gives a bare name the name of an operation the speaker already hears without it (`{ other: 'getObject' }`), `getObject` was heard as such and came back to `say` as `other`. The same change repairs it for everything the wrapped speaker heard. No table of the three tracks does this.
3. **Low, two comments that contradicted each other.** `SpeakerLook` said a speaker that needs a missing member throws; `isVideo` says "Left out: none does". The first now adds "unless the member says what "left out" means".

Tests for 1 and 2 in `PS/shared-types.test.ts`: two cases, red before the change with "not heard here" and green after it. A third case holds that a copy gets the bare name; it was green before too.

No frozen file, no contract file and none of the paths the builder could not change was touched.

## For the next builders

- **TADRS06b and every check that calls `say` or `refusalOf`:** hand over the object `hear` returned, not a copy of it (`{ ...heard }`). TikTok's speaker refuses a copy, wrapped or not. No type can say this.
- `withContractNames` keeps the heard object apart from the original: a change made to the renamed object after `hear` does not reach the speaker.

## Checked without a finding

- Every added member against the brief: all optional or new, nothing renamed or removed. The 19 kinds are the words of `ObjectIdKind` in `cd34e15db:autobuild/steps/TADSS07b.md`, in the same order.
- The toy speaker, look and kit of TADRS01a compile unchanged. The signatures quoted in `.tmp/tadrs01f` fit, also after the change (`tsc`: no error).
- LinkedIn's `raising.ts` is the same as on its branch today: no problem with full names, 14 with bare ones. Meta's nine bare names stand in `metaAds`, `metaInstagram` and `metaLeadSubscription`, as the report says.
- What the comments of the look promise is what the brief of TADRS06b has its `look.ts` give.
- The two test files of `packages/records` are identical to commit `9bd16328a`, as `TADR-common.md` section 3 allows; their expectations are kept, the waits moved into hooks.
- `C quick PS/` (82 tests; typecheck, lint, check exit 0), `C types`, `C free`, `C scope TADRS01f`, `C verified TADRS01f`: ok over the reviewed code. `C report TADRS01f` with its four labels: ok.
- No secret, no copied file, nothing for `THIRD_PARTY.md`.
