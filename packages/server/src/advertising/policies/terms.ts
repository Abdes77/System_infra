// Search words that cost money and never brought a lead (Q41.1318). Pure. What people typed may be
// about themselves: the text of a word goes into a decision only when the word is blocked, and into
// no figure, error or log line.
import { createHash } from 'node:crypto';
import { waste } from '@erp/ads-signals';
import { ExprError, evaluate } from '@erp/records/expr';
import type { DayCampaign, DayDecision, DayInput, TermRow } from './day.ts';
import { paramsOf } from './format.ts';
import { ageDays, isMonday, judgeable, resultsCount, targetOf, usdToMinor } from './series.ts';

/** The most words blocked in one campaign, and the longest word that is blocked. */
const MOST_BLOCKED = 200;
const MOST_CHARACTERS = 80;
const MOST_WORDS = 10;
/** A word with one of these is never blocked: it would reach the platform, a log or a screen. */
const CONTROL = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\p{Cf}\p{Default_Ignorable_Code_Point}]/u;
/** What nobody sees, as a soft hyphen or a space of no width, and the apostrophes people leave out. */
const LEFT_OUT = /[\p{Cf}\p{Default_Ignorable_Code_Point}'\u2019\u02bc]/gu;

/** All rows of one word in one campaign together, without its text. */
export type TermSum = Omit<TermRow, 'text'> & { termId: string };

/** The form in which words are compared and blocked. */
const compared = (text: string): string =>
  text.normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase().normalize('NFC');

export function termId(campaignId: string, text: string): string {
  const hash = createHash('sha256').update(`${campaignId}\n${compared(text)}`);
  return hash.digest('hex').slice(0, 32);
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function row(
  subjectId: string,
  outcome: 'full' | 'bad_input' | 'list_incomplete' | 'results_not_measured',
  alarm: DayDecision['alarm'] = null,
): DayDecision {
  const policyKey = 'block_wasteful_terms';
  return { policyKey, subjectId, outcome, proposal: null, refresh: null, alarm, figures: {} };
}

interface Wasteful {
  campaign: DayCampaign;
  termId: string;
  vars: Record<string, number | boolean> & { probability: number };
}

/** A broken figure makes the whole sum one that the signal refuses. */
const sound = (sum: TermSum): boolean =>
  Number.isSafeInteger(sum.spendMinor) &&
  sum.spendMinor >= 0 &&
  Number.isSafeInteger(sum.clicks) &&
  sum.clicks >= 0 &&
  Number.isFinite(sum.leads) &&
  sum.leads >= 0;

function add<S extends TermSum>(into: S, more: TermSum): void {
  into.spendMinor += sound(more) ? more.spendMinor : Number.NaN;
  into.clicks += more.clicks;
  into.leads += more.leads;
}

const empty = (campaignId: string, id: string): TermSum => ({
  campaignId,
  termId: id,
  spendMinor: 0,
  clicks: 0,
  leads: 0,
});

/**
 * The sums that are wasteful without a lead in a campaign that may be judged, and the rows that say
 * what could not be judged. Sums of one id are added up first.
 */
function judge(
  input: DayInput,
  sums: readonly TermSum[],
): { wasteful: Wasteful[]; refused: DayDecision[] } {
  const wasteful: Wasteful[] = [];
  const refused: DayDecision[] = [];
  const { enabled, rule } = input.rules.rules.block_wasteful_terms;
  if (!input.rules.on || !enabled) return { wasteful, refused };

  const { signal, own } = paramsOf(rule);
  const free = judgeable(input, 'campaign', own.minAgeDays as number);
  const campaigns = new Map(free.map((unit) => [unit.campaign.id, unit.campaign]));
  const totals = new Map<string, TermSum>();
  for (const sum of sums) {
    if (!campaigns.has(sum.campaignId)) continue;
    const key = `${sum.campaignId}\n${sum.termId}`;
    const total = totals.get(key) ?? empty(sum.campaignId, sum.termId);
    add(total, sum);
    totals.set(key, total);
  }
  if (totals.size === 0) return { wasteful, refused };

  const window = own.windowDays as number;
  const counted = resultsCount(input, window);
  const minSpendMinor = usdToMinor(signal.minSpendMinor as number, input.minorPerUsdCent);
  // The set of `paramsOf` goes to the signal whole, as in `findings.ts`.
  const params = { ...signal, minSpendMinor } as NonNullable<Parameters<typeof waste>[1]>;
  const targets = new Map<string, number>();
  let unmeasured = false;
  for (const total of totals.values()) {
    const campaign = campaigns.get(total.campaignId) as DayCampaign;
    if (!counted || !campaign.countsLeads) {
      unmeasured = true;
      continue;
    }
    let target = targets.get(campaign.id);
    if (target === undefined) {
      target = targetOf(input, campaign, rule);
      targets.set(campaign.id, target);
    }
    try {
      const { spendMinor, clicks, leads } = total;
      const result = waste({ spendMinor, leads, targetCostMinor: target }, params);
      const vars = {
        ...result,
        spendMinor,
        leads: Math.round(leads * 1e6) / 1e6,
        clicks,
        ageDays: ageDays(campaign.since, input.day),
      };
      const scope = { user: { id: null }, now: input.pace.now, vars };
      // A condition of a tenant narrows the rule; it never blocks a word with a lead or no waste.
      if (evaluate(rule.when, null, scope) && result.wasteful && leads === 0) {
        wasteful.push({ campaign, termId: total.termId, vars });
      }
    } catch (error) {
      if (!(error instanceof TypeError || error instanceof ExprError)) throw error;
      refused.push(row(total.termId, 'bad_input'));
    }
  }
  if (unmeasured) {
    const alarm = isMonday(input.day) ? 'rule_note' : null;
    refused.push(row(input.accountId, 'results_not_measured', alarm));
  }
  return { wasteful, refused };
}

/** The ids of these sums that are wasteful without a lead: who keeps no text asks which to read. */
export function wastefulTerms(input: DayInput, sums: readonly TermSum[]): string[] {
  return judge(input, sums)
    .wasteful.map((found) => found.termId)
    .sort(byText);
}

/**
 * The words of a name or a search between single spaces: whatever the case, `ß` as `ss`, both letters i
 * of Turkish as one; punctuation parts words.
 */
const wordsOf = (text: string): string => {
  const large = text.normalize('NFC').toUpperCase();
  const folded = large
    .toLowerCase()
    .replace(/i\u0307/g, 'i')
    .normalize('NFC');
  return ` ${(folded.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).join(' ')} `;
};

/** The words as written, and with `Anna's` as `Annas`. */
type Forms = readonly [string, string];
const formsOf = (text: string): Forms => [wordsOf(text), wordsOf(text.replace(LEFT_OUT, ''))];

/** Whether the words of `inner` stand in `outer`, whole and side by side. */
const holds = (outer: Forms, inner: Forms): boolean =>
  inner.some((words, i) => words.trim() !== '' && outer[i]?.includes(words));

/**
 * Whether this word may be shut out at all, whatever it cost. The platforms take a blocked word as a
 * phrase: every search that holds it is shut out too. So it stands in nothing the campaign must `keep`.
 */
function mayBlock(text: string, brands: readonly Forms[], keep: readonly Forms[]): boolean {
  if ([...text].length > MOST_CHARACTERS || text.split(' ').length > MOST_WORDS) return false;
  const forms = formsOf(text);
  // Signs alone cannot be compared with a name.
  if (forms[0].trim() === '') return false;
  return !brands.some((brand) => holds(forms, brand)) && !keep.some((kept) => holds(kept, forms));
}

/**
 * The words blocked today, the most certain first up to `maxPerDay`, and after them the rows without
 * a change; each part by subject. A list that did not reach its end blocks nothing: a lead of a word
 * may stand in the part that was not read.
 */
export function planTerms(input: DayInput): DayDecision[] {
  const { enabled, rule } = input.rules.rules.block_wasteful_terms;
  const { terms } = input;
  if (!terms || !input.rules.on || !enabled) return [];
  if (!terms.complete) return [row(input.accountId, 'list_incomplete')];

  const words = new Map<string, TermSum & { text: string; control: boolean }>();
  for (const given of terms.rows) {
    const text = compared(given.text);
    const id = termId(given.campaignId, text);
    const word = words.get(id) ?? { ...empty(given.campaignId, id), text, control: false };
    add(word, { ...given, termId: id });
    word.control ||= CONTROL.test(given.text);
    words.set(id, word);
  }

  const { wasteful, refused } = judge(input, [...words.values()]);
  wasteful.sort((a, b) => a.vars.probability - b.vars.probability || byText(a.termId, b.termId));
  const brands = terms.brands.map(formsOf);
  const kept = new Map<string, Forms[]>();
  /** Brands, the keywords of the campaign whatever their status, and its words that brought a lead. */
  const keptBy = (campaign: DayCampaign): Forms[] => {
    let keep = kept.get(campaign.id);
    if (!keep) {
      const texts = campaign.groups.flatMap((group) => group.keywords.map(({ text }) => text));
      for (const word of words.values()) {
        if (word.campaignId === campaign.id && word.leads !== 0) texts.push(word.text);
      }
      keep = [...brands, ...texts.map(formsOf)];
      kept.set(campaign.id, keep);
    }
    return keep;
  };
  let places = paramsOf(rule).own.maxPerDay as number;
  const blocked = new Map<string, number>();
  const full = new Set<string>();
  const changes: DayDecision[] = [];
  for (const { campaign, termId: id, vars } of wasteful) {
    const { text, control } = words.get(id) as { text: string; control: boolean };
    if (control || !mayBlock(text, brands, keptBy(campaign))) continue;
    const now = blocked.get(campaign.id) ?? 0;
    if (campaign.blockedTerms + now >= MOST_BLOCKED) {
      full.add(campaign.id);
      continue;
    }
    if (places <= 0) continue;
    places -= 1;
    blocked.set(campaign.id, now + 1);
    const { wasteful: _, ...figures } = vars;
    changes.push({
      policyKey: 'block_wasteful_terms',
      subjectId: id,
      outcome: 'change',
      proposal: { do: 'block_term', campaignId: campaign.id, text },
      refresh: null,
      alarm: null,
      figures: figures as Record<string, number>,
    });
  }
  const bySubject = (a: DayDecision, b: DayDecision) => byText(a.subjectId, b.subjectId);
  const rest = [...refused, ...[...full].map((id) => row(id, 'full'))];
  return [...changes.sort(bySubject), ...rest.sort(bySubject)];
}
