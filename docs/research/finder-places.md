# The open data of places: what one release holds

Counted on 23 December 2026 for the lead finder (design part 39, track TLFC). It answers one question: how many places
the open countries have in Overture Maps, and how many of them have a website or a telephone number. The tables are
printed by `tools/finder/measure.mjs` from `tools/finder/measured/places.json`; a test compares them with this page.

- **Every country has enough.** The lowest share with a website is France, 53.2%; the lowest share with a telephone number is
  Sweden, 69.5%. No country is under the fifth that would have to be reported.
- **About three places in four pass the three rules of the import**: 25.2 of 34.1 million. Confidence removes most of the rest.
- **The United States are two thirds of it**: 16.7 million of the places kept, and about 1.7 of 2.5 GB packed.
- **"Not closed" says little in Ireland and Canada.** The status is unknown for 98.0% and 97.4% of their places.

## Source

- Kind: release
- Overture Maps, theme "places", release 2026-12-16.0: all 16 files, 99,022,406 places in all countries, read on 23 December 2026
  from the public bucket over https, anonymously. Only the columns needed were read, and no row was stored.
- Command: `node tools/finder/measure.mjs --release 2026-12-16.0`, then `pnpm exec biome check --write tools/finder/measured`.
  It took about 4 minutes. It was run twice; every figure the two runs share was the same.
- Compared with the publisher: the table "Sources" of <https://docs.overturemaps.org/guides/places/> gives a number of places for
  each of 12 datasets in December 2026. All 12 are the same as the column "Of these the place itself" under `## Datasets`.
- Overture keeps a release online for 60 days (design part 39, section 1.4). After that the command needs a newer one, and the figures will differ.

## Per country

| Country | Places | With a website | With a telephone | Confidence >= 0.6 | Not closed | Status unknown | Datasets taken | Kept by all three rules | Kept: website | Kept: telephone | Packed, MB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| SE | 648,740 | 55.9% | 69.5% | 69.2% | 95.9% | 49.4% | 99.5% | 440,638 | 58.1% | 68.3% | 36.9 |
| FI | 365,805 | 60.0% | 71.6% | 65.6% | 96.0% | 52.2% | 93.7% | 214,747 | 71.2% | 80.9% | 18.3 |
| NO | 403,924 | 58.0% | 77.7% | 60.2% | 94.8% | 42.8% | 98.8% | 235,666 | 70.0% | 81.0% | 20.4 |
| FR | 4,456,557 | 53.2% | 85.1% | 58.7% | 95.2% | 44.0% | 97.1% | 2,462,647 | 61.2% | 90.9% | 236.5 |
| IE | 167,675 | 60.9% | 82.3% | 74.0% | 100.0% | 98.0% | 98.2% | 120,935 | 63.3% | 85.5% | 10.6 |
| GB | 4,817,918 | 61.6% | 85.0% | 73.0% | 96.8% | 62.0% | 97.1% | 3,353,206 | 66.0% | 91.5% | 325.8 |
| US | 21,194,968 | 69.0% | 85.3% | 82.3% | 97.6% | 30.6% | 98.8% | 16,733,797 | 71.9% | 87.0% | 1660.8 |
| CA | 1,997,434 | 66.6% | 86.9% | 82.8% | 100.0% | 97.4% | 98.5% | 1,623,219 | 66.9% | 88.8% | 152.4 |
| All | 34,053,021 | 65.2% | 84.8% | 77.2% | 97.3% | 41.8% | 98.3% | 25,184,855 | 69.5% | 87.6% | 2461.7 |

- The country is that of the first address. 2,907 places in the release have no country.
- "With a website" and "with a telephone" mean at least one entry that is not blank.
- "Not closed" means that `operating_status` is `open` or missing; "Status unknown" is the part where it is missing.
- "Datasets taken" means that every dataset the place names is `take: true` in `tools/finder/datasets.json`.
- "Kept by all three rules" is confidence, not closed and datasets together. The import also drops a place without a name or a position and
  an id that comes twice; those were not counted here.
- "Packed" is an estimate, in millions of bytes: the fields of a catalogue place (design part 39, section 9.2) as JSON, gzip level 9, in lots of
  5,000, on 25,000 kept places per country (200,000 in all), scaled up to all kept places. The 25,000 are spread over the country. The
  5,000 of a real square are neighbours and repeat more, so the real files are probably smaller. The index files are not in it.

## Datasets

| Dataset | Places in these countries | Places in all countries | Of these the place itself, all countries | Licence in the rows |
| --- | ---: | ---: | ---: | --- |
| Overture | 34,053,021 | 99,022,406 | 0 | CDLA-Permissive-2.0 |
| meta | 16,091,455 | 62,973,408 | 62,973,408 | CDLA-Permissive-2.0 |
| Overture-signals | 12,369,407 | 12,369,890 | 0 | CDLA-Permissive-2.0 |
| BrightQuery | 9,849,508 | 20,186,845 | 17,028,223 | CDLA-Permissive-2.0 |
| Foursquare | 4,714,693 | 10,301,987 | 10,301,987 | Apache-2.0 |
| Microsoft | 3,419,880 | 5,770,065 | 5,770,065 | CDLA-Permissive-2.0 |
| AllThePlaces | 584,368 | 2,060,878 | 2,060,878 | CC0-1.0 |
| Uberall | 310,720 | 656,038 | 552,612 | CDLA-Permissive-2.0 |
| DAC | 118,989 | 144,865 | 144,865 | CDLA-Permissive-2.0 |
| PinMeTo | 90,053 | 195,176 | 161,339 | CDLA-Permissive-2.0 |
| Birdeye | 10,348 | 11,227 | 11,227 | CDLA-Permissive-2.0 |
| RenderSEO | 3,328 | 3,964 | 2,208 | CDLA-Permissive-2.0 |
| OpenTravel | 1,541 | 3,962 | 2,643 | CDLA-Permissive-2.0 |
| Krick | 0 | 12,951 | 12,951 | CDLA-Permissive-2.0 |

