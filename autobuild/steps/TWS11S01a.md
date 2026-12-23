# TWS11S01a · The shared type of a found value, and the packages of the readers

## Outcome

Steps S01, S01b, S02, S03 and S04 are built at the same moment by five agents who may not touch one file twice. This step puts down what they share, and makes one function of theirs safe.

1. **New `packages/knowledge/src/profile/found.ts`**, exactly this (types only, no import):

```ts
// What reading the web finds for the business profile (docs/design/part-45.md section 6): one value,
// the address it was read at and how sure the reader is. Types only. The values of the fields have
// the shapes of the stored profile (./fields.ts of track TWS5); knowledge/brand.ts of the server
// binds the two.

/**
 * 3: the page says it in data made for machines (JSON-LD, a `mailto:` or `tel:` link, a meta tag).
 * 2: the visible text names it ("Org.nr", "Phone", a heading "Öppettider").
 * 1: only its form says so. A value of 1 never wins against one of 2 or 3.
 */
export type Sure = 1 | 2 | 3;

export interface Found<T> {
  readonly value: T;
  /** The page it was read at. */
  readonly url: string;
  readonly sure: Sure;
}

export type FoundDay =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export interface FoundAddress {
  /** Street or box, at most 3 lines. */
  lines: string[];
  postalCode: string | null;
  city: string | null;
  region: string | null;
  /** Two capital letters (ISO 3166-1). */
  country: string | null;
}

/** All seven days; `HH:MM`, `open` before `close`, at most 3 a day; an empty list is closed. */
export type FoundHours = Record<FoundDay, { open: string; close: string }[]>;

/** What one page gives. A field with several values has several entries, the surest first. */
export interface FoundFields {
  names?: readonly Found<string>[];
  legalName?: readonly Found<string>[];
  registerNumber?: readonly Found<string>[];
  vatNumber?: readonly Found<string>[];
  address?: readonly Found<FoundAddress>[];
  phone?: readonly Found<string>[];
  email?: readonly Found<string>[];
  hours?: readonly Found<FoundHours>[];
  /** BCP 47 tags. */
  languages?: readonly Found<string>[];
  /** `#rrggbb` in lower case. */
  colors?: readonly Found<string>[];
  /** `https:` addresses. */
  social?: readonly Found<string>[];
}
export type FoundFieldName = keyof FoundFields;

/** The finds of one page: of the business's own website, or of a public page about it. */
export interface PageFound {
  readonly url: string;
  readonly from: 'website' | 'public';
  readonly fields: FoundFields;
}

/** A `mailto:` or `tel:` link: the address without its scheme and query, decoded. */
export interface PageContact {
  readonly kind: 'mail' | 'phone';
  readonly value: string;
  /** The visible text of the link. */
  readonly label: string | null;
}

/** A read page as the readers of the profile get it. */
export interface ProfilePage {
  readonly url: string;
  /** The `lang` attribute of `<html>`. */
  readonly lang: string | null;
  readonly title: string | null;
  /** The `og:site_name`. */
  readonly siteName: string | null;
  /** The visible text, one block or table cell a line, at most 200,000 characters. */
  readonly text: string;
  readonly links: readonly string[];
  /** Parsed JSON-LD blocks. */
  readonly structured: readonly unknown[];
  readonly contacts: readonly PageContact[];
}
```

2. **Three packages** for `@erp/knowledge` (looked up when the track was planned; take these versions):

| Package | Version | Licence | For | Where new |
| --- | --- | --- | --- | --- |
| `libphonenumber-js` | in the catalog (1.13.17) | MIT | phone numbers (S01) | package.json only |
| `stdnum` | 1.17.5 | MIT, no dependencies | company and VAT numbers (S01) | catalog and pins |
| `@csstools/css-tokenizer` | 4.0.3 | MIT, no dependencies | style sheets (S02) | catalog and pins |

   `pnpm-workspace.yaml` (catalog), `tools/checks/pins.mjs` (`allowedMajor`: `stdnum: '1'`, `'@csstools/css-tokenizer': '4'`), `packages/knowledge/package.json` (`catalog:`), `pnpm-lock.yaml` by `pnpm install` (only these two may be new in it). `packages/knowledge` also gets `"fast-check": "catalog:"` in its `devDependencies` (in the catalog, MIT, used by `packages/experiment-rules`) for S04.
3. **`packages/knowledge/test/imports.test.ts`**: `ALLOWED_PACKAGES` grows by the three. Subpaths are accepted by exact match of a second list only: `libphonenumber-js/max`, `stdnum/{at,be,bg,ca,cy,cz,de,dk,ee,es,fi,fr,gb,gr,hr,hu,ie,it,lt,lu,lv,mt,nl,no,pl,pt,ro,se,si,sk,us}` (drop a name the package does not have). `zod/v4`, `stdnum` + any other path and every other package stay refused; add a case for each new rule. Texts that say "three packages" follow. A line in `docs/DECISIONS.md`: why three packages were added (check digits of 30 countries, numbering plans and the CSS syntax are not written again), and that `css-tree` (its data is CC0-1.0), `postcss` (not linear on hostile input) and `sitemapper` (own network access) were refused.
4. **`cleanText` becomes linear** (`packages/knowledge/src/text.ts`). `/[ \t]+\n/g` takes the square of a long run of blanks: `cleanLine` of 200,000 tabs takes 28 s, a page whose `<title>` is 100,000 blanks 7 s, and a page may be 2 MiB. Every reader of S01 to S04 calls it. Same output to the letter for every input: blanks and tabs before a line end go, three or more line ends become two, control characters go, the whole is trimmed. For example trim each line's end by walking back over its last characters. No other function changes; `cleanLine`, `slug` and `comparable` give what they gave. Test in `packages/knowledge/test/text.test.ts`: the old body kept in the test as the reference, compared over at least 2,000 texts generated with `fast-check` from an alphabet of blanks, tabs, `\r`, `\n`, `\u00a0`, `\ufeff`, control characters, letters and an emoji, and over the hand-written edges (blanks at the very end without a line end; only blanks; `\r\r\n`); and 2 MiB of tabs, of blanks, and of `" x"` each under 500 ms.

## Read

- `autobuild/steps/TWS11-common.md`; `packages/knowledge/{package.json,src/text.ts,test/imports.test.ts,test/text.test.ts}`; `tools/checks/pins.mjs`; the catalog of `pnpm-workspace.yaml`

## Owns

- the files named above

## Do not change

- `packages/knowledge/src/index.ts` and the package's `exports` (S05b adds all exports at once); every function of `text.ts` but `cleanText`; `tools/checks/licences.mjs`; any version already in the catalog

## Done when

- `pnpm install --frozen-lockfile --offline` exits 0 afterwards, and `git diff --stat pnpm-lock.yaml` shows additions for the two new packages and for `fast-check` in `packages/knowledge` only
- `pnpm test packages/knowledge` passes
- the three `--only` commands exit 0 (licences and pins are part of `check`)
- `node --input-type=module` in `packages/knowledge` can import `fast-check`, `stdnum/se`, `libphonenumber-js/max` and `@csstools/css-tokenizer`

## For the reviewer

The packages are new to the product: licence, lock file, exact subpaths, versions against the registry's names. Then `cleanText`: look for an input on which old and new differ (a run of blanks before `\r\n`, other white space that only `trim` takes), and for one that is still slow.

## Out of scope

- Any other function; the profile type of TWS5 (its file `profile/fields.ts` is not on this branch yet: do not write one).
