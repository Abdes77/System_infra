// What becomes of the two names Meta shows on ads in Europe, who pays and who benefits (Q41.1547, 2
// to 5). No name goes into an error or a log: what is refused is a code.

export interface Names {
  payor: string | null;
  beneficiary: string | null;
}
export type NamesState = 'same' | 'missing' | 'other' | 'half';
type Wanted = { payor: string; beneficiary: string };

/** What the wire sends at most. */
const MAX_NAME = 512;

/** A name without the spaces around it; null when there is no letter and no digit to read. */
function readable(name: string | null): string | null {
  const text = name?.trim() ?? '';
  return /[\p{L}\p{N}]/u.test(text) ? text : null;
}

/** A name of ours that can be sent: the wire refuses control characters. */
function known(name: string | null): string | null {
  const text = readable(name);
  return text === null || /\p{Cc}/u.test(text) ? null : text;
}

export function namesState(stands: Names, wanted: Wanted | null): NamesState {
  const payor = readable(stands.payor);
  const beneficiary = readable(stands.beneficiary);
  if (payor === null && beneficiary === null) return 'missing';
  if (payor === null || beneficiary === null) return 'half';
  const same = payor === wanted?.payor.trim() && beneficiary === wanted.beneficiary.trim();
  return same ? 'same' : 'other';
}

export function judgeNames(
  given: { origin: 'managed' | 'connected'; legalName: string | null; payerName: string | null },
  stands: Names,
):
  | { keep: true }
  | { set: Wanted }
  | { refuse: 'dsa_name_missing' | 'our_name_missing' | 'dsa_name_too_long' | 'dsa_unclear' } {
  const managed = given.origin === 'managed';
  if (!managed) {
    // The customer's own account: what a person wrote there stays.
    const state = namesState(stands, null);
    if (state === 'half') return { refuse: 'dsa_unclear' };
    if (state !== 'missing') return { keep: true };
  }
  const beneficiary = known(given.legalName);
  const payor = managed ? known(given.payerName) : beneficiary;
  if (managed && payor === null) return { refuse: 'our_name_missing' };
  if (payor === null || beneficiary === null) return { refuse: 'dsa_name_missing' };
  if (payor.length > MAX_NAME || beneficiary.length > MAX_NAME) {
    return { refuse: 'dsa_name_too_long' };
  }
  const wanted = { payor, beneficiary };
  return namesState(stands, wanted) === 'same' ? { keep: true } : { set: wanted };
}