- A place names several datasets: where it comes from, and who gave one of its fields. It is counted once for each.
- "Overture" and "Overture-signals" are not on the attribution page. They are the publisher's own values in rows of other datasets: the first
  the confidence, in every row of the release, the second the operating status. No place comes from them. The rows name their
  licence, CDLA-Permissive-2.0. They have to be on the list with `take: true`; without "Overture" the import would keep nothing.
- AllThePlaces is left out, 584,368 places in these countries. Finland loses the largest share: 6.3% of its places name a dataset that is not taken.
- Licences and the day they were read: `tools/finder/datasets.json`.

## Categories

`tools/finder/measured/taxonomy.json` lists each value of `taxonomy.primary` with its hierarchy and its places in the eight countries.

- 2,106 values under 13 top values, at most 6 levels deep. The last member of the hierarchy is the value itself.
- The 100 most frequent values cover 53.0% of the places that have one, 200 cover 70.4%, 400 cover 86.1%, 800 cover 96.3%.
- 1,276,597 places (3.7%) have no value. None of them has a `basic_category` either, so that column does not help there.
- 12 values stand under more than one hierarchy (`hierarchies` says how many). In the three that were looked at with a separate query
  (`restaurant`, `health_care`, `insurance_agency`), the others are 1 to 3 places each. The file keeps the most frequent hierarchy.
- The largest values are not all businesses: `christian_place_of_worship` is fourth, `historic_site` and `park` are among the first twenty.

## Schema as found

From `DESCRIBE` on the first file; the columns that are used were found in all 16.

| Column | Type |
| --- | --- |
| `id` | `VARCHAR` |
| `geometry` | `GEOMETRY('OGC:CRS84')` |
| `confidence` | `DOUBLE` |
| `websites` | `VARCHAR[]` |
| `emails` | `VARCHAR[]` |
| `socials` | `VARCHAR[]` |
| `phones` | `VARCHAR[]` |
| `brand` | `STRUCT(wikidata VARCHAR, "names" STRUCT("primary" VARCHAR, common MAP(VARCHAR, VARCHAR), rules STRUCT(variant VARCHAR, "language" VARCHAR, perspectives STRUCT("mode" VARCHAR, countries VARCHAR[]), "value" VARCHAR, "between" DOUBLE[], side VARCHAR)[]))` |
| `addresses` | `STRUCT(freeform VARCHAR, locality VARCHAR, postcode VARCHAR, region VARCHAR, country VARCHAR)[]` |
| `names` | `STRUCT("primary" VARCHAR, common MAP(VARCHAR, VARCHAR), rules STRUCT(variant VARCHAR, "language" VARCHAR, perspectives STRUCT("mode" VARCHAR, countries VARCHAR[]), "value" VARCHAR, "between" DOUBLE[], side VARCHAR)[])` |
| `sources` | `STRUCT(property VARCHAR, dataset VARCHAR, license VARCHAR, record_id VARCHAR, update_time VARCHAR, confidence DOUBLE, "between" DOUBLE[], provider VARCHAR, "resource" VARCHAR, "version" VARCHAR)[]` |
| `operating_status` | `VARCHAR` |
| `basic_category` | `VARCHAR` |
| `taxonomy` | `STRUCT("primary" VARCHAR, hierarchy VARCHAR[], alternates VARCHAR[])` |
| `version` | `INTEGER` |
| `bbox` | `STRUCT(xmin DOUBLE, ymin DOUBLE, xmax DOUBLE, ymax DOUBLE)` |
| `theme` | `VARCHAR` |
| `type` | `VARCHAR` |

- There are no longitude and latitude columns. The exact position is `geometry`, a point. `bbox` is a small box around it, rounded outwards in the fifth
  decimal of a degree, so it is not the position. DuckDB reads `geometry` without its extension `spatial`, and `geometry::VARCHAR` gives
  `POINT (<longitude> <latitude>)`; the function `ST_X` needs the extension. The estimate of the packed size used `bbox`, where only the length counts.
- Every field the plan expected is there. The old field `categories` is gone.

## Not measured

- Whether a website answers, belongs to the business, or is only its page on a social network. Whether a telephone number works.
- Whether a place is a business that can be a customer. Parks, churches and public offices are in the figures.
- Duplicates. The publisher says that the data holds duplicates and a high share of junk.
- The share of a country's businesses that is in the data.
- The real size of the packed files and of the index; the import will show it.

## Mapped

- Kind: release
- From `tools/finder/measured/taxonomy.json` (release 2026-12-16.0, the eight countries) and the mapping `tools/finder/categories.json` to the
  list in `packages/server/src/finder/catalogue/categories.json`; `tools/finder/test/categories.test.ts` computes the figures.
- 95.2% of all places (32,415,744 of 34,053,021) are mapped; 98.9% of the places that have a value.
- The rest keep the category `other` and are counted: the places without a value (none has a `basic_category`), and places under
  `geographic_entities` (lakes, beaches, rivers, mountains, bridges and the like), which are not businesses.
  Of that group only botanical gardens and nature reserves are mapped, to `park_trail`, as national parks are.
- A mapped place may have a wide category: where no narrower one is mapped, it takes that of the nearest member of its hierarchy.
