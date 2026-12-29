# TPO9S09: Measuring

## Gate

`node tools/kpi/posts.mjs --only KPO3 --gate`, the same with `--seed 7`, `node autobuild/steps/tpo9-checks.mjs plants` (it runs `--plant all --gate`, under 120 s), `node autobuild/steps/tpo9-checks.mjs repairs`, `pnpm test tools/kpi/test/posts.test.ts`, `node autobuild/steps/tpo9-checks.mjs step TPO9S08b` (the whole package still holds), then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`. No full `pnpm verify` in this step: TPO9S10 runs it.

## Outcome

`node tools/kpi/posts.mjs --only KPO3 --gate` proves with 5,000 documents that nothing `checkPost` lets through is refused by the pretended network, that this 0 is not reached by refusing everything, and not by a network that takes everything.

## Read

- `autobuild/steps/TPO9-DEFINITIONS.md`
- `tools/kpi/lib.mjs`, `tools/kpi/experiment-rules.mjs` lines 1 to 80, `logRow` in `tools/kpi/k3.mjs`, `tools/kpi/automations-kernel/random.mjs`, `tools/kpi/test/automations-kernel.test.ts` lines 1 to 80 (form)
- `packages/posts/src/index.ts`, `src/doc.ts`, `src/stand-in/index.ts`; `src/check.ts` and `src/stand-in/` in full only when they disagree

## Owns

`tools/kpi/posts.mjs`, `tools/kpi/posts/kpo3.mjs` and `tools/kpi/posts/kpo3-*.mjs`, `tools/kpi/test/posts.test.ts`; for repairs `packages/posts/src/**` but `src/rules/`, and `packages/posts/test/**`; `docs/DECISIONS.md`.

## Do not change

- `autobuild/` but your own report; `packages/posts/test/walk/`, `packages/posts/test/x-weights.json` (three wire tracks build on what they hold); every other package; `docs/design/`, `docs/REQUIREMENTS.md`, `docs/plan/`, `CLAUDE.md`, `tools/verify.mjs`, `vitest.config.ts`, `biome.json`, `tsconfig.base.json`. An edit there is undone and the attempt fails.
- `packages/posts/src/rules/`: a value that looks wrong is reported as `STATUS: BLOCKED` with the path and the page, not edited.

## Rules here

- Plain `node`, no database, no package added; the generator's numbers come from a fixed seed, never `Math.random`. A static import per KPI in `posts.mjs`, in the order of the number (a dynamic one is refused by `no-eval`): other tracks add KPO1, 2, 6 and 8 to 15 to the same command, one file each.
- **When a document is accepted and then refused, one of the two is wrong. Find out which by the definitions, the rule file and design 7.1; repair that side with a test.** Never make the generator avoid the case, the network kinder, or one side call the other. The report has a section that begins with the line `Disagreements:`: for each the path of the rule, the document (escaped), which side was wrong and why, the file repaired; or `none`. A repair of the definitions themselves changes both sides and is a line in `docs/DECISIONS.md`.
- The text of a hostile document is printed only escaped.

## The measurement

For each document: `checkPost(doc, ctx)`; for each channel without an error for it or for the whole post: the finished files by `shapesFor` with the channel's `wishes` (their bytes anywhere from `minBytes` to `maxBytes`), a `SendPlan` (`link` only where `rules.link[form]` is `field`, with `linkTitle`; else null, it stands in the text), and the whole way through `pretendedWire` on a fresh `createPretendedNetwork` until the post stands there. Refused for whatever reason counts, not only for length, format or size. A post that stands there with another text, title, link in its field or number of files than the document's counts as refused.

| Documents | Share |
| --- | --- |
| Good ones, with every form a network takes, one to seven channels | 40 % |
| At a limit: exactly at it, one below, one above, for every number of every rule file, texts in Latin, Arabic, Japanese, emoji, with addresses, hashtags, mentions | 25 % |
| Files of odd sizes: extreme proportions, tiny, huge, lengths and bytes around every number, sizes that cannot be divided, both wishes, rows of unlike pictures | 15 % |
| Hostile: half surrogate pairs, zero-width and direction signs, 1 MB texts, wrong types at every member, `__proto__`, `constructor`, very deep values, unknown networks and channels, wrong answers to choices | 20 % |

## What the gate asks

- Accepted and refused: 0; exceptions of either side: 0; 5,000 documents; under 60 s.
- **Accepted pairs of document and channel**, printed by network, form and group with the most frequent codes of refusal. The gate fails when fewer than 1,500 documents are accepted on some channel, a network has fewer than 150 accepted pairs, a form it takes fewer than 20, fewer than 95 % of the good group are accepted, or **for any number of any rule file no accepted document stands exactly at it** (at the limit that counts, definition 14).

## The planted faults

- `--plant all` derives them from the rule files, never from a list by hand: for each network one for every non-null number of `text`, `title`, `pictures`, `video` (`parts.least` and `parts.step` only where they are not 1), one for refused signs, one for a required choice, and one for the weights of X. The pretended network then has that one rule one stricter than the most the check can let through (definition 14: the network's 8,000,000 bytes count as 5,000,000), or a further refused sign, a further required choice, UTF-16 for the weights. One more throws the check's answer away.
- Each runs only documents of the group "at a limit" for that rule, stops at the first that is accepted and refused, and after 500 is not found. All together under 120 s. It writes nothing.
- The last lines name each that was not found, then exactly `plants: <n> of <n> found`. With `--gate` exit 1 when one is not found, or when there are fewer than the numbers in the rule files.
- `--record [--step <id>]` writes `autobuild/kpi.json` and a row of `docs/KPI_LOG.md`, whose note begins `target met` or `target missed`; without it no file changes. `--seed`, `--documents` for the test; an unknown argument or KPI is an error.

`docs/DECISIONS.md`: the least numbers of accepted documents, and how the planted faults are derived.

## Done when

- The commands of the gate exit 0; the report has the output of the first and of `--plant all`.
- `test/posts.test.ts`: arguments, each condition of the gate missed by one, 200 documents, one planted fault, the same numbers for the same seed, `--record` into a temporary folder.
- The section `Disagreements:` stands in the report, also when it is `none`.

## For the reviewer

Take three entries of `Disagreements:` and judge them yourself from the definitions; look for a group the generator quietly leaves out; plant one fault of your own on each side. What you repair goes under a line `Disagreements:` in your report too.

## Out of scope

KPO1, KPO2 and the others; recording the reading (TPO9S10).
