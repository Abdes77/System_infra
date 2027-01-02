// `siteVisitors`: how a tenant's website is used, and forgetting a person's visits (track TWS3, step
// S12; autobuild/SPEC.md Q45.312, Q45.316). Needs the grant `customize` and the feature
// `sites.tracking`. A site of another tenant is `NOT_FOUND`, as one that does not exist.
//
// `figures` is the one procedure for how a site is used; what the site brought is added to it (TWS13).
// It tells sums of the visitors who are counted, and never a person, a visit or an hour. `totals.visits`
// and `totals.views` are of the days that were asked for. Everything else is of the days `told`:
// days that are over, in groups of at least 5 visits that are always the same, so that two answers
// never differ by less than such a group. Where the chosen time holds no whole group, and that is so
// whenever it holds fewer than 5 visits, `tooFew` is true, `told` is null and everything else empty.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { localizedTextSchema } from '../schemas/config.ts';
import { siteRowId } from './sites.ts';

const visitors = { feature: 'sites.tracking', scope: 'tenant', grant: 'customize' } as const;

const count = z.number().int();
/** A day (UTC), `2027-01-31`. */
const day = z.iso.date().regex(/^[12]/);

/** What was counted on one page of one version of the site. */
const sitePageFiguresSchema = z.object({
  pageKey: z.string(),
  /** In the languages of the site; null when that version or page is gone. */
  title: localizedTextSchema.nullable(),
  versionId: siteRowId,
  versionNumber: count.nullable(),
  /** The visits that began here. */
  visits: count,
  views: count,
  /** How often a visit came at least so far down the page, in percent. */
  read: z.object({ 25: count, 50: count, 75: count, 100: count }),
  /** How often a part of the page was seen: each part once a visit. */
  partsSeen: count,
  clicks: count,
  formsBegun: count,
  formsSent: count,
});

export const siteFiguresSchema = z.object({
  totals: z.object({
    visits: count,
    views: count,
    /** By where the visitors came from, the most first; without those nobody came by. */
    arrivals: z.array(
      z.object({ channel: z.enum(['ads', 'campaign', 'search', 'link', 'direct']), n: count }),
    ),
    /** What the site led to, the most first; also of people who are not counted as visitors. */
    outcomes: z.array(z.object({ via: z.enum(['form', 'booking', 'shop', 'chat']), n: count })),
    forms: z.object({ begun: count, sent: count, givenUp: count }),
  }),
  /**
   * The answers to the question about visits, each time one was given: `yes` also where the browser
   * refused and the person allowed it all the same, `no` also where the browser refused for the
   * person, `notAsked` where the law asks for no question.
   */
  answers: z.object({ yes: count, no: count, notAsked: count }),
  /** Too few visits for more than `totals.visits` and `totals.views`. */
  tooFew: z.boolean(),
  /** The days everything but `totals.visits` and `totals.views` is of; null when `tooFew`. */
  told: z.object({ from: z.string(), to: z.string() }).nullable(),
  /** At most 200, the most viewed first. */
  pages: z.array(sitePageFiguresSchema),
  /** There are more pages than `pages` holds. */
  more: z.boolean(),
});

export const siteVisitors = {
  /**
   * How a site was used from the day `from` to the day `to`, both included (UTC). `VALIDATION` with
   * the path `to`: `in_future`, `invalid_range` (before `from`), `too_long` (more than 366 days).
   */
  figures: procedure({ ...visitors, effect: 'read' })
    .input(z.object({ siteId: siteRowId, from: day, to: day }))
    .output(siteFiguresSchema),
  /**
   * Forgets the visitors behind what this record came of, at every site of the tenant, as if each had
   * refused on the site: for a person who asks the company. `visitors` says how many; 0 is an answer.
   * A record the caller may not read is `NOT_FOUND`, as one that does not exist. `FORBIDDEN` in a
   * support session and in a preview.
   */
  forget: procedure({ ...visitors, effect: 'change' })
    .input(z.object({ typeId: z.string(), recordId: z.string() }))
    .output(z.object({ visitors: count })),
};
