# Plan review, track TPO9

Three critics read the first plan (24 December 2026); answered by the planning agent. "Applied" names the place. Files: `steps/tpo9-src/` (types and samples, compiled and tested in a copy of the repository), `steps/TPO9-TYPES.md`, `steps/TPO9-DEFINITIONS.md`, `steps/tpo9-checks.mjs`.

## Completeness and architecture

1. Applied: every sample asks `errorOf` first, believes named states only, else `unclear`; ten bad answers at every call of eight walks (`walk.test.ts`). YouTube's empty list is `unclear` as well, not `draft_gone`.
2. Applied: `SendPlan.externalId`, `LookPost.state`, comments on `text` and `link`; walks of LinkedIn and Google ask by id, a list with `PUBLISH_FAILED` and with an unknown state.
3. Applied: S08a, `acts_late`, `secondPublish` with `doubles` for Instagram and Facebook.
4. Applied: `published.externalId` may be null in a look; T12 as a line for TPO2; walk "says that a post stands there before its id is known".
5. Applied: readers get `page`, `post`, `under`, `since`, also `one`; walk of Google with two accounts and pages.
6. Applied: `PostChannel.wishes`; S06b, S09.
7. Applied: S06b "Public words" (options and alternative texts), `to` before `from`, cases.
8. Applied: S04, `not_sent` from `unsure` for `draft_gone`, `found` from `given_up`, table of answers and moves; 31 arrows.
9. Applied: `linkTitle` in rules and document (T6); L1 read again on 24 December 2026: our own title is asked for, no length found.
10. Applied: S06b `ask_without_source`.
11. Applied: S07, at most 3 on a wall day.
12. Applied: comment of `WireErrorClass`; 408, 302 and a 400 with a page in the walks and in S08a.
13. Applied: comment of `earlier`; two posts without words only where the way is `look`.
14. Applied, by reading: F4 says how a Reel is fetched (`file_url`), Y1 names `<` and `>`; both confirmed with `read` 2026-12-24. The schema asks sources for `by`, `once`, `link`, `edit`, `remove`, `comments`, `text.refused` too.
15. Applied: S08a, entry `./stand-in/contract` without a test library, over an object with `handle`, `fault`, `standing`; HOWTO says that recorded answers are a wire's first proof.

## Step design

1. Applied: `steps/tpo9-checks.mjs`, in every `protect`. Tried in a copy: every mode fails on an empty step, and the fixed answers of S02 to S08b hold for a rough trial of each part.
2. Applied: one check per path in S09 and S10.
3. Applied: `src/time.ts` in S04 (`msOf`, `instantOf`, `isDay`), before S06, S07 and S08a, which depend on it.
4. Applied: definitions 8 and 9; both sides may use `emoji-regex` and `tlds`, measured by 112 texts weighed with `twitter-text` 3.1.0.
5. Applied: `TPO9-DEFINITIONS.md`, a page of its own so that the steps need not read the types page.
6. Applied: S09, planted faults derived from the rule files, counted again by the check `plants`; an accepted document exactly at every number.
7. Applied: all samples and the runner are written; S01 copies them.
8. Applied: S08a "It refuses".
9. Applied: code of its own, `link_missing`; `StandingPost.link` and the making of the `SendPlan` are said in S08a and S09.
10. Applied: S03a, S03b, S08a, S08b, and S06a, S06b: with public words, 23 codes and the finders the check was more than one sitting.
11. Applied: "Do not change" in every brief; S09 reports a wrong rule value as BLOCKED.
12. Applied: S02, `least` and `step` of 1 need no source; `max` null until TPO12S01.
13. Applied: ratio of the times for 20,000 and 200,000 signs, at most 40.
14. Applied: S09 on Opus high, `Disagreements:`, check `repairs`.

## Model, effort, cost

1. Applied: S10 with `skip_verify`, the report line checked, the package's tests and the three phases in the gate; no limit raised.
2. Applied: the reviewers of S02 and S10 do not repeat the full run.
3. Applied otherwise, as the coordinator decided: the full builder run is in S02, not S01, because three tracks wait for S01; S01 has `pnpm test tools/checks`, and so have S03a and S07, which add packages. The deviation from `COORDINATION.md` section 7 is a decision line of S02.
4. Applied: S09 on Opus high.
5. Applied: S01 on Sonnet medium, the walk is the reviewer's.
6. Applied: S03a, S03b.
7. Applied: S08a, S08b; `save`, `load` and the cases for any wire begin in S08a, since S08a is tested with them.
8. Applied: table of full addresses in S02; each fetched on 24 December 2026 and answered with the title expected. I3 has moved and stands at its new place.
9. Applied: line ranges, specs of other tracks quoted, reports not read by S10.
10. Applied: the reason stands beside each arrow in S04.
11. Applied: a plant stops at its first find or after 500 documents, 120 s for all; S10 runs them again only after a repair.
12. Applied: ratio instead of milliseconds, spans of 3 weeks, 20 s for the package's tests, reported by every step.
13. Applied: haiku, sonnet, opus.

## Found while applying

- The fourth way of counting (`utf8`) is taken out again: Y1 says "characters".
- The first plan had Stockholm's change of clocks on 25 October 2027; it is on 31 October.
- A Reel fetched by address carries our signed address in a header: T17, for TPO1.

## Warning of `ab.mjs validate`

- No step of kind `harden`: S06a and S09 attack the package with hostile documents and planted faults, and no part of it reaches a network, a tenant or a secret.
