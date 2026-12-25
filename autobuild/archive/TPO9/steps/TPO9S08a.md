# TPO9S08a: Pretended networks: sending

## Gate

`node autobuild/steps/tpo9-checks.mjs step TPO9S08a` (your test files with their least number of tests, the exact exports, answers the plan fixed, a line in `docs/DECISIONS.md`), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Run them before you report. The tests of the whole package stay under 20 s; the report says `Package tests: <n> s`. Never a raised timeout, a skip or a retry.
No full `pnpm verify` in this step: TPO9S02 and TPO9S10 run it for the track.

## Outcome

Each of the seven networks has a pretended one that behaves by its rule file, loses and repeats answers on command, and tells a test what stands on it. All later tracks of part 58, and the app with `POSTS_FAKE=1`, are proven on it: a pretended network that is kinder than the facts hides real faults.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md`: the judge is written from it and from the rule files
- `docs/design/part-58.md` lines 196 to 229 (section 6) and 281 to 309 (7.2)
- `packages/posts/src/{wire,rules,limits,time}.ts`, `src/rules/*.json`, `test/walk/{run,frame}.ts`

Who uses it: TPO1 (`sendForChannel` hands a wire's request to `handle` instead of the vendor, sign-in included); TPO2 (10,000 histories for each way of *once*, with kills at every point, lost answers before and after the act, 5xx after the act, two workers: posts doubled must be 0, read from `standing`).

## Owns

`packages/posts/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.

## Rules here

- `src` is pure: relative imports with `.ts`, no Node built-in, no `@erp/` package, no clock, chance, network or changing module state; `Date` only in `src/time.ts`. `test/pure.test.ts` and the rule `posts-core` hold it. Erasable TypeScript only (plain `node` runs it). Every test file begins with `// @vitest-environment node`.
- The words `company`, `contact`, `deal` stand in no identifier and no string of `src` (`no-crm-code`); comments may have them.
- A type may only grow by an optional member or a new value, with a line in `docs/DECISIONS.md`; three tracks build on them.
- Your exports go into `src/index.ts` and `test/surface.test.ts`: exactly those named here. New lines of `docs/DECISIONS.md` go at its end, each beginning `- TPO9S08a: `.
- **The judge is written apart.** `src/stand-in/` imports from the package only types, `src/rules/`, `src/limits.ts` and `src/time.ts`, and the packages `emoji-regex` and `tlds` (both sides are measured by `test/x-weights.json`, so a shared package hides nothing). Never `text.ts`, `finders.ts`, `files.ts`, `check*`, `kinds.ts`, `target.ts`, `slots.ts`; and you do not open those files to copy them: everything they count is in the definitions. A test holds the list of imports.

## Interfaces

Two entries in `package.json` (never re-exported by `"."`, so no page loads them): `./stand-in` (`src/stand-in/index.ts`) and `./stand-in/contract` (`src/stand-in/contract.ts`).

```ts
export function createPretendedNetwork(rules: ChannelRules, options?: PretendedOptions): PretendedNetwork;
export function pretendedWire(network: Network): PostWire;
export interface PretendedAccount { externalId: string; parentExternalId: string | null; name: string; token: string; facts: AccountFacts }
export interface PretendedOptions {
  accounts?: readonly PretendedAccount[];   // default: one, id 'page-1', token 'token-1', nothing blocked
  listedAfterMs?: number;                   // a new post appears in lists only after this
  worksForMs?: number;                      // containers, videos and accepted posts take this long
  secondPublish?: 'same' | 'refused' | 'doubles';   // a second publishing of one draft (two_step)
}
export type FaultKind = 'lost_before' | 'lost_after' | 'acts_late' | 'late' | 'twice' | 'rate' | 'sign_in'
  | 'server_before' | 'server_after' | 'unreadable_after';
export type PretendedOp = 'accounts' | 'prepare' | 'publish' | 'look' | 'edit' | 'remove' | 'comments' | 'figures';
export interface PretendedNetwork {
  /** Usually one answer; none: it was lost; two: it came twice. */
  handle(r: WireRequest, at: { now: string; token: string | null }): readonly { afterMs: number; response: WireResponse }[];
  /** The next request that fits gets this fault. `ms`: for `acts_late` and `late`. */
  fault(f: { kind: FaultKind; op?: PretendedOp; skip?: number; times?: number; ms?: number }): void;
  /** What is public at this moment. */
  standing(now: string, account?: string): readonly StandingPost[];   // id, account, text, title, link, media, options, at, key, edited
  drafts(now: string, account?: string): readonly { id: string }[];
  endSignIn(account: string): void;
  save(): unknown;                          // plain JSON; `load` puts it back
  load(state: unknown): void;
}
```

- No clock and no chance: `now` comes in, ids count up. After `save`, JSON and `load` it goes on in the middle of a preparation: a killed worker meets the same network again.
- `pretendedWire(network)` has a simple JSON form of its own on `https://<network>.pretended.invalid` and `https://upload.<network>.pretended.invalid`: here `prepare`, `publish`, `look`, `accountOf`, `errorOf` and their readers; TPO9S08b adds the rest (until then `accounts` answers the one page there is). The account stands in the address; `publish` works with `NOTHING_PREPARED` where the form needs no preparation. Readers keep the three rules of `test/walk/frame.ts` and never throw.
- **The ways of `once`, by form.** `two_step`: draft, wait, public. `keyed`: the same key within 24 hours gives the same post, later a new one. `look`: each publishing makes a new post, however alike, so a doubled one shows. `secondPublish` is `doubles` unless told otherwise for Instagram and Facebook (design 3.4: not confirmed that Instagram refuses it), `same` for YouTube.
- **Faults.** `lost_before`: no act, no answer. `lost_after`: act, no answer. `acts_late`: no answer, and the act takes place at `now + ms`: whoever repeats after one look doubles it. `late`: the answer has `afterMs`. `twice`: two answers. `rate` 429, `sign_in` 401, `server_before` and `server_after` 500, `unreadable_after` 200 with half a body after the act.
- Videos in parts by `parts`; addresses handed out by the network are used through `uploadOf`; at TikTok the last part publishes and `draftId` is what a look asks. A row of pictures makes its children first. Where the rules say `by: 'address'` the request carries the address and the file's numbers. A draft is gone 24 hours after it was made.
- **It refuses, with a code of ours and without an act**: every number of `text`, `title`, `linkTitle`, `pictures`, `video` and `altMax`; `perDay` over 24 rolling hours (as `later`, `quota`); a sign of `text.refused`; a text that is not well-formed; an empty post; `mediaNeeded` without a file; a kind of file it does not take, a mixture, a second video; a format or codec it does not name; definitions 11 to 13; a title where it has none, a required one missing; a link in its field where `link[form]` is not `field`; a phone number where `phoneInText` is false; a missing required choice, an unknown one, an answer not allowed; a foreign account, a dead token; a request over `OUR_LIMITS.requestBytes`, two bodies, parts that are not as `parts` says.
- `StandingPost.link` is what came in the field of the link; a link in the text stands only in `text`.
- `src/stand-in/contract.ts`: `wireCases(stage: () => WireStage): readonly { name: string; run(): void }[]`, plain functions that throw an Error, no test library. `WireStage` is a wire, an object with `handle`, `fault` and `standing`, an account, a token and a function that makes a `SendPlan` for a form. Our own tests run it with `it.each`. A wire track can write the three functions for its network's real form and run the same cases; recorded answers stay its first proof.

