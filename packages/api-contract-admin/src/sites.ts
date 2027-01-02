// `staff.sites.*` (docs/design/part-45.md section 13; autobuild/SPEC.md Q45.1201 to Q45.1203): the
// websites of every tenant as staff see them, stopping one and ending the stop, the main domain for the
// owner's own (Q45.1209), and the switch for all.
//
// A website is named by its tenant AND its id: two tenants may have a site of one id. A pair that does
// not belong together is `NOT_FOUND`, the same as one that does not exist.
//
// No answer holds a visitor, an entry, an order, a record or a person of the tenant: what a website
// brought in is told as sums. The name of a site is the tenant's own text: show it as text, and write
// it into no log.
import { z } from 'zod';
import { adminProcedure } from './meta.ts';

const count = z.number().int();

export const siteStatusSchema = z.enum(['new', 'live', 'paused', 'stopped']);
export type StaffSiteStatus = z.infer<typeof siteStatusSchema>;

/**
 * Why staff take a website off the web. The company is shown the code in words (the texts
 * `site.stopped.reason.<code>` of the server's notification catalog).
 */
export const siteStopCodeSchema = z.enum([
  'false_identity',
  'asks_for_secrets',
  'fraud',
  'illegal',
  'harmful',
  'complaint',
  'other',
]);
export type SiteStopCode = z.infer<typeof siteStopCodeSchema>;

/** A website in the list: platform data only. */
export const staffSiteSchema = z.object({
  tenantId: z.string(),
  tenantName: z.string(),
  siteId: z.string(),
  /** The active domain of its own that was verified first, else the free address. */
  mainAddress: z.string().nullable(),
  /** Its free address under the platform's domain for websites. */
  freeAddress: z.string().nullable(),
  status: siteStatusSchema,
  /** Why staff stopped it; null unless it is stopped. */
  stoppedCode: z.string().nullable(),
  /** A version of it waits for staff. */
  flagged: z.boolean(),
  /** When a person said yes to the version that is live, or would be after a pause or a stop. */
  liveAt: z.string().nullable(),
  changedAt: z.string(),
});
export type StaffSite = z.infer<typeof staffSiteSchema>;

const siteAddressSchema = z.object({
  hostname: z.string(),
  kind: z.enum(['subdomain', 'custom']),
  status: z.enum(['pending', 'active']),
  requestedAt: z.string(),
  verifiedAt: z.string().nullable(),
  /** Its DNS entry has been wrong since then. */
  failingSince: z.string().nullable(),
});

const versionSchema = z.object({
  number: count,
  /** When it was saved. */
  createdAt: z.string(),
});

/** A version that is flagged and that staff have not cleared since. */
const waitingVersionSchema = z.object({
  versionId: z.string(),
  number: count,
  createdAt: z.string(),
  /** What was found, as codes, in all flags since the last clearing. */
  codes: z.array(z.string()),
  /** The newest flag, and when it was written. */
  flagId: z.string(),
  flaggedAt: z.string(),
});

const outcomeSumSchema = z.object({
  kind: z.enum(['lead', 'booking', 'sale']),
  count,
  /**
   * The amounts of these outcomes in minor units, by currency; empty when none has one. A sum over
   * `Number.MAX_SAFE_INTEGER` is told as that number.
   */
  money: z.array(z.object({ currency: z.string(), amountMinor: count })),
});

/** One website, read in the tenant's database at this moment. */
export const staffSiteDetailSchema = staffSiteSchema.extend({
  /** The name the company gave it. */
  name: z.string(),
  /** Counts its changes; what `endStop` has to name. */
  rev: count,
  /**
   * When its row last changed, a new name too, or when a version was last flagged. It can differ from
   * the time in the list, which is that of the list's own copy.
   */
  changedAt: z.string(),
  /** Every address, the oldest first. */
  addresses: z.array(siteAddressSchema),
  live: versionSchema.nullable(),
  previous: versionSchema.nullable(),
  /** The newest yes, also one taken back since. Who gave it is never told. */
  lastYes: z.object({ at: z.string(), purpose: z.enum(['go_live', 'test']) }).nullable(),
  /**
   * Every version that waits for staff, at most 50: first those somebody agreed to, then the newest.
   * One that is old and was never shown stands here without `flagged` being true.
   */
  waiting: z.array(waitingVersionSchema),
  /** What it brought in, without what was taken back. */
  sums: z.object({
    days: count,
    /** All three kinds, also with 0. */
    outcomes: z.array(outcomeSumSchema),
    /**
     * The visits of those who are counted (track TWS3). Null when none was counted in these days: no
     * figure is guessed, so it is "not known", never "none".
     */
    visits: count.nullable(),
  }),
  /** What the platform counted of it in the last 24 hours, the one that runs among them. */
  measures: z.object({
    hours: count,
    requests: count,
    /** Requests that ended in an error of ours. */
    errors: count,
    /** Pages (GET or HEAD) that took longer than a second. */
    slow: count,
    /** Sendings the door refused as those of robots. */
    refused: count,
    /** Entries of visitors that could not be stored. */
    failedEntries: count,
  }),
  /** Whether `build` can start anything: nobody makes websites yet. */
  canBuild: z.boolean(),
});
export type StaffSiteDetail = z.infer<typeof staffSiteDetailSchema>;

