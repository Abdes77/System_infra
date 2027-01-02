No changes needed.

Nothing was changed by this review, neither inside nor outside `autobuild/` and `docs/`. The step changed no frozen contract file and none of the paths it was forbidden; `door/keys.ts` is the one member "Owns" names. No file was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## What was tried against it

- **A visitor counting elsewhere.** Tenant, site and hash are all in the question and in the kept key. The lock asks by tenant, site and id. Another site of the company, and another company's site with the same id, get `gone` (standing) or nobody (trace), fresh and from memory.
- **Unasked from Sweden.** Only an exact `US` in the hosting's header frees. A list, lower case, `XX`, no header, or any of `PROXY_HEADERS` asks. The host is that of the resolved website, not of `x-forwarded-host` or `x-tenant`; `SITES_DOMAIN` itself, a name that only ends alike, and an unset `SITES_DOMAIN` count as an own domain. The setting can only free a country that is free already; a wrong type, an unknown company and each failed reading ask. The company's own row of the setting is never read.
- **An error looking like "gone".** `gone` needs an answered question with no row. A failed reading, an unknown company and a missing table reject; a tenant that moved is refused by its old database itself and looked up again (`packages/db/src/tenant-db.ts`, read only). A remembered row never answers `standingOf`.
- **The 60 s.** They run from the question. A reading under way while the row is deleted can put the old row back into memory, but not beyond 60 s from its own question, and only `readVisitor` uses it.

## `sealed` and every caller

`sealed` ← `visitorNow` ← `recordSiteOutcome`, which no product code calls yet.

| Trace after the check | Before | Now |
| --- | --- | --- |
| visitor, `granted` | whole landing | the same |
| visitor, `unknown` | landing cut, `unknown` | **whole landing, `unknown`** |
| visitor, `denied` | landing cut | the same |
| no visitor, any consent | landing cut, never `granted` | the same |

An outcome that is `unknown` with a whole landing is cleared by a withdrawal like any other: `clearOutcomeVisitor` picks by visitor, not by consent. `visitorOf` is called in `pages.ts` only when a picker is set (TWS6), so no page asks for a visitor today.

## The other new functions, to their callers

- `readStaffChoice` (was `readUnpaidWebsite`): the gate in `serve.ts`, unchanged in what it does, and `here.ts`.
- `asksHere`, `refusesBySignal`: `visitors.ts` only. `standingOf`, `visitorToken`, `onConsent`, `onVisitsFolded`: no product caller yet (S05, S07, TWS6).
- `DoorKeys.visitor` is a function, so a sending derives no more keys; its label differs from all others.

The builder's deviations 1 to 7 were checked and hold.

## For the chain session

1. Low, not changed because no brief names the line: `docs/HUMAN_TODO.md` 12.TWS3-2 tells staff to set `visits.ownDomainsDirect`; the real key is `visits.own_domains_direct`. The same in `autobuild/SPEC.md` Q45.314.
2. Low, a limit of the spec and not of this step: a company's own proxy that sends requests on to the **free address** (Host rewritten) and adds none of `PROXY_HEADERS`, a plain nginx for example, is seen as the free address with the country of the proxy. With a proxy in the United States, its visitors from the EU would not be asked. `x-forwarded-host` cannot tell, if the hosting writes it itself. It belongs to the live check 12.TWS3-2 and to the honest weak points of the spec.
3. Low: the comment above `visitorNow` in `sites/visitor.ts` does not name the case "not asked: `unknown`, landing whole"; the one above `sealed` does. "Owns" gave this step `sealed` alone. S05 or S10 can add it.

## Run

- The command of "Done when" 1: exit 0, 50 files, 866 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Six breaks of my own, beyond the builder's ten, each put back: the signal beating `yes_over_signal`; "not asked" told as `granted`; the landing not cut on reading; an unknown company counted as direct; an unreadable setting that frees; `sealed` without asking for a visitor. Each turned at least one case red.

## Only read

The migrations 4520 and 4523, `outcomes.ts`, `pages.ts`, `tenant-db.ts` (in parts), the cookie reader of hono, `laws.ts`, `country.ts`, the added cases of every changed test file. Not run: `pnpm verify` as a whole and the list "After the review" (the orchestrator's), the browser suites, the staff page `/setting-presets`, and the builder's further run of `packages/i18n`, `apps/site` and others.

Verify: exit 0, code 746c3a55d911ff5a, 4547 s, 2027-01-01 09:40 UTC, 2 commands of the brief, in more than one run
