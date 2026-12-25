STATUS: DONE

The 22 stories, the interface of a home, the stand-in kinds, a memory home that plays both scopes, and 200 generated answers with what has to become of each.

## Done when

- **stories.test.ts tells the memory home both scopes, 20 and 18.** `node autobuild/steps/tab4-checks.mjs tests --told 'memory platform,memory tenant' --count '3:…/answers.test.ts' …/stories.test.ts …/answers.test.ts`: `80 tests passed, with every story, attack and count asked for`, exit 0. stories.test.ts also holds the exact list of ids per scope.
- **answers.test.ts proves the counts, that no two answers are equal, and that every `expected` is reached.** 15 tests: 100/20/20/20/40; every kind with every list in every group; every way to break a limit in all 12 pairs of kind and list; 200 different `raw`; each answer told to a memory home of its own, with state, codes, `startsAlone` and the calls of `prepare` compared. `KTB_SEED` repeats a set (the seed stands in the titles). An earlier version of the generator ran green with the seeds 1 to 12; after that two values changed (`features: 1`, `needsCard: ['no']`), and the final version ran with random seeds in the gate's run only.
- **Each story fails when the home breaks its promise.** 24 planted faults, see `Own faults:`; every one of the 22 stories is found by at least one, and a test says so.
- **The stories import nothing of `src/experiments/propose` and nothing of `@erp/experiment-rules`.** The test `know a home only through ProposalStoryHome` allows `@erp/experiments`, `@erp/server/experiments` (types only), `vitest` and `zod`. memory-home.ts and answers.ts do not import them either.
- **The three phases exit 0.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. The first `check` failed on `env-example`, because `KTB_SEED` was not in `.env.example`; it is now.
- **docs/DECISIONS.md** has the section `## Final build, track TAB4` with five lines: `names` exits 0. No full `pnpm verify`, as the brief says.

Own faults: 24 in memory-home.ts (`FAULTS`), told in stories.test.ts, each found by a check of exactly the stories named there and by no crash. key_of_its_own PS01; share_not_from_the_list PS02; waives_nothing PS03; price_starts_alone PS04, PS11, PS19, PS20; asks_no_limit PS05, PS08; tells_no_problem PS06; asks_a_third_time PS07; forgets_what_was_tried PS08, PS15; starts_too_small PS09; starts_without_figures PS10; rests_a_day_less PS11; no_most_of_a_day PS12; asks_while_off PS13; spends_on PS14; unknown_cost_is_nothing PS14, PS15; asks_a_lost_one_again PS16; makes_a_second_test PS16; starts_an_old_draft PS17; tests_any_plan PS18; waits_for_ever PS19, PS22; declined_still_starts PS19; declines_a_running_one PS04, PS20; no_week_for_a_tenant PS21; tidies_only_to_ask PS22. Four of them are also found by the 200 answers.

Rule 14: the seeded generator is `rng` of packages/runtime/test/offline/model/prng.ts, imported, not copied; equality of contents is `isDeepStrictEqual` of Node; the shapes are `zod`, already a dependency. The rest is specific to this product. Nothing was searched on the registry, nothing copied.

Settled details:
- Story PS16, "one `prepare`": one version made. A process killed between `prepare` and saving its ref must call it again with the same id, so `prepared(kind)` answers the ids of the calls and the story asks for one distinct id. PS05, PS09, PS10 and PS18 ask for no call at all.
- `pass` answers `done` or `killed`, so a story notices when a kill point was never reached.
- Passes that expect a tenant's turn lie at least a day apart, and questions of one tenant a week, so PS08, PS15, PS16 and others run over weeks of a clock that starts on 2027-03-03.
- PS04 goes one step further than its line: three wrong confirmations start nothing, the exact one starts. It is the only use of a successful `decide`. `decide` has only `start`, since no story declines by hand.
- PS11, "one proposal waits": on the platform `waits`; a tenant's stays `written` through `tests_at_once_most` 1.
- PS14: other platform kinds spent 3 of 4 dollars, so the whole month is used up for both scopes, not only the tenants' half. The alert is `experiment_ai_month` (TAB4S07a).
- PS19 and PS22 look at day 29 and at 30 days plus one hour, because the briefs leave the exact border open.
- PS02 shows the values none, 1,000 and 5,000. A value above 5,000 cannot be saved in the list, so the cap of 50 % is shown at its border only.
- `expected` is for the platform. For `started` its codes are those waived on the test, for the other states those of the proposal. Plans of the groups `fine` and `instructs` are partly not made by staff; with an incomplete or empty list `expected` is then `refused`, `plan_not_by_staff`, though the answer itself is fine.
- I read, beyond the list under "Read", the interfaces of other TAB4 briefs and TAB3's gates.ts and policy.ts on its branch, to take codes and orders from there instead of inventing them.

Checked once by hand, not part of the tests: over 20 seeds (4,000 answers, 3,600 of them well formed) the codes of the group `breaks` and of the missing values are what the real `checkFacts` and `missingCodes` of `@erp/experiment-rules` answer, and the versions in use pass. That comparison found two wrong expectations of mine, now corrected.

For later steps:
- TAB4S02a: the check `^[a-z][a-z0-9_.:]{0,79}$` on `codes` refuses `price_floor:EUR`, the code of a limit per currency (capitals). PS04 and the group `fine` need it stored. Allow capitals after the colon.
- TAB4S03a: the 20 texts are `answersOf(seed).filter((a) => a.instruction !== null).map((a) => a.instruction)`, all different. Malformed first answers: PS06 expects the member's name (`words`) in what the model is told, PS07 the code `shape`.
- TAB4S04b, TAB4S05c: implement `ProposalStoryHome` (stories/home.ts) and call `tellStories(() => connect(), { name: 'platform', scope: 'platform' })`; each story gets a new home and closes it. Wrap `StandIn` (stories/kinds.ts) into `defineTestKind`: `shape`, `facts`, `amounts`, `madeByStaff`, `currencies`, `inUse` are ready; every limit is of the act `use`. `script` appends; a request without a script gets a text that is no version. `questions` counts only what went out to the model. Codes the stories ask for: `shape`, `tried_before`, `lost`, `too_few`, `no_forecast`, `changed_since`, `plan_not_by_staff`, `switched_off`, `proposal_declined`.
- TAB4S08a: `answersOf(seed)`, `GeneratedAnswer`, `GROUPS`, `seedOf` in answers.ts. `raw` is the model's text, given for both requests; `inUse` has to be in use; `tried` says what to plant (`in_use`, `by_staff`, `lost_race`). answers.test.ts shows it with a home.

Findings:
- The code check of TAB4S02a, above.
- packages/experiment-rules/src/limits.ts, `canTake`: for `op: 'is'` a text is taken as a fact although the staff's limit is a `switch`. While that limit has no value and is waived, a fact `'no'` passes instead of `fact_missing`. Not changed; it belongs to TAB7 and TAB3. The generated answers avoid the case.

Deviations: `.env.example` got `KTB_SEED=` with its comment (outside "Owns", asked for by `pnpm check`). Otherwise none.

Skipped: none.
