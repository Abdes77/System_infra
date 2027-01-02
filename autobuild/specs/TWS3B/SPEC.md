# Spec of track TWS3B: where a lead of a website came from

The follow-up of track TWS3 (consent, visits and where a lead came from, part 45), which closed without its last milestone ("Closing without TADI" in its spec). Two steps. Migrations: TWS3's block, 4526 to 4529, still free. Feature key `sites.tracking`, off.
Needs: **TWS3 and TADI in `main`**. It does not start before both are there.

## What stands (track TWS3)

- The question where the law asks, the answer, its cookies and proofs, and taking back (`packages/server/src/sites/consent/`).
- Page views, visits, day sums, the cleaning, the figures, forgetting a person, and `recordSiteStep` (`sites/visits/`), tables of migrations 4520 to 4525.
- The screen *Website visitors* (`apps/client/src/views/websites/`).
- `recordSiteOutcome` and the event `site.outcome.lead { id }` (TWS1); the list `onTakenBack` of `consent/back.ts`, empty.
- KWS11 part `consent`, KWS12, `e2e/site-visits.spec.ts`. Described in `docs/ARCHITECTURE.md`, "Consent and visits (track TWS3)".

## What is missing

- The origin of a lead that a website brought (`recordOrigin` of TADI, Q45.308 *With TADI*).
- Telling the origins of a withdrawal (`setOriginConsent`, the list `onTakenBack`).
- KWS11 part `origins`, the attack on the way from a visit to an origin, and with these every result for an advertising platform from a website.

Until then no origin comes from a website, so the empty list hurts nobody.

## What it waits for

- **TWS3** in `main`.
- **TADI** in `main`: `packages/server/src/origins/record.ts` (`recordOrigin`, `setOriginConsent`, `eraseOrigins`), `sources.json`, `read.ts` and `docs/HOWTO.md`, "Record where a record came from". Where they differ from what the briefs say, the code wins.
- Not needed to build, needed for a real lead: a track that records outcomes (forms TWS8, shop TWS10, booking TWS2, chat TWS17). Without one the tests use `recordSiteOutcome` directly.

## Steps

| Step | Brief | Build | Review |
| --- | --- | --- | --- |
| TWS3S20 | `TWS3S20.md`: origin of an outcome | opus, high | opus, high |
| TWS3S21 | `TWS3S21.md`: the origins measured and attacked, and the end | opus, high | fable, high |

The step ids stay those of TWS3, so that its reports and decisions are found. The contracts, requirements (Q45.308, Q45.309), KPI KWS11 and the rules for every step are those of the spec of TWS3 as built (`autobuild/archive/TWS3/SPEC.md` once that run is archived; `autobuild/specs/TWS3/SPEC.md` is the older text it began with).

## Also open from TWS3 (not steps of this track)

`autobuild/FINDINGS.md`, TWS3-F1 to F6. TWS3-F6 is settled before `sites.tracking` is given to any company.
