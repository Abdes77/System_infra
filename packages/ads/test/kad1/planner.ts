// The plans of a history: a version as the planner writes it, with the budgets the kernel names
// (`largestDaily`, `largestMovableDaily`), and what the caller asks before it saves one (docs/DECISIONS.md, TADKS07).
import { localDayAt } from '../../src/calendar.ts';
import type { AdPlan, Goal, PlanCampaign, PlanProblem } from '../../src/index.ts';
import {
  CAPABILITIES,
  checkPlan,
  largestDaily,
  largestMovableDaily,
  planVersionProblems,
} from '../../src/index.ts';
import { aPlanFor } from '../plans.ts';
import type { History, PlanLine } from './history.ts';
import { type Db, monthAt, type Plan } from './state.ts';

/** The end day of a campaign at Google is moved on the first days of a month only. */
export const MOVE_BY = 3;
/** A person's campaign is planned round with so many budgets a month. */
const MONTH_BUDGETS = 38;

const templates = new Map<string, PlanCampaign>();

function templateOf(platform: PlanCampaign['platform'], goal: Goal): PlanCampaign {
  const name = `${platform} ${goal}`;
  let template = templates.get(name);
  if (template === undefined) {
    const kind = CAPABILITIES[platform].kinds[0] as PlanCampaign['kind'];
    template = aPlanFor(platform, kind, goal).campaigns[0] as PlanCampaign;
    templates.set(name, template);
  }
  return template;
}

/** The smallest daily budget of an account's campaigns, in its currency. */
export function smallestDaily(
  { platform, currency }: Pick<Db['accounts'][number], 'platform' | 'currency'>,
  { usdRates }: History,
): number {
  const { kinds, minDailyUsdCents } = CAPABILITIES[platform];
  const cents = minDailyUsdCents[kinds[0] as keyof typeof minDailyUsdCents] as number;
  if (currency === 'USD') return cents;
  const digits = currency === 'JPY' ? 0 : currency === 'KWD' ? 3 : 2;
  return Math.ceil((cents / 100) * Number(usdRates[currency]) * 10 ** digits) + 1;
}

function budgetOf(line: PlanLine, db: Db, history: History, before: number | null, now: number) {
  const account = db.accounts.find(({ id }) => id === line.accountId) as Db['accounts'][number];
  const smallest = smallestDaily(account, history);
  const { of, perMille } = line.budget;
  if (before !== null) return Math.max(smallest, Math.floor((before * perMille) / 1000));
  const month = monthAt(account, now);
  const spent = account.figures.reduce(
    (sum, { day, minor }) => (day.startsWith(month) ? sum + minor : sum),
    0,
  );
  const ofPeople = db.items
    .filter(({ accountId, guard }) => accountId === account.id && !guard.ours)
    .reduce((sum, { guard }) => sum + (guard.dailyMinor ?? 0) * MONTH_BUDGETS, 0);
  const room = Math.max(0, (account.limitMinor ?? smallest * MONTH_BUDGETS) - ofPeople);
  const asked = {
    platform: account.platform,
    limitMinor: Math.floor((room * perMille) / 1000),
    spentThisMonthMinor: Math.floor((spent * perMille) / 1000),
    startDay: line.startDay,
  };
  const daily =
    of === 'movable' ? largestMovableDaily({ ...asked, moveBy: MOVE_BY }) : largestDaily(asked);
  return Math.max(smallest, daily);
}

/** The version these lines ask for; a budget told by the version before is that of the last one that had the key. */
export function writeVersion(
  { goal, lines }: { goal: Goal; lines: readonly PlanLine[] },
  saved: Plan | undefined,
  db: Db,
  history: History,
  now: number,
): AdPlan {
  const last = new Map<string, number>();
  for (const { campaigns } of saved?.versions ?? []) {
    for (const { key, dailyMinor } of campaigns) last.set(key, dailyMinor);
  }
  return {
    version: 1,
    goal,
    language: 'en',
    leadForms: [],
    campaigns: lines.map((line) => {
      const account = db.accounts.find(({ id }) => id === line.accountId);
      const template = templateOf(account?.platform ?? 'google', goal);
      return {
        ...template,
        key: line.key,
        accountId: line.accountId,
        dailyMinor: budgetOf(line, db, history, last.get(line.key) ?? null, now),
        startDay: line.startDay,
        endDay: line.endDay,
        bid: { ...template.bid, maxClickMinor: line.maxClickMinor },
      };
    }),
  };
}

/**
 * What stands against saving the version: the rules of a plan, and what cannot be changed in place, asked for
 * every version saved before. That a campaign which runs already does not start today or later is passed over.
 */
export function versionProblems(
  plan: AdPlan,
  saved: Plan | undefined,
  db: Db,
  history: History,
  now: number,
): { problems: PlanProblem[]; passedOver: number } {
  const versions = saved?.versions ?? [];
  const known = new Map(
    versions.flatMap(({ campaigns }) => campaigns.map(({ key, startDay }) => [key, startDay])),
  );
  const { problems: all } = checkPlan(plan, {
    accounts: db.accounts.map(({ id, platform, currency, timeZone }) => {
      return { id, platform, currency, timeZone, today: localDayAt(now, timeZone) };
    }),
    domains: ['example.com'],
    usdRates: history.usdRates,
  });
  const runsAlready = new Set(
    plan.campaigns.flatMap(({ key, startDay }, n) =>
      known.get(key) === startDay ? [`/campaigns/${n}/startDay`] : [],
    ),
  );
  const isPassed = ({ code, path }: PlanProblem) => code === 'dates' && runsAlready.has(path);
  const left = all.filter((problem) => !isPassed(problem));
  return {
    problems: [
      ...left,
      ...versions.flatMap((version) => planVersionProblems(version, plan)),
    ].filter(({ severity }) => severity === 'error'),
    passedOver: all.length - left.length,
  };
}
