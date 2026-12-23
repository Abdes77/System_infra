// Is the job inside the service area? Worked out from the address the conversation recorded and the
// tenant's `serviceArea` setting (TINB4S05). Ported from the owner's Customer-Support repository,
// `packages/leads/src/assess/service-area.ts`
// (https://github.com/Abdes77/customer-support, branch claude/autobuild, commit
// 5e75fe36b576617e6b0c1c77781239d5c18196c1; owner's own code).
// Changes: the settings are `InboxLeadSettings` (its `mode` says whether the postal codes or a
// radius apply); state names are `US_STATES` of the US country pack; the ZIP code is read by
// `zipCodeOf` of `@erp/scheduling`, which also holds the street words; the reasons are catalog
// text, with the state's name and the radius in km.
//
// - `inside` / `outside`: settled by a ZIP code, a state or a listed place.
// - `no_restriction`: nothing is configured, every location is accepted.
// - `unverified`: the location cannot be checked from what is configured. That happens with a
//   service radius (there is no ZIP-code geography in the product) and with a place name that
//   matches none of the listed places while ZIP codes decide.
import { STREET_WORDS, zipCodeOf } from '@erp/scheduling';
import { inboxText } from '../../text.ts';
import type { AreaVerdict, ServiceAreaCheck } from '../contract.ts';
import { type InboxLeadSettings, US_STATES } from '../settings.ts';
import { words } from './text.ts';

/** Places named after a state that lie in another one. */
const STATE_LOOKALIKES = ['kansas city', 'nevada city', 'virginia city', 'michigan city'];

/**
 * A US state named in the text: its code at the end (", TX", "TX 78704"), otherwise the last
 * full state name that is not part of a street or a place name ("Washington Ave", "Kansas
 * City").
 */
export function stateIn(text: string): string | null {
  const trimmed = text.trim();
  // After a comma in any case (", tx 78704"); after a space only in capitals ("Austin TX"),
  // so that "Oak Ct 78704" is not Connecticut.
  const code =
    /,\s*([A-Za-z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/.exec(trimmed)?.[1]?.toUpperCase() ??
    /\s([A-Z]{2})(?:\s+\d{5}(?:-\d{4})?)?\s*$/.exec(trimmed)?.[1];
  if (code !== undefined && Object.hasOwn(US_STATES, code)) return code;

  const tokens = trimmed
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);
  const joined = (from: number, count: number) => tokens.slice(from, from + count).join(' ');
  const matches: { readonly start: number; readonly end: number; readonly code: string }[] = [];
  for (const [stateCode, stateName] of Object.entries(US_STATES)) {
    const name = stateName.toLowerCase();
    const size = name.split(' ').length;
    for (let start = 0; start + size <= tokens.length; start += 1) {
      if (joined(start, size) !== name) continue;
      if (STREET_WORDS.has(tokens[start + size] ?? '')) continue;
      if (STATE_LOOKALIKES.some((place) => joined(start, place.split(' ').length) === place)) {
        continue;
      }
      matches.push({ start, end: start + size, code: stateCode });
    }
  }
  // A name inside a longer one ("virginia" in "west virginia") does not count; the last wins.
  const whole = matches.filter(
    (match) =>
      !matches.some(
        (other) =>
          other !== match &&
          other.start <= match.start &&
          other.end >= match.end &&
          other.end - other.start > match.end - match.start,
      ),
  );
  whole.sort((a, b) => a.start - b.start);
  return whole.at(-1)?.code ?? null;
}

function placeIn(text: string, places: readonly string[]): boolean {
  const have = ` ${words(text).join(' ')} `;
  return places.some((place) => {
    const wanted = words(place).join(' ');
    return wanted.length > 0 && have.includes(` ${wanted} `);
  });
}

export function checkServiceArea(address: string, settings: InboxLeadSettings): ServiceAreaCheck {
  const area = settings.serviceArea;
  const zips = area.mode === 'postal_codes' ? area.postalCodes : [];
  const radius = area.mode === 'radius' ? area.radius : null;
  const { places, states } = area;
  const zip = zipCodeOf(address);
  const state = stateIn(address);
  const result = (
    verdict: AreaVerdict,
    why: string,
    vars?: Readonly<Record<string, string | number>>,
  ): ServiceAreaCheck => ({
    verdict,
    why: inboxText(`lead.assess.area.${why}`, vars),
    zip,
    state,
  });
  const named = state === null ? '' : (US_STATES[state] ?? state);

  if (zip !== null && area.excludedPostalCodes.includes(zip)) {
    return result('outside', 'zipExcluded');
  }
  if (states.length > 0 && state !== null && !states.includes(state)) {
    return result('outside', 'stateNotServed', { state: named });
  }
  if (zip !== null && zips.includes(zip)) return result('inside', 'zipServed');
  if (places.length > 0 && placeIn(address, places)) return result('inside', 'placeServed');
  if (zips.length === 0 && radius === null && places.length === 0) {
    if (states.length === 0) return result('no_restriction', 'noRestriction');
    return state === null
      ? result('unverified', 'stateUnknown')
      : result('inside', 'stateServed', { state: named });
  }
  if (radius !== null) return result('unverified', 'radius', { km: radius.km });
  if (zip !== null && zips.length > 0) return result('outside', 'zipNotServed');
  if (zips.length > 0) return result('unverified', 'zipMissing');
  // Only places are listed and none matched. A bare ZIP code cannot be told apart.
  if (words(address.replaceAll(/\d+/g, ' ')).length === 0) return result('unverified', 'zipOnly');
  return result('outside', 'placeNotServed');
}
