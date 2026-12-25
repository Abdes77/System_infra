// Which places need the two European names (Q41.1547, 1), and whether a place by its id lies in the
// United States by Meta's own place data (board order 616).

const codes = (list: string): ReadonlySet<string> => new Set(list.split(' '));

/** The 34 places where Meta wants both names. */
export const EUROPE: ReadonlySet<string> = codes(
  'AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE AX GF GP MF MQ RE YT',
);

/** Countries with land within 80 km of one of them: a circle there shows ads inside. */
export const NEAR_EUROPE: ReadonlySet<string> = codes(
  'AD AG AI AL BA BL BQ BR BY CH DM DZ GB GG GI IM JE KM KN LC LI MA MC MD ME MK MS NO RS RU SM SR SX TN TR UA VA XK',
);

/** The kernel's PlanPlace fits this shape. A radius place is one whose radiusKm is a number. */
export function needsEuropeanNames(
  places: readonly { country: string; radiusKm: number | null }[],
): boolean {
  return places.some(
    ({ country, radiusKm }) =>
      EUROPE.has(country) || (typeof radiusKm === 'number' && NEAR_EUROPE.has(country)),
  );
}

// The forms of `PLACE_IDS` in the wire's `targeting.ts`, with US as the country.
const US_PLACE = /^(?:country:US|(?:region|city):US:\d+|zip:US:[A-Za-z0-9][A-Za-z0-9 -]*)$/;

/**
 * Our word for the shared rule: whether a place by id lies in the United States by Meta's own place data.
 * `label` is Meta's stored answer about that id, '' when there is none, never a text of the plan; the id
 * alone decides, since what Meta calls a place is no proof of where it lies.
 */
export function isUsPlace(place: { id: string; label: string }): boolean {
  const id: unknown = place?.id;
  return typeof id === 'string' && US_PLACE.test(id);
}
