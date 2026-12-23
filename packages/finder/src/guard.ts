// The approach guard, its pure half (design part 39, section 5; Q39.107): may this business be
// approached, and with which duties. Approval, switches, stops, known and recent are the
// database's. Whatever is missing or not of its type is a no, and nothing is thrown.
import { dayNumber } from './internal/dates.ts';
import { LAW, lawRowOf } from './law.ts';
import type { ApproachCase, ApproachNo, Duty, LawRow, LawTable } from './types.ts';

/** The duties of every approach, calls too. */
const ALWAYS: readonly Duty[] = ['who', 'postal_address', 'where_found', 'stop_link'];
/** Every duty, in the order of the type `Duty`. */
const DUTIES: readonly Duty[] = [...ALWAYS, 'is_advertising'];
/** So many days after it was seen, a published address still counts. */
const EVIDENCE_DAYS = 30;

/** Open, with duties this file knows: one it does not know could not be handed on. */
const isOpen = (row: LawRow | null): row is LawRow =>
  row?.open === true && row.duties.every((duty) => DUTIES.includes(duty));

/** The number of a day, null also for what is no text: a pattern would read `['2026-06-10']` as one. */
const dayOf = (day: unknown) => (typeof day === 'string' ? dayNumber(day) : null);

function isProof(evidence: ApproachCase['evidence'], today: string): boolean {
  if (typeof evidence?.url !== 'string' || evidence.url.trim() === '') return false;
  const [seen, now] = [dayOf(evidence.seenOn), dayOf(today)];
  return seen !== null && now !== null && seen <= now && now - seen <= EVIDENCE_DAYS;
}

/** The first no in the order of the design, or the duties the letter or the call must fulfil. */
export function mayApproach(
  c: ApproachCase,
  law: LawTable = LAW,
): { ok: true; duties: Duty[] } | { ok: false; because: ApproachNo } {
  // The no of the question being asked. A value that makes it throw gets this no as well.
  let because: ApproachNo = 'said_no';
  try {
    if (c.siteSaysNo !== false) return { ok: false, because };

    because = 'country_unknown';
    const countries = [...c.countries];
    if (countries.length === 0) return { ok: false, because };

    because = 'country_closed';
    const rows = countries.map((country) => lawRowOf(country, c.channel, law));
    if (!rows.every(isOpen)) return { ok: false, because };

    because = 'legal_form';
    if (!rows.every((row) => row.forms.some((form) => form === c.legalForm))) {
      return { ok: false, because };
    }

    if (c.channel !== 'call') {
      because = 'address_kind';
      if (c.address?.kind !== 'general' || c.address.domainIsSite !== true) {
        return { ok: false, because };
      }
      because = 'no_evidence';
      if (!isProof(c.evidence, c.today)) return { ok: false, because };
    }

    const asked = new Set([...ALWAYS, ...rows.flatMap((row) => row.duties)]);
    return { ok: true, duties: DUTIES.filter((duty) => asked.has(duty)) };
  } catch {
    return { ok: false, because };
  }
}
