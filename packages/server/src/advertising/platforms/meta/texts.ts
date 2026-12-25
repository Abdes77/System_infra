// How long a text of an ad may be at Meta (board order 577). The two checks in `main` disagree on a
// main text (`@erp/ads` lets 2,200 characters pass, `@erp/ads-text` 1,024), so until TADS settles the
// number no text is sent that either of them refuses. `texts.test.ts` holds these numbers against both.

/** Characters as both checks count them at Meta: code points of the text as it is sent. */
export const TEXT_LIMITS = { headlines: 255, descriptions: 255, primaryTexts: 1024 } as const;

type Field = keyof typeof TEXT_LIMITS;

/** The kernel's PlanAd fits this shape. */
export function refuseTexts(
  ad: Readonly<Record<Field, readonly string[]>>,
): 'text_too_long' | null {
  const long = (Object.keys(TEXT_LIMITS) as Field[]).some((field) =>
    ad[field].some((text) => [...text].length > TEXT_LIMITS[field]),
  );
  return long ? 'text_too_long' : null;
}
