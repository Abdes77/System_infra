// What runs around the versions of `knowledge.extract` (track TSI1, docs/design/part-44.md section
// 5): registering it, the check of every fact before it is stored, the outcome of a page, and what
// became of the facts of a page two weeks later. The definition is `automation.ts`.
import type { TenantDb } from '@erp/db';
import { type DropReason, type PersonalReason, pageKey, type VerifiedFacts } from '@erp/knowledge';
import {
  meanBefore,
  type PickedVersion,
  registerAutomation,
  type UnitOutcome,
  type UnitResult,
  type UnitRow,
} from '../automations/index.ts';
import { sha256Hex } from '../hash.ts';
import { KNOWLEDGE_EXTRACT } from './automation.ts';
import type { FactSource } from './extract.ts';
import type { FactsAnswer } from './model.ts';

/** Tells the platform about the automation; again changes nothing. */
export function registerKnowledgeExtract(): void {
  registerAutomation(KNOWLEDGE_EXTRACT, { results: keptFacts });
}

// ---------- the page ----------

const pageHash = (pageUrl: string): string => sha256Hex(pageKey(pageUrl) ?? pageUrl);

/**
 * The case unit of a page: by the final address its facts are stored with, so two addresses that
 * lead to one page are one unit.
 */
export const unitOfPage = (sourceId: string, pageUrl: string): string =>
  `${sourceId}:${pageHash(pageUrl)}`;

/**
 * The case unit of a run. A page of the business's own website is `unitOfPage`. A public page and a
 * page of a file run with the text of the version too, and their runs, failures and tokens are
 * counted, but nothing is ever read about their facts: the unit begins with the origin and so names
 * no source, for which `keptFacts` answers no value without a look. The figure compares a page with
 * the tenant's other website pages. Of a public page the better origins and the rule about people
 * decide what is stored; a file may be internal, now or later, and nothing is to be learned from
 * what became of its facts.
 */
export const unitOfRun = (
  { origin, sourceId }: Pick<FactSource, 'origin'> & { sourceId: string },
  pageUrl: string,
): string => `${origin === 'website' ? '' : `${origin}:`}${unitOfPage(sourceId, pageUrl)}`;

/** Where facts are written to: the tenant, the source and the page. */
export const placeOfFacts = (tenantId: string, sourceId: string, pageUrl: string): string =>
  `${tenantId.toLowerCase()}:${unitOfPage(sourceId, pageUrl)}`;

// ---------- the check before a fact is stored ----------

/**
 * Whether a dropped fact counts against the version: the model wrote something the page does not
 * bear out, or nothing usable. An instruction was put there by the website; a duplicate and a fact
 * over the limit are on the page and only not needed. What concerns a person is on the page too:
 * the platform refuses it, and that says nothing about the version.
 */
const VERSION_AT_FAULT: Readonly<Record<DropReason | PersonalReason, boolean>> = {
  quote_not_on_page: true,
  figure_not_on_page: true,
  invalid: true,
  empty: true,
  too_long: true,
  instruction: false,
  duplicate: false,
  over_limit: false,
  personal_number: false,
  team_elsewhere: false,
  private_details: false,
  sensitive: false,
};

/**
 * Asks the version's limits about every fact of the answer. `facts` are those that may be stored;
 * the unit failed when the answer could not be read, or when more than half of the facts that were
 * asked about are refused.
 */
export async function askLimits(
  v: PickedVersion,
  answer: FactsAnswer,
  verified: VerifiedFacts,
  samePage: boolean,
): Promise<{ facts: VerifiedFacts; outcome: UnitOutcome }> {
  let asked = 0;
  let refused = 0;
  const allowed = async (onPage: boolean, place: number): Promise<boolean> => {
    asked += 1;
    const { ok } = await v.mayAct({
      name: 'store_fact',
      facts: { on_page: onPage, place, same_page: samePage },
    });
    if (!ok) refused += 1;
    return ok;
  };
  for (const [reason, count] of Object.entries(verified.dropped)) {
    if (!VERSION_AT_FAULT[reason as DropReason]) continue;
    for (let i = 0; i < count; i++) await allowed(false, 1);
  }
  const facts: VerifiedFacts['facts'][number][] = [];
  for (const [at, fact] of verified.facts.entries()) {
    if (await allowed(true, at + 1)) facts.push(fact);
  }
  const { tokens } = answer;
  const outcome = (): UnitOutcome => {
    if (!answer.readable) return { ok: false, code: 'answer_not_readable', tokens };
    if (refused * 2 > asked) return { ok: false, code: 'fact_not_on_page', tokens };
    return { ok: true, tokens };
  };
  return { facts: { ...verified, facts }, outcome: outcome() };
}

// ---------- what became of the facts ----------