/**
 * What was found in a version, and everything it says, as text: staff read it without opening a page
 * that may be hostile. All of it is the tenant's own text and addresses: show it as text, and make no
 * link of it.
 */
export const staffSiteLookSchema = z.object({
  versionId: z.string(),
  number: count,
  /** It is flagged and staff have not cleared it since. */
  waits: z.boolean(),
  /** Its newest flag: what `clear` has to name. */
  flagId: z.string(),
  /** What was found in all flags since staff last cleared it. */
  codes: z.array(z.string()),
  /**
   * What a look with the lists of today finds, each with its place and at most 200 characters; it may
   * be more or less than `codes`. Null when that look failed.
   */
  findings: z
    .array(
      z.object({
        code: z.string(),
        page: z.string().nullable(),
        section: z.string().nullable(),
        text: z.string(),
      }),
    )
    .nullable(),
  /** By page; `key` null: the name of the website and the details of the company. */
  pages: z.array(
    z.object({
      key: z.string().nullable(),
      /** In pieces of at most 200 characters: a longer text goes on in the next piece. */
      texts: z.array(z.object({ section: z.string().nullable(), text: z.string() })),
      /** Where its links lead, each at most 200 characters. */
      links: z.array(z.string()),
    }),
  ),
  /** More than 100,000 characters, or a link of more than 200: something is not shown. */
  cut: z.boolean(),
});
export type StaffSiteLook = z.infer<typeof staffSiteLookSchema>;

/** Why a visitor reports a website. */
export const siteReportReasonSchema = z.enum([
  'false_identity',
  'asks_for_secrets',
  'fraud',
  'illegal',
  'harmful',
  'copied',
  'other',
]);

/**
 * What a visitor reported. `text`, `email` and everything in them are a stranger's: show them as text,
 * and make no link of them. Nobody knows more about the sender than what stands here.
 */
export const staffSiteReportSchema = z.object({
  id: z.string(),
  tenantId: z.string(),
  tenantName: z.string(),
  siteId: z.string(),
  /** As in the list of websites. */
  mainAddress: z.string().nullable(),
  /** The version the visitor saw or, on the website itself, the one that was live. */
  versionId: z.string(),
  /** Made from a private link to that version. */
  private: z.boolean(),
  /** The key of the page in the version's document. */
  page: z.string(),
  reason: siteReportReasonSchema,
  text: z.string(),
  /** Gone 90 days after the report. */
  email: z.string().nullable(),
  /** The door let it through without trust: it may be a robot's. */
  suspect: z.boolean(),
  /** The first report of this sender for this website that day. */
  newSender: z.boolean(),
  state: z.enum(['open', 'done']),
  at: z.string(),
  doneAt: z.string().nullable(),
  /** The staff id. */
  doneBy: z.string().nullable(),
  /** What staff made of it. */
  note: z.string().nullable(),
});
export type StaffSiteReport = z.infer<typeof staffSiteReportSchema>;

/** The switch of every website of every company. */
export const siteSwitchSchema = z.object({
  /** False: no website is shown. A switch without its row counts as off. */
  on: z.boolean(),
  /** Null without a row. */
  changedAt: z.string().nullable(),
  /** The staff id; null while nobody changed it. */
  changedBy: z.string().nullable(),
});
export type SiteSwitch = z.infer<typeof siteSwitchSchema>;

const named = { tenantId: z.string(), siteId: z.string() };

