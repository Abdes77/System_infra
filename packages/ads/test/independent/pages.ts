// What each vendor says its platform may spend, typed from the vendor's page (read on 24 December 2026,
// as far as the page opens for a reader without an account). Nothing here comes from the package.
import type { AdsPlatform } from '../../src/index.ts';

export interface Page {
  /** The most of one day, in thousandths of the highest budget of that day. */
  day: number;
  pace: 'month' | 'week';
  /** Of a week: 0 Sunday, 1 Monday. */
  startsOn: 0 | 1;
  /** Thousandths of a day in a whole period; null: 1,000 for each day of the month. */
  whole: number | null;
  /** The same with an end day, null: then the period has no limit; undefined: no difference. */
  wholeWithEnd?: number | null;
  /**
   * What a new daily budget leaves for the rest of the period, whatever was spent before: so many budgets
   * for each day left and `extra` thousandths; null: the page has no limit for it.
   */
  afterBudget: { extra: number } | null;
  /** A new end day does the same as a new budget. */
  endDayToo: boolean;
  /** Minutes until a change works; hours until a day's figure is final; minutes a figure comes late. */
  works: number;
  settles: number;
  late: number;
}

// `works`, `settles` and `late` stand on few pages. Where none is named beside the line they are the
// table of docs/design/part-41.md 14.4: a promise the platform must keep for the proof to hold.
export const PAGES: Readonly<Record<AdsPlatform, Page>> = {
  google: {
    // https://support.google.com/google-ads/answer/10486637 "your average daily budget multiplied by 2",
    // "The limit uses the highest average daily budget you chose for that day"
    day: 2000,
    pace: 'month',
    startsOn: 0,
    // the same page: "30.4 times your average daily budget"
    whole: 30_400,
    // https://support.google.com/google-ads/answer/10487143 $270 spent, 5 days left, now $50: 270 + 50 x 5
    afterBudget: { extra: 0 },
    // the same page: "Changing your campaign end date is considered a budget change"
    endDayToo: true,
    works: 30,
    settles: 24,
    late: 180,
  },
  meta: {
    // https://www.facebook.com/business/help/190490051321426 (opens only as a title without an account;
    // its rules as others quote them, https://www.jonloomer.com/updates-to-meta-ads-budgeting/ and
    // https://madgicx.com/glossary/daily-budget): 75 % over on a day, 7 x in a week from Sunday to
    // Saturday; a week begun or changed on the way: the budget x the days left + 25 % of the budget
    day: 1750,
    pace: 'week',
    startsOn: 0,
    whole: 7000,
    wholeWithEnd: 7250,
    afterBudget: { extra: 250 },
    endDayToo: false,
    works: 30,
    settles: 48,
    late: 60,
  },
  microsoft: {
    // https://learn.microsoft.com/en-us/advertising/guides/budget-bid-strategies "less than 100% above
    // your daily limit"; "multiplying the daily budget by the number of days in the month"; "month-to-date
    // spend + daily budget * (days remaining in the month, including today)"; "within an hour or so";
    // "only if you update the campaign's budget"
    day: 2000,
    pace: 'month',
    startsOn: 0,
    whole: null,
    afterBudget: { extra: 0 },
    endDayToo: false,
    works: 60,
    settles: 24,
    late: 180,
  },
  tiktok: {
    // https://ads.tiktok.com/help/article/how-to-set-up-a-daily-budget-in-tiktok-ads-manager "we won't spend
    // more than 125% of your highest daily budget for that day"; before and after a change are "independent
    // of each other". No limit is named for the rest of the week.
    day: 1250,
    pace: 'week',
    // https://ads.tiktok.com/help/article/about-dynamic-daily-budget "from Sunday to Saturday, capped at
    // seven times the daily budget"
    startsOn: 0,
    whole: 7000,
    afterBudget: null,
    endDayToo: false,
    works: 60,
    settles: 48,
    late: 1440,
  },
  linkedin: {
    // https://www.linkedin.com/help/lms/answer/a422101 "up to 100% higher than the daily budget amount on a
    // given day"; "a virtual week (Monday through Sunday)", seven times; with an end date only the whole
    // schedule is limited; it says nothing of a changed budget
    day: 2000,
    pace: 'week',
    startsOn: 1,
    whole: 7000,
    wholeWithEnd: null,
    afterBudget: null,
    endDayToo: false,
    works: 60,
    settles: 48,
    late: 180,
  },
  amazon: {
    // https://advertising.amazon.com/resources/whats-new/sponsored-ads-daily-budgeting-policy-and-options
    // "up to 100% more than the average daily budget on any given day", "averaged over the course of a month"
    day: 2000,
    pace: 'month',
    startsOn: 0,
    // https://advertising.amazon.com/resources/faq $100 a day: "up to $3,100" in a month of 31 days; it says
    // nothing of a changed budget
    whole: null,
    afterBudget: null,
    endDayToo: false,
    works: 60,
    settles: 72,
    late: 1440,
  },
};
