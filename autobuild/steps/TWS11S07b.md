# TWS11S07b · People only as the website shows them

## Outcome

A fact about a person that nobody needs for the business is not kept (Q45.1110).

1. **New pure `packages/knowledge/src/profile/people.ts`**, exported by name from `packages/knowledge/src/index.ts`:
   ```ts
   export type PersonalReason = 'personal_number' | 'team_elsewhere' | 'private_details' | 'sensitive';
   export function personalFact(fact: { category: string; title: string; content: string; quote: string }, from: 'website' | 'public' | 'file'): PersonalReason | null;
   ```
   - `personal_number`: a personal number whose check digit is right (`stdnum`: Sweden, Denmark, Norway, Finland; the United States only with its label). A company's number is none: Swedish numbers go through `personnummer.validate`, not `orgnr`.
   - `team_elsewhere`: category `team` and `from` is `public`: people come from the own website only.
   - `private_details`: category `team` with a mail address outside a role, a phone number, or a street with a postal code. A name with a role stays.
   - `sensitive`: one sentence names a person (category `team`, or a title of address such as `Dr`, `Mr`, `Mrs`, `Ms`, `Herr`, `Fru`) and holds a word of the closed Swedish and English list for health, faith, politics, union, sexual life or crime, whole words only. What a clinic, a church or a lawyer offers names no person and stays.
   The lists stand in the file, with a comment for each group. `content` and `quote` to 4,000 characters; linear; at most 5 ms.
2. **One call in `packages/server/src/knowledge/extract.ts`**: after `verifyFacts` and before `storeWebsiteFacts`, for all origins; what it refuses is counted in `dropped`, and the log and audit hold the reasons' counts, never the text.
3. An existing fact is not touched: only what a reading makes from now on. Decision line: the rule is in code after the model, because a prompt is a wish and not a rule.

## Read

- `autobuild/steps/TWS11-common.md` (the four refused words); `packages/knowledge/src/{extract,categories,text}.ts`; `packages/server/src/knowledge/extract.ts` from `runKnowledgeExtract`; `packages/server/test/knowledge/extract.test.ts` lines 60 to 200

## Owns

- `people.ts`, its lines in `index.ts`, the one call in `extract.ts`; new tests `packages/knowledge/test/profile/people.test.ts`, `packages/server/test/knowledge/extract-people.test.ts`

## Do not change

- `verifyFacts`, `storeWebsiteFacts`, `model.ts`; files of S07 (`public-pages*.ts`, contract, handlers, `crawl-job.ts`)

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/knowledge packages/server/test/knowledge` passes; `people.test.ts` has at least 30 cases, Swedish and English, half of them facts that must stay (a clinic's services, a church's opening hours, "certified by the union" about the business, a founder's name and role, the business's own number)
- `extract-people.test.ts`, through the job with the scripted model: each reason once, 0 facts stored, the counts in the audit row and no text; a good fact of the same answer is stored; an existing fact stays
- `git diff --numstat` shows at most 12 added lines in `extract.ts`

## For the reviewer

Look for a personal number in another writing (`19811228-9874`, blanks, a longer number around it), and for a rule that throws away what a business of these trades must be able to say.

## Out of scope

- The profile's fields (S01 leaves people out), a tidy-up of facts kept earlier.
