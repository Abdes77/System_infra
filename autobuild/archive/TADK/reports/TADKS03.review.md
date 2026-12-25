# Review of TADKS03 · `checkPlan`, structure

`checkPlan` could throw in two cases, although the step promises that it never does. Both are fixed and tested. The rest of the step holds.

Checks: exit 0

(`pnpm test packages/ads/`: 4 files, 319 tests passed. `node tools/verify.mjs --only typecheck`, `lint` and `check`: each exit 0. `tadk-checks.mjs signatures checkPlan planHash`, `exports TADKS03`, `time 30` (2.1 s) and `mended TADKS03`: pass. No full verify, as TADK-common.md says: code changed only in `packages/ads`.)

## Problems found

1. **High: a plan within the size limit made `checkPlan` throw a `RangeError`.** Zod passes the issues of a member on as the arguments of one call, and that overflows from about 120,000 issues. Seen with 125,000 wrong negative keywords, and with 80,000 empty ad groups. This is plain JSON, so an AI's answer could cause it. The paths are now collected by a walk over the same Zod schema (`shapePaths` in `packages/ads/src/plan.ts`). Two workarounds for Zod (the list length as a refinement with `when`, and `whole` without `z.int()`) were no longer needed and are gone. New test: "answers for more problems than a call takes arguments".
2. **Medium: a getter that throws a revoked `Proxy` made `checkPlan` throw.** `error instanceof TooLarge` asks the thrown value for its prototype, which throws again. The size error is now one constant, compared by identity. New case in "hostile values".
3. **Low: unknown members with whole numbers as names came in number order,** not by name as docs/DECISIONS.md says. They are now sorted by name. New test: "unknown members come by name, numbers too".

I saw 1 and 2 fail on the step's code with a scratch test, since removed. For 3 I read the code and did not run the old version.

## Left as it is

- **The number of problems has no limit,** because Q41.104 wants all of them. 87,000 empty campaigns fit in 262,144 bytes and give 1,218,005 problems (6.7 s before this change; the whole scratch set of 18 values now takes 3.5 s). Whoever shows the list or gives it back to an AI must cut it; this is in docs/DECISIONS.md.
- **Time is bounded for JSON, not for every live object.** A getter that never returns, or a huge object of `undefined` members that is repeated many times, can still keep it busy. Neither can come from parsed JSON.
- The step's report still describes the list length as a refinement (under "Deviations"); that is no longer so.

## Worked out by hand

- 129,000 wrong negative keywords are 258,000 bytes and pass the size; they give 129,000 + 1 for the list = 129,001 problems. Agrees.
- 20,000 empty ads with 15 members each give 300,000 problems, and none for the list, because `ads_count` is a rule of its own. Agrees.
- 87,000 empty campaigns with 14 members each: 1,218,000 + 1 for the list + 4 missing members of the plan = 1,218,005. Agrees.
- 50,000 control characters are 6 bytes each in JSON: 300,000 bytes, so `too_large`. Agrees.
- 2100 is no leap year, so 2100-02-29 is `shape`; 2028-02-29 is valid. Agrees.

## Also checked

- Every member, fixed list and limit of design 14.4 against the schema; each limit left out of `shape` has a code in Q41.105 or Q41.106.
- The size comes first and alone; the count made while copying is never higher than the canonical JSON.
- `__proto__`, inherited members, `toJSON`, lone surrogates, and that a getter is read once.
- `src/hash.ts` and the test against WebCrypto; the exports; the six decision lines of the step.
- There are no `Mended:`, `Fixture corrected:` or `Reference corrected:` lines. No file was copied, no secret is in the change, and no frozen contract file was touched.

Changed by this review: `packages/ads/src/plan.ts`, `packages/ads/test/plan-shape.test.ts`, `docs/DECISIONS.md` (one line).
