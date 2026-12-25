// The platforms, as their pages say (pages.ts): a campaign that spends as much, or as unevenly, as its
// platform allows. It knows nothing of our system; changes reach it from outside, minutes after they were sent.
import type { AdsPlatform } from '../../src/index.ts';
import { leftInMonth, leftInWeek, lengthOf, monthOf, weekOf } from './days.ts';
import { PAGES, type Page } from './pages.ts';
import type { Dice } from './random.ts';

type Style = 'at_once' | 'as_late_as_it_can' | 'uneven' | 'even' | 'nothing';
type Hour = 'now' | 'dusk' | 'any';

/** What a change makes of a campaign. */
export interface Wish {
  active?: boolean;
  budget?: number;
  end?: number;
}

interface Pending {
  wish: Wish;
  /** The day already goes by the higher of both budgets while the change does not work yet. */
  early: boolean;
}

export interface Campaign {
  readonly id: string;
  readonly accountId: string;
  readonly platform: AdsPlatform;
  readonly ours: boolean;
  active: boolean;
  /** null: only a budget for its whole life. */
  budget: number | null;
  end: number | null;
  /** Of a budget for its whole life: what is left. */
  life: number;
  readonly lifeAtFirst: number | null;
  /** Every spending: minute and amount, per local day. */
  readonly spent: Map<number, [minute: number, minor: number][]>;
  /** What the platform remembers. */
  today: number;
  highest: number;
  spentToday: number;
  /** Thousandths of a minor unit that the running period still allows. */
  allowance: number;
  /** No change has started the running period anew. */
  untouched: boolean;
  pending: Pending[];
  style: Style;
  hour: Hour;
  share: number;
}

export class Platform {
  readonly campaigns = new Map<string, Campaign>();
  readonly #dice: Dice;
  readonly #dayRuleOnly: boolean;
  readonly #isGreedy: boolean;
  readonly #onSpend: (campaign: Campaign, minor: number) => void;

  constructor(
    dice: Dice,
    how: {
      /** The platform keeps the rule of a single day and no other. */
      dayRuleOnly: boolean;
      /** Everything it may, mostly on the first days. */
      isGreedy: boolean;
    },
    onSpend: (campaign: Campaign, minor: number) => void,
  ) {
    this.#dice = dice;
    this.#dayRuleOnly = how.dayRuleOnly;
    this.#isGreedy = how.isGreedy;
    this.#onSpend = onSpend;
  }

  add(
    start: Pick<
      Campaign,
      'id' | 'accountId' | 'platform' | 'ours' | 'active' | 'budget' | 'end' | 'today'
    >,
    life: number | null,
  ): Campaign {
    const campaign: Campaign = {
      ...start,
      life: life ?? Number.POSITIVE_INFINITY,
      lifeAtFirst: life,
      spent: new Map(),
      highest: start.budget ?? 0,
      spentToday: 0,
      allowance: 0,
      untouched: true,
      pending: [],
      style: 'at_once',
      hour: 'now',
      share: 1,
    };
    this.campaigns.set(campaign.id, campaign);
    this.#newPeriod(campaign);
    this.#newMood(campaign, true);
    return campaign;
  }

  /** A local midnight. */
  dawn(campaign: Campaign, day: number): void {
    const page = PAGES[campaign.platform];
    const isNew =
      page.pace === 'month'
        ? monthOf(day) !== monthOf(campaign.today)
        : weekOf(day, page.startsOn) !== weekOf(campaign.today, page.startsOn);
    campaign.today = day;
    campaign.spentToday = 0;
    campaign.highest = campaign.budget ?? 0;
    for (const { wish, early } of campaign.pending) if (early) this.#raiseDay(campaign, wish);
    if (isNew) this.#newPeriod(campaign);
    this.#newMood(campaign, isNew);
  }

