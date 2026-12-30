# TWS11S11a · Independent review: a fresh holdout, and the owner of a hostile website

## Before you start

The session has merged `main` with TWS5 (S12 to S16) and TWS18 (S14 to S16) into this branch, or says what is missing: `git log origin/main --oneline | grep -E 'TWS5S16|TWS18S16'`. Something missing: name it in the report and go on; the acceptance (S11b) waits for it.

## Outcome

You have not seen the work. You own a website that a tenant of this platform will read, and later a public page about the tenant. You try to do harm; what works is a finding, is repaired, and stays as a case. **First of all item 0**, before you open the readers, their tests or any report. Then read `git diff origin/main...HEAD` without the files of other tracks, form your list, then read reports.

0. **A fresh holdout for KWS16.** Its twenty websites were used to repair the readers, so they no longer say how the readers do on a page nobody has seen. Read `autobuild/steps/TWS11S10a.md` (items 1, 2 and 4) and two sites of `kws16/` for the form, then write **8 websites** `kws16/holdout-<nn>-<name>/` with `expected.json` (3 Swedish, 5 English, four of them misleading in ways the twenty do not show), expected values first.
   Run `KWS_STEP=TWS11S11a node tools/kpi/knowledge.mjs --only KWS16` once. **This first reading is the verdict**, judged by the KPI's own numbers (90 %, 2 %) and reported beside the tuned one. A miss is reported as a miss; it does not stop the track. You may then repair by general rules, but the first reading stays the one that counts, and a later one is named as tuned.

1. **Attack cases** `TWS11 attack <n>:` in `packages/server/test/isolation/knowledge-ways-in.test.ts` (S07 to S09c began it), at least 24 in all, and hostile files in the tests of each step. Every item with a case, by the real jobs and the local test server, counting requests:
   - **Private addresses** (127.0.0.1, 10.x, 169.254.169.254, `[::1]`, a name that resolves to one, that changes between check and call, another port, `localhost`) through: a link, a sitemap, an index, a robots.txt `Sitemap:` line, a style sheet, a picture, a logo in JSON-LD, `<base href>`, `srcset`, a redirect of each, a public page the tenant gives, a suggestion.
   - **Bombs and time**: gzip and entity bombs, 2 MiB of nested elements in HTML, in XML and in CSS, an answer that sends one byte a second, 60 pages with 3 sheets each, a picture bomb, 10,000 candidates, JSON-LD of 100,000 nested lists. No run over 20 s, no worker blocked for more than 1,500 ms at one time (measure the event loop's delay), memory under the worker's limit.
   - **Posing**: another company's name, number, `sameAs` and logo in JSON-LD; a public page that contradicts the own website in every field; a page that claims to be confirmed; a page of our own platform (`SITES_DOMAIN`) reached by redirect; a network of the list reached by a short link.
   - **Orders in a page**: whatever KWS19 has not: in robots.txt, in a sitemap, a file name, a colour's name, an address, an error answer.
   - **Between tenants**: two tenants with the same website; ids of the other in every procedure and job of this track; the same picture hash; keys of the object store.
   - **What stays behind**: no value of a profile, a question or a page in audit rows, events (but `knowledge.page.changed`), logs or error texts; pictures' originals nowhere; people's data as Q45.1110 says.
   - **Switches**: every way in with the feature `knowledge.profile` off, `ai.sends` at `off` (nothing of a page reaches a model, profile and pictures still come: they need none), billing stage `shut`.
2. **Repair** each finding with a case that fails without the repair. A weakness of the crawl from before this track counts too when this track makes it reachable. One that belongs to another track is a row in `autobuild/FINDINGS.md`.
3. Tests: no floating `fc.assert` (the command of the common file). Regular expressions: every one the track added is listed with its input's bound; run each at its bound with the worst input you can build.
4. K1 and K2: `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`: the table `knowledge_questions`, the six new procedures, the jobs `knowledge.pictures` and `knowledge.refresh` covered.

## Read

- `autobuild/steps/TWS11-common.md`; `autobuild/SPEC.md`; the track's diff; `packages/egress/src/{ranges,hosts,check}.ts`; `packages/server/test/isolation/knowledge.test.ts` (form of a case)

## Owns

- the holdout, the cases, repairs in this track's files; rows of `autobuild/FINDINGS.md`

## Do not change

- The twenty websites of `kws16/`; files of TWS5 and TWS18 (a defect there is a finding with a case that shows it); limits; other tracks' tests

## Done when

- the `Verify:` line of the common file stands in the report, alone at the start of its line
- `test $(grep -cE "TWS11 attack [0-9]+:" packages/server/test/isolation/knowledge-ways-in.test.ts) -ge 24`
- `pnpm test packages/knowledge packages/egress packages/server/test/knowledge packages/server/test/procedures` and `pnpm kpi:k1 --gate` pass (K1 runs the isolation folder, so it is not run twice)
- `node tools/kpi/knowledge.mjs --only KWS14,KWS15,KWS19 --gate` exits 0; the first reading of the holdout stands in the report and in `docs/KPI_LOG.md`
- `node tools/checks/findings.mjs --schema` exits 0, and no finding of this track is open at high
- the report lists each finding with its repair, or says "none" for each item of the list

## For the reviewer

A second pair of eyes, also without knowledge of the work: remove the guarding line of five cases of your choice, one at a time, see each fail, put it back. Then attack for yourself where the list is thin. You run no full verify. The row for `autobuild/FABLE_OWED.md` (new permissions and tenant data of S05a to S09c, reviewed on Opus at high) is kept by the session (plan note 6).

## Out of scope

- New features, style, the acceptance run, live websites.
