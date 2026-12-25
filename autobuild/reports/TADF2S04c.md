STATUS: DONE

TADF2S04c: four pure files (`P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`), their three tests, and the new cases of `order.json`.

## Done when

- Full verify with the command of `TADF2-common.md`, section 3: `.tmp/tadf2-verify-TADF2S04c.log` ends `TADF2-EXIT 0` (66781 tests passed, 48 skipped). `tadf2-checks.mjs paper TADF2S04c` on this copy says `ok`.
- `countries.test.ts`, `names.test.ts`, `person.test.ts`, `cases/order.test.ts`: `node autobuild/steps/tadf2-checks.mjs tests <the four full paths>` gave 4 files, 1715 tests passed, `tadf2-checks tests: ok`. `T` (`pnpm test packages/server/test/advertising/platforms/meta`): 17 files, 4233 passed.
  - `countries.test.ts`: both sets against `countries.json`, the 34 codes of the wire's note, every country alone and as a radius, mixed lists, and `isUsPlace` for every form and every text the brief lists, with the ids of the `findTargets` fixtures.
  - `names.test.ts`: every case of `names.json`, `isFresh` at 59,999 and 60,000 ms, a future and an unreadable instant, spaces, and 300 generated inputs.
  - `person.test.ts`: every row of `errors.json`, and every error code of the wire's fixtures in both origins.
- `order.json` differs only as "The frozen cases" says. This command compares it with `HEAD` (before the commit of this step) and printed `before 143, after 173, marked 25, changedOtherwise [], added 30, addedWithFact 0`:

```
F=packages/server/test/advertising/platforms/meta/cases/order.json; node -e 'const {execSync}=require("child_process"),{readFileSync}=require("fs"),{isDeepStrictEqual:eq}=require("util");const F=process.argv[1];const a=JSON.parse(execSync("git show HEAD:"+F)).cases,b=JSON.parse(readFileSync(F)).cases;const m=new Map(b.map(c=>[c.id,c]));let marked=0,other=[];for(const o of a){const n=structuredClone(m.get(o.id));if(n?.facts.managedPlaces==="any"){marked++;delete n.facts.managedPlaces}if(!eq(o,n))other.push(o.id)}const added=b.filter(c=>!a.some(o=>o.id===c.id));console.log({before:a.length,after:b.length,marked,changedOtherwise:other,added:added.length,addedWithFact:added.filter(c=>"managedPlaces" in c.facts).length})' $F
```

  The 30 added are 26 of the places table (every id in it) and the 4 text cases.
- `tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04c`: each `ok`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each; full `pnpm verify` exit 0.

Verify: exit 0
Rule 14: nothing generic in this step
Not confirmed: none (no request or answer of Meta is written by this step)
Provides:
- `countries.ts`: `EUROPE: ReadonlySet<string>`, `NEAR_EUROPE: ReadonlySet<string>`, `needsEuropeanNames(places: readonly { country: string; radiusKm: number | null }[]): boolean`, `isUsPlace(place: { id: string; label: string }): boolean`
- `names.ts`: `interface Names { payor: string | null; beneficiary: string | null }`, `type NamesState`, `namesState(stands: Names, wanted: { payor: string; beneficiary: string } | null): NamesState`, `judgeNames(given: { origin; legalName; payerName }, stands: Names): { keep: true } | { set } | { refuse }`
- `fresh.ts`: `isFresh(readAt: string, now: string): boolean` (throws `not_an_instant`)
- `person.ts`: `type PersonNeed`, `personFor(code: string, at: { operation: string; origin: 'managed' | 'connected' }): { who; need; then } | null`
For the screens: none
Deviations:
- `judgeNames` takes a name of ours with a control character inside for missing (`dsa_name_missing` or `our_name_missing`), since `setDsaDefaults` of the wire refuses to send it. The brief does not say; recorded in `docs/DECISIONS.md`.
- The brief gives the comment of `FACTS` for `campaign` in one sentence; the line keeps its other two members (categories, bid) beside it.