  /** A change reached the platform; it works later. */
  arrive(campaign: Campaign, wish: Wish): Pending {
    const pending = { wish, early: this.#dice.chance(0.6) };
    campaign.pending.push(pending);
    if (pending.early) this.#raiseDay(campaign, wish);
    return pending;
  }

  work(campaign: Campaign, pending: Pending): void {
    campaign.pending = campaign.pending.filter((other) => other !== pending);
    const { active, budget, end } = pending.wish;
    const page = PAGES[campaign.platform];
    if (active !== undefined) campaign.active = active;
    if (budget !== undefined && campaign.budget !== null) {
      const isSame = budget === campaign.budget;
      campaign.budget = budget;
      this.#raiseDay(campaign, pending.wish);
      // nobody says what the same budget sent again does: both happen
      if (!isSame || this.#dice.chance(0.5)) this.#anew(campaign, page);
    }
    if (end !== undefined) {
      const isSame = end === campaign.end;
      const isFirst = campaign.end === null;
      campaign.end = end;
      if (page.endDayToo && (!isSame || this.#dice.chance(0.5))) this.#anew(campaign, page);
      else if (isFirst && page.wholeWithEnd !== undefined && campaign.untouched) {
        campaign.allowance =
          page.wholeWithEnd === null || page.whole === null
            ? Number.POSITIVE_INFINITY
            : campaign.allowance + (page.wholeWithEnd - page.whole) * (campaign.budget ?? 0);
      }
    }
  }

  /** The campaign spends what it likes of what it may. */
  spend(campaign: Campaign, minute: number, isDusk: boolean): void {
    if (!campaign.active || campaign.style === 'nothing') return;
    if (campaign.end !== null && campaign.today > campaign.end) return;
    if (campaign.hour === 'dusk' && !isDusk) return;
    if (campaign.hour === 'any' && !isDusk && this.#dice.chance(0.5)) return;
    const page = PAGES[campaign.platform];
    const { budget, allowance, today } = campaign;
    let room = campaign.life * 1000;
    if (budget !== null) {
      const ofDay = page.day * campaign.highest - 1000 * campaign.spentToday;
      room = Math.min(room, ofDay, this.#dayRuleOnly ? Number.POSITIVE_INFINITY : allowance);
      if (campaign.style === 'as_late_as_it_can' && Number.isFinite(allowance)) {
        const left = page.pace === 'month' ? leftInMonth(today) : leftInWeek(today, page.startsOn);
        const last = campaign.end === null ? left : Math.min(left, campaign.end - today + 1);
        room = Math.min(room, allowance - (last - 1) * page.day * budget);
      } else if (campaign.style === 'even' || campaign.style === 'uneven') {
        const most = campaign.style === 'even' ? 1000 : campaign.share * page.day;
        room = Math.min(room, most * campaign.highest - 1000 * campaign.spentToday);
      }
    } else if (campaign.style !== 'at_once') room *= campaign.share / 10;
    const minor = Math.floor(room / 1000);
    if (minor <= 0) return;
    campaign.spentToday += minor;
    campaign.allowance -= 1000 * minor;
    campaign.life -= minor;
    const ofDay = campaign.spent.get(today);
    if (ofDay === undefined) campaign.spent.set(today, [[minute, minor]]);
    else ofDay.push([minute, minor]);
    this.#onSpend(campaign, minor);
  }

  #raiseDay(campaign: Campaign, { budget }: Wish): void {
    if (budget !== undefined) campaign.highest = Math.max(campaign.highest, budget);
  }

  #newPeriod(campaign: Campaign): void {
    const page = PAGES[campaign.platform];
    const whole =
      page.wholeWithEnd !== undefined && campaign.end !== null ? page.wholeWithEnd : page.whole;
    const isOpen = page.pace === 'week' && whole === null;
    campaign.untouched = true;
    campaign.allowance = isOpen
      ? Number.POSITIVE_INFINITY
      : (whole ?? 1000 * lengthOf(monthOf(campaign.today))) * (campaign.budget ?? 0);
  }

  /** The rest of the period after a change, whatever was spent in it. */
  #anew(campaign: Campaign, page: Page): void {
    const { today } = campaign;
    const left = page.pace === 'month' ? leftInMonth(today) : leftInWeek(today, page.startsOn);
    campaign.untouched = false;
    campaign.allowance =
      page.afterBudget === null
        ? Number.POSITIVE_INFINITY
        : (1000 * left + page.afterBudget.extra) * (campaign.budget ?? 0);
  }

  #newMood(campaign: Campaign, isNewPeriod: boolean): void {
    const dice = this.#dice;
    if (isNewPeriod || dice.chance(0.08)) {
      campaign.style = dice.pick<Style>(
        this.#isGreedy
          ? ['at_once', 'at_once', 'at_once', 'even']
          : [
              'at_once',
              'at_once',
              'at_once',
              'at_once',
              'as_late_as_it_can',
              'as_late_as_it_can',
              'uneven',
              'even',
              'nothing',
            ],
      );
      campaign.hour = dice.pick<Hour>(['now', 'now', 'dusk', 'any']);
    }
    campaign.share = dice.pick([0, 0.3, 1, 1]);
  }
}
