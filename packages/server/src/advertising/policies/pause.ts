// Which wasteful ad groups and keywords are paused today (Q41.1317), the most certain first. Pure. The
// last running ad stays: every pause is checked against the campaign as the pauses before it left it.
import type { DayCampaign, DayDecision, DayGroup, DayInput, DayKeyword, Finding } from './day.ts';
import { paramsOf } from './format.ts';

/** In the order in which a day asks them; a group goes before what is in it (point 11). */
const PAUSE_RULES = [
  { key: 'stop_waste', level: 'ad_group' },
  { key: 'stop_wasteful_keywords', level: 'keyword' },
] as const;

/** Set when a pause of this day has taken the object. */
type Paused = Set<DayGroup | DayKeyword>;

/**
 * Whether the campaign can still show something: an active group with an active ad that was not
 * rejected and, in search, an active keyword in that same group. What a person made counts too.
 */
function canShow(campaign: DayCampaign, paused: Paused): boolean {
  return campaign.groups.some(
    (group) =>
      group.active &&
      !paused.has(group) &&
      group.ads.some((ad) => ad.active && !ad.rejected) &&
      (!campaign.search || group.keywords.some((word) => word.active && !paused.has(word))),
  );
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The smallest probability that nothing is wrong first, then the id. */
const mostCertainFirst = (a: Finding, b: Finding): number =>
  Number(a.vars.probability) - Number(b.vars.probability) || byText(a.subjectId, b.subjectId);

function figuresOf(vars: Finding['vars']): DayDecision['figures'] {
  const figures: DayDecision['figures'] = {};
  for (const [name, value] of Object.entries(vars)) {
    if (typeof value === 'number') figures[name] = Math.round(value * 1e6) / 1e6;
    else if (typeof value === 'string') figures[name] = value;
  }
  return figures;
}

/**
 * The pauses of one account day, and after them the ones that are not made because the campaign would
 * show nothing (`last_ad`); each part by rule, then id. `last_ad` uses up none of the places of a rule.
 * Once a rule has `maxPerDay` pauses, its other findings are left to another day.
 */
export function planPauses(input: DayInput, findings: readonly Finding[]): DayDecision[] {
  const paused: Paused = new Set();
  const made: DayDecision[] = [];
  const kept: DayDecision[] = [];
  for (const { key, level } of PAUSE_RULES) {
    let places = paramsOf(input.rules.rules[key].rule).own.maxPerDay as number;
    const holding = findings.filter((f) => f.policyKey === key && f.holds).sort(mostCertainFirst);
    const changes: DayDecision[] = [];
    const refusals: DayDecision[] = [];
    for (const finding of holding) {
      if (places <= 0) break;
      const campaign = input.campaigns.find((c) => c.id === finding.campaignId);
      const group = campaign?.groups.find((g) => g.id === finding.groupId);
      if (!campaign || !group) continue;
      // A group that is paused today takes its keywords with it: they are no subject any more.
      if (level === 'keyword' && paused.has(group)) continue;
      const object =
        level === 'ad_group' ? group : group.keywords.find((word) => word.id === finding.subjectId);
      if (!object) continue;
      paused.add(object);
      const row = {
        policyKey: key,
        subjectId: finding.subjectId,
        refresh: null,
        figures: figuresOf(finding.vars),
      };
      if (canShow(campaign, paused)) {
        places -= 1;
        const proposal = { do: 'pause', level, objectId: object.id } as const;
        changes.push({ ...row, outcome: 'change', proposal, alarm: null });
      } else {
        paused.delete(object);
        refusals.push({ ...row, outcome: 'last_ad', proposal: null, alarm: 'rule_last_ad' });
      }
    }
    const byId = (a: DayDecision, b: DayDecision) => byText(a.subjectId, b.subjectId);
    made.push(...changes.sort(byId));
    kept.push(...refusals.sort(byId));
  }
  return [...made, ...kept];
}