`docs/DECISIONS.md`: a list of answers with their delay; `perDay` over 24 rolling hours; the two entries; `secondPublish` and its defaults; `acts_late`.

## Done when

- `test/stand-in/sending.test.ts`: the cases over all seven, every form each takes; every fault at `publish` and at each call before it, with what stands there afterwards (one: `lost_after`, `server_after`, `unreadable_after`, `late`, `twice`; none: `lost_before`, `server_before`, `rate`, `sign_in`; `acts_late` none before `ms` and one after) and what the wire says of an answer (`unclear` for `server_…` and `unreadable_after`; `later`; `sign_in`); a second publishing in its three ways; a 408, a 302 and a 400 with a page are `unclear`.
- `test/stand-in/judge.test.ts`: for each network and each number of its rules, and for each refusal named above, a post exactly right is taken and one beyond it refused, built by hand; `x-weights.json` against the judge's own counting (never less, equal where `exact`).
- Saved and loaded at every call it ends the same; the same calls give the same bytes.
- The test of imports refuses a planted import of `src/text.ts`.
- The gate's commands exit 0. The report says how each count of the judge was written.

## Out of scope

Accounts in pages, changing, removing, comments, figures (TPO9S08b); the real forms (wire tracks); sign-in pages; the job that sends (TPO2); measuring (TPO9S09).
