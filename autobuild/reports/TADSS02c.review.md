# Review of TADSS02c: Lengths of texts and addresses in @erp/ads

No changes needed.

Changed after the full run: none
Frozen contract files changed by the step: none
Paths the builder was not allowed to change: none changed, by the builder or by this review

## What was checked

**The pages, opened again on 25 December 2026** (through a page fetch that quotes the page):

| Page | What it says | In the code |
| --- | --- | --- |
| Meta, asset-feed-spec/options | "Body text: maximum length of 1024 characters."; titles and descriptions 255 | 1024; 255 as before |
| LinkedIn a566295 | "There is a 100-character limit on the company name." | 100 |
| LinkedIn a425222 | Spotlight ads: "Company name: Use up to 25 characters" (the builder had not opened it) | 25 is gone |
| LinkedIn single image ad specs | no field for a company or business name | as the comment says |
| Google 17091269, 17091672, Performance Max common errors | one headline of 15, one headline of 30, one description of 60 | second rules, in `@erp/ads-text` alone, as the brief settles |

The builder's open remark (LinkedIn's specs page gives 70, 150 and 70 for headline, introductory text and description): no fault.
LinkedIn a426534, the source `@erp/ads-text` names, calls 70, 150 and 100 the lengths that avoid truncation, and 200, 3,000 and 300 the maximum. Both packages carry the maxima.

**The diff.** In `packages/ads/src` only the two numbers, their two `sources`, two lines of `checkUrl` with a comment, and one sentence of the header
comment of `CAPABILITIES` changed. That sentence would have been untrue without the change. No spending number, spending rule or guard changed.

**The two packages compared anew** with a script of my own: 26 fields in `@erp/ads`, all with the same `min`, `max` and `chars` in `@erp/ads-text`; the only further rules there are the three second rules.

**Addresses against Meta's wire.** 300,000 random addresses (capitals, half and whole emoji, control and invisible characters, ports, user names,
backslashes, brackets) went through the real `checkPlan` as `finalUrl` of a Meta ad. It accepted 45,430; Meta's `webLink` took every one, and none held half a character.
`privacyUrl` and `thankYouUrl` go through the same `checkUrl`; `safeAddress` of the wire asks for `https:` besides, which `checkUrl` guarantees.
Not measured: the other wires. Read only: the address patterns of LinkedIn and TikTok; nothing found there that this step should have changed.

**Tests.** The table cases compare the whole list of problems with code and path; `UNSENDABLE` runs on all three members, for the two of the form at four platforms. The one case
that moved (`HTTPS://EXAMPLE.com`, from accepted to refused) is the one the brief names. The builder's log of the run with the old code shows 49 failed of 831. No test was loosened or removed.

## Commands run

- `tads-checks.mjs tests` of the two test files: 831 passed, ok
- `pnpm test packages/ads/`: 30 files, 4,492 tests passed
- `phases.mjs`: typecheck, lint and check exit 0
- `tads-checks.mjs` `proof KAD1` (the record is of exactly this code, so it was not run again), `verified TADSS02c`, `scope`, `only TADSS02c`, `attacks --step TADSS02c`, `needs tadk tadh`, `report TADSS02c …`: ok
- Not run: the full `pnpm verify` (contract section 1; the builder's proof fits the code), and `Landing alone:` in a worktree of `origin/main` (read in the builder's report only)

## For the chain session

- `docs/design/part-41.md` 14.7 still says 2,200 and 25, as the builder reported; no step of this track may edit it.
