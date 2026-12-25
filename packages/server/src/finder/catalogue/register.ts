// Norway's register of units (Enhetsregisteret, data.brreg.no, licence NLOD 2.0): which form a
// business has, because the law treats a limited business and a sole trader differently. One
// answer or null, never a guess; what a form means is decided by the caller (TLFK). Nothing is
// stored or logged here.
//
// Documentation: https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html, the
// sections "Hent enhet på organisasjonsnummer" and "Søk etter enheter".

import { participantOf } from '@erp/einvoice';
import { egress } from '../../adapters/egress.ts';
import { foldText } from './format.ts';

const HOST = 'data.brreg.no';
const UNITS = `https://${HOST}/enhetsregisteret/api/enheter`;
/** The version of the answers this reader was written for (documentation, "Media typer"). */
const ACCEPT = 'application/vnd.brreg.enhetsregisteret.enhet.v2+json';
const POLICY = {
  hosts: [HOST],
  timeoutMs: 5_000,
  maxRedirects: 0,
  maxResponseBytes: 262_144,
} as const;
/** The register takes a name of 1 to 180 characters. */
const NAME_MAX = 180;
/**
 * The hits of one search that are read; a search with more is not complete and answers nothing. A
 * unit with every field of the documentation's example is 3,832 bytes of JSON, so a full page of 50
 * fits `maxResponseBytes` with a third to spare; 100 of them would not (register.test.ts).
 */
const SEARCH_SIZE = 50;
/** The register has one filter for each of the two addresses of a unit; both at once would ask for both. */
const ADDRESS_FILTERS = ['forretningsadresse.postnummer', 'postadresse.postnummer'] as const;
const FORM = /^[A-ZÆØÅ]{2,10}$/;

type Json = Record<string, unknown>;

interface Unit {
  number: string;
  name: string;
  /** Null when the unit is deleted or its form is missing or unreadable. */
  form: string | null;
}

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** A unit of an answer, or null when it cannot be read. */
function unitOf(value: unknown): Unit | null {
  if (!isObject(value)) return null;
  const { organisasjonsnummer: number, navn: name, organisasjonsform: kind } = value;
  if (typeof number !== 'string' || typeof name !== 'string') return null;
  // The number tells two units apart: without a real one, two could count as one.
  if (!/^[0-9]{9}$/.test(number)) return null;
  // A deleted unit has a deletion date, and the class `SlettetEnhet`.
  const deleted = value.slettedato != null || value.respons_klasse === 'SlettetEnhet';
  const code = isObject(kind) ? kind.kode : undefined;
  return {
    number,
    name,
    form: !deleted && typeof code === 'string' && FORM.test(code) ? code : null,
  };
}

/** One request to the register: the JSON object of a 200 answer, else null. */
async function ask(url: string): Promise<Json | null> {
  try {
    const answer = await egress().request(
      { method: 'GET', url, headers: { accept: ACCEPT } },
      POLICY,
    );
    if (answer.status !== 200) return null;
    const body: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(answer.body));
    return isObject(body) ? body : null;
  } catch {
    // Refused, timed out, too large, not UTF-8 or not JSON: no answer. The URL is not logged.
    return null;
  }
}

async function formByNumber(number: string): Promise<string | null> {
  const body = await ask(`${UNITS}/${number}`);
  const unit = body === null ? null : unitOf(body);
  return unit?.number === number ? unit.form : null;
}

/** All hits of one search, or null when the answer is missing, cut or unreadable. */
async function search(name: string, filter: string, postalCode: string): Promise<Unit[] | null> {
  const query = new URLSearchParams({
    navn: name,
    navnMetodeForSoek: 'FORTLOEPENDE',
    [filter]: postalCode,
    size: String(SEARCH_SIZE),
  });
  const body = await ask(`${UNITS}?${query}`);
  if (body === null || !isObject(body.page)) return null;
  const total = body.page.totalElements;
  // With no hit the list may be left out.
  const embedded = isObject(body._embedded) ? body._embedded.enheter : undefined;
  const list = embedded === undefined && total === 0 ? [] : embedded;
  if (!Array.isArray(list) || total !== list.length) return null;
  const units = list.map(unitOf);
  if (!units.every((unit) => unit !== null)) return null;
  // One unit listed twice stands in the place of another that is missing.
  return new Set(units.map((unit) => unit.number)).size === total ? units : null;
}

async function formByName(name: string, postalCode: string): Promise<string | null> {
  const answers = await Promise.all(
    ADDRESS_FILTERS.map((filter) => search(name, filter, postalCode)),
  );
  // A second unit of the same name could be in a search that did not answer in full.
  if (answers.includes(null)) return null;
  const wanted = foldText(name);
  const same = new Map<string, Unit>();
  for (const unit of answers.flatMap((units) => units ?? [])) {
    if (foldText(unit.name) !== wanted) continue;
    // The two searches disagree on one unit (it changed between them): neither is believed.
    if (same.has(unit.number) && same.get(unit.number)?.form !== unit.form) return null;
    same.set(unit.number, unit);
  }
  const [only, second] = same.values();
  return second === undefined ? (only?.form ?? null) : null;
}

/**
 * The register's code of the form (`AS`, `ENK`, …), or null: not Norway, not found, more than
 * one, no answer. Never throws. A good number decides alone (one request); else the name with the
 * postal code (two searches).
 */
export async function registerFormOf(
  country: string,
  business: { name: string; postalCode: string | null; number: string | null },
): Promise<string | null> {
  if (country !== 'NO') return null;
  try {
    const digits = business.number?.replace(/\s/g, '') ?? '';
    const number = /^[0-9]{9}$/.test(digits) ? participantOf('NO', digits, null)?.id : undefined;
    if (number !== undefined) return await formByNumber(number);
    const name = business.name.trim();
    const postalCode = business.postalCode?.replace(/\s/g, '') ?? '';
    // A name of punctuation alone folds to nothing and would be the same as any other such name.
    if (name.length > NAME_MAX || foldText(name) === '' || !/^[0-9]{4}$/.test(postalCode)) {
      return null;
    }
    return await formByName(name, postalCode);
  } catch {
    return null;
  }
}