const FIGURE = 'kept_facts';
/** The id of a source as a unit begins with it (`unitOfPage`). */
const SOURCE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEPT_AFTER_HOURS = KNOWLEDGE_EXTRACT.figures.find((f) => f.key === FIGURE)?.after ?? 0;

/** Times are microseconds since 1970, as exact as the database holds them. */
interface FactRow extends Record<string, unknown> {
  page_url: string | null;
  /** Null: the source has no fact. */
  created: number | null;
  kept: boolean;
}
interface RunRow extends Record<string, unknown> {
  at: number;
  began: number;
  /** When another version first read the page at or after `began`. */
  next: number | null;
  /** That was before the figure was finished. */
  shared: boolean;
}

/**
 * The website facts of a source and the runs on its units, or null when the source is gone. An
 * internal fact is not kept: a person took it from the public, also when a tenant restore left it
 * without `edited_by` (restore.ts).
 */
function readSource(
  db: TenantDb,
  sourceId: string,
  units: readonly UnitRow[],
): Promise<{ facts: FactRow[]; runs: RunRow[] } | null> {
  return db.read(async (tx) => {
    const facts = await tx.query<FactRow>(
      `select i.page_url, (extract(epoch from i.created_at) * 1000000)::float8 as created,
              i.archived_at is null and i.edited_by is null and i.audience = 'public' as kept
         from tenant.knowledge_sources s
         left join tenant.knowledge_items i
           on i.tenant_id = s.tenant_id and i.source_id = s.id and i.origin = 'website'
        where s.tenant_id = $1::uuid and s.id = $2::uuid`,
      [tx.tenantId, sourceId],
    );
    if (facts.length === 0) return null;
    const runs = await tx.query<RunRow>(
      `select u.at, (extract(epoch from u.began) * 1000000)::float8 as began,
              (extract(epoch from o.next) * 1000000)::float8 as next,
              coalesce(o.next < u.began + $4::float8 * interval '1 hour', false) as shared
         from jsonb_to_recordset($3::text::jsonb) as u(at int, unit text, number int, began timestamptz)
        cross join lateral (
          select min(a.began_at) as next from tenant.automation_units a
           where a.tenant_id = $1::uuid and a.key = $2 and a.unit = u.unit
             and a.number <> u.number and a.began_at >= u.began) o`,
      [
        tx.tenantId,
        KNOWLEDGE_EXTRACT.key,
        JSON.stringify(
          units.map(({ unit, number, beganAt }, at) => ({ at, unit, number, began: beganAt })),
        ),
        KEPT_AFTER_HOURS,
      ],
    );
    return { facts, runs };
  });
}

/**
 * How many facts the version stored itself, or null when nobody can say whose the facts of the page
 * are: it had facts before the unit began (known facts are not proposed again), or another version
 * read it before the figure was finished.
 */
function ownFacts(run: RunRow | undefined, facts: readonly FactRow[]): number | null {
  if (run === undefined || run.shared) return null;
  const { began, next } = run;
  if (facts.some((f) => f.created !== null && f.created < began)) return null;
  return facts.filter((f) => f.kept && f.created !== null && (next === null || f.created < next))
    .length;
}

/**
 * The figure `kept_facts` of the units for which it is due: the facts the version stored that are
 * still active and that no person touched, against the tenant's own mean before.
 */
async function keptFacts(db: TenantDb, units: readonly UnitRow[]): Promise<UnitResult[]> {
  const bySource = new Map<string, UnitRow[]>();
  const results: UnitResult[] = [];
  for (const unit of units) {
    if (!unit.due.includes(FIGURE)) continue;
    const sourceId = unit.unit.slice(0, Math.max(0, unit.unit.indexOf(':')));
    // A unit that names no source is finished without a value, and the others are answered: its
    // name would fail the read of every unit handed in with it, in an error that repeats it.
    if (!SOURCE_ID.test(sourceId)) results.push({ unit, figure: FIGURE, value: null });
    else bySource.set(sourceId, [...(bySource.get(sourceId) ?? []), unit]);
  }
  for (const [sourceId, own] of bySource) {
    const source = await readSource(db, sourceId, own);
    const byUnit = new Map<string, FactRow[]>();
    for (const fact of source?.facts ?? []) {
      if (fact.page_url === null) continue;
      const unit = unitOfPage(sourceId, fact.page_url);
      byUnit.set(unit, [...(byUnit.get(unit) ?? []), fact]);
    }
    const runs = new Map(source?.runs.map((run) => [run.at, run]));
    for (const [at, unit] of own.entries()) {
      const raw = ownFacts(runs.get(at), byUnit.get(unit.unit) ?? []);
      if (raw === null) {
        results.push({ unit, figure: FIGURE, value: null });
        continue;
      }
      const mean = await meanBefore(db, unit.key, FIGURE, unit.beganAt);
      results.push({ unit, figure: FIGURE, value: mean === null ? null : raw / mean, raw });
    }
  }
  return results;
}
