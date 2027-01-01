No changes needed. No product code, test, tool or document was changed, so the package tests of `TWS1S10.md` stand as they are and nothing has to run again.

Every fault planted below was taken out again with the edit tool; `git diff` over the code is empty afterwards. No frozen contract file and no path of "Do not change" is in the step's diff.

## The three questions of the brief, on today's code

`pnpm test:e2e e2e/sites.spec.ts`, alone, one fault at a time:

| Fault | Where it was planted | Result |
| --- | --- | --- |
| the headers refuse our script | `script-src 'none'` in `sites/headers.ts` | red at line 144: ten entries, each refused script with its policy |
| the 404 is a 200 | `notFound` answers 200 | red at line 205, "nobody said yes yet": 200, 200 |
| the page without a yes | the gate takes the newest version, whatever was agreed, also of a `new` site | red at line 205: 200, 200 |
| none, at the end | | green, `1 passed`, the test 47.7 s, the command 79 s |

The second and third fault stop at the first 404 asked for, so the later 404s (pause, feature off) were not each shown red by a fault of their own.

After the third fault (a failed test) and after the green run the database `erp_e2e` held no website, version, yes, private link, picture, file or address of the test, and `fjord` had the same three overrides as before.

## What was looked at hardest

1. **`holds.ts` with `serve.ts`, `store.ts`, `pages.ts`: the same condition as before.** The store's text is unchanged to the letter. In the gate `v.sha256 = a.sha256` moved from the `on` of an inner join to its `where`, which means the same; the rest is equal. `YES_HOLDS_IN_MAX` has only a new name. With the comparison of the content taken out of `YES_HOLDS`, `holds.test.ts` ("to another content") and `gate.test.ts` ("a pointer to an approval that is no valid yes") are red.
2. **`isActiveSiteAddress`: nothing weaker, nothing gone.** I compared the old cases one by one with `site-address.test.ts`: all are asked of the payments' function, and "another company" now for each name. Its only caller is `checkOwnAddresses` in `tenant-payments/prepare.ts`, which used this function before too, so where a payer is sent has not changed. With the comparison of the tenant taken out, three cases there and one in `isolation/sites.test.ts` are red.
3. **`site_image_gone`: right.** `SitePictureError` has two codes, and both are now answered. The new case runs the real change and then throws inside it, so it also proves that nothing is left behind. No other procedure can throw it.
4. **The assertions about `SiteSectionRef`:** they compared two types of which one is left. The ten `@ts-expect-error` cases are still counted.
5. **`removeSite`: takes nothing of anybody else.** Tried on `erp_test` with a throwaway test (removed again): two sites in one company, a site of the same name in another company, each with version, yes, private link, picture, file and address, and an upload of the same name in both companies. Only the named site and the named upload of the named company went; every count of the other company and of the sibling site stayed. A name nobody has removes nothing. It has no step for `site_outcomes`: a later test that makes an outcome gets a loud foreign key error, not lost data.

## Run

- `pnpm test packages/server/test/sites packages/server/test/isolation/sites.test.ts packages/db/test/sites-yes.test.ts packages/server/test/tenant-payments packages/server/test/procedures/sites.test.ts tools/dev`: the 63 files of the repository green, 1,473 tests. The command itself ended 1, because my throwaway file lay in that folder and had a mistake of mine; corrected, it was green alone.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `node tools/checks/e2e-gate.mjs`: each exit 0. Lint was red once, with that throwaway file in the tree, and green without it.
- With the two mutations of points 1 and 2 together: `site-address`, `isolation/sites`, `holds`, `gate`: 6 red, 58 green, as described.

Read only: the whole diff, `siteEnv` with `stack.mjs`, `register.test.ts`, `preview.ts` and `addresses.ts`, `images.ts` and the handler of `siteImages.add`, the guards of migrations 4502 to 4508. Of the older files of S01 to S09 I read `host.ts` and the gate, and parts of `store.ts` and `pages.ts`; the rest was only searched for doubles and unused exports.

Not run: the whole browser suite (GitHub's three jobs), a full verify, the package tests (orders 1007, 1263).

## Still done in two ways (all low, left)

- The pattern of an id stands in four files of `sites/` and once in SQL; `SiteRef` stands in `host.ts` and `door/ticket.ts`. Both are in the builder's report.
- `SITE_DOMAINS_PER_SITE` (3) is read by a test only; what holds the limit is the 3 in migration 4500.
- `isOwnSite` has no caller in the product yet. It is the seam for the crawler, and S12 tries it.