// Every `reason` below is staff's own text of 3 to 500 characters for the platform's audit log; the
// company never sees it. `VALIDATION` `reason` `required`, `too_short` or `too_long`. An id that is no
// UUID is `VALIDATION` `invalid_id`.
export const sites = {
  /**
   * 50 a page, the newest change first; `nextCursor` is the `cursor` of the page after it, null on the
   * last. It reads a copy that follows a change within seconds; a website that changes while somebody
   * pages moves to the top and is found on the first page again. `address` is one whole hostname, also
   * one that is still pending, and never a part of it: `VALIDATION` `invalid_hostname` for what is
   * none. `VALIDATION` `invalid_cursor` for a cursor this list did not give.
   */
  list: adminProcedure('sites.read')
    .input(
      z.object({
        tenantId: z.string().optional(),
        status: siteStatusSchema.optional(),
        flagged: z.boolean().optional(),
        address: z.string().optional(),
        cursor: z.string().optional(),
      }),
    )
    .output(z.object({ sites: z.array(staffSiteSchema), nextCursor: z.string().nullable() })),
  /** One website. The tenant's own log gets a row that says which staff member looked. */
  get: adminProcedure('sites.read').input(z.object(named)).output(staffSiteDetailSchema),
  /**
   * Takes a website off the web, whatever its state and the company's bill. Its admins are told, with
   * the code in words, and nobody of the company can put it online again. One that is stopped with the
   * same code stays as it is and nobody is told again; another code replaces the one it has.
   */
  stop: adminProcedure('sites.manage')
    .input(z.object({ ...named, code: siteStopCodeSchema, reason: z.string() }))
    .output(staffSiteDetailSchema),
  /**
   * Ends the stop: the site is then `paused`, or `new` when it was never live. It is the company that
   * puts it online again, never staff. `expectedRev` is the `rev` the person saw: `CONFLICT` `stale`
   * when it is another by now, `not_stopped` when the site is not stopped. The live version is looked
   * at first, with the lists of today: what is found makes it wait, and the stop ends all the same.
   * `CONFLICT` `look_failed` when that look fails: the stop stands.
   */
  endStop: adminProcedure('sites.manage')
    .input(z.object({ ...named, expectedRev: count, reason: z.string() }))
    .output(staffSiteDetailSchema),
  /**
   * Gives the platform's own domain and `www.` before it to this website, or with `on` false takes both
   * away: two names of its own like any other, beside those it has. The names are the deployment's and
   * no part of the input. `SIGNIN_REQUIRED` `fresh` for a sign-in older than 15 minutes, before anything
   * else is looked at. `CONFLICT` when they are given: `hosting_unavailable` (no hosting project for
   * websites is configured), `not_connected` (that project does not say that both names are connected
   * and verified; connecting them is done by hand), `not_the_owner` (the company is not active or has
   * no entitlement `staff`), `more_than_one_owner` (another active company has it too) and
   * `hostname_taken` (something else has one of the names). Nothing is changed then. Taking them away
   * asks none of this. What is so already stays so and is no error. `CONFLICT` `deletion_running` or
   * `deletion_begun` can follow the taking: they are off then, and only the website is not answered.
   */
  giveMainDomain: adminProcedure('sites.mainDomain')
    .input(z.object({ ...named, on: z.boolean(), reason: z.string() }))
    .output(staffSiteDetailSchema),
  /**
   * A version that was ever flagged, as text. The tenant's own log gets a row that says which staff
   * member looked. `CONFLICT` `not_flagged` for any other version: staff read no text without a cause.
   */
  look: adminProcedure('sites.manage')
    .input(z.object({ ...named, versionId: z.string() }))
    .output(staffSiteLookSchema),
  /**
   * Lets a version go on that waits for staff. Nothing goes online by it: the company's admins are
   * told, and the yes stays theirs. It holds for what was found in this version, and no longer than
   * nothing new is found. `flagId` is the newest flag the person saw: `CONFLICT` `stale` when there is
   * a newer one, `not_flagged` when the version does not wait.
   */
  clear: adminProcedure('sites.manage')
    .input(z.object({ ...named, versionId: z.string(), flagId: z.string(), reason: z.string() }))
    .output(staffSiteDetailSchema),
  /**
   * What visitors reported with "Report this site". The company is not told of it and its log gets no
   * row. Every report is deleted 24 months after it was made.
   */
  reports: {
    /** 50 a page, the newest first. `VALIDATION` `invalid_cursor` as in `sites.list`. */
    list: adminProcedure('sites.read')
      .input(
        z.object({
          state: z.enum(['open', 'done']).optional(),
          tenantId: z.string().optional(),
          siteId: z.string().optional(),
          cursor: z.string().optional(),
        }),
      )
      .output(
        z.object({ reports: z.array(staffSiteReportSchema), nextCursor: z.string().nullable() }),
      ),
    /**
     * Works one off; `note` says in 3 to 500 characters what was made of it and stands with the report
     * alone. `CONFLICT` `already_done` when somebody did before: the first note stays.
     */
    close: adminProcedure('sites.manage')
      .input(z.object({ id: z.string(), note: z.string() }))
      .output(staffSiteReportSchema),
  },
  /**
   * Asks the automation to propose a website: a new one, or with `siteId` a version of one the company
   * has. What it makes is a proposal; only a person of the company can put it online. `wish` is staff's
   * own text of at most 1,000 characters for the automation. `CONFLICT` `automation_missing` while there
   * is no such automation: nothing is started then.
   */
  build: adminProcedure('sites.manage')
    .input(
      z.object({
        tenantId: z.string(),
        siteId: z.string().optional(),
        wish: z.string().optional(),
      }),
    )
    .output(z.object({ started: z.literal(true), buildId: z.string() })),
  getSwitch: adminProcedure('sites.read').output(siteSwitchSchema),
  /**
   * Shows or hides every website of every company. `expected` is the state the person saw: when it is
   * another by now nothing is changed and the answer is `CONFLICT` `stale`.
   */
  switch: adminProcedure('sites.switch')
    .input(z.object({ on: z.boolean(), expected: z.boolean(), reason: z.string() }))
    .output(siteSwitchSchema),
};
